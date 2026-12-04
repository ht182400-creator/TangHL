/**
 * 图表主渲染器
 * ------------------------------------------------------------------
 * 组合：主图（蜡烛）+ 成交量副区 + 指标副图（sub pane）+ 右侧价格刻度
 *      + 底部日期刻度 + 十字光标 + 叠加指标（SeriesDef / ChartOverlay）
 * 交互：滚轮缩放（以鼠标位置为锚点）、拖拽平移、点击、长按、双指捏合。
 *
 * 指标以数据形式传入（SeriesDef），不依赖 src/indicators、src/chan 等模块；
 * 缠论等自定义图形通过 ChartOverlay.draw 回调绘制。
 */

import type { Bar } from '../core/types';
import { createStage, pxAlign, type Stage, type StagePointerEvent } from './stage';
import { clamp, makeGeom, makeGeomFrom, type ChartGeom, type Rect } from './scales';
import { drawAreaChart, drawCandles, drawVolume } from './candles';
import { themeOf, withAlpha, type ChartTheme } from './theme';

export type { CandleStyle } from './candles';
import type { CandleStyle } from './candles';

/* ============================ 数据契约 ============================ */

/** 指标序列（data 与 bars 下标对齐，null 表示数据不足） */
export interface SeriesDef {
  id: string;
  name: string;
  data: (number | null)[];
  color?: string;
  width?: number;
  kind?: 'line' | 'histogram' | 'band' | 'step' | 'points' | 'area';
  fill?: string;
  baseline?: number;
  panel?: 'main' | 'sub';
  /** 'band' 类型的下轨数据（上轨用 data） */
  data2?: (number | null)[];
}

/** 指标副图 */
export interface SubPaneSpec {
  title: string;
  height: number;
  series: SeriesDef[];
}

/** 主图叠加层：既可以传序列，也可以传自定义绘制回调 */
export interface ChartOverlay {
  id: string;
  name: string;
  series?: SeriesDef[];
  draw?: (
    ctx: CanvasRenderingContext2D,
    geom: ChartGeom,
    helpers: { px: (e: number) => number; ln: (e: number) => number },
  ) => void;
}

/** 图表规格 */
export interface ChartSpec {
  bars: Bar[];
  overlays: ChartOverlay[];
  subPanes: SubPaneSpec[];
  style: CandleStyle;
  showVolume: boolean;
  showGrid: boolean;
  theme: 'dark' | 'light';
}

/** 图表事件 */
export interface ChartEvent {
  type: 'crosshair' | 'zoom' | 'pan' | 'click' | 'longpress' | 'dblclick';
  data: any;
}

/** 图表句柄 */
export interface ChartHandle {
  setData(bars: Bar[]): void;
  setSpec(patch: Partial<ChartSpec>): void;
  getGeom(): ChartGeom | null;
  setRange(i0: number, i1: number): void;
  getRange(): { i0: number; i1: number };
  resetRange(): void;
  resize(): void;
  destroy(): void;
  on(cb: (e: ChartEvent) => void): () => void;
}

/* ============================ 常量 ============================ */

/** 右侧价格刻度宽度 */
const AXIS_W = 56;
/** 底部日期刻度高度 */
const AXIS_H = 18;
/** 副图标题高度 */
const SUB_TITLE_H = 14;
/** 默认可见根数 */
const DEFAULT_BARS = 120;
/** 最少可见根数 */
const MIN_BARS = 5;
/** 长按判定时长 */
const LONG_PRESS_MS = 500;
/** 点击/拖动判定阈值 */
const MOVE_TOL = 3;

/* ============================ 布局 ============================ */

interface SubSlot {
  spec: SubPaneSpec;
  rect: Rect;
  /** 窗格总高（含标题条）—— 绘图区高度 + 标题条高度 */
  height: number;
  /** 标题条高度（窗格被压缩时会变小） */
  titleH: number;
}

interface Layout {
  main: Rect;
  vol: Rect | null;
  subs: SubSlot[];
  contentH: number;
}

/**
 * 计算画布分区（主图 / 成交量副区 / 指标副图）。
 * 导出供自检断言「副图不会挤出画布」—— 小窗格里脚本带副图输出时最容易越界。
 */
export function computeLayout(w: number, h: number, spec: ChartSpec): Layout {
  const contentW = Math.max(1, w - AXIS_W);
  const contentH = Math.max(1, h - AXIS_H);

  /** 主图最小高度：再挤也不能让蜡烛区低于这个数 */
  const MAIN_MIN = 60;

  const subHeights = spec.subPanes.map((p) => Math.max(40, p.height || 80));
  let subTotal = subHeights.reduce((s, x) => s + x, 0);

  let volH = spec.showVolume
    ? Math.round(Math.min(120, Math.max(36, contentH * 0.18)))
    : 0;

  /*
   * 装不下时的优先级：**主图（≥ MAIN_MIN） > 指标副图 > 成交量副区**。
   *
   * 修之前 subTotal 直接参与 mainH 计算，而 mainH 有 60px 下限，
   * 于是「主图 60 + 成交量 36 + 副图 80×N」可以远超 contentH ——
   * 副图被画到画布外、底部日期刻度被盖住。
   * 布局页 16 格时每格画布只有 ~147px 高，只要脚本带一个副图输出就会触发。
   *
   * 分配规则：
   *   1. 副图与成交量副区都放得下 → 成交量保底，剩余空间给副图；
   *   2. 副图太多（每块连 20px 下限都放不下）→ 成交量让位给副图。
   * 成交量副区是默认信息、副图是用户显式要的，所以让位顺序是「成交量先让」。
   */
  const MIN_SUB = 20;
  const VOL_MIN = 24;
  const space = contentH - MAIN_MIN;

  const scaleSubs = (budget: number): void => {
    if (subTotal <= 0) return;
    const k = budget / subTotal;
    for (let i = 0; i < subHeights.length; i++) {
      subHeights[i] = Math.max(MIN_SUB, Math.round(subHeights[i] * k));
    }
    subTotal = subHeights.reduce((s, x) => s + x, 0);
    if (subTotal > budget) {
      // 20px 下限仍超预算 → 精确按预算分配
      const k2 = budget / subTotal;
      for (let i = 0; i < subHeights.length; i++) {
        subHeights[i] = Math.round(subHeights[i] * k2);
      }
      subTotal = subHeights.reduce((s, x) => s + x, 0);
    }
  };

  if (subTotal + volH > space) {
    const subMinTotal = spec.subPanes.length * MIN_SUB;
    if (subMinTotal + VOL_MIN <= space) {
      // 副图与成交量副区都能保住：成交量保底，剩下的给副图
      volH = Math.min(volH, Math.max(VOL_MIN, space - subMinTotal));
      scaleSubs(space - volH);
    } else {
      // 副图太多，连保底都放不下 → 成交量副区让位
      volH = 0;
      scaleSubs(space);
    }
  }

  const mainH = Math.min(contentH, Math.max(MAIN_MIN, contentH - volH - subTotal));

  const main: Rect = { x: 0, y: 0, w: contentW, h: mainH };

  let y = mainH;
  let vol: Rect | null = null;
  if (spec.showVolume && volH > 0) {
    vol = { x: 0, y, w: contentW, h: volH };
    y += volH;
  }

  const subs: SubSlot[] = [];
  spec.subPanes.forEach((p, i) => {
    const ph = Math.max(0, subHeights[i] ?? 0);
    if (ph <= 0) return;
    // 窗格被压缩时标题条也要让位，否则绘图区会盖到下一个窗格
    const th = ph >= 30 ? SUB_TITLE_H : Math.max(8, Math.floor(ph * 0.4));
    subs.push({
      spec: p,
      rect: { x: 0, y, w: contentW, h: Math.max(0, ph - th) },
      height: ph,
      titleH: th,
    });
    y += ph;
  });

  return { main, vol, subs, contentH };
}

/* ============================ 工具函数 ============================ */

/** 时间戳 → MM-DD */
function fmtMD(t: number): string {
  const d = new Date(t);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

/** 成交量可读化 */
function fmtVol(v: number): string {
  const n = Number.isFinite(v) ? v : 0;
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)}亿手`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(2)}万手`;
  return `${Math.round(n)}手`;
}

/** 序列在可见区间内的取值范围 */
function seriesRange(
  series: SeriesDef[],
  i0: number,
  i1: number,
): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;

  const eat = (arr?: (number | null)[]): void => {
    if (!arr) return;
    for (let i = i0; i < i1; i++) {
      const v = arr[i];
      if (v == null || !Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  };

  for (const s of series) {
    eat(s.data);
    eat(s.data2);
    const base =
      s.baseline ?? (s.kind === 'histogram' ? 0 : undefined);
    if (base != null && Number.isFinite(base)) {
      if (base < lo) lo = base;
      if (base > hi) hi = base;
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1 };
  if (hi - lo < 1e-9) {
    const c = (hi + lo) / 2;
    const d = Math.max(0.01, Math.abs(c) * 0.01);
    lo = c - d;
    hi = c + d;
  }
  const pad = (hi - lo) * 0.08;
  return { lo: lo - pad, hi: hi + pad };
}

/* ============================ 序列绘制 ============================ */

function drawSeries(
  ctx: CanvasRenderingContext2D,
  s: SeriesDef,
  geom: ChartGeom,
  theme: ChartTheme,
  scale: number,
): void {
  const data = s.data || [];
  const kind = s.kind || 'line';
  const color = s.color || theme.primary;
  const width = s.width ?? 1.4;
  const i0 = geom.i0;
  const i1 = geom.i1;

  const val = (i: number): number | null => {
    const v = data[i];
    return v == null || !Number.isFinite(v) ? null : v;
  };

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (kind) {
    case 'histogram': {
      const base = s.baseline ?? geom.lo;
      const bodyW = Math.max(1, Math.floor(geom.bw * 0.7));
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        const y = geom.yOf(v);
        const y0 = geom.yOf(base);
        const top = Math.min(y, y0);
        const h = Math.max(1, Math.abs(y0 - y));
        const x = Math.round(geom.xOf(i) - bodyW / 2);
        ctx.fillRect(x, top, bodyW, h);
      }
      break;
    }
    case 'points': {
      const r = Math.max(1.5, width);
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        ctx.beginPath();
        ctx.arc(geom.xOf(i), geom.yOf(v), r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'band': {
      const lower = s.data2;
      if (!lower) {
        drawLine(ctx, geom, data, color, width, scale);
        break;
      }
      // 上下轨之间的填充带
      ctx.beginPath();
      let started = false;
      for (let i = i0; i < i1; i++) {
        const v = data[i];
        if (v == null) continue;
        const x = geom.xOf(i);
        if (!started) {
          ctx.moveTo(x, geom.yOf(v));
          started = true;
        } else ctx.lineTo(x, geom.yOf(v));
      }
      if (!started) break;
      for (let i = i1 - 1; i >= i0; i--) {
        const v = lower[i];
        if (v == null) continue;
        ctx.lineTo(geom.xOf(i), geom.yOf(v));
      }
      ctx.closePath();
      ctx.fillStyle = s.fill || withAlpha(color, 0.16);
      ctx.fill();
      // 上下轨
      drawLine(ctx, geom, data, color, width, scale);
      drawLine(ctx, geom, lower, color, width, scale);
      break;
    }
    case 'step': {
      ctx.beginPath();
      let started = false;
      let prevY = 0;
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) {
          started = false;
          continue;
        }
        const x = geom.xOf(i);
        const y = geom.yOf(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        }
        prevY = y;
      }
      ctx.stroke();
      break;
    }
    case 'area': {
      const base = s.baseline ?? geom.lo;
      const y0 = geom.yOf(base);
      ctx.beginPath();
      let started = false;
      let firstX = 0;
      let lastX = 0;
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        const x = geom.xOf(i);
        const y = geom.yOf(v);
        if (!started) {
          firstX = x;
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
        lastX = x;
      }
      if (!started) break;
      const grad = ctx.createLinearGradient(0, geom.y, 0, geom.y + geom.h);
      grad.addColorStop(0, withAlpha(color, 0.28));
      grad.addColorStop(1, withAlpha(color, 0));
      ctx.save();
      ctx.lineTo(lastX, y0);
      ctx.lineTo(firstX, y0);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
      drawLine(ctx, geom, data, color, width, scale);
      break;
    }
    case 'line':
    default: {
      drawLine(ctx, geom, data, color, width, scale);
      break;
    }
  }

  ctx.restore();
}

/** 折线（null 处断开） */
function drawLine(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  data: (number | null)[],
  color: string,
  width: number,
  scale: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let started = false;
  for (let i = geom.i0; i < geom.i1; i++) {
    const v = data[i];
    if (v == null || !Number.isFinite(v)) {
      started = false;
      continue;
    }
    const x = pxAlign.px(geom.xOf(i), scale);
    const y = pxAlign.px(geom.yOf(v), scale);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/* ============================ 主函数 ============================ */

/**
 * 创建图表。
 */
export function createChart(
  container: HTMLElement,
  opts?: { style?: CandleStyle; showVolume?: boolean; theme?: 'dark' | 'light' },
): ChartHandle {
  const spec: ChartSpec = {
    bars: [],
    overlays: [],
    subPanes: [],
    style: opts?.style ?? 'hollow',
    showVolume: opts?.showVolume ?? true,
    showGrid: true,
    theme: opts?.theme ?? 'dark',
  };

  let range = { i0: 0, i1: 0 };
  /** 用户是否手动缩放/平移过（手动过后不再自动调整可见根数） */
  let userAdjusted = false;
  let crosshair: { x: number; y: number; i: number } | null = null;
  const listeners = new Set<(e: ChartEvent) => void>();
  let destroyed = false;

  const stage: Stage = createStage(container, { interactive: true, animated: true });

  /**
   * 默认可见根数：按容器宽度自适应，保证每根 K 线至少 7px，
   * 否则窄窗格里蜡烛会被压成 1px 的竖线。
   */
  function defaultCount(n: number): number {
    const w = stage.w || 640;
    const fit = Math.floor((w - AXIS_W) / 7);
    return Math.max(20, Math.min(DEFAULT_BARS, n, fit));
  }

  /* ------------------------- 几何与渲染 ------------------------- */

  /** 主图几何体（随容器尺寸/区间实时计算） */
  function currentGeom(): ChartGeom | null {
    const w = stage.w;
    const h = stage.h;
    if (!w || !h) return null;
    const layout = computeLayout(w, h, spec);
    return makeGeom(layout.main, spec.bars, range.i0, range.i1);
  }

  function emit(type: ChartEvent['type'], data: any): void {
    listeners.forEach((cb) => {
      try {
        cb({ type, data });
      } catch (err) {
        console.error('[chart] 事件回调异常', err);
      }
    });
  }

  function setRangeInternal(i0: number, i1: number): void {
    const n = spec.bars.length;
    let a = Math.max(0, Math.min(n, Math.floor(i0)));
    let b = Math.max(0, Math.min(n, Math.floor(i1)));
    if (b < a) {
      const t = a;
      a = b;
      b = t;
    }
    if (b === a) b = Math.min(n, a + 1);
    if (b === a) b = a + 1;
    range = { i0: a, i1: b };
    stage.invalidate();
  }

  /* ------------------------- 渲染主流程 ------------------------- */

  function render(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const theme = themeOf(spec.theme);
    const scale = stage.scale;
    const layout = computeLayout(w, h, spec);
    const geom = makeGeom(layout.main, spec.bars, range.i0, range.i1);
    const bars = spec.bars;

    // 背景
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, w, h);

    // 副图 / 成交量底色
    if (layout.vol) {
      ctx.fillStyle = theme.panelBg;
      ctx.fillRect(layout.vol.x, layout.vol.y, layout.vol.w, layout.vol.h);
    }
    for (const s of layout.subs) {
      ctx.fillStyle = theme.panelBg;
      ctx.fillRect(s.rect.x, s.rect.y, s.rect.w, s.rect.h);
    }

    /* ---------- 主图网格 ---------- */
    if (spec.showGrid) {
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = pxAlign.hair(scale);
      ctx.beginPath();
      for (let k = 0; k <= 4; k++) {
        const y = pxAlign.ln(geom.y + (geom.h * k) / 4, scale);
        ctx.moveTo(geom.x, y);
        ctx.lineTo(geom.x + geom.w, y);
      }
      ctx.stroke();
    }

    /* ---------- 蜡烛 / 面积 ---------- */
    if (spec.style === 'area') {
      drawAreaChart(ctx, geom, theme);
    } else {
      drawCandles(ctx, geom, spec.style, theme, { bg: theme.canvasBg });
    }

    /* ---------- 叠加指标 ---------- */
    const helpers = {
      px: (e: number) => pxAlign.px(e, scale),
      ln: (e: number) => pxAlign.ln(e, scale),
    };

    for (const ov of spec.overlays) {
      if (ov.series && ov.series.length) {
        const sub = layout.subs[0];
        for (const s of ov.series) {
          if (s.panel === 'sub' && sub) {
            const r = seriesRange(sub.spec.series, range.i0, range.i1);
            const sg = makeGeomFrom(sub.rect, bars, range.i0, range.i1, r.lo, r.hi);
            drawSeries(ctx, s, sg, theme, scale);
          } else {
            drawSeries(ctx, s, geom, theme, scale);
          }
        }
      }
      if (ov.draw) {
        try {
          ov.draw(ctx, geom, helpers);
        } catch (err) {
          console.error('[chart] overlay 绘制异常', ov.id, err);
        }
      }
    }

    /* ---------- 成交量副区 ---------- */
    if (layout.vol) {
      let maxV = 0;
      for (let i = range.i0; i < range.i1; i++) {
        const b = bars[i];
        if (b && Number.isFinite(b.volume) && b.volume > maxV) maxV = b.volume;
      }
      const vg = makeGeomFrom(
        layout.vol,
        bars,
        range.i0,
        range.i1,
        0,
        maxV > 0 ? maxV : 1,
      );
      drawVolume(ctx, vg, theme);
      // 副图顶部标题
      ctx.fillStyle = theme.textSub;
      ctx.font = `10px ${theme.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('成交量', layout.vol.x + 6, layout.vol.y + 3);
    }

    /* ---------- 指标副图 ---------- */
    for (const slot of layout.subs) {
      const r = seriesRange(slot.spec.series, range.i0, range.i1);
      const sg = makeGeomFrom(
        slot.rect,
        bars,
        range.i0,
        range.i1,
        r.lo,
        r.hi,
      );

      if (spec.showGrid) {
        ctx.strokeStyle = theme.grid;
        ctx.lineWidth = pxAlign.hair(scale);
        ctx.beginPath();
        for (let k = 0; k <= 2; k++) {
          const y = pxAlign.ln(sg.y + (sg.h * k) / 2, scale);
          ctx.moveTo(sg.x, y);
          ctx.lineTo(sg.x + sg.w, y);
        }
        ctx.stroke();
      }

      for (const s of slot.spec.series) {
        drawSeries(ctx, s, sg, theme, scale);
      }

      // 副图标题
      ctx.fillStyle = theme.textSub;
      ctx.font = `10px ${theme.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(slot.spec.title, slot.rect.x + 6, slot.rect.y + 3);

      // 副图右侧最大/最小值
      ctx.font = `9px ${theme.fontMono}`;
      ctx.textAlign = 'right';
      ctx.fillText(r.hi.toFixed(2), w - 5, sg.y + 2);
      /*
       * 最小值只在放得下时画。
       * 副图被压缩到 20px 以下时，「最大值在顶、最小值在底」会挤在同一行，
       * 两条数字互相压住反而读不出任何一条 —— 这种情况下只保留最大值。
       */
      if (sg.h >= 26) {
        ctx.fillText(r.lo.toFixed(2), w - 5, sg.y + sg.h - 12);
      }
    }

    /* ---------- 右侧价格刻度 ---------- */
    ctx.fillStyle = theme.textSub;
    ctx.font = `9px ${theme.fontMono}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) {
      const y = geom.y + (geom.h * k) / 4;
      const price = geom.priceOf(y);
      ctx.fillText(price.toFixed(2), w - 4, y);
    }

    /* ---------- 底部日期刻度 ---------- */
    const axisTop = h - AXIS_H;
    ctx.strokeStyle = theme.axis;
    ctx.lineWidth = pxAlign.hair(scale);
    ctx.beginPath();
    ctx.moveTo(0, pxAlign.ln(axisTop, scale));
    ctx.lineTo(w, pxAlign.ln(axisTop, scale));
    ctx.stroke();

    const count = Math.max(1, geom.i1 - geom.i0);
    const step = Math.max(1, Math.ceil(count / 6));
    ctx.font = `10px ${theme.fontMono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = geom.i0; i < geom.i1; i += step) {
      const b = bars[i];
      if (!b) continue;
      const x = pxAlign.px(geom.xOf(i), scale);

      // 主图内的竖向网格线
      if (spec.showGrid) {
        ctx.strokeStyle = theme.grid;
        ctx.beginPath();
        ctx.moveTo(x, geom.y);
        ctx.lineTo(x, geom.y + geom.h);
        ctx.stroke();
      }

      // 底部刻度竖线
      ctx.strokeStyle = theme.axis;
      ctx.beginPath();
      ctx.moveTo(x, axisTop);
      ctx.lineTo(x, axisTop + 4);
      ctx.stroke();

      // 与十字光标距离过近则跳过标签，避免重叠
      if (crosshair && Math.abs(x - crosshair.x) < 34) continue;

      ctx.fillStyle = theme.textSub;
      ctx.fillText(fmtMD(b.t), x, axisTop + 5);
    }

    /* ---------- 图例 + OHLCV 读数 ---------- */
    drawLegend(ctx, geom, theme, scale);

    /* ---------- 十字光标 ---------- */
    if (crosshair) {
      drawCrosshair(ctx, geom, layout, theme, scale, w, h);
    }
  }

  /** 左上角指标图例 */
  function drawLegend(
    ctx: CanvasRenderingContext2D,
    geom: ChartGeom,
    theme: ChartTheme,
    scale: number,
  ): void {
    const items: string[] = [];
    for (const ov of spec.overlays) {
      for (const s of ov.series || []) {
        const arr = s.data;
        let last: number | null = null;
        for (let i = range.i1 - 1; i >= range.i0; i--) {
          const v = arr?.[i];
          if (v != null && Number.isFinite(v)) {
            last = v;
            break;
          }
        }
        items.push(`${s.name}${last == null ? '' : ` ${last.toFixed(2)}`}`);
      }
    }
    if (!items.length) return;

    ctx.font = `10px ${theme.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const limitX = geom.x + geom.w - 60;
    const startX = geom.x + 6;
    const MAX_ROWS = 3;

    /*
     * 先排版、再画。
     * 修之前是单行绘制、`x` 超过右边界就 break —— 而脚本输出总是排在内置指标之后，
     * 窄窗格里 MA5 / MA20 / DIFF **根本不会出现在图例里**，
     * 用户会误以为脚本线没画上去。现在改成自动换行（最多 3 行，超出画 …）。
     */
    const rows: { text: string; x: number }[][] = [];
    let cur: { text: string; x: number }[] = [];
    let x = startX;
    let truncated = false;
    for (const it of items) {
      const tw = ctx.measureText(it).width;
      if (x > startX && x + tw > limitX) {
        if (rows.length + 1 >= MAX_ROWS) {
          truncated = true;
          break;
        }
        rows.push(cur);
        cur = [];
        x = startX;
      }
      cur.push({ text: it, x });
      x += tw + 12;
    }
    if (cur.length) rows.push(cur);

    // 半透明底衬：折行后的图例会压在蜡烛上，不加底衬根本读不清
    const lineH = 12;
    rows.forEach((r, ri) => {
      const y = geom.y + 4 + ri * lineH;
      let right = startX;
      for (const it of r) right = Math.max(right, it.x + ctx.measureText(it.text).width);
      ctx.save();
      ctx.globalAlpha = 0.62;
      ctx.fillStyle = theme.canvasBg;
      ctx.fillRect(startX - 3, y - 1, right - startX + 6, lineH);
      ctx.restore();
      ctx.fillStyle = theme.textSub;
      for (const it of r) ctx.fillText(it.text, it.x, y);
    });
    if (truncated) {
      const last = rows[rows.length - 1];
      const lastItem = last[last.length - 1];
      const y = geom.y + 4 + (rows.length - 1) * lineH;
      ctx.fillStyle = theme.textSub;
      ctx.fillText('…', lastItem.x + ctx.measureText(lastItem.text).width + 12, y);
    }
    void scale;
  }

  /** 十字光标 */
  function drawCrosshair(
    ctx: CanvasRenderingContext2D,
    geom: ChartGeom,
    layout: Layout,
    theme: ChartTheme,
    scale: number,
    w: number,
    h: number,
  ): void {
    if (!crosshair) return;
    const ch = crosshair;
    const bottom = layout.vol
      ? layout.vol.y + layout.vol.h
      : geom.y + geom.h;

    ctx.strokeStyle = theme.crosshair;
    ctx.lineWidth = pxAlign.hair(scale);
    ctx.setLineDash([4, 3]);

    // 竖线（贯穿内容区）
    const cx = pxAlign.ln(ch.x, scale);
    ctx.beginPath();
    ctx.moveTo(cx, geom.y);
    ctx.lineTo(cx, bottom);
    ctx.stroke();

    // 横线（仅主图内）
    if (ch.y >= geom.y && ch.y <= geom.y + geom.h) {
      const cy = pxAlign.ln(ch.y, scale);
      ctx.beginPath();
      ctx.moveTo(geom.x, cy);
      ctx.lineTo(geom.x + geom.w, cy);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 右侧价格标签
    if (ch.y >= geom.y && ch.y <= geom.y + geom.h) {
      const price = geom.priceOf(ch.y);
      drawTag(
        ctx,
        w - AXIS_W + 2,
        ch.y,
        price.toFixed(2),
        theme,
        scale,
        'right',
      );
    }

    // 底部日期标签
    const bar = spec.bars[ch.i];
    if (bar) {
      drawTag(
        ctx,
        ch.x,
        h - AXIS_H + 2,
        fmtMD(bar.t),
        theme,
        scale,
        'center',
      );
    }

    // 左上角 OHLCV 读数
    const b = spec.bars[ch.i];
    if (b) {
      const pct = Number.isFinite(b.pct) ? b.pct : 0;
      const txt =
        `开 ${b.open.toFixed(2)}  高 ${b.high.toFixed(2)}  ` +
        `低 ${b.low.toFixed(2)}  收 ${b.close.toFixed(2)}  ` +
        `量 ${fmtVol(b.volume)}  ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
      ctx.font = `11px ${theme.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = theme.text;
      ctx.fillText(txt, geom.x + 6, geom.y + 20);
    }
  }

  /** 光标标签（价格/日期） */
  function drawTag(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    theme: ChartTheme,
    scale: number,
    align: 'left' | 'center' | 'right',
  ): void {
    ctx.font = `10px ${theme.fontMono}`;
    const tw = ctx.measureText(text).width;
    const padX = 4;
    const hgt = 14;
    let left = x - padX;
    if (align === 'center') left = x - tw / 2 - padX;
    else if (align === 'right') left = x - tw - padX * 2;
    const top = y - hgt / 2;

    ctx.fillStyle = theme.crosshairLabel;
    ctx.fillRect(left, top, tw + padX * 2, hgt);
    ctx.fillStyle = theme.crosshairText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + padX, top + hgt / 2);
    void scale;
  }

  /* ------------------------- 交互 ------------------------- */

  interface DragState {
    x: number;
    y: number;
    i0: number;
    i1: number;
    moved: boolean;
  }

  const pointers = new Map<number, { x: number; y: number }>();
  let drag: DragState | null = null;
  let pinch: { dist: number; count: number } | null = null;
  let longPressTimer = 0;

  function applyZoom(px: number, newCount: number): void {
    const geom = currentGeom();
    const n = spec.bars.length;
    if (!geom || !n) return;
    const count = geom.i1 - geom.i0;
    const next = clamp(Math.round(newCount), MIN_BARS, Math.max(MIN_BARS, n));
    const rel = clamp((px - geom.x) / geom.w, 0, 1);
    const anchor = geom.i0 + rel * count;
    let i0 = Math.round(anchor - rel * next);
    let i1 = i0 + next;
    if (i0 < 0) {
      i0 = 0;
      i1 = next;
    }
    if (i1 > n) {
      i1 = n;
      i0 = Math.max(0, n - next);
    }
    setRangeInternal(i0, i1);
    userAdjusted = true;
    emit('zoom', { i0, i1, count: next, anchor });
  }

  function updateCrosshair(x: number, y: number): void {
    const geom = currentGeom();
    if (!geom || !spec.bars.length) return;
    if (x < geom.x || x > geom.x + geom.w) {
      if (crosshair) {
        crosshair = null;
        stage.invalidate();
        emit('crosshair', null);
      }
      return;
    }
    const i = geom.idxOf(x);
    crosshair = { x, y, i };
    stage.invalidate();
    emit('crosshair', {
      i,
      bar: spec.bars[i] || null,
      x,
      y,
      price: geom.priceOf(y),
    });
  }

  function onPointer(e: StagePointerEvent): void {
    switch (e.type) {
      case 'pointerdown': {
        pointers.set(e.pointerId, { x: e.x, y: e.y });

        if (pointers.size === 2) {
          const [a, b] = Array.from(pointers.values());
          pinch = {
            dist: Math.hypot(a.x - b.x, a.y - b.y),
            count: range.i1 - range.i0,
          };
          drag = null;
          return;
        }

        drag = { x: e.x, y: e.y, i0: range.i0, i1: range.i1, moved: false };
        // 捕获指针，保证拖出画布后仍能收到 up
        try {
          const pe = e.original as PointerEvent;
          if (pe && typeof pe.pointerId === 'number' && stage.canvas.setPointerCapture) {
            stage.canvas.setPointerCapture(pe.pointerId);
          }
        } catch {
          /* 忽略：部分环境不支持指针捕获 */
        }
        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
          const geom = currentGeom();
          const i = geom ? geom.idxOf(e.x) : 0;
          emit('longpress', { i, bar: spec.bars[i] || null, x: e.x, y: e.y });
        }, LONG_PRESS_MS) as unknown as number;
        break;
      }
      case 'pointermove': {
        if (pointers.has(e.pointerId)) {
          pointers.set(e.pointerId, { x: e.x, y: e.y });
        }

        // 双指捏合缩放
        if (pointers.size === 2 && pinch) {
          const [a, b] = Array.from(pointers.values());
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch.dist > 0 && dist > 0) {
            const factor = pinch.dist / dist;
            applyZoom((a.x + b.x) / 2, Math.round(pinch.count * factor));
          }
          updateCrosshair(e.x, e.y);
          return;
        }

        // 拖拽平移
        if (drag) {
          const geom = currentGeom();
          if (geom) {
            const dx = e.x - drag.x;
            const dy = e.y - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) > MOVE_TOL) {
              drag.moved = true;
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = 0;
              }
            }
            if (drag.moved) {
              const shift = Math.round(-dx / geom.bw);
              if (shift !== 0) {
                const n = spec.bars.length;
                let i0 = drag.i0 + shift;
                let i1 = drag.i1 + shift;
                if (i0 < 0) {
                  const d = -i0;
                  i0 = 0;
                  i1 = Math.min(n, i1 + d);
                }
                if (i1 > n) {
                  const d = i1 - n;
                  i1 = n;
                  i0 = Math.max(0, i0 - d);
                }
                setRangeInternal(i0, i1);
                userAdjusted = true;
                emit('pan', { i0, i1 });
              }
            }
          }
        }

        updateCrosshair(e.x, e.y);
        break;
      }
      case 'pointerup':
      case 'pointercancel': {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = null;
        if (longPressTimer) {
          clearTimeout(longPressTimer);
          longPressTimer = 0;
        }
        if (drag) {
          if (!drag.moved && e.type === 'pointerup') {
            const geom = currentGeom();
            const i = geom ? geom.idxOf(e.x) : 0;
            emit('click', {
              i,
              bar: spec.bars[i] || null,
              x: e.x,
              y: e.y,
            });
          }
          drag = null;
        }
        break;
      }
      case 'dblclick': {
        /*
         * 双击某根 K 线 → 交给上层弹出「日K详情」。
         * 之前 stage 已经把 dblclick 派发出来了，但这里没有接，
         * 于是双击历史日 K 线**什么都不发生**（用户看到的现象）。
         */
        const geom = currentGeom();
        if (!geom || !spec.bars.length) break;
        // 只有落在主图价格区内的双击才算「点中某根 K 线」
        if (e.x < geom.x || e.x > geom.x + geom.w) break;
        const i = geom.idxOf(e.x);
        emit('dblclick', {
          i,
          bar: spec.bars[i] || null,
          x: e.x,
          y: e.y,
        });
        break;
      }
      case 'pointerleave': {
        if (crosshair) {
          crosshair = null;
          stage.invalidate();
          emit('crosshair', null);
        }
        break;
      }
      case 'wheel': {
        const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
        const geom = currentGeom();
        const count = geom ? geom.i1 - geom.i0 : 0;
        applyZoom(e.x, Math.round(count * factor));
        break;
      }
      default:
        break;
    }
  }

  const offPointer = stage.onPointer(onPointer);
  stage.onPaint((ctx, w, h) => {
    if (!destroyed) render(ctx, w, h);
  });
  // 容器尺寸变化时，若用户没有手动缩放/平移，按新宽度重算默认可见根数
  stage.onResize(() => {
    if (userAdjusted || destroyed) return;
    const n = spec.bars.length;
    if (!n) return;
    const count = defaultCount(n);
    range = { i0: Math.max(0, n - count), i1: n };
  });

  /* ------------------------- 句柄 ------------------------- */

  const handle: ChartHandle = {
    setData(bars: Bar[]): void {
      const prevLen = spec.bars.length;
      const prevCount = range.i1 - range.i0;
      const wasAtEnd = range.i1 >= prevLen;
      spec.bars = bars || [];
      const n = spec.bars.length;
      if (wasAtEnd) {
        const count = Math.max(1, prevCount || defaultCount(n));
        range = { i0: Math.max(0, n - count), i1: n };
      } else {
        range = { i0: Math.min(range.i0, n), i1: Math.min(range.i1, n) };
        if (range.i1 <= range.i0) range = { i0: Math.max(0, n - 1), i1: n };
      }
      stage.invalidate();
    },

    setSpec(patch: Partial<ChartSpec>): void {
      if (!patch) return;
      Object.assign(spec, patch);
      stage.invalidate();
    },

    getGeom(): ChartGeom | null {
      return currentGeom();
    },

    setRange(i0: number, i1: number): void {
      setRangeInternal(i0, i1);
    },

    getRange(): { i0: number; i1: number } {
      return { i0: range.i0, i1: range.i1 };
    },

    resetRange(): void {
      const n = spec.bars.length;
      const count = defaultCount(n);
      userAdjusted = false;
      range = { i0: Math.max(0, n - count), i1: n };
      stage.invalidate();
    },

    resize(): void {
      stage.resize();
    },

    destroy(): void {
      destroyed = true;
      if (longPressTimer) clearTimeout(longPressTimer);
      longPressTimer = 0;
      offPointer();
      listeners.clear();
      stage.destroy();
    },

    on(cb: (e: ChartEvent) => void): () => void {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };

  stage.start();
  return handle;
}
