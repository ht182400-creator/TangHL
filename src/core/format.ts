/**
 * 通用数值/百分比格式化（纯函数，无 DOM 依赖）。
 * ------------------------------------------------------------------
 * 从 pages/table.ts 抽出，原因：
 * 1. 被 10+ 页面复用，属于核心口径而非表格私有逻辑；
 * 2. 独立后可被 coverage 测试直接 bundle，不再把整张表格的 DOM 代码拉进覆盖率分母。
 *
 * 关键口径：缺失值（null/undefined/NaN）一律显示「—」，绝不用 0 冒充。
 * 0 是合法数值，不能被 `Number(v) || 0` 吞掉。
 */

/** 带符号百分比；缺失显示 — */
export const fmtPct = (v: number | null | undefined): string =>
  v === null || v === undefined || !Number.isFinite(v)
    ? '—'
    : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;

/** 定点小数；缺失显示 — */
export const fmtNum = (v: number | null | undefined, d = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d);

/** 缺失值渲染：上游不可用时显示「—」，可带后缀 */
export const fmtOrDash = (v: number | null | undefined, d = 2, suffix = ''): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : `${Number(v).toFixed(d)}${suffix}`;

/** 金额自动选单位：万亿/亿/万/元；缺失显示 — */
export function fmtAmount(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(2)}万`;
  return n.toFixed(0);
}

/** 涨跌颜色 class；缺失按平盘处理 */
export const pctClass = (v: number | null | undefined): string =>
  v == null || !Number.isFinite(v) ? 'flat' : v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
