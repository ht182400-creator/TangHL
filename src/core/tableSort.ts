/**
 * 糖葫芦 Web 版 · 表格前端排序工具
 * ------------------------------------------------------------------
 * 投研页「行业全景」成分股表等一次性返回的数组，排序在前端完成，
 * 点表头不应重新请求接口（否则每次排序都要等网络、还会闪一下）。
 *
 * 设计要点：
 * - 纯函数，不修改入参，便于单测覆盖边界值（空/缺失/中文/同值）；
 * - 缺失值一律排末尾，不用 0 冒充——0 会被读成「价格 0 元」这种真实结论；
 * - 同值保持原顺序（稳定排序），避免点两次表头行序乱跳。
 */

import type { Quote } from './types';

/** 可排序列的键；与业务字段一一对应，避免传入任意字符串 */
export type MemberSortKey = 'name' | 'price' | 'pct' | 'amount';

/** 排序方向 */
export type SortDir = 'asc' | 'desc';

/** 表头单击后的排序状态；K 为列键，默认 string 以适配各页面的不同列集合 */
export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

/** 默认排序：涨跌幅降序（打开页面先看涨得最多的，与行情列表口径一致） */
export const DEFAULT_SORT: SortState = { key: 'pct', dir: 'desc' };

/**
 * 点击同一列时方向互换；点新列时的默认方向由调用方指定：
 * - 数值列默认降序（先看最大）；
 * - 文本/日期列默认升序（按时间正序或拼音序）。
 */
export function nextSort<K extends string>(
  current: SortState<K>,
  clicked: K,
  defaultDir: SortDir = 'desc',
): SortState<K> {
  if (current.key === clicked) {
    return { key: clicked, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { key: clicked, dir: defaultDir };
}

/**
 * 表头排序指示符。
 * 当前列显示箭头（↑ 升序 / ↓ 降序），其余列留空——
 * 同时给每列都加箭头会让用户分不清到底按哪列在排。
 */
export function sortIndicator<K extends string>(current: SortState<K>, key: K): string {
  if (current.key !== key) return '';
  return current.dir === 'asc' ? ' ↑' : ' ↓';
}

/**
 * 通用取值：从任意行对象取列值。
 * 非有限数（null / undefined / NaN）统一返回 null，由排序函数排到末尾。
 * 支持传入取值函数覆盖特殊列（如派生的涨跌幅、格式化的比例）。
 */
export function sortValue<T>(row: T, key: string): string | number | null {
  if (row === null || row === undefined) return null;
  const v = (row as unknown as Record<string, unknown>)[key];
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return null;
}

/**
 * 通用排序（纯函数，返回新数组）。
 * - 名称列用 localeCompare('zh-CN')，中文按拼音序而非 Unicode 码点序；
 * - 数值列直接比大小，缺失值永远排末尾（不随升降序翻转到头部）；
 * - 完全相等时返回 0，依赖 Array.sort 的稳定性保持接口原始顺序；
 * - valueOf 可覆盖特殊列（派生字段、格式化字段）的取值口径。
 */
export function sortRows<T>(
  rows: readonly T[],
  state: SortState,
  valueOf: (row: T, key: string) => string | number | null = sortValue,
): T[] {
  // 空 key 表示「不排序」，保持接口原始顺序（如涨停梯队的分组语义）
  if (!state.key) return [...rows];
  const factor = state.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = valueOf(a, state.key);
    const bv = valueOf(b, state.key);
    // 缺失值排末尾，且不受升降序影响（降序时不能把空值翻到最上面）
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    if (typeof av === 'string' && typeof bv === 'string') {
      return av.localeCompare(bv, 'zh-CN') * factor;
    }
    return ((av as number) - (bv as number)) * factor;
  });
}

/**
 * 成分股表排序（保留原名供既有调用方使用）。
 * 名称列升序、其他列降序的默认方向在 nextSort 里按点击列决定。
 */
export function sortMembers(rows: readonly Quote[], state: SortState): Quote[] {
  return sortRows(rows, state);
}
