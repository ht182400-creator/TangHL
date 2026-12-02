/**
 * RRG 伪 3D 轨迹场景（Canvas 2D 透视投影，零第三方依赖）
 * ------------------------------------------------------------------
 * 三个维度：x = RS-Ratio、y = RS-Momentum、z = 时间帧。
 * 颜色 = 象限，节点大小 = 逐帧权重，当前帧高亮。
 *
 * 之所以不用 Three.js：本场景只有几千个点，Canvas 2D 完全够用；
 * 不引入 WebGL 依赖就能和现有 RRG 页共用主题、回放定时器与命中测试。
 */

import { withAlpha, type ChartTheme } from '../chart/theme';
import { rrgQuadrant, type RrgModel, type RrgQuadrant, type RrgSeries } from './rrg';

/** 透视焦距（越大透视越弱，画面越接近等距投影） */
const FOCAL = 6;
/** z 轴深度相对 xy 的缩放：拉长时间轴，避免线条挤成一束 */
const DEPTH_SCALE = 1.5;
/** 画面内容占画布的比例 */
const VIEW_FILL = 0.7;
/** 时间网格每 N 帧一条线 */
const GRID_STEP = 50;
/** 每帧平滑点数量（catmullRom 固定插 9 段） */
const SMOOTH_PER_FRAME = 9;
/** 轨迹采样步长（帧）：逐帧跳动的数据每 3 帧取一点，避免 3D 里糊成毛刺 */
const SAMPLE_STEP = 3;
/** 近期高亮窗口（帧） */
const RECENT_WINDOW = 30;
/** 默认视角：偏侧视，让时间轴横向展开 */
const DEFAULT_YAW = -0.85;
const DEFAULT_PITCH = 0.3;
const DEFAULT_ZOOM = 1;
/** 缩放范围 */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
/** 投影点 */
interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  scale: number;
}

/** 场景句柄 */
export interface RrgScene3dHandle {
  /** 绘制指定帧；selected 为高亮的行业下标（-1 表示无） */
  draw(frame: number, selected: number): void;
  /** 当前视角参数 */
  view(): { yaw: number; pitch: number; zoom: number };
  /** 设置视角参数 */
  setView(yaw: number, pitch: number, zoom: number): void;
  /** 恢复默认视角 */
  resetView(): void;
  /** 当前帧各行业的屏幕坐标，用于 hover 命中测试 */
  heads(): { i: number; name: string; x: number; y: number; quad: RrgQuadrant; r: number; m: number }[];
  destroy(): void;
}

/**
 * 创建伪 3D 场景。
 * @param canvas 画布（尺寸由调用方按 DPR 设置）
 * @param model RRG 模型
 * @param series 原始序列（象限用原值判定）
 * @param theme 图表主题
 */
export function createRrgScene3d(
  canvas: HTMLCanvasElement,
  model: RrgModel,
  series: RrgSeries[],
  theme: ChartTheme,
): RrgScene3dHandle {
  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let zoom = DEFAULT_ZOOM;
  let headPoints: { i: number; name: string; x: number; y: number; quad: RrgQuadrant; r: number; m: number }[] = [];

  /** 把模型像素坐标 + 帧位置投影到屏幕 */
  function project(px: number, py: number, t: number, w: number, h: number): ProjectedPoint {
    const nx = (px / Math.max(1, model.chartW) - 0.5) * 2;
    const ny = (py / Math.max(1, model.bodyH) - 0.5) * 2;
    const nz = (t - 0.5) * 2 * DEPTH_SCALE;

    const sx = nx * zoom;
    const sy = ny * zoom;
    const sz = nz * zoom;

    // 绕 Y 轴（水平旋转）
    const x1 = sx * Math.cos(yaw) + sz * Math.sin(yaw);
    const z1 = -sx * Math.sin(yaw) + sz * Math.cos(yaw);
    // 绕 X 轴（俯仰）
    const y2 = sy * Math.cos(pitch) - z1 * Math.sin(pitch);
    const z2 = sy * Math.sin(pitch) + z1 * Math.cos(pitch);

    const scale = FOCAL / Math.max(0.5, FOCAL + z2);
    return {
      x: w / 2 + x1 * scale * (w / 2) * VIEW_FILL,
      y: h / 2 + y2 * scale * (h / 2) * VIEW_FILL,
      z: z2,
      scale,
    };
  }

  /** 画 z = 常数的时间切片网格，帮助读出「哪一帧在前、哪一帧在后」 */
  function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number, endT: number): void {
    const corners: [number, number][] = [
      [0, 0],
      [model.chartW, 0],
      [model.chartW, model.bodyH],
      [0, model.bodyH],
    ];
    ctx.lineWidth = 1;
    for (let f = 0; f <= Math.floor(endT * (model.frames - 1)); f += GRID_STEP) {
      const t = f / Math.max(1, model.frames - 1);
      const pts = corners.map(([px, py]) => project(px, py, t, w, h));
      ctx.strokeStyle = withAlpha(theme.grid, f === 0 ? 1 : 0.6);
      ctx.beginPath();
      pts.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      if (pts.length) {
        ctx.fillStyle = theme.textSub;
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(`F${f + 1}`, pts[0].x + 3, pts[0].y - 3);
      }
    }
    // 四条沿时间方向延伸的纵线
    for (const [px, py] of corners) {
      const a = project(px, py, 0, w, h);
      const b = project(px, py, endT, w, h);
      ctx.strokeStyle = withAlpha(theme.axis, 0.8);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  /**
   * 绘制指定帧。
   * 采用画家算法：先把每条轨迹按遮罩深度排序，再远到近绘制，避免后景压前景。
   */
  function draw(frame: number, selected: number): void {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, w, h);

    const f = Math.min(model.frames - 1, Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0)));
    const endT = f / Math.max(1, model.frames - 1);
    drawGrid(ctx, w, h, endT);

    headPoints = [];
    type Line = { pts: ProjectedPoint[]; recent: ProjectedPoint[]; depth: number; color: string; i: number };
    const lines: Line[] = [];

    for (let i = 0; i < series.length; i++) {
      const trail = model.trails[i];
      const raw = trail.raw;
      const smooth = trail.smooth;
      const s = series[i];
      if (!raw.length) continue;
      const lastRaw = Math.min(f, raw.length - 1);
      const pts: ProjectedPoint[] = [];
      for (let j = 0; j <= lastRaw; j += SAMPLE_STEP) {
        // 用 Catmull-Rom 平滑点代替原始点：250 帧原值逐帧跳动，直接连线会糊成锯齿
        const si = Math.min(smooth.length - 1, j * SMOOTH_PER_FRAME);
        const [px, py] = smooth[si] ?? raw[j];
        pts.push(project(px, py, j / Math.max(1, model.frames - 1), w, h));
      }
      if (pts.length && (pts.length - 1) * SAMPLE_STEP < lastRaw) {
        const si = Math.min(smooth.length - 1, lastRaw * SMOOTH_PER_FRAME);
        const [px, py] = smooth[si] ?? raw[lastRaw];
        pts.push(project(px, py, endT, w, h));
      }
      if (!pts.length) continue;

      const quad = rrgQuadrant(s.r[lastRaw] ?? 100, s.m[lastRaw] ?? 100);
      const depth = pts.reduce((sum, p) => sum + p.z, 0) / pts.length;
      lines.push({
        pts,
        recent: pts.slice(Math.max(0, pts.length - RECENT_WINDOW - 1)),
        depth,
        color: theme.quad[quad],
        i,
      });
    }

    // 远的先画（z 小 = 远）；完整轨迹压暗，近期窗口高亮，避免 250 帧叠成乱麻
    lines.sort((a, b) => a.depth - b.depth);
    for (const line of lines) {
      if (line.pts.length < 2) continue;
      const dim = selected !== -1 && selected !== line.i;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = withAlpha(line.color, dim ? 0.04 : 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      line.pts.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      if (line.recent.length > 1) {
        ctx.strokeStyle = withAlpha(line.color, dim ? 0.12 : 0.95);
        ctx.lineWidth = selected === line.i ? 2.6 : 1.7;
        ctx.beginPath();
        line.recent.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
    }

    // 当前帧节点：最后画，保证不被轨迹盖住
    for (let i = 0; i < series.length; i++) {
      const trail = model.trails[i];
      const s = series[i];
      const lastRaw = Math.min(f, trail.raw.length - 1);
      if (lastRaw < 0) continue;
      const p = project(trail.raw[lastRaw][0], trail.raw[lastRaw][1], endT, w, h);
      const quad = rrgQuadrant(s.r[lastRaw] ?? 100, s.m[lastRaw] ?? 100);
      const weight = model.perframe[f]?.[i] ?? 1;
      const radius = Math.max(2.5, Math.min(9, weight * 0.5)) * p.scale;
      const dim = selected !== -1 && selected !== i;

      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(theme.quad[quad], dim ? 0.2 : 0.95);
      ctx.fill();
      if (selected === i) {
        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // 标签只给头部行业和选中行业，并按序号上下错开，避免十个名字叠成一团
      if (!dim && (selected === i || weight >= 6)) {
        ctx.fillStyle = theme.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(s.name, p.x + radius + 4, p.y + 3 + ((i % 3) - 1) * 12);
      }
      headPoints.push({ i, name: s.name, x: p.x, y: p.y, quad, r: s.r[lastRaw], m: s.m[lastRaw] });
    }
  }

  return {
    draw,
    view: () => ({ yaw, pitch, zoom }),
    setView(nextYaw, nextPitch, nextZoom): void {
      yaw = Number.isFinite(nextYaw) ? nextYaw : DEFAULT_YAW;
      pitch = Math.max(-1.4, Math.min(1.4, Number.isFinite(nextPitch) ? nextPitch : DEFAULT_PITCH));
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(nextZoom) ? nextZoom : DEFAULT_ZOOM));
    },
    resetView(): void {
      yaw = DEFAULT_YAW;
      pitch = DEFAULT_PITCH;
      zoom = DEFAULT_ZOOM;
    },
    heads: () => headPoints.slice(),
    destroy(): void {
      headPoints = [];
    },
  };
}
