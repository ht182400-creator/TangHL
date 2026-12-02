/**
 * 页面导航（统一入口）
 * ------------------------------------------------------------------
 * 之前各页面要跳转只能自己摸 `window.__thl.shell`，home.ts 里写了一份，
 * 别的页面根本没写 —— 于是「点个股看详情」这件事在行情页做不了。
 *
 * 这里提供唯一的导航入口：
 *   - goPage(pageId, params)：跳到某个页面
 *   - openStock(secid)：打开**个股详情页**（全站统一点个股都走这里）
 *
 * 2026-12-02：个股详情原生化，默认打开自带 stock 页；深度分析的财务面板
 * 已通过 /api/deepthink/finance_full 集成进去，不再默认跳 iframe 混用。
 */

import type { SecId } from './types';

/**
 * 面包屑节点：树形返回路径上的一级。
 * 末级（当前打开的个股）不需要 pageId，渲染为不可点击的纯文字。
 */
export interface NavCrumb {
  /** 显示文字，如「投研」「食品饮料」「贵州茅台」 */
  label: string;
  /** 点击返回的页面 id（如 research）；末级省略 */
  pageId?: string;
  /** 返回时带给目标页面的参数，用于恢复选中行业等上下文 */
  params?: Record<string, unknown>;
}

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
 * 打开个股详情页（全站统一入口）。
 * ------------------------------------------------------------------
 * 2026-12-02 第二阶段：个股详情原生化，直接跳原生 stock 页。
 * 深度分析的财务面板已通过 `/api/deepthink/finance_full` 集成进原生页，
 * 不再把整个 iframe 塞给用户（"混用太难用"）。
 * 左侧「深度分析」入口仍保留 iframe 整站（持仓/推荐/回测/报告/日志）。
 *
 * 返回 Promise 方便测试等待，但调用方（事件处理器）无需 await。
 *
 * @param secid 内部标的 id（如 1.600519）
 * @param crumbs 树形返回路径（如 投研 › 行业 › 个股）；不传则个股页只有标题、无返回条
 */
export function openStock(secid: SecId, crumbs: NavCrumb[] = []): Promise<void> {
  if (!secid) return Promise.resolve();
  goPage('stock', crumbs.length ? { secid, crumbs } : { secid });
  return Promise.resolve();
}
