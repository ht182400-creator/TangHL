/**
 * 布局页 —— 多窗口超级图表工作台
 * ------------------------------------------------------------------
 * 复刻原版「超级图表」：1–16 格共 39 种预置排法、窗格拖拽换组件、
 * 分隔条拖动调比例、布局模板保存、K 线回放、指标叠加。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { displayCode } from '../core/secid';
import { indicatorLimit, windowLimit, layoutLimit, clampKlineLimit } from '../core/quota';
import { featureLockText, tierNameForFeature } from '../core/tierGate';
import { openStock } from '../core/nav';
import { DEFAULT_PANE_SYMBOLS, defaultSymbolAt } from '../layout/defaultSymbols';
import type { Bar, KlineSeries, Quote, Security } from '../core/types';
import {
  ALL_ARRANGEMENT_COUNTS,
  allArrangements,
  arrangementKey,
  arrangementsForCount,
  cellsOf,
  DEFAULT_ARRANGEMENT,
  LAYOUT_CONST,
  type Arrangement,
} from '../layout/arrangements';
import {
  buildTree,
  countPanes,
  insertPaneBeside,
  makePane,
  rectsOf,
  updateRatio,
  type LayoutNode,
  type PaneNode,
  type SplitBar,
} from '../layout/tree';
import { templateStore, type LayoutTemplate } from '../layout/templates';
import { createChart, type ChartHandle } from '../chart/chart';
import { buildChartSpec } from '../chart/plan';
import { INDICATORS } from '../indicators/registry';
import { multiSelect } from '../ui/multiselect';
import { openScriptPanel } from '../ui/scriptPanel';
import { fmtOrDash, renderQuoteTable } from './table';

type PaneType =
  | 'kline' | 'listChart' | 'heatmap' | 'rrg'
  | 'notes' | 'stats' | 'dragon' | 'news' | 'capital' | 'rhythm';

const PANE_ENTRIES: { key: PaneType; name: string }[] = [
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

const KLT_OPTIONS: { v: number; n: string }[] = [
  { v: 1, n: '1分' }, { v: 5, n: '5分' }, { v: 15, n: '15分' }, { v: 30, n: '30分' },
  { v: 60, n: '60分' }, { v: 101, n: '日' }, { v: 102, n: '周' }, { v: 103, n: '月' },
];

interface PaneRuntime {
  chart?: ChartHandle;
  timer?: number;
  /** 窗格级资源回收（热力图渲染器的动画与事件监听等） */
  cleanup?: () => void;
}

export async function render(host: HTMLElement): Promise<() => void> {
  const runtimes = new Map<string, PaneRuntime>();
  /** 自选股 secid → 名称，供选股弹窗展示「我的自选」时显示中文名 */
  const paneNamesCache: Record<string, string> = {};
  /**
   * 初始排法必须**符合当前档位的「多图 K 线窗口」额度**。
   * 默认排法是 5 格，而免费档额度是 1、Lite 是 4 —— 直接用默认排法会一进页面就超配额。
   * 这里取「不超过额度的最大排法」，额度为 0 时退到单格。
   */
  function initialArrangement(): Arrangement {
    const limit = Math.max(1, windowLimit());
    let best = allArrangements()[0];
    for (const a of allArrangements()) if (a.count <= limit && a.count > best.count) best = a;
    return best;
  }
  const startArrangement = initialArrangement();
  let tree: LayoutNode = buildDefaultTree(startArrangement);
  let arrangement: Arrangement = startArrangement;
  let activePaneId = '';
  let arrangementIndex = allArrangements().findIndex((a) => a.count === startArrangement.count && a.rows.join() === startArrangement.rows.join());

  /* ----------------------------- 工具条 ----------------------------- */
  const presetHost = el('div', { class: 'layout-grid' });
  const templateHost = el('div', { class: 'row' });

  const kltSel = el('select', { class: 'select', 'aria-label': 'K 线周期' }, KLT_OPTIONS.map((k) =>
    el('option', { value: String(k.v), selected: k.v === store.get().settings.klt }, [k.n]),
  ));
  const styleSel = el('select', { class: 'select', 'aria-label': 'K 线样式' }, [
    { v: 'hollow', n: '空心蜡烛' },
    { v: 'ohlc', n: '美国线' },
    { v: 'area', n: '面积图' },
    { v: 'hidden', n: '隐藏K线' },
  ].map((s) => el('option', { value: s.v, selected: s.v === store.get().settings.candleStyle }, [s.n])));

  /**
   * 指标下拉框。
   * **必须按档位过滤** —— 官网权益表里「指标：缠论系」「指标：多空隧道」是 Pro 及以上才有，
   * 之前这里无条件列出全部 20 个指标，等于免费档也能用上 Pro 专属指标，门控形同虚设。
   * 锁定的指标仍然列出来但置灰并标注，让用户知道「有这个功能、要升级」，
   * 而不是让它凭空消失。
   */
  const indicatorPicker = multiSelect({
    options: INDICATORS.map((ind) => {
      const unlocked = store.hasIndicator(ind.id);
      return {
        value: ind.id,
        label: unlocked ? ind.name : `${ind.name} 🔒`,
        disabled: !unlocked,
        title: unlocked ? ind.name : `${ind.name}（当前档位不可用，升级会员解锁）`,
      };
    }),
    selected: store.hasIndicator('ma') ? ['ma'] : [],
    placeholder: '选择指标',
    width: 200,
    onChange: (ids) => applyIndicators(ids),
  });
  indicatorPicker.setTitle(`已选 ${indicatorPicker.getSelected().length} 个 · 上限 ${indicatorLimit()}`);

  /**
   * 指标变化：套用「每图指标数量」配额，并同步到所有 K 线窗格。
   */
  function applyIndicators(ids: string[]): void {
    const limit = indicatorLimit();
    let next = ids;
    // 会员配额「每图指标数量」：超出的部分直接摘掉，并提示可升级
    if (next.length > limit) {
      next = next.slice(0, limit);
      indicatorPicker.setSelected(next);
      toast(
        limit > 0
          ? `当前档位每张图最多 ${limit} 个指标，已保留前 ${limit} 个；升级会员可叠加更多`
          : '免费档不提供指标叠加，升级会员后即可使用',
        'warn',
      );
    }
    indicatorPicker.setTitle(`已选 ${next.length} 个 · 上限 ${limit}`);
    for (const p of collectPanes(tree)) {
      if (p.componentKey === 'kline') {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...(n.args ?? {}), indicators: next } }));
      }
    }
    renderWorkspace();
  }

  /** 额度提示：窗格已用 / 上限（随排法变化实时刷新） */
  const quotaHint = el('span', { class: 'page__sub num' }, ['窗格 0/0']);
  function updateQuotaHint(): void {
    quotaHint.textContent = `窗格 ${countPanes(tree)}/${windowLimit()}`;
  }

  /* 回放控制 */
  let playing = false;
  let playSpeed = 1;
  let replayPos = 1;
  const replayLabel = el('span', { class: 'page__sub num' }, ['—']);
  const playBtn = el('button', { class: 'btn btn--sm' }, ['▶ 回播']);
  const speedSel = el('select', { class: 'select', 'aria-label': '回播速度' }, [0.5, 1, 2, 4].map((s) =>
    el('option', { value: String(s), selected: s === 1 }, [`${s}x`])));

  playBtn.addEventListener('click', () => {
    playing = !playing;
    playBtn.textContent = playing ? '❚❚ 暂停' : '▶ 回播';
    if (playing) startReplay();
    else stopReplay();
  });
  speedSel.addEventListener('change', () => {
    playSpeed = Number(speedSel.value);
  });

  let replayTimer: number | null = null;
  function stopReplay(): void {
    if (replayTimer) window.clearInterval(replayTimer);
    replayTimer = null;
  }
  function startReplay(): void {
    stopReplay();
    replayPos = 0;
    replayTimer = window.setInterval(() => {
      replayPos += 0.02 * playSpeed;
      if (replayPos >= 1) {
        replayPos = 1;
        playing = false;
        playBtn.textContent = '▶ 回播';
        stopReplay();
      }
      applyReplay();
    }, 100);
  }
  function applyReplay(): void {
    for (const rt of runtimes.values()) {
      const chart = rt.chart;
      if (!chart) continue;
      const range = chart.getRange();
      const total = range.i1 - range.i0;
      const count = Math.max(20, Math.round(total * (1 - replayPos)));
      const i1 = range.i1;
      chart.setRange(Math.max(0, i1 - count), i1);
      replayLabel.textContent = `${Math.round(replayPos * 100)}%`;
    }
  }

  /* ---------------------------- 画布 ---------------------------- */
  const workspace = el('div', { class: 'workspace' });

  const toolbarRow = el('div', { class: 'row', style: { marginBottom: '8px' } }, [
    el('span', { class: 'page__sub' }, ['预置布局']),
    el('span', { class: 'page__sub' }, ['· 39 种排法 · 1–16 格']),
    el('button', {
      class: 'btn btn--sm',
      onclick: () => {
        const name = prompt('保存布局模板名称', `布局 ${new Date().toLocaleTimeString('zh-CN')}`);
        if (!name) return;
        const limit = layoutLimit();
        if (templateStore().list().length >= limit) {
          toast(`当前档位最多保存 ${limit} 个布局模板，升级会员可保存更多`, 'warn');
          return;
        }
        templateStore().save(name, tree);
        renderTemplates();
        toast('布局已保存', 'ok');
      },
    }, ['保存模板']),
    el('button', {
      class: 'btn btn--sm',
      title: '添加一个窗格（把选中的窗格劈成两半，新格落在旁边）',
      onclick: () => openAddPanePicker(),
    }, ['添加面板']),
    el('span', { class: 'page__sub' }, ['周期']), kltSel,
    el('span', { class: 'page__sub' }, ['样式']), styleSel,
    el('span', { class: 'page__sub' }, ['指标']), indicatorPicker.root,
    el('button', {
      class: 'btn btn--sm',
      title: '脚本指标：用 TScript 写自定义指标并画到图上',
      onclick: () => openScriptPanel(() => renderWorkspace()),
    }, ['脚本指标']),
    // 额度常驻可见：用户随时能看到自己开了几个窗格、上限是多少
    quotaHint,
    playBtn, speedSel, replayLabel,
  ]);

  const toolbar = el('div', {
    style: {
      position: 'absolute', inset: '0 0 auto 0', zIndex: '10', background: 'var(--surface-solid)',
      borderBottom: '1px solid var(--outline)', padding: '8px 12px', maxHeight: '46%',
      overflow: 'auto',
    },
  }, [
    toolbarRow,
    presetHost,
    el('div', { style: { height: '8px' } }),
    templateHost,
  ]);

  /* ------------------------ 格子内容填充方式 ------------------------ */
  /**
   * 官网布局选择器里的「格子内容」分段控件（`setFill`）。
   * ------------------------------------------------------------------
   * - 默认    前 5 格放固定组件（列表K线 / 热力图 / 相对轮动…），其余是 K 线；
   * - 列表K线 **所有**格子都是 K 线，按**自选顺序**自动填满
   *          （官网：「3×3：九格瞬间填上自选前九只」）。
   *
   * 之前我们只有「默认」一种，点了 3×3 还是老样子，官网那条能力整个缺失。
   */
  type PaneFill = 'default' | 'listKline';
  let paneFill: PaneFill = 'default';

  const fillSeg = el('div', { class: 'seg' }, [
    el('button', {
      class: 'is-on',
      title: '默认：前 5 格放固定组件，其余放 K 线',
      onclick: () => setPaneFill('default'),
    }, ['默认']),
    el('button', {
      title: '列表K线：所有格子都是 K 线，按自选顺序自动填满',
      onclick: () => setPaneFill('listKline'),
    }, ['列表K线']),
  ]);

  /** 自选股 secid（按分组顺序展开，去重） */
  function watchlistSecids(): string[] {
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

  /**
   * 按当前「格子内容」方式建树。
   * 自选为空时退回默认排布 —— 不能给出一排空窗格。
   */
  function buildTreeFor(arr: Arrangement): LayoutNode {
    if (paneFill !== 'listKline') return buildDefaultTree(arr);
    const secids = watchlistSecids();
    if (!secids.length) return buildDefaultTree(arr);
    let seq = 0;
    return buildTree(arr, () => {
      const secid = secids[seq % secids.length];
      seq += 1;
      return makePane('kline', { secid, name: '' });
    });
  }

  function setPaneFill(mode: PaneFill): void {
    paneFill = mode;
    fillSeg.querySelectorAll('button').forEach((b, i) => {
      b.classList.toggle('is-on', (i === 0 ? 'default' : 'listKline') === mode);
    });
    tree = buildTreeFor(arrangement);
    renderWorkspace();
    if (mode === 'listKline') {
      const n = watchlistSecids().length;
      toast(
        n ? `格子内容：列表K线（按自选顺序填入 ${countPanes(tree)} 格，自选共 ${n} 只）`
          : '格子内容：列表K线（还没有自选股，先去「自选」页添加）',
        n ? 'ok' : 'warn',
      );
    } else {
      toast('格子内容：默认', 'ok');
    }
  }

  /* ---------------------------- 自选侧栏 ---------------------------- */
  /**
   * 官网行为：点一下窗格就是**选中**（描边亮起），打开自选侧栏后
   * 点一只股票，**选中的窗格**就换成那只票的 K 线（「点谁换谁」）。
   *
   * 之前布局页只能在自己的「列表K线」窗格里选股往别的窗格送，
   * 官网这条「选中任意窗格 + 侧栏点谁换谁」的路径完全没有。
   */
  const sideHost = el('aside', { class: 'layout-side' });
  const sideBtn = el('button', { class: 'btn btn--sm', title: '打开自选侧栏：点谁换谁' }, ['自选']);
  let sideOpen = false;

  /**
   * 工具条是**绝对定位浮层**，而工作区的上边距之前写死成 `190px`。
   * 工具条真实高度会随「预置布局」缩略图行数、模板条有无而变（实测 229px），
   * 写死的 190px 会让工具条**压住第一行窗格的标题栏**：
   *   - 第一行的标题（标的代码）、⟳（换组件）、✕（关窗格）全被遮住点不到；
   *   - 「降级数据源」标注同样看不见；
   *   - `elementFromPoint` 落在工具条的「暂无保存的布局模板」上，
   *     所以「点一下窗格选中它」在第一行**根本选不中**，
   *     「点谁换谁」「添加面板」也拿不到目标窗格。
   * 现在改成按工具条实测高度对齐工作区与侧栏。
   */
  function syncWorkspaceTop(): void {
    const h = Math.max(0, Math.round(toolbar.offsetHeight));
    const px = `${h}px`;
    workspace.style.top = px;
    sideHost.style.top = px;
  }

  sideBtn.addEventListener('click', () => {
    sideOpen = !sideOpen;
    sideBtn.classList.toggle('is-on', sideOpen);
    sideHost.style.display = sideOpen ? 'flex' : 'none';
    // 侧栏打开时窗格自动让位（官网：窗格自动让位）
    workspace.style.right = sideOpen ? '260px' : '0';
    if (sideOpen) void renderSide();
    renderWorkspace();
  });

  /** 把某只票载入选中的窗格（该窗格变成它的 K 线） */
  function applyToActivePane(secid: string, name: string): void {
    if (!activePaneId) {
      toast('先点一下要替换的窗格选中它，再点自选股', 'warn');
      return;
    }
    const pane = collectPanes(tree).find((p) => p.id === activePaneId);
    if (!pane) {
      toast('选中的窗格已不存在，请重新选择', 'warn');
      return;
    }
    const wasTool = pane.componentKey !== 'kline' && pane.componentKey !== 'listChart';
    tree = replacePane(tree, pane.id, (p) => ({
      ...p,
      componentKey: 'kline',
      args: { ...(p.args ?? {}), secid, name },
    }));
    renderWorkspace();
    toast(
      wasTool
        ? `「${name || displayCode(secid)}」已载入选中的窗格（原组件被替换为 K 线）`
        : `「${name || displayCode(secid)}」已载入选中的窗格`,
      'ok',
    );
  }

  async function renderSide(): Promise<void> {
    sideHost.replaceChildren(el('div', { class: 'layout-side__head' }, ['我的自选']));
    const secids = watchlistSecids();
    if (!secids.length) {
      sideHost.append(el('div', { class: 'empty' }, ['还没有自选股，先去「自选」页添加']));
      return;
    }
    let quotes: Quote[] = [];
    try {
      quotes = await api.getQuotes(secids.slice(0, 40));
    } catch {
      quotes = [];
    }
    const byId = new Map(quotes.map((q) => [q.secid, q]));
    const list = el('div', { class: 'layout-side__list' });
    for (const secid of secids.slice(0, 40)) {
      const q = byId.get(secid);
      list.append(el('div', {
        class: 'layout-side__item',
        title: '点击后：选中的窗格换成这只票的 K 线',
        onclick: () => applyToActivePane(secid, q?.name ?? ''),
      }, [
        el('span', { class: 'layout-side__name' }, [q?.name || displayCode(secid)]),
        el('span', {
          class: `num ${q ? (q.pct >= 0 ? 'up' : 'down') : ''}`,
        }, [q ? `${q.pct >= 0 ? '+' : ''}${q.pct.toFixed(2)}%` : '—']),
      ]));
    }
    sideHost.append(list);
  }

  // 「格子内容」与「自选侧栏」入口挂在工具条第一行（控件在工具条之后创建，故在此追加）
  toolbarRow.append(el('span', { class: 'page__sub' }, ['格子内容']), fillSeg, sideBtn);

  /* --------------------------- 布局缩略图 --------------------------- */
  function renderPresets(): void {
    presetHost.replaceChildren();
    const all = allArrangements();
    all.forEach((a, idx) => {
      const cells = cellsOf(a);
      const preview = el('div', { class: 'layout-thumb__preview' });
      const rows = a.bigLeft
        ? [1, a.count - 1]
        : Array.from({ length: a.rows.length }, (_, r) => a.rows[r]);
      const maxRows = Math.max(...rows, 1);
      preview.style.gridTemplateRows = `repeat(${maxRows}, 1fr)`;
      for (const row of rows) {
        const rowEl = el('div', { style: { display: 'grid', gap: '2px', gridTemplateColumns: `repeat(${row}, 1fr)` } });
        for (let i = 0; i < row; i++) rowEl.append(el('div', { style: { background: 'var(--surface-highest)', borderRadius: '2px' } }));
        preview.append(rowEl);
      }
      void cells;
      const key = arrangementKey(a, idx);
      // 超过当前档位「多图 K 线窗口」额度的排法置灰，并说明原因，
      // 否则用户点了没反应会以为是页面坏了
      const winLimit = windowLimit();
      const overLimit = a.count > winLimit;
      const thumb = el('div', {
        class: 'layout-thumb' + (key === arrangementKey(arrangement, arrangementIndex) ? ' is-on' : '') + (overLimit ? ' is-locked' : ''),
        title: overLimit
          ? `${a.label}（${a.count} 格）· 当前档位最多 ${winLimit} 个窗口，升级会员可开更多`
          : `${a.label}（${a.count} 格）`,
        onclick: () => {
          // 会员配额「多图 K 线窗口」：超过上限的排法直接拦住，而不是画出来再报错
          const limit = windowLimit();
          if (a.count > limit) {
            toast(
              limit > 0
                ? `当前档位最多同时开 ${limit} 个 K 线窗口，「${a.label}」是 ${a.count} 格，升级会员可开更多`
                : '免费档不提供多窗口布局，升级会员后即可使用',
              'warn',
            );
            return;
          }
          arrangementIndex = idx;
          arrangement = a;
          tree = buildTreeFor(a);
          renderPresets();
          renderWorkspace();
        },
      }, [preview, el('div', {}, [`${a.label}`]), el('div', { class: 'page__sub' }, [`${a.count} 格`])]);
      presetHost.append(thumb);
    });
    // 工具条高度可能变了（缩略图行数/模板条），工作区要跟着让位
    syncWorkspaceTop();
  }

  /* ---------------------------- 模板条 ---------------------------- */
  function renderTemplates(): void {
    templateHost.replaceChildren();
    const list = templateStore().list();
    if (!list.length) {
      templateHost.append(el('span', { class: 'page__sub' }, ['暂无保存的布局模板']));
      return;
    }
    for (const tpl of list) {
      templateHost.append(
        el('span', {
          class: 'chip',
          title: '点击应用该布局',
          onclick: () => {
            const limit = windowLimit();
            const panes = countPanes(tpl.tree);
            if (panes > limit) {
              toast(
                limit > 0
                  ? `「${tpl.name}」有 ${panes} 个窗口，超过当前档位的 ${limit} 个上限，升级会员可开更多`
                  : '免费档不提供多窗口布局，升级会员后即可使用',
                'warn',
              );
              return;
            }
            tree = tpl.tree;
            renderWorkspace();
            toast(`已应用「${tpl.name}」`, 'ok');
          },
        }, [tpl.name]),
        el('span', {
          class: 'chip',
          title: '删除',
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            templateStore().remove(tpl.id);
            renderTemplates();
          },
        }, ['✕']),
      );
    }
    // 模板条有/无会让工具条高度变化，工作区上边距要跟着调整
    syncWorkspaceTop();
  }

  /* --------------------------- 窗格渲染 --------------------------- */
  function paneArgs(node: PaneNode): Record<string, unknown> {
    return (node.args ?? {}) as Record<string, unknown>;
  }

  function paneTitle(node: PaneNode): string {
    const args = paneArgs(node);
    const secid = args.secid ? String(args.secid) : '';
    const name = args.name ? String(args.name) : '';
    // 没有名称时回退到展示代码（SH600519），不要把内部 secid（1.600519）甩到界面上
    if (node.componentKey === 'kline') {
      if (name) return name;
      if (secid) return displayCode(secid);
      return 'K 线（未选标的）';
    }
    if (node.componentKey === 'listChart') return '列表 K 线';
    return PANE_ENTRIES.find((p) => p.key === node.componentKey)?.name ?? node.componentKey;
  }

  /** 窗格标题的悬浮说明（把完整信息放在 title 里，标题本身保持简短） */
  function paneTitleHint(node: PaneNode): string {
    const args = paneArgs(node);
    if (node.componentKey === 'kline') {
      const secid = args.secid ? String(args.secid) : '';
      const name = args.name ? String(args.name) : '';
      if (secid) return `${name || '未命名'} ${displayCode(secid)} · 点击标题可切换标的`;
      return '尚未选择标的 · 点击标题选择';
    }
    return '';
  }

  function destroyRuntime(paneId: string): void {
    const rt = runtimes.get(paneId);
    if (!rt) return;
    rt.chart?.destroy();
    if (rt.timer) window.clearInterval(rt.timer);
    // 回收窗格级资源（热力图渲染器的动画循环、事件监听等）
    rt.cleanup?.();
    rt.cleanup = undefined;
    runtimes.delete(paneId);
  }

  function destroyAllRuntimes(): void {
    for (const id of Array.from(runtimes.keys())) destroyRuntime(id);
  }

  async function renderPaneBody(node: PaneNode, body: HTMLElement): Promise<void> {
    const args = paneArgs(node);
    const rt: PaneRuntime = runtimes.get(node.id) ?? {};
    runtimes.set(node.id, rt);

    switch (node.componentKey as PaneType) {
      case 'kline':
        await renderKlinePane(node, body, rt, args);
        break;
      case 'listChart':
        await renderListPane(node, body, args);
        break;
      case 'heatmap':
        await renderHeatmapPane(node, body, rt);
        break;
      case 'rrg':
        await renderRrgPane(body, rt);
        break;
      case 'dragon':
        await renderSimple(body, '龙虎榜', async () => {
          const rows = await api.getDragonTiger();
          return el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [el('tr', {}, [el('th', {}, ['名称']), el('th', {}, ['净买入']), el('th', {}, ['涨跌幅'])])]),
              el('tbody', {}, rows.slice(0, 40).map((r) =>
                el('tr', {}, [
                  el('td', {}, [r.name]),
                  el('td', { class: `num ${r.netAmount >= 0 ? 'up' : 'down'}` }, [(r.netAmount / 1e8).toFixed(2) + '亿']),
                  el('td', { class: `num ${r.pct >= 0 ? 'up' : 'down'}` }, [`${r.pct.toFixed(2)}%`]),
                ]),
              )),
            ]),
          ]);
        });
        break;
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
        break;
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
        break;
      case 'capital':
        await renderSimple(body, '资金监控', async () => {
          const boards = await api.getBoards('industry');
          return el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [el('tr', {}, [el('th', {}, ['板块']), el('th', {}, ['主力净流入']), el('th', {}, ['涨跌幅'])])]),
              el('tbody', {}, [...boards].sort((a, b) => (b.mainNetInflow ?? 0) - (a.mainNetInflow ?? 0)).slice(0, 20).map((b) =>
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
          ]);
        });
        break;
      case 'rhythm':
        await renderSimple(body, '节奏', async () => {
          const r = await api.getMarketRhythm();
          return el('div', { class: 'col' }, [
            el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['涨停 / 跌停']), el('div', { class: 'stat__v num' }, [`${fmtOrDash(r.limitUp, 0)} / ${fmtOrDash(r.limitDown, 0)}`])]),
            el('div', { class: 'stat' }, [el('div', { class: 'stat__k' }, ['最高连板']), el('div', { class: 'stat__v num up' }, [fmtOrDash(r.maxConsecutive, 0)])]),
          ]);
        });
        break;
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
        break;
      default:
        body.replaceChildren(el('div', { class: 'pane__empty' }, ['空窗格']));
    }
  }

  async function renderSimple(body: HTMLElement, title: string, loader: () => Promise<HTMLElement>): Promise<void> {
    body.replaceChildren(el('div', { class: 'pane__empty' }, [`加载${title}…`]));
    try {
      body.replaceChildren(await loader());
    } catch (e) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  async function renderKlinePane(
    node: PaneNode,
    body: HTMLElement,
    rt: PaneRuntime,
    args: Record<string, unknown>,
  ): Promise<void> {
    // 标的来自窗格自身的 args（建树时已按窗格序号分配互不相同的标的）。
    // 之前这里写死 '1.600519'，导致所有 K 线窗格画的是同一只票 —— 12 张一样的图。
    const rawSecid = args.secid ? String(args.secid) : '';
    if (!rawSecid) {
      body.replaceChildren(
        el('div', { class: 'pane__empty' }, [
          el('div', {}, ['该窗格尚未选择标的']),
          el('div', { class: 'page__sub' }, ['点击窗格标题即可搜索并选择股票']),
        ]),
      );
      return;
    }
    const secid = rawSecid;
    const klt = Number(args.klt ?? kltSel.value);
    const style = String(args.style ?? styleSel.value) as 'hollow' | 'ohlc' | 'area' | 'hidden';
    const indicatorIds = (args.indicators as string[] | undefined) ?? selectedIndicators();

    const host = el('div', { class: 'chart-host' });
    body.replaceChildren(host);

    let series: KlineSeries;
    try {
      series = await api.getKline(secid, klt as never, 1, clampKlineLimit(1500));
    } catch (e) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, [`K 线加载失败：${(e as Error).message}`]));
      return;
    }
    if (!series.bars.length) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, ['暂无 K 线数据']));
      return;
    }

    const chart = rt.chart ?? createChart(host, { style, showVolume: true, theme: store.get().settings.theme });
    rt.chart = chart;
    chart.setData(series.bars);
    chart.setSpec(buildChartSpec(series.bars, indicatorIds, style, { scripts: store.enabledScripts() }));

    markDegradedSource(body, series);
  }

  /**
   * 降级数据源标注。
   * 主通道（东财）被限流时会落到腾讯 / 新浪，两者的**复权口径不同**
   * （新浪固定不复权），必须让用户看见，否则会误以为看到的是前复权价。
   */
  function markDegradedSource(body: HTMLElement, series: KlineSeries): void {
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

  function selectedIndicators(): string[] {
    return indicatorPicker.getSelected();
  }

  /**
   * 列表 K 线窗格。
   *
   * 之前这里**选不了个股**：双击行时把 secid/name 写进了 listChart 窗格**自己**的 args，
   * 而 listChart 渲染时只读 `args.secids`（列表来源），根本不读 `secid`——
   * 于是「双击了，什么都没发生」。
   *
   * 现在改成官网那种「列表 → 目标窗格」的交互：
   *   - 窗格顶部有**目标窗格下拉**，明确指出点击个股会送到哪个 K 线窗格；
   *   - **单击**行即应用（不需要发现隐藏的双击手势），并给出 toast 反馈；
   *   - 双击仍然保留，等价于「单击 + 打开该股 K 线」。
   */
  async function renderListPane(node: PaneNode, body: HTMLElement, args: Record<string, unknown>): Promise<void> {
    body.replaceChildren(el('div', { class: 'pane__empty' }, ['加载行情…']));
    const secids = (args.secids as string[] | undefined) ?? store.get().watchGroups[0]?.secids ?? [];

    // 目标窗格：优先用窗格自己记的 targetPaneId，否则取第一个 K 线窗格
    const klinePanes = collectPanes(tree).filter((p) => p.componentKey === 'kline');
    if (!klinePanes.length) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, ['当前布局没有 K 线窗格，先把某个窗格切换为 K 线再来选股']));
      return;
    }
    const savedTarget = args.targetPaneId ? String(args.targetPaneId) : '';
    let targetId = klinePanes.some((p) => p.id === savedTarget) ? savedTarget : klinePanes[0].id;

    const targetSel = el('select', { class: 'select select--mini', 'aria-label': '热力图目标' },
      klinePanes.map((p, i) => el('option', {
        value: p.id,
        selected: p.id === targetId,
      }, [`K线窗格 ${i + 1} · ${paneTitle(p)}`])));

    const apply = (q: { secid: string; name: string }): void => {
      setPaneArg(node, 'targetPaneId', targetId);
      setPaneArgById(targetId, 'secid', q.secid);
      setPaneArgById(targetId, 'name', q.name);
      toast(`已将「${q.name}」载入 K线窗格 ${klinePanes.findIndex((p) => p.id === targetId) + 1}`, 'ok');
    };

    targetSel.addEventListener('change', () => {
      targetId = targetSel.value;
      setPaneArg(node, 'targetPaneId', targetId);
    });

    try {
      const quotes = await api.getQuotes(secids.slice(0, 40));
      // 记下名称，选股弹窗的「我的自选」才能显示中文名而不是代码
      for (const q of quotes) paneNamesCache[q.secid] = q.name;
      const table = renderQuoteTable(quotes, {
        watchable: false,
        onRow: (q) => apply(q),
        onRowDbl: (q) => {
          // 双击 = 载入到目标窗格 + 打开该股的 K 线详情（官网行为）
          apply(q);
          openStock(q.secid);
        },
      });

      // 顶部提示条：告诉用户「点哪里、送哪里」
      const bar = el('div', { class: 'pane__tip' }, [
        el('span', { class: 'page__sub' }, ['点击个股载入到']),
        targetSel,
        el('span', { class: 'page__sub' }, ['· 双击打开个股详情']),
      ]);

      body.replaceChildren(el('div', { class: 'pane__stack' }, [bar, table]));

      // 行可拖拽到其它窗格
      body.querySelectorAll('.tbl tbody tr').forEach((tr) => {
        tr.setAttribute('draggable', 'true');
        tr.addEventListener('dragstart', (e) => {
          const idx = Array.from(tr.parentElement?.children ?? []).indexOf(tr);
          const q = quotes[idx];
          if (!q) return;
          (e as DragEvent).dataTransfer?.setData('text/thl-symbol', JSON.stringify({ secid: q.secid, name: q.name }));
        });
      });
    } catch (e) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  /**
   * 布局页窗格内的热力图。
   *
   * 之前这里是**平铺** 600 只个股的纯色方块：不分组、不写名字、不响应鼠标，
   * 所以用户看到的就是「一堆方块」，既不知道是哪只票，也看不出强弱。
   * 现在复用与「热力图」页完全相同的渲染器（market/heatRender.ts）：
   * 行业分组 + 组头 + 块内名称 + 悬浮高亮 + 入场动画 + 极值呼吸。
   */
  async function renderHeatmapPane(
    node: PaneNode,
    body: HTMLElement,
    rt: PaneRuntime,
  ): Promise<void> {
    const host = el('div', { class: 'chart-host chart-host--flush' });
    body.replaceChildren(host);
    try {
      const { buildHeatGroups } = await import('../market/heatmap');
      const { createHeatRenderer } = await import('../market/heatRender');
      const list = await api.getList('all', { sort: 'amount', size: 600 });
      const items = list.items.map((q) => ({
        code: q.code,
        name: q.name,
        // 面积指标兜底：盘前成交额为 0，用总市值顶替，保证热力图不为空白
        value: q.amount > 0 ? q.amount : (q.marketCap ?? 0),
        pct: q.pct,
        group: q.industry ?? '其他', groupName: q.industry ?? '其他',
      }));
      const groups = buildHeatGroups(items, 'avg');
      const renderer = createHeatRenderer(host, { compact: true });
      renderer.setData(groups, items);
      // 窗格销毁时一并回收动画与事件监听
      rt.cleanup?.();
      rt.cleanup = () => renderer.destroy();
    } catch (e) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, [`热力图加载失败：${(e as Error).message}`]));
    }
  }

  /**
   * 布局页的「相对轮动」窗格。
   *
   * 之前这里**写死**了一句「相对轮动需要 Pro 会员」——
   * 既不查当前档位，也不查 features，所以 Pro+ / Ultra 用户看到的仍然是
   * 「需要 Pro 会员」，而且这句话本身也是错的：
   * 官网权益表里 `rrg` 属于 **Pro+** 档（Pro 档没有该功能）。
   *
   * 现在按真实权限分两种表现：
   *   - 无权限 → 按当前档位算出正确的锁定文案，并说清去哪看；
   *   - 有权限 → 用与独立「相对轮动」页同一套引擎画真实四象限轮动图。
   */
  async function renderRrgPane(body: HTMLElement, rt: PaneRuntime): Promise<void> {
    if (!store.hasFeature('rrg')) {
      const need = tierNameForFeature('rrg');
      body.replaceChildren(
        el('div', { class: 'pane__empty' }, [
          el('div', {}, [featureLockText('rrg', '相对轮动')]),
          el('div', { class: 'page__sub' }, [
            need ? `当前档位不含该功能，升级到 ${need} 后可在「相对轮动」页查看完整版` : '可在「相对轮动」页查看',
          ]),
        ]),
      );
      return;
    }

    const canvas = el('canvas', { class: 'chart-host chart-host--flush' }) as HTMLCanvasElement;
    body.replaceChildren(canvas);
    body.append(el('div', { class: 'pane__loading' }, ['加载行业轮动…']));

    try {
      const { loadRrgSeries } = await import('../market/rrgData');
      const { computeRrg } = await import('../market/rrg');
      const { drawMiniRrg } = await import('../market/rrgMini');
      // 窗格里取 6 个行业即可，再多在这个尺寸下只是糊成一团
      const series = await loadRrgSeries(6);
      if (!series.length) {
        body.replaceChildren(el('div', { class: 'pane__empty' }, ['行业板块数据不可用，暂时无法计算轮动']));
        return;
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = () => {
        const w = Math.max(120, canvas.clientWidth || 300);
        const h = Math.max(100, canvas.clientHeight || 200);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        return { w, h };
      };
      const { w, h } = size();
      const model = computeRrg(series, 'composite', w, h);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMiniRrg(ctx, model, series, w, h, 1, { showLabels: w > 200 });

      body.querySelector('.pane__loading')?.remove();

      // 轮动图随窗格尺寸变化重绘
      const ro = typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
          const nw = Math.max(120, canvas.clientWidth || 300);
          const nh = Math.max(100, canvas.clientHeight || 200);
          if (nw === w && nh === h) return;
          canvas.width = Math.round(nw * dpr);
          canvas.height = Math.round(nh * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const m2 = computeRrg(series, 'composite', nw, nh);
          drawMiniRrg(ctx, m2, series, nw, nh, 1, { showLabels: nw > 200 });
        })
        : null;
      ro?.observe(canvas);
      rt.cleanup?.();
      rt.cleanup = () => ro?.disconnect();
    } catch (e) {
      body.replaceChildren(el('div', { class: 'pane__empty' }, [`相对轮动加载失败：${(e as Error).message}`]));
    }
  }

  /* --------------------------- 树操作 --------------------------- */
  function setPaneArg(node: PaneNode, key: string, value: unknown): void {
    tree = replacePane(tree, node.id, (p) => ({ ...p, args: { ...(p.args ?? {}), [key]: value } }));
    renderWorkspace();
  }

  /**
   * 按窗格 id 设置参数（不要求持有节点对象）。
   * 列表 K 线窗格需要把选中的个股写到**另一个**窗格（目标 K 线窗格）上，
   * 之前只能通过 setPaneArg(node, ...) 写自己，所以「选股」根本没有生效路径。
   */
  function setPaneArgById(paneId: string, key: string, value: unknown): void {
    let hit = false;
    tree = replacePane(tree, paneId, (p) => {
      hit = true;
      return { ...p, args: { ...(p.args ?? {}), [key]: value } };
    });
    if (hit) renderWorkspace();
  }

  function replacePane(root: LayoutNode, id: string, fn: (p: PaneNode) => PaneNode): LayoutNode {
    if (root.k === 'pane') return root.id === id ? fn(root) : root;
    return {
      ...root,
      first: replacePane(root.first, id, fn),
      second: replacePane(root.second, id, fn),
    };
  }

  function removePane(root: LayoutNode, id: string): LayoutNode {
    if (root.k === 'pane') return root;
    const f = removePane(root.first, id);
    const s = removePane(root.second, id);
    if (f.k === 'pane' && s.k === 'pane') return f;
    if (f.k === 'split' && s.k === 'pane') return f;
    if (f.k === 'pane' && s.k === 'split') return s;
    return { ...root, first: f, second: s };
  }

  /* --------------------------- 画布渲染 --------------------------- */
  function renderWorkspace(): void {
    destroyAllRuntimes();
    workspace.replaceChildren();
    updateQuotaHint();
    const rect = workspace.getBoundingClientRect();
    const w = Math.max(320, rect.width);
    const h = Math.max(240, rect.height);
    const { panes, splits } = rectsOf(tree, 0, 0, w, h, LAYOUT_CONST.SPLIT_W);

    for (const p of panes) {
      const node = p.node;
      const paneEl = el('div', {
        class: 'pane' + (node.id === activePaneId ? ' is-active' : ''),
        style: { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` },
        dataset: { paneId: node.id },
        onclick: () => {
          activePaneId = node.id;
          workspace.querySelectorAll('.pane').forEach((n) => n.classList.remove('is-active'));
          paneEl.classList.add('is-active');
        },
        ondblclick: () => openComponentPicker(node),
        ondragover: (e: DragEvent) => {
          e.preventDefault();
          paneEl.style.borderColor = 'var(--accent)';
        },
        ondragleave: () => {
          paneEl.style.borderColor = '';
        },
        ondrop: (e: DragEvent) => {
          e.preventDefault();
          paneEl.style.borderColor = '';
          handleDrop(node, e);
        },
      });

      const head = el('div', { class: 'pane__head' }, [
        // 标题可点击：K 线窗格点标题即可换标的（这是「选择不了个股」的主路径）
        el('b', {
          class: node.componentKey === 'kline' ? 'pane__title is-clickable' : 'pane__title',
          title: paneTitleHint(node),
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            if (node.componentKey === 'kline') openSymbolPicker(node);
          },
        }, [paneTitle(node)]),
        el('span', { class: 'sp' }, [
          el('span', {
            title: '切换组件',
            style: { cursor: 'pointer' },
            onclick: (e: MouseEvent) => {
              e.stopPropagation();
              openComponentPicker(node);
            },
          }, ['⟳']),
          el('span', {
            title: '关闭窗格',
            style: { cursor: 'pointer' },
            onclick: (e: MouseEvent) => {
              e.stopPropagation();
              tree = removePane(tree, node.id);
              renderWorkspace();
            },
          }, ['✕']),
        ]),
      ]);

      const body = el('div', { class: 'pane__body' });
      paneEl.append(head, body);
      workspace.append(paneEl);
      void renderPaneBody(node, body);
    }

    for (const s of splits) {
      const bar = el('div', {
        class: `pane__split ${s.axis === 'horizontal' ? 'is-v' : 'is-h'}`,
        style: { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` },
      });
      attachSplitDrag(bar, s);
      workspace.append(bar);
    }
  }

  function attachSplitDrag(bar: HTMLElement, s: SplitBar): void {
    bar.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      const start = s.axis === 'horizontal' ? e.clientX : e.clientY;
      const extent = s.axis === 'horizontal' ? s.cw : s.ch;
      const move = (ev: PointerEvent) => {
        const pos = s.axis === 'horizontal' ? ev.clientX : ev.clientY;
        const ratio = (pos - start) / Math.max(1, extent);
        tree = updateRatio(tree, s.node.id, ratio);
        renderWorkspace();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  function handleDrop(node: PaneNode, e: DragEvent): void {
    const raw = e.dataTransfer?.getData('text/thl-symbol');
    const comp = e.dataTransfer?.getData('text/thl-component');
    if (raw) {
      try {
        const { secid, name } = JSON.parse(raw) as { secid: string; name: string };
        tree = replacePane(tree, node.id, (p) => ({ ...p, args: { ...(p.args ?? {}), secid, name } }));
        renderWorkspace();
        return;
      } catch {
        /* ignore */
      }
    }
    if (comp) {
      tree = replacePane(tree, node.id, (p) => ({ ...p, componentKey: comp }));
      renderWorkspace();
    }
  }

  function openComponentPicker(node: PaneNode): void {
    const modal = el('div', { class: 'modal' });
    const panel = el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['选择组件']),
      el('div', { class: 'row' }, PANE_ENTRIES.map((p) =>
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            tree = replacePane(tree, node.id, (n) => ({ ...n, componentKey: p.key }));
            modal.remove();
            renderWorkspace();
          },
        }, [p.name]),
      )),
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]);
    modal.append(panel);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
    document.body.append(modal);
  }

  /**
   * 「添加面板」（官网 act「自定义并保存」）。
   * ------------------------------------------------------------------
   * 官网流程：工具条 →「添加面板」→ 挑一个组件（热力图 / 相对轮动 / 行情…）
   * → 新窗格**落在空位上**（把选中的那一格劈成两半），再拖边把它撑满。
   *
   * 之前布局页只能「删窗格」不能「加窗格」，用户想多开一格只能换整页预置排法，
   * 已有的自定义排布会被整个覆盖掉。
   */
  function openAddPanePicker(): void {
    const limit = windowLimit();
    if (countPanes(tree) >= limit) {
      toast(
        limit > 0
          ? `当前档位最多同时开 ${limit} 个 K 线窗口，升级会员可开更多`
          : '免费档不提供多窗口布局，升级会员后即可使用',
        'warn',
      );
      return;
    }
    const panes = collectPanes(tree);
    const targetId = activePaneId && panes.some((p) => p.id === activePaneId)
      ? activePaneId
      : panes[0]?.id ?? '';
    const modal = el('div', { class: 'modal' });
    const panel = el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['添加面板']),
      el('div', { class: 'page__sub' }, [
        targetId ? '新窗格会落在选中窗格旁边（该窗格被劈成两半）' : '当前没有可拆分的窗格',
      ]),
      el('div', { class: 'row', style: { marginTop: '10px' } }, PANE_ENTRIES.map((p) =>
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            if (!targetId) {
              toast('当前没有可拆分的窗格', 'warn');
              return;
            }
            tree = insertPaneBeside(tree, targetId, makePane(p.key, null));
            modal.remove();
            renderWorkspace();
            toast(`已添加「${p.name}」面板`, 'ok');
          },
        }, [p.name]),
      )),
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]);
    modal.append(panel);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
    document.body.append(modal);
  }

  /**
   * K 线窗格的选股弹窗。
   *
   * 「选择不了列表K线里的个股」的根因不只是列表交互：
   * 布局页**根本没有**给单个 K 线窗格换标的的入口 ——
   * 只能把左轨组件拖进来，标的永远是建树时写死的值。
   * 这里补上：搜索（代码 / 名称 / 拼音）+ 我的自选快捷列表。
   */
  function openSymbolPicker(node: PaneNode): void {
    const modal = el('div', { class: 'modal' });
    const input = el('input', {
      class: 'input',
      placeholder: '搜索代码 / 名称 / 拼音',
      oninput: (e: Event) => {
        void doSearch((e.target as HTMLInputElement).value.trim());
      },
    });
    const result = el('div', { class: 'picker__result' });

    let timer: number | null = null;
    const doSearch = async (q: string): Promise<void> => {
      if (timer) window.clearTimeout(timer);
      if (!q) {
        result.replaceChildren(watchlistBlock());
        return;
      }
      timer = window.setTimeout(() => {
        void (async () => {
          try {
            const hits = await api.searchSymbols(q, 20);
            result.replaceChildren(
              hits.length
                ? el('div', {}, hits.map((s: Security) => symbolRow(s.secid, s.name, s.code)))
                : el('div', { class: 'empty' }, ['没有匹配的标的']),
            );
          } catch {
            result.replaceChildren(el('div', { class: 'empty' }, ['搜索失败，请稍后重试']));
          }
        })();
      }, 220);
    };

    const symbolRow = (secid: string, name: string, code: string): HTMLElement =>
      el('button', {
        class: 'picker__row',
        onclick: () => {
          setPaneArgById(node.id, 'secid', secid);
          setPaneArgById(node.id, 'name', name);
          modal.remove();
          toast(`已载入「${name}」`, 'ok');
        },
      }, [
        el('span', {}, [name]),
        el('span', { class: 'tbl__code' }, [code]),
        el('span', { class: 'page__sub num' }, [displayCode(secid)]),
      ]);

    const watchlistBlock = (): HTMLElement => {
      const ids = store.get().watchGroups[0]?.secids ?? [];
      if (!ids.length) return el('div', { class: 'empty' }, ['还没有自选股，先去「自选」页添加']);
      const names = new Map<string, string>();
      for (const [secid, nm] of Object.entries(paneNamesCache)) names.set(secid, nm);
      return el('div', {}, [
        el('div', { class: 'page__sub' }, ['我的自选']),
        ...ids.map((secid) => symbolRow(secid, names.get(secid) ?? displayCode(secid), secid.split('.')[1] ?? secid)),
      ]);
    };

    const panel = el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['选择标的']),
      input,
      result,
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]);
    modal.append(panel);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
    document.body.append(modal);
    result.replaceChildren(watchlistBlock());
    input.focus();
  }

  /* --------------------------- 参数联动 --------------------------- */
  kltSel.addEventListener('change', () => {
    const klt = Number(kltSel.value);
    store.set({ settings: { ...store.get().settings, klt: klt as never } });
    for (const p of collectPanes(tree)) {
      if (p.componentKey === 'kline') {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...(n.args ?? {}), klt } }));
      }
    }
    renderWorkspace();
  });

  styleSel.addEventListener('change', () => {
    const style = styleSel.value;
    store.set({ settings: { ...store.get().settings, candleStyle: style as never } });
    for (const p of collectPanes(tree)) {
      if (p.componentKey === 'kline') {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...(n.args ?? {}), style } }));
      }
    }
    renderWorkspace();
  });

  function collectPanes(root: LayoutNode): PaneNode[] {
    if (root.k === 'pane') return [root];
    return [...collectPanes(root.first), ...collectPanes(root.second)];
  }

  /* ------------------------------ 装配 ------------------------------ */
  host.style.position = 'relative';
  host.style.height = '100%';
  host.style.minHeight = '560px';
  workspace.style.position = 'absolute';
  workspace.style.top = '190px';
  workspace.style.bottom = '0';
  workspace.style.left = '0';
  workspace.style.right = '0';
  // `.workspace` 的样式表写死了 `height: 100%`，与绝对定位的 top/bottom 叠加后
  // 工作区高度 = 整个页面高，再叠上 top 偏移就**溢出并被裁掉**：
  // 16 格布局里第 4 行（4 个窗格）既看不见也滚不到。
  // 改成 `height: auto`，让 top/bottom 把它拉满「工具条以下、页面底部」整块区域。
  workspace.style.height = 'auto';

  host.append(toolbar, workspace, sideHost);
  renderPresets();
  renderTemplates();
  // 先按工具条实测高度对齐工作区，再首绘（否则第一行窗格会被工具条压住）
  syncWorkspaceTop();
  renderWorkspace();

  const onResize = () => {
    syncWorkspaceTop();
    renderWorkspace();
  };
  window.addEventListener('resize', onResize);

  return () => {
    stopReplay();
    destroyAllRuntimes();
    window.removeEventListener('resize', onResize);
  };
}

/* ------------------------------------------------------------------ */
/* 辅助                                                                  */
/* ------------------------------------------------------------------ */

export { ALL_ARRANGEMENT_COUNTS, arrangementsForCount };
export type { LayoutTemplate };
