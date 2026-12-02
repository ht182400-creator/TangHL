/**
 * 糖葫芦 Web 版 · 页面注册表
 * ------------------------------------------------------------------
 * 左侧导航 16 项 + 绘图，与原版 app_shell.js 的导航顺序一致。
 */

export interface PageDef {
  id: string;
  name: string;
  /** 需要的会员能力；为空表示免费可用 */
  feature?: string;
  /** 是否从左轨隐藏（如「个股详情」，从列表点进去） */
  hiddenInRail?: boolean;
  /** 左轨置底显示（带分隔线，如「绘图工具」），仍走统一会员门控 */
  dockBottom?: boolean;
  /** 整页铺满（无内边距） */
  flush?: boolean;
  /**
   * 懒加载渲染器。
   * render 可同步返回清理函数，也可异步返回（清理函数 | void）。
   */
  load: () => Promise<{
    render(
      host: HTMLElement,
      params: Record<string, unknown>,
    ): void | (() => void) | Promise<void | (() => void)>;
  }>;
}

export const PAGES: PageDef[] = [
  // 个股详情主入口：2026-12-02 全量替换为深度分析（内容远比自带页全面）。
  // 与原 stock 页同档门控（Pro+），避免全量替换后绕过 stockDetail 权限。
  { id: 'deepthink', name: '深度分析', feature: 'stockDetail', load: () => import('./deepthink') },
  { id: 'home', name: '首页', load: () => import('./home') },
  { id: 'layout', name: '布局', flush: true, load: () => import('./layoutPage') },
  { id: 'quotes', name: '行情', load: () => import('./quotes') },
  { id: 'screener', name: '筛选器', feature: 'screener', load: () => import('./screener') },
  { id: 'watchlist', name: '自选', load: () => import('./watchlist') },
  { id: 'alerts', name: '警报', load: () => import('./alerts') },
  { id: 'heatmap', name: '热力图', flush: true, load: () => import('./heatmapPage') },
  { id: 'rrg', name: '相对轮动', feature: 'rrg', flush: true, load: () => import('./rrgPage') },
  {
    id: 'rrgAnalytics',
    name: '轮动分析',
    feature: 'rrg',
    flush: true,
    load: () => import('./rrgAnalyticsPage'),
  },
  { id: 'capital', name: '资金监控', feature: 'capital', load: () => import('./capital') },
  {
    id: 'capitalFlow',
    name: '资金流向分析',
    feature: 'capital',
    flush: true,
    load: () => import('./capitalFlowPage'),
  },
  { id: 'rhythm', name: '节奏', load: () => import('./rhythm') },
  { id: 'dragon', name: '龙虎榜', load: () => import('./dragon') },
  { id: 'notes', name: '笔记', load: () => import('./notes') },
  { id: 'news', name: '资讯', load: () => import('./news') },
  { id: 'research', name: '投研', load: () => import('./research') },
  { id: 'style', name: '市场风格', feature: 'style', load: () => import('./style') },
  { id: 'backtest', name: '回测', feature: 'backtest', load: () => import('./backtest') },
  { id: 'stats', name: '统计', load: () => import('./stats') },
  { id: 'me', name: '我的', load: () => import('./me') },
  // 个股详情：不在左轨（从任意列表点进去），但必须是正式页面而不是占位。
  // Pro 及以上开放（2026-12-01 需求）：所有入口都汇聚到 openStock → 这里统一门控，
  // 无权限时 shell 渲染锁页，各调用方（搜索/行情/自选/热力图/布局）无需各自判断。
  {
    id: 'stock',
    name: '个股详情',
    feature: 'stockDetail',
    hiddenInRail: true,
    flush: true,
    load: () => import('./stock'),
  },
  // 绘图工具：原先是硬编码的左轨入口（绕过门控），现改为 registry 统一管理，
  // Pro 及以上可见可用，低档位显示锁标。
  {
    id: 'drawing',
    name: '绘图工具',
    feature: 'drawing',
    dockBottom: true,
    load: () => import('./drawing'),
  },
];
