/**
 * 免费档的默认权益 —— 单独成文件，避免 store 与 quota 互相 import 形成环。
 * ------------------------------------------------------------------
 * 这里的数值必须与服务端 `server/tiers.mjs` 的 freeTier 保持一致。
 * 两边各写一份必然会漂移，所以**本文件是前端唯一的免费档口径**，
 * 服务端改动时这里要同步改（自检里有断言校验）。
 */

/** 免费档可用指标 */
export const FREE_INDICATORS = [
  'ma', 'ema', 'macd', 'boll', 'atr', 'rsi', 'kdj', 'vol',
  'supertrend', 'smartmoney', 'vp_range', 'pd_range', 'ad_range', 'vp_single',
];

/** 免费档可用功能 */
export const FREE_FEATURES = ['home', 'quotes', 'kline', 'dragon', 'watchlist'];

/** 免费档关键额度 */
export const FREE_QUOTA = {
  klineBars: 2000,
  layouts: 1,
  chartWindows: 1,
  indicatorsPerChart: 3,
  agentChats: 0,
  alertsPerSymbol: 0,
  alertSymbols: 0,
  screenerConditions: 0,
} as const;
