/**
 * 高阶指标：超级趋势(SuperTrend) / 聪明钱(SmartMoney)
 * ------------------------------------------------------------------
 * 超级趋势：ATR 轨道 + 方向判定。
 *   基准上轨 = (H + L) / 2 + mult * ATR(period)
 *   基准下轨 = (H + L) / 2 - mult * ATR(period)
 *   最终轨道带递归收敛（突破后重新贴合基准），方向由收盘价与轨道带关系确定。
 *
 * 聪明钱：以「量比」近似大单强度、以「价格方向」近似主力资金方向，
 *   输出单根净流入、累计净流入与方向序列。
 */

import type { Bar } from '../core/types';
import { atrOf, sma, volumesOf } from './basic';

/* ------------------------------------------------------------------ */
/* 超级趋势                                                            */
/* ------------------------------------------------------------------ */

export interface SuperTrendResult {
  /** 上轨（阻力） */
  upper: (number | null)[];
  /** 下轨（支撑） */
  lower: (number | null)[];
  /** 方向：1 = 多头，-1 = 空头 */
  direction: (number | null)[];
  /** 超级趋势线（多头取下轨、空头取上轨） */
  line: (number | null)[];
}

/**
 * SuperTrend(period, mult)
 */
export function superTrend(bars: Bar[], period = 10, mult = 3): SuperTrendResult {
  const len = bars.length;
  const upper: (number | null)[] = new Array(len).fill(null);
  const lower: (number | null)[] = new Array(len).fill(null);
  const direction: (number | null)[] = new Array(len).fill(null);
  const line: (number | null)[] = new Array(len).fill(null);

  const atr = atrOf(bars, period);
  let finalUpper = 0;
  let finalLower = 0;
  let prevUpper = 0;
  let prevLower = 0;
  let trend = 1;
  let started = false;

  for (let i = 0; i < len; i++) {
    const a = atr[i];
    if (a === null || a === undefined) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;

    if (!started) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = 1;
      started = true;
    } else {
      // 方向判定（依据上一根 K 的最终轨道带）
      if (trend === -1 && bars[i].close > prevUpper) trend = 1;
      else if (trend === 1 && bars[i].close < prevLower) trend = -1;

      // 轨道带收敛：收盘价突破上轨时上轨下移，跌破下轨时下轨上移
      const pc = bars[i - 1].close;
      finalUpper = pc < prevUpper ? Math.min(basicUpper, prevUpper) : basicUpper;
      finalLower = pc > prevLower ? Math.max(basicLower, prevLower) : basicLower;
    }

    upper[i] = finalUpper;
    lower[i] = finalLower;
    direction[i] = trend;
    line[i] = trend === 1 ? finalLower : finalUpper;
    prevUpper = finalUpper;
    prevLower = finalLower;
  }
  return { upper, lower, direction, line };
}

/* ------------------------------------------------------------------ */
/* 聪明钱                                                              */
/* ------------------------------------------------------------------ */

export interface SmartMoneyResult {
  /** 单根资金净流入（正=流入，负=流出） */
  flow: number[];
  /** 累计资金净流入 */
  cumulative: number[];
  /** 方向：1 = 主力流入，-1 = 主力流出，0 = 无方向 */
  direction: number[];
  /** 每根 K 线的量比 */
  volumeRatio: (number | null)[];
}

/**
 * 聪明钱：以量比放大「主力大单」权重，叠加价格方向得到资金流向。
 * @param bars K 线
 * @param ratioPeriod 量比基准周期
 */
export function smartMoney(bars: Bar[], ratioPeriod = 20): SmartMoneyResult {
  const len = bars.length;
  const flow: number[] = new Array(len).fill(0);
  const cumulative: number[] = new Array(len).fill(0);
  const direction: number[] = new Array(len).fill(0);
  const volumeRatio: (number | null)[] = new Array(len).fill(null);

  const v = volumesOf(bars);
  const vma = sma(v, ratioPeriod);
  let cum = 0;

  for (let i = 0; i < len; i++) {
    const b = bars[i];
    let dir = 0;
    if (b.close > b.open) dir = 1;
    else if (b.close < b.open) dir = -1;
    else if (i > 0) dir = Math.sign(b.close - bars[i - 1].close);

    const ratio = vma[i] && vma[i]! > 0 ? v[i] / vma[i]! : 1;
    volumeRatio[i] = vma[i] ? ratio : null;
    // 大单放大：量比越高，单根成交对方向的贡献越大（上限 3 倍，避免极端值主导）
    const weight = Math.min(ratio, 3);
    const net = dir * v[i] * weight;
    cum += net;
    flow[i] = net;
    cumulative[i] = cum;
    direction[i] = dir;
  }
  return { flow, cumulative, direction, volumeRatio };
}
