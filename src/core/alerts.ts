/**
 * 警报条件：表达式模型与判定
 * ------------------------------------------------------------------
 * 官网权益表四档都有「警报条件 / 警报品种」两项额度，
 * 但 Web 版此前只有数据结构（AlertCondition）、没有任何界面与判定，
 * 额度恒为 0 —— 等于挂着名字的功能。
 *
 * 这里把条件定义成**可判定的表达式**：
 *   字段：最新价 / 今开 / 最高 / 最低 / 涨跌幅 / 成交量 / 成交额 / MA5 / MA10 / MA20
 *   比较：> >= < <= ==
 *   例：close > 60、ma20 > close（均线金叉）
 *
 * 表达式以字符串保存（与 AlertCondition.expression 对齐，也便于云同步）。
 */

import type { Bar } from './types';

/** 可用于条件的字段 */
export interface AlertFieldDef {
  key: string;
  name: string;
  unit: string;
  /** 小数位 */
  digits: number;
}

export const ALERT_FIELDS: AlertFieldDef[] = [
  { key: 'close', name: '最新价', unit: '元', digits: 2 },
  { key: 'open', name: '今开', unit: '元', digits: 2 },
  { key: 'high', name: '最高', unit: '元', digits: 2 },
  { key: 'low', name: '最低', unit: '元', digits: 2 },
  { key: 'pct', name: '涨跌幅', unit: '%', digits: 2 },
  { key: 'volume', name: '成交量', unit: '手', digits: 0 },
  { key: 'amount', name: '成交额', unit: '元', digits: 0 },
  { key: 'ma5', name: 'MA5', unit: '元', digits: 2 },
  { key: 'ma10', name: 'MA10', unit: '元', digits: 2 },
  { key: 'ma20', name: 'MA20', unit: '元', digits: 2 },
];

/** 比较符 */
export const ALERT_OPS: { key: string; name: string }[] = [
  { key: '>', name: '大于' },
  { key: '>=', name: '大于等于' },
  { key: '<', name: '小于' },
  { key: '<=', name: '小于等于' },
  { key: '==', name: '等于' },
];

/** 解析出来的条件 */
export interface AlertRule {
  field: string;
  op: string;
  value: number;
}

/** 判定上下文 */
export interface AlertContext {
  close: number;
  open: number;
  high: number;
  low: number;
  pct: number;
  volume: number;
  amount: number;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
}

const EXPR_RE = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|==|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/;

/** 表达式 → 条件（解析不出来返回 null） */
export function parseExpression(expr: string): AlertRule | null {
  const m = EXPR_RE.exec(String(expr ?? ''));
  if (!m) return null;
  return { field: m[1], op: m[2], value: Number(m[3]) };
}

/** 条件 → 表达式 */
export function formatRule(rule: AlertRule): string {
  return `${rule.field} ${rule.op} ${rule.value}`;
}

/** 字段是否存在（防止拼错字段名导致永远不触发） */
export function isKnownField(field: string): boolean {
  return ALERT_FIELDS.some((f) => f.key === field);
}

/**
 * 用最近一根 K 线 + 均线构造判定上下文。
 * 无效 K 线（收盘价 <= 0）会被剔除 —— 停牌占位行会让判定结果完全失真。
 */
export function buildAlertContext(bars: Bar[]): AlertContext | null {
  const valid = (bars ?? []).filter((b) => b && Number.isFinite(b.close) && b.close > 0);
  if (!valid.length) return null;
  const last = valid[valid.length - 1];
  const ma = (n: number): number | null => {
    if (valid.length < n) return null;
    let sum = 0;
    for (let i = valid.length - n; i < valid.length; i++) sum += valid[i].close;
    return sum / n;
  };
  return {
    close: last.close,
    open: Number.isFinite(last.open) ? last.open : last.close,
    high: Number.isFinite(last.high) ? last.high : last.close,
    low: Number.isFinite(last.low) ? last.low : last.close,
    pct: Number.isFinite(last.pct) ? last.pct : 0,
    volume: Number.isFinite(last.volume) ? last.volume : 0,
    amount: Number.isFinite(last.amount) ? last.amount : 0,
    ma5: ma(5),
    ma10: ma(10),
    ma20: ma(20),
  };
}

/**
 * 判定表达式是否成立。
 * 数据不足（例如还没有 MA20）时返回 null —— 宁可不触发，也不能误报。
 */
export function evaluateExpression(expr: string, ctx: AlertContext): boolean | null {
  const rule = parseExpression(expr);
  if (!rule) return null;
  const v = (ctx as unknown as Record<string, number | null>)[rule.field];
  if (v == null || !Number.isFinite(v)) return null;
  switch (rule.op) {
    case '>':
      return v > rule.value;
    case '>=':
      return v >= rule.value;
    case '<':
      return v < rule.value;
    case '<=':
      return v <= rule.value;
    case '==':
      return Math.abs(v - rule.value) < 1e-9;
    default:
      return null;
  }
}

/** 条件的可读中文描述 */
export function describeExpression(expr: string): string {
  const rule = parseExpression(expr);
  if (!rule) return String(expr ?? '');
  const f = ALERT_FIELDS.find((x) => x.key === rule.field);
  const op = ALERT_OPS.find((o) => o.key === rule.op);
  const digits = f?.digits ?? 2;
  return `${f?.name ?? rule.field} ${op?.name ?? rule.op} ${rule.value.toFixed(digits)}${f?.unit ?? ''}`;
}

/** 取字段当前值（用于列表里显示「当前 59.16 / 阈值 60」） */
export function fieldValue(ctx: AlertContext, field: string): number | null {
  const v = (ctx as unknown as Record<string, number | null>)[field];
  return v == null || !Number.isFinite(v) ? null : v;
}
