/**
 * 糖葫芦 Web 版 · 布局窗格默认标的池
 * ------------------------------------------------------------------
 * 布局页初始排法里有多个 K 线窗格。之前它们全部 `args.secid` 为空，
 * 于是渲染时统一落到写死的默认值 `1.600519`（贵州茅台）——
 * 结果就是十几张一模一样的 K 线图，用户完全看不出这张图对应哪只票、
 * 也无法区分窗格，只能靠猜。
 *
 * 这里给出**确定的、可断言的**默认标的池：
 *   - 每个窗格按下标取一只**互不相同**的标的（超出池长时才会轮转）；
 *   - 池内标的必须是真实存在的 A 股常见品种；
 *   - `name` 与 `secid` 一一对应，标题直接用这份数据渲染，
 *     不再出现「窗格标题只写 K 线、看不出标的」的情况。
 *
 * 用户换标的之后以窗格自己的 `args` 为准，本池只负责初始状态。
 */

export interface PaneSymbol {
  /** 内部标识，形如 `1.600519` */
  secid: string;
  /** 用户可见名称 */
  name: string;
}

/**
 * 默认标的池（按流动性排序）。
 * 顺序即优先级：排法越大，先用到的越是主流品种。
 */
export const DEFAULT_PANE_SYMBOLS: readonly PaneSymbol[] = [
  { secid: '1.600519', name: '贵州茅台' },
  { secid: '0.300750', name: '宁德时代' },
  { secid: '1.601318', name: '中国平安' },
  { secid: '0.000858', name: '五粮液' },
  { secid: '1.688981', name: '中芯国际' },
  { secid: '0.002594', name: '比亚迪' },
  { secid: '1.600036', name: '招商银行' },
  { secid: '0.300059', name: '东方财富' },
  { secid: '1.601899', name: '紫金矿业' },
  { secid: '0.000651', name: '格力电器' },
  { secid: '1.600276', name: '恒瑞医药' },
  { secid: '0.002415', name: '海康威视' },
  { secid: '1.601012', name: '隆基绿能' },
  { secid: '0.300760', name: '迈瑞医疗' },
  { secid: '1.600887', name: '伊利股份' },
  { secid: '0.002714', name: '牧原股份' },
];

/**
 * 取第 n 个窗格的默认标的。
 * 超出池长时按池长取模（此时可能出现重复，但只发生在 16 格以上的极端排法）。
 */
export function defaultSymbolAt(index: number): PaneSymbol {
  const n = DEFAULT_PANE_SYMBOLS.length;
  const i = ((index % n) + n) % n;
  return DEFAULT_PANE_SYMBOLS[i];
}
