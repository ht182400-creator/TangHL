/**
 * 缠论 · 多空隧道
 * ------------------------------------------------------------------
 * 基于缠论形态（已确认的笔）的趋势跟踪指标，轨道为**阶梯线**：
 *  - 上轨（空头轨道 / 阻力）：最近一根已确认上涨笔的终点价格，阶梯上行；
 *  - 下轨（多头轨道 / 支撑）：最近一根已确认下跌笔的终点价格，阶梯下行；
 *  - 方向：最近一根已确认笔的方向（+1 多 / -1 空）。
 *
 * 无未来函数：只有**已确认**的笔才会改变轨道台阶，
 * 即台阶变化发生在该笔的确认时刻（confirmedAt），而非其终点，
 * 保证任何历史位置回看时轨道形态与当时完全一致。
 */

import type { Bar } from '../core/types';
import type { Bi } from './bi';

export interface TunnelResult {
  upper: (number | null)[];
  lower: (number | null)[];
  direction: (number | null)[];
}

export function computeTunnel(bars: Bar[], bis: Bi[]): TunnelResult {
  const n = bars.length;
  const upper: (number | null)[] = new Array(n).fill(null);
  const lower: (number | null)[] = new Array(n).fill(null);
  const direction: (number | null)[] = new Array(n).fill(null);

  let lastTop: number | null = null;
  let lastBottom: number | null = null;
  let lastDir: number | null = null;
  let biIdx = 0;

  for (let i = 0; i < n; i++) {
    // 只有已确认（confirmedAt <= i）的笔才允许改变轨道台阶
    while (biIdx < bis.length && bis[biIdx].confirmedAt <= i) {
      const b = bis[biIdx];
      if (b.type === 'up') { lastTop = b.endPrice; lastDir = 1; }
      else { lastBottom = b.endPrice; lastDir = -1; }
      biIdx++;
    }
    upper[i] = lastTop;
    lower[i] = lastBottom;
    direction[i] = lastDir;
  }
  return { upper, lower, direction };
}
