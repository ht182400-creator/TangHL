/**
 * 糖葫芦 Web 版 · 布局窗格内的迷你相对轮动图
 * ------------------------------------------------------------------
 * 布局页的「相对轮动」窗格之前**永远**显示一句「相对轮动需要 Pro 会员」，
 * 与用户实际档位无关 —— Pro+ 用户同样被挡住，而且文案在说假话。
 *
 * 现在：
 *   - 无权限 → 显示按真实档位算出的锁定文案（见 core/tierGate.ts）；
 *   - 有权限 → 用与独立「相对轮动」页**同一套引擎**（market/rrg.ts）
 *     画真实四象限轮动图，不另写一套近似算法。
 *
 * 窗格空间有限，因此：
 *   - 只取成交额靠前的 6 个行业（页面上取 10 个）；
 *   - 轨迹更短（尾迹段数收敛）、字号更小；
 *   - 象限标签在空间不足时隐藏。
 */

import {
  computeRrg,
  rrgBubbleAlpha,
  rrgBubbleRadius,
  rrgFrameAt,
  rrgHeadRadius,
  rrgHeadStrokeWidth,
  rrgQuadrant,
  rrgTailWindow,
  rrgTrailSegments,
  RRG_QUAD_COLOR,
  RRG_QUAD_LABEL,
  type RrgModel,
  type RrgQuadrant,
  type RrgSeries,
} from './rrg';

/** 迷你 RRG 默认尾迹天数（帧） */
export const MINI_RRG_TRAIL_DAYS = 20;

export interface MiniRrgOptions {
  /** 是否绘制象限文字标签 */
  showLabels?: boolean;
  /**
   * 尾迹长度（交易日数）。
   * 默认 20 天：官网 live 层的默认是 5 天（`v.days ?? 5`），但窗格里空间小、
   * 头点只有 5 个时看不出「往哪走」；20 天是兼顾可读性的取值。
   * 传 0 或不传其它值时按默认处理。
   */
  trailPoints?: number;
}

/**
 * 画一张迷你 RRG。
 * @param progress 回放进度 0~1
 */
export function drawMiniRrg(
  ctx: CanvasRenderingContext2D,
  model: RrgModel,
  series: RrgSeries[],
  w: number,
  h: number,
  progress = 1,
  opts: MiniRrgOptions = {},
): void {
  if (!model || !model.trails.length) return;
  const showLabels = opts.showLabels ?? true;
  const trailDays = Math.max(1, Math.floor(opts.trailPoints ?? MINI_RRG_TRAIL_DAYS));

  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';

  const frame = rrgFrameAt(model, progress);
  const cx = model.cx;
  const cy = model.cy;

  /* ---------------------------- 象限底色 ---------------------------- */
  const quads: { q: RrgQuadrant; x: number; y: number; w: number; h: number; label: string }[] = [
    { q: 'improving', x: 0, y: 0, w: cx, h: cy, label: '改善' },
    { q: 'leading', x: cx, y: 0, w: w - cx, h: cy, label: '领先' },
    { q: 'lagging', x: 0, y: cy, w: cx, h: h - cy, label: '滞后' },
    { q: 'weakening', x: cx, y: cy, w: w - cx, h: h - cy, label: '衰退' },
  ];
  for (const q of quads) {
    if (q.w <= 0 || q.h <= 0) continue;
    const c = RRG_QUAD_COLOR[q.q];
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.07)`;
    ctx.fillRect(q.x, q.y, q.w, q.h);
    if (showLabels && q.w > 46 && q.h > 30) {
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.6)`;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x + 6, q.y + 13);
    }
  }

  /* --------------------------- 基准十字线 --------------------------- */
  ctx.strokeStyle = 'rgba(255,255,255,.28)';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText('100', cx + 4, cy - 4);

  /* ------------------------------ 轨迹 ------------------------------ */
  for (let i = 0; i < model.trails.length; i++) {
    const trail = model.trails[i];
    const segs = rrgTrailSegments(model, i, frame, trailDays);
    const c = RRG_QUAD_COLOR[trail.quad];
    for (const seg of segs) {
      if (seg.points.length < 2) continue;
      ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${seg.alpha.toFixed(3)})`;
      ctx.lineWidth = seg.width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      seg.points.forEach((p, k) => {
        if (k === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      });
      ctx.stroke();
    }
  }

  /* --------------------------- 气泡与头部 --------------------------- */
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  for (let i = 0; i < model.trails.length; i++) {
    const trail = model.trails[i];
    const raw = trail.raw;
    const win = rrgTailWindow(model, i, frame, trailDays);
    if (win.rawEnd < 0) continue;
    const weight = model.perframe[frame]?.[i] ?? 1;
    const c = RRG_QUAD_COLOR[trail.quad];
    // 气泡只画在尾迹窗口内（官网口径）：窗口外的历史点不画，避免糊成一团
    const denom = win.rawEnd - 1 - win.rawStart;
    for (let j = win.rawStart; j < win.rawEnd; j++) {
      const headRatio = denom > 0 ? (j - win.rawStart) / denom : 0;
      const wj = model.perframe[Math.min(j, model.frames - 1)]?.[i] ?? weight;
      const r = rrgBubbleRadius(wj, headRatio);
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${rrgBubbleAlpha(headRatio).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(raw[j][0], raw[j][1], r, 0, Math.PI * 2);
      ctx.fill();
    }
    // 头部标记
    const head = raw[win.rawEnd];
    if (!head) continue;
    const hr = rrgHeadRadius(weight);
    ctx.beginPath();
    ctx.arc(head[0], head[1], hr, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.92)';
    ctx.lineWidth = rrgHeadStrokeWidth(hr);
    ctx.stroke();
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.9)`;
    ctx.fill();
    // 名称：空间不足时只给头部附近的强信号行业留字
    const name = trail.name;
    const showName = w > 220 || Math.abs((series[i]?.r[Math.min(frame, (series[i]?.r.length ?? 1) - 1)] ?? 100) - 100) > 3;
    if (showName) {
      ctx.fillStyle = '#EEF1F5';
      ctx.fillText(name, head[0] + hr + 3, head[1] + 3);
    }
  }
}

/** 当前帧各行业所处象限（供窗格侧栏使用） */
export function miniQuadrants(model: RrgModel, series: RrgSeries[], frame: number): Map<string, RrgQuadrant> {
  const out = new Map<string, RrgQuadrant>();
  for (let i = 0; i < model.trails.length; i++) {
    const s = series[i];
    if (!s) continue;
    const idx = Math.min(frame, s.r.length - 1);
    const r = s.r[idx];
    const m = s.m[idx];
    if (!Number.isFinite(r) || !Number.isFinite(m)) continue;
    out.set(model.trails[i].code, rrgQuadrant(r, m));
  }
  return out;
}

export { RRG_QUAD_LABEL };
