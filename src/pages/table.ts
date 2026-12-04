/**
 * 糖葫芦 Web 版 · 可复用行情表格
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { sortRows, sortValue, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import type { QuoteColumnConfig } from '../core/store';
import type { Quote } from '../core/types';

// 格式化口径集中在 core/format.ts；这里导入供本文件使用并重导出，保持既有 import 路径不变
import { fmtPct, fmtNum, fmtOrDash, fmtAmount, pctClass } from '../core/format';
export { fmtPct, fmtNum, fmtOrDash, fmtAmount, pctClass };

export interface Column {
  key: string;
  label: string;
  width?: string;
  align?: 'left' | 'right';
  render?: (q: Quote) => string;
  /** 是否参与排序 */
  sort?: boolean;
}

export const QUOTE_COLUMNS: Column[] = [
  { key: 'name', label: '名称/代码', sort: true },
  { key: 'price', label: '最新价', sort: true, render: (q) => fmtNum(q.price) },
  { key: 'pct', label: '涨跌幅', sort: true, render: (q) => fmtPct(q.pct) },
  { key: 'change', label: '涨跌额', sort: true, render: (q) => fmtNum(q.change) },
  { key: 'volume', label: '成交量', sort: true, render: (q) => fmtAmount(q.volume) },
  { key: 'amount', label: '成交额', sort: true, render: (q) => fmtAmount(q.amount) },
  { key: 'turnover', label: '换手率', sort: true, render: (q) => `${fmtOrDash(q.turnover)}%` },
  { key: 'volumeRatio', label: '量比', sort: true, render: (q) => fmtOrDash(q.volumeRatio) },
  { key: 'pe', label: '市盈率', sort: true, render: (q) => (q.pe ? fmtNum(q.pe) : '—') },
  { key: 'pb', label: '市净率', sort: true, render: (q) => (q.pb ? fmtNum(q.pb) : '—') },
  { key: 'marketCap', label: '总市值', sort: true, render: (q) => fmtAmount(q.marketCap) },
  { key: 'amplitude', label: '振幅', sort: true, render: (q) => `${fmtNum((q.high - q.low) / Math.max(q.prevClose, 0.0001) * 100)}%` },
];

/**
 * 按动态列配置生成列数组。
 * - 顺序取 `cfg.order`，只保留 `cfg.visible` 里的列；
 * - 配置里没提到的新列（后续新增指标）补在末尾，避免新列凭空消失；
 * - 「名称/代码」列始终保留 —— 否则表里只剩数字，看不出是哪只票。
 */
export function columnsFromConfig(cfg?: QuoteColumnConfig | null): Column[] {
  if (!cfg) return QUOTE_COLUMNS;
  const visible = new Set(cfg.visible);
  const byKey = new Map(QUOTE_COLUMNS.map((c) => [c.key, c]));
  const out: Column[] = [];
  for (const key of cfg.order ?? []) {
    const col = byKey.get(key);
    if (col && visible.has(key)) out.push(col);
  }
  for (const col of QUOTE_COLUMNS) {
    if (!out.some((c) => c.key === col.key) && visible.has(col.key)) out.push(col);
  }
  if (!out.some((c) => c.key === 'name')) {
    const nameCol = byKey.get('name');
    if (nameCol) out.unshift(nameCol);
  }
  return out;
}

export interface QuoteTableOptions {
  columns?: Column[];
  /** 行点击回调 */
  onRow?: (q: Quote) => void;
  /** 行双击回调 */
  onRowDbl?: (q: Quote) => void;
  /** 是否显示收藏按钮 */
  watchable?: boolean;
  emptyText?: string;
  /**
   * 数据来自降级通道。
   * 降级通道（新浪）的「市盈率」是**静态**口径，主通道（东财 f9）是**动态**口径，
   * 两者不是同一指标，必须在表头上标出来，否则用户会把两套口径当成同一列比较。
   */
  degraded?: boolean;
  /**
   * 前端排序配置。不传则表头不可点（用于一次性返回全部数据的表格）。
   * `state` 为当前排序状态，`onSort` 由调用方更新状态并重绘表格。
   */
  clientSort?: { state: SortState; onSort: (next: SortState) => void };
  /**
   * 服务端排序配置。用于分页行情列表：表头可点击，但只把排序意图回调给页面，
   * 由页面重新拉全量数据，避免「只排当前页」造成误判。
   */
  serverSort?: { state: SortState; onSort: (next: SortState) => void };
  /** 服务端排序方向 */
  asc?: boolean;
  /** 表头点击后通知页面更新排序状态并刷新（服务端排序模式） */
  onSortChange?: (next: SortState) => void;
}

/** 把行情列定义转成可排序表头列；派生列 amplitude 需自定义取值 */
function quoteSortColumns(cols: Column[]): SortColumn<string>[] {
  return cols.map((c) => ({
    key: c.key,
    label: c.label,
    // 名称文本升序；涨跌幅等数值列降序
    dir: c.key === 'name' || c.key === 'leaderName' ? 'asc' : 'desc',
    sortable: c.sort !== false,
  }));
}

/** 行情表排序取值：amplitude 是派生字段，其余直接取列值 */
function quoteSortValue(q: Quote, key: string): string | number | null {
  if (key === 'amplitude') {
    const denom = Math.max(q.prevClose, 0.0001);
    const v = ((q.high - q.low) / denom) * 100;
    return Number.isFinite(v) ? v : null;
  }
  return sortValue(q, key);
}

/**
 * 降级通道下需要改表头的列。
 * 口径文案由数据自带的 `peCaliber` 决定，而不是写死——
 * 写死等于假设「降级一定是新浪」，一旦换备用通道就会说错话。
 */
const degradedCaliberLabel = (key: string, rows: Quote[]): string | undefined => {
  if (key === 'pe') {
    const caliber = rows.find((r) => r.peCaliber)?.peCaliber;
    return caliber === 'static' ? '市盈率(静)' : '市盈率(动)';
  }
  if (key === 'volumeRatio') return '量比(缺)';
  return undefined;
};

export function renderQuoteTable(rows: Quote[], opts: QuoteTableOptions = {}): HTMLElement {
  const cols = opts.columns ?? QUOTE_COLUMNS;
  // 没显式传 degraded 时，从行自身推断（api 层会把列表级降级标记打到每一行）
  const degraded = opts.degraded ?? rows.some((r) => r.degraded === true);
  const labelOf = (c: Column): string =>
    (degraded ? degradedCaliberLabel(c.key, rows) : undefined) ?? c.label;
  // 前端排序：只有传了 sort 配置才启用（行情列表走服务端排序，不能只排当前页）
  const ordered = opts.clientSort ? sortRows(rows, opts.clientSort.state, quoteSortValue) : rows;
  const sortCfg = opts.clientSort ?? opts.serverSort;
  const thead = sortCfg
    ? sortableThead(quoteSortColumns(cols), sortCfg.state, sortCfg.onSort)
    : el('thead', {}, [
        el('tr', {}, cols.map((c) =>
          el('th', { style: c.width ? { width: c.width } : undefined }, [labelOf(c)]),
        )),
      ]);

  const tbody = el('tbody');
  if (!rows.length) {
    tbody.append(el('tr', {}, [el('td', { colspan: String(cols.length) }, [el('div', { class: 'empty' }, [opts.emptyText ?? '暂无数据'])])]));
  }

  for (const q of ordered) {
    const tr = el('tr', {
      onclick: () => opts.onRow?.(q),
      ondblclick: () => opts.onRowDbl?.(q),
      style: { cursor: opts.onRow || opts.onRowDbl ? 'pointer' : 'default' },
    });
    for (const c of cols) {
      if (c.key === 'name') {
        const watched = store.isWatched(q.secid);
        tr.append(
          el('td', {}, [
            el('div', { class: 'tbl__name' }, [
              opts.watchable
                ? el('span', {
                    class: 'chip',
                    style: { height: '18px', padding: '0 6px', fontSize: '11px' },
                    title: watched ? '取消自选' : '加入自选',
                    onclick: (e: MouseEvent) => {
                      e.stopPropagation();
                      store.toggleWatch(q.secid);
                      toast(watched ? '已移出自选' : '已加入自选', watched ? 'info' : 'ok');
                    },
                  }, [watched ? '★' : '☆'])
                : null,
              el('span', {}, [q.name]),
              el('span', { class: 'tbl__code' }, [q.code]),
            ]),
          ]),
        );
        continue;
      }
      const text = c.render ? c.render(q) : String((q as unknown as Record<string, unknown>)[c.key] ?? '');
      const cls = c.key === 'pct' || c.key === 'change' ? pctClass(q.pct) : '';
      // 盘前无成交价时，最新价显示的是昨收 —— 必须标出来，
      // 否则用户会把它当成当日实时价。
      if (c.key === 'price' && q.stale) {
        tr.append(el('td', {
          class: 'num',
          title: '当前尚未开盘，显示的是上一交易日收盘价',
        }, [
          text,
          el('span', { class: 'tbl__stale' }, ['昨收']),
        ]));
        continue;
      }
      tr.append(el('td', { class: `${cls} num` }, [text]));
    }
    tbody.append(tr);
  }

  return el('div', { class: 'tbl-wrap' }, [el('table', { class: 'tbl' }, [thead, tbody])]);
}

/** 拉取行情列表并渲染 */
export async function loadQuoteTable(
  host: HTMLElement,
  board: string,
  opts: QuoteTableOptions & { sort?: string; size?: number } = {},
): Promise<() => void> {
  const wrap = el('div');
  const loading = el('div', { class: 'empty' }, ['加载中…']);
  // 注意：wrap 必须挂到 host 上，否则表格渲染完成也不会出现在页面里
  wrap.append(loading);
  host.append(wrap);

  let sort = opts.sort ?? 'pct';
  let asc = opts.asc ?? false;
  let page = 1;
  const size = opts.size ?? 50;

  async function load(): Promise<void> {
    try {
      const data = await api.getList(board, { sort, page, size, asc });
      loading.remove();
      wrap.replaceChildren(
        renderQuoteTable(data.items, {
          ...opts,
          degraded: data.degraded === true,
          // 表头可点：点击后回调页面重新拉全量数据（服务端排序），不只对当前页排序
          serverSort: opts.onSortChange
            ? {
                state: { key: sort, dir: asc ? 'asc' : 'desc' },
                onSort: (next) => {
                  sort = next.key;
                  asc = next.dir === 'asc';
                  page = 1;
                  opts.onSortChange?.(next);
                  void load();
                },
              }
            : undefined,
          onRow: (q) => {
            opts.onRow?.(q);
          },
        }),
      );
      // 降级提示：来源 + 口径差异必须让用户看见，不能只在响应体里躺着。
      if (data.degraded) {
        const src = data.source === 'sina' ? '新浪' : data.source ?? '备用通道';
        const caliber = data.items.find((q) => q.peCaliber)?.peCaliber;
        const peNote =
          caliber === 'static'
            ? '市盈率为静态口径（主通道为动态）'
            : '市盈率口径与主通道一致';
        wrap.prepend(
          el('div', {
            class: 'tbl__src',
            title: `主通道暂不可用（${data.degradedReason ?? '未知原因'}），当前数据取自${src}公开通道`,
          }, [`降级数据源 ${src} · ${peNote} · 量比缺失显示「—」`]),
        );
      }
      wrap.append(
        el('div', { class: 'row', style: { justifyContent: 'flex-end', padding: '8px 4px' } }, [
          el('button', {
            class: 'btn btn--sm',
            onclick: () => {
              if (page > 1) {
                page--;
                void load();
              }
            },
          }, ['上一页']),
          el('span', { class: 'page__sub' }, [`第 ${page} 页 / 共 ${data.total} 只`]),
          el('button', {
            class: 'btn btn--sm',
            onclick: () => {
              page++;
              void load();
            },
          }, ['下一页']),
        ]),
      );
    } catch (e) {
      loading.textContent = `加载失败：${(e as Error).message}`;
    }
  }

  void load();
  return () => wrap.remove();
}
