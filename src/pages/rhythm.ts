/**
 * 节奏页 —— 市场情绪、赚钱效应与涨停梯队。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { openStock } from '../core/nav';
import { startPolling } from '../core/polling';
import { sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtOrDash, fmtPct, pctClass } from './table';

/** 涨停梯队列定义；连板是运行时派生字段 _consecutive */
const LADDER_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '名称', dir: 'asc' },
  { key: '_consecutive', label: '连板', dir: 'desc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'amount', label: '封单资金', dir: 'desc' },
  { key: 'industry', label: '所属行业', dir: 'asc' },
];

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');
  /** 涨停梯队默认不排序（保持接口给出的连板梯队顺序），点表头后才排 */
  let ladderSort: SortState = { key: '', dir: 'desc' };

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const r = await api.getMarketRhythm();
      const stat = (k: string, v: string, cls = '') =>
        el('div', { class: 'stat' }, [
          el('div', { class: 'stat__k' }, [k]),
          el('div', { class: `stat__v num ${cls}` }, [v]),
        ]);
      /** 上游不可用时显示「—」，不用 0 冒充 */
      const n = (v: number | null | undefined, suffix = ''): string =>
        v === null || v === undefined || !Number.isFinite(v) ? '—' : `${Number(v).toFixed(1)}${suffix}`;

      const ladderHost = el('div');
      /** 绘制涨停梯队；点表头只重绘，不请求接口 */
      const paintLadder = () => {
        ladderHost.replaceChildren(
          el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              sortableThead(LADDER_COLUMNS, ladderSort, (next) => {
                ladderSort = next;
                paintLadder();
              }),
              el('tbody', {}, sortRows(r.limitUpLeaders, ladderSort).map((q) =>
                el('tr', {
                  // 个股行双击打开详情（K线 + 分时），与行情表交互一致
                  ondblclick: () => openStock(q.secid),
                  title: '双击查看个股 K 线与分时',
                  style: { cursor: 'pointer' },
                }, [
                  el('td', {}, [q.name]),
                  el('td', { class: 'num up' }, [String((q as unknown as { _consecutive?: number })._consecutive ?? 1)]),
                  el('td', { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
                  el('td', { class: 'num' }, [fmtAmount(q.amount)]),
                  el('td', {}, [q.industry ?? '—']),
                ]),
              )),
            ]),
          ]),
        );
      };

      body.replaceChildren(
        el('div', { class: 'grid grid--4', style: { marginBottom: '12px' } }, [
          stat('涨停家数', fmtOrDash(r.limitUp, 0), 'up'),
          stat('跌停家数', fmtOrDash(r.limitDown, 0), 'down'),
          stat('炸板家数', fmtOrDash(r.brokenLimit, 0)),
          stat('最高连板', fmtOrDash(r.maxConsecutive, 0), 'up'),
          stat('赚钱效应', n(r.moneyEffect, '%'), r.moneyEffect !== null && r.moneyEffect >= 50 ? 'up' : 'down'),
          stat('封板率', n(r.sealRate, '%')),
          stat('上涨家数', fmtOrDash(r.advancers, 0), 'up'),
          stat('下跌家数', fmtOrDash(r.decliners, 0), 'down'),
        ]),
        el('div', { class: 'grid grid--2' }, [
          el('div', { class: 'card' }, [
            el('div', { class: 'card__title' }, ['涨停梯队']),
            ladderHost,
          ]),
          el('div', { class: 'card' }, [
            el('div', { class: 'card__title' }, ['热门行业']),
            el('div', { class: 'col' },
              r.hotIndustries.length
                ? r.hotIndustries.map((h) =>
                    el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
                      el('span', {}, [h.name]),
                      el('span', { class: 'row' }, [
                        el('span', { class: 'tag' }, [`${h.limitUp} 只涨停`]),
                        el('span', { class: `num ${pctClass(h.pct)}` }, [fmtPct(h.pct)]),
                      ]),
                    ]),
                  )
                : [el('div', { class: 'empty' }, ['暂无数据'])],
            ),
          ]),
        ]),
      );
      paintLadder();
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['节奏']),
      el('span', { class: 'page__sub' }, ['市场情绪温度：涨停梯队、赚钱效应与封板率']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  return startPolling(() => void load(), 60_000, 'rhythm');
}
