/**
 * 资金流向诊断模型
 * ------------------------------------------------------------------
 * 把板块的「涨跌幅 × 主力净流入 × 广度」组织成可解释的四象限：
 *   涨+流入 = 顺势抢筹、跌+流入 = 逆势吸筹、
 *   涨+流出 = 高位派发、跌+流出 = 弱势杀跌。
 *
 * 关键口径：主力净流入可能来自东财原值（f62）或新浪头部成分股聚合，
 * 两种来源混用时必须在界面标注，不能把聚合值伪装成上游原值。
 */

import type { Board } from '../core/types';

/** 资金-价格四象限 */
export type FlowQuadrant = 'strongIn' | 'weakIn' | 'strongOut' | 'weakOut';

/** 四象限中文名 */
export const FLOW_QUADRANT_LABEL: Record<FlowQuadrant, string> = {
  strongIn: '顺势抢筹',
  weakIn: '逆势吸筹',
  strongOut: '高位派发',
  weakOut: '弱势杀跌',
};

/** 市场温度标签 */
export type TemperatureLabel = 'RISK ON' | 'MIXED' | 'QUIET' | 'RISK OFF';

/** 单个板块的资金诊断指标 */
export interface FlowMetrics {
  code: string;
  name: string;
  pct: number;
  amount: number;
  /** 主力净额（元），null = 上游与降级链都没有 */
  mainNetInflow: number | null;
  /** 净流入率 % = 净额 / 成交额 × 100 */
  netRate: number | null;
  /** 广度：上涨家数 / (上涨 + 下跌)，0 = 全跌，1 = 全涨 */
  breadth: number;
  /** 资金强度 0..100，由净流入率 Z-Score 映射 */
  strength: number;
  /** 资金-价格象限；资金缺失时为 null */
  quadrant: FlowQuadrant | null;
  /** 背离分：涨跌百分位与资金百分位之差的绝对值，0..1 */
  divergence: number;
  /** 资金口径来源 */
  source?: string;
}

/** 市场资金温度 */
export interface MarketTemperature {
  /** 0..100 */
  score: number;
  label: TemperatureLabel;
  validCount: number;
  totalCount: number;
  inflowCount: number;
  /** 有效板块的平均净流入率 % */
  avgRate: number;
}

/** 温度分：Z-Score → 0..100 的放大系数 */
const STRENGTH_SCALE = 15;
/** 温度分：净流入占比偏离 50% 的放大系数 */
const TEMP_BREADTH_WEIGHT = 60;
/** 温度分：平均净流入率的放大系数 */
const TEMP_RATE_WEIGHT = 8;
/** 温度分：平均净流入率的钳制区间（%） */
const TEMP_RATE_CLAMP = 3;
/** RISK ON 阈值 */
const TEMP_RISK_ON = 70;
/** MIXED 阈值 */
const TEMP_MIXED = 55;
/** QUIET 阈值 */
const TEMP_QUIET = 40;

/** 安全除法：分母无效时返回 null，不用 0 冒充「没有资金」 */
function safeDivide(a: number, b: number): number | null {
  return Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : null;
}

/**
 * 计算全部板块的资金诊断指标。
 * 排名百分位用「小于等于自己的比例」，并列值给同一分位，避免并列时人为制造背离。
 * @param boards 板块列表
 */
export function computeFlowMetrics(boards: Board[]): FlowMetrics[] {
  const rates = boards
    .map((b) => safeDivide(b.mainNetInflow ?? NaN, b.amount))
    .filter((v): v is number => v !== null)
    .map((v) => v * 100);

  const mean = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const variance = rates.length
    ? rates.reduce((sum, v) => sum + (v - mean) ** 2, 0) / rates.length
    : 0;
  const sd = Math.sqrt(variance);

  const metrics: FlowMetrics[] = boards.map((b) => {
    const ratio = safeDivide(b.mainNetInflow ?? NaN, b.amount);
    const netRate = ratio === null ? null : ratio * 100;
    const breadthRaw = safeDivide(b.upCount, b.upCount + b.downCount);
    const strength =
      netRate === null
        ? 50
        : Math.max(0, Math.min(100, 50 + (sd > 0 ? (netRate - mean) / sd : 0) * STRENGTH_SCALE));

    let quadrant: FlowQuadrant | null = null;
    if (netRate !== null) {
      if (b.pct >= 0 && netRate >= 0) quadrant = 'strongIn';
      else if (b.pct < 0 && netRate >= 0) quadrant = 'weakIn';
      else if (b.pct >= 0 && netRate < 0) quadrant = 'strongOut';
      else quadrant = 'weakOut';
    }

    return {
      code: b.code,
      name: b.name,
      pct: b.pct,
      amount: b.amount,
      mainNetInflow: b.mainNetInflow ?? null,
      netRate,
      breadth: breadthRaw === null ? 0.5 : breadthRaw,
      strength,
      quadrant,
      divergence: 0,
      source: b.flowSource,
    };
  });

  // 背离分需要有资金数据的板块才参与排名；缺资金的给 0，不参与异动榜
  const valid = metrics.filter((m) => m.netRate !== null);
  const pctSorted = metrics.slice().sort((a, b) => a.pct - b.pct);
  const rateSorted = valid.slice().sort((a, b) => (a.netRate ?? 0) - (b.netRate ?? 0));
  const pctRank = new Map(pctSorted.map((m, i) => [m.code, i / Math.max(1, pctSorted.length - 1)]));
  const rateRank = new Map(rateSorted.map((m, i) => [m.code, i / Math.max(1, rateSorted.length - 1)]));
  for (const m of valid) {
    const p = pctRank.get(m.code) ?? 0.5;
    const r = rateRank.get(m.code) ?? 0.5;
    m.divergence = Math.abs(p - r);
  }

  return metrics;
}

/**
 * 市场资金温度：净流入板块占比 + 平均净流入率，聚合为一个 0..100 的可读分数。
 * 只统计有资金数据的板块；一个都没有时返回 QUIET/50，避免拿空数据喊 RISK ON。
 * @param metrics 资金诊断指标
 */
export function marketTemperature(metrics: FlowMetrics[]): MarketTemperature {
  const valid = metrics.filter((m): m is FlowMetrics & { netRate: number } => m.netRate !== null);
  if (!valid.length) {
    return { score: 50, label: 'QUIET', validCount: 0, totalCount: metrics.length, inflowCount: 0, avgRate: 0 };
  }
  const inflowCount = valid.filter((m) => m.netRate > 0).length;
  const positiveRatio = inflowCount / valid.length;
  const avgRate = valid.reduce((sum, m) => sum + m.netRate, 0) / valid.length;
  const rateTerm = Math.max(-TEMP_RATE_CLAMP, Math.min(TEMP_RATE_CLAMP, avgRate));
  const score = Math.max(
    0,
    Math.min(100, 50 + (positiveRatio - 0.5) * TEMP_BREADTH_WEIGHT + rateTerm * TEMP_RATE_WEIGHT),
  );
  const label: TemperatureLabel =
    score >= TEMP_RISK_ON ? 'RISK ON' : score >= TEMP_MIXED ? 'MIXED' : score >= TEMP_QUIET ? 'QUIET' : 'RISK OFF';
  return {
    score: Math.round(score),
    label,
    validCount: valid.length,
    totalCount: metrics.length,
    inflowCount,
    avgRate: Number(avgRate.toFixed(2)),
  };
}

/**
 * 找资金与价格背离最严重的板块（价涨钱出 / 价跌钱进）。
 * 单日异动不能当买卖信号，调用方必须在界面标注这一点。
 * @param metrics 资金诊断指标
 * @param limit 返回条数
 */
export function findDivergences(metrics: FlowMetrics[], limit: number): FlowMetrics[] {
  return metrics
    .filter((m) => m.netRate !== null)
    .sort((a, b) => b.divergence - a.divergence)
    .slice(0, Math.max(0, limit));
}

/** 日频资金流点（与后端 points 结构对齐） */
export interface FlowPoint {
  /** 毫秒时间戳 */
  t: number;
  /** 主力净额（元） */
  main: number;
}

/** 窗口汇总 */
export interface FlowWindow {
  days: number;
  /** 窗口内主力净额合计（元） */
  sum: number;
  /** 方向：正=净流入，负=净流出，0=无数据 */
  sign: number;
}

/** 三周期同向判断结果 */
export interface FlowAlignment {
  d1: FlowWindow;
  d5: FlowWindow;
  d20: FlowWindow;
  /** 三周期同向（全正或全负）；数据不足时为 false */
  aligned: boolean;
  /** 方向：1=持续流入，-1=持续流出，0=不一致或数据不足 */
  direction: number;
}

/** 单日窗口天数 */
const WINDOW_D1 = 1;
/** 短周期窗口天数 */
const WINDOW_D5 = 5;
/** 中周期窗口天数 */
const WINDOW_D20 = 20;

/**
 * 汇总最近 N 个交易日的主力净额。
 * @param points 日频资金流（升序或降序均可）
 * @param days 窗口天数
 */
function sumWindow(points: FlowPoint[], days: number): FlowWindow {
  const tail = points
    .filter((p) => Number.isFinite(p.main))
    .sort((a, b) => b.t - a.t)
    .slice(0, days);
  if (!tail.length) return { days, sum: 0, sign: 0 };
  const sum = tail.reduce((a, p) => a + p.main, 0);
  return { days, sum, sign: sum > 0 ? 1 : sum < 0 ? -1 : 0 };
}

/**
 * 三周期（当日 / 5 日 / 20 日）资金同向判断。
 * 调研结论：单日主力净流入不能当买卖信号，需三个周期同向才叫「持续」。
 * 数据不足 20 日时 aligned 直接为 false，不用短窗口冒充长周期。
 * @param points 日频资金流序列
 */
export function flowAlignment(points: FlowPoint[]): FlowAlignment {
  const valid = points.filter((p) => Number.isFinite(p.main));
  const d1 = sumWindow(valid, WINDOW_D1);
  const d5 = sumWindow(valid, WINDOW_D5);
  const d20 = sumWindow(valid, WINDOW_D20);
  // 数据不足 20 个交易日时 d20 只是短窗口的合计，不能冒充 20 日趋势
  const enough = valid.length >= WINDOW_D20 && d1.sign !== 0 && d5.sign !== 0 && d20.sign !== 0;
  const aligned = enough && d1.sign === d5.sign && d5.sign === d20.sign;
  return { d1, d5, d20, aligned, direction: aligned ? d1.sign : 0 };
}
