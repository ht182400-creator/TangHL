/**
 * 页面导航（统一入口）
 * ------------------------------------------------------------------
 * 之前各页面要跳转只能自己摸 `window.__thl.shell`，home.ts 里写了一份，
 * 别的页面根本没写 —— 于是「点个股看详情」这件事在行情页做不了。
 *
 * 这里提供唯一的导航入口：
 *   - goPage(pageId, params)：跳到某个页面
 *   - openStock(secid)：打开**个股详情页**（全站统一点个股都走这里）
 */

import type { SecId } from './types';

/** 外壳句柄（main.ts 注入） */
export interface ThlShell {
  go(pageId: string, params?: Record<string, unknown>): void;
}

function shell(): ThlShell | undefined {
  const g = (window as unknown as { __thl?: { shell?: ThlShell } }).__thl;
  return g?.shell;
}

/** 跳转到页面 */
export function goPage(pageId: string, params?: Record<string, unknown>): void {
  shell()?.go(pageId, params);
}

/**
 * 打开个股详情页。
 * @param secid 内部标的 id（如 1.600519）
 */
export function openStock(secid: SecId): void {
  if (!secid) return;
  goPage('stock', { secid });
}
