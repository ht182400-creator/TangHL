/**
 * 分时交易台内嵌 K线视图（1:1 复刻深度分析 K线视图）
 * ------------------------------------------------------------------
 * 复用 tanghulu 已有图表引擎：createChart + buildChartSpec + INDICATORS，
 * 不再新写一套 canvas。深度分析用 ECharts 多实例 + dataZoom 同步，本仓
 * 图表为单实例多窗格，天然同步，无需额外做 zoom 派发。
 *
 * 周期 day/week/month/m60/m30/m15/m5；副图 macd/kdj/boll/rsi（localStorage
 * key `klineSubConfig`）；方向键平移可视区间 5%；双击/Enter 打开历史分时。
 */

import { el, store } from '../core/store';
import { api } from '../core/api';
import { createChart, type ChartHandle } from '../chart/chart';
import { buildChartSpec } from '../chart/plan';
import { INDICATORS } from '../indicators/registry';
import { klineToBars, type DtKlineRow } from '../core/tradeDeskData';
import type { Bar } from '../core/types';
import { showHistMinute } from './tradeDeskTools';

/** 周期按钮清单（与深度分析一致） */
const PERIODS = [
  { v: 'day', n: '日K' }, { v: 'week', n: '周K' }, { v: 'month', n: '月K' },
  { v: 'm60', n: '60分' }, { v: 'm30', n: '30分' }, { v: 'm15', n: '15分' }, { v: 'm5', n: '5分' },
] as const;
/** K线副图配置 localStorage key */
const KLINE_SUB_KEY = 'klineSubConfig';
/** K线副图默认（与深度分析一致） */
const KLINE_SUB_DEFAULT = ['macd', 'kdj', 'boll'];
/** K线副图可选项 */
const KLINE_SUB_OPTIONS = ['macd', 'kdj', 'boll', 'rsi'];
/** 主图 MA 指标 id（默认 5/10/20 三线） */
const MA_ID = 'ma';
/** 方向键平移步长占可视区间比例 */
const PAN_STEP_RATIO = 0.05;
/** K线默认根数 */
const KLINE_LIMIT = 260;

/** 读取 K线副图配置（失败回退默认） */
function loadKlineSubs(): string[] {
  try {
    const raw = localStorage.getItem(KLINE_SUB_KEY);
    if (!raw) return [...KLINE_SUB_DEFAULT];
    const arr = JSON.parse(raw) as string[];
    if (!Array.isArray(arr)) return [...KLINE_SUB_DEFAULT];
    const valid = arr.filter((id) => KLINE_SUB_OPTIONS.includes(id));
    return valid.length ? valid : [...KLINE_SUB_DEFAULT];
  } catch {
    return [...KLINE_SUB_DEFAULT];
  }
}

/** 保存 K线副图配置 */
function saveKlineSubs(ids: string[]): void {
  try { localStorage.setItem(KLINE_SUB_KEY, JSON.stringify(ids)); } catch { /* 隐私模式忽略 */ }
}

/**
 * 创建内嵌 K线视图。
 * @param secid 标的 id
 * @param code 展示代码
 * @param onBack 返回分时的回调
 * @returns 视图节点 + 销毁函数 + 副图配置入口
 */
export interface KlineView {
  node: HTMLElement;
  destroy: () => void;
  configSubs: () => void;
}

export function createKlineView(
  secid: string,
  code: string,
  onBack: () => void,
): KlineView {
  let period = 'day';
  let klineSubs = loadKlineSubs();
  let bars: Bar[] = [];
  let selected: Bar | null = null;
  let disposed = false;

  const chartHost = el('div', { class: 'td-kline-chart' });
  const title = el('span', {}, ['K线图']);
  const periodBtns = PERIODS.map((p) => el('button', {
    class: `kperiod${p.v === period ? ' active' : ''}`,
    'data-p': p.v,
    onclick: () => {
      period = p.v;
      periodBtns.forEach((b) => b.classList.toggle('active', b.dataset.p === period));
      void load();
    },
  }, [p.n]));
  const toolbar = el('div', { class: 'td-kline-bar' }, [
    title,
    el('div', { class: 'muted gap' }, [
      ...periodBtns,
      el('button', { class: 'btn btn--sm', onclick: onBack }, ['返回分时']),
    ]),
  ]);
  const node = el('div', { class: 'td-kline-view' }, [
    toolbar,
    chartHost,
    el('div', { class: 'page__sub' }, ['双击 K线或按 Enter 查看当日历史分时 · ←/→ 平移 · 右键配置副图']),
  ]);

  let chart: ChartHandle | null = null;

  /** 应用指标配置到图表 */
  function applySpec(): void {
    if (!chart || !bars.length) return;
    const ids = [MA_ID, ...klineSubs].filter((id) => INDICATORS.some((i) => i.id === id));
    try {
      chart.setSpec(buildChartSpec(bars, ids, store.get().settings.candleStyle, {
        theme: store.get().settings.theme,
        // 交易台内指标不受会员档位限制（与深度分析一致，全部可用）
        allowed: () => true,
      }));
    } catch (e) {
      console.error('[tradeDeskKline] 指标装配失败', e);
    }
  }

  /** 绘制 K线（单实例 setData，自动保留 range 之外的缩放状态由 setData 内部处理） */
  function paint(): void {
    if (!chart) return;
    chart.setData(bars);
    applySpec();
  }

  /** 加载当前周期 K线 */
  async function load(): Promise<void> {
    if (disposed) return;
    title.textContent = `K线图 · ${PERIODS.find((p) => p.v === period)?.n ?? period}`;
    chartHost.replaceChildren(el('div', { class: 'empty' }, ['加载 K 线…']));
    try {
      const rows = await api.getDtKline(secid as never, period, KLINE_LIMIT);
      if (disposed) return;
      bars = klineToBars((rows ?? []) as DtKlineRow[]);
      /** 图表实例跟随容器，先销毁旧的避免重复画布 */
      chart?.destroy();
      chart = null;
      chartHost.replaceChildren();
      chart = createChart(chartHost, {
        style: store.get().settings.candleStyle,
        showVolume: true,
        theme: store.get().settings.theme,
      });
      // IMP-005：给 K线画布加稳定标识，测试不再用混乱的组合选择器 + .first()
      const klineCanvas = chartHost.querySelector('canvas') as HTMLCanvasElement | null;
      if (klineCanvas) klineCanvas.dataset.testid = 'td-kline-canvas';
      chart.on((e) => {
        if (e.type === 'click' && e.data?.bar) selected = e.data.bar as Bar;
        if (e.type === 'dblclick' && e.data?.bar) showHistMinute(secid, code, e.data.bar as Bar);
      });
      paint();
      if (!bars.length) chartHost.replaceChildren(el('div', { class: 'empty' }, ['该周期暂无 K 线数据']));
    } catch (e) {
      chartHost.replaceChildren(el('div', { class: 'empty' }, [`K 线加载失败：${(e as Error).message}`]));
      console.error('[tradeDeskKline] K线加载失败', e);
    }
  }

  /** 方向键平移可视区间（左=看历史，右=看最新） */
  function pan(dir: 1 | -1): void {
    if (!chart || !bars.length) return;
    const { i0, i1 } = chart.getRange();
    const span = Math.max(1, i1 - i0);
    const step = Math.max(1, Math.round(span * PAN_STEP_RATIO));
    chart.setRange(i0 - step * dir, i1 - step * dir);
  }

  /** 键盘事件：Enter 打开历史分时，←/→ 平移 */
  const onKey = (e: KeyboardEvent): void => {
    if (node.offsetParent === null) return; // 视图未显示时不响应
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Enter') {
      e.preventDefault();
      showHistMinute(secid, code, selected ?? bars[bars.length - 1] ?? null);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      pan(e.key === 'ArrowLeft' ? 1 : -1);
    }
  };
  document.addEventListener('keydown', onKey);

  /** 打开 K线副图配置弹窗 */
  function openKlineSubConfig(): void {
    // IMP-005：加 aria-label 语义标识，测试无需依赖 nth(N) 顺序
    const selects = klineSubs.map((id, idx) => {
      const sel = el('select', { class: 'select', 'aria-label': `K线副图 ${idx + 1} 类型` }) as HTMLSelectElement;
      for (const opt of KLINE_SUB_OPTIONS) {
        sel.append(el('option', { value: opt, selected: opt === id }, [opt.toUpperCase()]));
      }
      return sel;
    });
    const countSel = el('select', { class: 'select', 'aria-label': 'K线副图数量' }) as HTMLSelectElement;
    for (let i = 0; i <= KLINE_SUB_OPTIONS.length; i++) {
      countSel.append(el('option', { value: String(i), selected: i === klineSubs.length }, [`${i} 个副图`]));
    }
    const apply = (): void => {
      klineSubs = selects.slice(0, Number(countSel.value)).map((s) => s.value);
      saveKlineSubs(klineSubs);
      applySpec();
      mask.remove();
    };
    const mask = el('div', { class: 'modal-mask' }, [
      el('div', { class: 'card', style: { width: 'min(400px, 92vw)' } }, [
        el('h3', { class: 'card__title' }, ['K线副图配置']),
        el('div', { class: 'col' }, [countSel, ...selects]),
        el('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '8px' } }, [
          el('button', { class: 'btn btn--sm', onclick: () => mask.remove() }, ['取消']),
          el('button', { class: 'btn btn--sm', onclick: apply }, ['应用']),
        ]),
      ]),
    ]);
    mask.addEventListener('click', (ev) => { if (ev.target === mask) mask.remove(); });
    document.body.append(mask);
  }

  /** 由外层右键菜单调用：打开 K线副图配置 */
  function configSubs(): void { openKlineSubConfig(); }

  /** 首次加载 */
  void load();

  return {
    node,
    destroy: () => {
      disposed = true;
      document.removeEventListener('keydown', onKey);
      chart?.destroy();
      chart = null;
    },
    configSubs,
  };
}
