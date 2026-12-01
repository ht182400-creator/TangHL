/**
 * 分布类指标
 * ------------------------------------------------------------------
 *  - vp_single 成交量分布（单根 K）：把一根 K 线内部成交量按价位摊开到 N 个桶；
 *  - vp_range  成交量分布（区间）：按收盘价落桶到 N 个价格桶，输出每桶量、POC、平均/最大振幅；
 *  - pd_range  价格分布：按价格落桶的直方图；
 *  - ad_range  振幅分布：按振幅落桶的直方图。
 *
 * 值序列（rows）按桶分行、且与 bars 等长：第 r 行第 i 列为「截至第 i 根 K 线，
 * 第 r 个桶的累计值」；最终直方图等附加信息通过 meta 提供。
 */

import type { Bar } from '../core/types';

/* ------------------------------------------------------------------ */
/* 成交量分布（单根 K）                                                */
/* ------------------------------------------------------------------ */

/**
 * 单根 K 线的成交量分布
 * @param bars K 线
 * @param buckets 桶数，默认 20
 * @returns buckets 行，每行与 bars 等长：第 i 根 K 在该价格桶上的成交量
 */
export function vpSingle(bars: Bar[], buckets = 20): number[][] {
  const len = bars.length;
  const rows: number[][] = Array.from({ length: buckets }, () => new Array<number>(len).fill(0));
  if (buckets <= 0) return rows;

  for (let i = 0; i < len; i++) {
    const b = bars[i];
    const range = b.high - b.low;
    if (range <= 0) {
      // 无振幅：全部成交量落在第 0 桶
      rows[0][i] = b.volume;
      continue;
    }
    const bh = range / buckets; // 桶高
    for (let r = 0; r < buckets; r++) {
      const lo = b.low + r * bh;
      const hi = lo + bh;
      const overlap = Math.min(hi, b.high) - Math.max(lo, b.low);
      if (overlap > 0) rows[r][i] = (b.volume * overlap) / range;
    }
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* 通用：区间分桶                                                      */
/* ------------------------------------------------------------------ */

interface RangeResult {
  /** 桶行（与 bars 等长的累计值） */
  rows: number[][];
  /** 最终直方图 */
  histogram: number[];
  /** 桶下沿（价格） */
  bucketLow: number;
  /** 桶上沿（价格） */
  bucketHigh: number;
  /** 桶高 */
  bucketSize: number;
  /** 量最大桶的下标 */
  pocIndex: number;
  /** POC（量最大桶的中心价） */
  poc: number;
  /** 参与分桶的 K 线根数 */
  count: number;
}

/** 把每根 K 按其数值落桶，桶内累加（可选按成交量加权） */
function bucketize(
  bars: Bar[],
  values: number[],
  low: number,
  high: number,
  buckets: number,
  weighted: boolean,
): RangeResult {
  const len = bars.length;
  const rows: number[][] = Array.from({ length: buckets }, () => new Array<number>(len).fill(0));
  const histogram: number[] = new Array(buckets).fill(0);
  const size = high > low ? (high - low) / buckets : 0;

  for (let i = 0; i < len; i++) {
    const v = values[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    const w = weighted ? bars[i].volume : 1;
    histogram[idx] += w;
    // 逐桶累计（rows[r][i] = 截至 i 的累计）
    for (let r = 0; r < buckets; r++) {
      const prev = i > 0 ? rows[r][i - 1] : 0;
      rows[r][i] = prev + (r === idx ? w : 0);
    }
  }

  let pocIndex = 0;
  for (let r = 1; r < buckets; r++) if (histogram[r] > histogram[pocIndex]) pocIndex = r;
  const poc = size > 0 ? low + (pocIndex + 0.5) * size : low;

  return { rows, histogram, bucketLow: low, bucketHigh: high, bucketSize: size, pocIndex, poc, count: len };
}

/* ------------------------------------------------------------------ */
/* 成交量分布（区间）                                                  */
/* ------------------------------------------------------------------ */

export interface VpRangeResult extends RangeResult {
  /** 平均振幅 % */
  avgAmplitude: number;
  /** 最大振幅 % */
  maxAmplitude: number;
}

/**
 * 成交量分布（区间）：按收盘价落桶到 N 个价格桶
 * @param bars K 线
 * @param buckets 桶数，默认 24
 */
export function vpRange(bars: Bar[], buckets = 24): VpRangeResult {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars.length) { low = 0; high = 0; }
  const closes = bars.map((b) => b.close);
  const base = bucketize(bars, closes, low, high, buckets, true);

  const amps = bars.map((b) => (b.close ? ((b.high - b.low) / b.close) * 100 : 0));
  const avgAmplitude = amps.length ? amps.reduce((a, c) => a + c, 0) / amps.length : 0;
  const maxAmplitude = amps.length ? Math.max(...amps) : 0;
  return { ...base, avgAmplitude, maxAmplitude };
}

/* ------------------------------------------------------------------ */
/* 价格分布                                                            */
/* ------------------------------------------------------------------ */

export interface PdRangeResult extends RangeResult {
  /** 每桶成交额（收盘价 × 成交量） */
  amountHistogram: number[];
}

/**
 * 价格分布：按收盘价落桶的直方图
 * @param bars K 线
 * @param buckets 桶数，默认 24
 */
export function pdRange(bars: Bar[], buckets = 24): PdRangeResult {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars.length) { low = 0; high = 0; }
  const closes = bars.map((b) => b.close);
  const base = bucketize(bars, closes, low, high, buckets, false);

  const size = base.bucketSize;
  const amountHistogram: number[] = new Array(buckets).fill(0);
  for (let i = 0; i < bars.length; i++) {
    const v = closes[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    amountHistogram[idx] += bars[i].close * bars[i].volume;
  }
  return { ...base, amountHistogram };
}

/* ------------------------------------------------------------------ */
/* 振幅分布                                                            */
/* ------------------------------------------------------------------ */

export interface AdRangeResult extends RangeResult {
  /** 每桶平均振幅 % */
  avgAmplitudePerBucket: number[];
}

/**
 * 振幅分布：按振幅（high - low）落桶的直方图
 * @param bars K 线
 * @param buckets 桶数，默认 24
 */
export function adRange(bars: Bar[], buckets = 24): AdRangeResult {
  const amps = bars.map((b) => b.high - b.low);
  const low = amps.length ? Math.min(...amps) : 0;
  const high = amps.length ? Math.max(...amps) : 0;
  const base = bucketize(bars, amps, low, high, buckets, false);

  const size = base.bucketSize;
  const avgAmplitudePerBucket: number[] = new Array(buckets).fill(0);
  const sumAmp = new Array(buckets).fill(0);
  for (let i = 0; i < bars.length; i++) {
    const v = amps[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    sumAmp[idx] += v;
  }
  for (let r = 0; r < buckets; r++) {
    avgAmplitudePerBucket[r] = base.histogram[r] > 0 ? sumAmp[r] / base.histogram[r] : 0;
  }
  return { ...base, avgAmplitudePerBucket };
}
