/**
 * 布局页 · 窗格语义与树操作纯函数
 * ------------------------------------------------------------------
 * 从 layoutPage.ts 拆出（P2-5：单文件 ≤1000 行）。这里只放**不依赖
 * render() 闭包状态**的部分：组件清单、默认建树、窗格标题、
 * 不可变树操作与窗格渲染骨架。布局树引擎本体在 tree.ts，
 * 工作区绘制与交互仍留在 layoutPage.ts。
 */

import { displayCode } from '../core/secid';
import { el, store } from '../core/store';
import { api } from '../core/api';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtOrDash } from '../pages/table';
import type { KlineSeries } from '../core/types';
import { buildTree, makePane, type LayoutNode, type PaneNode } from './tree';
import { defaultSymbolAt } from './defaultSymbols';
import type { Arrangement } from './arrangements';
import type { ChartHandle } from '../chart/chart';

/** 布局窗格内龙虎榜小表列定义 */
const PANE_DRAGON_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '名称', dir: 'asc' },
  { key: 'netAmount', label: '净买入', dir: 'desc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
];

/** 布局窗格内资金监控小表列定义 */
const PANE_CAPITAL_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '板块', dir: 'asc' },
  { key: 'mainNetInflow', label: '主力净流入', dir: 'desc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
];

export type PaneType =
  | 'kline' | 'listChart' | 'heatmap' | 'rrg'
  | 'notes' | 'stats' | 'dragon' | 'news' | 'capital' | 'rhythm';

export const PANE_ENTRIES: { key: PaneType; name: string }[] = [
  { key: 'kline', name: 'K线' },
  { key: 'listChart', name: '列表K线' },
  { key: 'heatmap', name: '热力图' },
  { key: 'rrg', name: '相对轮动' },
  { key: 'notes', name: '笔记' },
  { key: 'stats', name: '统计' },
  { key: 'dragon', name: '龙虎榜' },
  { key: 'news', name: '新闻' },
  { key: 'capital', name: '资金监控' },
  { key: 'rhythm', name: '节奏' },
];

const DEFAULT_COMPONENTS: PaneType[] = ['kline', 'kline', 'listChart', 'heatmap', 'rrg'];

/**
 * 第 i 个窗格的默认组件。
 *
 * 之前这里有两套不一致的写法：初始排法用 `DEFAULT_COMPONENTS[i] ?? 'kline'`，
 * 切换排法用 `DEFAULT_COMPONENTS[i % len] ?? 'kline'`。
 * 结果是「刚进页面」和「点了缩略图之后」看到的组件排布完全不一样，
 * 用户会以为页面坏了。现在统一成一套：**前 5 格是固定组件，其余全是 K 线**。
 */
function defaultComponentFor(i: number): PaneType {
  return DEFAULT_COMPONENTS[i] ?? 'kline';
}

/**
 * 按排法建树，并给每个 K 线窗格分配**互不相同**的默认标的。
 *
 * 之前所有 K 线窗格的 `args` 都是 null，渲染时统一落到写死的
 * `1.600519`（贵州茅台），于是 16 格布局里 12 张图长得一模一样，
 * 用户完全无法分辨「这是哪只票」——这正是反馈里「这么多 k 线图都是一样的」。
 */
export function buildDefaultTree(arr: Arrangement): LayoutNode {
  let klineSeq = 0;
  return buildTree(arr, (i) => {
    const key = defaultComponentFor(i);
    if (key !== 'kline') return makePane(key, null);
    const sym = defaultSymbolAt(klineSeq++);
    return makePane(key, { secid: sym.secid, name: sym.name });
  });
}

/** K 线周期选项（窗格工具条与参数联动共用同一份） */
export const KLT_OPTIONS: { v: number; n: string }[] = [
  { v: 1, n: '1分' }, { v: 5, n: '5分' }, { v: 15, n: '15分' }, { v: 30, n: '30分' },
  { v: 60, n: '60分' }, { v: 101, n: '日' }, { v: 102, n: '周' }, { v: 103, n: '月' },
];

/** 窗格运行时资源（图表句柄 / 轮询 / 渲染器清理），随窗格重建而回收 */
export interface PaneRuntime {
  chart?: ChartHandle;
  timer?: number;
  /** 窗格级资源回收（热力图渲染器的动画与事件监听等） */
  cleanup?: () => void;
}

/** 自选股 secid 清单（按分组顺序展开，跨分组去重） */
export function watchlistSecids(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const g of store.get().watchGroups) {
    for (const s of g.secids) {
      if (seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

/** 窗格 args 的非空视图（建树时 args 可能为 null） */
export function paneArgs(node: PaneNode): Record<string, unknown> {
  return (node.args ?? {}) as Record<string, unknown>;
}

/** 窗格标题：K 线显示标的名（缺省回退展示代码，绝不把内部 secid 甩给用户） */
export function paneTitle(node: PaneNode): string {
  const args = paneArgs(node);
  const secid = args.secid ? String(args.secid) : '';
  const name = args.name ? String(args.name) : '';
  if (node.componentKey === 'kline') {
    if (name) return name;
    if (secid) return displayCode(secid);
    return 'K 线（未选标的）';
  }
  if (node.componentKey === 'listChart') return '列表 K 线';
  return PANE_ENTRIES.find((p) => p.key === node.componentKey)?.name ?? node.componentKey;
}

/** 窗格标题的悬浮说明（把完整信息放在 title 里，标题本身保持简短） */
export function paneTitleHint(node: PaneNode): string {
  const args = paneArgs(node);
  if (node.componentKey === 'kline') {
    const secid = args.secid ? String(args.secid) : '';
    const name = args.name ? String(args.name) : '';
    if (secid) return `${name || '未命名'} ${displayCode(secid)} · 点击标题可切换标的`;
    return '尚未选择标的 · 点击标题选择';
  }
  return '';
}

/** 不可变替换：按窗格 id 更新节点（返回新树，原树不动） */
export function replacePane(root: LayoutNode, id: string, fn: (p: PaneNode) => PaneNode): LayoutNode {
  if (root.k === 'pane') return root.id === id ? fn(root) : root;
  return {
    ...root,
    first: replacePane(root.first, id, fn),
    second: replacePane(root.second, id, fn),
  };
}

/**
 * 按 id 移除窗格并提升兄弟子树；目标不存在时原样返回。
 * @param root 当前布局树
 * @param id 待删除窗格 id
 * @returns 删除后的树；若删除后为空返回 null
 */
function prunePane(root: LayoutNode, id: string): LayoutNode | null {
  if (root.k === 'pane') return root.id === id ? null : root;
  const first = prunePane(root.first, id);
  if (!first) return root.second;
  const second = prunePane(root.second, id);
  if (!second) return root.first;
  return { ...root, first, second };
}

/**
 * 不可变删除窗格：至少保留一个窗格，删除唯一 pane 时保持原树不变。
 * @param root 当前布局树
 * @param id 待删除窗格 id
 * @returns 删除后的布局树
 */
export function removePane(root: LayoutNode, id: string): LayoutNode {
  try {
    return prunePane(root, id) ?? root;
  } catch (exc) {
    console.error('[layout] 删除窗格失败，保持原布局: %s', exc);
    return root;
  }
}

/** 深度优先收集全部窗格节点 */
export function collectPanes(root: LayoutNode): PaneNode[] {
  if (root.k === 'pane') return [root];
  return [...collectPanes(root.first), ...collectPanes(root.second)];
}

/**
 * 降级数据源标注。
 * 主通道（东财）被限流时会落到腾讯 / 新浪，两者的**复权口径不同**
 * （新浪固定不复权），必须让用户看见，否则会误以为看到的是前复权价。
 */
export function markDegradedSource(body: HTMLElement, series: KlineSeries): void {
  if (!series.source) return;
  const name = series.source === 'sina' ? '新浪' : series.source === 'tencent' ? '腾讯' : series.source === 'tdx' ? '通达信' : series.source;
  const adj =
    series.adjust === 'none' ? '不复权' : series.adjust === 'qfq' ? '前复权' : series.adjust === 'hfq' ? '后复权' : '';
  const head = body.closest('.pane')?.querySelector('.pane__head');
  if (!head || head.querySelector('.pane__src')) return;
  const spacer = head.querySelector('.sp');
  const badge = el('span', { class: 'pane__src', title: '当前使用公开备用通道取数，口径与主通道可能不同' }, [
    `降级数据源 ${name}${adj ? ` · ${adj}` : ''}`,
  ]);
  if (spacer) head.insertBefore(badge, spacer);
  else head.append(badge);
}

/** 简单数据面板骨架：加载态 → 数据 → 失败态（dragon/news/stats/rhythm/capital 共用） */
export async function renderSimple(body: HTMLElement, title: string, loader: () => Promise<HTMLElement>): Promise<void> {
  body.replaceChildren(el('div', { class: 'pane__empty' }, [`加载${title}…`]));
  try {
    body.replaceChildren(await loader());
  } catch (e) {
    body.replaceChildren(el('div', { class: 'pane__empty' }, [`加载失败：${(e as Error).message}`]));
  }
}

/**
 * 纯数据组件的面板内容（龙虎榜 / 资讯 / 统计 / 资金监控 / 节奏 / 笔记）。
 * 与 K 线类窗格的区别：一次性拉数据渲染、无图表句柄、无窗格级运行时资源。
 * @returns 是否处理了该组件（false 表示调用方应渲染「空窗格」）
 */
export async function renderSimplePaneBody(body: HTMLElement, key: string): Promise<boolean> {
  switch (key as PaneType) {
    case 'dragon':
      await renderSimple(body, '龙虎榜', async () => {
        const rows = await api.getDragonTiger();
        let state: SortState = { ...DEFAULT_SORT };
        const host = el('div');
        const paint = () => {
          host.replaceChildren(
            el('div', { class: 'tbl-wrap' }, [
              el('table', { class: 'tbl' }, [
                sortableThead(PANE_DRAGON_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el('tbody', {}, sortRows(rows, state).slice(0, 40).map((r) =>
                  el('tr', {}, [
                    el('td', {}, [r.name]),
                    el('td', { class: `num ${r.netAmount >= 0 ? 'up' : 'down'}` }, [(r.netAmount / 1e8).toFixed(2) + '亿']),
                    el('td', { class: `num ${r.pct >= 0 ? 'up' : 'down'}` }, [`${r.pct.toFixed(2)}%`]),
                  ]),
                )),
              ]),
            ]),
          );
        };
        paint();
        return host;
      });
      return true;
    case 'news':
      await renderSimple(body, '资讯', async () => {
        const items = await api.getNews(undefined, 20);
        return el('div', { class: 'col' }, items.slice(0, 20).map((it) =>
          el('div', { style: { padding: '4px 0', borderBottom: '1px solid var(--surface-1)' } }, [
            el('div', { style: { fontSize: '12px' } }, [it.title]),
            el('div', { class: 'page__sub' }, [it.source]),
          ]),
        ));
      });
      return true;
    case 'stats':
      await renderSimple(body, '统计', async () => {
        const r = await api.getMarketRhythm();
        return el('div', { class: 'grid grid--2' }, [
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['上涨']), el('div', { class: 'stat__v num up' }, [fmtOrDash(r.advancers, 0)])]),
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['下跌']), el('div', { class: 'stat__v num down' }, [fmtOrDash(r.decliners, 0)])]),
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['涨停']), el('div', { class: 'stat__v num up' }, [fmtOrDash(r.limitUp, 0)])]),
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['赚钱效应']), el('div', { class: 'stat__v num' }, [fmtOrDash(r.moneyEffect, 0, '%')])]),
        ]);
      });
      return true;
    case 'capital':
      await renderSimple(body, '资金监控', async () => {
        const boards = await api.getBoards('industry');
        let state: SortState = { ...DEFAULT_SORT };
        const host = el('div');
        const paint = () => {
          host.replaceChildren(
            el('div', { class: 'tbl-wrap' }, [
              el('table', { class: 'tbl' }, [
                sortableThead(PANE_CAPITAL_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el('tbody', {}, sortRows(boards, state).slice(0, 20).map((b) =>
                  el('tr', {}, [
                    el('td', {}, [b.name]),
                    el('td', { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? 'up' : 'down'}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === undefined
                        ? '—'
                        : (b.mainNetInflow / 1e8).toFixed(2) + '亿',
                    ]),
                    el('td', { class: `num ${b.pct >= 0 ? 'up' : 'down'}` }, [`${b.pct.toFixed(2)}%`]),
                  ]),
                )),
              ]),
            ]),
          );
        };
        paint();
        return host;
      });
      return true;
    case 'rhythm':
      await renderSimple(body, '节奏', async () => {
        const r = await api.getMarketRhythm();
        return el('div', { class: 'col' }, [
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['涨停 / 跌停']), el('div', { class: 'stat__v num' }, [`${fmtOrDash(r.limitUp, 0)} / ${fmtOrDash(r.limitDown, 0)}`])]),
          el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['最高连板']), el('div', { class: 'stat__v num up' }, [fmtOrDash(r.maxConsecutive, 0)])]),
        ]);
      });
      return true;
    case 'notes':
      body.replaceChildren(
        el('div', { class: 'col' }, [
          el('div', { class: 'page__sub' }, ['复盘笔记']),
          ...(store.get().notes.slice(0, 20).map((n) =>
            el('div', { class: 'card', style: { padding: '8px' } }, [
              el('div', { style: { fontSize: '12px' } }, [n.title || '未命名']),
              el('div', { class: 'page__sub' }, [(n.content || '').slice(0, 60)]),
            ]),
          )),
        ]),
      );
      return true;
    default:
      return false;
  }
}
