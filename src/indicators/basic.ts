/**
 * 基础指标：MA / EMA / MACD / BOLL / ATR / RSI / KDJ / VOL
 * ------------------------------------------------------------------
 * 全部为纯函数，无第三方依赖；数据不足时返回 null 填充（与 bars 等长）。
 */

import type { Bar } from '../core/types';

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

/** 收盘价序列 */
export const closesOf = (bars: Bar[]): number[] => bars.map((b) => b.close);

/** 成交量序列 */
export const volumesOf = (bars: Bar[]): number[] => bars.map((b) => b.volume);

/**
 * 简单移动平均
 * @param src 原始序列
 * @param n 周期，前 n-1 个为 null
 */
export function sma(src: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(src.length).fill(null);
  if (n <= 0 || src.length === 0) return out;
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= n) sum -= src[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/**
 * 指数移动平均：alpha = 2 / (n + 1)，y[0] = x[0]，y[i] = alpha*x[i] + (1-alpha)*y[i-1]
 */
export function ema(src: number[], n: number): number[] {
  const out: number[] = new Array(src.length).fill(0);
  if (!src.length) return out;
  const period = Math.max(1, n);
  const alpha = 2 / (period + 1);
  out[0] = src[0];
  for (let i = 1; i < src.length; i++) out[i] = alpha * src[i] + (1 - alpha) * out[i - 1];
  return out;
}

/**
 * MACD(12, 26, 9)
 * DIF = EMA(fast) - EMA(slow)，DEA = EMA(signal)(DIF)，HIST = 2 * (DIF - DEA)
 */
export function macdOf(src: number[], fast = 12, slow = 26, signal = 9): {
  dif: number[];
  dea: number[];
  hist: number[];
} {
  const ef = ema(src, fast);
  const es = ema(src, slow);
  const dif = ef.map((v, i) => v - es[i]);
  const dea = ema(dif, signal);
  const hist = dif.map((v, i) => 2 * (v - dea[i]));
  return { dif, dea, hist };
}

/**
 * BOLL(20, 2)：中轨 MA20，上下轨 = 中轨 ± 2 * 总体标准差
 */
export function bollOf(src: number[], n = 20, k = 2): {
  mid: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
} {
  const len = src.length;
  const mid: (number | null)[] = new Array(len).fill(null);
  const upper: (number | null)[] = new Array(len).fill(null);
  const lower: (number | null)[] = new Array(len).fill(null);
  if (n <= 0) return { mid, upper, lower };
  for (let i = n - 1; i < len; i++) {
    let sum = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) sum += src[k2];
    const m = sum / n;
    let sq = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) { const d = src[k2] - m; sq += d * d; }
    const sd = Math.sqrt(sq / n); // 总体标准差
    mid[i] = m;
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
  }
  return { mid, upper, lower };
}

/** 真实波幅 TR */
export function trueRange(bars: Bar[]): number[] {
  return bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
}

/**
 * Wilder 平滑：首个值位于下标 n-1，其后 ATR[i] = (ATR[i-1] * (n-1) + x[i]) / n
 */
export function wilderSmooth(src: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(src.length).fill(null);
  if (n <= 0 || src.length < n) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += src[i];
  let prev = sum / n;
  out[n - 1] = prev;
  for (let i = n; i < src.length; i++) {
    prev = (prev * (n - 1) + src[i]) / n;
    out[i] = prev;
  }
  return out;
}

/**
 * ATR(n)：真实波幅的 Wilder 平滑
 */
export function atrOf(bars: Bar[], n = 14): (number | null)[] {
  return wilderSmooth(trueRange(bars), n);
}

/**
 * RSI(n)：Wilder 平滑的平均涨跌
 */
export function rsiOf(src: number[], n = 14): (number | null)[] {
  const out: (number | null)[] = new Array(src.length).fill(null);
  if (n <= 0 || src.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = src[i] - src[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= n;
  loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    gain = (gain * (n - 1) + (d > 0 ? d : 0)) / n;
    loss = (loss * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

/**
 * KDJ(9, 3, 3)
 * RSV = (C - LLV(L,n)) / (HHV(H,n) - LLV(L,n)) * 100
 * K = SMA(RSV, m1, 1)，D = SMA(K, m2, 1)，J = 3K - 2D
 * 初始 K、D 取 50（通达信口径）
 */
export function kdjOf(bars: Bar[], n = 9, m1 = 3, m2 = 3): {
  k: (number | null)[];
  d: (number | null)[];
  j: (number | null)[];
} {
  const len = bars.length;
  const k: (number | null)[] = new Array(len).fill(null);
  const d: (number | null)[] = new Array(len).fill(null);
  const j: (number | null)[] = new Array(len).fill(null);
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < len; i++) {
    if (i < n - 1) continue;
    let hh = -Infinity;
    let ll = Infinity;
    for (let p = i - n + 1; p <= i; p++) {
      if (bars[p].high > hh) hh = bars[p].high;
      if (bars[p].low < ll) ll = bars[p].low;
    }
    const rsv = hh === ll ? 50 : ((bars[i].close - ll) / (hh - ll)) * 100;
    const curK = ((m1 - 1) * prevK + rsv) / m1;
    const curD = ((m2 - 1) * prevD + curK) / m2;
    prevK = curK;
    prevD = curD;
    k[i] = curK;
    d[i] = curD;
    j[i] = 3 * curK - 2 * curD;
  }
  return { k, d, j };
}

/**
 * VOL：成交量柱 + MA5 / MA10 均线
 */
export function volOf(bars: Bar[], fast = 5, slow = 10): {
  volume: number[];
  maFast: (number | null)[];
  maSlow: (number | null)[];
} {
  const v = volumesOf(bars);
  return { volume: v, maFast: sma(v, fast), maSlow: sma(v, slow) };
}

/* ------------------------------------------------------------------ */
/* K 线级入口                                                          */
/* ------------------------------------------------------------------ */

/** MA(n)：收盘价滚动均值 */
export const maOnBars = (bars: Bar[], n: number): (number | null)[] => sma(closesOf(bars), n);

/** EMA(n)：收盘价指数移动平均 */
export const emaOnBars = (bars: Bar[], n: number): number[] => ema(closesOf(bars), n);
