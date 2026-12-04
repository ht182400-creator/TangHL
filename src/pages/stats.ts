/**
 * 统计页 —— 全市场涨跌分布与板块统计。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { startPolling } from '../core/polling';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtOrDash, fmtPct, pctClass } from './table';

/** 板块统计表列定义；「涨/跌」是派生列，按上涨家数排 */
const BOARD_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '板块', dir: 'asc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'amount', label: '成交额', dir: 'desc' },
  { key: 'upCount', label: '涨/跌', dir: 'desc' },
  { key: 'leaderName', label: '领涨股', dir: 'asc' },
];

/** 板块表最多展示多少行 */
const BOARD_LIMIT = 15;

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  /** 行业/概念板块表共用排序状态；放 render 作用域，轮询刷新后保留 */
  let boardSort: SortState = { ...DEFAULT_SORT };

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

      const boardTable = (rows: typeof industry, title: string) => {
        const host = el('div');
        const paint = () => {
          host.replaceChildren(
            el('div', { class: 'tbl-wrap' }, [
              el('table', { class: 'tbl' }, [
                sortableThead(BOARD_COLUMNS, boardSort, (next) => {
                  boardSort = next;
                  // 两张板块表共用状态：通过外部 paintAll 同步重绘（见下方赋值）
                  paintAll();
                }),
                el('tbody', {}, sortRows(rows, boardSort).slice(0, BOARD_LIMIT).map((b) =>
                  el('tr', {}, [
                    el('td', {}, [b.name]),
                    el('td', { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el('td', { class: 'num' }, [fmtAmount(b.amount)]),
                    el('td', { class: 'num' }, [`${b.upCount}/${b.downCount}`]),
                    el('td', {}, [`${b.leaderName} ${fmtPct(b.leaderPct)}`]),
                  ]),
                )),
              ]),
            ]),
          );
        };
        return { card: el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [title]),
          host,
        ]), paint };
      };
      const industryTable = boardTable(industry, '行业板块');
      const conceptTable = boardTable(concept, '概念板块');
      // 两张表共用状态：点任一表头都通过这里同步重绘（回调闭包在点击时才求值）
      let paintAll = () => undefined;
      paintAll = () => {
        industryTable.paint();
        conceptTable.paint();
      };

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
        el('div', { class: 'grid grid--2' }, [industryTable.card, conceptTable.card]),
      );
      paintAll();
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
  return startPolling(() => void load(), 90_000, 'stats');
}
