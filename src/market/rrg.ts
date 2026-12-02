/**
 * 糖葫芦 Web 版 · 相对轮动 RRG 引擎
 * ------------------------------------------------------------------
 * 与官网原版 `rrg_engine.js` 1:1 对齐：
 *  - 原版 **不从价格序列计算** RS-Ratio / RS-Momentum，而是接收上游已算好的
 *    `r[]`（RS-Ratio，基准 = 100）与 `m[]`（RS-Momentum）序列；
 *  - 本模块负责：坐标归一化 → 象限划分 → 排名打分 → 轨迹平滑 → 回放参数。
 *
 * 官网缺失的能力（本模块自研补齐）：`computeRsFromPrices()` 从价格序列
 * 自行推算 RS-Ratio / RS-Momentum，公式见该函数注释。
 */

import type { Bar } from '../core/types';

/* ============================ 类型定义 ============================ */

/** 排名打分模式 */
export type RrgRankingMode = 'composite' | 'uniform' | 'pctChg' | 'amplitude' | 'amount';

/** RRG 象限 */
export type RrgQuadrant = 'leading' | 'weakening' | 'lagging' | 'improving';

/** 单个标的的 RRG 输入序列 */
export interface RrgSeries {
  code: string;
  name: string;
  /** RS-Ratio 序列（基准 100） */
  r: number[];
  /** RS-Momentum 序列（基准 100） */
  m: number[];
  /** 涨跌幅 %（用于累计涨幅打分） */
  pct?: number[];
  /** 成交额（元，用于成交额加权） */
  amt?: number[];
  /** 振幅 %（近 5 日平均） */
  amplitude?: number[];
  /** 成交量（备用） */
  vol?: number[];
}

/** 单个标的的 RRG 轨迹 */
export interface RrgTrail {
  code: string;
  name: string;
  /** 原始（未平滑）坐标点 */
  raw: [number, number][];
  /** Catmull-Rom 平滑后的坐标点 */
  smooth: [number, number][];
  /** 末点所在象限 */
  quad: RrgQuadrant;
}

/** RRG 模型（坐标系 + 轨迹 + 逐帧权重） */
export interface RrgModel {
  rMin: number;
  rMax: number;
  mMin: number;
  mMax: number;
  /** RS-Ratio 半幅 */
  g: number;
  /** RS-Momentum 半幅 */
  o: number;
  /** 坐标原点（100,100）在画布中的位置 */
  cx: number;
  cy: number;
  /** 帧数（时间轴长度） */
  frames: number;
  trails: RrgTrail[];
  /** 逐帧逐标的的气泡权重（半径 1..12） */
  perframe: number[][];
  chartW: number;
  bodyH: number;
}

/* ============================ 常量 ============================ */

/** 象限中文名 */
export const RRG_QUAD_LABEL: Record<RrgQuadrant, string> = {
  leading: '领先',
  improving: '改善',
  lagging: '滞后',
  weakening: '衰退',
};

/** 象限配色（RGB） */
export const RRG_QUAD_COLOR: Record<RrgQuadrant, [number, number, number]> = {
  leading: [255, 0, 0],
  improving: [0, 255, 0],
  lagging: [204, 51, 255],
  weakening: [51, 153, 255],
};

/** 回放速度档 */
export const RRG_SPEED_STEPS: number[] = [0.5, 1, 2, 4];

/** 尾迹分段数 */
export const RRG_TRAIL_SEGMENTS = 8;

/** 排名打分：权重指数衰减半衰期（天） */
const RANK_DECAY = 5;

/** 排名打分：振幅回看窗口（天） */
const RANK_AMP_WINDOW = 5;

/* ============================ 工具 ============================ */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** logistic：sig(z) = 1 / (1 + exp(-1.5 * z)) */
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-1.5 * z));
}

/** 帧内 z-score（总体标准差；方差为 0 时返回 0） */
function zscore(values: number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  let sum = 0;
  for (const v of values) sum += isFinite(v) ? v : 0;
  const mean = sum / n;
  let varSum = 0;
  for (const v of values) {
    const d = (isFinite(v) ? v : 0) - mean;
    varSum += d * d;
  }
  const sd = Math.sqrt(varSum / n);
  if (!(sd > 0)) return values.map(() => 0);
  return values.map((v) => ((isFinite(v) ? v : 0) - mean) / sd);
}

/* ============================ 象限 ============================ */

/**
 * 象限判定：ratio >= 100 且 mom >= 100 → 领先；
 * ratio >= 100 且 mom < 100  → 衰退；
 * ratio < 100  且 mom >= 100 → 改善；
 * ratio < 100  且 mom < 100  → 滞后。
 */
export function rrgQuadrant(ratio: number, mom: number): RrgQuadrant {
  if (ratio >= 100) return mom >= 100 ? 'leading' : 'weakening';
  return mom >= 100 ? 'improving' : 'lagging';
}

/* ============================ 轨迹平滑 ============================ */

function crPoint(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  u: number,
): [number, number] {
  const u2 = u * u;
  const u3 = u2 * u;
  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * u +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
  const y =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * u +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
  return [x, y];
}

/**
 * Catmull-Rom 样条平滑（与官网原版一致）。
 * 首尾各复制一个端点；每段插 9 个点（步长 1/9，段末点由下一段的首点补齐）；
 * 最后一段步长取 9/8 补偿（1/9 * 9/8 = 1/8），保证终点精确落在输入的最后一个点上。
 * 结果长度 = (输入点数 - 1) * 9，首尾与输入完全一致。
 */
export function catmullRom(points: [number, number][]): [number, number][] {
  const n = points.length;
  if (n === 0) return [];
  if (n === 1) return [[points[0][0], points[0][1]]];

  // 端点复制：p0..p(n+1)
  const p: [number, number][] = [
    [points[0][0], points[0][1]],
    ...points.map((q) => [q[0], q[1]] as [number, number]),
    [points[n - 1][0], points[n - 1][1]],
  ];

  const out: [number, number][] = [];
  const segs = n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = p[i];
    const p1 = p[i + 1];
    const p2 = p[i + 2];
    const p3 = p[i + 3];
    const isLast = i === segs - 1;
    // 最后一段步长取 9/8 补偿
    const uStep = isLast ? (1 / 9) * (9 / 8) : 1 / 9;
    for (let j = 0; j < 9; j++) {
      out.push(crPoint(p0, p1, p2, p3, j * uStep));
    }
  }
  return out;
}

/* ============================ 排名打分 ============================ */

/** 累计涨幅 %：E = Π(1 + pct[p]/100) - 1 */
function cumulativeGain(s: RrgSeries, frame: number): number {
  const pct = s.pct;
  if (!pct || !pct.length) return 0;
  let e = 1;
  const last = Math.min(frame, pct.length - 1);
  for (let p = 0; p <= last; p++) {
    const v = pct[p];
    if (!isFinite(v)) continue;
    e *= 1 + v / 100;
  }
  return (e - 1) * 100;
}

/** 成交额加权均值：权重 w = 0.5^((f - p) / 5) */
function amountWeighted(s: RrgSeries, frame: number): number {
  const pct = s.pct;
  const amt = s.amt;
  const last = pct ? Math.min(frame, pct.length - 1) : frame;
  const useAmt = !!amt && amt.length > 0;
  let num = 0;
  let den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame - p) / RANK_DECAY);
    const pv = pct && p < pct.length && isFinite(pct[p]) ? pct[p] : 0;
    if (useAmt) {
      const a = p < amt.length && isFinite(amt[p]) ? amt[p] : 0;
      num += pv * a * w;
      den += a * w;
    } else {
      num += pv * w;
      den += w;
    }
  }
  if (den > 0) return num / den;
  // 成交额缺失或全为 0 → 退化为纯时间衰减权重
  num = 0;
  den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame - p) / RANK_DECAY);
    const pv = pct && p < pct.length && isFinite(pct[p]) ? pct[p] : 0;
    num += pv * w;
    den += w;
  }
  return den > 0 ? num / den : 0;
}

/** 近 5 日平均振幅 %（无 amplitude 时退化为 |pct| 均值，再退化为成交量均值） */
function avgAmplitude(s: RrgSeries, frame: number): number {
  const start = Math.max(0, frame - RANK_AMP_WINDOW + 1);
  const pick = (arr?: number[]): number[] => {
    if (!arr || !arr.length) return [];
    const out: number[] = [];
    for (let p = start; p <= frame; p++) {
      if (p < arr.length && isFinite(arr[p])) out.push(arr[p]);
    }
    return out;
  };
  let vals = pick(s.amplitude);
  if (!vals.length && s.pct) {
    vals = [];
    for (let p = start; p <= frame; p++) {
      if (p < s.pct.length && isFinite(s.pct[p])) vals.push(Math.abs(s.pct[p]));
    }
  }
  if (!vals.length) vals = pick(s.vol);
  if (!vals.length) return 0;
  let sum = 0;
  for (const v of vals) sum += v;
  return sum / vals.length;
}

/**
 * 逐帧排名打分。
 *
 * 每一帧 f 对每个标的计算三个量，再在 **同一帧的全部标的** 中做 z-score + sigmoid：
 *   - E：累计涨幅 %（Π(1+pct/100)-1）
 *   - x：成交额加权均值（权重 w = 0.5^((f-p)/5)）
 *   - A：近 5 日平均振幅
 *   记 zE / zx / zA 为对应的帧内 z-score，P = sig(zE)（归一化后的累计涨幅项）。
 *
 * 综合分 M 与气泡半径：
 *   composite : M = zE*0.4 + P*0.3 + zx*0.3
 *   uniform   : M = 0.5
 *   pctChg    : M = sig(zE)
 *   amplitude : M = sig(zA)
 *   amount    : M = sig(zx)
 *   半径 R = clamp(1 + 11 * M, 1, 12)，perframe 存储取整后的 R（1..12）。
 */
export function rankFrames(series: RrgSeries[], frames: number, mode: RrgRankingMode): number[][] {
  const out: number[][] = [];
  const total = Math.max(0, Math.floor(frames));
  for (let f = 0; f < total; f++) {
    const eRaw: number[] = [];
    const xRaw: number[] = [];
    const aRaw: number[] = [];
    for (const s of series) {
      eRaw.push(cumulativeGain(s, f));
      xRaw.push(amountWeighted(s, f));
      aRaw.push(avgAmplitude(s, f));
    }
    const zE = zscore(eRaw);
    const zx = zscore(xRaw);
    const zA = zscore(aRaw);
    const row: number[] = [];
    for (let i = 0; i < series.length; i++) {
      let score: number;
      switch (mode) {
        case 'uniform':
          score = 0.5;
          break;
        case 'pctChg':
          score = sigmoid(zE[i]);
          break;
        case 'amplitude':
          score = sigmoid(zA[i]);
          break;
        case 'amount':
          score = sigmoid(zx[i]);
          break;
        case 'composite':
        default:
          score = 0.4 * zE[i] + 0.3 * sigmoid(zE[i]) + 0.3 * zx[i];
          break;
      }
      row.push(clamp(Math.round(1 + 11 * score), 1, 12));
    }
    out.push(row);
  }
  return out;
}

/* ============================ 尺度对齐 ============================ */

/**
 * RS-Ratio / RS-Momentum 尺度对齐
 * ------------------------------------------------------------------
 * 官网引擎的坐标归一化含一条**等比锁定**：`g/o = chartW/bodyH`（g = RS 半幅，
 * o = 动量半幅），两轴必须同量纲，否则其中一轴会被压成一条窄带。
 *
 * 官网演示数据 `demo_data/rrg_snapshot.js` 的实测值域为
 *   R ∈ [96.4, 106.3]、M ∈ [95.6, 106.1]（同为 ±5 量级）。
 * 而本项目自研的 RS 序列（`computeRsFromPrices`）里，RS-Ratio 是「相对基准
 * 的涨跌比」，天然是 ±20 量级；RS-Momentum 是逐标的自身标准化动量，会被
 * 单日跳空放大到 ±350。两者直接喂给引擎必然失衡。
 *
 * 这里做一次**全局标准化 + 截尾**，把两轴折算到同一量纲：
 *   z = (v - μ) / σ（μ、σ 取全样本所有标的所有帧）
 *   v' = 100 + K · clamp(z, -σ_clip, +σ_clip)
 * 截尾用于压掉离群点（否则轴幅由单个极值决定，散点又会被挤到中间），
 * 结果与官网演示数据同为「100 基准、±5 量级」的形态。
 * 引擎本身（rrgAxis / 象限 / 排名）保持与官网 1:1 不变。
 */

/** 尺度对齐参数 */
export interface RrgAlignOptions {
  /** 缩放系数 K：输出 = 100 + K · z，默认 3（与官网 ±5 量级一致） */
  k?: number;
  /** 截尾的 z 分数上限，默认 3 */
  clip?: number;
}

/** 计算有限值的均值与标准差（总体标准差） */
function stats(values: number[]): { mean: number; sd: number } {
  let n = 0;
  let sum = 0;
  for (const v of values) {
    if (!isFinite(v)) continue;
    n++;
    sum += v;
  }
  if (!n) return { mean: 100, sd: 0 };
  const mean = sum / n;
  let acc = 0;
  for (const v of values) {
    if (!isFinite(v)) continue;
    acc += (v - mean) * (v - mean);
  }
  return { mean, sd: n > 1 ? Math.sqrt(acc / n) : 0 };
}

/**
 * 对一组 RRG 序列做尺度对齐，返回新序列（不修改入参）。
 * 当某轴标准差为 0（所有值相同）时该轴保持原值，避免除零。
 */
export function alignRrgAxes(series: RrgSeries[], opt: RrgAlignOptions = {}): RrgSeries[] {
  const k = opt.k ?? 3;
  const clip = opt.clip ?? 3;
  const allR: number[] = [];
  const allM: number[] = [];
  for (const s of series) {
    for (const v of s.r) if (isFinite(v)) allR.push(v);
    for (const v of s.m) if (isFinite(v)) allM.push(v);
  }
  const sr = stats(allR);
  const sm = stats(allM);

  const map = (v: number, mean: number, sd: number): number => {
    if (!isFinite(v)) return v;
    if (!(sd > 0)) return v;
    let z = (v - mean) / sd;
    if (z > clip) z = clip;
    else if (z < -clip) z = -clip;
    return 100 + k * z;
  };

  return series.map((s) => ({
    ...s,
    r: s.r.map((v) => map(v, sr.mean, sr.sd)),
    m: s.m.map((v) => map(v, sm.mean, sm.sd)),
  }));
}

/* ============================ 坐标归一化 ============================ */

/**
 * 归一化映射（与官网一致）：
 *   1. 全局极值 rMin,rMax,mMin,mMax；
 *   2. g = max(|rMax-100|, |rMin-100|, 0.5)，o = max(|mMax-100|, |mMin-100|, 0.5)；
 *   3. 保持等比：i = chartW/bodyH，g/o < i → g = o*i，否则 o = g/i；
 *   4. 留白 10%：g *= 1.1，o *= 1.1；
 *   5. X(v) = (v - (100-g)) * chartW/(2g)，Y(v) = bodyH - (v - (100-o)) * bodyH/(2o)。
 */
export interface RrgAxis {
  rMin: number;
  rMax: number;
  mMin: number;
  mMax: number;
  g: number;
  o: number;
  cx: number;
  cy: number;
  chartW: number;
  bodyH: number;
  x: (v: number) => number;
  y: (v: number) => number;
}

/** 计算归一化坐标系 */
export function rrgAxis(chartW: number, bodyH: number, rMin: number, rMax: number, mMin: number, mMax: number): RrgAxis {
  const w = chartW > 0 ? chartW : 1;
  const h = bodyH > 0 ? bodyH : 1;
  let g = Math.max(Math.abs(rMax - 100), Math.abs(rMin - 100), 0.5);
  let o = Math.max(Math.abs(mMax - 100), Math.abs(mMin - 100), 0.5);
  const i = w / h;
  if (g / o < i) g = o * i;
  else o = g / i;
  g *= 1.1;
  o *= 1.1;
  const x = (v: number) => (v - (100 - g)) * (w / (2 * g));
  const y = (v: number) => h - (v - (100 - o)) * (h / (2 * o));
  return { rMin, rMax, mMin, mMax, g, o, cx: x(100), cy: y(100), chartW: w, bodyH: h, x, y };
}

/* ============================ 主模型 ============================ */

/**
 * 组装 RRG 模型：归一化坐标 + 象限 + 轨迹平滑 + 逐帧权重。
 * 帧数取各标的 (r,m) 有效点数的最大值。
 */
export function computeRrg(
  series: RrgSeries[],
  mode: RrgRankingMode,
  chartW: number,
  bodyH: number,
): RrgModel {
  let rMin = Infinity;
  let rMax = -Infinity;
  let mMin = Infinity;
  let mMax = -Infinity;
  let frames = 0;
  for (const s of series) {
    const len = Math.min(s.r.length, s.m.length);
    if (len > frames) frames = len;
    for (let i = 0; i < s.r.length; i++) {
      const v = s.r[i];
      if (!isFinite(v)) continue;
      if (v < rMin) rMin = v;
      if (v > rMax) rMax = v;
    }
    for (let i = 0; i < s.m.length; i++) {
      const v = s.m[i];
      if (!isFinite(v)) continue;
      if (v < mMin) mMin = v;
      if (v > mMax) mMax = v;
    }
  }
  if (!isFinite(rMin)) {
    rMin = 100;
    rMax = 100;
  }
  if (!isFinite(mMin)) {
    mMin = 100;
    mMax = 100;
  }

  const axis = rrgAxis(chartW, bodyH, rMin, rMax, mMin, mMax);
  const perframe = rankFrames(series, frames, mode);

  const trails: RrgTrail[] = [];
  for (const s of series) {
    const raw: [number, number][] = [];
    const len = Math.min(s.r.length, s.m.length);
    for (let i = 0; i < len; i++) {
      const rv = s.r[i];
      const mv = s.m[i];
      if (!isFinite(rv) || !isFinite(mv)) continue;
      raw.push([axis.x(rv), axis.y(mv)]);
    }
    const smooth = catmullRom(raw);
    let quad: RrgQuadrant = 'leading';
    for (let i = len - 1; i >= 0; i--) {
      if (isFinite(s.r[i]) && isFinite(s.m[i])) {
        quad = rrgQuadrant(s.r[i], s.m[i]);
        break;
      }
    }
    trails.push({ code: s.code, name: s.name, raw, smooth, quad });
  }

  return {
    rMin: axis.rMin,
    rMax: axis.rMax,
    mMin: axis.mMin,
    mMax: axis.mMax,
    g: axis.g,
    o: axis.o,
    cx: axis.cx,
    cy: axis.cy,
    frames,
    trails,
    perframe,
    chartW: axis.chartW,
    bodyH: axis.bodyH,
  };
}

/* ============================ 回放 ============================ */

/** 回放进度 m∈[0,1] → 当前帧下标 */
export function rrgFrameAt(model: RrgModel, m: number): number {
  const n = model.frames;
  if (!Number.isFinite(n) || n <= 1) return 0;
  const p = clamp(isFinite(m) ? m : 0, 0, 1);
  return clamp(Math.round(p * (n - 1)), 0, n - 1);
}

/** 回放总时长基准（毫秒）：用户反馈 1x 太快，基准从 8 秒放慢一倍到 16 秒 */
const RRG_PLAYBACK_TOTAL_MS = 16000;
/** 单帧最小/最大间隔，避免 4x 快到看不清、0.5x 慢到像卡住 */
export const RRG_MIN_FRAME_MS = 40;
export const RRG_MAX_FRAME_MS = 3000;

/**
 * 每帧步进毫秒。
 * 旧公式 `clamp(frames * 500 / speed, 200, 300000)` 在 20 帧时是 10 秒/帧，
 * 用户点回放后 10 秒内画面完全不动，看起来就是「回放坏了」。
 * 现在按总时长反推，1x 一轮约 16 秒：20 帧 1x = 800ms/帧，4x = 200ms/帧。
 */
export function rrgFrameStepMs(frames: number, speed: number): number {
  const n = isFinite(frames) && frames > 1 ? frames : 1;
  const sp = speed > 0 ? speed : 1;
  return Math.round(clamp(RRG_PLAYBACK_TOTAL_MS / n / sp, RRG_MIN_FRAME_MS, RRG_MAX_FRAME_MS));
}

/** 尾迹分段 */
export interface RrgTrailSegment {
  /** 段序号 0..7 */
  k: number;
  /** 透明度 0..1 */
  alpha: number;
  /** 线宽（像素） */
  width: number;
  /** 该段的点序列 */
  points: [number, number][];
}

/**
 * 尾迹天数（帧）。
 *
 * 官网 live 层 `off-rrg_live.js` 的尾迹比例：`pt = max(1, days ?? 5)`，
 * `Lt = clamp(pt / f, 0, 1)`，尾迹只画「头部往前 Lt × 全程长度」这一段。
 * 本引擎早期版本漏掉了这个裁剪，把 250 天的完整轨迹全画出来 —— 在窗格里
 * 会糊成一团，既看不出方向也看不出当前在哪个象限。
 */
export const RRG_TRAIL_DAYS = 5;

/**
 * 尾迹窗口：按官网口径裁出「最近 days 天」的轨迹与气泡。
 *
 * 官网算法（off-rrg_live.js）：
 *   - 平滑轨迹：E = smooth.length-1，C = 头部下标，
 *     k = floor(clamp(C - E*Lt, 0, E))，即从 k 画到 C；
 *   - 原始气泡：E' = raw.length-1，A = max(1, min(E', round(E'*Lt)))，
 *     b = clamp(C' - A, 0, E')，气泡画在 [b, C') 区间；
 *     气泡透明度/半径按 H = (L-b)/(C'-b-1) 归一（尾端 0 → 头部 1）。
 */
export interface RrgTailWindow {
  /** 平滑轨迹起点下标（含） */
  smoothStart: number;
  /** 平滑轨迹终点下标（含） */
  smoothEnd: number;
  /** 原始点气泡起点下标（含） */
  rawStart: number;
  /** 原始点气泡终点下标（不含）；头部标记取 raw[rawEnd] */
  rawEnd: number;
}

/** 计算某个标的在指定帧的尾迹窗口 */
export function rrgTailWindow(
  model: RrgModel,
  seriesIndex: number,
  frameIndex: number,
  days?: number,
): RrgTailWindow {
  const trail = model.trails[seriesIndex];
  const frames = Math.max(1, model.frames);
  const d = Math.max(1, Math.min(frames, Math.floor(days ?? frames)));
  const lt = Math.max(0, Math.min(1, d / frames));
  const frame = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));

  const smooth = trail?.smooth ?? [];
  const raw = trail?.raw ?? [];

  const e = Math.max(0, smooth.length - 1);
  const head = Math.min(e, Math.max(0, frame * 9));
  const start = Math.floor(Math.max(0, Math.min(e, head - e * lt)));

  const rawE = Math.max(0, raw.length - 1);
  const cRaw = Math.min(rawE, Math.max(0, Math.min(raw.length, frame + 1) - 1));
  const tailLen = Math.max(1, Math.min(rawE, Math.round(rawE * lt)));
  const rawStart = Math.max(0, Math.min(rawE, cRaw - tailLen));

  return { smoothStart: start, smoothEnd: head, rawStart, rawEnd: cRaw };
}

/**
 * 尾迹：把窗口内的平滑轨迹切 8 段，段 k 的透明度 = (50 + 205*k/7)/255，
 * 线宽 = clamp((1 + 2*k/7) * (perframe[idx][i] / 3), .5, 20)。
 *
 * 分段切法与官网一致：`per = (C - k) / 8`，
 * 第 k 段画 [k + floor(k*per), min(k + floor((k+1)*per), C)]。
 *
 * @param frameIndex 当前帧号（平滑轨迹每帧占 9 个点，帧 f 对应平滑点 f*9）。
 * @param days 尾迹天数（帧）；不传 = 画完整条轨迹（官网 `days = f` 的情形）。
 */
export function rrgTrailSegments(
  model: RrgModel,
  seriesIndex: number,
  frameIndex: number,
  days?: number,
): RrgTrailSegment[] {
  const trail = model.trails[seriesIndex];
  const out: RrgTrailSegment[] = [];
  if (!trail || !trail.smooth.length) return out;
  const frame = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));
  const win = rrgTailWindow(model, seriesIndex, frame, days);
  const smooth = trail.smooth;
  const head = win.smoothEnd;
  const start = win.smoothStart;
  const span = head - start;
  if (span <= 0) return out;
  const weight = model.perframe[frame] && model.perframe[frame][seriesIndex] ? model.perframe[frame][seriesIndex] : 1;
  const segCount = RRG_TRAIL_SEGMENTS;
  const per = span / segCount;
  for (let k = 0; k < segCount; k++) {
    const from = start + Math.floor(k * per);
    const to = Math.min(head, start + Math.floor((k + 1) * per));
    if (to <= from || from >= smooth.length) continue;
    out.push({
      k,
      alpha: (50 + (205 * k) / 7) / 255,
      width: clamp((1 + (2 * k) / 7) * (weight / 3), 0.5, 20),
      points: smooth.slice(from, to + 1),
    });
  }
  return out;
}

/** 原始点气泡半径：clamp(perframe[L][i] * (.35 + .2*H), 1.5, 12) */
export function rrgBubbleRadius(weight: number, headRatio: number): number {
  const w = isFinite(weight) ? weight : 1;
  const h = clamp(isFinite(headRatio) ? headRatio : 0, 0, 1);
  return clamp(w * (0.35 + 0.2 * h), 1.5, 12);
}

/** 原始点气泡透明度：(40 + 215*H)/255 */
export function rrgBubbleAlpha(headRatio: number): number {
  const h = clamp(isFinite(headRatio) ? headRatio : 0, 0, 1);
  return (40 + 215 * h) / 255;
}

/** 头部标记半径：clamp(clamp(perframe[idx][i], 1, 16) * .8, 3, 16) */
export function rrgHeadRadius(weight: number): number {
  const w = isFinite(weight) ? weight : 1;
  return clamp(clamp(w, 1, 16) * 0.8, 3, 16);
}

/**
 * 头部标记白色描边宽度：clamp(L * .22, 1, 2.5)
 *
 * 官网 `off-rrg_live.js` 里 L 是**头部标记半径**（= rrgHeadRadius 的返回值），
 * 早期版本误传了「可见点数」，导致描边恒为 2.5px。
 */
export function rrgHeadStrokeWidth(headRadius: number): number {
  const l = isFinite(headRadius) ? headRadius : 0;
  return clamp(l * 0.22, 1, 2.5);
}

/* ============================ 从价格推算 RS ============================ */

/**
 * 从价格序列计算 RS-Ratio / RS-Momentum（官网原版未实现，本模块自研补齐）。
 *
 * 公式：
 *   1) 对齐：按时间戳把个股与基准一一对应（基准取「同 t 或 t 之前最近一根」的收盘价）；
 *   2) 相对强弱线：rel[i] = close_stock[i] / close_bench[i]；
 *   3) 基准期均值 relBase = rel[0]（基准期起点，即把相对强弱线锚定到 100 起点）；
 *   4) RS-Ratio：   r[i] = 100 * rel[i] / relBase
 *      —— 归一化到 100 基准：r > 100 表示相对基准走强，r < 100 表示相对走弱；
 *   5) RS-Momentum：d[i] = rel[i] - rel[i-1]（一阶差分），dev[i] = d[i] - mean(d)，
 *      scale = mean(|dev|)，m[i] = 100 + 100 * dev[i] / scale
 *      —— 同样归一化到 100 基准：m > 100 表示近期相对动量为正（正在跑赢基准）。
 *
 * 返回值与 stockBars 一一对齐；无法对齐基准的点为 NaN。
 */
export function computeRsFromPrices(stockBars: Bar[], benchmarkBars: Bar[]): { r: number[]; m: number[] } {
  const n = stockBars ? stockBars.length : 0;
  const r: number[] = new Array(n).fill(NaN);
  const m: number[] = new Array(n).fill(NaN);
  if (!n || !benchmarkBars || !benchmarkBars.length) return { r, m };

  // 基准收盘价按时间戳索引（基准内部按时间升序）
  const bench = benchmarkBars
    .filter((b) => b && isFinite(b.close) && b.close > 0 && isFinite(b.t))
    .slice()
    .sort((a, b) => a.t - b.t);
  if (!bench.length) return { r, m };

  // 对齐：同 t 精确匹配，否则取 t 之前最近一根基准
  const idx: number[] = new Array(n).fill(-1);
  let cursor = 0;
  for (let i = 0; i < n; i++) {
    const b = stockBars[i];
    if (!b || !isFinite(b.t)) continue;
    while (cursor + 1 < bench.length && bench[cursor + 1].t <= b.t) cursor++;
    if (bench[cursor].t <= b.t) idx[i] = cursor;
  }

  // 相对强弱线
  const rel: number[] = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (idx[i] < 0) continue;
    const sc = stockBars[i].close;
    const bc = bench[idx[i]].close;
    if (!isFinite(sc) || sc <= 0 || !isFinite(bc) || bc <= 0) continue;
    rel[i] = sc / bc;
  }

  const base = rel.find((v) => isFinite(v));
  if (base === undefined || !isFinite(base) || base === 0) return { r, m };

  // 一阶差分与去均值
  const diff: number[] = new Array(n).fill(NaN);
  let prev = NaN;
  const diffs: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!isFinite(rel[i])) {
      prev = NaN;
      continue;
    }
    if (isFinite(prev)) {
      diff[i] = rel[i] - prev;
      diffs.push(diff[i]);
    }
    prev = rel[i];
  }
  const meanDiff = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
  let absSum = 0;
  for (const d of diffs) absSum += Math.abs(d - meanDiff);
  const scale = diffs.length ? absSum / diffs.length : 0;

  for (let i = 0; i < n; i++) {
    if (!isFinite(rel[i])) continue;
    r[i] = (100 * rel[i]) / base;
    if (!isFinite(diff[i])) {
      m[i] = 100;
      continue;
    }
    const dev = diff[i] - meanDiff;
    m[i] = scale > 0 ? 100 + (100 * dev) / scale : 100;
  }
  return { r, m };
}
