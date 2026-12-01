/**
 * 当日分时图（迷你）
 * ------------------------------------------------------------------
 * 个股详情页「双击历史日K某根 → 日K详情」里的分时走势图。
 *
 * 为什么单独写而不复用主图表引擎：
 *   主引擎画的是「K 线 + 指标 + 十字光标 + 缩放平移」，体积大、交互重；
 *   而这里要的是一张**静态**的当日分时：价格线 + 均价线 + 昨收基准线，
 *   上下以昨收为轴对称（这是 A 股分时图的通行画法），
 *   右侧标百分比，底部标时间。
 *
 * 口径：
 *   - 价格线取每根分钟 K 的收盘价；
 *   - 均价线 = 累计成交额 ÷ 累计成交股数（成交量单位是「手」，要 ×100）；
 *   - 成交额或成交量缺失时均价线不可算，如实不画（不用 0 冒充均价）。
 */

import type { Bar } from '../core/types';
import { store } from '../core/store';
import { themeOf } from './theme';

export interface IntradayStyle {
  /** 昨收（分时图的中轴基准） */
  prevClose: number;
  /** 主题（不传则用当前设置） */
  theme?: 'dark' | 'light';
  /** 涨（红） */
  rise?: string;
  /** 跌（绿） */
  fall?: string;
  /** 网格线 */
  grid?: string;
  /** 文字 */
  text?: string;
  /** 均价线 */
  avg?: string;
  /** 基准线（昨收） */
  base?: string;
}

/*
 * 默认配色跟主题走。
 *
 * 之前这里是**写死的深色配色**：浅色主题下网格线（白 6%）在白底上等于没有，
 * 刻度文字 #8B97AC 只有 3.0:1，均价线 #E3A63C 只有 2.2:1 —— 整张图看不清。
 */
function defaultsFor(theme: 'dark' | 'light'): Required<Omit<IntradayStyle, 'prevClose' | 'theme'>> {
  const T = themeOf(theme);
  return {
    rise: T.up,
    fall: T.down,
    grid: T.grid,
    text: T.textSub,
    avg: theme === 'light' ? '#B45309' : '#E3A63C',
    base: T.crosshair,
  };
}

const PAD_L = 6;
const PAD_R = 54;
const PAD_T = 10;
const PAD_B = 18;

/** 分钟数 → `HH:MM`（东八区） */
function hhmm(ts: number): string {
  const d = new Date(ts + 8 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * 均价序列（累计成交额 ÷ 累计成交股数）。
 * 缺少成交额/成交量的根返回 null（不是 0）。
 */
export function intradayAvg(bars: Bar[]): (number | null)[] {
  let cumAmt = 0;
  let cumVol = 0;
  return bars.map((b) => {
    const vol = Number(b.volume);
    const amt = Number(b.amount);
    if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(amt) || amt <= 0) return null;
    cumVol += vol * 100; // 手 → 股
    cumAmt += amt;
    return cumVol > 0 ? cumAmt / cumVol : null;
  });
}

/**
 * 画当日分时图。
 * @returns 是否画出了东西（没有任何可用数据时返回 false，调用方应显示空态）
 */
export function drawIntraday(
  canvas: HTMLCanvasElement,
  bars: Bar[],
  style: IntradayStyle,
): boolean {
  const usable = bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
  if (!usable.length) return false;

  const prevClose = Number(style.prevClose);
  const base = Number.isFinite(prevClose) && prevClose > 0 ? prevClose : usable[0].close;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const theme = style.theme ?? store.get().settings.theme;
  const s = { ...defaultsFor(theme), ...style };
  const plotW = w - PAD_L - PAD_R;
  const plotH = h - PAD_T - PAD_B;
  const midY = PAD_T + plotH / 2;

  /* -------------------- 纵轴：昨收对称 -------------------- */
  let maxDev = 0;
  for (const b of usable) {
    for (const p of [b.open, b.high, b.low, b.close]) {
      if (!Number.isFinite(p) || p <= 0) continue;
      maxDev = Math.max(maxDev, Math.abs(p - base));
    }
  }
  if (!(maxDev > 0)) maxDev = base * 0.01;

  const yOf = (p: number): number => midY - ((p - base) / maxDev) * (plotH / 2);

  /* -------------------- 网格 -------------------- */
  ctx.strokeStyle = s.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(PAD_T + (plotH / 4) * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(PAD_L, y);
    ctx.lineTo(PAD_L + plotW, y);
    ctx.stroke();
  }

  /* -------------------- 昨收基准线 -------------------- */
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = s.base;
  ctx.beginPath();
  ctx.moveTo(PAD_L, Math.round(midY) + 0.5);
  ctx.lineTo(PAD_L + plotW, Math.round(midY) + 0.5);
  ctx.stroke();
  ctx.restore();

  /* -------------------- 价格线 -------------------- */
  const n = usable.length;
  const xOf = (i: number): number =>
    PAD_L + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1));

  const last = usable[n - 1].close;
  const up = last >= base;
  ctx.strokeStyle = up ? s.rise : s.fall;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  usable.forEach((b, i) => {
    const x = xOf(i);
    const y = yOf(b.close);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  /* -------------------- 均价线 -------------------- */
  const avgs = intradayAvg(usable);
  if (avgs.some((v) => v !== null)) {
    ctx.strokeStyle = s.avg;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < usable.length; i++) {
      const v = avgs[i];
      if (v === null) continue;
      const x = xOf(i);
      const y = yOf(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  /* -------------------- 右侧百分比 -------------------- */
  ctx.fillStyle = s.text;
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const devPct = (maxDev / base) * 100;
  ctx.fillText(`+${devPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + 4);
  ctx.fillText('0.00%', PAD_L + plotW + 6, midY);
  ctx.fillText(`-${devPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + plotH - 4);

  /* -------------------- 底部时间 -------------------- */
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const marks = [0, Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.5), Math.floor((n - 1) * 0.75), n - 1];
  for (const idx of marks) {
    const b = usable[idx];
    if (!b) continue;
    ctx.fillText(hhmm(b.t), xOf(idx), PAD_T + plotH + 4);
  }

  return true;
}
