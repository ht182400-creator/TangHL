/**
 * 糖葫芦 Web 版 · 通用可排序表头
 * ------------------------------------------------------------------
 * 各页面只需提供列定义与排序状态，本组件负责：
 * - 渲染可点击/可键盘操作的表头（Enter / 空格）；
 * - 维护 aria-sort 与 is-sorted 视觉状态；
 * - 点击后回调新的排序状态，由页面自行重绘表格（不重新请求接口）。
 *
 * 刻意不封装整个 <table>：各页面行渲染逻辑差异很大（有的居中、有的带 chip），
 * 只统一表头这一层，侵入最小。
 */

import { el } from '../core/store';
import { nextSort, sortIndicator, type SortDir, type SortState } from '../core/tableSort';

/** 列定义：key 为数据字段名，label 为表头文字，dir 为首次点击该列的默认方向 */
export interface SortColumn<K extends string> {
  key: K;
  label: string;
  dir?: SortDir;
  /** 该列是否可排序；默认 true */
  sortable?: boolean;
}

/**
 * 渲染可排序表头 <thead>。
 * @param columns 列定义
 * @param state 当前排序状态
 * @param onSort 点击表头后的回调，参数为新的排序状态
 */
export function sortableThead<K extends string>(
  columns: readonly SortColumn<K>[],
  state: SortState<K>,
  onSort: (next: SortState<K>) => void,
): HTMLElement {
  const tr = el('tr');
  for (const c of columns) {
    if (c.sortable === false) {
      tr.append(el('th', {}, [c.label]));
      continue;
    }
    const active = state.key === c.key;
    const dir = c.dir ?? 'desc';
    tr.append(
      el('th', {
        class: active ? 'is-sorted' : '',
        'aria-sort': active ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none',
        title: `点击按「${c.label}」排序${active ? `（当前${state.dir === 'asc' ? '升序' : '降序'}，再点切换）` : ''}`,
        role: 'button',
        tabindex: '0',
        onclick: () => onSort(nextSort(state, c.key, dir)),
        onkeydown: (ev: KeyboardEvent) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onSort(nextSort(state, c.key, dir));
          }
        },
      }, [c.label + sortIndicator(state, c.key)]),
    );
  }
  return el('thead', {}, [tr]);
}
