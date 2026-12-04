/**
 * 糖葫芦 Web 版 · 市场风格引擎
 * ------------------------------------------------------------------
 * 官网「市场风格」页的算法补齐：以 **等权组合** 作为基准，计算每个风格指数的
 * 相对强弱（RS-Ratio）与相对动量（RS-Momentum），输出可直接喂给 RRG 的数据，
 * 外加一条「风格相对强弱曲线」（等权组合基准）。
 *
 * 关键公式（与 rrg.computeRsFromPrices 保持一致）：
 *   rel[i]  = close_style[i] / close_bench[i]
 *   r[i]    = 100 * rel[i] / rel[0]      （归一化到 100 基准）
 *   m[i]    = 100 + 100 * (d[i] - mean(d)) / mean(|d - mean(d)|)，d[i] = rel[i] - rel[i-1]
 */

import type { Bar } from '../core/types';
import { rrgQuadrant, type RrgQuadrant } from './rrg';
import { computeRsFromPrices, alignRrgAxes } from './rrg';
import { themeOf } from '../chart/theme';

/* ============================ 类型定义 ============================ */

/** 单个风格的相对强弱序列 */
export interface StyleSeries {
  code: string;
  name: string;
  /** RS-Ratio（基准 100，窗口起点锚定：起点 = 100） */
  rs: number[];
  /**
   * RS-Momentum（基准 100）。
   *
   * 量纲与「相对轮动」页一致：**100 ± 3σ**（|z| ≤ 3）。
   * 原始动量的量纲是 `100 + 100·dev/平均绝对偏差`，一个异常交易日就能把它顶到 ±400+
   * （实测某日创业板指单日 +11.6%，动量直接算出 -487）—— 直接显示像坏数据。
   * 标定只改量纲不改判定：z > 0 ⟺ 原始动量 > 100，所以象限结论不变。
   */
  mom: number[];
  /**
   * 时间戳（毫秒），与 `rs` / `mom` **逐点对齐**。
   *
   * 之前这里没有时间轴，市场风格页只能画「纯序号」横轴 —— 250 个点挤在一起，
   * 既看不出是哪天，也没法做「近 3 个月 / 近 1 年」的范围切换。
   */
  t: number[];
  /** 末点所在象限 */
  quad: RrgQuadrant;
  /** 可选指定颜色（接口下发时生效，图例与曲线同时用这一个颜色） */
  color?: string;
}

/** 市场风格计算结果 */
export interface MarketStyle {
  styles: StyleSeries[];
  /** 等权组合基准曲线（风格相对强弱曲线） */
  benchmark: { t: number; value: number }[];
}

/* ============================ 配色 ============================ */

/**
 * 风格曲线配色（按顺序轮转）。
 *
 * ⚠️ 这份调色板必须**只有一处**：
 * 之前图例色块读 `s.color ?? '#5F92FF'`、曲线读页面里另一份 `colors[si]`，
 * 两套独立配色 → 图例五个色块全是蓝的，线却是黄/绿/橙/紫/蓝五色，对不上。
 * 现在图例与曲线都走 `styleColor()`，**同源**。
 *
 * 调色板本体挪到了 `chart/theme.ts`（图表主题是唯一的取色入口），
 * 这里只保留一份**深色主题**的别名，避免外部引用断裂。
 */
export const STYLE_COLORS = ['#5F92FF', '#FBBF24', '#A78BFA', '#22C55E', '#F97316'];

/**
 * 第 i 条风格的颜色。
 * 接口给了 `color` 就用接口的（图例与曲线同时生效），否则按调色板轮转。
 *
 * @param theme 主题 —— 浅色主题必须用深色变体（浅底上 #FBBF24 只有 1.67:1）
 */
export function styleColor(s: { color?: string }, i: number, theme: 'dark' | 'light' = 'dark'): string {
  if (s.color) return s.color;
  const palette = themeOf(theme).series;
  return palette[i % palette.length];
}

/* ============================ 工具 ============================ */

/** 合成一条基准 K 线（仅用于 RS 计算所需的 close / t） */
function synthBar(t: number, close: number, prevClose: number): Bar {
  return {
    t,
    open: prevClose,
    high: Math.max(prevClose, close),
    low: Math.min(prevClose, close),
    close,
    volume: 0,
    amount: 0,
    pct: prevClose > 0 ? (close / prevClose - 1) * 100 : 0,
    turnover: 0,
  };
}

/** 取序列最后一个有限值 */
export function lastFinite(arr: number[]): number {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (isFinite(arr[i])) return arr[i];
  }
  return NaN;
}

/* ============================ 主函数 ============================ */

/**
 * 计算市场风格。
 *
 * @param series       各风格指数的 K 线序列
 * @param benchmarkBars 外部基准指数 K 线（可选）。用于把等权组合曲线换算成
 *                      基准指数的点位单位（取基准首个收盘价作为起点）；
 *                      传空数组时等权组合以 1 为起点。
 */
export function computeMarketStyle(
  series: { code: string; name: string; bars: Bar[] }[],
  benchmarkBars: Bar[],
): MarketStyle {
  const usable = (series || []).filter((s) => s && s.bars && s.bars.length > 0);
  if (!usable.length) return { styles: [], benchmark: [] };

  // 统一时间轴
  const tsSet = new Set<number>();
  for (const s of usable) {
    for (const b of s.bars) {
      if (b && isFinite(b.t)) tsSet.add(b.t);
    }
  }
  const timeline = Array.from(tsSet).sort((a, b) => a - b);

  // 每个风格按自身起点归一化（起点 = 1）
  const curves = new Map<string, Map<number, number>>();
  for (const s of usable) {
    const base = s.bars[0].close;
    const m = new Map<number, number>();
    if (isFinite(base) && base > 0) {
      for (const b of s.bars) {
        if (b && isFinite(b.close) && b.close > 0) m.set(b.t, b.close / base);
      }
    }
    curves.set(s.code, m);
  }

  // 等权组合基准曲线
  const bench = (benchmarkBars || []).filter((b) => b && isFinite(b.close) && b.close > 0);
  const baseLevel = bench.length ? bench[0].close : 1;
  const benchmark: { t: number; value: number }[] = [];
  for (const t of timeline) {
    let sum = 0;
    let n = 0;
    for (const s of usable) {
      const curve = curves.get(s.code);
      if (!curve) continue;
      const v = curve.get(t);
      if (v === undefined || !isFinite(v)) continue;
      sum += v;
      n++;
    }
    if (n > 0) benchmark.push({ t, value: baseLevel * (sum / n) });
  }

  // 组合基准 K 线（供 computeRsFromPrices 对齐使用）
  const benchBars: Bar[] = benchmark.map((p, i) =>
    synthBar(p.t, p.value, i > 0 ? benchmark[i - 1].value : p.value),
  );

  // 每个风格相对等权组合的 RS（象限用对齐后的轴计算，与显示的 rs/mom 保持一致）
  const raw = usable.map((s) => {
    const { r, m } = computeRsFromPrices(s.bars, benchBars);
    // 时间轴与 rs / mom 逐点对齐（computeRsFromPrices 的输出长度 = 输入 K 线根数）
    const t = s.bars.map((b) => b.t);
    return { code: s.code, name: s.name, rs: r, mom: m, t };
  });

  /*
   * 动量标定：**与「相对轮动」页同一套轴**（100 ± 3σ，|z| ≤ 3）。
   *
   * 原始动量的量纲是 `100 + 100·dev/平均绝对偏差`，标准差就有 ±125，
   * 一个异常交易日（例如某日创业板指单日 +11.6%）能把它顶到 -487 —— 直接显示像坏数据。
   * 标定只改量纲、不改判定：z > 0 ⟺ 原始动量 > 100，所以象限结论完全不变。
   * （相对轮动页本来就对两条轴做了同样的标定，这里保持一致。）
   */
  const aligned = alignRrgAxes(raw.map((s) => ({ code: s.code, name: s.name, r: s.rs, m: s.mom })));

  const styles: StyleSeries[] = raw.map((s, i) => {
    const rs = aligned[i]?.r ?? s.rs;
    const mom = aligned[i]?.m ?? s.mom;
    const lastR = lastFinite(rs);
    const lastM = lastFinite(mom);
    return {
      ...s,
      rs,
      mom,
      quad: rrgQuadrant(isFinite(lastR) ? lastR : 100, isFinite(lastM) ? lastM : 100),
    };
  });

  return { styles, benchmark };
}
