/**
 * 蜡烛图绘制（空心 / 美国线 / 面积 / 隐藏）+ 成交量柱
 * ------------------------------------------------------------------
 * 原版只有「空心蜡烛」，另外三种样式按原版视觉规则自行实现，
 * 详细说明见 README 注释与 selftest.ts。
 *
 * 空心蜡烛精确算法（照抄原版）：
 *   bodyW = max(1, floor(bw - max(1, bw * 0.3)))   // 约 70% 槽宽
 *   pad   = round((bodyW - 1) / 2)
 *   isUp  = close >= open
 *   yH    = yOf(high)
 *   top   = min(yOf(open), yOf(close))
 *   hgt   = max(1, |yOf(close) - yOf(open)|)
 *   ① 影线：fillRect(round(xOf(i)), yH, 1, max(1, yOf(low) - yH))
 *   ② 实体：fillRect(round(xOf(i)) - pad, top, bodyW, hgt)
 *   ③ 阳线掏空：isUp && bodyW >= 5 && hgt >= 3
 *        → 用背景色 fillRect(round(xOf(i)) - pad + 1, top + 1, bodyW - 2, hgt - 2)
 */

import type { Bar } from '../core/types';
import { isValidBar, type ChartGeom } from './scales';
import { withAlpha, type ChartTheme } from './theme';

/** K 线样式 */
export type CandleStyle = 'hollow' | 'ohlc' | 'area' | 'hidden';

/**
 * 蜡烛实体宽度：约 70% 槽宽。
 * 纯函数，供自检断言。
 */
export function bodyWidth(bw: number): number {
  const b = Math.max(0, bw);
  return Math.max(1, Math.floor(b - Math.max(1, b * 0.3)));
}

/** 蜡烛绘制的附加参数 */
export interface CandleOptions {
  /** 阳线掏空使用的背景色（缺省取主题画布底色） */
  bg?: string;
}

/**
 * 绘制蜡烛（按样式分发）。
 */
export function drawCandles(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  style: CandleStyle,
  theme: ChartTheme,
  opts?: CandleOptions,
): void {
  if (style === 'hidden') return;
  if (style === 'area') {
    drawAreaChart(ctx, geom, theme);
    return;
  }

  const bg = opts?.bg ?? theme.canvasBg;
  const bars = geom.bars;

  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
    // 无效行（收盘价 <= 0 的占位数据）直接跳过：画出来是贴着价格轴底部的
    // 一条零线，既不是真实行情，也会让人误以为这里缺数据。
    if (!isValidBar(b)) continue;
    const up = b.close >= b.open;
    const color = up ? theme.up : theme.down;

    if (style === 'hollow') {
      drawHollowCandle(ctx, geom, b, i, color, bg);
    } else {
      drawOhlcCandle(ctx, geom, b, i, color);
    }
  }
}

/** 空心蜡烛（阴线实心、阳线掏空） */
function drawHollowCandle(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  b: Bar,
  i: number,
  color: string,
  bg: string,
): void {
  const bodyW = bodyWidth(geom.bw);
  const pad = Math.round((bodyW - 1) / 2);
  const isUp = b.close >= b.open;

  const cx = Math.round(geom.xOf(i));
  const yH = geom.yOf(b.high);
  const yL = geom.yOf(b.low);
  const yO = geom.yOf(b.open);
  const yC = geom.yOf(b.close);
  const top = Math.min(yO, yC);
  const hgt = Math.max(1, Math.abs(yC - yO));

  ctx.fillStyle = color;

  // ① 影线
  ctx.fillRect(cx, yH, 1, Math.max(1, yL - yH));
  // ② 实体
  ctx.fillRect(cx - pad, top, bodyW, hgt);
  // ③ 阳线掏空（宽度/高度不足时保持实心，避免视觉噪声）
  if (isUp && bodyW >= 5 && hgt >= 3) {
    ctx.fillStyle = bg;
    ctx.fillRect(cx - pad + 1, top + 1, bodyW - 2, hgt - 2);
  }
}

/**
 * 美国线（OHLC）：只画高低竖线（1px）+ 开盘价向左横档 + 收盘价向右横档。
 */
function drawOhlcCandle(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  b: Bar,
  i: number,
  color: string,
): void {
  const cx = Math.round(geom.xOf(i));
  const yH = geom.yOf(b.high);
  const yL = geom.yOf(b.low);
  const tick = Math.max(1, Math.floor(bodyWidth(geom.bw) / 2));

  ctx.fillStyle = color;

  // 高低竖线
  ctx.fillRect(cx, yH, 1, Math.max(1, yL - yH));
  // 开盘价向左横档
  ctx.fillRect(cx - tick, Math.round(geom.yOf(b.open)), tick, 1);
  // 收盘价向右横档
  ctx.fillRect(cx, Math.round(geom.yOf(b.close)), tick, 1);
}

/**
 * 面积图：收盘价折线 + 从折线到基底的渐变填充。
 * 颜色跟随最后一根 K 线的涨跌方向（与 A 股红涨绿跌一致）。
 */
export function drawAreaChart(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  theme: ChartTheme,
): void {
  const bars = geom.bars;
  const pts: number[] = [];
  let last: Bar | null = null;

  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
    if (!isValidBar(b)) continue;
    pts.push(geom.xOf(i), geom.yOf(b.close));
    last = b;
  }
  if (pts.length < 4) return;

  const up = !last || last.close >= last.open;
  const color = up ? theme.up : theme.down;
  const base = geom.y + geom.h;

  const grad = ctx.createLinearGradient(0, geom.y, 0, base);
  grad.addColorStop(0, withAlpha(color, 0.32));
  grad.addColorStop(1, withAlpha(color, 0));

  // 填充：折线 → 基底
  ctx.beginPath();
  ctx.moveTo(pts[0], base);
  for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.lineTo(pts[pts.length - 2], base);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // 折线
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

/**
 * 成交量柱（副图）。geom 的价格区间应为 [0, maxVolume]。
 */
export function drawVolume(
  ctx: CanvasRenderingContext2D,
  geom: ChartGeom,
  theme: ChartTheme,
): void {
  const bars = geom.bars;
  const bodyW = bodyWidth(geom.bw);
  const base = geom.yOf(0);

  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
    if (!isValidBar(b)) continue;
    const v = Number.isFinite(b.volume) ? b.volume : 0;
    if (v <= 0) continue;
    const y = geom.yOf(v);
    const h = Math.max(1, base - y);
    const x = Math.round(geom.xOf(i) - bodyW / 2);
    ctx.fillStyle = b.close >= b.open ? theme.volumeUp : theme.volumeDown;
    ctx.fillRect(x, base - h, bodyW, h);
  }
}
