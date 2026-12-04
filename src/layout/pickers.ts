/**
 * 布局页 · 窗格弹窗选择器
 * ------------------------------------------------------------------
 * 从 layoutPage.ts 拆出（P2-5）。三个弹窗共享同一个模式：
 * 全屏遮罩 + 面板 + 点遮罩关闭。它们原本写在 render() 闭包里，
 * 依赖「改树 + 重绘工作区」的局部状态；拆出后改由调用方传入
 * onPick/onAdd 回调 —— 弹窗只负责选什么，落树与重绘仍归布局页。
 */

import { el, store, toast } from '../core/store';
import { displayCode } from '../core/secid';
import { api } from '../core/api';
import type { Security } from '../core/types';
import type { PaneNode } from './tree';
import { PANE_ENTRIES } from './panes';

/** 全屏遮罩骨架：面板 + 点遮罩关闭（三个弹窗共用） */
function openModal(build: (modal: HTMLElement) => HTMLElement): HTMLElement {
  const modal = el('div', { class: 'modal' });
  modal.append(build(modal));
  /** Escape 与遮罩点击均可关闭；弹窗被其它入口移除时自动解绑监听 */
  const onKey = (e: KeyboardEvent): void => {
    if (!modal.isConnected) {
      document.removeEventListener('keydown', onKey);
      return;
    }
    if (e.key === 'Escape') modal.remove();
  };
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
  document.addEventListener('keydown', onKey);
  document.body.append(modal);
  return modal;
}

/** 窗格组件选择：双击窗格 / 空窗格「选择组件」入口 */
export function openComponentPicker(node: PaneNode, onPick: (key: string) => void): void {
  openModal((modal) =>
    el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['选择组件']),
      el('div', { class: 'row' }, PANE_ENTRIES.map((p) =>
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            onPick(p.key);
            modal.remove();
          },
        }, [p.name]),
      )),
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]),
  );
}

/**
 * 「添加面板」（官网 act「自定义并保存」）。
 * ------------------------------------------------------------------
 * 官网流程：工具条 →「添加面板」→ 挑一个组件（热力图 / 相对轮动 / 行情…）
 * → 新窗格**落在空位上**（把选中的那一格劈成两半），再拖边把它撑满。
 *
 * 之前布局页只能「删窗格」不能「加窗格」，用户想多开一格只能换整页预置排法，
 * 已有的自定义排布会被整个覆盖掉。
 *
 * 额度校验在打开前完成（count >= limit 直接 toast 并不开弹窗）。
 */
export function openAddPanePicker(opts: {
  /** 当前窗格数 */
  count: number;
  /** 当前档位允许的 K 线窗口数 */
  limit: number;
  /** 新窗格插入位置：选中的窗格 id；无选中时取第一个窗格 */
  targetId: string;
  /** 选定组件后回调（key 为 PANE_ENTRIES 里的组件 id） */
  onAdd: (key: string, name: string) => void;
}): void {
  const { count, limit, targetId, onAdd } = opts;
  if (count >= limit) {
    toast(
      limit > 0
        ? `当前档位最多同时开 ${limit} 个 K 线窗口，升级会员可开更多`
        : '免费档不提供多窗口布局，升级会员后即可使用',
      'warn',
    );
    return;
  }
  openModal((modal) =>
    el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['添加面板']),
      el('div', { class: 'page__sub' }, [
        targetId ? '新窗格会落在选中窗格旁边（该窗格被劈成两半）' : '当前没有可拆分的窗格',
      ]),
      el('div', { class: 'row', style: { marginTop: '10px' } }, PANE_ENTRIES.map((p) =>
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            if (!targetId) {
              toast('当前没有可拆分的窗格', 'warn');
              return;
            }
            onAdd(p.key, p.name);
            modal.remove();
          },
        }, [p.name]),
      )),
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]),
  );
}

/**
 * K 线窗格的选股弹窗。
 *
 * 「选择不了列表K线里的个股」的根因不只是列表交互：
 * 布局页**根本没有**给单个 K 线窗格换标的的入口 ——
 * 只能把左轨组件拖进来，标的永远是建树时写死的值。
 * 这里补上：搜索（代码 / 名称 / 拼音）+ 我的自选快捷列表。
 *
 * names 传入「secid → 中文名」缓存，供「我的自选」区显示名称
 * （自选清单只有 secid，名称来自行情请求顺带填充）。
 */
export function openSymbolPicker(opts: {
  names: Record<string, string>;
  onPick: (secid: string, name: string) => void;
}): void {
  const { names, onPick } = opts;
  const input = el('input', {
    class: 'input',
    placeholder: '搜索代码 / 名称 / 拼音',
    oninput: (e: Event) => {
      void doSearch((e.target as HTMLInputElement).value.trim());
    },
  });
  const result = el('div', { class: 'picker__result' });

  const symbolRow = (secid: string, name: string, code: string): HTMLElement =>
    el('button', {
      class: 'picker__row',
      onclick: () => {
        onPick(secid, name);
        // 选中即关闭（modal 常量在下方声明；onclick 触发时必然已初始化）
        modal.remove();
        toast(`已载入「${name}」`, 'ok');
      },
    }, [
      el('span', {}, [name]),
      el('span', { class: 'tbl__code' }, [code]),
      el('span', { class: 'page__sub num' }, [displayCode(secid)]),
    ]);

  const watchlistBlock = (): HTMLElement => {
    const ids = store.get().watchGroups[0]?.secids ?? [];
    if (!ids.length) return el('div', { class: 'empty' }, ['还没有自选股，先去「自选」页添加']);
    const nameMap = new Map<string, string>();
    for (const [secid, nm] of Object.entries(names)) nameMap.set(secid, nm);
    return el('div', {}, [
      el('div', { class: 'page__sub' }, ['我的自选']),
      ...ids.map((secid) => symbolRow(secid, nameMap.get(secid) ?? displayCode(secid), secid.split('.')[1] ?? secid)),
    ]);
  };

  let timer: number | null = null;
  const doSearch = async (q: string): Promise<void> => {
    if (timer) window.clearTimeout(timer);
    if (!q) {
      result.replaceChildren(watchlistBlock());
      return;
    }
    timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hits = await api.searchSymbols(q, 20);
          result.replaceChildren(
            hits.length
              ? el('div', {}, hits.map((s: Security) => symbolRow(s.secid, s.name, s.code)))
              : el('div', { class: 'empty' }, ['没有匹配的标的']),
          );
        } catch {
          result.replaceChildren(el('div', { class: 'empty' }, ['搜索失败，请稍后重试']));
        }
      })();
    }, 220);
  };

  const modal = openModal(() =>
    el('div', { class: 'modal__panel' }, [
      el('h3', { class: 'modal__title' }, ['选择标的']),
      input,
      result,
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['关闭']),
      ]),
    ]),
  );
  result.replaceChildren(watchlistBlock());
  input.focus();
}
