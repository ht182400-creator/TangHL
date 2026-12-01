/**
 * 图表尺度与几何计算
 * ------------------------------------------------------------------
 * 全部公式照抄原版糖葫芦前端：
 *   bw  = w / (i1 - i0)
 *   ky  = h / (hi - lo)
 *   xOf(i)     = x + (i - i0 + 0.5) * bw
 *   yOf(p)     = y + (hi - p) * ky
 *   priceOf(y) = hi - (y - y) / ky
 *   idxOf(x)   = clamp(i0 + floor((x - x) / bw), i0, i1 - 1)
 * 价格区间：lo = min(low)、hi = max(high)，padding = (hi - lo) * 0.06。
 */

import type { Bar } from '../core/types';

/** 矩形区域（CSS 像素） */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 图表几何体：把「第几根 K 线」与「屏幕坐标」互相换算 */
export interface ChartGeom {
  /** 区域左上角 */
  x: number;
  y: number;
  /** 区域宽高 */
  w: number;
  h: number;
  /** 可见区间（左闭右开），为 bars 数组的绝对下标 */
  i0: number;
  i1: number;
  /** 完整 K 线数组（下标与 i0/i1 对齐） */
  bars: Bar[];
  /** 价格下界 */
  lo: number;
  /** 价格上界 */
  hi: number;
  /** 每根 K 线占用的宽度 */
  bw: number;
  /** 价格 → 像素的比例系数 */
  ky: number;
  /** 第 i 根 K 线的中心横坐标 */
  xOf(i: number): number;
  /** 价格 p 对应的纵坐标 */
  yOf(p: number): number;
  /** 纵坐标对应的价格 */
  priceOf(y: number): number;
  /** 横坐标对应的 K 线下标 */
  idxOf(x: number): number;
}

/** 数值裁剪 */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * K 线是否有效。
 *
 * 判据是**收盘价为正的有限数**：
 * 上游偶尔会返回占位行（停牌日、字段缺失），它们的 OHLC 全是 0。
 * 这种行如果混进价格区间，会把 lo 拉到 0，于是整张图的价格轴被压扁
 * （真实价格只占顶部一小块），而且蜡烛会被画到可视区之外 ——
 * 表现为「K 线只画在角落 / 看不到 K 线」，却没有任何报错。
 * 所以：无效行既不进价格区间，也不绘制。
 */
export function isValidBar(b: Bar | null | undefined): boolean {
  if (!b) return false;
  const c = Number(b.close);
  return Number.isFinite(c) && c > 0;
}

/**
 * 计算可见区间的价格范围。
 * lo = min(low)、hi = max(high)，再上下各留 (hi - lo) * 0.06 的 padding。
 */
export function priceRange(
  bars: Bar[],
  i0: number,
  i1: number,
): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  let n = 0;

  const start = Math.max(0, Math.floor(i0));
  const end = Math.min(bars.length - 1, Math.floor(i1));
  for (let i = start; i <= end; i++) {
    const b = bars[i];
    if (!isValidBar(b)) continue;
    const l = Number.isFinite(b!.low) && b!.low > 0 ? b!.low : b!.close;
    const h = Number.isFinite(b!.high) && b!.high > 0 ? b!.high : b!.close;
    if (!Number.isFinite(l) || !Number.isFinite(h)) continue;
    if (l < lo) lo = l;
    if (h > hi) hi = h;
    n++;
  }

  // 空区间 / 非法数据兜底
  if (!n || !Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { lo: 0, hi: 1 };
  }
  if (hi < lo) {
    const t = hi;
    hi = lo;
    lo = t;
  }
  // 完全相等（停牌等）时给一个最小可视区间，避免除零
  if (hi - lo < 1e-9) {
    const c = (hi + lo) / 2;
    const d = Math.max(0.01, Math.abs(c) * 0.005);
    lo = c - d;
    hi = c + d;
  }

  const pad = (hi - lo) * 0.06;
  return { lo: lo - pad, hi: hi + pad };
}

/** 把可见区间夹到合法范围，并保证至少 1 根 */
function clampRange(n: number, i0: number, i1: number): [number, number] {
  let a = Math.max(0, Math.min(n, Math.floor(i0)));
  let b = Math.max(0, Math.min(n, Math.floor(i1)));
  if (b < a) {
    const t = a;
    a = b;
    b = t;
  }
  if (b === a) b = Math.min(n, a + 1);
  if (b === a) b = a + 1;
  return [a, b];
}

/**
 * 用给定的价格上下界构造几何体（副图需要按指标数值范围单独构造）。
 */
export function makeGeomFrom(
  rect: Rect,
  bars: Bar[],
  i0: number,
  i1: number,
  lo: number,
  hi: number,
): ChartGeom {
  const x = rect.x;
  const y = rect.y;
  const w = Math.max(1, rect.w);
  const h = Math.max(1, rect.h);

  const a = i0;
  const b = Math.max(i1, i0 + 1);
  const span = Math.max(1, b - a);

  let l = Number.isFinite(lo) ? lo : 0;
  let u = Number.isFinite(hi) ? hi : l + 1;
  if (u <= l) {
    const c = (l + u) / 2;
    const d = Math.max(0.01, Math.abs(c) * 0.01);
    l = c - d;
    u = c + d;
  }

  const bw = w / span;
  const ky = h / (u - l);

  return {
    x,
    y,
    w,
    h,
    i0: a,
    i1: b,
    bars,
    lo: l,
    hi: u,
    bw,
    ky,
    xOf(i: number): number {
      return x + (i - a + 0.5) * bw;
    },
    yOf(p: number): number {
      return y + (u - p) * ky;
    },
    priceOf(yy: number): number {
      return u - (yy - y) / ky;
    },
    idxOf(xx: number): number {
      return clamp(a + Math.floor((xx - x) / bw), a, b - 1);
    },
  };
}

/**
 * 按 K 线数据构造几何体（价格区间由 low/high 自动推导）。
 */
export function makeGeom(
  rect: Rect,
  bars: Bar[],
  i0: number,
  i1: number,
): ChartGeom {
  const [a, b] = clampRange(bars.length, i0, i1);
  const { lo, hi } = priceRange(bars, a, b);
  return makeGeomFrom(rect, bars, a, b, lo, hi);
}
