/**
 * 糖葫芦 Web 版 · DeepThinkCompStock 集成代理
 * ------------------------------------------------------------------
 * deepthinkcomp_stock 是本机 FastAPI 服务（默认 8899），没有配置 CORS，
 * 浏览器不能直接 fetch，因此统一由本模块在服务端代理。
 *
 * 职责：
 *  1) 标的标识转换：糖葫芦 secid（1.600519）↔ deepthink 代码（sh600519）
 *  2) 统一超时 / 熔断 / 错误口径，任何失败都给用户可读的中文提示
 *  3) 不把 Python 解释器路径等本机信息暴露给前端
 */

/** deepthink 服务地址（可用环境变量覆盖，便于换端口 / 远程部署） */
const DT_BASE = process.env.DEEPTHINK_BASE || 'http://127.0.0.1:8899';
/** 单次请求超时（毫秒）：轻量接口快速失败 */
const DT_TIMEOUT_MS = 8_000;
/**
 * 聚合接口超时（毫秒）。
 * `/api/quote` 在 Python 侧串行聚合格外/margin/lhb/5日资金流等十余个数据源，
 * 东财偶发卡顿（实测 2.6s，最坏可超 8s）会让 8s 通用超时误杀整个交易台，
 * 报「This operation was aborted」。这类接口单独放宽，避免偶发抖动变成页面不可用。
 */
const DT_AGGREGATE_TIMEOUT_MS = 20_000;
/** 走聚合超时的接口路径（与 Python 侧 get_all 的重接口对应） */
const DT_AGGREGATE_PATHS = new Set(['/api/quote', '/api/stock/full']);
/** 连续失败多少次后熔断 */
const DT_BREAKER_FAILS = 2;
/** 熔断冷却时间（毫秒） */
const DT_BREAKER_COOLDOWN_MS = 30_000;
/** 允许的 K 线周期（与 deepthink 的 _PERIOD_TYPE 一致） */
const DT_KLINE_PERIODS = new Set(['day', 'week', 'month', 'm1', 'm5', 'm15', 'm30', 'm60']);
/** K 线默认根数 */
const DT_KLINE_LIMIT_DEFAULT = 260;
/** K 线最大根数（防止一次拉回全历史拖慢页面） */
const DT_KLINE_LIMIT_MAX = 2000;

/**
 * 熔断器状态（按接口路径隔离）。
 * ------------------------------------------------------------------
 * 之前是全局单熔断，踩过真实事故：
 * 个股详情侧栏的 `/api/stock/full` 里某个字段（如 day_fund_5d）抓取失败 2 次，
 * 就把整个 deepthink 代理熔断 30 秒 —— 连**此刻完全正常**的 `/api/quote`
 * 都被挡住，原生分时交易台显示「深度分析服务暂时不可用」。
 * 而深度分析 iframe 走 /dt/* 整站代理、不经过这里，所以同一时刻 iframe 能正常显示，
 * 表现为「同一个股详情，一个能看一个不能看」。
 *
 * 按路径隔离后：一条字段抓取失败只熔断它自己，其余接口互不影响。
 * 与 upstream.mjs 的「路径级熔断」口径保持一致。
 */
/** @type {Map<string, {fails:number, until:number}>} */
const breakers = new Map();

/** 取某路径的熔断状态（不存在则惰性创建） */
function breakerFor(path) {
  let b = breakers.get(path);
  if (!b) {
    b = { fails: 0, until: 0 };
    breakers.set(path, b);
  }
  return b;
}

/**
 * 糖葫芦 secid → deepthink 代码。
 * 1.600519 → sh600519；0.000858 → sz000858；0.43xxxx / 0.83xxxx → bj43xxxx
 * @param {string} secid 形如 `1.600519`
 * @returns {string} 形如 `sh600519`
 */
export function toDtCode(secid) {
  const [market, code] = String(secid ?? '').split('.');
  if (!code) throw new Error(`缺少标的代码：${secid}`);
  if (String(market) === '1') return `sh${code}`;
  if (/^(4|8|92)/.test(code)) return `bj${code}`;
  return `sz${code}`;
}

/**
 * deepthink 代码 → 糖葫芦 secid。
 * @param {string} code 形如 `sh600519`
 * @returns {string} 形如 `1.600519`
 */
export function fromDtCode(code) {
  const s = String(code ?? '').trim();
  const m = s.match(/^(sh|sz|bj)(\d{6})$/i);
  if (!m) return '';
  // 本项目 secid 口径：0 = 深交所/北交所（见 src/core/types.ts），
  // 47/115 只是展示层 MARKET_ABBR 的 BJ 别名，不作为请求侧前缀。
  return `${m[1].toLowerCase() === 'sh' ? '1' : '0'}.${m[2]}`;
}

/**
 * 调用 deepthink HTTP 接口。
 * 业务错误（HTTP 200 + `{error}`）与网络错误统一转成中文 Error。
 * @param {string} path 接口路径，如 `/api/stock/quote`
 * @param {Record<string, string|number>} params 查询参数
 * @returns {Promise<any>} 解析后的 JSON
 */
async function call(path, params = {}) {
  const breaker = breakerFor(path);
  if (breaker.until > Date.now()) {
    const left = Math.ceil((breaker.until - Date.now()) / 1000);
    throw new Error(`深度分析服务暂时不可用（${path} 熔断中，约 ${left} 秒后自动重试）`);
  }
  const url = new URL(path, DT_BASE);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const ctrl = new AbortController();
  // 聚合接口串行拉十余个数据源，用更长超时；超时是偶发网络抖动，不应触发熔断
  const timeoutMs = DT_AGGREGATE_PATHS.has(path) ? DT_AGGREGATE_TIMEOUT_MS : DT_TIMEOUT_MS;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body && typeof body === 'object' && !Array.isArray(body) && body.error) {
      throw new Error(String(body.error));
    }
    breaker.fails = 0;
    breaker.until = 0;
    return body;
  } catch (e) {
    if (timedOut) {
      // 超时多为上游偶发卡顿，不是服务挂了：不计入熔断，让下一次请求立即重试
      console.error('[deepthink] 请求超时: %s %sms', path, timeoutMs);
      throw new Error(`深度分析服务响应超时（${path}，${timeoutMs / 1000}s），请重试`);
    }
    breaker.fails += 1;
    if (breaker.fails >= DT_BREAKER_FAILS) {
      breaker.until = Date.now() + DT_BREAKER_COOLDOWN_MS;
      breaker.fails = 0;
    }
    console.error('[deepthink] 请求异常: %s\n%s', e.message, e.stack);
    throw new Error(`深度分析服务请求失败：${e.message}`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 服务探活：返回 Python 版本与自选股数量。
 * @returns {Promise<{ok:boolean,python:string,watchlist:string[]}>}
 */
export async function getStatus() {
  const d = await call('/api/sysinfo');
  return {
    ok: true,
    python: String(d?.python ?? ''),
    watchlist: Array.isArray(d?.watchlist) ? d.watchlist : [],
  };
}

/**
 * 查询标的列表（代码 / 名称 / 拼音）。
 * @param {string} q 关键词
 */
export async function search(q) {
  const rows = await call('/api/search', { q });
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    code: fromDtCode(r.code) || String(r.code ?? ''),
    dtCode: String(r.code ?? ''),
    name: String(r.name ?? ''),
    display: String(r.display ?? r.name ?? ''),
  }));
}

/**
 * 个股实时行情（deepthink 的腾讯 / 东财链路）。
 * @param {string} secid 糖葫芦标的标识
 */
export function getQuote(secid) {
  return call('/api/stock/quote', { code: toDtCode(secid) });
}

/**
 * K 线（本地通达信优先，deepthink 自己也会降级）。
 * @param {string} secid 糖葫芦标的标识
 * @param {string} period day/week/month/m1/m5/m15/m30/m60
 * @param {number} limit 最近 N 根
 */
export function getKline(secid, period = 'day', limit = DT_KLINE_LIMIT_DEFAULT) {
  const p = String(period || 'day');
  if (!DT_KLINE_PERIODS.has(p)) throw new Error(`不支持的周期：${p}`);
  const n = Math.min(Math.max(Number(limit) || DT_KLINE_LIMIT_DEFAULT, 1), DT_KLINE_LIMIT_MAX);
  return call('/api/stock/kline', { code: toDtCode(secid), period: p, limit: n });
}

/**
 * 分时数据；date 为空取当日，非空取指定交易日（YYYYMMDD）。
 * @param {string} secid 糖葫芦标的标识
 * @param {string} date 交易日，可空
 */
export function getMinute(secid, date = '') {
  // 修复：deepthink 暴露的是 /api/minute（带 date 走 get_minute_with_meta），
  // 并无 /api/stock/minute（同义端点是 /api/stock/tick，返回 {items} 信封）。
  return call('/api/minute', { code: toDtCode(secid), date });
}

/**
 * 财务简表（本地面板优先，失败时 deepthink 会走网络兜底）。
 * @param {string} secid 糖葫芦标的标识
 * @param {number} price 现价，用于估值口径
 */
export function getFundamentals(secid, price = 0) {
  return call('/api/stock/fundamentals', { code: toDtCode(secid), price });
}

/**
 * 个股聚合详情（行情 + 分时 + 资金 + 财务 + 公告等）。
 * @param {string} secid 糖葫芦标的标识
 */
export function getFull(secid) {
  return call('/api/stock/full', { code: toDtCode(secid) });
}

/**
 * 分时交易台主数据：一次返回 quote（含五档）+ minute + fund + 12 市场小节。
 * 这是深度分析「个股详情」Tab 的权威接口，前端不重复拼装。
 * @param {string} secid 糖葫芦标的标识
 */
export function getQuoteDetail(secid) {
  return call('/api/quote', { code: toDtCode(secid) });
}

/**
 * 本地财务面板（10 个子视图：财务指标/诊断/趋势/估值/杜邦/单季/变动/现金流/资产负债/量价）。
 * 零网络、毫秒级，是原生个股页财务 tab 的数据源。
 * @param {string} secid 糖葫芦标的标识
 * @param {number} price 现价，用于 PE/PB/PS 估值口径
 * @param {number} periods 报告期数量
 */
export function getFinanceFull(secid, price = 0, periods = 8) {
  return call('/api/stock/finance_full', {
    code: toDtCode(secid),
    price,
    periods,
  });
}

/**
 * 股东户数趋势（最近 5 期，含户均持股）。单数据接口，冷缓存约 0.8s。
 * @param {string} secid 糖葫芦标的标识
 */
export function getShareholders(secid) {
  return call('/api/stock/shareholders', { code: toDtCode(secid) });
}

/**
 * 个股龙虎榜历史（date/amount/explain/change_pct）。单数据接口。
 * @param {string} secid 糖葫芦标的标识
 * @param {number} limit 条数
 */
export function getLhb(secid, limit = 5) {
  return call('/api/stock/lhb', { code: toDtCode(secid), limit });
}

/**
 * 北向资金持股（最新日期/持股万股/市值/占比/变化）。单数据接口，冷缓存约 0.6s。
 * @param {string} secid 糖葫芦标的标识
 * @param {number} limit 期数
 */
export function getNorth(secid, limit = 5) {
  return call('/api/stock/north', { code: toDtCode(secid), limit });
}

/**
 * 公告正文（按东财 art_code）。用于个股页公告弹窗。
 * @param {string} artCode 公告代码（api.getNews 返回的 id）
 */
export function getAnnouncement(artCode) {
  return call('/api/announcement', { code: artCode });
}

/**
 * 回测绩效（deepthink 预生成的 JSON，不是实时计算）。
 */
export function getBacktest() {
  return call('/api/backtest');
}

/**
 * 自选股清单。
 */
export function getWatchlist() {
  return call('/api/watchlist');
}

/**
 * 修改自选股（add / remove / set）。
 * @param {string} action 操作类型
 * @param {string[]} items 标的列表
 */
export async function setWatchlist(action, items) {
  if (typeof fetch !== 'function') throw new Error('当前环境不支持 fetch');
  const url = new URL('/api/watchlist', DT_BASE);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DT_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, items }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.error('[deepthink] 写自选异常: %s\n%s', e.message, e.stack);
    throw new Error(`深度分析服务写入失败：${e.message}`);
  } finally {
    clearTimeout(timer);
  }
}
