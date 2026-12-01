/**
 * 笔记页 —— 复盘笔记与研究记录，随账号同步。
 */

import { el, store, toast } from '../core/store';
import type { Note } from '../core/types';

function newId(): string {
  return `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function render(host: HTMLElement): Promise<() => void> {
  const list = el('div', { class: 'col' });
  const editor = el('textarea', { class: 'textarea', placeholder: '记录你的复盘思路、交易计划与结论…' });
  const titleInput = el('input', { class: 'input', placeholder: '标题' });
  const tagInput = el('input', { class: 'input', placeholder: '标签（逗号分隔）' });

  let editingId: string | null = null;

  function renderList(): void {
    const notes = [...store.get().notes].sort((a, b) => b.updatedAt - a.updatedAt);
    list.replaceChildren();
    if (!notes.length) {
      list.append(el('div', { class: 'empty' }, ['还没有笔记，在右侧写第一条吧']));
      return;
    }
    for (const n of notes) {
      list.append(
        el('div', { class: 'card', style: { cursor: 'pointer' }, onclick: () => loadNote(n.id) }, [
          el('div', { class: 'card__title' }, [
            el('span', {}, [n.title || '未命名笔记']),
            el('span', { class: 'sp' }, [new Date(n.updatedAt).toLocaleString('zh-CN')]),
          ]),
          el('div', { class: 'page__sub', style: { whiteSpace: 'pre-wrap' } }, [
            (n.content || '').slice(0, 120) + ((n.content || '').length > 120 ? '…' : ''),
          ]),
          n.tags.length
            ? el('div', { class: 'row', style: { marginTop: '8px' } }, n.tags.map((t) => el('span', { class: 'tag' }, [t])))
            : null,
        ]),
      );
    }
  }

  function loadNote(id: string): void {
    const n = store.get().notes.find((x) => x.id === id);
    if (!n) return;
    editingId = id;
    titleInput.value = n.title;
    editor.value = n.content;
    tagInput.value = n.tags.join(',');
  }

  function resetEditor(): void {
    editingId = null;
    titleInput.value = '';
    editor.value = '';
    tagInput.value = '';
  }

  async function save(): Promise<void> {
    const title = titleInput.value.trim();
    const content = editor.value;
    if (!title && !content) {
      toast('请填写标题或内容', 'warn');
      return;
    }
    const tags = tagInput.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    const notes = [...store.get().notes];
    const idx = notes.findIndex((n) => n.id === editingId);
    if (idx >= 0) {
      notes[idx] = { ...notes[idx], title, content, tags, updatedAt: Date.now() };
    } else {
      notes.unshift({ id: newId(), title, content, tags, createdAt: Date.now(), updatedAt: Date.now() });
    }
    store.set({ notes });
    await store.pushCloud();
    toast('已保存', 'ok');
    resetEditor();
    renderList();
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['笔记']),
      el('span', { class: 'page__sub' }, ['复盘笔记与研究记录，登录后自动同步到全部设备']),
    ]),
    el('div', { class: 'grid grid--2' }, [
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['我的笔记', el('span', { class: 'sp' }, [`${store.get().notes.length} 条`])]),
        list,
      ]),
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['编辑']),
        el('div', { class: 'col' }, [
          titleInput,
          tagInput,
          editor,
          el('div', { class: 'row' }, [
            el('button', { class: 'btn btn--primary', onclick: () => void save() }, ['保存']),
            el('button', { class: 'btn', onclick: resetEditor }, ['新建']),
            el('button', {
              class: 'btn btn--danger',
              onclick: () => {
                if (!editingId) return;
                store.set({ notes: store.get().notes.filter((n) => n.id !== editingId) });
                void store.pushCloud();
                resetEditor();
                renderList();
              },
            }, ['删除']),
          ]),
        ]),
      ]),
    ]),
  );

  renderList();
  return () => undefined;
}
