/**
 * 资金流向分析页（新功能）
 * ------------------------------------------------------------------
 * 把「资金监控」里的两张静态表升级为可解释的诊断视图：
 *   1. 市场资金温度计：净流入板块占比 + 平均净流入率 → RISK ON / OFF；
 *   2. 资金-价格四象限：顺势抢筹 / 逆势吸筹 / 高位派发 / 弱势杀跌；
 *   3. 资金热力：面积=成交额、颜色=主力净流入率；
 *   4. 背离榜：价涨钱出 / 价跌钱进 的异动板块（单日异动，非买卖信号）。
 *
 * 资金数据可能来自东财原值或新浪成分股聚合，页面顶部必须显示口径来源。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import type { Board } from '../core/types';
import { themeOf, withAlpha, type ChartTheme } from '../chart/theme';
import { squarify, type HeatItem } from '../market/heatmap';
import {
  FLOW_QUADRANT_LABEL,
  computeFlowMetrics,
  findDivergences,
  marketTemperature,
  type FlowMetrics,
  type FlowQuadrant,
} from '../market/capitalFlow';

/** 视图模式 */
type ViewMode = 'quadrant' | 'treemap' | 'divergence' | 'table';

/** 板块类型 */
type BoardType = 'industry' | 'concept';

const VIEW_MODES: { id: ViewMode; name: string; desc: string }[] = [
  { id: 'quadrant', name: '四象限', desc: 'x=涨跌幅、y=主力净流入率；一眼识别抢筹/吸筹/派发/杀跌' },
  { id: 'treemap', name: '资金热力', desc: '面积=成交额、颜色=主力净流入率；红=吸金，绿=失血' },
  { id: 'divergence', name: '背离榜', desc: '涨跌排名与资金排名差异最大的板块；仅代表单日异动' },
  { id: 'table', name: '明细表', desc: '全部有资金数据的板块，按主力净额排序' },
];

const BOARD_TYPES: { id: BoardType; name: string }[] = [
  { id: 'industry', name: '行业' },
  { id: 'concept', name: '概念' },
];

/** 象限固定配色（不随主题翻转，避免浅色底上消失） */
const QUAD_COLORS: Record<FlowQuadrant, string> = {
  strongIn: '#F23645',
  weakIn: '#089981',
  strongOut: '#F0A020',
  weakOut: '#5F92FF',
};

/** 四象限画布内边距 */
const QUAD_PAD = 56;
/** 气泡最小半径 */
const BUBBLE_MIN = 4;
/** 气泡最大半径 */
const BUBBLE_MAX = 18;
/** 背离榜最大条数 */
const DIVERGENCE_LIMIT = 15;
/** 刷新轮询间隔（毫秒） */
const POLL_INTERVAL = 60_000;

/** 页面入口 */
export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  let boardType: BoardType = 'industry';
  let view: ViewMode = 'quadrant';
  let boards: Board[] = [];
  let metrics: FlowMetrics[] = [];
  let selected = -1;
  let timer: number | null = null;

  /* ------------------------------ 顶部工具 ------------------------------ */

  const segView = el('div', { class: 'seg' });
  const segType = el('div', { class: 'seg' });
  const thermometer = el('div', { class: 'cf-thermo' });

  /** 分段控件填充 */
  function fillSeg(
    seg: HTMLElement,
    list: { id: string; name: string; desc?: string }[],
    current: string,
    onPick: (id: string) => void,
  ): void {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el('button', {
          class: it.id === current ? 'is-on' : '',
          title: it.desc,
          onclick: () => {
            onPick(it.id);
            syncSegs();
            draw();
          },
        }, [it.name]),
      );
    }
  }

  /** 同步分段控件 */
  function syncSegs(): void {
    fillSeg(segView, VIEW_MODES, view, (id) => { view = id as ViewMode; });
    fillSeg(segType, BOARD_TYPES, boardType, (id) => {
      if (boardType === id) return;
      boardType = id as BoardType;
      void load();
    });
  }

  /* ------------------------------ 视图容器 ------------------------------ */

  // IMP-005：给两个互斥视图的画布加稳定标识，测试无需依赖 .first() 的 DOM 顺序
  const quadCanvas = el('canvas', { class: 'cf-canvas', 'data-testid': 'capitalflow-quadrant-canvas' }) as HTMLCanvasElement;
  const treeCanvas = el('canvas', { class: 'cf-canvas', 'data-testid': 'capitalflow-treemap-canvas' }) as HTMLCanvasElement;
  const tip = el('div', {
    class: 'card cf-tip',
    style: { position: 'absolute', pointerEvents: 'none', display: 'none', zIndex: '20' },
  });
  const quadArea = el('div', { class: 'cf-view' }, [quadCanvas, tip]);
  const treeArea = el('div', { class: 'cf-view' }, [treeCanvas, tip]);
  const divergenceHost = el('div', { class: 'cf-table' });
  const tableHost = el('div', { class: 'cf-table' });
  const viewHost = el('div', { class: 'ra-host' }, [quadArea, treeArea, divergenceHost, tableHost]);

  /** 同步视图显隐 */
  function syncViews(): void {
    quadArea.style.display = view === 'quadrant' ? '' : 'none';
    treeArea.style.display = view === 'treemap' ? '' : 'none';
    divergenceHost.style.display = view === 'divergence' ? '' : 'none';
    tableHost.style.display = view === 'table' ? '' : 'none';
    tip.style.display = 'none';
  }

  /* ------------------------------ 数据 ------------------------------ */

  /** 拉取板块数据并计算诊断指标 */
  async function load(): Promise<void> {
    try {
      boards = await api.getBoards(boardType);
      metrics = computeFlowMetrics(boards);
      selected = -1;
      renderThermometer();
      draw();
    } catch (e) {
      console.error('[capitalFlow] 板块资金数据加载失败', e);
      toast('资金数据加载失败，请稍后重试', 'warn');
      tableHost.replaceChildren(el('div', { class: 'empty' }, ['资金数据加载失败，请稍后重试']));
    }
  }

  /** 温度计 banner：分数 + 标签 + 口径 */
  function renderThermometer(): void {
    const t = marketTemperature(metrics);
    const aggregated = metrics.some((m) => m.source === 'sina-aggregated');
    const note = aggregated
      ? '资金口径：东财主通道暂不可用，取自新浪资金流按成交额前 20 大成分股聚合（偏保守）'
      : '资金口径：东财主力净流入原值（f62）';
    const barColor = t.score >= 55 ? QUAD_COLORS.strongIn : t.score >= 40 ? QUAD_COLORS.strongOut : QUAD_COLORS.weakOut;

    thermometer.replaceChildren(
      el('div', { class: 'cf-thermo__main' }, [
        el('div', { class: 'cf-thermo__score num', style: { color: barColor } }, [String(t.score)]),
        el('div', {}, [
          el('div', { class: 'cf-thermo__label', style: { color: barColor } }, [t.label]),
          el('div', { class: 'page__sub' }, [
            `${t.inflowCount}/${t.validCount} 个板块净流入 · 平均净流入率 ${t.avgRate >= 0 ? '+' : ''}${t.avgRate}%`,
          ]),
        ]),
      ]),
      el('div', { class: 'cf-thermo__bar' }, [
        el('i', { style: { width: `${t.score}%`, background: barColor } }),
      ]),
      el('div', { class: 'page__sub', style: { marginTop: '4px' } }, [note]),
    );
  }

  /** 统一绘制入口 */
  function draw(): void {
    syncViews();
    if (!metrics.length) return;
    if (view === 'quadrant') renderQuadrant();
    else if (view === 'treemap') renderTreemap();
    else if (view === 'divergence') renderDivergence();
    else renderTable();
  }

  /* ------------------------------ 四象限 ------------------------------ */

  /** 四象限散点：x=涨跌幅、y=净流入率、气泡=成交额、颜色=象限 */
  function renderQuadrant(): void {
    const rect = quadArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    quadCanvas.width = Math.round(w * dpr);
    quadCanvas.height = Math.round(h * dpr);
    quadCanvas.style.width = `${w}px`;
    quadCanvas.style.height = `${h}px`;
    const ctx = quadCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);

    const valid = metrics.filter((m) => m.netRate !== null);
    if (!valid.length) {
      ctx.fillStyle = T.textSub;
      ctx.font = '13px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText('当前没有可用的板块资金数据，无法绘制四象限', 20, 28);
      return;
    }

    const maxPct = Math.max(1, ...valid.map((m) => Math.abs(m.pct))) * 1.1;
    const maxRate = Math.max(0.1, ...valid.map((m) => Math.abs(m.netRate ?? 0))) * 1.1;
    const plotW = w - QUAD_PAD * 2;
    const plotH = h - QUAD_PAD * 2;
    const cx = QUAD_PAD + plotW / 2;
    const cy = QUAD_PAD + plotH / 2;
    const px = (pct: number) => cx + (pct / maxPct) * (plotW / 2);
    const py = (rate: number) => cy - (rate / maxRate) * (plotH / 2);

    // 象限底色与标签（右上抢筹 / 左上吸筹 / 右下派发 / 左下杀跌）
    const quads: { q: FlowQuadrant; x: number; y: number; label: string }[] = [
      { q: 'strongIn', x: cx + 8, y: QUAD_PAD + 14, label: '顺势抢筹 · 涨且流入' },
      { q: 'weakIn', x: QUAD_PAD + 8, y: QUAD_PAD + 14, label: '逆势吸筹 · 跌但流入' },
      { q: 'strongOut', x: cx + 8, y: h - QUAD_PAD + 16, label: '高位派发 · 涨但流出' },
      { q: 'weakOut', x: QUAD_PAD + 8, y: h - QUAD_PAD + 16, label: '弱势杀跌 · 跌且流出' },
    ];
    for (const q of quads) {
      ctx.fillStyle = withAlpha(QUAD_COLORS[q.q], 0.05);
      ctx.fillRect(q.q === 'strongIn' || q.q === 'strongOut' ? cx : QUAD_PAD,
        q.q === 'strongIn' || q.q === 'weakIn' ? QUAD_PAD : cy,
        plotW / 2, plotH / 2);
      ctx.fillStyle = withAlpha(QUAD_COLORS[q.q], 0.75);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x, q.y);
    }

    // 零轴与刻度
    ctx.strokeStyle = T.axis;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, QUAD_PAD);
    ctx.lineTo(cx, h - QUAD_PAD);
    ctx.moveTo(QUAD_PAD, cy);
    ctx.lineTo(w - QUAD_PAD, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = T.textSub;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(`涨跌 0%`, cx + 4, cy - 4);
    ctx.fillText(`资金 0%`, QUAD_PAD + 2, cy - 4);
    ctx.fillText(`±${maxPct.toFixed(1)}%`, w - QUAD_PAD - 44, cy + 14);
    ctx.fillText(`±${maxRate.toFixed(2)}%`, cx + 4, QUAD_PAD + 10);

    // 气泡：成交额对数映射半径
    const logMin = Math.log(Math.max(1, Math.min(...valid.map((m) => m.amount))));
    const logMax = Math.log(Math.max(2, Math.max(...valid.map((m) => m.amount))));
    valid.forEach((m) => {
      const x = px(m.pct);
      const y = py(m.netRate ?? 0);
      const ratio = (Math.log(Math.max(1, m.amount)) - logMin) / Math.max(1e-6, logMax - logMin);
      const r = BUBBLE_MIN + ratio * (BUBBLE_MAX - BUBBLE_MIN);
      const dim = selected >= 0 && selected !== metrics.indexOf(m);
      const color = m.quadrant ? QUAD_COLORS[m.quadrant] : T.primary;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, dim ? 0.15 : 0.7);
      ctx.fill();
      if (selected === metrics.indexOf(m)) {
        ctx.strokeStyle = T.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!dim && (r >= 10 || selected === metrics.indexOf(m))) {
        ctx.fillStyle = T.text;
        ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(m.name, x + r + 2, y + 3);
      }
    });
  }

  /** 四象限 hover 命中：返回最近气泡的指标下标 */
  function hitQuadrant(e: MouseEvent): number {
    const rect = quadCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const valid = metrics.filter((m) => m.netRate !== null);
    if (!valid.length) return -1;
    const maxPct = Math.max(1, ...valid.map((m) => Math.abs(m.pct))) * 1.1;
    const maxRate = Math.max(0.1, ...valid.map((m) => Math.abs(m.netRate ?? 0))) * 1.1;
    const plotW = rect.width - QUAD_PAD * 2;
    const plotH = rect.height - QUAD_PAD * 2;
    const cx = QUAD_PAD + plotW / 2;
    const cy = QUAD_PAD + plotH / 2;
    let best = -1;
    let bestD = BUBBLE_MAX + 2;
    for (const m of valid) {
      const mx = cx + (m.pct / maxPct) * (plotW / 2);
      const my = cy - ((m.netRate ?? 0) / maxRate) * (plotH / 2);
      const d = Math.hypot(mx - x, my - y);
      if (d < bestD) {
        bestD = d;
        best = metrics.indexOf(m);
      }
    }
    return best;
  }

  /** 显示 hover 读数 */
  function showTip(m: FlowMetrics, e: MouseEvent): void {
    tip.replaceChildren(
      el('div', {}, [m.name]),
      el('div', { class: 'page__sub' }, [
        `涨跌 ${m.pct >= 0 ? '+' : ''}${m.pct.toFixed(2)}% · 净流入率 ${m.netRate !== null ? `${m.netRate >= 0 ? '+' : ''}${m.netRate.toFixed(2)}%` : '—'}`,
      ]),
      el('div', { class: 'page__sub num' }, [
        `净额 ${fmtAmount(m.mainNetInflow)} · 成交额 ${fmtAmount(m.amount)}`,
      ]),
      el('div', { class: 'page__sub' }, [
        m.quadrant ? FLOW_QUADRANT_LABEL[m.quadrant] : '资金数据不可用',
      ]),
    );
    tip.style.display = '';
    tip.style.left = `${e.offsetX + 12}px`;
    tip.style.top = `${e.offsetY + 12}px`;
  }

  quadCanvas.addEventListener('mousemove', (e: MouseEvent) => {
    if (view !== 'quadrant') return;
    const idx = hitQuadrant(e);
    if (idx < 0) {
      tip.style.display = 'none';
      return;
    }
    showTip(metrics[idx], e);
  });
  quadCanvas.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  quadCanvas.addEventListener('click', (e: MouseEvent) => {
    const idx = hitQuadrant(e);
    selected = selected === idx ? -1 : idx;
    renderQuadrant();
  });

  /* ------------------------------ 资金热力 ------------------------------ */

  /** 资金热力：面积=成交额、颜色=净流入率 */
  function renderTreemap(): void {
    const rect = treeArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    treeCanvas.width = Math.round(w * dpr);
    treeCanvas.height = Math.round(h * dpr);
    treeCanvas.style.width = `${w}px`;
    treeCanvas.style.height = `${h}px`;
    const ctx = treeCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);

    const items: HeatItem[] = metrics
      .filter((m) => m.amount > 0)
      .map((m) => ({
        code: m.code,
        name: m.name,
        value: m.amount,
        pct: m.pct,
        group: m.code,
        groupName: m.name,
      }));
    const rects = squarify(items, { x: 0, y: 0, w, h });
    const maxRate = Math.max(0.1, ...metrics.map((m) => Math.abs(m.netRate ?? 0)));

    for (const r of rects) {
      const m = metrics.find((x) => x.code === r.item.code);
      if (!m) continue;
      const rate = m.netRate;
      // 无资金数据的板块用中性灰 +「—」，不能显示 +0.00% 冒充真实净流入率
      const color = rate === null ? T.textSub : rate >= 0 ? T.up : T.down;
      const alpha = rate === null ? 0.1 : Math.min(0.85, 0.12 + (Math.abs(rate) / maxRate) * 0.7);
      ctx.fillStyle = withAlpha(color, alpha);
      ctx.fillRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      if (r.w > 44 && r.h > 24) {
        ctx.fillStyle = T.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(m.name, r.x + 5, r.y + 16);
        ctx.fillStyle = withAlpha(T.text, 0.8);
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(
          rate === null ? '—' : `${rate >= 0 ? '+' : ''}${rate.toFixed(2)}%`,
          r.x + 5,
          r.y + 30,
        );
      }
    }
  }

  /* ------------------------------ 表格视图 ------------------------------ */

  /** 表格行：一眼对比涨跌、净额、净流入率、象限 */
  function tableRows(rows: FlowMetrics[]): HTMLElement[] {
    return rows.map((m) =>
      el('div', { class: 'ra-tr' }, [
        el('span', { class: 'ra-name' }, [m.name]),
        el('span', { class: `num ${m.pct >= 0 ? 'up' : 'down'}` }, [`${m.pct >= 0 ? '+' : ''}${m.pct.toFixed(2)}%`]),
        el('span', { class: `num ${(m.mainNetInflow ?? 0) >= 0 ? 'up' : 'down'}` }, [fmtAmount(m.mainNetInflow)]),
        el('span', { class: 'num' }, [`${m.netRate !== null ? `${m.netRate >= 0 ? '+' : ''}${m.netRate.toFixed(2)}%` : '—'}`]),
        el('span', { class: 'num' }, [m.strength.toFixed(0)]),
        el('span', { class: 'num' }, [m.divergence.toFixed(2)]),
        el('span', { class: 'ra-tag', style: { color: m.quadrant ? QUAD_COLORS[m.quadrant] : undefined } }, [
          m.quadrant ? FLOW_QUADRANT_LABEL[m.quadrant] : '—',
        ]),
      ]),
    );
  }

  /** 背离榜：单日异动，明确标注非买卖信号 */
  function renderDivergence(): void {
    const rows = findDivergences(metrics, DIVERGENCE_LIMIT);
    divergenceHost.replaceChildren(
      el('div', { class: 'cf-warn' }, ['单日异动不等于买卖信号：需结合当日/5日/20日三个周期同向才叫持续']),
      el('div', { class: 'ra-tr ra-tr--head' }, [
        el('span', {}, ['板块']),
        el('span', {}, ['涨跌']),
        el('span', {}, ['主力净额']),
        el('span', {}, ['净流入率']),
        el('span', {}, ['强度']),
        el('span', {}, ['背离分']),
        el('span', {}, ['象限']),
      ]),
      ...tableRows(rows),
    );
  }

  /** 明细表：按主力净额降序 */
  function renderTable(): void {
    const rows = metrics
      .filter((m) => m.mainNetInflow !== null)
      .sort((a, b) => (b.mainNetInflow ?? 0) - (a.mainNetInflow ?? 0));
    tableHost.replaceChildren(
      el('div', { class: 'ra-tr ra-tr--head' }, [
        el('span', {}, ['板块']),
        el('span', {}, ['涨跌']),
        el('span', {}, ['主力净额']),
        el('span', {}, ['净流入率']),
        el('span', {}, ['强度']),
        el('span', {}, ['背离分']),
        el('span', {}, ['象限']),
      ]),
      ...tableRows(rows),
    );
  }

  /** 当前主题 */
  function palette(): ChartTheme {
    return themeOf(store.get().settings.theme);
  }

  /** 格式化金额（与表格页口径一致） */
  function fmtAmount(v: number | null): string {
    if (v === null || !Number.isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
    if (a >= 1e4) return `${(v / 1e4).toFixed(2)}万`;
    return v.toFixed(0);
  }

  /* ------------------------------ 装配 ------------------------------ */

  const root = el('div', {
    style: { position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column' },
  }, [
    el('div', {
      style: { padding: '8px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-solid)' },
    }, [
      el('div', { class: 'row' }, [
        el('b', {}, ['资金流向分析']),
        el('span', { class: 'page__sub' }, ['四象限诊断 · 资金热力 · 背离异动']),
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub' }, ['视图']), segView,
        el('span', { class: 'page__sub' }, ['范围']), segType,
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    thermometer,
    viewHost,
  ]);

  host.style.position = 'relative';
  host.style.height = '100%';
  host.append(root);

  syncSegs();
  await load();

  const onResize = (): void => draw();
  window.addEventListener('resize', onResize);
  timer = window.setInterval(() => void load(), POLL_INTERVAL);

  return () => {
    if (timer) window.clearInterval(timer);
    window.removeEventListener('resize', onResize);
  };
}
