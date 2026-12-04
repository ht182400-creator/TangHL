/**
 * 糖葫芦 Web 版 · 降级数据通道
 * ------------------------------------------------------------------
 * 东财 `push2` 主机（含 `/api/qt/clist/get`、`/api/qt/stock/get`）会被上游
 * 按 IP 限流，表现为连接被直接重置（ECONNRESET）。一旦命中，「行情」「筛选器」
 * 「资金监控」「市场风格」「热力图」「相对轮动」「统计」以及首页的板块区会集体
 * 拿不到数据。
 *
 * 这里提供四条**公开备用通道**，产出与主通道**完全一致**的数据结构，
 * 因此前端无需区分数据来源：
 *
 *   1. 全市场个股清单 → 新浪财经 `Market_Center.getHQNodeData`
 *      （沪深京 A 股全量，100 条/页；字段可无损映射到 Quote）
 *   2. 板块宇宙       → 东财 datacenter-web 的 F10 板块表（板块 + 成分股）
 *   3. 板块指数行情   → `push2his` 板块指数 K 线（末根 K 线即当日行情）
 *      —— push2his 与 push2 是不同主机，限流互不影响。
 *   4. K 线           → 腾讯 `ifzq.gtimg.cn`（fqkline 日/周/月 + mkline 分钟）
 *      → 新浪 `quotes.sina.cn`（日/周/月 + 5/15/30/60 分钟，含 1 分钟）
 *      —— 两者**串联兜底**：腾讯被 IP 级反爬拦截时自动落到新浪。
 *
 * K 线降级链是四级的：东财主通道 → 腾讯 → 新浪。
 * 腾讯日/周/月支持复权（qfq/hfq）；腾讯分钟线与新浪都**不复权**，
 * 且新浪日/周/月线不提供成交额（只能用「均价 × 成交量」估算）。
 * 因此返回体里带 `source` / `adjust` 字段，让上层能如实标注口径差异。
 *
 * 板块宇宙变化极慢，扫描一次落盘缓存 7 天；个股清单内存缓存 60 秒。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = join(HERE, '.cache');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

const SINA_LIST =
  'http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData';
const SINA_COUNT =
  'http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeStockCount';
const DC_WEB = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const PUSH_HIS = 'https://push2his.eastmoney.com';

const num = (v, d = 2) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return d === 0 ? Math.round(n) : Number(n.toFixed(d));
};

/**
 * 宽容数值解析：腾讯快照对指数 / 缺失字段给出的是**空串**（不是 0）。
 * 直接用 num() 会把空串解析成 0（Number('') === 0），界面就把指数市值显示成「0 元」，
 * 等于凭空编造了一条真实结论；这里必须解析不出就回 null，让页面如实显示「—」。
 * @param {unknown} v 快照字段原始值
 * @returns {number|null} 数值或 null（缺失/非法）
 */
const numOrNull = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** 退避等待（失败重试用） */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 当前**北京时间**日期（YYYYMMDD）。
 *
 * 用于判断腾讯快照是不是「今天的」——盘前 / 集合竞价期间量额为 0 是正常的，
 * 只有「时间戳不是今天 + 量额为 0」才是陈旧缓存。
 */
function todayCnStr() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
}

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

/** 带超时的 JSON 抓取（新浪返回标准 JSON，东财可能返回 jsonp） */
async function httpJson(url, { timeout = 12000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      const m = text.match(/^[^(]*\((.*)\)[;\s]*$/s);
      if (m) return JSON.parse(m[1]);
      throw new Error('响应不是合法 JSON');
    }
  } finally {
    clearTimeout(timer);
  }
}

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

const fmtCnDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

/* ------------------------------------------------------------------ */
/* 落盘缓存                                                             */
/* ------------------------------------------------------------------ */

function readDisk(key, maxAgeMs) {
  try {
    const raw = readFileSync(join(CACHE_DIR, `${key}.json`), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > maxAgeMs) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

function writeDisk(key, value) {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(join(CACHE_DIR, `${key}.json`), JSON.stringify({ at: Date.now(), value }), 'utf8');
  } catch {
    /* 缓存失败不影响主流程 */
  }
}

/* ------------------------------------------------------------------ */
/* K 线内存缓存                                                          */
/* ------------------------------------------------------------------ */

/**
 * K 线内存缓存（TTL 5 分钟）。
 * 腾讯 fqkline 一个请求只回一只标的，板块合成指数需要逐只拉成分股，
 * RRG 一次要 10 个板块 × 8 只成分股——没有缓存会把上游打爆。
 */
const KLINE_MEM_TTL = 5 * 60_000;
const KLINE_MEM_MAX = 600;
const klineMem = new Map();

function klineMemGet(key) {
  const hit = klineMem.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > KLINE_MEM_TTL) {
    klineMem.delete(key);
    return null;
  }
  return hit.value;
}

function klineMemSet(key, value) {
  if (klineMem.size >= KLINE_MEM_MAX) {
    // 淘汰最旧的 1/4
    const stale = [...klineMem.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [k] of stale.slice(0, Math.ceil(KLINE_MEM_MAX / 4))) klineMem.delete(k);
  }
  klineMem.set(key, { at: Date.now(), value });
}

/* ------------------------------------------------------------------ */
/* 通道一：新浪全市场个股清单                                            */
/* ------------------------------------------------------------------ */

const SINA_PAGE_SIZE = 100;
const MARKET_TTL = 60_000;
let marketCache = { at: 0, rows: [] };
let marketPending = null;

async function sinaPage(page) {
  const url = `${SINA_LIST}?page=${page}&num=${SINA_PAGE_SIZE}&sort=symbol&asc=1&node=hs_a`;
  const rows = await httpJson(url, { headers: { Referer: 'https://finance.sina.com.cn/' } });
  return Array.isArray(rows) ? rows : [];
}

/** 拉取沪深京 A 股全量快照（归一化后的 Quote 数组） */
export async function sinaUniverse() {
  if (marketCache.rows.length && Date.now() - marketCache.at < MARKET_TTL) return marketCache.rows;
  if (marketPending) return marketPending;

  marketPending = (async () => {
    const first = await sinaPage(1);
    let total = first.length;
    try {
      const c = await httpJson(`${SINA_COUNT}?node=hs_a`, {
        headers: { Referer: 'https://finance.sina.com.cn/' },
      });
      const n = Number(c);
      if (Number.isFinite(n) && n > 0) total = n;
    } catch {
      /* 拿不到总数就按页翻到空为止 */
    }
    const pages = Math.max(1, Math.ceil(total / SINA_PAGE_SIZE));
    const rest = await withConcurrency(
      Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
      8,
      (p) => sinaPage(p),
    );
    const raw = [first, ...rest.filter(Boolean)].flat();
    const rows = raw.map(normalizeSinaRow).filter(Boolean);
    marketCache = { at: Date.now(), rows };
    return rows;
  })();

  try {
    return await marketPending;
  } finally {
    marketPending = null;
  }
}

/** 新浪原始行 → Quote（与东财口径对齐） */
export function normalizeSinaRow(r) {
  if (!r || !r.symbol || !r.code) return null;
  const symbol = String(r.symbol);
  const code = String(r.code);
  const market = symbol.startsWith('sh') ? '1' : '0';
  const trade = num(r.trade);
  const prevClose = num(r.settlement);
  /*
   * 盘前（未开盘）新浪清单的 `trade`（当日成交价）是 "0.000"，只有 `settlement`（昨收）有值。
   * 直接把 0 当最新价，界面会显示「贵州茅台 0.00」——会被读成「跌没了」。
   * 回退到昨收并标记 stale，如实说明这是昨收价。
   */
  const stale = trade <= 0 && prevClose > 0;
  const price = stale ? prevClose : trade;
  // 新浪 mktcap / nmc 单位为「万元」，东财口径为「元」（先换算再取整，避免精度丢失）
  const marketCap = num(r.mktcap * 10000, 0);
  const floatCap = num(r.nmc * 10000, 0);
  // 盘前开盘/最高/最低同样为 0（当日尚无成交），用现价兜底，避免界面出现「最高 0」
  const high = num(r.high) > 0 ? num(r.high) : price;
  const low = num(r.low) > 0 ? num(r.low) : price;
  const open = num(r.open) > 0 ? num(r.open) : price;
  /*
   * 涨跌额 / 涨跌幅：**自己算，不抄上游字段**。
   *
   * 根因（实测 2026-11-27 贵州茅台）：新浪清单的 `pricechange` 会比同一响应里的
   * `trade` 滞后一个 tick —— 出现过 trade=1472.36 / settlement=1469 / pricechange=3.32
   * 这种三元组，界面就会显示「现价 1472.36、涨跌 3.32」，而 1472.36−1469=3.36，
   * 数字对不上（差 0.04）。
   *
   * 交叉验证（同一天同一标的，三条通道）：
   *   腾讯快照  price=1472.36 prevClose=1469.00 change=3.36 pct=0.23
   *   东财主通道 f43=147236 f60=146900 f169=336 f170=23 → 同样是 3.36 / 0.23
   *   新浪清单  trade=1472.36 settlement=1469  → 权威值 3.36
   * 说明**权威口径就是「现价 − 昨收」**，上游那个独立字段只是缓存快照，会漂。
   *
   * 所以这里统一按定义自己算（与本文件 fetchSinaHqQuote / 腾讯通道一致）：
   *   涨跌额 = 现价 − 昨收；涨跌幅 = 涨跌额 ÷ 昨收 × 100。
   * 昨收缺失（≤0）时才退回上游字段 —— 此时除法无意义，只能如实取上游值。
   */
  const derivedChange = prevClose > 0 ? Number((price - prevClose).toFixed(2)) : num(r.pricechange);
  const derivedPct =
    prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : num(r.changepercent);
  return {
    secid: `${market}.${code}`,
    code,
    name: String(r.name || ''),
    price,
    change: stale ? 0 : derivedChange,
    pct: stale ? 0 : derivedPct,
    open: open,
    high,
    low,
    prevClose,
    /** 盘前无成交价时为 true：此时 price 是昨收 */
    stale,
    // 新浪成交量单位为「股」，东财口径为「手」
    volume: Math.round(num(r.volume, 0) / 100),
    amount: num(r.amount, 0),
    turnover: num(r.turnoverratio),
    // 备用通道没有量比数据，如实置 null（页面显示「—」），不用 0 冒充
    volumeRatio: null,
    marketCap,
    floatCap,
    pe: num(r.per),
    /**
     * 市盈率口径标记。新浪 `per` 是**静态**市盈率，主通道东财 f9 是**动态**市盈率。
     * 两者差异实测可达 2~3 倍（如天润乳业 动态 29.29 / 静态 75.53），都不是 TTM。
     * 标记随数据一起传下去，页面据此改表头，避免把两套口径当成同一列比较。
     */
    peCaliber: 'static',
    pb: num(r.pb),
    totalShares: price > 0 ? Math.round(marketCap / price) : 0,
    floatShares: price > 0 ? Math.round(floatCap / price) : 0,
    amplitude: prevClose > 0 ? num(((high - low) / prevClose) * 100) : 0,
    _symbol: symbol,
  };
}

/** 板块（市场）过滤：与东财 fs 表达式保持一致 */
export function matchBoard(symbol, board) {
  switch (board) {
    case 'sh':
      return symbol.startsWith('sh');
    case 'sz':
      return symbol.startsWith('sz');
    case 'cyb':
      return /^sz30/.test(symbol);
    case 'kcb':
      return /^sh68/.test(symbol);
    case 'bj':
      return symbol.startsWith('bj');
    case 'hs':
      return !symbol.startsWith('bj');
    case 'index':
    case 'etf':
    case 'hs300':
    case 'zz500':
      return false;
    default:
      return true;
  }
}

/** 排序字段映射（降级通道能提供的字段） */
const SORT_KEYS = {
  pct: 'pct',
  name: 'name',
  change: 'change',
  price: 'price',
  amount: 'amount',
  volume: 'volume',
  turnover: 'turnover',
  amplitude: 'amplitude',
  pe: 'pe',
  pb: 'pb',
  marketCap: 'marketCap',
  floatCap: 'floatCap',
  volumeRatio: 'volumeRatio',
  year: 'year',
  sixty: 'sixty',
};

/** 降级通道的行情列表 */
export async function fetchListFallback({ board = 'all', sort = 'pct', page = 1, size = 50, asc = false } = {}) {
  let rows;
  let source = 'sina';

  if (board === 'index') {
    // 指数不在 A 股清单里，走指数通道
    const list = await fetchIndexListFallback();
    rows = list.items;
    source = list.source;
  } else if (board === 'hs300' || board === 'zz500') {
    // 沪深 300 / 中证 500 是「指数成分」，板块宇宙里有成分股清单
    const code = board === 'hs300' ? 'BK0500' : 'BK0701';
    const { membership } = await boardUniverse();
    const members = new Set(membership[code] || []);
    const universe = await sinaUniverse();
    rows = universe.filter((r) => members.has(r.code));
  } else {
    const universe = await sinaUniverse();
    rows = universe.filter((r) => matchBoard(r._symbol, board));
  }

  const key = SORT_KEYS[sort] || 'pct';
  // name 是字符串列：按中文拼音排序；其余数值列按大小排。
  // 若用 Number(name) 会得到 NaN，比较恒为 0，用户点「名称」表头看不到任何变化。
  const isText = key === 'name';
  rows.sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    let cmp;
    if (isText) {
      cmp = String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN');
    } else {
      const an = Number(av);
      const bn = Number(bv);
      if (!Number.isFinite(an) || !Number.isFinite(bn)) {
        cmp = Number.isFinite(an) ? -1 : Number.isFinite(bn) ? 1 : 0;
      } else {
        cmp = an - bn;
      }
    }
    if (cmp === 0) return String(a.code).localeCompare(String(b.code));
    return asc ? cmp : -cmp;
  });
  const start = Math.max(0, (page - 1) * size);
  return {
    total: rows.length,
    // 每行也带上来源与降级标记：行情表会被 screener / watchlist 等页面拆开单独传，
    // 只在列表级标一次的话，那些页面会漏掉口径提示。
    items: rows.slice(start, start + size).map((r) => ({
      ...stripInternal(r),
      source: r.source ?? source,
      degraded: true,
    })),
    /** 降级通道来源：页面据此提示口径差异 */
    source,
  };
}

/** 降级通道的市场快照（供涨跌家数 / 昨日涨停今日表现使用） */
export async function fetchMarketSnapshotFallback() {
  const universe = await sinaUniverse();
  return universe.map((r) => ({ f3: r.pct, f12: r.code, f14: r.name, f2: r.price, f6: r.amount }));
}

/**
 * 降级通道的标的搜索（代码 / 名称）。
 * ------------------------------------------------------------------
 * 用**全量**新浪清单扫描，所以不受东财 clist 单页 100 条的限制
 * （主通道可用时那份清单只有前 100 只，会让大部分股票「搜不到」）。
 * 不支持拼音 —— 拼音搜索由上游 suggest 接口负责。
 */
export async function fetchSearchFallback(keyword, limit = 20) {
  const kw = String(keyword ?? '').trim();
  if (!kw) return [];
  const universe = await sinaUniverse();
  const hits = universe.filter(
    (r) => String(r.code ?? '').includes(kw) || String(r.name ?? '').includes(kw),
  );
  return hits.slice(0, limit).map((r) => ({
    secid: r.secid,
    code: r.code,
    name: r.name,
    market: String(r.secid).slice(0, 1),
    kind: 'stock',
  }));
}

/**
 * 降级通道的单只个股报价。
 *
 * **必须按「市场 + 代码」匹配，不能只按代码**：
 * 只按 6 位代码查表，`1.000001`（上证指数）会命中 `0.000001`（平安银行），
 * 首页指数卡片于是显示成平安银行的价格——数值看起来正常，
 * 却完全是另一只标的，这类错误没有任何异常迹象，比直接失败危险得多。
 */
export async function fetchQuoteFallback(secid) {
  const [market, code] = String(secid).split('.');
  if (!code) throw new Error(`备用通道查无此标的：${secid}`);
  // 指数不在 A 股清单里，必须走指数通道
  if (isIndexSecid(secid)) return fetchIndexFallback(secid);

  /*
   * 与 deepthinkcomp_stock/config.py 的 QUOTE_SOURCES 保持一致：腾讯优先、新浪兜底。
   * 腾讯给的是实时快照；新浪全市场清单是缓存快照，且市盈率是静态口径。
   */
  const tx = await fetchStockSnapshotFallback(secid);
  if (tx) return tx;

  const universe = await sinaUniverse();
  const hit = universe.find((r) => r.secid === `${market}.${code}`);
  if (hit) {
    /*
     * 盘前新浪清单的 trade 是 "0.000"（当日无成交），只有 settlement 有昨收。
     * 绝不能把 price=0 当成最新价返回；腾讯快照已在上一步试过，这里如实回退昨收。
     */
    if (hit.price > 0) return { ...stripInternal(hit), secid: hit.secid, source: 'sina' };
    return {
      ...stripInternal(hit),
      secid: hit.secid,
      price: hit.prevClose > 0 ? hit.prevClose : 0,
      change: 0,
      pct: 0,
      source: 'sina',
      stale: true,
    };
  }
  throw new Error(`备用通道查无此标的：${secid}`);
}

/**
 * 腾讯快照的单只个股报价（降级通道的最后一级）。
 *
 * 覆盖两种新浪清单解决不了的场景：
 *   1. 盘前 `trade=0`（当日无成交价），腾讯会给出上一交易日收盘价；
 *   2. 新股 / 停牌股不在新浪清单里，但腾讯快照仍能取到。
 */
async function fetchStockSnapshotFallback(secid) {
  try {
    const symbol = toTxSymbol(secid);
    const map = await txSnapshots([symbol]);
    const f = map.get(symbol);
    if (!f) return null;
    /*
     * 陈旧快照防护。
     * 腾讯对**已退市 / 代码变更**的标的仍会返回一条快照，但那是很久以前的缓存：
     * 成交量与成交额都是 0，价格却是一个旧值。实测北交所老代码
     * 诺思兰德 430047 —— 腾讯给 8.17，真实价 25.28；雷神科技 872190
     * 腾讯给 30.00、真实 29.20；德源药业 832735 腾讯给 31.21、真实 37.12。
     *
     * 这种数据比「取不到」危险得多：界面上一切正常，价格却是错的，
     * 而且没有任何异常迹象。所以必须拒绝它 —— 但**判据不能用「量额为 0」**：
     * 盘前（09:30 开盘前）和集合竞价期间，全市场股票的量额本来就是 0，
     * 用量额判会把**每一只正常股票**都误判成陈旧快照，降级通道整条瘫掉。
     *
     * 真正区分「陈旧缓存」与「盘前正常」的，是**时间戳**（腾讯字段 30 = yyyymmddHHMMSS）：
     *   · 腾讯给退市标的生成的是**合成快照**，时间戳恒为「当天 09:00:00」，
     *     开盘/最高/最低全 0、涨跌幅恒 0、量额全 0；
     *   · 真实标的的快照时间是**实际行情时间**（盘前也持续刷新，如 09:16:46 / 09:22:37）。
     * 于是判据 = 「没有成交」且「时间戳是合成的 09:00:00 或不是今天的」。
     */
    const ts = String(f[30] ?? '');
    const tsDay = ts.slice(0, 8);
    const tsTime = ts.slice(8);
    const snapToday = /^\d{8}$/.test(tsDay) && tsDay === todayCnStr();
    const hasTrade = num(f[36], 0) > 0 || num(f[37], 0) > 0;
    const synthetic = tsTime === '090000';
    if (!hasTrade && (synthetic || !snapToday)) return null;
    const q = txSnapshotToQuote(f, secid, '');
    if (q.price <= 0) return null;
    return { ...q, source: 'tencent' };
  } catch {
    return null;
  }
}

/** 降级通道的批量个股报价 */
export async function fetchQuotesFallback(secids) {
  const out = [];
  for (const secid of secids) {
    try {
      out.push(await fetchQuoteFallback(secid));
    } catch {
      /* 查不到的跳过，与主通道「部分成功也算成功」的语义保持一致 */
    }
  }
  return out;
}

function stripInternal(r) {
  const { _symbol, ...rest } = r;
  return rest;
}

/* ------------------------------------------------------------------ */
/* 指数通道：腾讯 qt.gtimg.cn 快照                                        */
/* ------------------------------------------------------------------ */
/**
 * 为什么指数必须走单独通道：
 * 新浪的「沪深京 A 股」清单里**只有个股，没有指数**。
 * 而按裸代码查表会把 `1.000001`（上证指数）匹配到 `0.000001`（平安银行）——
 * 首页指数卡片于是显示成平安银行的价格，数值看着正常却完全是另一只标的。
 * 腾讯的行情快照同时覆盖个股与指数，一次请求可批量取回，因此指数走它。
 */
const TX_SNAPSHOT = 'https://qt.gtimg.cn/q=';

/** 主流指数清单（东财「指数」页签的降级实现） */
const INDEX_UNIVERSE = [
  { secid: '1.000001', name: '上证指数' },
  { secid: '0.399001', name: '深证成指' },
  { secid: '0.399006', name: '创业板指' },
  { secid: '1.000300', name: '沪深300' },
  { secid: '1.000905', name: '中证500' },
  { secid: '1.000016', name: '上证50' },
  { secid: '1.000010', name: '上证180' },
  { secid: '1.000009', name: '上证380' },
  { secid: '1.000852', name: '中证1000' },
  { secid: '1.000688', name: '科创50' },
  { secid: '0.399330', name: '深证100' },
  { secid: '0.399673', name: '创业板50' },
  { secid: '0.399102', name: '创业板综' },
  { secid: '0.399005', name: '中小100' },
  { secid: '0.399303', name: '国证2000' },
  { secid: '0.399324', name: '深证红利' },
  { secid: '0.899050', name: '北证50' },
];

/**
 * 指数判定：靠**市场前缀**区分，不能只看代码段。
 * 沪市 `1.000xxx` 是指数（沪市主板股票是 600/601/603/605 开头）；
 * 深市 `0.399xxx` 是深证指数、`0.899050` 是北证 50；
 * 深市 `0.000xxx` 是**个股**（平安银行 000001），绝不能当指数。
 */
export function isIndexSecid(secid) {
  const [market, code] = String(secid).split('.');
  if (!code) return false;
  if (String(market) === '1') return /^000\d{3}$/.test(code);
  if (String(market) === '0') return /^(399|899)\d{3}$/.test(code);
  return false;
}

/**
 * 腾讯行情快照（GBK 编码，按 UTF-8 读会得到乱码）。
 * 字段布局与个股一致：3=现价 4=昨收 5=今开 31=涨跌 32=涨跌% 33=最高 34=最低
 * 36=成交量(手) 37=成交额(万) 43=振幅。
 */
async function txSnapshots(symbols) {
  const url = `${TX_SNAPSHOT}${symbols.join(',')}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://gu.qq.com/' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const text = new TextDecoder('gbk').decode(buf);
    const out = new Map();
    for (const seg of text.split(';')) {
      const s = seg.trim();
      if (!s.startsWith('v_')) continue;
      const eq = s.indexOf('=');
      if (eq < 0) continue;
      const symbol = s.slice(2, eq);
      const body = s.slice(eq + 1).replace(/^"/, '').replace(/"$/, '');
      const f = body.split('~');
      if (f.length < 40) continue;
      out.set(symbol, f);
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 腾讯快照行 → Quote。
 * 导出原因：单元测试需要直接构造快照数组验证字段映射（不打真实网络）。
 * @param {string[]} f 快照字段数组
 * @param {string} secid 标的标识
 * @param {string} name 名称覆盖（空串则取快照里的）
 * @param {'stock'|'index'} kind 标的类型。
 *   **必须显式区分**：腾讯指数快照在 f[38]/f[44]/f[45]/f[46] 等位置的字段语义
 *   与个股完全不同（实测上证指数会带出 pb=0、marketCap=64 万亿这类错误结论），
 *   指数一律不解析个股属性字段，如实置 null。
 */
export function txSnapshotToQuote(f, secid, name, kind = 'stock') {
  const rawPrice = num(f[3]);
  const prevClose = num(f[4]);
  // 盘前腾讯快照的当日成交价也是 0：回退昨收并标记 stale
  const stale = rawPrice <= 0 && prevClose > 0;
  const price = stale ? prevClose : rawPrice;
  // 盘前开盘/最高/最低同样为 0，用现价兜底，避免界面出现「最高 0」
  const high = num(f[33]) > 0 ? num(f[33]) : price;
  const low = num(f[34]) > 0 ? num(f[34]) : price;
  const open = num(f[5]) > 0 ? num(f[5]) : price;
  /*
   * 涨跌额 / 涨跌幅同新浪清单口径：**自己算，不抄上游字段**。
   * 腾讯 f31/f32 与现价 f3、昨收 f4 是同一次快照，本就自洽；
   * 但统一成「现价 − 昨收」的唯一权威口径后，两条降级通道与东财主通道
   * 的口径完全一致，也避免上游字段漂移时出现数字对不上。
   */
  const derivedChange = prevClose > 0 ? Number((price - prevClose).toFixed(2)) : num(f[31]);
  const derivedPct =
    prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : num(f[32]);
  /*
   * 腾讯快照的个股静态属性字段（协议索引，仅 kind='stock' 时解析）：
   *   f[38]=换手率(%)  f[49]=量比  f[52]=市盈率(动)  f[46]=市净率
   *   f[44]=流通市值(亿)  f[45]=总市值(亿)
   * 指数快照在对应位置是空串，numOrNull 自然解析成 null，指数行为与旧版一致。
   * 市值腾讯口径为「亿」，服务端/前端口径为「元」（东财 f116 直接是元），×1e8 换算。
   * 全部不能用 0 冒充空值——0 会被读成「这家公司市值 0」这种真实结论，
   * 显示「—」（null）才是对「降级通道拿不到」的如实表达。
   */
  const stockAttrs =
    kind === 'stock'
      ? {
          turnover: numOrNull(f[38]),
          volumeRatio: numOrNull(f[49]),
          pe: numOrNull(f[52]),
          pb: numOrNull(f[46]),
          floatCapYi: numOrNull(f[44]),
          marketCapYi: numOrNull(f[45]),
        }
      : {
          turnover: null,
          volumeRatio: null,
          pe: null,
          pb: null,
          floatCapYi: null,
          marketCapYi: null,
        };
  // 股本可由「市值 ÷ 价格」反推（停牌 stale 时 price 是昨收，反推结果仍近似正确）
  const totalShares =
    stockAttrs.marketCapYi !== null && price > 0
      ? Math.round((stockAttrs.marketCapYi * 1e8) / price)
      : null;
  const floatShares =
    stockAttrs.floatCapYi !== null && price > 0
      ? Math.round((stockAttrs.floatCapYi * 1e8) / price)
      : null;
  return {
    secid,
    code: String(f[2] ?? ''),
    name: name || String(f[1] ?? ''),
    price,
    change: stale ? 0 : derivedChange,
    pct: stale ? 0 : derivedPct,
    open,
    high,
    low,
    prevClose,
    /** 盘前无成交价时为 true：此时 price 是昨收 */
    stale,
    volume: num(f[36], 0), // 手
    amount: num(f[37], 0) * 10000, // 万元 → 元
    turnover: stockAttrs.turnover,
    volumeRatio: stockAttrs.volumeRatio,
    marketCap: stockAttrs.marketCapYi !== null ? Math.round(stockAttrs.marketCapYi * 1e8) : null,
    floatCap: stockAttrs.floatCapYi !== null ? Math.round(stockAttrs.floatCapYi * 1e8) : null,
    /** 腾讯 f[52] = 市盈率(动)，与东财主通道 f162 口径一致；拿不到就 null，不用 TTM 冒充动态 */
    pe: stockAttrs.pe,
    peCaliber: stockAttrs.pe !== null ? 'dynamic' : undefined,
    pb: stockAttrs.pb,
    totalShares,
    floatShares,
    amplitude: prevClose > 0 ? num(((high - low) / prevClose) * 100) : 0,
    source: 'tencent',
    degraded: true,
  };
}

/** 降级通道的单只指数报价 */
export async function fetchIndexFallback(secid) {
  const symbol = toTxSymbol(secid);
  const map = await txSnapshots([symbol]);
  const f = map.get(symbol);
  if (!f) throw new Error(`指数通道查无此标的：${secid}`);
  const known = INDEX_UNIVERSE.find((i) => i.secid === secid);
  return txSnapshotToQuote(f, secid, known?.name, 'index');
}

/** 降级通道的指数清单（一次请求批量取回） */
export async function fetchIndexListFallback() {
  const symbols = INDEX_UNIVERSE.map((i) => toTxSymbol(i.secid));
  const map = await txSnapshots(symbols);
  const items = [];
  for (const idx of INDEX_UNIVERSE) {
    const f = map.get(toTxSymbol(idx.secid));
    if (f) items.push(txSnapshotToQuote(f, idx.secid, idx.name, 'index'));
  }
  return { total: items.length, items, source: 'tencent' };
}

/* ------------------------------------------------------------------ */
/* 通道三：腾讯 K 线（日/周/月 + 分钟，含板块合成指数）                  */
/* ------------------------------------------------------------------ */

/**
 * 交易所前缀：沪市 sh / 北交所 bj / 深市 sz。
 * 腾讯与新浪使用完全相同的前缀体系，因此共用这一判定。
 */
function exchangePrefix(market, code) {
  if (String(market) === '1') return 'sh';
  // 北交所：92 开头 / 4、8 开头（老三板与北交所）
  if (/^(92|4|8)/.test(code)) return 'bj';
  return 'sz';
}

/** 东财 secid → 腾讯 symbol（sh/sz/bj 前缀） */
export function toTxSymbol(secid) {
  const [market, code] = String(secid).split('.');
  return `${exchangePrefix(market, code)}${code}`;
}

/**
 * 东财 secid → 新浪 symbol。
 * 与腾讯同用 sh/sz/bj 前缀；但新浪**没有板块指数**，遇到 90.BKxxxx 直接报错，
 * 避免把板块代码当成个股去请求、浪费一次往返还拿回空数组。
 */
export function toSinaSymbol(secid) {
  const [market, code] = String(secid).split('.');
  if (String(market) === '90') throw new Error(`新浪通道不支持板块代码：${secid}`);
  return `${exchangePrefix(market, code)}${code}`;
}

/** 周期映射：东财 klt → 腾讯周期 */
const TX_PERIOD = {
  101: 'day',
  102: 'week',
  103: 'month',
};

/** 复权映射：东财 fqt → 腾讯复权后缀（0 不复权 / 1 前复权 / 2 后复权） */
const TX_FQT = { 0: '', 1: 'qfq', 2: 'hfq' };

/**
 * 腾讯主机候选。
 * `web.ifzq.gtimg.cn` 已被上游 WAF 按 IP 拦截（HTTP 501 + waf.tencent.com/501page.html），
 * 而**不带 `web.` 前缀的 `ifzq.gtimg.cn` 同一套接口曾经仍然可用**（WAF 策略会变，两边都可能被拦）。
 */
const TX_HOSTS = ['https://ifzq.gtimg.cn', 'https://web.ifzq.gtimg.cn'];

/**
 * 腾讯主机熔断。
 * WAF 拦截是**按 IP 的全量拒绝**，失败后继续重试只会白白放大请求量：
 * 板块合成指数要逐只拉成分股（每个板块 8 只），RRG 一次要 10 个板块 = 80 只标的。
 * 连续失败到阈值就熔断该主机一段时间，期间直接跳过。
 */
const TX_BREAKER_THRESHOLD = 2;
const TX_BREAKER_COOLDOWN = 60_000;
const txHostState = new Map();

function txHostAllowed(key) {
  const st = txHostState.get(key);
  return !st || st.openUntil <= Date.now();
}

function txHostFailed(key) {
  const st = txHostState.get(key) || { fails: 0, openUntil: 0 };
  st.fails += 1;
  if (st.fails >= TX_BREAKER_THRESHOLD) {
    st.openUntil = Date.now() + TX_BREAKER_COOLDOWN;
    st.fails = 0;
  }
  txHostState.set(key, st);
}

function txHostRecovered(key) {
  const st = txHostState.get(key);
  if (st) {
    st.fails = 0;
    st.openUntil = 0;
  }
}

/** 腾讯日/周/月 K 线 */
const TX_KLINE_PATH = '/appstock/app/fqkline/get';
/** 腾讯分钟 K 线（m1/m5/m15/m30/m60），单次最多约 320 根 */
const TX_MINUTE_PATH = '/appstock/app/kline/mkline';

/**
 * 腾讯日/周/月 K 线（单只）。
 *
 * ⚠️ 腾讯 fqkline **一个请求只返回一只标的**：重复 `param` 只有最后一个生效，
 * 逗号分隔也只命中第一只（实测 8 只标的两种写法都只回 1 只）。
 * 因此「批量」必须拆成并发单只请求——原先的批量写法会让「用成分股合成板块指数」
 * 悄悄退化成「只用 1 只成分股合成」。
 */
async function txKlines(symbols, period, fqt, limit) {
  const suffix = TX_FQT[fqt] ?? 'qfq';

  /**
   * 取单只标的。
   * @returns 数组（主机通但该标的确无数据时返回 null）
   * @throws  主机整体不可用
   */
  const fetchOne = async (symbol) => {
    let hostError = null;
    for (const host of TX_HOSTS) {
      // 熔断中的主机直接跳过，不再白发请求
      if (!txHostAllowed(host)) continue;
      try {
        const param = encodeURIComponent(`${symbol},${period},,,${limit},${suffix}`);
        const body = await httpJson(`${host}${TX_KLINE_PATH}?param=${param}`, {
          headers: { Referer: 'https://gu.qq.com/' },
          timeout: 20000,
        });
        const parsed = parseTxKlines(body, [symbol], period, suffix);
        const rows = parsed.get(symbol);
        txHostRecovered(host);
        return rows?.length ? rows : null;
      } catch (e) {
        hostError = e;
        txHostFailed(host);
      }
    }    throw hostError || new Error(`腾讯 K 线不可用：${symbol}`);
  };

  if (symbols.length === 1) {
    const out = new Map();
    const rows = await fetchOne(symbols[0]);
    if (rows) out.set(symbols[0], rows);
    return out;
  }

  // 先探一只，确认主机可用再并发拉其余的（主机整体被封时不做无谓等待）
  const first = await fetchOne(symbols[0]);
  const rest = await withConcurrency(symbols.slice(1), 4, async (s) => {
    try {
      return await fetchOne(s);
    } catch {
      return null;
    }
  });
  const out = new Map();
  if (first) out.set(symbols[0], first);
  symbols.slice(1).forEach((s, i) => {
    if (rest[i]?.length) out.set(s, rest[i]);
  });
  return out;
}

/** 从腾讯响应里挑出 K 线数组（键名可能是 day / qfqday / hfqday …） */
function parseTxKlines(body, symbols, period, suffix) {
  const out = new Map();
  const data = body?.data;
  if (!data || typeof data !== 'object') return out;
  for (const symbol of symbols) {
    const node = data[symbol];
    if (!node) continue;
    const keys = Object.keys(node).filter((k) => Array.isArray(node[k]));
    // 优先精确匹配复权口径（qfqday / hfqday / day），再退到后缀匹配，最后兜底取第一个数组
    const key =
      keys.find((k) => k === `${suffix}${period}`) ??
      keys.find((k) => k.endsWith(period)) ??
      keys.find((k) => node[k].length && typeof node[k][0] === 'object');
    const rows = key ? node[key] : null;
    if (!Array.isArray(rows) || !rows.length) continue;
    out.set(symbol, rows);
  }
  return out;
}

/** 东财 klt → 腾讯分钟周期 */
const TX_MINUTE_PERIOD = { 1: 'm1', 5: 'm5', 15: 'm15', 30: 'm30', 60: 'm60' };

/**
 * 腾讯分钟 K 线（不复权）。
 * 行结构：[时间戳 YYYYMMDDHHmm, open, close, high, low, 成交量(手), {}, 涨跌幅]
 */
async function txMinuteKlines(symbol, minutes, limit) {
  const params = `param=${encodeURIComponent(`${symbol},${minutes},,${Math.min(limit, 320)}`)}`;
  let lastErr = null;
  for (const host of TX_HOSTS) {
    // 分钟线与日线是不同路径，WAF 策略也可能不同，因此熔断状态分开记
    const key = `${host}/minute`;
    if (!txHostAllowed(key)) continue;
    try {
      const body = await httpJson(`${host}${TX_MINUTE_PATH}?${params}`, {
        headers: { Referer: 'https://gu.qq.com/' },
        timeout: 20000,
      });
      const rows = body?.data?.[symbol]?.[minutes];
      txHostRecovered(key);
      if (Array.isArray(rows) && rows.length) return rows;
      lastErr = new Error(`腾讯分钟 K 线返回空（${host}）`);
    } catch (e) {
      lastErr = e;
      txHostFailed(key);
    }
  }
  throw lastErr || new Error('腾讯分钟 K 线不可用');
}

/* ------------------------------------------------------------------ */
/* 归一化的 K 线原始行                                                   */
/* ------------------------------------------------------------------ */
/** { t, date, open, close, high, low, volume } —— volume 统一为「手」 */

/**
 * 解析上游时间字符串 → epoch 毫秒（东八区）。
 * 腾讯日/周/月线是「YYYY-MM-DD」；腾讯分钟线是「YYYYMMDDHHmm」（无秒）；
 * 新浪分钟线是「YYYY-MM-DD HH:mm:ss」。
 * **不能一律 slice(0,10)**：分钟线若丢掉时分，同一天的所有 K 线会塌缩成同一时刻。
 */
function parseCnTime(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return 0;
  const iso = raw.replace(' ', 'T');
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (m) {
    const t = Date.parse(`${m[1]}T${m[2]}:${m[3] || '00'}+08:00`);
    return Number.isFinite(t) ? t : 0;
  }
  const t = Date.parse(`${iso}T00:00:00+08:00`);
  return Number.isFinite(t) ? t : 0;
}

/** 腾讯 K 线行 → 归一化原始行（腾讯成交量单位已是「手」） */
function txRowToRaw(row) {
  const [date, open, close, high, low, volume] = row;
  return {
    t: parseCnTime(date),
    date: String(date).slice(0, 10),
    open: num(open),
    close: num(close),
    high: num(high),
    low: num(low),
    volume: num(volume, 0),
    amount: null,
  };
}

/** 新浪 K 线行 → 归一化原始行（新浪成交量单位是「股」，需 ÷100 换算成「手」） */
function sinaRowToRaw(row) {
  const day = String(row?.day ?? '');
  const amt = row?.amount;
  return {
    t: parseCnTime(day),
    date: day.slice(0, 10),
    open: num(row?.open),
    close: num(row?.close),
    high: num(row?.high),
    low: num(row?.low),
    volume: Math.round(num(row?.volume, 0) / 100),
    // 只有 minutes 线带 amount（日/周/月线没有该字段）
    amount: amt === undefined || amt === null || amt === '' ? null : Math.round(Number(amt)),
  };
}

/**
 * 腾讯分钟 K 线行 → 归一化原始行。
 * 行结构：[时间戳 YYYYMMDDHHmm, open, close, high, low, 成交量(手), {}, 涨跌幅]
 * 成交量单位与腾讯日线一致（手），无需换算。
 */
function txMinuteRowToRaw(row) {
  const [stamp, open, close, high, low, volume] = row;
  const s = String(stamp);
  const date = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  const time = `${s.slice(8, 10)}:${s.slice(10, 12)}`;
  return {
    t: parseCnTime(`${date} ${time}`),
    date,
    open: num(open),
    close: num(close),
    high: num(high),
    low: num(low),
    volume: num(volume, 0),
    amount: null,
  };
}

/** 归一化原始行 → Bar */
function rawToBar(raw, prevClose) {
  const { open: o, close: c, high: h, low: l, volume: v } = raw;
  // 备用源多数不给成交额，用「均价 × 成交量」估算（量纲与东财口径一致，单位元）
  // 新浪分钟线带真实成交额，直接采信。
  const typical = (h + l + c) / 3;
  return {
    t: raw.t,
    open: o,
    close: c,
    high: h,
    low: l,
    volume: v,
    amount: raw.amount !== null && raw.amount !== undefined ? raw.amount : Math.round(typical * v * 100),
    pct: prevClose > 0 ? num(((c - prevClose) / prevClose) * 100) : 0,
    turnover: 0,
  };
}

/** 归一化原始行数组 → Bar 数组 */
function rawsToBars(raws) {
  const bars = [];
  let prevClose = 0;
  for (const raw of raws) {
    // 占位行（停牌 / 字段缺失，OHLC 全 0）直接丢弃：
    // 留着会让整段 K 线在图上画不出来（价格区间被 0 拉平）。
    if (!Number.isFinite(raw.close) || raw.close <= 0) continue;
    const bar = rawToBar(raw, prevClose);
    prevClose = bar.close;
    bars.push(bar);
  }
  return bars;
}

/* ------------------------------------------------------------------ */
/* 通道四：新浪 K 线（腾讯被反爬拦截时兜底）                              */
/* ------------------------------------------------------------------ */
const SINA_KLINE = 'https://quotes.sina.cn/cn/api/openapi.php/CN_MarketDataService.getKLineData';
const SINA_KLINE_ALT =
  'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData';

/** 东财 klt → 新浪 scale（分钟）：1 一分 / 240 日 / 1200 周 / 7200 月 */
const SINA_SCALE = { 1: 1, 5: 5, 15: 15, 30: 30, 60: 60, 101: 240, 102: 1200, 103: 7200 };

/**
 * 新浪 K 线（**不复权**）。
 * 优点：腾讯被 IP 级反爬拦截时它仍然可用，且补上了腾讯没有的 1 分钟线；
 *       `quotes.sina.cn` 开放接口的**分钟线带真实成交额**（日/周/月线没有）。
 * 代价：没有复权参数，与主通道的前复权口径在有分红除权的标的上会有差异。
 */
async function sinaKlines(symbol, klt, limit) {
  const scale = SINA_SCALE[klt];
  if (!scale) throw new Error(`备用通道暂不支持该周期（klt=${klt}）`);
  const datalen = Math.min(limit, 1023);
  let lastErr = null;
  for (const host of [SINA_KLINE, SINA_KLINE_ALT]) {
    try {
      const body = await httpJson(`${host}?symbol=${symbol}&scale=${scale}&ma=no&datalen=${datalen}`, {
        headers: { Referer: 'https://finance.sina.com.cn/' },
        timeout: 20000,
      });
      // quotes.sina.cn 返回 {result:{data:[…]}}；money.finance 返回裸数组
      const rows = Array.isArray(body) ? body : Array.isArray(body?.result?.data) ? body.result.data : null;
      if (rows?.length) return rows.map(sinaRowToRaw);
      lastErr = new Error(`新浪 K 线为空：${symbol}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error(`新浪 K 线为空：${symbol}`);
}

/**
 * 「历史明显残缺」的判定门槛：少于这么多根就认为该标的的 K 线不可用（典型如北交所）。
 * 不能直接拿请求根数当门槛，否则正常历史不足的次新股会每次都触发一次多余的新浪请求。
 */
const MIN_HISTORY = 60;

/**
 * 批量取一组标的的归一化 K 线。
 * 腾讯优先（一次请求多只）；**历史明显残缺的标的再单独落到新浪**——
 * 腾讯对北交所（bj 前缀）的历史返回是残缺的（实测只给当日 1 根，甚至 0 根），
 * 而新浪能给出上千根，因此这里按「谁更全用谁」的原则取舍。
 *
 * @returns Map<symbol, { raws, source, adjust }>
 */
async function rawsForSymbols(symbols, klt, fqt, limit) {
  const out = new Map();
  const short = [];
  const period = TX_PERIOD[klt];
  /** 需要真正请求的标的（其余命中内存缓存） */
  const pending = [];

  for (const s of symbols) {
    const cached = klineMemGet(`${s}|${klt}|${fqt}`);
    if (cached?.raws?.length) {
      out.set(s, cached);
    } else {
      pending.push(s);
    }
  }
  if (!pending.length) return out;

  if (period) {
    try {
      const map = await txKlines(pending, period, fqt, Math.min(limit, 1200));
      for (const s of pending) {
        const rows = map.get(s);
        if (rows?.length) {
          out.set(s, {
            raws: rows.map(txRowToRaw),
            source: 'tencent',
            adjust: fqt === 0 ? 'none' : fqt === 2 ? 'hfq' : 'qfq',
          });
          if (rows.length < MIN_HISTORY) short.push(s);
        } else {
          short.push(s);
        }
      }
    } catch {
      short.push(...pending);
    }
  } else {
    short.push(...pending);
  }

  if (short.length) {
    const fetched = await withConcurrency(short, 4, async (s) => {
      try {
        return await sinaKlines(s, klt, limit);
      } catch {
        return null;
      }
    });
    short.forEach((s, i) => {
      const raws = fetched[i];
      if (!raws?.length) return;
      const cur = out.get(s);
      if (!cur || raws.length > cur.raws.length) {
        out.set(s, { raws, source: 'sina', adjust: 'none' });
      }
    });
  }

  for (const [s, v] of out) klineMemSet(`${s}|${klt}|${fqt}`, v);
  return out;
}

/** 降级通道的个股 / 指数 K 线：腾讯（批量快）→ 新浪（兜底） */
export async function fetchKlineFallback({ secid, klt = 101, fqt = 1, limit = 1200 }) {
  const [market, code] = String(secid).split('.');
  const symbol = toTxSymbol(secid);
  /** @type {{ raws: any[], source: string, adjust: string } | null} */
  let hit = null;

  /* 第 3 级：腾讯分钟线（klt = 1/5/15/30/60，腾讯无复权参数，单次上限约 320 根） */
  const minutes = TX_MINUTE_PERIOD[klt];
  if (minutes) {
    const cached = klineMemGet(`${symbol}|${klt}|none`);
    if (cached?.raws?.length) {
      hit = cached;
    } else {
      try {
        const rows = await txMinuteKlines(symbol, minutes, limit);
        if (rows?.length) {
          hit = { raws: rows.map(txMinuteRowToRaw), source: 'tencent', adjust: 'none' };
          klineMemSet(`${symbol}|${klt}|none`, hit);
        }
      } catch {
        /* 分钟线不可用 → 落到日/周/月与新浪 */
      }
    }
  }

  /* 第 3.5 / 4 级：腾讯日/周/月（支持复权）→ 条数不足自动落到新浪 */
  const expected = Math.min(limit, minutes ? 320 : 1200);
  if (!hit || hit.raws.length < expected) {
    const map = await rawsForSymbols([symbol], klt, fqt, limit);
    const cand = map.get(symbol);
    if (cand && (!hit || cand.raws.length > hit.raws.length)) hit = cand;
  }

  if (!hit || !hit.raws.length) throw new Error(`备用通道 K 线不可用：${secid}`);
  const bars = rawsToBars(hit.raws);
  return {
    secid,
    code,
    name: '',
    klt: Number(klt),
    fqt: Number(fqt),
    bars,
    /*
     * 单根 bar 时不能拿开盘价当昨收（IPO 首日开盘价 ≠ 发行价），
     * 如实置 0 + prevCloseUnknown 标记，让前端用 quote.prevClose 修正。
     */
    prevClose: bars.length > 1 ? bars[bars.length - 2].close : 0,
    ...(bars.length === 1 ? { prevCloseUnknown: true } : {}),
    /** 数据来源，便于上层标注降级原因 */
    source: hit.source,
    /** 实际复权口径：腾讯日/周/月为 qfq/hfq，腾讯分钟线与新浪固定不复权 */
    adjust: hit.adjust,
  };
}

/**
 * 降级通道的板块 K 线。
 * 备用源没有东财板块指数的历史，只能用**成分股合成指数**：
 * 取流通市值最大的 N 只成分股，按流通市值加权合成 OHLC / 量 / 额。
 * 这与东财板块指数不是同一个东西，但趋势与相对强弱是可比的。
 */
export async function fetchBoardKlineFallback({ secid, limit = 250 }) {
  const code = String(secid).split('.').pop();
  const { boards, membership } = await boardUniverse();
  const board = boards.find((b) => b.code === code);
  if (!board) throw new Error(`备用通道查无此板块：${secid}`);

  const members = membership[code] || [];
  if (!members.length) throw new Error(`备用通道板块无成分股：${board.name}`);

  const universe = await sinaUniverse();
  const byCode = new Map(universe.map((r) => [r.code, r]));
  const picked = members
    .map((c) => byCode.get(c))
    .filter(Boolean)
    .sort((a, b) => b.floatCap - a.floatCap)
    .slice(0, 8);
  if (!picked.length) throw new Error(`备用通道板块成分股无行情：${board.name}`);

  const symbols = picked.map((p) => toTxSymbol(p.secid));

  /* 腾讯批量优先；条数不足的成分股（例如北交所）自动落到新浪 */
  const hitMap = await rawsForSymbols(symbols, 101, 1, Math.min(limit, 600));
  const rawsBySymbol = new Map();
  let source = 'tencent';
  let adjust = 'qfq';
  for (const s of symbols) {
    const hit = hitMap.get(s);
    if (!hit?.raws?.length) continue;
    rawsBySymbol.set(s, hit.raws);
    if (hit.source === 'sina') {
      source = 'sina';
      adjust = 'none';
    }
  }
  if (!rawsBySymbol.size) throw new Error(`备用通道板块成分股无历史行情：${board.name}`);

  /** 日期 → 各成分股该日的归一化原始行 */
  const byDate = new Map();
  const weights = [];
  for (let i = 0; i < symbols.length; i++) {
    const rows = rawsBySymbol.get(symbols[i]);
    if (!rows?.length) continue;
    const cap = picked[i].floatCap;
    weights.push({ symbol: symbols[i], w: cap > 0 ? cap : 1 });
    for (const raw of rows) {
      const bag = byDate.get(raw.date) || new Map();
      bag.set(symbols[i], raw);
      byDate.set(raw.date, bag);
    }
  }
  if (!byDate.size || !weights.length) throw new Error(`备用通道板块成分股无历史行情：${board.name}`);

  const dates = [...byDate.keys()].sort();
  const bars = [];
  let prevClose = 0;
  for (const d of dates) {
    const bag = byDate.get(d);
    let o = 0;
    let h = 0;
    let l = 0;
    let c = 0;
    let v = 0;
    let amt = 0;
    let wUsed = 0;
    for (const { symbol, w } of weights) {
      const raw = bag.get(symbol);
      if (!raw) continue;
      o += w * raw.open;
      h += w * raw.high;
      l += w * raw.low;
      c += w * raw.close;
      v += raw.volume;
      amt +=
        raw.amount !== null && raw.amount !== undefined
          ? raw.amount
          : ((raw.high + raw.low + raw.close) / 3) * raw.volume * 100;
      wUsed += w;
    }
    if (!wUsed) continue;
    const bar = {
      t: Date.parse(`${d}T00:00:00+08:00`),
      open: num(o / wUsed),
      close: num(c / wUsed),
      high: num(h / wUsed),
      low: num(l / wUsed),
      volume: Math.round(v),
      amount: Math.round(amt),
      pct: prevClose > 0 ? num(((c / wUsed - prevClose) / prevClose) * 100) : 0,
      turnover: 0,
    };
    prevClose = bar.close;
    bars.push(bar);
  }
  if (!bars.length) throw new Error(`备用通道板块合成指数为空：${board.name}`);
  return {
    secid,
    code,
    name: board.name,
    klt: 101,
    fqt: 1,
    bars,
    prevClose: bars.length > 1 ? bars[bars.length - 2].close : bars[0].open,
    /** 数据来源（tencent / sina） */
    source,
    /** 实际复权口径：新浪固定不复权 */
    adjust,
  };
}

/* ------------------------------------------------------------------ */
/* 通道二：F10 板块宇宙（含成分股）                                      */
/* ------------------------------------------------------------------ */

const BOARD_UNIVERSE_TTL = 7 * 24 * 3600_000;
/**
 * 板块宇宙缓存版本。
 *
 * 为什么要版本号：落盘缓存 TTL 是 7 天，改了板块名的清洗规则之后，
 * 旧缓存里的坏名字（比如 "HS300_"）会继续生效整整一周。
 * 规则一变就 bump 版本，旧缓存直接作废重扫。
 */
const BOARD_UNIVERSE_VERSION = 3;
let boardCache = { at: 0, boards: [], membership: {} };
let boardPending = null;

/**
 * 板块名规范化。
 *
 * 东财 F10 的 `BOARD_NAME` 原始值带下划线后缀：
 *   BK0500 → "HS300_"      BK0611 → "上证50_"
 *   BK0612 → "上证180_"    BK0610 → "央视50_"
 * 这是上游的变体命名残留（对比 "昨日连板_含一字"，中间的下划线是有意义的，
 * 不能一刀切删掉），但直接显示 "HS300_" 对用户是噪音。
 *
 * 处理规则：
 *   1. 指数主题板块给出通用中文名（这几个代码在行情通道里就叫沪深300 / 上证50）；
 *   2. 其余名称去掉尾部下划线。
 */
const BOARD_NAME_OVERRIDES = {
  BK0500: '沪深300',
  BK0611: '上证50',
  BK0612: '上证180',
  BK0610: '央视50',
};

export function normalizeBoardName(code, raw) {
  if (BOARD_NAME_OVERRIDES[code]) return BOARD_NAME_OVERRIDES[code];
  return String(raw ?? '').trim().replace(/_+$/, '');
}

/**
 * 扫描 F10 板块表，得到全部板块宇宙与成分股归属。
 * 分类优先级：行业一级 > 行业二级 > 地域 > 概念。
 */
export async function boardUniverse() {
  if (boardCache.boards.length && Date.now() - boardCache.at < BOARD_UNIVERSE_TTL) return boardCache;
  if (boardPending) return boardPending;

  const disk = readDisk('board-universe', BOARD_UNIVERSE_TTL);
  if (disk && Array.isArray(disk.boards) && disk.boards.length && disk.version === BOARD_UNIVERSE_VERSION) {
    boardCache = { at: Date.now(), boards: disk.boards, membership: disk.membership || {} };
    return boardCache;
  }

  boardPending = (async () => {
    /*
     * 分页规模。
     * ------------------------------------------------------------------
     * 这张报表是**一行一个「板块 × 成分股」**，全量 104,125 行。
     * 早先按 pageSize=500 扫描 = 209 页，任何一页失败都会被静默丢弃
     * （withConcurrency 把失败项置 null 后 filter 掉），
     * 结果就是**成分股名单被悄悄截断**：沪深300 只剩 267 只、
     * 中证500 只剩 474 只，而页面与接口都不会报任何错。
     *
     * 现在：① pageSize 提到 5000（21 页，请求数降到 1/10）；
     *      ② 失败页逐个重试；
     *      ③ 收尾核对总行数，对不上就重扫缺页，绝不把残缺数据写进缓存。
     */
    const PAGE_SIZE = 5000;
    const url =
      `${DC_WEB}?reportName=RPT_F10_CORETHEME_BOARDTYPE&columns=ALL&source=WEB&client=WEB` +
      `&pageSize=${PAGE_SIZE}&pageNumber=`;

    const fetchPage = async (p) => {
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const body = await httpJson(`${url}${p}`);
          const rows = body?.result?.data;
          if (Array.isArray(rows) && rows.length) return rows;
          lastErr = new Error(`第 ${p} 页返回空数据`);
        } catch (e) {
          lastErr = e;
        }
        await sleep(400 * (attempt + 1));
      }
      throw lastErr ?? new Error(`第 ${p} 页取数失败`);
    };

    const first = await httpJson(`${url}1`);
    const totalPages = Math.max(1, Number(first?.result?.pages || 1));
    const totalCount = Number(first?.result?.count || 0);

    let pageRows = new Map();
    pageRows.set(1, first?.result?.data ?? []);

    /** 逐页重试：失败的页单独补取，最多 3 轮 */
    const restPages = Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => i + 2);
    let pending = restPages;
    for (let round = 0; round < 3 && pending.length; round++) {
      const settled = await withConcurrency(pending, 4, async (p) => {
        try {
          return { p, rows: await fetchPage(p) };
        } catch {
          return { p, rows: null };
        }
      });
      pending = [];
      for (const s of settled) {
        if (s && s.rows) pageRows.set(s.p, s.rows);
        else if (s) pending.push(s.p);
      }
      if (pending.length) await sleep(600 * (round + 1));
    }

    const rows = [...pageRows.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, v]) => v);

    /*
     * 完整性核对：抓到的行数必须与上游声明的总数一致。
     * 对不上说明仍有页缺失 —— 这种数据**不能**进缓存（缓存 7 天，
     * 会把残缺名单固化一周），只能当场用并标注。
     */
    const complete = totalCount > 0 ? rows.length >= totalCount : pending.length === 0;
    if (!complete) {
      console.warn(
        `[板块宇宙] 扫描不完整：抓到 ${rows.length} 行 / 上游声明 ${totalCount} 行，` +
          `缺失页 [${pending.slice(0, 10).join(',')}${pending.length > 10 ? '…' : ''}]（${pending.length} 页）`,
      );
    }

    /** code -> { code, name, tags } */
    const map = new Map();
    /** boardCode -> Set(stockCode) */
    const membership = {};
    for (const row of rows) {
      const code = row?.NEW_BOARD_CODE;
      const stock = row?.SECURITY_CODE;
      if (!code || !row?.BOARD_NAME) continue;
      const hit = map.get(code) || { code, name: normalizeBoardName(code, row.BOARD_NAME), tags: new Set() };
      if (row.BOARD_TYPE) hit.tags.add(`${row.BOARD_TYPE}|${row.BOARD_LEVEL ?? ''}`);
      map.set(code, hit);
      if (stock) {
        const bag = membership[code] || (membership[code] = []);
        if (!bag.includes(String(stock))) bag.push(String(stock));
      }
    }

    const boards = [...map.values()].map((b) => ({
      code: b.code,
      name: b.name,
      secid: `90.${b.code}`,
      type: classifyBoard(b.tags),
    }));
    const value = { version: BOARD_UNIVERSE_VERSION, boards, membership };
    /*
     * 落盘缓存只在**扫描完整**时写。
     * 残缺名单一旦落盘会被固化 7 天（沪深300 少 30 只这种问题会连续一周出现），
     * 所以宁可每次重扫，也不能把缺页的数据存下来。
     */
    if (boards.length) {
      boardCache = { at: Date.now(), ...value, complete };
      if (complete) writeDisk('board-universe', value);
      return boardCache;
    }
    if (boardCache.boards.length) return boardCache;
    boardCache = { at: Date.now(), ...value };
    return boardCache;
  })();

  try {
    return await boardPending;
  } finally {
    boardPending = null;
  }
}

/** 板块分类：行业一级 > 行业二级 > 地域 > 概念 */
export function classifyBoard(tags) {
  const set = tags instanceof Set ? tags : new Set(tags || []);
  if (set.has('行业|1')) return 'industry';
  if (set.has('行业|2')) return 'industry';
  if (set.has('板块|')) return 'region';
  return 'concept';
}

/**
 * push2his 的熔断（降级通道自带）。
 *
 * 为什么需要：`fallback.mjs` 不走 `upstream.mjs` 的 `emFetch`，**没有熔断保护**。
 * 而板块指数要**逐个**拉 push2his（行业 159 个 / 地域 31 个），
 * 上游被封时每个请求都要等满超时 ——
 * 实测 31 个地域板块就要 15.5 秒，159 个行业板块更久，
 * 而这些板块指数只是「锦上添花」（拿不到就退到成分股聚合）。
 *
 * 这里按路径补一个熔断：失败一次，90 秒内直接跳过。
 * 命中时返回 null，调用方退到成分股聚合 —— **不假装有数据**。
 */
const pushHisBreaker = { until: 0 };
const PUSH_HIS_BREAKER_MS = 90_000;

/** 板块指数末根 K 线（push2his，路径与被封的 push2 相互独立） */
async function fetchBoardIndexQuote(secid) {
  if (pushHisBreaker.until > Date.now()) return null;
  const beg = fmtCnDate(Date.now() - 30 * 86400_000);
  const end = fmtCnDate(Date.now());
  const url =
    `${PUSH_HIS}/api/qt/stock/kline/get?secid=${secid}&klt=101&fqt=1&beg=${beg}&end=${end}&lmt=2` +
    `&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61`;
  let body;
  try {
    // 单次超时压到 5 秒：板块指数 K 线正常是亚秒级返回，
    // 被封时每个都等满 12 秒会把整页拖成半分钟
    body = await httpJson(url, { headers: { Referer: 'https://quote.eastmoney.com/' }, timeout: 5000 });
  } catch (e) {
    pushHisBreaker.until = Date.now() + PUSH_HIS_BREAKER_MS;
    throw e;
  }
  const bars = body?.data?.klines ?? [];
  if (!bars.length) return null;
  const p = bars[bars.length - 1].split(',');
  return {
    name: String(body?.data?.name || ''),
    price: num(p[2]),
    pct: num(p[8]),
    change: num(p[9]),
    amount: num(p[6], 0),
    volume: num(p[5], 0),
  };
}

/** 由成分股聚合板块的涨跌家数与领涨股 */
function aggregateMembers(members, byCode) {
  let up = 0;
  let down = 0;
  let amount = 0;
  let wSum = 0;
  let wPct = 0;
  let leader = null;
  for (const code of members || []) {
    const q = byCode.get(code);
    if (!q) continue;
    if (q.pct > 0) up += 1;
    else if (q.pct < 0) down += 1;
    amount += q.amount;
    const w = q.floatCap > 0 ? q.floatCap : 1;
    wSum += w;
    wPct += w * q.pct;
    if (!leader || q.pct > leader.pct) leader = q;
  }
  return {
    upCount: up,
    downCount: down,
    amount: num(amount, 0),
    memberPct: wSum > 0 ? num(wPct / wSum) : 0,
    leaderName: leader?.name ?? '',
    leaderPct: leader ? leader.pct : 0,
  };
}

/* ------------------------------------------------------------------ */
/* 板块主力净流入降级：新浪个股资金流聚合                               */
/* ------------------------------------------------------------------ */

/** 板块资金流聚合缓存有效期（毫秒）——资金是慢变量，5 分钟足够 */
const BOARD_FLOW_TTL = 5 * 60 * 1000;
/** 只聚合成交额前 N 个板块（资金榜用户只看头部，长尾拉了也看不过来） */
const BOARD_FLOW_TOP_BOARDS = 20;
/** 每个板块取成交额前 M 只成分股代表整个板块 */
const BOARD_FLOW_TOP_MEMBERS = 20;
/** 新浪资金流请求并发数——新浪对高频请求有限流，取保守值 */
const BOARD_FLOW_CONCURRENCY = 8;

/** 按板块类型缓存聚合结果；pending 表防止并发请求重复拉同一批个股 */
let boardFlowCache = { at: 0, byType: new Map() };
const boardFlowPending = new Map();

/**
 * 新浪个股资金流：只取超大单 + 大单净额（= 主力净额，与东财 f62 同口径）。
 * 不调用 fetchSinaHqQuote —— 板块聚合只需要净额，少一次请求就少一份限流压力。
 * @param {string} secid 个股 secid
 * @returns {Promise<number|null>} 主力净额（元），数据缺失返回 null
 */
async function sinaMainNet(secid) {
  const symbol = toSinaSymbol(secid);
  const stats = await httpJson(`${SINA_FLOW}MoneyFlow.ssi_ssfx_flzjtj?daima=${symbol}`, {
    headers: { Referer: 'https://finance.sina.com.cn/' },
    timeout: 8000,
  });
  if (!stats || typeof stats !== 'object') throw new Error('新浪资金流接口无数据');

  /** 净额 = 流入 − 流出；任一侧缺失都当无效，绝不用 0 冒充 */
  const net = (inKey, outKey) => {
    const a = Number(stats[inKey]);
    const b = Number(stats[outKey]);
    return Number.isFinite(a) && Number.isFinite(b) ? a - b : null;
  };
  const superLarge = net('r0_in', 'r0_out');
  const large = net('r1_in', 'r1_out');
  return superLarge === null || large === null ? null : superLarge + large;
}

/**
 * 按板块成分股聚合主力净流入。
 * ------------------------------------------------------------------
 * 口径说明：东财 f62 是板块资金流的**整体净额**，这里用「头部成分股净额之和」近似，
 * 覆盖的是成交额前 20 只权重股而非全部成分股，因此数值偏保守。
 * 返回体必须带 flowSource='sina-aggregated'，让页面如实标注来源，
 * 不能把聚合值伪装成上游原值。
 *
 * @param {string} type 板块类型
 * @param {Array} quotes 已按成交额降序的板块行情
 * @param {Object} membership boardCode -> 成分股代码数组
 * @param {Map} byCode 股票代码 -> 新浪快照
 * @returns {Promise<Map<string, number>>} boardCode -> 主力净额（元）
 */
async function aggregateBoardFlow(type, quotes, membership, byCode) {
  const hit = boardFlowCache.byType.get(type);
  if (hit && Date.now() - boardFlowCache.at < BOARD_FLOW_TTL) return hit;
  if (boardFlowPending.has(type)) return boardFlowPending.get(type);

  const pending = (async () => {
    const targets = quotes.slice(0, BOARD_FLOW_TOP_BOARDS);
    /** 每个板块的头部成分股（跨板块去重后再发请求） */
    const picksOf = new Map();
    const symbols = new Map(); // code -> secid
    for (const b of targets) {
      const picks = (membership[b.code] || [])
        .map((c) => byCode.get(c))
        .filter(Boolean)
        .sort((a, c) => c.amount - a.amount)
        .slice(0, BOARD_FLOW_TOP_MEMBERS);
      picksOf.set(b.code, picks);
      for (const p of picks) if (!symbols.has(p.code)) symbols.set(p.code, p.secid);
    }

    const list = [...symbols.entries()];
    const flows = await withConcurrency(list, BOARD_FLOW_CONCURRENCY, async ([, secid]) => {
      try {
        return await sinaMainNet(secid);
      } catch {
        return null;
      }
    });
    const byCodeFlow = new Map();
    list.forEach(([code], i) => {
      if (flows[i] !== null) byCodeFlow.set(code, flows[i]);
    });

    const out = new Map();
    for (const b of targets) {
      const picks = picksOf.get(b.code) || [];
      let sum = 0;
      let got = 0;
      for (const p of picks) {
        const v = byCodeFlow.get(p.code);
        if (v !== null && v !== undefined) {
          sum += v;
          got++;
        }
      }
      // 必须有足够多的成分股拿到真实资金流才给数；凑不齐就留 null（页面显示「—」）
      if (picks.length && got >= Math.ceil(picks.length / 2)) out.set(b.code, Math.round(sum));
    }

    boardFlowCache = { at: Date.now(), byType: new Map(boardFlowCache.byType) };
    boardFlowCache.byType.set(type, out);
    return out;
  })();

  boardFlowPending.set(type, pending);
  try {
    return await pending;
  } finally {
    boardFlowPending.delete(type);
  }
}

/** 降级通道的板块列表 */
export async function fetchBoardsFallback(type = 'industry') {
  const { boards, membership } = await boardUniverse();
  const targets = boards.filter((b) => b.type === type);
  if (!targets.length) return [];

  const universe = await sinaUniverse();
  const byCode = new Map(universe.map((r) => [r.code, r]));

  // 概念板块有近 900 个，逐个拉指数 K 线（push2his）既慢又没必要：
  // 板块数量少时才取真实指数，量大的类型改用成分股加权聚合。
  const useIndexQuote = targets.length <= 200;

  const quotes = await withConcurrency(targets, useIndexQuote ? 12 : 16, async (b) => {
    const members = membership[b.code] || [];
    const agg = aggregateMembers(members, byCode);
    let index = null;
    if (useIndexQuote) {
      try {
        index = await fetchBoardIndexQuote(b.secid);
      } catch {
        /* 指数 K 线不可用时退到成分股聚合 */
      }
    }
    return {
      secid: b.secid,
      code: b.code,
      name: b.name,
      type,
      // 板块指数涨跌幅优先用真实指数；取不到时用流通市值加权聚合
      pct: index ? index.pct : agg.memberPct,
      price: index ? index.price : 0,
      change: index ? index.change : 0,
      amount: index && index.amount ? index.amount : agg.amount,
      upCount: agg.upCount,
      downCount: agg.downCount,
      leaderName: agg.leaderName,
      leaderPct: agg.leaderPct,
      mainNetInflow: null,
    };
  });

  const clean = quotes.filter(Boolean).sort((a, b) => b.amount - a.amount);

  // 在主通道被限流时用新浪个股资金流聚合出板块主力净额；
  // 聚合失败也不能影响板块行情本身，资金列保持 null（页面显示「—」）。
  let flowMap = new Map();
  try {
    flowMap = await aggregateBoardFlow(type, clean, membership, byCode);
  } catch (e) {
    console.warn(`[fallback] ${type} 板块资金流聚合失败，资金列保持空值`, e.message);
  }

  return clean.map((b) => ({
    ...b,
    mainNetInflow: flowMap.has(b.code) ? flowMap.get(b.code) : null,
    // 聚合口径与东财原值不同，必须带来源标记，由页面如实提示
    ...(flowMap.has(b.code) ? { flowSource: 'sina-aggregated' } : {}),
  }));
}

/** 降级通道的板块成分股 */
export async function fetchBoardMembersFallback(secid, limit = 100) {
  const code = String(secid).split('.').pop();
  const { membership } = await boardUniverse();
  const members = membership[code] || [];
  if (!members.length) return [];
  const universe = await sinaUniverse();
  const byCode = new Map(universe.map((r) => [r.code, r]));
  const out = [];
  for (const c of members) {
    const q = byCode.get(c);
    if (!q) continue;
    out.push(stripInternal(q));
    if (out.length >= limit) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 通道五：新浪实时快照（hq.sinajs.cn）                                 */
/* ------------------------------------------------------------------ */

/**
 * 新浪实时快照 → Quote 片段。
 * ------------------------------------------------------------------
 * `hq.sinajs.cn` 必须带 `Referer: https://finance.sina.com.cn/`，否则直接 403
 * （新浪的防盗链）。带了之后它给出的字段比腾讯快照更全：
 * 今开 / 昨收 / 现价 / 最高 / 最低 / 成交量（股）/ **成交额（元）** / 数据时间。
 *
 * 成交额是算「主力净占比」的分母（主力净额 ÷ 成交额 = 东财 f57 口径），
 * 腾讯快照虽然也有，但北交所老代码在腾讯那边是陈旧缓存（见 fetchStockSnapshotFallback）。
 */
const SINA_HQ = 'https://hq.sinajs.cn/list=';

export async function fetchSinaHqQuote(secid) {
  const symbol = toSinaSymbol(secid);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(`${SINA_HQ}${symbol}`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://finance.sina.com.cn/' },
    });
    if (!res.ok) throw new Error(`新浪快照 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const text = new TextDecoder('gbk').decode(buf);
    const eq = text.indexOf('="');
    const end = text.lastIndexOf('"');
    if (eq < 0 || end <= eq) throw new Error('新浪快照响应为空');
    const f = text.slice(eq + 2, end).split(',');
    // 字段位：0 名称 1 今开 2 昨收 3 现价 4 最高 5 最低 6 买一 7 卖一
    //         8 成交量(股) 9 成交额(元) … 30 日期 31 时间
    if (f.length < 32) throw new Error('新浪快照字段不足');
    const price = num(f[3]);
    const prevClose = num(f[2]);
    /*
     * 盘前（09:30 开盘前）与集合竞价初期，新浪快照的**当日成交价是 0**，
     * 但昨收（字段 2）是有效的。
     *
     * 这时候应该用**昨收**当现价 —— 所有行情软件盘前都是这么显示的，
     * 也和本项目「开盘/最高/最低为 0 时用现价兜底」「缺失数据不用 0 冒充」的口径一致。
     * 之前这里直接抛「无有效价格」，结果是**盘前整条资金流降级通道不可用**：
     * 资金监控面板在 9:00~9:30 打开是一片空白，而真相只是「还没开盘」。
     */
    if (price <= 0) {
      if (prevClose <= 0) throw new Error('新浪快照无有效价格');
      const tradeDate = String(f[30] ?? '');
      const tradeTime = String(f[31] ?? '');
      return {
        secid,
        code: symbol.slice(2),
        name: String(f[0] ?? ''),
        price: prevClose,
        prevClose,
        open: prevClose,
        high: prevClose,
        low: prevClose,
        change: 0,
        pct: 0,
        volume: 0,
        amount: 0,
        tradeDate,
        tradeTime,
        source: 'sina-hq',
        /** 盘前尚无成交价：price 取的是昨收 */
        preOpen: true,
      };
    }
    const open = num(f[1]) > 0 ? num(f[1]) : price;
    const high = num(f[4]) > 0 ? num(f[4]) : price;
    const low = num(f[5]) > 0 ? num(f[5]) : price;
    return {
      secid,
      code: symbol.slice(2),
      name: String(f[0] ?? ''),
      price,
      prevClose,
      open,
      high,
      low,
      change: Number((price - prevClose).toFixed(2)),
      pct: prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0,
      // 新浪成交量单位为「股」，东财口径为「手」
      volume: Math.round(num(f[8], 0) / 100),
      amount: num(f[9], 0),
      /** 数据时间：用于判断这条快照是不是陈旧的 */
      tradeDate: String(f[30] ?? ''),
      tradeTime: String(f[31] ?? ''),
      source: 'sina-hq',
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* 通道六：新浪资金流向                                                */
/* ------------------------------------------------------------------ */

/**
 * 新浪资金流向（降级通道）。
 * ------------------------------------------------------------------
 * 东财 `push2his /api/qt/stock/fflow/kline/get` 与 push2 同族，同样会被
 * 上游按 IP 级封禁。被封时资金流向面板会整块空白（页面显示「资金流向数据暂不可用」），
 * 这里用新浪的公开接口还原同一份结构：
 *
 *   - `MoneyFlow.ssi_ssfx_flzjtj` 当日四档资金流入流出
 *       r0=超大单 r1=大单 r2=中单 r3=小单，每档给出 in / out；
 *       净额 = in − out；「主力」= 超大单 + 大单（与东财口径一致）。
 *   - `MoneyFlow.ssl_qsfx_zjlrqs` 历史资金流趋势（按 opendate 倒序）
 *
 * 「主力净占比」= 主力净额 ÷ 当日成交额（与东财 f57 同口径）。
 * 成交额取自新浪实时快照；快照也拿不到时如实置 null（界面显示「—」），
 * 不用「净额绝对值之和」这种分母去凑一个看着像但对不上的数。
 */
const SINA_FLOW =
  'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/';

/** 历史资金流缓存有效期（毫秒）——日频数据一天更新一次，10 分钟足够 */
const SINA_FLOW_HISTORY_TTL = 10 * 60 * 1000;
/** 历史资金流缓存：secid -> { at, points } */
const sinaFlowHistoryCache = new Map();
/** 同一 secid 的并发请求合并，避免重复拉取 */
const sinaFlowHistoryPending = new Map();

/**
 * 新浪历史资金流（lscjfb）：近 60 个交易日 × 14 字段。
 * ------------------------------------------------------------------
 * 实测口径：`netamount = r0_net + r1_net + r2_net + r3_net`（四档合计），
 * 主力净额 = r0_net + r1_net（超大单 + 大单，与东财 f62 同口径）。
 * 转成与东财 fflow 一致的 points 结构，调用方无需区分来源。
 *
 * @param {string} secid 个股 secid
 * @param {number} headers 复用请求头（避免重复声明）
 * @returns {Promise<Array<{t:number, main:number, small:number, medium:number, large:number, superLarge:number, mainRatio:null}>>}
 */
async function fetchSinaFlowHistory(secid, headers) {
  const hit = sinaFlowHistoryCache.get(secid);
  if (hit && Date.now() - hit.at < SINA_FLOW_HISTORY_TTL) return hit.points;
  if (sinaFlowHistoryPending.has(secid)) return sinaFlowHistoryPending.get(secid);

  const pending = (async () => {
    const symbol = toSinaSymbol(secid);
    /*
     * 必须带分页 + 排序参数：不带时 lscjfb 固定返回 2010 年的前 60 条，
     * 实测 page=1&num=60&sort=opendate&asc=0 才拿到最近 60 个交易日（倒序）。
     */
    const url = `${SINA_FLOW}MoneyFlow.ssl_qsfx_lscjfb?page=1&num=60&sort=opendate&asc=0&daima=${symbol}`;
    const rows = await httpJson(url, { headers });
    if (!Array.isArray(rows)) throw new Error('新浪历史资金流接口无数据');

    const points = rows
      .map((r) => {
        /** 日期 "2010-05-31" → 毫秒时间戳（UTC+8 当天零点） */
        const d = String(r.opendate ?? '');
        const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+08:00`) : NaN;
        const superLarge = Number(r.r0_net);
        const large = Number(r.r1_net);
        const medium = Number(r.r2_net);
        const small = Number(r.r3_net);
        if (
          !Number.isFinite(t) ||
          !Number.isFinite(superLarge) ||
          !Number.isFinite(large) ||
          !Number.isFinite(medium) ||
          !Number.isFinite(small)
        ) {
          return null;
        }
        return {
          t,
          main: Math.round(superLarge + large),
          small: Math.round(small),
          medium: Math.round(medium),
          large: Math.round(large),
          superLarge: Math.round(superLarge),
          // lscjfb 没有主力净占比列，不能拿 netamount 的总占比冒充；如实置 null
          mainRatio: null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t);

    sinaFlowHistoryCache.set(secid, { at: Date.now(), points });
    return points;
  })();

  sinaFlowHistoryPending.set(secid, pending);
  try {
    return await pending;
  } finally {
    sinaFlowHistoryPending.delete(secid);
  }
}

export async function fetchCapitalFlowFallback(secid) {
  const symbol = toSinaSymbol(secid);
  const headers = { Referer: 'https://finance.sina.com.cn/' };
  const stats = await httpJson(`${SINA_FLOW}MoneyFlow.ssi_ssfx_flzjtj?daima=${symbol}`, {
    headers,
  });
  if (!stats || typeof stats !== 'object') throw new Error('新浪资金流接口无数据');

  const netOf = (inKey, outKey) => {
    const a = Number(stats[inKey]);
    const b = Number(stats[outKey]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.round(a - b);
  };

  const superLarge = netOf('r0_in', 'r0_out');
  const large = netOf('r1_in', 'r1_out');
  const medium = netOf('r2_in', 'r2_out');
  const small = netOf('r3_in', 'r3_out');
  const main = superLarge === null || large === null ? null : superLarge + large;

  // 成交额：新浪实时快照（带时间戳，可判断新鲜度）
  let amount = 0;
  let quoteName = '';
  try {
    const q = await fetchSinaHqQuote(secid);
    amount = q.amount;
    quoteName = q.name;
  } catch {
    amount = 0;
  }

  const mainRatio =
    main === null || !(amount > 0) ? null : Number(((main / amount) * 100).toFixed(2));

  /** 日频历史序列：新浪单独拉 lscjfb；失败不影响当日四档，points 保持空数组 */
  let points = [];
  try {
    points = await fetchSinaFlowHistory(secid, headers);
  } catch (e) {
    console.warn(`[fallback] ${secid} 历史资金流拉取失败`, e.message);
  }

  return {
    secid,
    name: String(stats.name ?? quoteName ?? ''),
    main,
    superLarge,
    large,
    medium,
    small,
    mainRatio,
    /**
     * 占比口径：新浪通道算的是「主力净额 ÷ 成交额」，与东财 f57 **同口径**，
     * 只是由本地计算而不是上游直接给，所以标 equivalent 而不是 upstream。
     */
    ratioSource: mainRatio === null ? 'unknown' : 'equivalent',
    source: 'sina',
    /** 日频历史序列（lscjfb，近 60 交易日）；历史拉取失败时为空数组 */
    points,
    /** 历史来源口径，便于上层区分东财 fflow 与新浪 lscjfb */
    historySource: points.length ? 'sina-lscjfb' : 'none',
  };
}
