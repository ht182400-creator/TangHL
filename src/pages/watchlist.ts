/**
 * 自选页 —— 分组管理 + 自选列表。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { openStock } from '../core/nav';
import { renderQuoteTable } from './table';

export async function render(host: HTMLElement): Promise<() => void> {
  let activeGroup = store.get().watchGroups[0]?.id ?? 'default';
  let timer: number | null = null;

  const groupBar = el('div', { class: 'row' });
  const tableHost = el('div');

  function renderGroups(): void {
    groupBar.replaceChildren();
    for (const g of store.get().watchGroups) {
      groupBar.append(
        el('span', {
          class: 'chip' + (g.id === activeGroup ? ' is-on' : ''),
          onclick: () => {
            activeGroup = g.id;
            renderGroups();
            void refresh();
          },
        }, [`${g.name} (${g.secids.length})`]),
      );
    }
    groupBar.append(
      el('span', {
        class: 'chip',
        onclick: () => {
          const name = prompt('新建自选分组名称');
          if (!name) return;
          const id = `g_${Date.now().toString(36)}`;
          store.set({ watchGroups: [...store.get().watchGroups, { id, name, secids: [] }] });
          activeGroup = id;
          renderGroups();
          void refresh();
        },
      }, ['＋ 新建分组']),
    );
    groupBar.append(
      el('span', {
        class: 'chip',
        onclick: async () => {
          const group = store.get().watchGroups.find((g) => g.id === activeGroup);
          if (!group) return;
          const q = prompt('输入要加入自选的代码或名称');
          if (!q) return;
          const hits = await api.searchSymbols(q, 5);
          if (!hits.length) {
            toast('未找到匹配标的', 'warn');
            return;
          }
          const secids = store.get().watchGroups.map((g) =>
            g.id === activeGroup ? { ...g, secids: [...new Set([...g.secids, hits[0].secid])] } : g,
          );
          store.set({ watchGroups: secids });
          await store.pushCloud();
          void refresh();
        },
      }, ['＋ 添加标的']),
    );
  }

  async function refresh(): Promise<void> {
    const group = store.get().watchGroups.find((g) => g.id === activeGroup);
    const secids = group?.secids ?? [];
    if (!secids.length) {
      tableHost.replaceChildren(el('div', { class: 'empty' }, ['该分组暂无自选，点击「＋ 添加标的」开始']));
      return;
    }
    tableHost.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const quotes = await api.getQuotes(secids);
      tableHost.replaceChildren(
        renderQuoteTable(quotes, {
          watchable: true,
          // 点行 = 打开该股 K 线详情；取消自选请点行首的 ☆（行内按钮，不冒泡）
          onRow: (q) => openStock(q.secid),
        }),
      );
    } catch (e) {
      tableHost.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['自选']),
      el('span', { class: 'page__sub' }, ['自选随账号同步，五端通用']),
    ]),
    groupBar,
    el('div', { style: { height: '12px' } }),
    tableHost,
  );

  renderGroups();
  await refresh();

  timer = window.setInterval(() => void refresh(), 15_000);
  return () => {
    if (timer) window.clearInterval(timer);
  };
}
