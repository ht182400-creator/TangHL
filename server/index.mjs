/**
 * 糖葫芦 Web 版 · 本地服务
 * ------------------------------------------------------------------
 * 职责：
 *  1) 代理上游行情接口（规避浏览器跨域）
 *  2) 提供账号 / 会员档位 / 用户数据同步
 *  3) 提供本地 Agent 对话与「自然语言 → TScript」代码生成
 *  4) 提供策略回测
 *  5) 托管构建产物 dist/（单端口即可运行）
 *
 * 零外部依赖，node server/index.mjs 即可启动。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as up from './upstream.mjs';
import { TIERS, freeTier, TEST_ACCOUNTS, testTierOf, tierOf } from './tiers.mjs';
import * as acc from './accounts.mjs';
import { runBacktest } from './backtest.mjs';
import { agentReply, generateTscript } from './agent.mjs';
import { buildIndustryPanorama, buildRhythm } from './analysis.mjs';
import * as dt from './deepthink.mjs';
import * as dtProxy from './dt-proxy.mjs';
import { createQuotesStream } from './quotes-sse.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 8787);
const SERVE_DIST = process.argv.includes('--serve-dist') || process.env.SERVE_DIST === '1';

/* ------------------------------------------------------------------ */
/* 工具                                                                  */
/* ------------------------------------------------------------------ */

/**
 * 基础安全响应头（OWASP WSTG-CONF / ISO 25010 信息安全性）
 * ------------------------------------------------------------------
 * 之前一个都没有 —— 浏览器会以 MIME 嗅探解释响应、允许任意站点把本页嵌进 iframe、
 * 并把完整 URL（含 secid 等内部标识）当作 Referer 泄露出去。
 *
 * CSP 取值说明：
 *   - `script-src 'self'`：构建产物只有外链模块脚本，没有内联脚本，够用；
 *   - `style-src 'self' 'unsafe-inline'`：界面大量使用行内 style 属性，必须放行 inline；
 *   - `img-src 'self' data: blob:`：favicon 是 data: URI；
 *   - `connect-src 'self'`：只访问同源 /api（开发模式下 Vite 代理同源，仍然成立）。
 */
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; " +
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
};

const send = (res, status, body, headers = {}) => {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SEC_HEADERS,
    ...headers,
  });
  res.end(payload);
};

const json = (res, data, status = 200, headers = {}) => send(res, status, data, headers);

/** 请求体大小上限（字节）：超过直接回 413，避免无限内存占用 */
const BODY_LIMIT = 4_000_000;

/**
 * 读取并解析 JSON 请求体。
 * 按 Buffer 收集后一次性解码，避免中文 UTF-8 字节跨 chunk 被拆成乱码；
 * 超限返回 413，解析失败返回 null（由路由决定如何友好提示）。
 */
const readBody = (req, res) =>
  new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return;
      size += c.length;
      if (size > BODY_LIMIT) {
        tooLarge = true;
        chunks.length = 0;
        if (!res.headersSent) json(res, { message: '请求体过大' }, 413);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return resolve(null);
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (exc) {
        console.error('[server] 请求体 JSON 解析失败: %s', exc.message);
        // 必须写回响应，否则调用方拿到 null 后直接 return，请求会一直挂起（fetch failed）
        if (!res.headersSent) json(res, { message: '请求体不是合法的 JSON' }, 400);
        resolve(null);
      }
    });
    req.on('error', (exc) => {
      console.error('[server] 请求体读取失败: %s', exc.message);
      resolve(null);
    });
  });

/** 带 TTL 的简单缓存 */
const cache = new Map();
async function memo(key, ttl, loader) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttl) return hit.value;
  try {
    const value = await loader();
    cache.set(key, { at: now, value });
    return value;
  } catch (e) {
    if (hit) return hit.value;
    throw e;
  }
}

/**
 * stale-while-revalidate 缓存。
 *
 * 为什么需要它：某些降级态接口（板块列表、市场节奏）单次计算要 20~30 秒，
 * 而它们的缓存 TTL 只有 30s / 45s —— 用普通 memo 的话，**每次缓存过期后的第一个
 * 请求都会同步阻塞 20~30 秒**，页面就停在「加载中…」。
 * 典型现象：首页反复出现「转圈几十秒 → 瞬间出数据 → 过几十秒又转圈」。
 *
 * 语义：
 * - 命中且新鲜（age < ttl）→ 直接返回；
 * - 命中但已过期（age < ttl + staleTtl）→ **立即返回旧值**，同时后台异步刷新；
 * - 完全没有缓存 → 阻塞等待首次加载（否则没有可返回的东西）；
 * - 后台刷新失败 → 保留旧值，等下一次请求再试。
 *
 * single-flight：同一 key 的并发刷新只跑一次，避免 159 个板块各自算一遍。
 */
const refreshing = new Map();
async function memoSWR(key, ttl, staleTtl, loader) {
  const hit = cache.get(key);
  const now = Date.now();
  const age = hit ? now - hit.at : Infinity;
  if (hit && age < ttl) return hit.value;

  const triggerRefresh = () => {
    if (refreshing.has(key)) return;
    refreshing.set(
      key,
      (async () => {
        try {
          const value = await loader();
          cache.set(key, { at: Date.now(), value });
        } catch {
          /* 刷新失败：保留旧值，下个请求再试 */
        } finally {
          refreshing.delete(key);
        }
      })(),
    );
  };

  if (hit && age < ttl + staleTtl) {
    triggerRefresh();
    return hit.value;
  }
  // 没有任何可用的旧值，只能同步等
  try {
    const value = await loader();
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    if (hit) return hit.value;
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* 账号 / 用户数据                                                       */
/* ------------------------------------------------------------------ */

const sessions = new Map(); // token -> { user, data:Map, createdAt }
const phoneIndex = new Map(); // phone -> token

function newToken() {
  return `thl_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/**
 * 取会话。
 *
 * **内存未命中时从落盘重建** —— 这是「会员档位落盘后仍可复用」的前提：
 * 服务一重启，`sessions` 就空了，但浏览器手里还留着上次的 token。
 * 如果这里直接返回 null，用户会被**静默登出**：
 * 顶栏档位掉回免费、「切换档位」直接被拒、权益面板全变 —— 看起来像功能坏了。
 * 用 token 回查落盘账号并重建会话，用户就感知不到这次重启。
 */
function getSession(req) {
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  const hit = sessions.get(token);
  if (hit) return hit;
  const saved = acc.readAccountByToken(token);
  if (!saved) return null;
  const session = {
    user: saved.user,
    data: saved.data,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  sessions.set(token, session);
  phoneIndex.set(saved.phone, token);
  return session;
}

function publicUser(user) {
  return { ...user };
}

/* ------------------------------------------------------------------ */
/* 路由                                                                  */
/* ------------------------------------------------------------------ */

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const regex = new RegExp(
    '^' +
      pattern.replace(/:([A-Za-z0-9_]+)/g, (_, k) => {
        keys.push(k);
        return '([^/]+)';
      }) +
      '$',
  );
  routes.push({ method, regex, keys, handler });
};

const get = (p, h) => route('GET', p, h);
const post = (p, h) => route('POST', p, h);
const put = (p, h) => route('PUT', p, h);

/* ------------------------------------------------------------------ */
/* 输入校验（OWASP WSTG-INP）                                            */
/* ------------------------------------------------------------------ */
/*
 * 为什么必须有这一层：
 * 之前非法参数一路透传到上游，最终以 **502（上游故障）** 返回 ——
 * 但责任方是客户端。比如 `secid=../../etc/passwd`（路径穿越）、
 * `klt=NaN&limit=abc`（数字非法），上游当然取不到数据，
 * 可 502 会让调用方误以为是「行情源挂了」，而不是「你的参数是错的」。
 * 按 RFC 9110，语义错误的请求应当是 400。
 */

/** 内部标的标识：市场前缀.代码（个股 1.600519 / 板块 90.BK0475） */
const SECID_RE = /^(0|1|90|100|47|115)\.[A-Za-z0-9]{4,8}$/;

/** 允许的 K 线周期（与前端 `Klt` 类型一致） */
const KLT_SET = new Set([1, 5, 15, 30, 60, 101, 102, 103, 104]);

/** 允许的复权方式 */
const FQT_SET = new Set([0, 1, 2]);

/** secid 是否合法 */
function validSecid(s) {
  return SECID_RE.test(String(s || ''));
}

/**
 * 解析正整数型查询参数。
 * @returns {{ ok: true, value: number } | { ok: false, message: string }}
 */
function parseCount(raw, { def, min = 1, max = 10000, name = '参数' } = {}) {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: def };
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { ok: false, message: `${name} 必须是整数` };
  if (n < min || n > max) return { ok: false, message: `${name} 必须在 ${min}~${max} 之间` };
  return { ok: true, value: n };
}

/** 解析 K 线周期 */
function parseKlt(raw) {
  const n = Number(raw ?? 101);
  if (!KLT_SET.has(n)) return { ok: false, message: `klt 不支持（可选 ${[...KLT_SET].join('/')}）` };
  return { ok: true, value: n };
}

/** 解析复权方式 */
function parseFqt(raw) {
  const n = Number(raw ?? 1);
  if (!FQT_SET.has(n)) return { ok: false, message: 'fqt 只能是 0 / 1 / 2' };
  return { ok: true, value: n };
}

/* ---------- 健康检查 ---------- */
get('/api/health', async (_req, res) => {
  json(res, { ok: true, service: 'tanghulu-web', time: Date.now() });
});

/* ---------- 行情报价 SSE 推送（替代多页面重复轮询） ---------- */
/**
 * GET /api/stream/quotes?secids=1.600519,0.000001
 * ------------------------------------------------------------------
 * 服务端按 secid 并集聚合拉上游（fetchQuotes 内部自带 5s memo 缓存），
 * 按客户端订阅集过滤下发；无订阅者时自动停表。事件格式：
 *   event: quotes
 *   data: {"ts":...,"quotes":[...]}
 * 行情是免费能力，不走 Bearer 鉴权（EventSource 也无法自定义请求头）。
 */
const quotesStream = createQuotesStream({ fetchQuotes: (secids) => up.fetchQuotes(secids) });

/** SSE 订阅上限：一次订阅 200 只已远超任何页面真实用量，防恶意长清单 */
const STREAM_MAX_SECIDS = 200;

get('/api/stream/quotes', (req, res, _p, url) => {
  const secids = String(url.searchParams.get('secids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(validSecid);
  if (!secids.length) return json(res, { message: '缺少合法 secids' }, 400);
  if (secids.length > STREAM_MAX_SECIDS) {
    return json(res, { message: `secids 最多 ${STREAM_MAX_SECIDS} 个` }, 400);
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // 若被反代，禁止缓冲 SSE
    'X-Content-Type-Options': 'nosniff',
  });
  res.write(': connected\n\n');
  quotesStream.addClient(res, secids);
});

/* ---------- 行情 ---------- */
get('/api/quote', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(secid)) return json(res, { message: `secid 格式非法：${secid}` }, 400);
  const q = await memo(`quote:${secid}`, 5_000, () => up.fetchQuote(secid));
  return json(res, q);
});

get('/api/quotes', async (_req, res, _p, url) => {
  const secids = String(url.searchParams.get('secids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!secids.length) return json(res, []);
  const bad = secids.find((s) => !validSecid(s));
  if (bad) return json(res, { message: `secid 格式非法：${bad}` }, 400);
  const list = await memo(`quotes:${secids.join(',')}`, 5_000, () => up.fetchQuotes(secids));
  return json(res, list);
});

get('/api/kline', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(secid)) return json(res, { message: `secid 格式非法：${secid}` }, 400);
  const klt = parseKlt(url.searchParams.get('klt'));
  if (!klt.ok) return json(res, { message: klt.message }, 400);
  const fqt = parseFqt(url.searchParams.get('fqt'));
  if (!fqt.ok) return json(res, { message: fqt.message }, 400);
  /**
   * limit = 「最近 N 根」。
   *
   * 上游在 beg=0 的「全历史」模式下不认 lmt（会把 2005 年至今全吐回来），
   * 所以 `up.fetchKline` 内部做了本地截断 —— 这里给出的 limit 是**真实生效**的，
   * 前端按会员档位裁剪（`clampKlineLimit`）才真正限制得住。
   * 6000 是服务端硬顶，防止单个请求把十几年的日线全塞给浏览器。
   */
  const limit = parseCount(url.searchParams.get('limit'), { def: 1200, min: 1, max: 6000, name: 'limit' });
  if (!limit.ok) return json(res, { message: limit.message }, 400);
  /**
   * 可选日期区间（YYYYMMDD）。
   * 个股详情页「双击历史日K → 日K详情」要用它回溯**那一天**的分钟线：
   * 上游默认只给「最近 limit 根」，历史某天的分时根本取不到。
   */
  const beg = url.searchParams.get('beg') || '';
  const end = url.searchParams.get('end') || '';
  const key = beg || end ? `kline:${secid}:${klt.value}:${fqt.value}:${limit.value}:${beg}:${end}` : `kline:${secid}:${klt.value}:${fqt.value}:${limit.value}`;
  const series = await memo(key, 10_000, () =>
    up.fetchKline({ secid, klt: klt.value, fqt: fqt.value, limit: limit.value, beg, end }),
  );
  return json(res, series);
});

get('/api/list', async (_req, res, _p, url) => {
  const board = url.searchParams.get('board') || 'all';
  const sort = url.searchParams.get('sort') || 'pct';
  const page = parseCount(url.searchParams.get('page'), { def: 1, min: 1, max: 100000, name: 'page' });
  if (!page.ok) return json(res, { message: page.message }, 400);
  // 上限 1000：布局页的排法缩略图要一次拿 600 条（size=600），
  // 之前是「静默截断到 500」，现在改成「明确校验」，上限必须覆盖真实用法。
  const size = parseCount(url.searchParams.get('size'), { def: 50, min: 1, max: 1000, name: 'size' });
  if (!size.ok) return json(res, { message: size.message }, 400);
  const asc = url.searchParams.get('asc') === '1' || url.searchParams.get('asc') === 'true';
  const data = await memoSWR(`list:${board}:${sort}:${page.value}:${size.value}:${asc}`, 8_000, 120_000, () =>
    up.fetchList({ board, sort, page: page.value, size: size.value, asc }),
  );
  return json(res, data);
});

get('/api/search', async (_req, res, _p, url) => {
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) return json(res, []);
  const limit = parseCount(url.searchParams.get('limit'), { def: 20, min: 1, max: 50, name: 'limit' });
  if (!limit.ok) return json(res, { message: limit.message }, 400);
  const results = await memo(`search:${q}:${limit.value}`, 60_000, async () => {
    // 搜索走 suggest 接口（覆盖全市场 + 支持拼音），
    // 内部再降级到新浪 suggest 与全市场清单扫描。
    try {
      return await up.searchSymbols(q, limit.value);
    } catch (e) {
      console.error('[api/search] 搜索失败', e);
      return [];
    }
  });
  return json(res, results);
});

get('/api/boards', async (_req, res, _p, url) => {
  const type = url.searchParams.get('type') || 'industry';
  const list = await memoSWR(`boards:${type}`, 30_000, 300_000, () => up.fetchBoards(type));
  return json(res, list);
});

get('/api/board-members', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(secid)) return json(res, { message: `secid 格式非法：${secid}` }, 400);
  const limit = Math.min(Number(url.searchParams.get('limit') || 100), 500);
  const list = await memo(`members:${secid}:${limit}`, 20_000, () => up.fetchBoardMembers(secid, limit));
  return json(res, list);
});

/* ---------- 市场情绪 / 龙虎榜 / 资金 ---------- */
get('/api/market-rhythm', async (_req, res) => {
  const rhythm = await memoSWR('rhythm', 45_000, 300_000, () => buildRhythm());
  return json(res, rhythm);
});

get('/api/dragon-tiger', async (_req, res, _p, url) => {
  const date = url.searchParams.get('date') || undefined;
  const rows = await memo(`dtb:${date || 'latest'}`, 60_000, () => up.fetchDragonTiger(date));
  return json(res, rows);
});

get('/api/capital-flow', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(secid)) return json(res, { message: `secid 格式非法：${secid}` }, 400);
  const flow = await memo(`flow:${secid}`, 30_000, () => up.fetchCapitalFlow(secid));
  return json(res, flow);
});

/* ---------- F10 / 资讯 / 投研 ---------- */
get('/api/fundamentals', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(secid)) return json(res, { message: `secid 格式非法：${secid}` }, 400);
  // F10 是重接口（财报要打 5 个 datacenter-web 报表 + 概况 + 行情 + 同行对比），
  // 上游被封时单次可达 10 秒以上。用 SWR：缓存过期后立即返回旧值，后台刷新。
  const data = await memoSWR(`fund:${secid}`, 300_000, 900_000, () => up.fetchFundamentals(secid));
  return json(res, data);
});

get('/api/news', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid') || undefined;
  const size = Math.min(Number(url.searchParams.get('size') || 30), 50);
  const list = await memo(`news:${secid || 'all'}:${size}`, 120_000, () => up.fetchNews(secid, size));
  return json(res, list);
});

get('/api/research/search', async (_req, res, _p, url) => {
  const q = String(url.searchParams.get('q') || '').trim();
  const size = Math.min(Number(url.searchParams.get('size') || 12), 30);
  if (!q) return json(res, []);
  const docs = await memo(`research:${q}:${size}`, 120_000, () => up.searchResearch(q, size));
  return json(res, docs);
});

get('/api/research/industry-graph', async (_req, res) => {
  const graph = await memoSWR('industry-graph', 60_000, 600_000, () => up.fetchIndustryGraph());
  return json(res, graph);
});

get('/api/research/industry', async (_req, res, _p, url) => {
  const industry = url.searchParams.get('industry') || '';
  if (!industry) return json(res, { message: '缺少 industry' }, 400);
  const data = await memo(`panorama:${industry}`, 60_000, () => buildIndustryPanorama(industry));
  return json(res, data);
});

/*
 * 市场风格不再走后端接口 —— 已在前端用统一引擎计算
 * （见 src/pages/style.ts 与 src/market/style.ts 的说明）。
 */

/* ---------- DeepThinkCompStock 本地引擎（Python 服务代理） ---------- */
get('/api/deepthink/health', async (_req, res) => {
  try {
    json(res, await dt.getStatus());
  } catch (e) {
    json(res, { ok: false, message: String(e.message) }, 503);
  }
});

get('/api/deepthink/search', async (_req, res, _p, url) => {
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) return json(res, []);
  try {
    json(res, await dt.search(q));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/quote', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  try {
    json(res, await dt.getQuote(secid));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/kline', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const limit = parseCount(url.searchParams.get('limit'), { def: 260, min: 1, max: 2000, name: 'limit' });
  if (!limit.ok) return json(res, { message: limit.message }, 400);
  try {
    json(res, await dt.getKline(secid, url.searchParams.get('period') || 'day', limit.value));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/minute', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const date = String(url.searchParams.get('date') || '').replace(/-/g, '');
  if (date && !/^\d{8}$/.test(date)) return json(res, { message: 'date 必须是 YYYYMMDD' }, 400);
  try {
    json(res, await dt.getMinute(secid, date));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/fundamentals', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const price = Number(url.searchParams.get('price') || 0);
  try {
    json(res, await dt.getFundamentals(secid, Number.isFinite(price) ? price : 0));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/full', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  try {
    json(res, await dt.getFull(secid));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 分时交易台主数据（一次返回五档+分时+资金+市场综合） */
get('/api/deepthink/quote_detail', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  try {
    json(res, await dt.getQuoteDetail(secid));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 本地财务面板（原生个股页财务 tab 数据源，零网络毫秒级） */
get('/api/deepthink/finance_full', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const price = Number(url.searchParams.get('price') || 0);
  const periods = Number(url.searchParams.get('periods') || 8);
  try {
    json(res, await dt.getFinanceFull(secid, Number.isFinite(price) ? price : 0,
      Number.isFinite(periods) && periods > 0 ? Math.min(Math.floor(periods), 20) : 8));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 股东户数趋势（单数据接口，原生个股页按需加载） */
get('/api/deepthink/shareholders', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  try {
    json(res, await dt.getShareholders(secid));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 个股龙虎榜历史 */
get('/api/deepthink/lhb', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const limit = Number(url.searchParams.get('limit') || 5);
  try {
    json(res, await dt.getLhb(secid, Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 20) : 5));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 北向资金持股 */
get('/api/deepthink/north', async (_req, res, _p, url) => {
  const secid = url.searchParams.get('secid');
  if (!secid || !validSecid(secid)) return json(res, { message: `secid 非法：${secid}` }, 400);
  const limit = Number(url.searchParams.get('limit') || 5);
  try {
    json(res, await dt.getNorth(secid, Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 20) : 5));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/** 公告正文（artCode 来自 /api/news 返回的 id） */
get('/api/deepthink/announcement', async (_req, res, _p, url) => {
  const artCode = url.searchParams.get('artCode');
  if (!artCode || !/^[A-Za-z0-9_-]+$/.test(artCode)) {
    return json(res, { message: `artCode 非法：${artCode}` }, 400);
  }
  try {
    json(res, await dt.getAnnouncement(artCode));
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/backtest', async (_req, res) => {
  try {
    json(res, await dt.getBacktest());
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

get('/api/deepthink/watchlist', async (_req, res) => {
  try {
    json(res, await dt.getWatchlist());
  } catch (e) {
    json(res, { message: String(e.message) }, 502);
  }
});

/* ---------- 账户 / 会员 ---------- */
get('/api/tiers', async (_req, res) => json(res, TIERS));

/* 内置测试会员账号清单（本地演示用，方便脱机测试会员门控） */
get('/api/test-accounts', async (_req, res) =>
  json(res, TEST_ACCOUNTS.map((t) => ({ ...t, tierName: tierOf(t.tier).name }))),
);

get('/api/account', async (req, res) => {
  const s = getSession(req);
  if (!s) return json(res, { user: null, token: null, syncedAt: 0 });
  return json(res, { user: publicUser(s.user), token: req.headers.authorization?.slice(7) ?? null, syncedAt: s.updatedAt ?? 0 });
});

post('/api/auth/code', async (req, res) => {
  const body = await readBody(req, res);
  if (!body) return;
  const { phone } = body;
  if (!/^1\d{10}$/.test(String(phone || ''))) return json(res, { ok: false, message: '请输入正确的手机号' }, 400);
  return json(res, { ok: true, message: '验证码已发送（演示环境固定为 8888）', demoCode: '8888' });
});

post('/api/auth/login', async (req, res) => {
  const body = await readBody(req, res);
  if (!body) return;
  const { phone, code } = body;
  if (!/^1\d{10}$/.test(String(phone || ''))) return json(res, { message: '手机号格式不正确' }, 400);
  if (String(code) !== '8888') return json(res, { message: '验证码不正确' }, 400);

  /* 账号落盘：重启后仍能拿回原会员档位与云端数据 */
  const saved = acc.readAccount(phone);
  /* 内置测试会员账号：每次登录都回到指定档位，保证测试可复现 */
  const testTier = testTierOf(phone);

  const user = {
    id: saved?.user?.id ?? `u_${Math.random().toString(36).slice(2, 10)}`,
    phone,
    nickname: saved?.user?.nickname ?? `用户${String(phone).slice(-4)}`,
    tier: testTier ?? saved?.user?.tier ?? 'free',
    // 免费档没有到期时间；付费档给一年，便于长时间测试
    expiresAt:
      testTier === 'free'
        ? 0
        : testTier
          ? Date.now() + 365 * 24 * 3600 * 1000
          : saved?.user?.expiresAt ?? 0,
    createdAt: saved?.user?.createdAt ?? Date.now(),
  };

  let token = phoneIndex.get(phone);
  let session = token ? sessions.get(token) : null;
  if (!session) {
    token = newToken();
    session = {
      user,
      data: saved?.data ?? new Map(),
      createdAt: saved?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };
    sessions.set(token, session);
    phoneIndex.set(phone, token);
  } else {
    session.user = user;
    if (saved?.data) session.data = saved.data;
    session.updatedAt = Date.now();
  }
  acc.writeAccount(phone, session.user, session.data, token);
  return json(res, { user: publicUser(session.user), token, syncedAt: session.updatedAt ?? 0 });
});

post('/api/auth/logout', async (req, res) => {
  const s = getSession(req);
  const token = String(req.headers.authorization || '').startsWith('Bearer ')
    ? String(req.headers.authorization).slice(7) : '';
  if (s) {
    phoneIndex.delete(s.user.phone);
    sessions.delete(token);
  }
  // 同时清除落盘 token，否则刷新后 getSession 会用磁盘里的旧 token 重建会话
  acc.clearToken(token);
  return json(res, { ok: true });
});

post('/api/subscribe', async (req, res) => {
  const s = getSession(req);
  if (!s) return json(res, { message: '请先登录' }, 401);
  const body = await readBody(req, res);
  if (!body) return;
  const { tier, cycle = 'monthly' } = body;
  const def = TIERS.find((t) => t.id === tier);
  if (!def) return json(res, { message: '无效的会员档位' }, 400);
  const months = cycle === 'yearly' ? 12 : cycle === 'quarterly' ? 3 : 1;
  if (def.id === 'free') {
    s.user.tier = 'free';
    s.user.expiresAt = 0;
  } else {
    s.user.tier = def.id;
    s.user.expiresAt = Date.now() + months * 30 * 24 * 3600 * 1000;
  }
  s.updatedAt = Date.now();
  acc.writeAccount(s.user.phone, s.user, s.data);
  return json(res, { orderId: `ORD-${Date.now().toString(36).toUpperCase()}`, user: publicUser(s.user) });
});

post('/api/subscribe/restore', async (req, res) => {
  const s = getSession(req);
  if (!s) return json(res, { message: '请先登录' }, 401);
  return json(res, { ok: true, user: publicUser(s.user) });
});

/* ---------- 用户数据同步 ---------- */
get('/api/user-data/:key', async (req, res, params) => {
  const s = getSession(req);
  if (!s) return json(res, null);
  return json(res, s.data.get(params.key) ?? null);
});

put('/api/user-data/:key', async (req, res, params) => {
  const s = getSession(req);
  if (!s) return json(res, { ok: false, message: '未登录，仅保存在本地' }, 401);
  const value = await readBody(req, res);
  if (value === null) return;
  s.data.set(params.key, value);
  s.updatedAt = Date.now();
  acc.writeAccount(s.user.phone, s.user, s.data);
  return json(res, { ok: true });
});

/* ---------- Agent / AI 写指标 ---------- */
post('/api/agent/chat', async (req, res) => {
  const body = await readBody(req, res);
  if (!body) return;
  const { messages = [], context = {} } = body;
  const out = await agentReply(messages, context);
  return json(res, out);
});

post('/api/agent/tscript', async (req, res) => {
  const body = await readBody(req, res);
  if (!body) return;
  const { prompt = '', kind = 'indicator' } = body;
  const out = await generateTscript(prompt, kind);
  return json(res, out);
});

/* ---------- 回测 ---------- */
post('/api/backtest', async (req, res) => {
  const config = await readBody(req, res);
  if (!config) return;
  if (!config?.secid) return json(res, { message: '缺少 secid' }, 400);
  if (!validSecid(config.secid)) return json(res, { message: `secid 格式非法：${config.secid}` }, 400);
  const klt = parseKlt(config.klt ?? 101);
  if (!klt.ok) return json(res, { message: klt.message }, 400);
  const fqt = parseFqt(config.fqt ?? 1);
  if (!fqt.ok) return json(res, { message: fqt.message }, 400);
  const series = await memo(`kline:${config.secid}:${klt.value}:${fqt.value}:2000`, 10_000, () =>
    up.fetchKline({ secid: config.secid, klt: klt.value, fqt: fqt.value, limit: 2000 }),
  );
  const result = runBacktest({ ...config, bars: series.bars });
  return json(res, result);
});

/* ------------------------------------------------------------------ */
/* 静态资源                                                               */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  if (!SERVE_DIST) return false;
  // 畸形百分号编码（如 /%ZZ）会让 decodeURIComponent 抛 URIError，
  // 该函数在统一 try/catch 之外，未捕获会变成 unhandled rejection 拖垮进程
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (exc) {
    console.error('[server] 非法 URL 编码: %s', exc.message);
    if (!res.headersSent) json(res, { message: '请求路径包含非法编码' }, 400);
    return true;
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(DIST, rel);
  if (!file.startsWith(DIST)) return false;
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // 带 hash 的构建产物可以长缓存；index.html 必须每次回源校验
      'Cache-Control':
        ext === '.html'
          ? 'no-cache'
          : rel.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=3600',
      ...SEC_HEADERS,
    });
    fs.createReadStream(file).pipe(res);
    return true;
  }
  /*
   * SPA fallback —— **只对「页面导航」生效**。
   *
   * 之前任何缺失路径都回 index.html（HTTP 200 + text/html）：
   *   - 缺失的 .js / .css 也会拿到 HTML，浏览器按 JS 解析会抛
   *     "Unexpected token '<'"，真正的错误被掩盖成一条语法错误；
   *   - 资源写错路径时**永远 404 不了**，排障时看不出是路径打错还是接口 404。
   * 现在按 Accept 头区分：浏览器导航（Accept: text/html）走 SPA，
   * 资源请求一律 404。
   */
  const accept = String(req.headers.accept || '');
  const isNavigation = accept.includes('text/html');
  if (isNavigation) {
    const index = path.join(DIST, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache', ...SEC_HEADERS });
      fs.createReadStream(index).pipe(res);
      return true;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS });
  res.end('404 Not Found');
  return true;
}

/* ------------------------------------------------------------------ */
/* 服务入口                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  /* DeepThinkCompStock 整站：/dt/* → 内部 Python（单端口，路径重写） */
  if (await dtProxy.handleProxy(req, res, pathname, url)) return;

  if (pathname.startsWith('/api/')) {
    /*
     * 方法语义（RFC 9110 §15.5）：
     * 路径存在但方法不对时必须回 **405 + Allow**，而不是 404 ——
     * 否则客户端（以及排障的人）会以为是「接口不存在」。
     */
    const allowed = new Set();
    for (const r of routes) {
      const m = r.regex.exec(pathname);
      if (!m) continue;
      if (r.method !== req.method) {
        allowed.add(r.method);
        continue;
      }
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      try {
        await r.handler(req, res, params, url);
      } catch (e) {
        if (!res.headersSent) json(res, { message: e?.message || '服务异常' }, e?.status || 500);
      }
      return;
    }
    if (allowed.size) {
      const allow = [...allowed].join(', ');
      return json(res, { message: `${req.method} 方法不被支持，请用 ${allow}` }, 405, { Allow: allow });
    }
    return json(res, { message: `未知接口 ${pathname}` }, 404);
  }

  if (serveStatic(req, res, pathname)) return;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SEC_HEADERS });
  res.end(
    `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;background:#0b0e14;color:#e6e8ee;padding:40px">
     <h2>糖葫芦 Web 版 · API 已启动</h2>
     <p>前端开发服务请运行 <code>npm run dev</code>（Vite 端口 5178）。</p>
     <p>或先 <code>npm run build</code>，再以 <code>node server/index.mjs --serve-dist</code> 单端口托管。</p>
     <p>健康检查：<a style="color:#4da3ff" href="/api/health">/api/health</a></p></body>`,
  );
});

/**
 * 深度分析引擎状态（供前端显示真实状态，而不是猜）。
 */
get('/api/dt/engine', async (_req, res) => json(res, dtProxy.engineStatus()));

/** 代理访问计数（排障用，读后清零） */
get('/api/dt/stats', async (_req, res) => json(res, dtProxy.drainStats()));

server.listen(PORT, () => {
  console.log(`[tanghulu-web] API 已启动 → http://127.0.0.1:${PORT}`);
  if (SERVE_DIST) console.log(`[tanghulu-web] 静态托管 dist/ → http://127.0.0.1:${PORT}`);
  // 后台启动 Python 引擎（内部端口），不阻塞主服务就绪
  void dtProxy.startEngine();
});

/** 进程退出时一并停止 Python 子进程，避免残留 */
for (const sig of ['SIGINT', 'SIGTERM', 'exit']) {
  process.on(sig, () => dtProxy.stopEngine());
}

export { server, freeTier };
