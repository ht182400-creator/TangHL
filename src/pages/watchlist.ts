/**
 * 自选页 —— 分组管理 + 自选列表。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { openStock } from '../core/nav';
import { startPolling } from '../core/polling';
import { subscribeQuotes } from '../core/quoteStream';
import { DEFAULT_SORT, type SortState } from '../core/tableSort';
import { renderQuoteTable } from './table';

export async function render(host: HTMLElement): Promise<() => void> {
  let activeGroup = store.get().watchGroups[0]?.id ?? 'default';
  /** SSE 推送订阅与轮询兜底（applyLive 统一管理，随分组切换重建） */
  let stopStream: (() => void) | null = null;
  let stopPoll: (() => void) | null = null;
  /** 自选表排序状态；SSE 推送重绘时沿用，不会被重置 */
  let tableSort: SortState = { ...DEFAULT_SORT };

  const groupBar = el('div', { class: 'row' });
  const tableHost = el('div');

  /** 渲染自选表；点表头与 SSE 推送都走这里，排序状态统一 */
  function paintTable(quotes: Parameters<typeof renderQuoteTable>[0]): void {
    tableHost.replaceChildren(
      renderQuoteTable(quotes, {
        watchable: true,
        // 点行 = 打开该股 K 线详情；取消自选请点行首的 ☆（行内按钮，不冒泡）
        onRow: (q) => openStock(q.secid),
        clientSort: {
          state: tableSort,
          onSort: (next) => {
            tableSort = next;
            paintTable(quotes);
          },
        },
      }),
    );
  }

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
            applyLive(); // 分组切换 → 重建订阅（applyLive 在下方定义，onclick 运行时可用）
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
          applyLive();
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
          applyLive(); // 新标的加入 → 重建订阅让推送覆盖它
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
      paintTable(quotes);
    } catch (e) {
      tableHost.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  /**
   * 行情数据通道管理（P2 SSE 通道）：
   * 首选 /api/stream/quotes 服务端推送（5s 节流 + 心跳，比原 15s 轮询更新更及时）；
   * SSE 连不上时 onFallback 自动回退 15s 轮询。分组切换 / 加标的时重建订阅。
   */
  function applyLive(): void {
    stopStream?.();
    stopStream = null;
    stopPoll?.();
    stopPoll = null;
    const group = store.get().watchGroups.find((g) => g.id === activeGroup);
    const secids = group?.secids ?? [];
    if (!secids.length) return; // 空分组无需订阅
    stopStream = subscribeQuotes(
      secids,
      (quotes) => paintTable(quotes),
      () => {
        // SSE 不可用（端点失败/代理断流）→ 回退轮询兜底
        stopPoll = startPolling(() => void refresh(), 15_000, 'watchlist');
      },
    );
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
  applyLive();

  return () => {
    stopStream?.();
    stopPoll?.();
  };
}
