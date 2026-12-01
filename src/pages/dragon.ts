/**
 * 龙虎榜页 —— 上榜个股、买卖净额与上榜原因。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import type { DragonTigerRow } from '../core/types';
import { fmtAmount, fmtPct, pctClass } from './table';

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  let timer: number | null = null;

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const rows = await api.getDragonTiger();
      const thead = el('thead', {}, [
        el('tr', {}, [
          el('th', {}, ['名称/代码']),
          el('th', {}, ['上榜原因']),
          el('th', {}, ['买入额']),
          el('th', {}, ['卖出额']),
          el('th', {}, ['净买入']),
          el('th', {}, ['买入占比']),
          el('th', {}, ['换手率']),
          el('th', {}, ['涨跌幅']),
        ]),
      ]);
      const tbody = el('tbody');
      for (const r of rows) {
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
            el('td', { class: 'num' }, [`${r.buyRatio.toFixed(2)}%`]),
            el('td', { class: 'num' }, [`${r.turnover.toFixed(2)}%`]),
            el('td', { class: `num ${pctClass(r.pct)}` }, [fmtPct(r.pct)]),
          ]),
        );
      }
      body.replaceChildren(el('div', { class: 'tbl-wrap' }, [el('table', { class: 'tbl' }, [thead, tbody])]));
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
  timer = window.setInterval(() => void load(), 120_000);
  return () => {
    if (timer) window.clearInterval(timer);
  };
}

export type { DragonTigerRow };
