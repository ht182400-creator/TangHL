/**
 * 糖葫芦 Web 版 · 全局共享类型契约
 * ------------------------------------------------------------------
 * 所有业务模块（图表、缠论、指标、页面、后端）都必须以本文件为准。
 * 颜色遵循 A 股习惯：红涨绿跌。
 */

/* ============================ 基础 ============================ */

/** 交易所标识前缀：1=上交所 0=深交所/北交所 90=板块 100=其它 */
export type MarketPrefix = '1' | '0' | '90' | '100' | '47' | '115';

/** 唯一标的标识，形如 `1.600519` / `0.000001` / `90.BK0475` */
export type SecId = string;

export type BoardKind = 'stock' | 'index' | 'board' | 'etf' | 'fund';

export interface Security {
  secid: SecId;
  code: string;
  name: string;
  market: MarketPrefix;
  kind: BoardKind;
  /** 所属板块名称（行业），如「半导体」 */
  industry?: string;
  /** 所属概念 */
  concepts?: string[];
}

export interface Quote {
  secid: SecId;
  code: string;
  name: string;
  price: number;
  /** 涨跌额 */
  change: number;
  /** 涨跌幅 % */
  pct: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  /** 成交量（手） */
  volume: number;
  /** 成交额（元） */
  amount: number;
  /** 换手率 %（指数等非个股标的为 null，页面显示「—」） */
  turnover: number | null;
  /** 量比（上游缺失时为 null，页面显示「—」） */
  volumeRatio: number | null;
  /** 总市值（元，指数无此概念为 null） */
  marketCap: number | null;
  /** 流通市值（元，指数无此概念为 null） */
  floatCap: number | null;
  /**
   * 市盈率。**口径随数据源变化，不是固定值**：
   * - 主通道（东财 push2 f9）= 市盈率(**动态**)
   * - 降级通道（新浪 `per`）  = 市盈率(**静态**)
   *
   * 两者差异实测可达 2~3 倍（如天润乳业 动态 29.29 / 静态 75.53），
   * 都不是 TTM。页面必须在降级时改表头，不能让用户把两套口径当同一列比较。
   */
  pe: number | null;
  /**
   * 市盈率口径（随数据源变化）：
   * - 'dynamic' 主通道东财 f9 = 市盈率(动态)
   * - 'static'  降级通道新浪 per = 市盈率(静态)
   */
  peCaliber?: 'dynamic' | 'static';
  /** 市净率（指数等非个股标的为 null） */
  pb: number | null;
  /** 总股本（指数等非个股标的为 null） */
  totalShares: number | null;
  /** 流通股本（指数等非个股标的为 null） */
  floatShares: number | null;
  /** 所属行业 */
  industry?: string;
  /** 本行是否来自降级通道 */
  degraded?: boolean;
  /** 降级通道来源标识（如 'sina'） */
  source?: string;
  /**
   * 是否为「昨收价」而非当日成交价。
   * 盘前（未开盘）上游的当日成交价字段为 0，此时后端回退到昨收并置此标记，
   * 界面据此提示「昨收」，避免把昨收误读成当日实时价。
   */
  stale?: boolean;
}

/** 行情列表响应 */
export interface QuoteListResult {
  total: number;
  items: Quote[];
  /** 数据是否来自降级（备用）通道 */
  degraded?: boolean;
  /** 降级原因（上游报错原文） */
  degradedReason?: string;
  /** 降级通道来源标识（如 'sina'） */
  source?: string;
}

/** K 线周期 */
export type Klt = 1 | 5 | 15 | 30 | 60 | 101 | 102 | 103 | 104;

/** 复权方式 */
export type Fqt = 0 | 1 | 2;

export interface Bar {
  /** 时间戳（毫秒） */
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** 成交量（手） */
  volume: number;
  /** 成交额（元） */
  amount: number;
  /** 涨跌幅 % */
  pct: number;
  /** 换手率 % */
  turnover: number;
}

export interface KlineSeries {
  secid: SecId;
  code: string;
  name: string;
  klt: Klt;
  fqt: Fqt;
  bars: Bar[];
  /** 上一个交易日的收盘价，用于首根涨跌幅 */
  prevClose: number;
  /** 数据来源：东财主通道不返回此字段；'tdx'=本地通达信，'tencent'/'sina'=在线备用通道 */
  source?: 'tdx' | 'tencent' | 'sina';
  /** 实际复权口径：本地通达信与新浪均为不复权（'none'） */
  adjust?: 'qfq' | 'hfq' | 'none';
}

/* ============================ 板块 / 市场 ============================ */

export interface Board {
  secid: SecId;
  code: string;
  name: string;
  /** 类型：行业 / 概念 / 地域 */
  type: 'industry' | 'concept' | 'region';
  pct: number;
  price: number;
  change: number;
  /** 成交额 */
  amount: number;
  /** 上涨家数 */
  upCount: number;
  /** 下跌家数 */
  downCount: number;
  /** 领涨股 */
  leaderName: string;
  leaderPct: number;
  /** 主力净流入（上游缺失时为 null，页面显示「—」） */
  mainNetInflow: number | null;
  /**
   * 主力净流入的来源口径。
   * 'sina-aggregated' = 东财主通道被限流时，用新浪个股资金流按头部成分股聚合，
   * 覆盖前 20 大成分股，数值偏保守；未标注则为上游原值。
   */
  flowSource?: string;
}

export interface MarketRhythm {
  /** 涨停家数（上游不可用时为 null） */
  limitUp: number | null;
  /** 跌停家数 */
  limitDown: number | null;
  /** 炸板家数 */
  brokenLimit: number | null;
  /** 上涨家数 */
  advancers: number | null;
  /** 下跌家数 */
  decliners: number | null;
  /** 平盘家数 */
  unchanged: number | null;
  /** 赚钱效应 % */
  moneyEffect: number | null;
  /** 昨日涨停今日表现（连板效应） */
  yesterdayLimitUpPct: number | null;
  /** 涨停封板率 % */
  sealRate: number | null;
  /** 最高连板数 */
  maxConsecutive: number | null;
  /** 领涨涨停股 */
  limitUpLeaders: Quote[];
  /** 领涨行业 */
  hotIndustries: { name: string; pct: number; limitUp: number }[];
  updatedAt: number;
}

export interface DragonTigerRow {
  code: string;
  name: string;
  secid: SecId;
  /** 上榜原因 */
  reason: string;
  buyAmount: number;
  sellAmount: number;
  netAmount: number;
  /** 买入占比 % */
  buyRatio: number;
  /** 换手率 % */
  turnover: number;
  /** 涨跌幅 % */
  pct: number;
  /** 上榜次数 */
  times: number;
}

export interface CapitalFlowPoint {
  t: number;
  main: number;
  /** 超大单 */
  superLarge: number;
  large: number;
  medium: number;
  small: number;
}

export interface CapitalFlowSummary {
  secid: SecId;
  name: string;
  main: number | null;
  superLarge: number | null;
  large: number | null;
  medium: number | null;
  small: number | null;
  /**
   * 主力净流入占比 %（主力净额 ÷ 当日成交额 = 东财 f57 口径）。
   * 拿不到成交额时为 null（页面显示「—」），不用 0 冒充「占比 0%」。
   */
  mainRatio: number | null;
  /**
   * 占比口径来源：
   * - upstream   = 东财 f57 原值；
   * - equivalent = 上游没给占比字段，但本地按**同口径**（主力净额 ÷ 成交额）算出
   *                （新浪降级通道走的是这条路，与东财 f57 可直接比较）；
   * - derived    = 本地用「主力净额 ÷ 各单类净额绝对值之和」兜底，与成交额口径不同；
   * - unknown    = 算不出占比（分母缺失）。
   */
  ratioSource?: 'upstream' | 'equivalent' | 'derived' | 'unknown';
  /** 数据来源通道：upstream（东财主通道）/ sina（新浪降级通道） */
  source?: string;
  /** 是否走了降级通道 */
  degraded?: boolean;
  /** 降级原因（主通道的报错信息） */
  degradedReason?: string;
  points: CapitalFlowPoint[];
}

/* ============================ 财报 / F10 ============================ */

export interface FinancialPeriod {
  /** 报告期，如 2024-09-30 */
  period: string;
  revenue: number | null;
  revenueYoy: number | null;
  netProfit: number | null;
  netProfitYoy: number | null;
  grossMargin: number | null;
  netMargin: number | null;
  roe: number | null;
  eps: number | null;
  bps: number | null;
  /** 经营现金流 */
  operatingCashFlow: number | null;
  /** 总资产 */
  totalAssets: number | null;
  /** 总负债 */
  totalLiabilities: number | null;
  /** 资产负债率 % */
  debtRatio: number | null;
}

export interface BusinessSegment {
  name: string;
  revenue: number;
  revenueRatio: number;
  /** 分部毛利率 %（上游部分报告期不提供，此时为 null —— 不能用 0 冒充） */
  grossMargin: number | null;
  /** 同比 %（与去年同期相比；无去年同期数据时为 null） */
  yoy: number | null;
  /** 构成维度：industry / product / region */
  type?: string;
  /** 维度中文名 */
  typeLabel?: string;
}

export interface Holder {
  name: string;
  shares: number;
  ratio: number;
  change: number | null;
  kind: '十大股东' | '十大流通股东' | '机构' | '基金' | '社保' | 'QFII' | '个人';
}

export interface FiveForce {
  supplier: number;
  buyer: number;
  rival: number;
  substitute: number;
  entrant: number;
}

export interface Fundamentals {
  secid: SecId;
  code: string;
  name: string;
  industry: string;
  /** 主营业务描述 */
  mainBusiness: string;
  /** 上市日期 */
  listDate: string;
  /** 总股本 */
  totalShares: number;
  /** 流通股本 */
  floatShares: number;
  /** 员工人数 */
  employees: number | null;
  /** 官网 */
  website: string;
  /** 财报分期（按时间倒序） */
  periods: FinancialPeriod[];
  /** 业务构成（最新一期） */
  segments: BusinessSegment[];
  /** 股东 */
  holders: Holder[];
  /** 同行对比 */
  peers: { code: string; name: string; pe: number; pb: number; pct: number; marketCap: number }[];
  /** 五力评分 0-100 */
  fiveForces: FiveForce;
  /** 主营画像（AI 生成，带标识） */
  portrait?: { text: string; generated: true };
  updatedAt: number;
}

/* ============================ 资讯 / 投研 ============================ */

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  /** 来源 */
  source: string;
  /** 发布时间 */
  publishedAt: number;
  /** 关联标的 */
  secid?: SecId;
  /** 相关概念 */
  tags: string[];
  url?: string;
}

export interface ResearchDoc {
  id: string;
  title: string;
  /** 正文摘要 */
  content: string;
  source: string;
  publishedAt: number;
  /** 命中的行业 */
  industry: string;
  /** 命中的概念/产品 */
  concepts: string[];
  /** 语义相关度 0-1 */
  score: number;
  /** 命中的片段 */
  snippet: string;
}

export interface IndustryNode {
  code: string;
  name: string;
  /** 层级：1=一级行业 2=二级 3=三级 */
  level: number;
  parent?: string;
  /** 成分股数量 */
  count: number;
  pct: number;
  amount: number;
  leader: string;
  leaderPct: number;
}

export interface IndustryGraph {
  nodes: IndustryNode[];
  edges: { from: string; to: string; weight: number }[];
}

export interface IndustryPanorama {
  industry: string;
  /** 该行业主要成分股 */
  members: Quote[];
  /** 产业链上中下游 */
  chain: { stage: string; name: string; pct: number }[];
  summary: string;
}

/* ============================ 账户 / 会员 ============================ */

export type TierId = 'free' | 'lite' | 'pro' | 'pro_plus' | 'ultra';
export type BillingCycle = 'monthly' | 'quarterly' | 'yearly';

export interface TierQuota {
  /** 历史 K 线根数上限 */
  klineBars: number;
  /** 多窗口布局数量 */
  layouts: number;
  /** 多图 K 线窗口数 */
  chartWindows: number;
  /** 每图指标数量 */
  indicatorsPerChart: number;
  /** Agent 对话次数/月 */
  agentChats: number;
  /** 每品种警报条件数 */
  alertsPerSymbol: number;
  /** 警报品种数 */
  alertSymbols: number;
  /** 筛选器条件数量 */
  screenerConditions: number;
  /** 指标可用集合 */
  indicators: string[];
  /** 功能开关 */
  features: string[];
}

export interface Tier {
  id: TierId;
  name: string;
  tag: string;
  /** 价格（元）。quarterly 为月价 ×3 ×0.9，yearly 为月价 ×12 ×0.8；intro 为首月 2 折活动价 */
  price: { monthly: number; quarterly: number; yearly: number; intro: number };
  quota: TierQuota;
}

export interface User {
  id: string;
  phone: string;
  nickname: string;
  tier: TierId;
  /** 订阅到期时间戳，0 表示免费 */
  expiresAt: number;
  createdAt: number;
}

export interface AccountState {
  user: User | null;
  token: string | null;
  /** 本地同步的自选与布局（云端同步的本地镜像） */
  syncedAt: number;
}

/** 内置测试会员账号：登录即带对应档位，方便脱机测试会员门控 */
export interface TestAccount {
  phone: string;
  tier: TierId;
  /** 档位中文名 */
  tierName: string;
  /** 说明文案 */
  label: string;
}

/* ============================ 指标 ============================ */

export type IndicatorId =
  | 'ma' | 'ema' | 'macd' | 'boll' | 'atr' | 'rsi' | 'kdj' | 'vol'
  | 'supertrend' | 'smartmoney' | 'tunnel'
  | 'chan_merge' | 'chan_fenxing' | 'chan_bi' | 'chan_duanduan' | 'chan_zhongshu'
  | 'vp_single' | 'vp_range' | 'pd_range' | 'ad_range';

export interface IndicatorSpec {
  id: IndicatorId;
  name: string;
  /** 副图/主图 */
  pane: 'main' | 'sub' | 'overlay';
  /** 参数定义 */
  params: { key: string; label: string; default: number; min?: number; max?: number; step?: number }[];
  /** 需要的最小 K 线数 */
  warmup: number;
  /** 绘制方式 */
  draw: 'line' | 'histogram' | 'area' | 'cloud' | 'band' | 'step' | 'custom';
  /** 自定义绘制器标识 */
  custom?: string;
}

/** 指标计算结果的统一结构 */
export interface IndicatorResult {
  id: IndicatorId;
  /** 与 bars 对齐的数值序列，null 表示数据不足 */
  values: (number | null)[][];
  /** 附加绘制数据（如中枢矩形、笔的起止索引） */
  meta?: Record<string, unknown>;
}

/* ============================ 布局 / 窗格 ============================ */

export type PaneType =
  | 'chart' | 'listChart' | 'heatmap' | 'rrg' | 'capital'
  | 'rhythm' | 'dragon' | 'notes' | 'stats' | 'news' | 'f10' | 'screener';

export interface PaneConfig {
  id: string;
  type: PaneType;
  /** 窗格绑定的标的 */
  secid?: SecId;
  klt?: Klt;
  fqt?: Fqt;
  /** 叠加的指标 */
  indicators?: IndicatorId[];
  /** 该窗格标题 */
  title?: string;
}

export interface LayoutGrid {
  /** 预置布局 id（1-16 格 / 39 种排法），null 表示自定义 */
  presetId: string | null;
  /** 每个格子的占比权重，顺序对应 panes */
  weights: number[];
}

export interface LayoutTemplate {
  id: string;
  name: string;
  panes: PaneConfig[];
  grid: LayoutGrid;
  createdAt: number;
  updatedAt: number;
}

/* ============================ 回测 ============================ */

export interface BacktestConfig {
  secid: SecId;
  klt: Klt;
  fqt: Fqt;
  /** 初始资金 */
  initialCapital: number;
  /** 手续费率 */
  commission: number;
  /** 滑点（比例） */
  slippage: number;
  /** T+1 */
  tPlusOne: boolean;
  /** 策略脚本（TScript） */
  script: string;
  /** 初始手续费 */
  initialFee?: number;
}

export interface BacktestTrade {
  date: number;
  side: 'buy' | 'sell';
  price: number;
  shares: number;
  amount: number;
  fee: number;
  reason: string;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  /** 净值曲线 */
  equity: { t: number; value: number }[];
  /** 回测诊断：区分「没有信号」与「资金买不起 1 手」 */
  diagnostics: {
    /** 命中的策略名 */
    strategy: string;
    strategyType: string;
    /** 快线周期（仅均线策略有值） */
    strategyFast: number | null;
    /** 慢线周期（仅均线策略有值） */
    strategySlow: number | null;
    /** 周期来源：script = 来自脚本，default = 脚本未明确给出，用了默认参数 */
    paramsSource: 'script' | 'default';
    /** 买入信号数 */
    buySignals: number;
    /** 卖出信号数 */
    sellSignals: number;
    /** 买入 1 手（100 股）所需最低资金，无买入信号时为 null */
    minLotCost: number | null;
    /** 建议初始资金（够买 1 手 + 25% 缓冲） */
    suggestedCapital: number | null;
    /** 初始资金是否够买 1 手，无买入信号时为 null */
    capitalEnough: boolean | null;
  };
  stats: {
    totalReturn: number;
    annualReturn: number;
    maxDrawdown: number;
    /** 胜率 %（按已平仓回合统计） */
    winRate: number;
    /** 盈亏比 = 总盈利 / 总亏损 */
    profitFactor: number;
    /** 成交笔数（买 + 卖） */
    tradeCount: number;
    /** 已平仓回合数 */
    closedCount: number;
    /** 盈利回合数 */
    winCount: number;
    /** 亏损回合数 */
    lossCount: number;
    sharpe: number;
  };
}

/* ============================ 提醒 / 笔记 ============================ */

export interface AlertCondition {
  id: string;
  secid: SecId;
  /** 标的名称（标的被改名后仍保留创建时的快照） */
  name: string;
  /** 用户填写的备注，可为空 */
  note?: string;
  /** 条件表达式，如 close > ma20 */
  expression: string;
  enabled: boolean;
  triggeredAt: number | null;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  secid?: SecId;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

/* ============================ Agent ============================ */

export interface AgentMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** 助手调用了哪些工具 */
  tools?: string[];
  ts: number;
}

export interface AgentContext {
  secid?: SecId;
  klt?: Klt;
  layoutId?: string;
  activePage?: string;
}

/**
 * Agent 生成的结构化筛选条件。
 * 服务端把「帮我生成筛选条件」翻译成可直接落到筛选器条件行的字段 / 比较符 / 阈值，
 * 前端不需要再从自然语言里猜一遍。
 */
export interface AgentFilter {
  key: string;
  op: string;
  value: number;
  label?: string;
}

/* ============================ 通用 ============================ */

export interface ApiOk<T> {
  ok: true;
  data: T;
  /** 数据是否为降级（离线兜底）结果 */
  degraded?: boolean;
  source?: string;
}

export interface ApiErr {
  ok: false;
  error: string;
  message?: string;
}

export type ApiResult<T> = ApiOk<T> | ApiErr;

export const KLT_LABEL: Record<Klt, string> = {
  1: '1 分钟',
  5: '5 分钟',
  15: '15 分钟',
  30: '30 分钟',
  60: '60 分钟',
  101: '日线',
  102: '周线',
  103: '月线',
  104: '季线',
};

export const BOARD_LABEL: Record<BoardKind, string> = {
  stock: '股票',
  index: '指数',
  board: '板块',
  etf: 'ETF',
  fund: '基金',
};
