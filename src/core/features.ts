/**
 * 会员功能 id → 中文名
 * ------------------------------------------------------------------
 * 权益表里的 `quota.features` 是**内部功能标识**（`rrg` / `dynamicColumns` / `screener` …）。
 * 直接把它们当标签甩到界面上，用户看到的是一串英文 id —— 既暴露内部实现，
 * 又完全读不出「我这一档到底能干什么」。
 *
 * 这里给出唯一的中文口径；未收录的 id 退回 id 本身（不猜、不编）。
 */

const FEATURE_LABELS: Record<string, string> = {
  // 基础行情
  home: '首页总览',
  quotes: '行情列表',
  kline: 'K 线图表',
  dragon: '龙虎榜',
  watchlist: '自选股',
  search: '全局搜索',
  // 指标与分布
  supertrend: '超级趋势',
  smartmoney: '聪明钱',
  distribution: '成交量分布',
  // 研究
  f10: 'F10 基本面',
  research: '投研资料',
  industry: '行业分析',
  leaderboard: '龙虎榜排行',
  replay: '走势回放',
  // 进阶功能
  screener: '条件筛选器',
  chan: '缠论指标',
  tunnel: '多空隧道',
  dynamicColumns: '动态列',
  rrg: '相对轮动',
  capital: '资金监控',
  style: '市场风格',
  backtest: '策略回测',
  ai: 'AI 助手',
  // Pro 及以上专属页面
  stockDetail: '个股详情',
  drawing: '绘图工具',
};

/** 功能 id 的中文名（未知 id 原样返回，不做臆测） */
export function featureLabel(id: string): string {
  return FEATURE_LABELS[id] ?? id;
}

/** 功能 id 列表 → 中文名列表 */
export function featureLabels(ids: readonly string[]): string[] {
  return ids.map(featureLabel);
}
