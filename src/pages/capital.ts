/**
 * 资金监控页 —— 全市场主力净流入排行 + 个股资金流明细。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { startPolling } from '../core/polling';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtPct, pctClass } from './table';

/** 资金监控板块表列定义；缺失的主力净流入排末尾，不冒充 0 */
const BOARD_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '板块', dir: 'asc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'mainNetInflow', label: '主力净流入', dir: 'desc' },
  { key: 'amount', label: '成交额', dir: 'desc' },
  { key: 'upCount', label: '涨/跌家数', dir: 'desc' },
  { key: 'leaderName', label: '领涨股', dir: 'asc' },
];

export async function render(host: HTMLElement): Promise<() => void> {
  const body = el('div');

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      // 用行业板块的主力净流入排行近似全市场资金流向（板块接口自带主力净流入）
      const boards = await api.getBoards('industry');
      // 上游降级时拿不到板块主力净流入：这时不能把 null 当 0 排序，
      // 也不能继续叫「主力净流入排行」——改为按成交额排序并如实标注。
      const hasFlow = boards.some((b) => b.mainNetInflow !== null && b.mainNetInflow !== undefined);
      /** 东财主通道被限流时，资金列来自新浪成分股聚合，必须如实标注口径 */
      const aggregated = boards.some((b) => b.flowSource === 'sina-aggregated');
      const sorted = hasFlow
        ? [...boards].sort((a, b) => (b.mainNetInflow ?? 0) - (a.mainNetInflow ?? 0))
        : [...boards].sort((a, b) => b.amount - a.amount);
      const top = sorted.slice(0, 20);
      const bottom = [...sorted].reverse().slice(0, 10);

      // 两张表数据不同（净流入前列 / 后列），各自独立维护排序状态
      const boardTable = (rows: typeof boards, title: string) => {
        let state: SortState = { ...DEFAULT_SORT };
        const host = el('div');
        const paint = () => {
          host.replaceChildren(
            el('div', { class: 'tbl-wrap' }, [
              el('table', { class: 'tbl' }, [
                sortableThead(BOARD_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el('tbody', {}, sortRows(rows, state).map((b) =>
                  el('tr', {}, [
                    el('td', {}, [b.name]),
                    el('td', { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el('td', { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? 'up' : 'down'}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === undefined
                        ? '—'
                        : fmtAmount(b.mainNetInflow),
                    ]),
                    el('td', { class: 'num' }, [fmtAmount(b.amount)]),
                    el('td', { class: 'num' }, [`${b.upCount}/${b.downCount}`]),
                    el('td', {}, [`${b.leaderName} ${fmtPct(b.leaderPct)}`]),
                  ]),
                )),
              ]),
            ]),
          );
        };
        const card = el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [title]),
          host,
        ]);
        paint();
        return card;
      };

      const children: HTMLElement[] = [];
      if (!hasFlow) {
        children.push(
          el('div', { class: 'page__sub', style: { marginBottom: '10px' } }, [
            '当前上游未提供板块主力净流入，榜单已改为按成交额排序，「主力净流入」列显示「—」。',
          ]),
        );
      } else if (aggregated) {
        children.push(
          el('div', { class: 'page__sub', style: { marginBottom: '10px' } }, [
            '东财主通道暂不可用：主力净流入取自新浪资金流，按成交额前 20 大成分股聚合（口径偏保守，非上游原值）。',
          ]),
        );
      }
      children.push(
        el('div', { class: 'grid grid--2' }, [
          boardTable(top, hasFlow ? '主力净流入前列板块' : '成交额前列板块'),
          boardTable(bottom, hasFlow ? '主力净流出前列板块' : '成交额靠后板块'),
        ]),
      );
      body.replaceChildren(...children);
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['资金监控']),
      el('span', { class: 'page__sub' }, ['按板块统计的主力资金净流入 / 净流出排行']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  return startPolling(() => void load(), 60_000, 'capital');
}
