/**
 * 糖葫芦 Web 版 · 上游数据适配器（东方财富公开行情接口）
 * ------------------------------------------------------------------
 * 所有对上游的访问都集中在这里；失败时抛出，由路由层降级。
 */

import * as fb from './fallback.mjs';
import * as tdx from './tdx.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

const BASE_PUSH = 'https://push2.eastmoney.com';
const BASE_PUSH_HIS = 'https://push2his.eastmoney.com';
const BASE_PUSH_EX = 'https://push2ex.eastmoney.com';
const BASE_DC = 'https://datacenter.eastmoney.com';
const BASE_DC_WEB = 'https://datacenter-web.eastmoney.com';
const BASE_EMWEB = 'https://emweb.securities.eastmoney.com';
const BASE_SEARCH = 'https://search-api-web.eastmoney.com';
const BASE_ANN = 'https://np-anotice-stock.eastmoney.com';

/**
 * 同族备用入口（东财对同一套接口提供多个等价域名/分片）
 * ------------------------------------------------------------------
 * 上游偶发会对单条路径或单个入口做限流（连接被重置 ECONNRESET）。
 * 这里对同一族域名轮换尝试，配合重试退避，避免整页因单点失败而空白。
 */
const HOST_ROTATION = {
  'push2.eastmoney.com': [
    'push2.eastmoney.com',
    '1.push2.eastmoney.com',
    '29.push2.eastmoney.com',
    '63.push2.eastmoney.com',
  ],
  'push2his.eastmoney.com': ['push2his.eastmoney.com', '1.push2his.eastmoney.com', '33.push2his.eastmoney.com'],
  'push2ex.eastmoney.com': ['push2ex.eastmoney.com'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 熔断（按「主机 + 路径」维度）
 * ------------------------------------------------------------------
 * 东财的限流是**路径级**的：同一时刻 /api/qt/clist/get 可能被限流，而
 * /api/qt/stock/get、push2his 的 K 线仍正常。因此熔断必须按路径隔离，
 * 否则一条被限流的路径会把整站拖垮。全局熔断会让首页、财报等无关接口
 * 一起失败。
 */
const breakers = new Map(); // key -> { fails, until }
/**
 * 熔断阈值取 1：东财这些主机的失败形态是**IP 级封禁**（连接被拒 / 重置），
 * 不是偶发抖动，一次网络失败就足以判定"这条路径现在不可用"。
 * 阈值取 2 会让首页的第一批并发请求各自再撞一次墙。
 */
const BREAKER_THRESHOLD = 1; // 连续失败次数
/**
 * 熔断时长必须**长于业务缓存 TTL**（行情清单 60s / 市场节奏 45s / 列表 8s / 单只 5s）。
 * 否则每个缓存窗口过期后的第一个请求都要重新撞一遍被封的上游。
 * 熔断命中后直接走降级通道，窗口内不再尝试 —— 上游恢复时首个成功请求会自动清除熔断。
 *
 * 取 180 秒而不是 90 秒：熔断窗口一过，下一个请求就要重新付一次「失败探测」的代价
 * （本项目实测 6~9 秒）。窗口越短，这笔代价被摊到的次数越多。
 * 代价是上游恢复后最多晚 3 分钟才被感知 —— 但降级通道给出的数据是正确的，
 * 感知慢只影响「能不能拿到主通道口径」，不影响正确性。
 */
const BREAKER_MS = 180_000; // 熔断时长

export class UpstreamError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status ?? 502;
  }
}

/** 单次请求 */
async function fetchOnce(url, timeout, json) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        Accept: json ? 'application/json, text/plain, */*' : '*/*',
        Referer: 'https://quote.eastmoney.com/',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });
    if (!res.ok) throw new UpstreamError(`上游 HTTP ${res.status}`, res.status);
    const text = await res.text();
    if (!json) return text;
    try {
      return JSON.parse(text);
    } catch {
      // jsonp
      const m = text.match(/^[^(]*\((.*)\)[;\s]*$/s);
      if (m) return JSON.parse(m[1]);
      throw new UpstreamError('上游响应不是合法 JSON');
    }
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError(`上游请求失败：${e.message}`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 带重试退避与同族域名轮换的抓取。
 * - 网络错误（连接重置/超时）→ 换域名 + 退避重试
 * - 4xx → 属于请求本身有误，立即抛出，不做无谓重试
 * - 总时限 deadline：所有尝试共享，保证单次上游访问不会拖垮页面
 *
 * 超时预算为什么是 6s / 9s：
 * 东财被 IP 级封禁时，失败形态有两种 ——「连接被立刻关闭」（快，几十毫秒）
 * 和「连上但不回数据」（慢，要耗到超时）。慢的那种如果按老的 10s 超时 / 25s 总时限，
 * **一次失败就要等 25 秒**才轮到降级通道，页面整段卡死。
 * 熔断虽然能在「完整失败一轮」后挡住后续请求，但那一轮本身已经让用户等满了。
 * 健康的东财接口实测 100~800ms 返回，6s 单次超时 / 9s 总时限仍有 10 倍以上余量；
 * 同时单次超时压到 6s，让 9s 预算内还有机会轮换到第二个主机，不至于只剩一个名额。
 */
export async function emFetch(url, { timeout = 6000, json = true, retries = 1, deadline } = {}) {
  const u = new URL(url);
  const key = `${u.hostname}${u.pathname}`;
  const brk = breakers.get(key);
  if (brk && brk.until > Date.now()) {
    throw new UpstreamError(`上游暂时不可用（${u.pathname} 已熔断，稍后自动重试）`);
  }
  const hosts = (HOST_ROTATION[u.hostname] ?? [u.hostname]).slice(0, 3);
  let lastErr = new UpstreamError('上游请求失败');
  const end = Date.now() + (deadline ?? Math.min(timeout * 2, 9000));

  for (let attempt = 0; attempt <= retries; attempt++) {
    for (const host of hosts) {
      const remain = end - Date.now();
      if (remain <= 0) break;
      const target = new URL(url);
      target.hostname = host;
      try {
        const out = await fetchOnce(target.toString(), Math.min(timeout, remain), json);
        breakers.delete(key);
        return out;
      } catch (e) {
        lastErr = e;
        if (e instanceof UpstreamError && e.status >= 400 && e.status < 500) throw e;
      }
    }
    if (attempt < retries && Date.now() < end) await sleep(300 * 3 ** attempt);
  }
  // 连续网络失败 → 该路径熔断一小段时间，让上层直接走缓存
  const prev = breakers.get(key);
  const fails = (prev?.fails ?? 0) + 1;
  breakers.set(key, { fails, until: fails >= BREAKER_THRESHOLD ? Date.now() + BREAKER_MS : 0 });
  throw lastErr;
}

const q = (obj) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  return sp.toString();
};

export const num = (v, digits = 2) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return digits === 0 ? Math.round(n) : Number(n.toFixed(digits));
};

/** 解析 `YYYY-MM-DD` 为毫秒时间戳（东向 8 区） */
export const parseCnDate = (s) => {
  const t = Date.parse(`${String(s).slice(0, 10)}T00:00:00+08:00`);
  return Number.isFinite(t) ? t : 0;
};

/**
 * 解析**带时分**的 K 线时间戳。
 * ------------------------------------------------------------------
 * 东财 K 线的第一列有两种形态：
 *   - 日/周/月：`2026-11-20`
 *   - 分钟线  ：`2026-11-20 09:35:00`
 *
 * 之前统一用 parseCnDate（只取前 10 位）→ 分钟线的**每一根都被截成当天 00:00**，
 * 于是 5/15/30/60 分 K 线的所有 bar 时间戳完全相同：
 * 时间轴塌缩、悬浮读数永远显示同一时刻，分钟图等于废掉。
 * （降级通道的腾讯 / 新浪解析是对的，所以只有主通道犯这个错，
 *   表现为「主通道能用时分钟线是坏的，一走降级反而好了」这种怪现象。）
 */
export const parseCnDateTime = (s) => {
  const str = String(s ?? '').trim();
  const m = str.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const hh = m[2].padStart(2, '0');
    const t = Date.parse(`${m[1]}T${hh}:${m[3]}:${m[4] ?? '00'}+08:00`);
    return Number.isFinite(t) ? t : 0;
  }
  return parseCnDate(str);
};

/** 生成 `YYYYMMDD` 字符串 */
export const fmtCnDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

/** `YYYYMMDD` → `YYYY-MM-DD`（parseCnDate 只认带横线的格式） */
export const cnDay = (s) => {
  const t = String(s ?? '').trim();
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return t;
};

/**
 * 按日期区间过滤 K 线（闭区间到当日 24:00）。
 * ------------------------------------------------------------------
 * 降级通道（腾讯 / 新浪）只能给出「最近若干根」分钟线，
 * 指定了日期区间时必须本地过滤 —— 否则会把**最近**的分时
 * 当成那一天的分时展示，数据是错的却毫无异常迹象。
 */
export function filterBarsByRange(bars, beg, end) {
  const lo = beg ? parseCnDate(cnDay(beg)) : 0;
  const hi = end ? parseCnDate(cnDay(end)) + 86400_000 : Number.MAX_SAFE_INTEGER;
  return (bars ?? []).filter((b) => {
    const t = Number(b?.t);
    if (!Number.isFinite(t) || t <= 0) return false;
    return t >= lo && t < hi;
  });
}

/* ------------------------------------------------------------------ */
/* 板块筛选表达式                                                         */
/* ------------------------------------------------------------------ */

export const BOARD_FILTERS = {
  all: 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048',
  hs: 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23',
  sh: 'm:1+t:2,m:1+t:23',
  sz: 'm:0+t:6,m:0+t:80',
  cyb: 'm:0+t:80',
  kcb: 'm:1+t:23',
  bj: 'm:0+t:81+s:2048',
  hs300: 'b:MK0021',
  zz500: 'b:MK0020',
  etf: 'b:MK0021,b:MK0022,b:MK0023,b:MK0024,b:MK0025,b:MK0026,b:MK0027,b:MK0028',
  index: 'm:1+t:1,m:0+t:5',
};

export const SORT_FIELDS = {
  pct: 'f3',
  name: 'f14',
  change: 'f4',
  price: 'f2',
  amount: 'f6',
  volume: 'f5',
  turnover: 'f8',
  amplitude: 'f7',
  pe: 'f9',
  pb: 'f23',
  marketCap: 'f20',
  floatCap: 'f21',
  volumeRatio: 'f10',
  year: 'f25',
  sixty: 'f24',
};

const LIST_FIELDS =
  'f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f13,f14,f15,f16,f17,f18,f20,f21,f23,f24,f25,f62,f100,f115';

/* ------------------------------------------------------------------ */
/* 行情                                                                   */
/* ------------------------------------------------------------------ */

function mapQuoteRow(row) {
  const secid = `${row.f13}.${row.f12}`;
  const price = num(row.f2);
  const prevClose = num(row.f18);
  /*
   * 盘前（未开盘）东财列表的 `f2`（最新价）为 0，只有 `f18`（昨收）有值。
   * 直接返回 0 会让列表显示「最新价 0.00」——会被读成「跌没了」。
   * 这里回退到昨收，并标记 stale 让界面如实说明「这是昨收价」。
   */
  const stale = price <= 0 && prevClose > 0;
  const px = stale ? prevClose : price;
  /*
   * 盘前「开盘/最高/最低」也全是 0（当日尚无成交）。
   * 直接透传 0 会让详情页出现「最高 0 / 最低 0」，属于用 0 冒充数据，
   * 这里统一用现价兜底（现价本身已经在缺价时回退到昨收）。
   */
  const high = num(row.f15) > 0 ? num(row.f15) : px;
  const low = num(row.f16) > 0 ? num(row.f16) : px;
  const open = num(row.f17) > 0 ? num(row.f17) : px;
  return {
    secid,
    code: String(row.f12 ?? ''),
    name: String(row.f14 ?? ''),
    price: px,
    change: stale ? 0 : num(row.f4),
    pct: stale ? 0 : num(row.f3),
    open,
    high,
    low,
    prevClose,
    /** 盘前无成交价时为 true：此时 price 是昨收 */
    stale,
    volume: num(row.f5, 0),
    amount: num(row.f6, 0),
    turnover: num(row.f8),
    volumeRatio: num(row.f10),
    marketCap: num(row.f20, 0),
    floatCap: num(row.f21, 0),
    pe: num(row.f9),
    /** 东财 f9 = 市盈率(动态)；降级通道新浪 per = 市盈率(静态)。口径随通道变化 */
    peCaliber: 'dynamic',
    pb: num(row.f23),
    totalShares: num(row.f84, 0),
    floatShares: num(row.f85, 0),
    _industry: row.f100 ? String(row.f100) : '',
  };
}

/**
 * 演练开关：强制走降级通道。
 * ------------------------------------------------------------------
 * 上游封禁是滚动型的，「主通道活着的时候」根本测不到降级路径长什么样，
 * 而降级路径恰恰是口径最容易出错的地方（复权口径、市盈率口径、指数串号……）。
 * 设 `TANGHULU_FORCE_FALLBACK=1` 可启动一个"永远降级"的实例做验证。
 */
const FORCE_FALLBACK = process.env.TANGHULU_FORCE_FALLBACK === '1';

export async function fetchQuote(secid) {
  if (FORCE_FALLBACK) {
    const out = await fb.fetchQuoteFallback(secid);
    return { ...out, degraded: true, degradedReason: '强制降级模式（演练）' };
  }
  const url = `${BASE_PUSH}/api/qt/stock/get?${q({
    secid,
    fields:
      'f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f84,f85,f116,f117,f162,f167,f168,f169,f170,f171,f184,f66,f69,f72,f75,f78,f81,f87,f100,f127',
  })}`;
  try {
    const body = await emFetch(url);
    const d = body?.data;
    if (!d) throw new UpstreamError(`行情为空：${secid}`);
    const dec = Number(d.f59 ?? 2);
    const scale = 10 ** dec;
    const mv = (v) => (Number.isFinite(Number(v)) ? Number(v) / scale : 0);
    const [market, code] = String(secid).split('.');
    const price = num(mv(d.f43));
    /*
     * 盘前（未开盘）东财的 `f43`（最新价）是 0，只有 `f60`（昨收）有值。
     * 直接把 0 当最新价返回，界面上就会出现「贵州茅台 0.00」——
     * 会被读成「跌没了」，而真相是「今天还没开盘」。
     *
     * 正确做法：最新价缺失时回退到**昨收**，并如实标记 stale，
     * 让前端知道这是上一交易日的收盘价。
     */
    const prevClose = num(mv(d.f60));
    const stale = price <= 0 && prevClose > 0;
    const px = stale ? prevClose : price;
    // 盘前开盘/最高/最低同样为 0（当日无成交），用现价兜底，避免界面出现「最高 0」
    const high = num(mv(d.f44)) > 0 ? num(mv(d.f44)) : px;
    const low = num(mv(d.f45)) > 0 ? num(mv(d.f45)) : px;
    const open = num(mv(d.f46)) > 0 ? num(mv(d.f46)) : px;
    return {
      secid,
      code: String(d.f57 ?? code ?? ''),
      name: String(d.f58 ?? ''),
      price: px,
      change: stale ? 0 : num(mv(d.f169)),
      pct: stale ? 0 : num(mv(d.f170)),
      open,
      high,
      low,
      prevClose,
      /** 盘前无成交价时为 true：此时 price 是昨收，涨跌幅按 0 处理 */
      stale,
      volume: num(d.f47, 0),
      amount: num(d.f48, 0),
      turnover: num(mv(d.f168)),
      volumeRatio: num(mv(d.f50)),
      marketCap: num(d.f116, 0),
      floatCap: num(d.f117, 0),
      pe: num(mv(d.f162)),
      /** 东财 f162 = 市盈率(动态)；降级通道新浪 per = 市盈率(静态)。口径随通道变化 */
      peCaliber: 'dynamic',
      pb: num(mv(d.f167)),
      totalShares: num(d.f84, 0),
      floatShares: num(d.f85, 0),
      _mainNetInflow: num(d.f62, 0),
      _mainNetRatio: num(d.f184),
    };
  } catch (e) {
    /*
     * 报价数据源链：东财主通道（本函数上半段）→ 腾讯 → 新浪 → 本地通达信。
     * vipdoc 是盘后快照，没有实时 tick；本地源只在在线源全失败时兜底，
     * 并在返回体里带 quoteDate / note，绝不冒充实时行情。
     */
    let out;
    try {
      out = await fb.fetchQuoteFallback(secid);
    } catch (fbErr) {
      try {
        out = tdx.fetchTdxQuote(secid);
      } catch (tdxErr) {
        console.error('[quote] 全部数据源失败: %s', `${fbErr.message} / ${tdxErr.message}`);
        throw new UpstreamError(`行情全部数据源失败：${fbErr.message} / ${tdxErr.message}`);
      }
    }
    return { ...out, degraded: true, degradedReason: String(e.message) };
  }
}

export async function fetchQuotes(secids) {
  try {
    const results = await Promise.allSettled(secids.map((s) => fetchQuote(s)));
    return results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  } catch (e) {
    void e;
    const rows = await fb.fetchQuotesFallback(secids);
    return rows.map((r) => ({ ...r, degraded: true }));
  }
}

export async function fetchList({ board = 'all', sort = 'pct', page = 1, size = 50, asc = false }) {
  if (FORCE_FALLBACK) {
    const out = await fb.fetchListFallback({ board, sort, page, size, asc });
    return { ...out, degraded: true, degradedReason: '强制降级模式（演练）' };
  }
  const fs = BOARD_FILTERS[board] ?? BOARD_FILTERS.all;
  const fid = SORT_FIELDS[sort] ?? 'f3';
  try {
    if (size <= CLIST_PAGE_MAX) {
      // 快路径：单页直接取上游
      const { rows, total } = await clistPage({ fs, fid, po: asc ? 0 : 1, pn: page });
      return { total, items: rows.map(toListItem) };
    }
    /*
     * 大页必须走全市场缓存：上游单页上限 100（见 CLIST_PAGE_MAX），
     * 直接传 pz=6000 只会拿到 100 条而且不报错 —— 属于静默截断。
     */
    const mkt = await fetchFullMarket(fs);
    const sorted = sortRawRows(mkt.rows, fid, asc);
    const start = (page - 1) * size;
    return {
      total: mkt.total,
      items: sorted.slice(start, start + size).map(toListItem),
    };
  } catch (e) {
    // clist 路径被上游按 IP 限流时，走公开备用通道（结构完全一致）
    const out = await fb.fetchListFallback({ board, sort, page, size, asc });
    return { ...out, degraded: true, degradedReason: String(e.message) };
  }
}

/**
 * 东财 clist 单页硬上限（实测值，不是文档值）。
 * ------------------------------------------------------------------
 * pz 传 200 / 500 / 1000 / 6000 一律只返回 100 条，而 total 有近 6000。
 * 也就是说「一次要 6000 条」不会报错，只会**静默截断**成 100 条。
 *
 * 真实后果：筛选器 / 热力图按 500 条一页翻页时
 *   - 每页实际只有 100 条，10 页只覆盖了全市场前 1000 只；
 *   - 页码也被压缩了（pn=2 拿到的是第 101~200 条，而不是第 501~1000 条）。
 * 要覆盖全市场，只能按 100 条一页把上游翻完，再在内存里排序分页。
 */
const CLIST_PAGE_MAX = 100;

/** 并发受限的批量执行（单项失败不拖垮整批） */
async function withConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      try {
        out[i] = await fn(items[i], i);
      } catch {
        out[i] = null;
      }
    }
  });
  await Promise.all(workers);
  return out;
}

/** 拉一页东财 clist 的原始行 */
async function clistPage({ fs, fid, po, pn }) {
  const url = `${BASE_PUSH}/api/qt/clist/get?${q({
    pn,
    pz: CLIST_PAGE_MAX,
    po,
    np: 1,
    fltt: 2,
    invt: 2,
    fid,
    fs,
    fields: LIST_FIELDS,
    _: Date.now(),
  })}`;
  const body = await emFetch(url);
  const diff = body?.data?.diff;
  if (!diff) throw new UpstreamError('行情列表为空');
  const rows = Array.isArray(diff) ? diff : Object.values(diff);
  return { rows, total: Number(body?.data?.total ?? rows.length) };
}

/** 原始行 → 列表项（行业字段单独拆出来，与东财口径一致） */
function toListItem(row) {
  const { _industry, ...rest } = mapQuoteRow(row);
  return { ...rest, industry: _industry || undefined };
}

/** 按东财原始字段排序（f3 = 涨跌幅、f6 = 成交额、f14 = 名称…） */
function sortRawRows(rows, fid, asc) {
  const isText = fid === 'f14';
  return [...rows].sort((a, b) => {
    let cmp;
    if (isText) {
      cmp = String(a[fid] ?? '').localeCompare(String(b[fid] ?? ''), 'zh-CN');
    } else {
      cmp = Number(a[fid] ?? 0) - Number(b[fid] ?? 0);
    }
    if (!Number.isFinite(cmp) || cmp === 0) {
      return String(a.f12 ?? '').localeCompare(String(b.f12 ?? ''));
    }
    return asc ? cmp : -cmp;
  });
}

/** 全市场清单缓存（按板块过滤表达式分桶） */
const fullMarketCache = new Map(); // fs -> { at, rows, total }
const fullMarketPending = new Map(); // fs -> Promise

/**
 * 全市场清单：按 100 条一页把东财 clist 翻完，缓存 60 秒。
 * ------------------------------------------------------------------
 * 只有「一页超过 100 条」的请求才会走到这里（筛选器 500/页、热力图 500/页、
 * 首页缩略图 400 条、布局页 600 条）。翻页 8 并发，单次约 2~4 秒；
 * 之后 60 秒内的分页请求都从内存里排序切片，不再打上游。
 */
export async function fetchFullMarket(fs, { ttl = 60_000 } = {}) {
  const hit = fullMarketCache.get(fs);
  if (hit && Date.now() - hit.at < ttl) return hit;
  const pending = fullMarketPending.get(fs);
  if (pending) return pending;

  const task = (async () => {
    const first = await clistPage({ fs, fid: 'f3', po: 1, pn: 1 });
    const pages = Math.max(1, Math.ceil(first.total / CLIST_PAGE_MAX));
    const rest = await withConcurrency(
      Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
      8,
      async (p) => {
        try {
          const r = await clistPage({ fs, fid: 'f3', po: 1, pn: p });
          return r.rows;
        } catch {
          return [];
        }
      },
    );
    const rows = [first.rows, ...rest.filter(Boolean).flat()];
    const value = { at: Date.now(), rows, total: first.total };
    fullMarketCache.set(fs, value);
    return value;
  })();

  fullMarketPending.set(fs, task);
  try {
    return await task;
  } finally {
    fullMarketPending.delete(fs);
  }
}

/** 全市场快照（用于涨跌家数统计） */
export async function fetchMarketSnapshot() {
  const fs = BOARD_FILTERS.all;
  try {
    /*
     * 走全市场缓存而不是「pz=6000 一次拉完」：
     * 东财 clist 单页上限 100 条，pz=6000 也只回 100 条且不报错 ——
     * 那样涨跌家数就变成「100 只股票里的涨跌家数」，而不是全市场的。
     */
    const mkt = await fetchFullMarket(fs);
    return mkt.rows.map((r) => ({
      f2: r.f2,
      f3: r.f3,
      f6: r.f6,
      f12: r.f12,
      f13: r.f13,
      f14: r.f14,
      f100: r.f100,
    }));
  } catch (e) {
    void e;
    return fb.fetchMarketSnapshotFallback();
  }
}

/* ------------------------------------------------------------------ */
/* 标的搜索                                                              */
/* ------------------------------------------------------------------ */

const BASE_SUGGEST = 'https://searchapi.eastmoney.com';
/** 东财 suggest 网页端固定 token（公开接口常量） */
const SUGGEST_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';
const BASE_SINA_SUGGEST = 'https://suggest3.sinajs.cn/suggest/type=11,12,13,14,15&key=';

/**
 * 标的关键字搜索（代码 / 名称 / 拼音）。
 * ------------------------------------------------------------------
 * 原来这里用「拉全市场清单再本地匹配」，有两个致命问题：
 *   - 东财 clist 单页上限 100 条（见 CLIST_PAGE_MAX），主通道可用时
 *     清单里只有前 100 只 —— 「凡拓数创」这种排在后面的**永远搜不到**（实测 0 条）；
 *   - 降级通道的新浪清单虽然全量，但不支持拼音。
 *
 * 现在改成三级：东财 suggest（覆盖全市场 + 支持拼音）→ 新浪 suggest → 全市场清单兜底。
 */
export async function searchSymbols(keyword, limit = 20) {
  const kw = String(keyword ?? '').trim();
  if (!kw) return [];

  /* ① 东财 suggest */
  try {
    const url = `${BASE_SUGGEST}/api/suggest/get?${q({
      input: kw,
      type: 14,
      token: SUGGEST_TOKEN,
      count: Math.min(Math.max(limit, 5), 20),
      _: Date.now(),
    })}`;
    const body = await emFetch(url, { timeout: 5000 });
    const rows = Array.isArray(body?.QuotationCodeTable?.Data)
      ? body.QuotationCodeTable.Data
      : [];
    const out = rows.map(emSuggestToSecurity).filter(Boolean);
    if (out.length) return dedupeSecurities(out).slice(0, limit);
  } catch {
    /* 落到新浪 suggest */
  }

  /* ② 新浪 suggest（GBK） */
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(`${BASE_SINA_SUGGEST}${encodeURIComponent(kw)}`, {
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, Referer: 'https://finance.sina.com.cn/' },
      });
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        const text = new TextDecoder('gbk').decode(buf);
        const m = text.match(/="([^"]*)"/);
        if (m) {
          const out = sinaSuggestToSecurities(m[1]);
          if (out.length) return dedupeSecurities(out).slice(0, limit);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    /* 落到本地全市场清单 */
  }

  /* ③ 全市场清单兜底（代码 / 名称，不支持拼音） */
  return fb.fetchSearchFallback(kw, limit);
}

/** 按 secid 去重 */
function dedupeSecurities(list) {
  const seen = new Set();
  const out = [];
  for (const s of list) {
    if (seen.has(s.secid)) continue;
    seen.add(s.secid);
    out.push(s);
  }
  return out;
}

/** 东财 suggest 行 → 标的 */
function emSuggestToSecurity(r) {
  const code = String(r?.Code ?? '').trim();
  if (!code) return null;
  const quoteId = String(r.QuoteID ?? '').trim();
  const market = String(r.MktNum ?? (quoteId.startsWith('1.') ? '1' : '0')).trim();
  const secid = /^\d+\.\w+$/.test(quoteId) ? quoteId : `${market}.${code}`;
  return {
    secid,
    code,
    name: String(r.Name ?? '').trim(),
    market: secid.slice(0, 1),
    kind: kindOfSecurity(String(r.SecurityTypeName ?? ''), code),
  };
}

/** 新浪 suggest 行（逗号分隔）→ 标的列表 */
function sinaSuggestToSecurities(line) {
  const p = String(line).split(',');
  const out = [];
  // 新浪每行一个标的，字段：名称,市场码,代码,符号,拼音,,类型,数量…
  const name = (p[0] || '').trim();
  const code = (p[2] || '').trim();
  const symbol = (p[3] || '').trim();
  const type = (p[6] || '').trim();
  if (!code || !symbol) return out;
  const market = symbol.startsWith('sh') ? '1' : '0';
  out.push({
    secid: `${market}.${code}`,
    code,
    name,
    market,
    kind: kindOfSecurity(type, code),
  });
  return out;
}

/** 按交易所类型判定标的类别 */
function kindOfSecurity(typeName, code) {
  const t = String(typeName || '');
  if (t.includes('指数')) return 'index';
  if (t.includes('ETF')) return 'etf';
  if (t.includes('基金') || t.includes('LOF')) return 'fund';
  return 'stock';
}

/* ------------------------------------------------------------------ */
/* K 线                                                                   */
/* ------------------------------------------------------------------ */

/**
 * 只保留最后 limit 根。
 *
 * 为什么必须本地截断：
 * 东财 push2his 在 `beg=0&end=20500101` 的「全历史」模式下**不认 lmt** ——
 * 实测沪深300 返回 5319 根（2005-01-03 起）、创业板指 4005 根（2010-05-31 起）。
 * 如果直接把上游结果透传出去：
 *   1. 调用方要的「最近 N 根」变成了「十几年的全历史」；
 *   2. 会员档位的「历史 K 线根数」额度形同虚设（前端限了、后端不限）；
 *   3. 任何依赖「样本长度」的归一化（例如市场风格页的相对强弱基准）
 *      会随历史长度漂移 —— 刷新一次曲线形状就变。
 *
 * 所以：**上游给多少都只留最后 limit 根**（历史不足 limit 根时全部保留）。
 */
export function takeLastBars(bars, limit) {
  const list = Array.isArray(bars) ? bars : [];
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) return list;
  return list.length > n ? list.slice(list.length - n) : list;
}

/**
 * K 线主入口：本地通达信 → 腾讯 → 新浪 → 东财（最后兜底）。
 * ------------------------------------------------------------------
 * 与 deepthinkcomp_stock 的优先级一致：历史 K 线由本地 .day/.lc1 提供，
 * 在线通道只在本地缺失 / 区间无数据时接管。东财保留为最后一级，
 * 覆盖板块指数与本地未同步的极新标的，避免功能回退。
 *
 * `TANGHULU_FORCE_FALLBACK=1` 演练模式下跳过本地源，专门验证在线降级链。
 */
export async function fetchKline({ secid, klt = 101, fqt = 1, limit = 1200, beg = '', end = '' }) {
  const isBoard = String(secid).startsWith('90.');

  /* 第 1 级：本地通达信（个股 / 指数；日/周/月/分钟） */
  if (!isBoard && !FORCE_FALLBACK) {
    try {
      const out = tdx.fetchTdxKline({ secid, klt, fqt, limit, beg, end });
      if (out?.bars?.length) return out;
    } catch (e) {
      console.warn(`[kline] 本地通达信不可用（${e.message}），转腾讯/新浪`);
    }
  }

  /* 第 2 级：腾讯 → 新浪（既有降级通道，内部含主机熔断与条数择优） */
  if (!isBoard && !FORCE_FALLBACK) {
    try {
      const out = await fb.fetchKlineFallback({ secid, klt, fqt, limit });
      const bars = beg || end ? filterBarsByRange(out.bars, beg, end) : takeLastBars(out.bars, limit);
      if (bars.length) {
        return { ...out, bars, degraded: true, degradedReason: '本地通达信与东财暂不可用' };
      }
    } catch (e) {
      console.warn(`[kline] 腾讯/新浪不可用（${e.message}），转东财`);
    }
  }

  /* 第 3 级：东财原主通道（板块也走这里，内部仍保留腾讯/新浪兜底） */
  return fetchKlineEastmoney({ secid, klt, fqt, limit, beg, end });
}

/** 东财 push2his K 线通道（原主通道，现作为最后一级兜底） */
async function fetchKlineEastmoney({ secid, klt = 101, fqt = 1, limit = 1200, beg = '', end = '' }) {
  const ranged = !!(beg || end);
  // beg/end 优先级高于 lmt，必须按需回溯区间，否则会一次拉回全部历史
  const spanDays = Math.ceil(limit * 1.5) + 40;
  const begMs = Date.now() - spanDays * 86400_000;
  const mkUrl = (withRange) =>
    `${BASE_PUSH_HIS}/api/qt/stock/kline/get?${q({
      secid,
      klt,
      fqt,
      beg: withRange ? (beg || fmtCnDate(begMs)) : '0',
      end: withRange ? (end || fmtCnDate(Date.now())) : '20500101',
      lmt: withRange ? limit : Math.min(Math.max(limit, 600), 6000),
      fields1: 'f1,f2,f3,f4,f5,f6',
      fields2: 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',
    })}`;

  const parse = (d) =>
    d.klines.map((line) => {
      const p = line.split(',');
      return {
        // 分钟线必须带上时分（parseCnDate 会把时分截掉）
        t: parseCnDateTime(p[0]),
        open: num(p[1]),
        close: num(p[2]),
        high: num(p[3]),
        low: num(p[4]),
        volume: num(p[5], 0),
        amount: num(p[6], 0),
        pct: num(p[8]),
        turnover: num(p[10]),
      };
    })
      // 上游偶尔会返回占位行（停牌 / 字段缺失，OHLC 全为 0）。
      // 直接透传会让整段 K 线画不出来（价格区间被 0 拉平），必须在这里丢掉。
      .filter((b) => Number.isFinite(b.close) && b.close > 0);

  let body;
  try {
    body = await emFetch(mkUrl(ranged));
    /*
     * 上游对分钟线的 beg/end **只在它自己保留的窗口内有效**：
     * 实测 push2his 的 5/15/60 分钟线只回溯到最近约 30 个交易日（1512 根），
     * 指定更早的日期会返回**空**（不是报错，就是空数组）。
     * 所以区间取不到时改成「取整段 + 本地过滤」，
     * 这样窗口内的日期照样能拿到分时。
     */
    if (ranged && !(body?.data?.klines?.length)) {
      body = await emFetch(mkUrl(false));
    }
  } catch (e) {
    // push2his 被限流时：个股/指数走腾讯 K 线，板块用成分股合成指数
    const isBoard = String(secid).startsWith('90.');
    const out = isBoard
      ? await fb.fetchBoardKlineFallback({ secid, limit: Math.min(limit, 600) })
      : await fb.fetchKlineFallback({ secid, klt, fqt, limit });
    /*
     * 指定了日期区间时，降级通道只有「最近若干根」，
     * 必须本地按区间过滤 —— 否则会把最近的分时当成那一天的分时（数据是错的）。
     */
    const bars = ranged ? filterBarsByRange(out.bars, beg, end) : takeLastBars(out.bars, limit);
    return { ...out, bars, degraded: true, degradedReason: String(e.message) };
  }

  const d = body?.data;
  const all = parse(d ?? { klines: [] });
  /*
   * 上游在「全历史」模式下不认 lmt（见 takeLastBars 的注释），
   * 所以非区间请求必须本地截断到最近 limit 根 —— 这是「最近 N 根」契约的唯一保证点。
   */
  const bars = ranged ? filterBarsByRange(all, beg, end) : takeLastBars(all, limit);
  if (!bars.length) {
    if (ranged) {
      /*
       * 指定了区间却真的没有数据（如该日早于上游分钟线保留窗口）：
       * **如实返回空数组**，由页面显示「该日分时数据不可用」，
       * 绝不用最近的分时冒充那一天的分时。
       */
      const code = String(secid).split('.')[1] ?? '';
      return {
        secid,
        code: String(d?.code ?? code ?? ''),
        name: String(d?.name ?? ''),
        klt: Number(klt),
        fqt: Number(fqt),
        bars: [],
        prevClose: 0,
        note: '该区间没有分钟线数据',
      };
    }
    throw new UpstreamError(`K 线为空：${secid}`);
  }
  const [market, code] = String(secid).split('.');
  return {
    secid,
    code: String(d?.code ?? code ?? ''),
    name: String(d?.name ?? ''),
    klt: Number(klt),
    fqt: Number(fqt),
    bars,
    /*
     * 只有 1 根 bar 时**不能**拿 bars[0].open 当昨收：
     * IPO 首日的开盘价（实测 N傲拓 80.00）与真实昨收（发行价 18.18）完全不同，
     * 会让 K 线涨跌幅显示 0.00%、与行情快照的 +304.13% 自相矛盾。
     * 如实置 0（未知），由前端用已加载的 quote.prevClose 修正首根 bar 的 pct。
     */
    prevClose: bars.length > 1 ? bars[bars.length - 2].close : 0,
    ...(bars.length === 1 ? { prevCloseUnknown: true } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* 板块                                                                   */
/* ------------------------------------------------------------------ */

/**
 * 进程内的板块数据缓存。
 *
 * 为什么需要它：板块列表的**真实成本**不是那一次请求，
 * 而是「每次调用都要先撞一次被封的上游（最长 9 秒），再跑一遍降级聚合（1~2 秒）」。
 * 而板块数据在几十秒内不会变，却在三个地方被反复调用：
 *   - `/api/boards` 路由
 *   - `fetchPeers()`（F10 同行对比）
 *   - `fetchIndustryGraph()`（行业图谱，行业 + 概念各一次）
 * 不缓存的话，F10 页面就是 7 个并行请求（~9s）**再串行**加上同行对比的两次上游（~18s），
 * 实测 27.9 秒。
 */
const boardsCache = new Map(); // key -> { at, value }
const membersCache = new Map(); // key -> { at, value }

/** 进程内缓存包装（带 TTL） */
async function memoUp(cache, key, ttl, loader) {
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

export async function fetchBoards(type = 'industry') {
  return memoUp(boardsCache, `boards:${type}`, 30_000, () => fetchBoardsUncached(type));
}

async function fetchBoardsUncached(type) {
  const fs = type === 'concept' ? 'm:90+t:3+f:!50' : type === 'region' ? 'm:90+t:1+f:!50' : 'm:90+t:2+f:!50';
  const url = `${BASE_PUSH}/api/qt/clist/get?${q({
    pn: 1,
    pz: 500,
    po: 1,
    np: 1,
    fltt: 2,
    invt: 2,
    fid: 'f3',
    fs,
    fields: 'f2,f3,f4,f6,f8,f12,f13,f14,f62,f104,f105,f128,f136,f140',
  })}`;
  try {
    const body = await emFetch(url);
    const diff = body?.data?.diff;
    const rows = Array.isArray(diff) ? diff : Object.values(diff ?? {});
    return rows.map((r) => ({
      secid: `${r.f13}.${r.f12}`,
      code: String(r.f12 ?? ''),
      name: String(r.f14 ?? ''),
      type: type === 'concept' ? 'concept' : type === 'region' ? 'region' : 'industry',
      pct: num(r.f3),
      price: num(r.f2),
      change: num(r.f4),
      amount: num(r.f6, 0),
      upCount: num(r.f104, 0),
      downCount: num(r.f105, 0),
      leaderName: String(r.f128 ?? ''),
      leaderPct: num(r.f136),
      mainNetInflow: num(r.f62, 0),
    }));
  } catch (e) {
    // clist 路径被限流时，用 F10 板块宇宙 + push2 单板块行情还原
    const out = await fb.fetchBoardsFallback(type);
    return out.map((b) => ({ ...b, degraded: true, degradedReason: String(e.message) }));
  }
}

export async function fetchBoardMembers(secid, limit = 100) {
  return memoUp(membersCache, `members:${secid}:${limit}`, 30_000, () => fetchBoardMembersUncached(secid, limit));
}

async function fetchBoardMembersUncached(secid, limit) {
  const url = `${BASE_PUSH}/api/qt/clist/get?${q({
    pn: 1,
    pz: limit,
    po: 1,
    np: 1,
    fltt: 2,
    invt: 2,
    fid: 'f3',
    fs: `b:${String(secid).split('.')[1]}`,
    fields: LIST_FIELDS,
  })}`;
  try {
    const body = await emFetch(url);
    const diff = body?.data?.diff;
    const rows = Array.isArray(diff) ? diff : Object.values(diff ?? {});
    return rows.map(mapQuoteRow).map(({ _industry, ...r }) => ({ ...r, industry: _industry || undefined }));
  } catch (e) {
    void e;
    return fb.fetchBoardMembersFallback(secid, limit);
  }
}

/* ------------------------------------------------------------------ */
/* 龙虎榜                                                                 */
/* ------------------------------------------------------------------ */

export async function fetchDragonTiger(date) {
  const filter = date ? `(TRADE_DATE%3D%27${date}%27)` : '';
  const url = `${BASE_DC_WEB}/api/data/v1/get?${q({
    reportName: 'RPT_DAILYBILLBOARD_DETAILSNEW',
    columns: 'ALL',
    filter,
    pageNumber: 1,
    pageSize: 120,
    sortColumns: 'TRADE_DATE,BILLBOARD_NET_AMT',
    sortTypes: '-1,-1',
    source: 'WEB',
    client: 'WEB',
  })}`;
  const body = await emFetch(url);
  const rows = body?.result?.data ?? [];
  return rows.map((r) => {
    const code = String(r.SECURITY_CODE ?? '');
    const market = code.startsWith('6') || code.startsWith('9') ? 1 : 0;
    return {
      code,
      name: String(r.SECURITY_NAME_ABBR ?? ''),
      secid: `${market}.${code}`,
      reason: String(r.EXPLANATION ?? r.EXPLAIN ?? ''),
      buyAmount: num(r.BILLBOARD_BUY_AMT ?? r.SUM_BUY_AMT, 0),
      sellAmount: num(r.BILLBOARD_SELL_AMT ?? r.SUM_SELL_AMT, 0),
      netAmount: num(r.BILLBOARD_NET_AMT ?? r.NET_BS_AMT, 0),
      buyRatio: num(r.BUY_RATIO ?? r.DEAL_AMOUNT_RATIO),
      turnover: num(r.TURNOVERRATE),
      pct: num(r.CHANGE_RATE),
      times: num(r.TIMECOUNT ?? r.BILLBOARD_COUNT, 0),
    };
  });
}

/* ------------------------------------------------------------------ */
/* 资金流向                                                               */
/* ------------------------------------------------------------------ */

/**
 * 当日成交额（元）——「主力净占比」的分母。
 * ------------------------------------------------------------------
 * 东财 `fflow/kline/get` **不返回占比列**（实测只有「日期 + 5 个净额」共 6 列），
 * 带 f57 占比的是 `fflow/daykline/get`，但那个接口**只含已收盘的交易日**，
 * 当天盘中拿不到 —— 于是「主力净占比」既没有上游原值、也没有当天口径。
 *
 * 正确做法：主力净占比 = 主力净额 ÷ **当日成交额**（这正是东财 f57 的定义）。
 * 成交额从日 K 线里取（同一份 K 线，顺带能按日期对齐，避免跨日错配）。
 */
async function fetchTurnoverAmount(secid, dayCn) {
  const url = `${BASE_PUSH_HIS}/api/qt/stock/kline/get?${q({
    secid,
    klt: 101,
    fqt: 1,
    beg: '0',
    end: '20500101',
    lmt: 8,
    fields1: 'f1,f2,f3,f4,f5,f6',
    fields2: 'f51,f52,f53,f54,f55,f56,f57',
  })}`;
  try {
    const body = await emFetch(url);
    const ks = body?.data?.klines ?? [];
    if (!ks.length) return 0;
    // 按日期对齐：优先取与资金流同一天的那根；取不到就退回最后一根
    const hit = ks.find((line) => {
      const d = String(line).slice(0, 10);
      return dayCn && d === dayCn;
    });
    const last = hit ?? ks[ks.length - 1];
    const p = String(last).split(',');
    return num(p[6], 0);
  } catch {
    return 0;
  }
}

export async function fetchCapitalFlow(secid) {
  const url = `${BASE_PUSH_HIS}/api/qt/stock/fflow/kline/get?${q({
    secid,
    fields1: 'f1,f2,f3,f7',
    fields2: 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65',
    klt: 101,
    lmt: 120,
  })}`;
  let body;
  try {
    body = await emFetch(url);
  } catch (e) {
    // push2his 与 push2 同族，会被上游按 IP 级封禁。被封时用新浪资金流接口还原，
    // 结构一致（多出 source / degraded 标记），页面据此标注口径来源。
    const out = await fb.fetchCapitalFlowFallback(secid);
    return { ...out, degraded: true, degradedReason: String(e.message) };
  }
  const klines = body?.data?.klines ?? [];
  const points = klines.map((line) => {
    const p = line.split(',');
    return {
      t: parseCnDate(p[0]),
      main: num(p[1], 0),
      small: num(p[2], 0),
      medium: num(p[3], 0),
      large: num(p[4], 0),
      superLarge: num(p[5], 0),
      /**
       * f57 = 上游自己算的「主力净流入净占比」（主力净额 ÷ 成交额）。
       * 但 `fflow/kline/get` 实测**根本不返回这一列**（响应只有 6 列），
       * 所以这里通常拿不到，需要用当日成交额在下面按同口径算出来。
       */
      mainRatio: p[6] === undefined || p[6] === '' ? null : num(p[6]),
    };
  });
  const today = points[points.length - 1] ?? { main: 0, small: 0, medium: 0, large: 0, superLarge: 0, mainRatio: null, t: 0 };
  const dayCn = today.t ? new Date(today.t + 8 * 3600_000).toISOString().slice(0, 10) : '';

  /*
   * 「主力净占比」= 主力净额 ÷ 当日成交额（东财 f57 的定义）。
   * 口径来源必须如实标注：
   *   upstream   上游直接给了 f57；
   *   equivalent 上游没给，但本地按**同一口径**算出（主力净额 ÷ 成交额），
   *              与东财 f57 可直接比较；
   *   derived    连成交额都拿不到时的兜底算式（分母是「各单类净额绝对值之和」），
   *              与成交额口径不同，界面必须标出来。
   */
  let mainRatio = today.mainRatio;
  let ratioSource = 'upstream';
  if (mainRatio === null) {
    const amount = await fetchTurnoverAmount(secid, dayCn);
    if (amount > 0) {
      mainRatio = Number(((today.main / amount) * 100).toFixed(2));
      ratioSource = 'equivalent';
    } else {
      const denom =
        Math.abs(today.superLarge) + Math.abs(today.large) + Math.abs(today.medium) + Math.abs(today.small);
      // 分母为 0 时如实置 null（页面显示「—」），不用 0 冒充「占比 0%」
      mainRatio = denom ? Number(((today.main / denom) * 100).toFixed(2)) : null;
      ratioSource = 'derived';
    }
  }
  return {
    secid,
    name: String(body?.data?.name ?? ''),
    main: today.main,
    superLarge: today.superLarge,
    large: today.large,
    medium: today.medium,
    small: today.small,
    mainRatio,
    /**
     * 占比口径：
     * - upstream   = 东财 f57 原值；
     * - equivalent = 本地按同口径（主力净额 ÷ 成交额）算出；
     * - derived    = 本地兜底算式（分母与成交额口径不同）。
     */
    ratioSource,
    points,
  };
}

/* ------------------------------------------------------------------ */
/* 涨停 / 跌停 / 炸板池                                                   */
/* ------------------------------------------------------------------ */

async function fetchPool(kind, date) {
  const endpoint = {
    zt: 'getTopicZTPool',
    dt: 'getTopicDTPool',
    zb: 'getTopicZBPool',
  }[kind];
  const url = `${BASE_PUSH_EX}/${endpoint}?${q({
    ut: '7eea3edcaed734bea9cbfc24409ed989',
    dpt: 'wz.ztzt',
    Pageindex: 0,
    pagesize: 200,
    sort: 'fbt:asc',
    date,
  })}`;
  const body = await emFetch(url);
  return body?.data?.pool ?? [];
}

function fmtDate(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

export async function fetchLimitPools() {
  let zt = [];
  let dt = [];
  let zb = [];
  let date = fmtDate(new Date());
  for (let i = 0; i < 8 && zt.length === 0; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const ds = fmtDate(d);
    try {
      zt = await fetchPool('zt', ds);
      dt = await fetchPool('dt', ds);
      zb = await fetchPool('zb', ds);
      date = ds;
      if (zt.length === 0 && dt.length === 0) continue;
      break;
    } catch {
      /* 继续回溯日期 */
    }
  }
  const map = (row) => ({
    code: String(row.c ?? ''),
    name: String(row.n ?? ''),
    secid: `${row.m}.${row.c}`,
    price: num(row.p, 3),
    pct: num(row.zdp),
    amount: num(row.amount, 0),
    floatCap: num(row.ltsz, 0),
    marketCap: num(row.tshare, 0),
    turnover: num(row.hs),
    /** 连板数 */
    consecutive: num(row.lbc, 0),
    /** 首次封板时间 */
    firstSealTime: num(row.fbt, 0),
    /** 封单资金 */
    sealAmount: num(row.fund, 0),
    /** 炸板次数 */
    brokenTimes: num(row.zbc, 0),
    industry: String(row.hybk ?? ''),
    /** 统计天数 */
    statDays: num(row.zttj?.days, 0),
    statCount: num(row.zttj?.ct, 0),
  });
  return {
    date,
    limitUp: zt.map(map),
    limitDown: dt.map(map),
    broken: zb.map(map),
  };
}

/* ------------------------------------------------------------------ */
/* F10 财报                                                               */
/* ------------------------------------------------------------------ */

async function dcReport(
  reportName,
  filter,
  { pageSize = 20, sort = 'REPORT_DATE', desc = true, sortTypes = null } = {},
) {
  const url = `${BASE_DC}/securities/api/data/v1/get?${q({
    reportName,
    columns: 'ALL',
    filter,
    pageNumber: 1,
    pageSize,
    sortColumns: sort,
    sortTypes: sortTypes ?? (desc ? '-1' : '1'),
    source: 'HSF10',
    client: 'PC',
  })}`;
  const body = await emFetch(url);
  return body?.result?.data ?? [];
}

function secucodeOf(secid) {
  const [market, code] = String(secid).split('.');
  return market === '1' ? `${code}.SH` : `${code}.SZ`;
}

/** 东财 F10 使用的证券代码写法，如 SH600519 */
function emCodeOf(secid) {
  const [market, code] = String(secid).split('.');
  return `${market === '1' ? 'SH' : 'SZ'}${code}`;
}

export async function fetchFundamentals(secid) {
  const secu = secucodeOf(secid);
  // filter 必须是原始字符串，由 q() 统一编码，避免二次编码
  const filter = `(SECUCODE="${secu}")`;

  const [income, balance, cashflow, holders, mainop, company, quote] = await Promise.all([
    dcReport('RPT_DMSK_FN_INCOME', filter, { pageSize: 12 }).catch(() => []),
    dcReport('RPT_DMSK_FN_BALANCE', filter, { pageSize: 12 }).catch(() => []),
    dcReport('RPT_DMSK_FN_CASHFLOW', filter, { pageSize: 12 }).catch(() => []),
    dcReport('RPT_F10_EH_FREEHOLDERS', filter, {
      pageSize: 20,
      sort: 'END_DATE,HOLDER_RANK',
      sortTypes: '-1,1',
    }).catch(() => []),
    dcReport('RPT_F10_FN_MAINOP', filter, { pageSize: 60, sort: 'REPORT_DATE,MAINOP_TYPE', sortTypes: '-1,1' }).catch(() => []),
    emFetch(`${BASE_EMWEB}/PC_HSF10/CompanySurvey/PageAjax?code=${emCodeOf(secid)}`).catch(() => null),
    fetchQuote(secid).catch(() => null),
  ]);

  const jbzl = company?.jbzl?.[0] ?? {};
  const totalShares = num(jbzl.TOTAL_SHARES, 0) || num(quote?.totalShares, 0);

  const periods = buildPeriods(income, balance, cashflow, totalShares);
  const segments = buildSegments(mainop);
  const holderList = buildHolders(holders);

  const industry = String(jbzl.EM2016 ?? '').split('-').pop() || periods[0]?.industry || '';
  const name = String(jbzl.SECURITY_NAME_ABBR ?? periods[0]?.name ?? quote?.name ?? '');

  const peers = await fetchPeers(industry, secid).catch(() => []);

  return {
    secid,
    code: String(secu.split('.')[0]),
    name,
    industry,
    mainBusiness: String(jbzl.BUSINESS_SCOPE ?? jbzl.ORG_PROFILE ?? ''),
    listDate: String(jbzl.LISTING_DATE ?? ''),
    totalShares,
    floatShares: num(jbzl.FREE_SHARES, 0) || num(quote?.floatShares, 0),
    employees: num(jbzl.EMPLOYEES, 0) || null,
    website: String(jbzl.ORG_URL ?? ''),
    periods,
    segments,
    holders: holderList,
    peers,
    fiveForces: estimateFiveForces(segments, periods),
    updatedAt: Date.now(),
  };
}

/**
 * 同行对比：取同行业板块成分股。
 *
 * 它是 F10 页面里的**可选块**，不能让它拖垮整页：
 * 原本是 `fetchBoards` → `fetchBoardMembers` 两次**串行**上游，
 * 每次最长 9 秒，叠加后 F10 整页要 28 秒。
 * 现在：
 *   1) 板块列表走进程内缓存（同进程内第二次调用 0ms）；
 *   2) 额外加一层 5 秒预算，超时就返回空数组（页面显示「—」，不假装有数据）。
 */
async function fetchPeers(industry, selfSecid) {
  if (!industry) return [];
  const peers = await Promise.race([
    fetchPeersInner(industry, selfSecid),
    new Promise((r) => setTimeout(() => r([]), 5000)),
  ]);
  return Array.isArray(peers) ? peers : [];
}

/**
 * 板块名归一化。
 *
 * F10 行业字段（EM2016）给的是「食品饮料-白酒Ⅱ」，取末段得「白酒Ⅱ」；
 * 板块宇宙里的行业板块名也是「白酒Ⅱ」——
 * 但同一层级在不同来源下可能带/不带罗马数字后缀（「白酒」/「白酒Ⅱ」），
 * 直接比字符串会匹配不上，于是「同行对比」永远是空的。
 * 这里去掉空白与罗马数字后缀后再比。
 */
export function normalizeIndustryName(s) {
  return String(s ?? '')
    .replace(/\s+/g, '')
    .replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+$/u, '')
    .trim();
}

/** 在板块列表里找与行业名对应的板块（归一化后精确匹配 → 互相包含） */
export function matchBoard(boards, industry) {
  const want = normalizeIndustryName(industry);
  if (!want) return null;
  let hit = boards.find((b) => normalizeIndustryName(b.name) === want);
  if (hit) return hit;
  hit = boards.find((b) => {
    const n = normalizeIndustryName(b.name);
    return n && (want.includes(n) || n.includes(want));
  });
  return hit ?? null;
}

async function fetchPeersInner(industry, selfSecid) {
  const boards = await fetchBoards('industry').catch(() => []);
  const board = matchBoard(boards, industry);
  if (!board) return [];
  const members = await fetchBoardMembers(board.secid, 40).catch(() => []);
  return members
    .filter((m) => m.secid !== selfSecid)
    .slice(0, 8)
    .map((m) => ({
      code: m.code,
      name: m.name,
      pe: m.pe,
      pb: m.pb,
      pct: m.pct,
      marketCap: m.marketCap,
    }));
}

/** 五力评分：由业务结构与盈利质量做启发式估算（0-100） */
function estimateFiveForces(segments, periods) {
  const concentration = segments.length ? Math.max(...segments.map((s) => s.revenueRatio)) / 100 : 0.5;
  const gross = periods[0]?.grossMargin ?? 40;
  const growth = periods[0]?.revenueYoy ?? 0;
  const clamp = (v) => Math.max(5, Math.min(95, Math.round(v)));
  return {
    supplier: clamp(100 - gross * 0.7),
    buyer: clamp(60 + concentration * 30),
    rival: clamp(45 + concentration * 40),
    substitute: clamp(70 - growth * 1.2),
    entrant: clamp(55 + concentration * 35),
  };
}

function buildPeriods(income, balance, cashflow, totalShares) {
  const byDate = new Map();
  const ensure = (r) => {
    const key = String(r.REPORT_DATE ?? '').slice(0, 10);
    if (!key) return null;
    if (!byDate.has(key)) {
      byDate.set(key, {
        period: key,
        name: String(r.SECURITY_NAME_ABBR ?? ''),
        industry: String(r.INDUSTRY_NAME ?? ''),
        revenue: null,
        revenueYoy: null,
        netProfit: null,
        netProfitYoy: null,
        grossMargin: null,
        netMargin: null,
        roe: null,
        eps: null,
        bps: null,
        operatingCashFlow: null,
        totalAssets: null,
        totalLiabilities: null,
        debtRatio: null,
      });
    }
    return byDate.get(key);
  };

  for (const r of income) {
    const o = ensure(r);
    if (!o) continue;
    const rev = num(r.TOTAL_OPERATE_INCOME, 0);
    const cost = num(r.OPERATE_COST, 0);
    const profit = num(r.PARENT_NETPROFIT, 0);
    o.revenue = rev;
    o.revenueYoy = r.TOI_RATIO !== undefined && r.TOI_RATIO !== null ? num(r.TOI_RATIO) : null;
    o.netProfit = profit;
    o.netProfitYoy = r.PARENT_NETPROFIT_RATIO !== undefined && r.PARENT_NETPROFIT_RATIO !== null
      ? num(r.PARENT_NETPROFIT_RATIO)
      : null;
    o.grossMargin = rev > 0 ? num(((rev - cost) / rev) * 100) : null;
    o.netMargin = rev > 0 ? num((profit / rev) * 100) : null;
    o.roe = r.TOE_RATIO !== undefined && r.TOE_RATIO !== null ? num(r.TOE_RATIO) : null;
    if (totalShares > 0) o.eps = num(profit / totalShares, 3);
  }

  for (const r of balance) {
    const o = ensure(r);
    if (!o) continue;
    o.totalAssets = num(r.TOTAL_ASSETS, 0);
    o.totalLiabilities = num(r.TOTAL_LIABILITIES, 0);
    o.debtRatio = r.DEBT_ASSET_RATIO !== undefined && r.DEBT_ASSET_RATIO !== null ? num(r.DEBT_ASSET_RATIO) : null;
    if (totalShares > 0) o.bps = num(num(r.TOTAL_EQUITY, 0) / totalShares, 3);
  }

  for (const r of cashflow) {
    const o = ensure(r);
    if (!o) continue;
    o.operatingCashFlow = num(r.NETCASH_OPERATE, 0);
  }

  return Array.from(byDate.values()).sort((a, b) => b.period.localeCompare(a.period));
}

const MAINOP_TYPE_LABEL = { 1: '按行业', 2: '按产品', 3: '按地区' };
const MAINOP_TYPE_KEY = { 1: 'industry', 2: 'product', 3: 'region' };

export function buildSegments(mainop) {
  // 报告期是 "2026-09-30 00:00:00" 这种带时分秒的串，
  // 必须先截成日期再比较 —— 否则 "2026-09-30" === "2026-09-30 00:00:00" 恒为 false，
  // 业务构成（主营构成）永远是空的。
  const latest = mainop[0] ? String(mainop[0].REPORT_DATE ?? '').slice(0, 10) : '';
  if (!latest) return [];
  const rows = mainop.filter((r) => String(r.REPORT_DATE ?? '').slice(0, 10) === latest);

  /** 去年同期（用于算同比）：最新报告期往前推一年 */
  const prevYear = `${Number(latest.slice(0, 4)) - 1}${latest.slice(4)}`;
  const prevRows = mainop.filter((r) => String(r.REPORT_DATE ?? '').slice(0, 10) === prevYear);

  /** (类型,名称) → 上年同期收入 */
  const prevRevenue = new Map();
  for (const r of prevRows) {
    const name = String(r.ITEM_NAME ?? '');
    if (!name) continue;
    const typeKey = MAINOP_TYPE_KEY[r.MAINOP_TYPE] ?? 'product';
    const key = `${typeKey}:${name}`;
    prevRevenue.set(key, (prevRevenue.get(key) ?? 0) + num(r.MAIN_BUSINESS_INCOME, 0));
  }

  const map = new Map();
  for (const r of rows) {
    const name = String(r.ITEM_NAME ?? '');
    if (!name || /合计|其他|总计/.test(name)) continue;
    const typeKey = MAINOP_TYPE_KEY[r.MAINOP_TYPE] ?? 'product';
    const key = `${typeKey}:${name}`;
    const cur = map.get(key) ?? {
      name,
      type: typeKey,
      typeLabel: MAINOP_TYPE_LABEL[r.MAINOP_TYPE] ?? '构成',
      revenue: 0,
      revenueRatio: 0,
      grossMargin: null,
      yoy: null,
    };
    cur.revenue += num(r.MAIN_BUSINESS_INCOME, 0);
    // 注意：先乘 100 再四舍五入。
    // 先 num() 再乘会把 0.862219 截成 0.86，占比就少了 0.2 个百分点。
    cur.revenueRatio = num(Number(r.MBI_RATIO) * 100);
    // 毛利率：上游只在部分报告期给分部毛利率（三季报常为 null），
    // 拿不到就用「分部毛利 / 分部收入」兜底；**都给不出就保持 null**，
    // 不能用 0 冒充「毛利率 0%」。
    const gp = r.GROSS_RPOFIT_RATIO;
    if (gp !== null && gp !== undefined) {
      cur.grossMargin = num(Number(gp) * 100);
    } else {
      const inc = num(r.MAIN_BUSINESS_INCOME, 0);
      const profit = r.MAIN_BUSINESS_RPOFIT;
      if (inc > 0 && profit !== null && profit !== undefined) {
        cur.grossMargin = num((num(profit) / inc) * 100);
      }
    }
    map.set(key, cur);
  }

  // 同比：同类型同名称，与去年同期的收入比
  for (const [key, seg] of map) {
    const prev = prevRevenue.get(key);
    if (prev && prev > 0) {
      seg.yoy = num(((seg.revenue - prev) / prev) * 100);
    }
  }
  const arr = Array.from(map.values());
  // 按类型分组内归一化占比
  const byType = new Map();
  for (const s of arr) {
    const list = byType.get(s.type) ?? [];
    list.push(s);
    byType.set(s.type, list);
  }
  for (const list of byType.values()) {
    const total = list.reduce((a, b) => a + b.revenue, 0) || 1;
    for (const s of list) s.revenueRatio = num((s.revenue / total) * 100);
  }
  return arr.sort((a, b) => a.type.localeCompare(b.type) || b.revenue - a.revenue);
}

function buildHolders(holders) {
  const map = new Map();
  for (const r of holders) {
    const name = String(r.HOLDER_NAME ?? '');
    if (!name) continue;
    const shares = num(r.HOLD_NUM, 0);
    const prev = map.get(name);
    const rawChange = r.HOLD_NUM_CHANGE;
    let change = 0;
    if (prev) {
      if (rawChange && rawChange !== '不变') change = Number((shares - prev.shares).toFixed(0));
      else change = 0;
    } else if (rawChange && rawChange !== '不变') {
      change = null;
    }
    map.set(name, {
      name,
      shares,
      ratio: num(r.FREE_HOLDNUM_RATIO),
      change,
      kind: '十大流通股东',
    });
  }
  return Array.from(map.values()).sort((a, b) => b.shares - a.shares).slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* 资讯 / 公告 / 研报检索                                                 */
/* ------------------------------------------------------------------ */

export async function fetchAnnouncements(secid, size = 30) {
  const code = String(secid).split('.')[1] ?? '';
  const url = `${BASE_ANN}/api/security/ann?${q({
    sr: -1,
    page_size: size,
    page_index: 1,
    ann_type: 'A',
    client_source: 'web',
    stock_list: code,
  })}`;
  const body = await emFetch(url);
  const list = body?.data?.list ?? [];
  return list.map((it) => ({
    id: String(it.art_code ?? ''),
    title: String(it.notice_title ?? it.title ?? ''),
    summary: String(it.notice_content ?? '').slice(0, 160),
    source: '公司公告',
    publishedAt: Date.parse(String(it.notice_date ?? '').replace(' ', 'T')) || Date.now(),
    secid,
    tags: [],
  }));
}

async function searchEm(type, keyword, size) {
  const param = {
    uid: '',
    keyword,
    type: [type],
    client: 'web',
    clientType: 'web',
    clientVersion: 'curr',
    param: { [type]: { searchScope: 'default', sort: 'default', pageIndex: 1, pageSize: size } },
  };
  const url = `${BASE_SEARCH}/search/jsonp?${q({ cb: 'cb', param: JSON.stringify(param) })}`;
  const body = await emFetch(url);
  const arr = body?.result?.[type] ?? [];
  return arr;
}

export async function searchResearch(keyword, size = 12) {
  const articles = await searchEm('cmsArticleWebOld', keyword, size).catch(() => []);
  const reports = await searchEm('researchReport', keyword, size).catch(() => []);
  const strip = (s) => String(s ?? '').replace(/<[^>]+>/g, '');

  const docs = [
    ...reports.map((r) => ({
      id: String(r.code ?? ''),
      title: strip(r.title),
      content: strip(r.content) || strip(r.title),
      source: String(r.source ?? '券商研报'),
      publishedAt: Date.parse(String(r.date ?? '').replace(' ', 'T')) || Date.now(),
      industry: '',
      concepts: [keyword],
      score: 0.9,
      snippet: strip(r.content).slice(0, 120) || strip(r.title),
    })),
    ...articles.map((r) => ({
      id: String(r.code ?? ''),
      title: strip(r.title),
      content: strip(r.content),
      source: '东方财富资讯',
      publishedAt: Date.parse(String(r.date ?? '').replace(' ', 'T')) || Date.now(),
      industry: '',
      concepts: [keyword],
      score: 0.6,
      snippet: strip(r.content).slice(0, 120),
    })),
  ];
  return docs.slice(0, size);
}

export async function fetchNews(secid, size = 30) {
  if (secid) {
    const anns = await fetchAnnouncements(secid, size).catch(() => []);
    if (anns.length) return anns;
  }
  const kw = secid ? String(secid).split('.')[1] : 'A股 市场';
  const arts = await searchEm('cmsArticleWebOld', kw, size).catch(() => []);
  const strip = (s) => String(s ?? '').replace(/<[^>]+>/g, '');
  return arts.map((r) => ({
    id: String(r.code ?? ''),
    title: strip(r.title),
    summary: strip(r.content).slice(0, 180),
    source: String(r.mediaName ?? '东方财富资讯'),
    publishedAt: Date.parse(String(r.date ?? '').replace(' ', 'T')) || Date.now(),
    secid,
    tags: [],
    // 上游搜索结果带 url，必须映射出来，否则资讯卡片点击后无处可去
    url: String(r.url ?? ''),
  }));
}

/* ------------------------------------------------------------------ */
/* 行业图谱                                                               */
/* ------------------------------------------------------------------ */

export async function fetchIndustryGraph() {
  // 行业与概念必须**并行**取：串行时两次上游等待会叠加（实测 21.7 秒 → 约 10 秒）
  const [industries, concepts] = await Promise.all([
    fetchBoards('industry').catch(() => []),
    fetchBoards('concept').catch(() => []),
  ]);
  const nodes = [
    ...industries.map((b) => ({
      code: b.code,
      name: b.name,
      level: 1,
      count: b.upCount + b.downCount,
      pct: b.pct,
      amount: b.amount,
      leader: b.leaderName,
      leaderPct: b.leaderPct,
    })),
    ...concepts.map((b) => ({
      code: b.code,
      name: b.name,
      level: 2,
      count: b.upCount + b.downCount,
      pct: b.pct,
      amount: b.amount,
      leader: b.leaderName,
      leaderPct: b.leaderPct,
    })),
  ];
  // 概念归属行业：按领涨股所属行业做一次粗映射（概念 → 行业权重）
  const edges = [];
  const byIndustry = new Map();
  for (const b of industries) byIndustry.set(b.name, b);
  for (const c of concepts) {
    if (!c.leaderName) continue;
    const hit = industries.find((b) => b.name && c.leaderName.includes(b.name.slice(0, 2)));
    if (hit) edges.push({ from: hit.code, to: c.code, weight: 1 });
  }
  return { nodes, edges };
}
