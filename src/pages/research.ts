/**
 * 投研页 —— 行业图谱 / 行业全景 / 板块龙头 / 智能检索。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { openStock } from '../core/nav';
import { fmtAmount, fmtPct, pctClass } from './table';

type Tab = 'graph' | 'panorama' | 'leader' | 'search';

export async function render(host: HTMLElement): Promise<() => void> {
  let tab: Tab = 'graph';
  let industry = '';

  const body = el('div');
  const input = el('input', { class: 'input', placeholder: '检索行业、产品、概念相关研报与资讯', style: { width: '320px' } });

  const tabs = el('div', { class: 'seg' });
  const TABS: { id: Tab; name: string }[] = [
    { id: 'graph', name: '行业图谱' },
    { id: 'panorama', name: '行业全景' },
    { id: 'leader', name: '板块龙头' },
    { id: 'search', name: '智能检索' },
  ];
  for (const t of TABS) {
    tabs.append(
      el('button', {
        class: tab === t.id ? 'is-on' : '',
        onclick: () => {
          tab = t.id;
          tabs.querySelectorAll('button').forEach((b) => b.classList.remove('is-on'));
          (tabs.querySelector(`button:nth-child(${TABS.indexOf(t) + 1})`) as HTMLElement)?.classList.add('is-on');
          void refresh();
        },
      }, [t.name]),
    );
  }

  async function refresh(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      if (tab === 'graph') {
        const graph = await api.getIndustryGraph();
        const byLevel = new Map<string, typeof graph.nodes>();
        for (const n of graph.nodes) {
          const list = byLevel.get(n.level === 1 ? '行业板块' : '概念板块') ?? [];
          list.push(n);
          byLevel.set(n.level === 1 ? '行业板块' : '概念板块', list);
        }
        const cols = (title: string, nodes: typeof graph.nodes) =>
          el('div', { class: 'card' }, [
            el('div', { class: 'card__title' }, [title, el('span', { class: 'sp' }, [`${nodes.length}`])]),
            el('div', { class: 'tbl-wrap', style: { maxHeight: '460px' } }, [
              el('table', { class: 'tbl' }, [
                el('thead', {}, [
                  el('tr', {}, [
                    el('th', {}, ['名称']),
                    el('th', {}, ['涨跌幅']),
                    el('th', {}, ['成交额']),
                    el('th', {}, ['成分数']),
                    el('th', {}, ['领涨股']),
                  ]),
                ]),
                el(
                  'tbody',
                  {},
                  nodes.slice(0, 80).map((n) =>
                    el('tr', {
                      // 点击板块 → 切到「行业全景」并选中该板块，查看详细成分股
                      onclick: () => {
                        industry = n.name;
                        tab = 'panorama';
                        tabs.querySelectorAll('button').forEach((b) => b.classList.remove('is-on'));
                        (tabs.querySelector('button:nth-child(2)') as HTMLElement)?.classList.add('is-on');
                        void refresh();
                      },
                      title: '点击查看成分股',
                      style: { cursor: 'pointer' },
                    }, [
                      el('td', {}, [n.name]),
                      el('td', { class: `num ${pctClass(n.pct)}` }, [fmtPct(n.pct)]),
                      el('td', { class: 'num' }, [fmtAmount(n.amount)]),
                      el('td', { class: 'num' }, [String(n.count)]),
                      el('td', {}, [`${n.leader} ${fmtPct(n.leaderPct)}`]),
                    ]),
                  ),
                ),
              ]),
            ]),
          ]);
        body.replaceChildren(el('div', { class: 'grid grid--2' }, [cols('行业板块', byLevel.get('行业板块') ?? []), cols('概念板块', byLevel.get('概念板块') ?? [])]));
        return;
      }

      if (tab === 'panorama') {
        const boards = await api.getBoards('industry');
        const sel = el('select', { class: 'select', 'aria-label': '选择行业' }, boards.map((b) => el('option', { value: b.name }, [b.name])));
        sel.addEventListener('change', () => {
          industry = sel.value;
          void refresh();
        });
        if (!industry) industry = boards[0]?.name ?? '';
        sel.value = industry;
        const p = await api.getIndustryPanorama(industry);
        body.replaceChildren(
          el('div', { class: 'row', style: { marginBottom: '10px' } }, [el('span', { class: 'page__sub' }, ['选择行业']), sel]),
          el('div', { class: 'card', style: { marginBottom: '12px' } }, [el('div', { class: 'page__sub' }, [p.summary])]),
          el('div', { class: 'card', style: { marginBottom: '12px' } }, [
            el('div', { class: 'card__title' }, ['产业链分布']),
            el('div', { class: 'row' }, p.chain.map((c) => el('span', { class: 'tag' }, [`${c.stage} · ${c.name} ${fmtPct(c.pct)}`]))),
          ]),
          el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [
                el('tr', {}, [el('th', {}, ['名称']), el('th', {}, ['最新价']), el('th', {}, ['涨跌幅']), el('th', {}, ['成交额'])]),
              ]),
              el(
                'tbody',
                {},
                p.members.slice(0, 60).map((m) =>
                  el('tr', {
                    // 成分股双击打开个股详情（K线 + 分时），与行情表一致
                    ondblclick: () => openStock(m.secid),
                    title: '双击查看个股详情',
                    style: { cursor: 'pointer' },
                  }, [
                    el('td', {}, [`${m.name} `, el('span', { class: 'tbl__code' }, [m.code])]),
                    el('td', { class: 'num' }, [m.price.toFixed(2)]),
                    el('td', { class: `num ${pctClass(m.pct)}` }, [fmtPct(m.pct)]),
                    el('td', { class: 'num' }, [fmtAmount(m.amount)]),
                  ]),
                ),
              ),
            ]),
          ]),
        );
        return;
      }

      if (tab === 'leader') {
        const boards = await api.getBoards('industry');
        const top = [...boards].sort((a, b) => b.pct - a.pct).slice(0, 20);
        body.replaceChildren(
          el('div', { class: 'tbl-wrap' }, [
            el('table', { class: 'tbl' }, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', {}, ['行业']),
                  el('th', {}, ['涨跌幅']),
                  el('th', {}, ['领涨股']),
                  el('th', {}, ['领涨幅']),
                  el('th', {}, ['主力净流入']),
                ]),
              ]),
              el(
                'tbody',
                {},
                top.map((b) =>
                  el('tr', {}, [
                    el('td', {}, [b.name]),
                    el('td', { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el('td', {}, [b.leaderName]),
                    el('td', { class: `num ${pctClass(b.leaderPct)}` }, [fmtPct(b.leaderPct)]),
                    el('td', { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? 'up' : 'down'}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === undefined
                        ? '—'
                        : fmtAmount(b.mainNetInflow),
                    ]),
                  ]),
                ),
              ),
            ]),
          ]),
        );
        return;
      }

      // 智能检索
      const q = input.value.trim();
      if (!q) {
        body.replaceChildren(el('div', { class: 'empty' }, ['输入关键词后按「检索」，例如「白酒 提价」「储能 政策」']));
        return;
      }
      const docs = await api.researchSearch(q, 20);
      body.replaceChildren(
        el('div', { class: 'col' },
          docs.length
            ? docs.map((d) =>
                el('div', { class: 'card' }, [
                  el('div', { class: 'card__title' }, [
                    el('span', { style: { whiteSpace: 'normal' } }, [d.title]),
                    el('span', { class: 'sp' }, [`${d.source} · ${new Date(d.publishedAt).toLocaleDateString('zh-CN')}`]),
                  ]),
                  el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [d.snippet]),
                ]),
              )
            : [el('div', { class: 'empty' }, ['没有检索到相关内容'])],
        ),
      );
    } catch (e) {
      body.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['投研']),
      el('span', { class: 'page__sub' }, ['行业结构、产业链与公开信息检索']),
      el('div', { class: 'page__tools' }, [
        input,
        el('button', { class: 'btn btn--sm btn--primary', onclick: () => void refresh() }, ['检索']),
        tabs,
      ]),
    ]),
    body,
  );

  await refresh();
  return () => undefined;
}
