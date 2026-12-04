/**
 * 龙虎榜页 —— 上榜个股、买卖净额与上榜原因。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { startPolling } from '../core/polling';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import type { DragonTigerRow } from '../core/types';
import { fmtAmount, fmtOrDash, fmtPct, pctClass } from './table';

/** 龙虎榜列定义；文本列升序、金额与比例列降序 */
const DRAGON_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '名称/代码', dir: 'asc' },
  { key: 'reason', label: '上榜原因', dir: 'asc' },
  { key: 'buyAmount', label: '买入额', dir: 'desc' },
  { key: 'sellAmount', label: '卖出额', dir: 'desc' },
  { key: 'netAmount', label: '净买入', dir: 'desc' },
  { key: 'buyRatio', label: '买入占比', dir: 'desc' },
  { key: 'turnover', label: '换手率', dir: 'desc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
];

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  /** 排序状态放 render 作用域，轮询刷新后保留 */
  let dragonSort: SortState = { ...DEFAULT_SORT };

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const rows = await api.getDragonTiger();
      const host = el('div');
      const paint = () => {
        const tbody = el('tbody');
        for (const r of sortRows(rows, dragonSort)) {
          tbody.append(
            el('tr', {}, [
              el('td', {}, [
                el('div', { class: 'tbl__name' }, [
                  el('span', {}, [r.name]),
                  el('span', { class: 'tbl__code' }, [r.code]),
                ]),
              ]),
              el('td', { style: { textAlign: 'left', whiteSpace: 'normal', maxWidth: '260px' } }, [r.reason || '—']),
              el('td', { class: 'num' }, [fmtAmount(r.buyAmount)]),
              el('td', { class: 'num' }, [fmtAmount(r.sellAmount)]),
              el('td', { class: `num ${r.netAmount >= 0 ? 'up' : 'down'}` }, [fmtAmount(r.netAmount)]),
              // 上游可能缺买入占比/换手率：显示「—」而非 crash（原 toFixed 无兜底）
              el('td', { class: 'num' }, [fmtOrDash(r.buyRatio, 2, '%')]),
              el('td', { class: 'num' }, [fmtOrDash(r.turnover, 2, '%')]),
              el('td', { class: `num ${pctClass(r.pct)}` }, [fmtPct(r.pct)]),
            ]),
          );
        }
        host.replaceChildren(el('div', { class: 'tbl-wrap' }, [
          el('table', { class: 'tbl' }, [
            sortableThead(DRAGON_COLUMNS, dragonSort, (next) => {
              dragonSort = next;
              paint();
            }),
            tbody,
          ]),
        ]));
      };
      paint();
      body.replaceChildren(host);
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['龙虎榜']),
      el('span', { class: 'page__sub' }, ['每日公开披露的异动个股与席位买卖情况']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  return startPolling(() => void load(), 120_000, 'dragon');
}

export type { DragonTigerRow };
