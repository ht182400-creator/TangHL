/**
 * 糖葫芦 Web 版 · 前端 API 客户端（唯一数据入口）
 * ------------------------------------------------------------------
 * 所有页面/模块必须通过本文件访问后端，禁止直接 fetch 上游（存在跨域）。
 * 后端路由清单见 server/routes.mjs，与本文件一一对应。
 */

import type {
  AccountState, AlertCondition, BacktestConfig, BacktestResult, Board, CapitalFlowSummary,
  DragonTigerRow, Fundamentals, IndustryGraph, IndustryPanorama, Klt, KlineSeries, MarketRhythm,
  NewsItem, Note, Quote, QuoteListResult, ResearchDoc, SecId, Security, TestAccount, Tier, TierId, AgentMessage, AgentContext, AgentFilter,
} from './types';

const BASE = '/api';

/**
 * 当前会话令牌。
 * 后端所有账户相关接口都走 `Authorization: Bearer <token>` 鉴权，
 * 因此这里保存一份令牌副本，由 store 在登录/登出时同步过来
 * （避免 api.ts ↔ store.ts 循环依赖）。
 */
let authToken: string | null = null;

/** 设置（或清除）会话令牌 */
export function setAuthToken(token: string | null | undefined): void {
  authToken = token ? String(token) : null;
}

/** 当前会话令牌 */
export function getAuthToken(): string | null {
  return authToken;
}

/* ------------------------------------------------------------------ */
/* 基础请求                                                             */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  constructor(message: string, readonly status?: number, readonly path?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (e) {
    throw new ApiError(`网络请求失败：${(e as Error).message}`, 0, path);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(`响应解析失败（${res.status}）`, res.status, path);
  }
  if (!res.ok) {
    throw new ApiError(body?.message || body?.error || `HTTP ${res.status}`, res.status, path);
  }
  return body as T;
}

function qs(params: Record<string, unknown> = {}): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/* ------------------------------------------------------------------ */
/* 轻量内存缓存（行情类请求）                                            */
/* ------------------------------------------------------------------ */

const cache = new Map<string, { at: number; data: unknown }>();
const CACHE_TTL = 8_000;

function cached<T>(key: string, loader: () => Promise<T>, ttl = CACHE_TTL): Promise<T> {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttl) return Promise.resolve(hit.data as T);
  return loader().then((data) => {
    cache.set(key, { at: Date.now(), data });
    return data;
  }).catch((err) => {
    if (hit) return hit.data as T;
    throw err;
  });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) return cache.clear();
  for (const k of Array.from(cache.keys())) if (k.includes(prefix)) cache.delete(k);
}

/* ------------------------------------------------------------------ */
/* 行情 / 基础数据                                                       */
/* ------------------------------------------------------------------ */

/** 批量行情。secids 形如 `1.600519,0.000001` */
export function getQuotes(secids: string[]): Promise<Quote[]> {
  if (!secids.length) return Promise.resolve([]);
  return cached(`quotes:${secids.join(',')}`, () =>
    request<Quote[]>(`/quotes${qs({ secids: secids.join(',') })}`));
}

/** 单只标的行情 */
export function getQuote(secid: SecId): Promise<Quote> {
  return cached(`quote:${secid}`, () => request<Quote>(`/quote${qs({ secid })}`));
}

/** K 线序列 */
export function getKline(secid: SecId, klt: Klt = 101, fqt = 1, limit = 1200): Promise<KlineSeries> {
  return cached(`kline:${secid}:${klt}:${fqt}:${limit}`, () =>
    request<KlineSeries>(`/kline${qs({ secid, klt, fqt, limit })}`), 15_000);
}

/**
 * 某一交易日的**分钟线**（用于「双击历史日K → 日K详情」里的当日分时）。
 * ------------------------------------------------------------------
 * 默认 K 线接口只给「最近 limit 根」，历史某天的分时取不到，
 * 所以这里带上 beg / end 让上游按区间回溯。
 *
 * @param day `YYYY-MM-DD` 或 `YYYYMMDD`
 */
export function getIntraday(secid: SecId, day: string, fqt = 1): Promise<KlineSeries> {
  const d = day.replace(/-/g, '');
  return cached(`intraday:${secid}:${d}:${fqt}`, () =>
    request<KlineSeries>(`/kline${qs({ secid, klt: 5, fqt, beg: d, end: d, limit: 240 })}`), 60_000);
}

/** 行情列表。board: all|sh|sz|cyb|kcb|hs|zj|etf */
export function getList(
  board: string,
  opts: { sort?: string; page?: number; size?: number; asc?: boolean } = {},
): Promise<QuoteListResult> {
  const { sort = 'pct', page = 1, size = 50, asc = false } = opts;
  return cached(`list:${board}:${sort}:${page}:${size}:${asc}`, async () => {
    // asc 必须传 '1' / '0'：
    // 服务端按 `asc === '1'` 解析，而 qs() 会把布尔值序列化成 'true' / 'false'，
    // 于是升序参数一直是「假」的 —— 跌幅榜、涨幅榜拿到的是同一份数据。
    const data = await request<QuoteListResult>(`/list${qs({ board, sort, page, size, asc: asc ? '1' : '0' })}`);
    if (!data.degraded) return data;
    // 把列表级降级标记打到每一行上：screener / watchlist 等页面直接拿 rows 渲染，
    // 不经过 list 响应体，只靠列表级标记会漏掉口径提示。
    return {
      ...data,
      items: data.items.map((q) => ({ ...q, degraded: true, source: data.source })),
    };
  });
}

/** 搜索标的（代码 / 名称 / 拼音） */
export function searchSymbols(q: string, limit = 20): Promise<Security[]> {
  return request(`/search${qs({ q, limit })}`);
}

/** 板块列表（行业 / 概念 / 地域） */
export function getBoards(type: 'industry' | 'concept' | 'region' = 'industry'): Promise<Board[]> {
  return cached(`boards:${type}`, () => request(`/boards${qs({ type })}`), 30_000);
}

/** 板块成分股 */
export function getBoardMembers(secid: SecId, limit = 100): Promise<Quote[]> {
  return cached(`members:${secid}:${limit}`, () =>
    request(`/board-members${qs({ secid, limit })}`), 20_000);
}

/* ------------------------------------------------------------------ */
/* 市场广度 / 情绪 / 龙虎榜 / 资金                                       */
/* ------------------------------------------------------------------ */

export function getMarketRhythm(): Promise<MarketRhythm> {
  return cached('rhythm', () => request('/market-rhythm'), 30_000);
}

export function getDragonTiger(date?: string): Promise<DragonTigerRow[]> {
  return request(`/dragon-tiger${qs({ date })}`);
}

export function getCapitalFlow(secid: SecId): Promise<CapitalFlowSummary> {
  return cached(`flow:${secid}`, () => request(`/capital-flow${qs({ secid })}`), 20_000);
}

/* ------------------------------------------------------------------ */
/* 财报 / F10 / 资讯 / 投研                                              */
/* ------------------------------------------------------------------ */

export function getFundamentals(secid: SecId): Promise<Fundamentals> {
  return cached(`fund:${secid}`, () => request(`/fundamentals${qs({ secid })}`), 300_000);
}

export function getNews(secid?: SecId, size = 30): Promise<NewsItem[]> {
  return request(`/news${qs({ secid, size })}`);
}

export function researchSearch(q: string, size = 12): Promise<ResearchDoc[]> {
  return request(`/research/search${qs({ q, size })}`);
}

export function getIndustryGraph(): Promise<IndustryGraph> {
  return cached('industry-graph', () => request('/research/industry-graph'), 60_000);
}

export function getIndustryPanorama(industry: string): Promise<IndustryPanorama> {
  return request(`/research/industry${qs({ industry })}`);
}

/* ------------------------------------------------------------------ */
/* DeepThinkCompStock 本地引擎（Python 服务代理）                         */
/* ------------------------------------------------------------------ */

/** 本地引擎状态 */
export interface DtStatus { ok: boolean; python?: string; watchlist?: string[]; message?: string }
/** 集成引擎（内部端口 / 托管状态） */
export interface DtEngineStatus { prefix: string; port: number; rootName: string; ready: boolean; managed: boolean }

/** 查询集成引擎状态 */
export function getDtEngine(): Promise<DtEngineStatus> {
  return request('/dt/engine');
}
/** 本地引擎搜索结果 */
export interface DtHit { code: SecId; dtCode: string; name: string; display: string }

/** 本地引擎是否在线 */
export function getDtHealth(): Promise<DtStatus> {
  return request('/deepthink/health');
}

/** 本地引擎标的搜索 */
export function searchDt(q: string): Promise<DtHit[]> {
  return request(`/deepthink/search${qs({ q })}`);
}

/** 本地引擎实时行情（字段以 Python 服务为准） */
export function getDtQuote(secid: SecId): Promise<Record<string, unknown>> {
  return request(`/deepthink/quote${qs({ secid })}`);
}

/** 本地引擎 K 线（本地通达信优先） */
export function getDtKline(secid: SecId, period = 'day', limit = 260): Promise<unknown[]> {
  return request(`/deepthink/kline${qs({ secid, period, limit })}`);
}

/** 本地引擎分时 */
export function getDtMinute(secid: SecId, date = ''): Promise<unknown> {
  return request(`/deepthink/minute${qs({ secid, date })}`);
}

/** 本地引擎财务简表 */
export function getDtFundamentals(secid: SecId, price = 0): Promise<Record<string, unknown>> {
  return request(`/deepthink/fundamentals${qs({ secid, price: price || undefined })}`);
}

/** 本地引擎个股聚合详情 */
export function getDtFull(secid: SecId): Promise<Record<string, unknown>> {
  return request(`/deepthink/full${qs({ secid })}`);
}

/** 五档盘口条目 */
export interface DtOrderLevel { price: number; vol: number }
/** 分时交易台：一次请求的完整快照（深度分析 /api/quote 口径） */
export interface DtQuoteDetail {
  code: string;
  errors?: string[];
  quote?: {
    code?: string; name?: string; price?: number; pre_close?: number;
    open?: number; high?: number; low?: number; change?: number; change_pct?: number;
    volume?: number; amount?: number; time?: string; turnover_pct?: number; amplitude_pct?: number;
    outer?: number; inner?: number; pe_dyn?: number; pb?: number;
    float_mv?: number; total_mv?: number; volume_ratio?: number; avg_price?: number;
    order_book?: { bids: DtOrderLevel[]; asks: DtOrderLevel[] };
    source?: string;
  };
  minute?: { t: string; price: number; avg: number; vol: number; amount: number }[];
  fund?: { t: string; main: number; super_big: number; big: number; mid: number; small: number }[];
  stats?: { pct_60d?: number; pct_360d?: number; pct_ytd?: number; hi_1y?: number; lo_1y?: number };
  announcements?: { date: string; title: string; code: string }[];
  finance?: Record<string, number | null>;
  holders?: { date: string; total: number; change_pct: number | null }[];
  margin?: { date: string; rzye: number; rqye: number; rzrqye: number; rzyezb: number }[];
  lhb?: { date: string; amount: number; change_pct: number | null; explain: string }[];
  company?: { org_name?: string; industry?: string; market?: string };
  forecast?: { org_num?: number; buy_num?: number; add_num?: number; eps_years?: { year: number; mark: string; eps: number | null }[] };
  profit_trend?: { year: number; net_profit: number; yoy: number | null }[];
  sentiment?: { days?: number; bull_pct?: number; bear_pct?: number };
  /** 近 5 日主力净额；字段口径以 Python `/api/stock/day5fund` 为准（main_net，非 main） */
  day_fund_5d?: { date: string; main_net: number }[];
  /** 北向资金（与深度分析 iframe 的市场综合小节对齐） */
  north?: {
    latest_date?: string;
    holdings?: number;
    hold_value?: number;
    ratio?: number;
    change_pct?: number;
    error?: string;
  };
}

/**
 * 分时交易台主数据（30 秒自动刷新）。
 * @param secid 内部标的 id
 */
export function getDtQuoteDetail(secid: SecId): Promise<DtQuoteDetail> {
  return request(`/deepthink/quote_detail${qs({ secid })}`);
}

/** 财务面板：一行财务指标（27 项之一） */
export interface DtFinanceRow {
  key: string;
  label: string;
  kind?: 'pct' | 'money' | 'plain' | string;
  values: (number | null)[];
}
/** 财务面板：财务指标表 */
export interface DtFinanceTable {
  code: string;
  periods: string[];
  rows: DtFinanceRow[];
  latest_period?: string;
  source?: string;
}
/** 财务面板：五维诊断评分 */
export interface DtFinanceDiag {
  code: string;
  period: string;
  score: number;
  dims: Record<string, number>;
  detail?: Record<string, number | null>;
  source?: string;
}
/** 财务面板：估值 / 最新指标 / 趋势 */
export interface DtFinanceCard {
  code: string;
  latest?: Record<string, number | null>;
  trend?: Record<string, unknown>;
  valuation?: {
    price?: number; pb?: number; eps_ttm?: number; pe_ttm?: number;
    rev_per_share?: number; ps_ttm?: number;
  };
  source?: string;
}
/** 财务面板：杜邦分析 */
export interface DtFinanceDupont {
  code: string;
  periods: string[];
  roe?: (number | null)[];
  npm?: (number | null)[];
  turnover?: (number | null)[];
  equity_mult?: (number | null)[];
  driver?: string;
  driver_desc?: string;
  source?: string;
}
/** 财务面板：完整响应（10 个子视图，字段以 Python local_panel 为准） */
export interface DtFinanceFull {
  code: string;
  error?: string;
  source?: string;
  table?: DtFinanceTable;
  diag?: DtFinanceDiag;
  card?: DtFinanceCard;
  dupont?: DtFinanceDupont;
  quarterly?: { code: string; periods: string[]; rows: DtFinanceRow[]; note?: string };
  balance?: { code: string; periods: string[]; rows: DtFinanceRow[]; ratios?: Record<string, number | null>; source?: string };
  cashflow?: { code: string; periods: string[]; rows: DtFinanceRow[]; quality?: Record<string, number | null>; note?: string };
  /** 本地量价：周度序列 + 最新一期摘要；序列字段与 periods 一一对应 */
  volume?: {
    code: string;
    periods: string[];
    close?: number[];
    volume_yi?: number[];
    amount_yi?: number[];
    chg_pct?: (number | null)[];
    vol_ratio?: (number | null)[];
    pattern?: string[];
    latest?: Record<string, unknown>;
    tip?: string;
    note?: string;
  };
}

/**
 * 本地财务面板（10 子视图，零网络毫秒级）。
 * 日更数据，缓存 5 分钟避免重复拉取。
 */
export function getDtFinanceFull(secid: SecId, price = 0, periods = 8): Promise<DtFinanceFull> {
  return cached(`dt-finance:${secid}:${price}`, () =>
    request<DtFinanceFull>(`/deepthink/finance_full${qs({ secid, price: price || undefined, periods })}`), 300_000);
}

/** 股东户数趋势（最近 5 期） */
export interface DtShareholders {
  total?: number | null;
  avg_holding?: number | null;
  change_pct?: number | null;
  trend?: { date: string; holders: number; change_pct: number | null }[];
  error?: string;
}
/** 龙虎榜历史条目 */
export interface DtLhbRow { date: string; amount: number; explain: string; change_pct: number | null }
/** 北向资金持股（holdings 单位：万股） */
export interface DtNorth {
  latest_date?: string;
  holdings?: number;
  hold_value?: number;
  ratio?: number | null;
  change_pct?: number | null;
  rows?: { date: string; holdings: number; hold_value: number; ratio: number | null; change_pct: number | null }[];
  error?: string;
}
/** 公告正文 */
export interface DtAnnouncement { title?: string; date?: string; content?: string; pdf_url?: string; error?: string }

/**
 * 股东户数趋势。单数据接口，冷缓存约 0.8s，前端缓存 5 分钟。
 */
export function getDtShareholders(secid: SecId): Promise<DtShareholders> {
  return cached(`dt-holders:${secid}`, () =>
    request<DtShareholders>(`/deepthink/shareholders${qs({ secid })}`), 300_000);
}

/**
 * 个股龙虎榜历史。前端缓存 5 分钟。
 */
export function getDtLhb(secid: SecId, limit = 5): Promise<{ rows: DtLhbRow[]; count: number; error?: string }> {
  return cached(`dt-lhb:${secid}:${limit}`, () =>
    request<{ rows: DtLhbRow[]; count: number; error?: string }>(`/deepthink/lhb${qs({ secid, limit })}`), 300_000);
}

/**
 * 北向资金持股。前端缓存 5 分钟。
 */
export function getDtNorth(secid: SecId, limit = 5): Promise<DtNorth> {
  return cached(`dt-north:${secid}:${limit}`, () =>
    request<DtNorth>(`/deepthink/north${qs({ secid, limit })}`), 300_000);
}

/**
 * 公告正文（artCode 来自 getNews 返回的 id）。
 */
export function getDtAnnouncement(artCode: string): Promise<DtAnnouncement> {
  return request<DtAnnouncement>(`/deepthink/announcement${qs({ artCode })}`);
}

/** 本地引擎回测绩效 */
export function getDtBacktest(): Promise<Record<string, unknown>> {
  return request('/deepthink/backtest');
}

/** 本地引擎自选股 */
export function getDtWatchlist(): Promise<unknown> {
  return request('/deepthink/watchlist');
}

/* ------------------------------------------------------------------ */
/* 账户 / 会员                                                           */
/* ------------------------------------------------------------------ */

export function getTiers(): Promise<Tier[]> {
  return cached('tiers', () => request('/tiers'), 600_000);
}

export function getAccount(): Promise<AccountState> {
  return request('/account');
}

/** 内置测试会员账号清单（本地演示用） */
export function getTestAccounts(): Promise<TestAccount[]> {
  return cached('test-accounts', () => request('/test-accounts'), 600_000);
}

export function requestLoginCode(phone: string): Promise<{ ok: boolean; message: string }> {
  return request('/auth/code', { method: 'POST', body: JSON.stringify({ phone }) });
}

export function login(phone: string, code: string): Promise<AccountState> {
  return request('/auth/login', { method: 'POST', body: JSON.stringify({ phone, code }) });
}

export function logout(): Promise<{ ok: boolean }> {
  return request('/auth/logout', { method: 'POST' });
}

export function subscribe(tier: TierId, cycle: 'monthly' | 'quarterly' | 'yearly'): Promise<{ orderId: string; user: unknown }> {
  return request('/subscribe', { method: 'POST', body: JSON.stringify({ tier, cycle }) });
}

/** 模拟「恢复购买」 */
export function restorePurchase(): Promise<{ ok: boolean; user: unknown }> {
  return request('/subscribe/restore', { method: 'POST' });
}

/* ------------------------------------------------------------------ */
/* Agent / AI 写指标                                                     */
/* ------------------------------------------------------------------ */

export function agentChat(messages: AgentMessage[], context?: AgentContext): Promise<{ reply: string; tools: string[]; filters?: AgentFilter[] }> {
  return request('/agent/chat', { method: 'POST', body: JSON.stringify({ messages, context }) });
}

/** 自然语言 → TScript 指标 / 策略代码 */
export function generateTscript(prompt: string, kind: 'indicator' | 'strategy' = 'indicator'): Promise<{ code: string; explanation: string }> {
  return request('/agent/tscript', { method: 'POST', body: JSON.stringify({ prompt, kind }) });
}

/* ------------------------------------------------------------------ */
/* 回测                                                                  */
/* ------------------------------------------------------------------ */

export function runBacktest(config: BacktestConfig): Promise<BacktestResult> {
  return request('/backtest', { method: 'POST', body: JSON.stringify(config) });
}

/* ------------------------------------------------------------------ */
/* 用户本地数据（自选 / 布局 / 笔记 / 提醒），走后端做「账号同步」                        */
/* ------------------------------------------------------------------ */

export function getUserData<T>(key: string): Promise<T | null> {
  return request(`/user-data/${encodeURIComponent(key)}`);
}

export function putUserData<T>(key: string, value: T): Promise<{ ok: boolean }> {
  return request(`/user-data/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(value) });
}

/* ------------------------------------------------------------------ */
/* 便捷导出                                                              */
/* ------------------------------------------------------------------ */

export const api = {
  getQuotes, getQuote, getKline, getIntraday, getList, searchSymbols, getBoards, getBoardMembers,
  getMarketRhythm, getDragonTiger, getCapitalFlow, getFundamentals, getNews,
  researchSearch, getIndustryGraph, getIndustryPanorama,
  getTiers, getAccount, getTestAccounts, requestLoginCode, login, logout, subscribe, restorePurchase,
  agentChat, generateTscript, runBacktest, getUserData, putUserData,
  getDtEngine, getDtHealth, searchDt, getDtQuote, getDtKline, getDtMinute,
  getDtFundamentals, getDtFull, getDtQuoteDetail, getDtFinanceFull, getDtBacktest, getDtWatchlist,
  getDtShareholders, getDtLhb, getDtNorth, getDtAnnouncement,
  invalidateCache,
};

export type Api = typeof api;
export type { AlertCondition, Note, BacktestConfig, BacktestResult };
