/**
 * RRG 轨迹分析统计引擎
 * ------------------------------------------------------------------
 * 相对轮动页只画「当前帧的散点 + 尾迹」，用户看不到 250 帧里每个行业
 * 到底经历了什么：什么时候进入领先、跨了几次象限、强度是持续还是衰减。
 * 本模块把 RrgModel / RrgSeries 聚合成可排序的统计表与「时间 × 行业 × 象限」
 * 矩阵，供新的「轮动轨迹分析」页使用。
 *
 * 纯函数、无 DOM 依赖，便于 selftest 直接验证边界条件。
 */

import { rrgQuadrant, type RrgModel, type RrgQuadrant, type RrgSeries } from './rrg';

/** 四象限固定展示顺序（统计表列序、图例顺序共用） */
export const ANALYTICS_QUAD_ORDER: RrgQuadrant[] = ['leading', 'improving', 'lagging', 'weakening'];

/** 强度基准：RS 与 Momentum 的中轴都是 100 */
const AXIS_BASE = 100;
/** 最近变化的默认回看帧数 */
const DEFAULT_RECENT_WINDOW = 5;
/** 热力矩阵默认列数：250 帧压成 60 列，手机端也不用横向滚动 */
const DEFAULT_MATRIX_COLS = 60;
/** 矩阵最小列数 */
const MIN_MATRIX_COLS = 2;

/** 单个行业的全程统计 */
export interface RrgIndustryStat {
  code: string;
  name: string;
  /** 当前帧下标（0-based） */
  frame: number;
  /** 当前 RS-Ratio */
  r: number;
  /** 当前 RS-Momentum */
  m: number;
  /** 当前象限 */
  quad: RrgQuadrant;
  /** 当前强度 = 到 (100,100) 的欧氏距离 */
  intensity: number;
  /** 全程平均强度 */
  avgIntensity: number;
  /** 全程最大强度 */
  maxIntensity: number;
  /** 轨迹累计长度（RS / Momentum 单位） */
  pathLength: number;
  /** 相对首帧的净位移 [ΔRS, ΔMomentum] */
  netMove: [number, number];
  /** 跨象限次数（相邻帧象限不同计一次） */
  crossCount: number;
  /** 各象限停留帧数 */
  dwell: Record<RrgQuadrant, number>;
  /** 最近 N 帧的 RS 变化量 */
  recentDelta: number;
  /** 当前帧气泡权重（1..12） */
  weight: number;
}

/** 热力矩阵的一个格子 */
export interface RrgQuadCell {
  /** 该列代表的实际帧下标 */
  frame: number;
  quad: RrgQuadrant;
  r: number;
  m: number;
  /** 该帧的气泡权重，用于透明度 */
  weight: number;
}

/** 时间 × 行业 × 象限矩阵 */
export interface RrgQuadMatrix {
  codes: string[];
  names: string[];
  /** cells[行业下标][列下标] */
  cells: RrgQuadCell[][];
  /** 每列覆盖的帧区间 [起, 止] */
  colFrames: [number, number][];
}

/** 安全数值：非有限值统一当作中轴 100，避免 NaN 污染整行统计 */
function safeAxis(v: number): number {
  return Number.isFinite(v) ? v : AXIS_BASE;
}

/**
 * 计算强度：当前点到 (100,100) 的欧氏距离。
 * @param r RS-Ratio
 * @param m RS-Momentum
 */
export function rrgIntensity(r: number, m: number): number {
  const rv = safeAxis(r) - AXIS_BASE;
  const mv = safeAxis(m) - AXIS_BASE;
  return Math.hypot(rv, mv);
}

/**
 * 聚合每个行业到当前帧的统计参数。
 * @param model RRG 模型（提供帧数、逐帧权重）
 * @param series 原始序列（RS / Momentum 原值，不能从像素坐标反推象限）
 * @param frame 当前帧下标
 * @param recentWindow 最近变化回看帧数，默认 5
 */
export function computeRrgStats(
  model: RrgModel,
  series: RrgSeries[],
  frame: number,
  recentWindow: number = DEFAULT_RECENT_WINDOW,
): RrgIndustryStat[] {
  try {
    const win = Number.isFinite(recentWindow) && recentWindow > 0 ? Math.floor(recentWindow) : DEFAULT_RECENT_WINDOW;
    const maxFrame = Math.max(0, model.frames - 1);
    const f = Math.min(maxFrame, Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0)));

    return series.map((s, i) => {
      const len = Math.min(s.r.length, s.m.length, model.frames);
      const idx = Math.min(f, Math.max(0, len - 1));
      const dwell: Record<RrgQuadrant, number> = { leading: 0, improving: 0, lagging: 0, weakening: 0 };

      let pathLength = 0;
      let intensitySum = 0;
      let maxIntensity = 0;
      let crossCount = 0;
      let prevQuad: RrgQuadrant | null = null;
      const firstR = safeAxis(s.r[0]);
      const firstM = safeAxis(s.m[0]);

      for (let j = 0; j < len && j <= idx; j++) {
        const r = safeAxis(s.r[j]);
        const m = safeAxis(s.m[j]);
        const intensity = rrgIntensity(r, m);
        intensitySum += intensity;
        if (intensity > maxIntensity) maxIntensity = intensity;

        if (j > 0) {
          const pr = safeAxis(s.r[j - 1]);
          const pm = safeAxis(s.m[j - 1]);
          pathLength += Math.hypot(r - pr, m - pm);
        }

        const quad = rrgQuadrant(r, m);
        dwell[quad]++;
        if (prevQuad !== null && prevQuad !== quad) crossCount++;
        prevQuad = quad;
      }

      const counted = idx + 1;
      const r = safeAxis(s.r[idx]);
      const m = safeAxis(s.m[idx]);
      const back = Math.max(0, idx - win);
      return {
        code: s.code,
        name: s.name,
        frame: idx,
        r,
        m,
        quad: rrgQuadrant(r, m),
        intensity: rrgIntensity(r, m),
        avgIntensity: counted > 0 ? intensitySum / counted : 0,
        maxIntensity,
        pathLength,
        netMove: [r - firstR, m - firstM],
        crossCount,
        dwell,
        recentDelta: r - safeAxis(s.r[back]),
        weight: model.perframe[f]?.[i] ?? 1,
      };
    });
  } catch (e) {
    console.error('[rrgAnalytics] computeRrgStats 异常', e);
    return [];
  }
}

/**
 * 构建「时间 × 行业 × 象限」矩阵。
 * 250 帧直接铺开会超出屏幕，因此按 cols 把 [0, endFrame] 等分，
 * 每列取区间末帧作为代表（末帧比均值更贴近用户看到的「那一刻」）。
 *
 * @param series 原始序列
 * @param endFrame 当前帧下标
 * @param cols 目标列数
 * @param weights 逐帧权重（可选，来自 model.perframe）
 */
export function buildQuadMatrix(
  series: RrgSeries[],
  endFrame: number,
  cols: number,
  weights?: number[][],
): RrgQuadMatrix {
  const colCount = Math.max(MIN_MATRIX_COLS, Math.floor(Number.isFinite(cols) ? cols : DEFAULT_MATRIX_COLS));
  const last = Math.max(0, Math.floor(Number.isFinite(endFrame) ? endFrame : 0));
  const colFrames: [number, number][] = [];

  for (let c = 0; c < colCount; c++) {
    const from = Math.floor((last + 1) * c / colCount);
    const to = Math.max(from, Math.floor((last + 1) * (c + 1) / colCount) - 1);
    colFrames.push([from, Math.min(last, to)]);
  }

  const cells = series.map((s, i) =>
    colFrames.map(([, to]) => {
      const idx = Math.min(to, Math.max(0, s.r.length - 1, s.m.length - 1));
      const safeIdx = Math.min(idx, s.r.length - 1, s.m.length - 1);
      const r = safeAxis(s.r[safeIdx] ?? AXIS_BASE);
      const m = safeAxis(s.m[safeIdx] ?? AXIS_BASE);
      return {
        frame: to,
        quad: rrgQuadrant(r, m),
        r,
        m,
        weight: weights?.[to]?.[i] ?? 1,
      };
    }),
  );

  return {
    codes: series.map((s) => s.code),
    names: series.map((s) => s.name),
    cells,
    colFrames,
  };
}
