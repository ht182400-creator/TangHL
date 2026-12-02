/**
 * 当日分时图（日K详情弹窗内）
 * ------------------------------------------------------------------
 * 个股详情页「双击历史日K某根 → 日K详情」里的分时走势图。
 *
 * 之前这张图只有价格线 + 均价线 + 昨收对称轴，用户反馈「还是没有改」。
 * 现在补齐 deepthink 那种可探索分时图的关键要素：
 *   1. 下方成交量柱；
 *   2. 上下边界取当日真实最高/最低（并把昨收纳入边界），不再强制对称；
 *   3. 鼠标悬停十字线 + 时间/价格/均价/成交量读数；
 *   4. 图内标注「价格 / 均价 / 成交量」。
 *
 * 口径：
 *   - 价格线取每根分钟 K 的收盘价；
 *   - 均价线 = 累计成交额 ÷ 累计成交股数（成交量单位是「手」，要 ×100）；
 *   - 成交额或成交量缺失时均价线不可算，如实不画（不用 0 冒充均价）。
 */

import type { Bar } from '../core/types';
import { store } from '../core/store';
import { themeOf } from './theme';

/** 成交量区域占绘图区高度的比例 */
const VOLUME_AREA_RATIO = 0.26;
/** 悬浮提示相对鼠标的横向偏移 */
const TOOLTIP_OFFSET_X = 10;
/** 悬浮提示相对鼠标的纵向偏移 */
const TOOLTIP_OFFSET_Y = 36;
/** 悬浮提示预留宽度 */
const TOOLTIP_RESERVE_W = 180;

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
  /** 当前悬浮的分钟索引；由 attachIntradayHover 管理 */
  hoverIndex?: number | null;
}

/*
 * 默认配色跟主题走。
 * 之前这里是写死的深色配色：浅色主题下网格线（白 6%）在白底上等于没有，
 * 刻度文字 #8B97AC 只有 3.0:1，均价线 #E3A63C 只有 2.2:1 —— 整张图看不清。
 */
function defaultsFor(theme: 'dark' | 'light'): Required<Omit<IntradayStyle, 'prevClose' | 'theme' | 'hoverIndex'>> {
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
 * 分时图纵轴边界。
 * 昨收始终纳入边界，保证基准线可见；其余取分钟高低价的真实极值。
 */
export function intradayBounds(bars: Bar[], base: number): { hi: number; lo: number } {
  let hi = base;
  let lo = base;
  for (const b of bars) {
    for (const p of [b.open, b.high, b.low, b.close]) {
      if (!Number.isFinite(p) || p <= 0) continue;
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
  }
  if (!(hi > lo)) {
    hi = base * 1.01;
    lo = base * 0.99;
  }
  return { hi, lo };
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
  const priceH = plotH * (1 - VOLUME_AREA_RATIO);
  const volH = plotH - priceH;

  /* -------------------- 纵轴：真实高低边界 -------------------- */
  const { hi, lo } = intradayBounds(usable, base);
  const yOf = (p: number): number => PAD_T + ((hi - p) / (hi - lo)) * priceH;
  const baseY = yOf(base);

  /* -------------------- 网格 -------------------- */
  ctx.strokeStyle = s.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(PAD_T + (priceH / 4) * i) + 0.5;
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
  ctx.moveTo(PAD_L, Math.round(baseY) + 0.5);
  ctx.lineTo(PAD_L + plotW, Math.round(baseY) + 0.5);
  ctx.stroke();
  ctx.restore();

  const n = usable.length;
  const xOf = (i: number): number =>
    PAD_L + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1));

  /* -------------------- 成交量柱 -------------------- */
  let volMax = 0;
  for (const b of usable) volMax = Math.max(volMax, Number(b.volume) || 0);
  if (volMax > 0) {
    const bw = Math.max(1, plotW / n - 1);
    for (let i = 0; i < n; i++) {
      const b = usable[i];
      const v = Number(b.volume) || 0;
      if (!(v > 0)) continue;
      const bh = (v / volMax) * volH;
      ctx.fillStyle = b.close >= b.open ? s.rise : s.fall;
      ctx.globalAlpha = 0.32;
      ctx.fillRect(xOf(i) - bw / 2, PAD_T + priceH + volH - bh, bw, bh);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = s.text;
    ctx.font = '9px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('成交量', PAD_L + 2, PAD_T + priceH + 2);
  }

  /* -------------------- 价格线 -------------------- */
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

  /* -------------------- 悬浮十字线 -------------------- */
  const hover = style.hoverIndex;
  if (hover !== null && hover !== undefined && hover >= 0 && hover < n) {
    const hx = xOf(hover);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = s.base;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(hx) + 0.5, PAD_T);
    ctx.lineTo(Math.round(hx) + 0.5, PAD_T + plotH);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = up ? s.rise : s.fall;
    ctx.beginPath();
    ctx.arc(hx, yOf(usable[hover].close), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  /* -------------------- 右侧百分比（真实上下边界） -------------------- */
  ctx.fillStyle = s.text;
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const topPct = ((hi - base) / base) * 100;
  const bottomPct = ((lo - base) / base) * 100;
  ctx.fillText(`${topPct >= 0 ? '+' : ''}${topPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + 4);
  ctx.fillText('0.00%', PAD_L + plotW + 6, Math.min(PAD_T + priceH - 4, Math.max(PAD_T + 4, baseY)));
  ctx.fillText(`${bottomPct >= 0 ? '+' : ''}${bottomPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + priceH - 4);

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

/**
 * 给分时图挂上悬浮读数。
 * 返回一个清理函数；弹窗关闭时调用即可移除监听。
 */
export function attachIntradayHover(
  canvas: HTMLCanvasElement,
  bars: Bar[],
  style: IntradayStyle,
  tooltip: HTMLElement,
): () => void {
  const usable = bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const avgs = intradayAvg(usable);

  const onMove = (e: MouseEvent): void => {
    try {
      if (!usable.length) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = rect.width - PAD_L - PAD_R;
      const ratio = plotW > 0 ? (x - PAD_L) / plotW : 0;
      const idx = Math.max(0, Math.min(usable.length - 1, Math.round(ratio * (usable.length - 1))));
      drawIntraday(canvas, bars, { ...style, hoverIndex: idx });
      const b = usable[idx];
      const avg = avgs[idx];
      tooltip.textContent =
        `${hhmm(b.t)}　价格 ${b.close.toFixed(2)}\n` +
        `均价 ${avg === null ? '—' : avg.toFixed(2)}　成交量 ${Number(b.volume || 0).toLocaleString('zh-CN')} 手`;
      tooltip.style.display = 'block';
      tooltip.style.left = `${Math.max(0, Math.min(x + TOOLTIP_OFFSET_X, rect.width - TOOLTIP_RESERVE_W))}px`;
      tooltip.style.top = `${Math.max(0, e.clientY - rect.top - TOOLTIP_OFFSET_Y)}px`;
    } catch (err) {
      console.error('[intraday] 悬浮读数异常', err);
    }
  };

  const onLeave = (): void => {
    try {
      tooltip.style.display = 'none';
      drawIntraday(canvas, bars, { ...style, hoverIndex: null });
    } catch (err) {
      console.error('[intraday] 清除悬浮读数异常', err);
    }
  };

  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', onLeave);
  return () => {
    canvas.removeEventListener('mousemove', onMove);
    canvas.removeEventListener('mouseleave', onLeave);
  };
}
