/**
 * 统计页 —— 全市场涨跌分布与板块统计。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { fmtAmount, fmtOrDash, fmtPct, pctClass } from './table';

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  let timer: number | null = null;

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const [rhythm, industry, concept] = await Promise.all([
        api.getMarketRhythm(),
        api.getBoards('industry'),
        api.getBoards('concept'),
      ]);
      // 涨幅榜与跌幅榜必须**分别**取：
      // 只取一份「按涨幅倒序」的列表时，跌幅榜只能从这份列表里挑负值，
      // 而涨幅前 100 只几乎全是正的 —— 跌幅榜于是恒为空（普跌日也显示 0 只）。
      const [gainers, losers] = await Promise.all([
        api.getList('all', { sort: 'pct', size: 100 }),
        api.getList('all', { sort: 'pct', size: 100, asc: true }),
      ]);
      const list = gainers;

      const bucket = (label: string, items: typeof list.items, cls: string) =>
        el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [label, el('span', { class: 'sp' }, [`${items.length} 只`])]),
          el('div', { class: 'col' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [
                el('tr', {}, [el('th', {}, ['名称']), el('th', {}, ['涨跌幅']), el('th', {}, ['成交额'])]),
              ]),
              el(
                'tbody',
                {},
                items.slice(0, 12).map((q) =>
                  el('tr', {}, [
                    el('td', {}, [q.name]),
                    el('td', { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
                    el('td', { class: 'num' }, [fmtAmount(q.amount)]),
                  ]),
                ),
              ),
            ]),
          ]),
        ]);

      const boardTable = (rows: typeof industry, title: string) =>
        el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [title]),
          el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', {}, ['板块']),
                  el('th', {}, ['涨跌幅']),
                  el('th', {}, ['成交额']),
                  el('th', {}, ['涨/跌']),
                  el('th', {}, ['领涨股']),
                ]),
              ]),
              el(
                'tbody',
                {},
                rows.slice(0, 15).map((b) =>
                  el('tr', {}, [
                    el('td', {}, [b.name]),
                    el('td', { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el('td', { class: 'num' }, [fmtAmount(b.amount)]),
                    el('td', { class: 'num' }, [`${b.upCount}/${b.downCount}`]),
                    el('td', {}, [`${b.leaderName} ${fmtPct(b.leaderPct)}`]),
                  ]),
                ),
              ),
            ]),
          ]),
        ]);

      body.replaceChildren(
        el('div', { class: 'grid grid--4', style: { marginBottom: '12px' } }, [
          el('div', { class: 'stat' }, [
            el('div', { class: 'stat__k' }, ['上涨家数']),
            el('div', { class: 'stat__v num up' }, [fmtOrDash(rhythm.advancers, 0)]),
          ]),
          el('div', { class: 'stat' }, [
            el('div', { class: 'stat__k' }, ['下跌家数']),
            el('div', { class: 'stat__v num down' }, [fmtOrDash(rhythm.decliners, 0)]),
          ]),
          el('div', { class: 'stat' }, [
            el('div', { class: 'stat__k' }, ['涨停 / 跌停']),
            el('div', { class: 'stat__v num' }, [`${fmtOrDash(rhythm.limitUp, 0)} / ${fmtOrDash(rhythm.limitDown, 0)}`]),
          ]),
          el('div', { class: 'stat' }, [
            el('div', { class: 'stat__k' }, ['赚钱效应']),
            el('div', { class: 'stat__v num' }, [fmtOrDash(rhythm.moneyEffect, 1, '%')]),
          ]),
        ]),
        el('div', { class: 'grid grid--2', style: { marginBottom: '12px' } }, [
          bucket('涨幅前列', list.items.filter((q) => q.pct > 0).slice(0, 12), 'up'),
          bucket('跌幅前列', losers.items.filter((q) => q.pct < 0).slice(0, 12), 'down'),
        ]),
        el('div', { class: 'grid grid--2' }, [boardTable(industry, '行业板块'), boardTable(concept, '概念板块')]),
      );
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['统计']),
      el('span', { class: 'page__sub' }, ['全市场涨跌分布与板块强弱统计']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  timer = window.setInterval(() => void load(), 90_000);
  return () => {
    if (timer) window.clearInterval(timer);
  };
}
