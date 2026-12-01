/**
 * 糖葫芦 Web 版 · 会员档位定义
 * ------------------------------------------------------------------
 * 配额与权益对齐官网 tanghuluai.com 的 Lite / Pro / Pro+ / Ultra 四档。
 *
 * 价格取自官网权益表的 data-price-* 属性（单位：元）：
 *   Lite  月 69.00  季 186.00(9折)  年 666.00(8折)  首月 13.80(2折)
 *   Pro   月 199.00 季 537.30(9折)  年 1910.40(8折) 首月 39.80(2折)
 *   Pro+  月 299.00 季 807.30(9折)  年 2870.40(8折) 首月 59.80(2折)
 *   Ultra 月 699.00 季 1887.30(9折) 年 6710.40(8折) 首月 139.80(2折)
 * 注：iOS App Store 端的内购价与官网不同（如 Pro 季 539），此处统一以官网为准。
 */

export const INDICATOR_IDS = [
  'ma', 'ema', 'macd', 'boll', 'atr', 'rsi', 'kdj', 'vol',
  'supertrend', 'smartmoney', 'tunnel',
  'chan_merge', 'chan_fenxing', 'chan_bi', 'chan_duanduan', 'chan_zhongshu',
  'vp_single', 'vp_range', 'pd_range', 'ad_range',
];

const BASE_INDICATORS = ['ma', 'ema', 'macd', 'boll', 'atr', 'rsi', 'kdj', 'vol'];
const ADVANCED = ['supertrend', 'smartmoney', 'vp_range', 'pd_range', 'ad_range', 'vp_single'];
const CHAN = ['chan_merge', 'chan_fenxing', 'chan_bi', 'chan_duanduan', 'chan_zhongshu'];
const TUNNEL = ['tunnel'];

/**
 * Pro 及以上档位开放的专属页面（2026-12-01 需求）。
 * - `stockDetail` 个股详情页：所有入口（搜索 / 行情列表 / 自选 / 热力图 / 布局双击）
 *   都汇聚到 openStock() → 'stock' 页，前端按 feature 统一门控；
 * - `drawing` 绘图工具页：左轨入口由 registry 统一生成，锁标自动显示。
 * Lite 与免费档不含，锁定文案由 tierNameForFeature 推导出「Pro」。
 */
const PRO_PAGE_FEATURES = ['stockDetail', 'drawing'];

export const TIERS = [
  {
    id: 'free',
    name: '免费',
    tag: '浏览行情与基础图表',
    price: { monthly: 0, quarterly: 0, yearly: 0, intro: 0 },
    quota: {
      klineBars: 2000,
      layouts: 1,
      chartWindows: 1,
      indicatorsPerChart: 3,
      agentChats: 0,
      alertsPerSymbol: 0,
      alertSymbols: 0,
      screenerConditions: 0,
      indicators: [...BASE_INDICATORS, ...ADVANCED],
      features: ['home', 'quotes', 'kline', 'dragon', 'watchlist'],
    },
  },
  {
    id: 'lite',
    name: 'Lite',
    tag: '日常看盘与基础分析',
    price: { monthly: 69, quarterly: 186, yearly: 666, intro: 13.8 },
    quota: {
      klineBars: 10000,
      layouts: 2,
      chartWindows: 4,
      indicatorsPerChart: 5,
      agentChats: 50,
      alertsPerSymbol: 20,
      alertSymbols: 5,
      screenerConditions: 10,
      indicators: [...BASE_INDICATORS, ...ADVANCED],
      features: [
        'home', 'quotes', 'kline', 'dragon', 'watchlist', 'replay',
        'supertrend', 'smartmoney', 'distribution',
        'f10', 'research', 'industry', 'leaderboard', 'search',
        'screener',
      ],
    },
  },
  {
    id: 'pro',
    name: 'Pro',
    tag: '进阶指标与策略验证',
    price: { monthly: 199, quarterly: 537.3, yearly: 1910.4, intro: 39.8 },
    quota: {
      klineBars: 20000,
      layouts: 4,
      chartWindows: 50,
      indicatorsPerChart: 10,
      agentChats: 100,
      alertsPerSymbol: 50,
      alertSymbols: 20,
      screenerConditions: 20,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        'home', 'quotes', 'kline', 'dragon', 'watchlist', 'replay',
        'supertrend', 'smartmoney', 'distribution',
        'f10', 'research', 'industry', 'leaderboard', 'search',
        'screener',
        'chan', 'tunnel', 'dynamicColumns',
        'backtest', 'ai',
        ...PRO_PAGE_FEATURES,
      ],
    },
  },
  {
    id: 'pro_plus',
    name: 'Pro+',
    tag: '多屏与轮动，看清全市场',
    price: { monthly: 299, quarterly: 807.3, yearly: 2870.4, intro: 59.8 },
    quota: {
      klineBars: 30000,
      layouts: 8,
      chartWindows: 100,
      indicatorsPerChart: 20,
      agentChats: 200,
      alertsPerSymbol: 100,
      alertSymbols: 50,
      screenerConditions: 50,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        'home', 'quotes', 'kline', 'dragon', 'watchlist', 'replay',
        'supertrend', 'smartmoney', 'distribution',
        'f10', 'research', 'industry', 'leaderboard', 'search',
        'screener',
        'chan', 'tunnel', 'dynamicColumns',
        'rrg', 'capital', 'style', 'backtest', 'ai',
        ...PRO_PAGE_FEATURES,
      ],
    },
  },
  {
    id: 'ultra',
    name: 'Ultra',
    tag: '更高额度，满足深度分析所需',
    price: { monthly: 699, quarterly: 1887.3, yearly: 6710.4, intro: 139.8 },
    quota: {
      klineBars: 100000,
      layouts: 16,
      chartWindows: 300,
      indicatorsPerChart: 50,
      agentChats: 500,
      alertsPerSymbol: 200,
      alertSymbols: 100,
      screenerConditions: 100,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        'home', 'quotes', 'kline', 'dragon', 'watchlist', 'replay',
        'supertrend', 'smartmoney', 'distribution',
        'f10', 'research', 'industry', 'leaderboard', 'search',
        'screener',
        'chan', 'tunnel', 'dynamicColumns',
        'rrg', 'capital', 'style', 'backtest', 'ai',
        ...PRO_PAGE_FEATURES,
      ],
    },
  },
];

export const freeTier = TIERS[0];

export function tierOf(id) {
  return TIERS.find((t) => t.id === id) ?? freeTier;
}

/* ------------------------------------------------------------------ */
/* 内置测试会员账号                                                     */
/* ------------------------------------------------------------------ */
/**
 * 用这些手机号登录即自带对应档位，方便**脱机**测试会员门控与配额：
 * 不接支付、不依赖网络、随时可复现。
 *
 * - 13800000000 → 免费：验证「未解锁」时的锁定态
 * - 13800000001 → Lite
 * - 13800000002 → Pro：解锁缠论 / 多空隧道 / 回测 / AI 写指标 / 个股详情 / 绘图工具
 * - 13800000003 → Pro+：再解锁 RRG / 筛选器 / 资金监控 / 市场风格
 * - 13800000004 → Ultra：全功能 + 最高配额
 *
 * 验证码仍是演示环境固定的 8888。
 */
export const TEST_ACCOUNTS = [
  { phone: '13800000000', tier: 'free', label: '免费 · 测试锁定态' },
  { phone: '13800000001', tier: 'lite', label: 'Lite' },
  { phone: '13800000002', tier: 'pro', label: 'Pro · 缠论 / 回测 / AI / 个股详情 / 绘图' },
  { phone: '13800000003', tier: 'pro_plus', label: 'Pro+ · RRG / 筛选器 / 资金 / 风格' },
  { phone: '13800000004', tier: 'ultra', label: 'Ultra · 全功能最高配额' },
];

/** 查询某手机号是否为内置测试会员账号；不是则返回 null */
export function testTierOf(phone) {
  return TEST_ACCOUNTS.find((t) => t.phone === String(phone))?.tier ?? null;
}

/** 判断某功能在当前档位是否可用 */
export function canUse(tierId, feature) {
  return tierOf(tierId).quota.features.includes(feature);
}

/** 判断某指标在当前档位是否可用 */
export function canUseIndicator(tierId, indicatorId) {
  return tierOf(tierId).quota.indicators.includes(indicatorId);
}
