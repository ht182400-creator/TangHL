/**
 * 多选下拉（自绘浮层）
 * ------------------------------------------------------------------
 * 为什么不用原生 `<select multiple>`：
 *   1) 原生多选框在 Windows 上**永远以列表框形态展开**（高度写死），
 *      收起时就是一个大空白方框 —— 这正是「界面上有个空白框」的来源；
 *   2) 展开弹层由系统渲染，背景固定白底，深色主题下浅色字会看不清
 *      （与已修的 `color-scheme` 是同一类问题，但多选框连收起态都不可控）。
 *
 * 这里统一自绘：收起时是一个触发按钮（显示已选项），展开时是带勾选框的浮层。
 * 与原版的「点击展开浮层 + 勾选」交互一致。
 */

import { el } from '../core/store';

export interface MultiSelectOption {
  value: string;
  label: string;
  /** 不可选（如需要更高档位） */
  disabled?: boolean;
  /** 悬浮说明 */
  title?: string;
}

export interface MultiSelectHandle {
  /** 根节点（挂到工具条上） */
  root: HTMLElement;
  /** 当前选中值 */
  getSelected(): string[];
  /** 设置选中值（不触发回调） */
  setSelected(values: string[]): void;
  /** 设置触发按钮的悬浮说明（用于显示「已选 N 个 / 上限 M」） */
  setTitle(text: string): void;
  /** 关闭浮层 */
  close(): void;
  /** 页面卸载时移除全局监听 */
  destroy(): void;
}

/**
 * 创建多选下拉。
 *
 * @param opts.options   选项
 * @param opts.selected  初始选中
 * @param opts.onChange  选中变化回调
 * @param opts.placeholder 未选中时的按钮文案
 * @param opts.width    触发按钮宽度（px）
 */
export function multiSelect(opts: {
  options: MultiSelectOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  width?: number;
}): MultiSelectHandle {
  let selected = new Set(opts.selected);

  const label = el('span', { class: 'ms__btn-label' });
  const caret = el('span', { class: 'ms__caret' }, ['▾']);
  const trigger = el('button', {
    class: 'ms__btn',
    type: 'button',
    onclick: (e: Event) => {
      e.stopPropagation();
      toggle();
    },
  }, [label, caret]);

  const panel = el('div', { class: 'ms__panel' });
  const root = el('div', { class: 'ms' }, [trigger, panel]);
  if (opts.width) root.style.width = `${opts.width}px`;

  /* ------------------------------ 选项行 ------------------------------ */

  const boxes: HTMLInputElement[] = [];
  for (const o of opts.options) {
    const box = el('input', { type: 'checkbox', class: 'ms__box' });
    box.checked = selected.has(o.value);
    box.disabled = !!o.disabled;
    boxes.push(box);
    const row = el('label', {
      class: 'ms__row' + (o.disabled ? ' is-disabled' : ''),
      title: o.title ?? '',
    }, [
      box,
      el('span', { class: 'ms__name' }, [o.label]),
    ]);
    box.addEventListener('change', () => {
      if (box.checked) selected.add(o.value);
      else selected.delete(o.value);
      syncLabel();
      opts.onChange([...selected]);
    });
    panel.append(row);
  }

  /* ------------------------------ 交互 ------------------------------ */

  function open(): void {
    root.classList.add('is-open');
    document.addEventListener('click', onDocClick, true);
  }

  function close(): void {
    root.classList.remove('is-open');
    document.removeEventListener('click', onDocClick, true);
  }

  /** 页面卸载时移除全局监听，避免反复切页造成 keydown 监听器累积 */
  function destroy(): void {
    close();
    document.removeEventListener('keydown', onKey);
  }

  function toggle(): void {
    if (root.classList.contains('is-open')) close();
    else open();
  }

  function onDocClick(e: MouseEvent): void {
    if (!root.contains(e.target as Node)) close();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') close();
  }
  document.addEventListener('keydown', onKey);

  /* ------------------------------ 触发按钮 ------------------------------ */

  function syncLabel(): void {
    const names = opts.options.filter((o) => selected.has(o.value)).map((o) => o.label);
    if (!names.length) {
      label.textContent = opts.placeholder ?? '未选择';
      label.classList.add('is-empty');
      return;
    }
    label.classList.remove('is-empty');
    const shown = names.slice(0, 2).join('、');
    label.textContent = names.length > 2 ? `${shown} 等 ${names.length} 项` : shown;
    label.title = names.join('、');
  }

  syncLabel();

  return {
    root,
    getSelected: () => [...selected],
    setSelected(values: string[]): void {
      selected = new Set(values);
      boxes.forEach((b, i) => {
        b.checked = selected.has(opts.options[i].value);
      });
      syncLabel();
    },
    setTitle(text: string): void {
      trigger.title = text;
    },
    close,
    destroy,
  };
}
