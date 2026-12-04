/**
 * 行情页 —— 全市场列表，支持板块切换、排序与搜索。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { openStock } from '../core/nav';
import { columnsFromConfig, loadQuoteTable, QUOTE_COLUMNS } from './table';

const BOARDS: { id: string; name: string }[] = [
  { id: 'all', name: '沪深京 A 股' },
  { id: 'sh', name: '沪市主板' },
  { id: 'sz', name: '深市主板' },
  { id: 'cyb', name: '创业板' },
  { id: 'kcb', name: '科创板' },
  { id: 'bj', name: '北交所' },
  { id: 'hs300', name: '沪深 300' },
  { id: 'zz500', name: '中证 500' },
  { id: 'index', name: '指数' },
  { id: 'etf', name: '场内基金' },
];

const SORTS: { id: string; name: string }[] = [
  { id: 'pct', name: '涨跌幅' },
  { id: 'name', name: '名称' },
  { id: 'price', name: '最新价' },
  { id: 'change', name: '涨跌额' },
  { id: 'amount', name: '成交额' },
  { id: 'volume', name: '成交量' },
  { id: 'turnover', name: '换手率' },
  { id: 'volumeRatio', name: '量比' },
  { id: 'pe', name: '市盈率' },
  { id: 'pb', name: '市净率' },
  { id: 'marketCap', name: '总市值' },
  { id: 'amplitude', name: '振幅' },
  { id: 'year', name: '年初至今' },
];

export async function render(host: HTMLElement): Promise<() => void> {
  let board = 'all';
  let sort = 'pct';
  let asc = false;

  const tabs = el('div', { class: 'row' });
  const sortSel = el('select', {
    class: 'select',
    'aria-label': '排序字段',
    onchange: (e: Event) => {
      sort = (e.target as HTMLSelectElement).value;
      asc = false;
      void refresh();
    },
  }, SORTS.map((s) => el('option', { value: s.id }, [s.name])));

  const body = el('div');
  const search = el('input', {
    class: 'input',
    placeholder: '搜索代码或名称',
    oninput: (e: Event) => {
      const q = (e.target as HTMLInputElement).value.trim();
      if (!q) {
        result.replaceChildren(listHost);
        return;
      }
      void api
        .searchSymbols(q, 30)
        .then((items) => {
          result.replaceChildren(
            el('div', { class: 'empty' }, [`「${q}」匹配 ${items.length} 个结果`]),
          );
        })
        .catch(() => undefined);
    },
  });

  for (const b of BOARDS) {
    tabs.append(
      el('span', {
        class: 'chip' + (b.id === board ? ' is-on' : ''),
        dataset: { board: b.id },
        onclick: (e: Event) => {
          board = b.id;
          tabs.querySelectorAll('.chip').forEach((c) => c.classList.remove('is-on'));
          (e.currentTarget as HTMLElement).classList.add('is-on');
          void refresh();
        },
      }, [b.name]),
    );
  }

  const listHost = el('div');
  const result = el('div');
  result.append(listHost);

  let cleanup: (() => void) | null = null;
  async function refresh(): Promise<void> {
    cleanup?.();
    // 点行 = 打开该股的 K 线详情（官网行为）。之前这里没有 onRow，
    // 点任何一行都没反应 —— 于是「看不了个股 K 线详情」。
    cleanup = await loadQuoteTable(listHost, board, {
      sort,
      asc,
      size: 60,
      watchable: true,
      columns: columnsFromConfig(store.get().quoteColumns),
      onRow: (q) => openStock(q.secid),
      // 表头点击后同步顶部下拉框（服务端排序字段以列 key 为准）
      onSortChange: (next) => {
        sort = next.key;
        asc = next.dir === 'asc';
        sortSel.value = SORTS.some((s) => s.id === sort) ? sort : '';
      },
    });
  }

  /* ------------------------------ 动态列配置 ------------------------------ */
  /*
   * 官网权益表 Pro 及以上有「行情动态列配置」。
   * 此前 Web 版只有档位里的一个功能 id，没有任何界面 —— 属于「有名字没功能」。
   * 这里实现成真的：勾选显示哪些列、上下调顺序，配置存到全局状态（本地持久化）。
   */

  const colPanel = el('div', { class: 'colpop' });
  let colPanelOpen = false;

  function currentConfig(): { visible: string[]; order: string[] } {
    const cfg = store.get().quoteColumns;
    const visible = cfg.visible.filter((k) => QUOTE_COLUMNS.some((c) => c.key === k));
    const order = cfg.order.filter((k) => QUOTE_COLUMNS.some((c) => c.key === k));
    for (const c of QUOTE_COLUMNS) {
      if (!order.includes(c.key)) order.push(c.key);
    }
    return { visible, order };
  }

  function saveConfig(cfg: { visible: string[]; order: string[] }): void {
    store.set({ quoteColumns: cfg });
    void refresh();
  }

  function renderColPanel(): void {
    const cfg = currentConfig();
    const visible = new Set(cfg.visible);
    const rows = QUOTE_COLUMNS.map((c, idx) => {
      const on = visible.has(c.key);
      return el('div', { class: 'colpop__row' }, [
        el('label', { class: 'colpop__label' }, [
          el('input', {
            type: 'checkbox',
            checked: on,
            onchange: (e: Event) => {
              const checked = (e.target as HTMLInputElement).checked;
              const next = new Set(currentConfig().visible);
              if (checked) next.add(c.key);
              else next.delete(c.key);
              // 「名称/代码」必须留着，否则表里只剩数字
              if (!next.has('name')) {
                (e.target as HTMLInputElement).checked = true;
                toast('「名称/代码」列不能隐藏', 'warn');
                return;
              }
              saveConfig({ visible: [...next], order: currentConfig().order });
              renderColPanel();
            },
          }),
          el('span', {}, [c.label]),
        ]),
        el('span', { class: 'colpop__btns' }, [
          el('button', {
            class: 'btn btn--sm',
            disabled: idx === 0,
            title: '上移',
            onclick: () => {
              const order = currentConfig().order;
              const at = order.indexOf(c.key);
              if (at <= 0) return;
              [order[at - 1], order[at]] = [order[at], order[at - 1]];
              saveConfig({ visible: currentConfig().visible, order });
              renderColPanel();
            },
          }, ['↑']),
          el('button', {
            class: 'btn btn--sm',
            disabled: idx === QUOTE_COLUMNS.length - 1,
            title: '下移',
            onclick: () => {
              const order = currentConfig().order;
              const at = order.indexOf(c.key);
              if (at < 0 || at >= order.length - 1) return;
              [order[at + 1], order[at]] = [order[at], order[at + 1]];
              saveConfig({ visible: currentConfig().visible, order });
              renderColPanel();
            },
          }, ['↓']),
        ]),
      ]);
    });

    colPanel.replaceChildren(
      el('div', { class: 'colpop__head' }, [
        el('b', {}, ['列设置']),
        el('span', { style: { flex: '1' } }),
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            const all = QUOTE_COLUMNS.map((c) => c.key);
            saveConfig({ visible: all, order: all });
            renderColPanel();
            toast('已恢复默认列', 'info');
          },
        }, ['恢复默认']),
      ]),
      el('div', { class: 'colpop__list' }, rows),
    );
  }

  const colBtn = el('button', {
    class: 'btn btn--sm',
    onclick: (e: Event) => {
      e.stopPropagation();
      colPanelOpen = !colPanelOpen;
      colPanel.classList.toggle('is-open', colPanelOpen);
      if (colPanelOpen) renderColPanel();
    },
  }, ['列设置']);

  const colWrap = el('div', { class: 'colpop__wrap' }, [colBtn, colPanel]);
  if (!store.hasFeature('dynamicColumns')) {
    colWrap.replaceChildren(
      el('button', {
        class: 'btn btn--sm',
        title: '行情动态列配置需要 Pro 及以上会员',
        onclick: () => toast('行情动态列配置需要 Pro 及以上会员', 'warn'),
      }, ['列设置']),
    );
  }

  // 点面板外部关闭
  const onDocClick = (e: MouseEvent): void => {
    if (!colPanelOpen) return;
    if (colWrap.contains(e.target as Node)) return;
    colPanelOpen = false;
    colPanel.classList.remove('is-open');
  };
  document.addEventListener('click', onDocClick);

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['行情']),
      el('span', { class: 'page__sub' }, ['沪深京全市场实时行情，可加入自选或拖入布局窗格']),
      el('div', { class: 'page__tools' }, [search, sortSel, colWrap]),
    ]),
    tabs,
    el('div', { style: { height: '12px' } }),
    result,
  );

  await refresh();
  return () => {
    cleanup?.();
    document.removeEventListener('click', onDocClick);
  };
}
