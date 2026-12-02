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
 * 2026-12-02 全量替换：个股详情默认打开「深度分析」页（内容远比自带页全面）。
 * 深度分析依赖本机 Python 引擎，探测失败时自动回退到糖葫芦自带个股详情页，
 * 保证任何情况下点个股都能看到东西。
 */

import { api } from './api';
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

/** 引擎状态缓存：null=还没探测，true/false=探测结果 */
let deepthinkReady: boolean | null = null;
/** 缓存有效期（毫秒）——引擎不会秒级抖动，10 分钟足够 */
const DT_READY_TTL = 10 * 60 * 1000;
let deepthinkCheckedAt = 0;
/** 正在探测中的 Promise，用于合并并发调用 */
let deepthinkProbe: Promise<boolean> | null = null;

/**
 * 探测深度分析引擎是否在线（带缓存 + 并发合并 + 失败安全）。
 */
async function isDeepthinkReady(): Promise<boolean> {
  const now = Date.now();
  if (deepthinkReady !== null && now - deepthinkCheckedAt < DT_READY_TTL) return deepthinkReady;
  if (deepthinkProbe) return deepthinkProbe;
  deepthinkProbe = (async () => {
    try {
      const s = await api.getDtEngine();
      deepthinkReady = s.ready === true;
    } catch {
      deepthinkReady = false;
    }
    deepthinkCheckedAt = Date.now();
    return deepthinkReady;
  })();
  try {
    return await deepthinkProbe;
  } finally {
    deepthinkProbe = null;
  }
}

/**
 * 打开个股详情页（全站统一入口）。
 * 优先深度分析；引擎不可用时自动降级到自带个股详情。
 * 返回 Promise 方便测试等待，但调用方（事件处理器）无需 await。
 *
 * @param secid 内部标的 id（如 1.600519）
 * @param crumbs 树形返回路径（如 投研 › 行业 › 个股）；不传则个股页只有标题、无返回条
 */
export function openStock(secid: SecId, crumbs: NavCrumb[] = []): Promise<void> {
  if (!secid) return Promise.resolve();
  return isDeepthinkReady().then((ready) => {
    const pageId = ready ? 'deepthink' : 'stock';
    goPage(pageId, crumbs.length ? { secid, crumbs } : { secid });
  });
}
