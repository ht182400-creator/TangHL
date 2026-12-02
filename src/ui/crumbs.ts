/**
 * 面包屑树形返回条
 * ------------------------------------------------------------------
 * 项目没有历史栈、页面切换会销毁重建，所以「返回」必须显式带目标页和参数。
 * 本组件把 openStock(crumbs) 传进来的路径渲染成「投研 › 行业 › 个股」，
 * 前几级可点击直接回跳并恢复上下文（如投研页选中的行业），末级为当前页不可点。
 *
 * 与深度分析 iframe 无关：组件渲染在糖葫芦自己的工具条里，不改上游内容。
 */

import { el } from '../core/store';
import { goPage, type NavCrumb } from '../core/nav';

/**
 * 渲染面包屑返回条。
 * @param crumbs 返回路径；空数组返回 null（调用方据此决定是否插入 DOM）
 * @returns 面包屑节点，或 null
 */
export function renderCrumbs(crumbs: NavCrumb[]): HTMLElement | null {
  if (!Array.isArray(crumbs) || crumbs.length === 0) return null;

  const wrap = el('div', { class: 'crumbs', 'aria-label': '返回路径' });
  crumbs.forEach((crumb, index) => {
    if (index > 0) wrap.append(el('span', { class: 'crumbs__sep', 'aria-hidden': 'true' }, ['›']));

    const isLast = index === crumbs.length - 1;
    if (isLast || !crumb.pageId) {
      wrap.append(el('span', { class: 'crumbs__cur', title: crumb.label }, [crumb.label]));
      return;
    }

    /** 捕获当前节点，避免闭包在 forEach 中拿到最后的循环变量 */
    const target = crumb;
    wrap.append(
      el('button', {
        class: 'crumbs__link',
        type: 'button',
        title: `返回 ${target.label}`,
        onclick: () => {
          goPage(target.pageId as string, target.params);
        },
      }, [target.label]),
    );
  });
  return wrap;
}
