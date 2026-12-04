/**
 * 投研页 —— 行业图谱 / 行业全景 / 板块龙头 / 智能检索。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { openStock } from '../core/nav';
import { DEFAULT_SORT, sortMembers, sortRows, type MemberSortKey, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtPct, pctClass } from './table';

/** 行业全景成分股表最多展示多少只（接口可能返回全行业几百只） */
const MEMBER_LIMIT = 60;

/** 成分股表的四列定义；key 与排序工具的字段一一对应，dir 是新列的默认方向 */
const MEMBER_COLUMNS: SortColumn<MemberSortKey>[] = [
  { key: 'name', label: '名称', dir: 'asc' },
  { key: 'price', label: '最新价', dir: 'desc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'amount', label: '成交额', dir: 'desc' },
];

/** 行业图谱列：名称升序，其余数值列降序 */
const GRAPH_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '名称', dir: 'asc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'amount', label: '成交额', dir: 'desc' },
  { key: 'count', label: '成分数', dir: 'desc' },
  { key: 'leader', label: '领涨股', dir: 'asc' },
];

/** 板块龙头的列：领涨股是文本列，其余数值列降序 */
const LEADER_COLUMNS: SortColumn<string>[] = [
  { key: 'name', label: '行业', dir: 'asc' },
  { key: 'pct', label: '涨跌幅', dir: 'desc' },
  { key: 'leaderName', label: '领涨股', dir: 'asc' },
  { key: 'leaderPct', label: '领涨幅', dir: 'desc' },
  { key: 'mainNetInflow', label: '主力净流入', dir: 'desc' },
];

/**
 * 行业图谱表最多展示多少只板块。
 * 原来限 80 行，但概念板块有 800+ 个，其余只能滚动看到；
 * 现在表格高度撑满视口，行上限放大到覆盖全量（留余量防接口膨胀）。
 */
const GRAPH_LIMIT = 2000;
/** 板块龙头表最多展示多少个板块 */
const LEADER_LIMIT = 20;

type Tab = 'graph' | 'panorama' | 'leader' | 'search';

/**
 * 渲染投研页。
 * 页面切换会销毁重建，因此从个股详情返回时，shell 传入的 params 负责恢复
 * 「上次看的 Tab + 选中的行业」；左轨直接点进来时 params 为空，保持默认。
 */
export async function render(host: HTMLElement, params: Record<string, unknown> = {}): Promise<() => void> {
  /** 从返回条带回的 Tab（白名单校验，防止非法值落到默认分支外） */
  const wantTab = params.tab;
  let tab: Tab = wantTab === 'graph' || wantTab === 'panorama' || wantTab === 'leader' || wantTab === 'search'
    ? wantTab
    : 'graph';
  /** 从返回条带回的选中行业；个股详情返回时用它恢复到原行业全景 */
  let industry = typeof params.industry === 'string' ? params.industry : '';
  /** 成分股表当前排序状态；放在 render 作用域，切 Tab / 切行业时保留 */
  let memberSort: SortState = { ...DEFAULT_SORT };
  /** 行业图谱两张表共用排序状态（行业板块/概念板块切法一致） */
  let graphSort: SortState = { ...DEFAULT_SORT };
  /** 板块龙头表排序状态 */
  let leaderSort: SortState = { ...DEFAULT_SORT };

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
    // 默认取消图谱专属的「撑满视口」布局，只有 graph tab 才加回来
    host.classList.remove('page--graph');
    body.className = '';
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      if (tab === 'graph') {
        // 让表格区吃掉视口剩余高度，消除卡片下方的空白
        host.classList.add('page--graph');
        body.className = 'research__body--graph';
        const graph = await api.getIndustryGraph();
        const byLevel = new Map<string, typeof graph.nodes>();
        for (const n of graph.nodes) {
          const list = byLevel.get(n.level === 1 ? '行业板块' : '概念板块') ?? [];
          list.push(n);
          byLevel.set(n.level === 1 ? '行业板块' : '概念板块', list);
        }
        // 两张表共用一个排序状态：点任一表头，两表同步重绘保持一致
        const groups = [
          { title: '行业板块', nodes: byLevel.get('行业板块') ?? [] },
          { title: '概念板块', nodes: byLevel.get('概念板块') ?? [] },
        ];
        const hosts = groups.map(() => el('div', { class: 'research__table-host' }));
        const cells = groups.map((g, i) => el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [g.title, el('span', { class: 'sp' }, [`${g.nodes.length}`])]),
          hosts[i],
        ]));
        const paintAll = () => {
          groups.forEach((g, i) => {
            const rows = sortRows(g.nodes, graphSort).slice(0, GRAPH_LIMIT);
            hosts[i].replaceChildren(
              el('div', { class: 'tbl-wrap' }, [
                el('table', { class: 'tbl' }, [
                  sortableThead(GRAPH_COLUMNS, graphSort, (next) => {
                    graphSort = next;
                    paintAll();
                  }),
                  el('tbody', {}, rows.map((n) =>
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
                  )),
                ]),
              ]),
            );
          });
        };
        body.replaceChildren(el('div', { class: 'grid grid--2' }, cells));
        paintAll();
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

        // 表格宿主：点表头排序时只重绘这里，不再请求接口（避免闪烁与重复流量）
        const tableHost = el('div');

        /**
         * 绘制成分股表。
         * 表头四列都可点：当前排序列带箭头 + is-sorted 高亮，其余列显示可点击提示。
         * 排序在前端对已取到的数组做，双击行打开个股详情的逻辑保持不变。
         */
        function paintMemberTable(): void {
          try {
            const rows = sortMembers(p.members, memberSort).slice(0, MEMBER_LIMIT);
            const thead = sortableThead(MEMBER_COLUMNS, memberSort, (next) => {
              memberSort = next;
              paintMemberTable();
            });
            const tbody = el('tbody', {}, rows.map((m) =>
              el('tr', {
                // 成分股双击打开个股详情（K线 + 分时），并带上树形返回路径：
                // 「投研」回行业图谱、「行业名」回行业全景并恢复本次选中行业
                ondblclick: () => openStock(m.secid, [
                  { label: '投研', pageId: 'research', params: { tab: 'graph' } },
                  { label: industry || '行业全景', pageId: 'research', params: { tab: 'panorama', industry } },
                  { label: m.name },
                ]),
                title: '双击查看个股详情（可沿顶部路径返回本行业）',
                style: { cursor: 'pointer' },
              }, [
                el('td', {}, [`${m.name} `, el('span', { class: 'tbl__code' }, [m.code])]),
                el('td', { class: 'num' }, [m.price.toFixed(2)]),
                el('td', { class: `num ${pctClass(m.pct)}` }, [fmtPct(m.pct)]),
                el('td', { class: 'num' }, [fmtAmount(m.amount)]),
              ]),
            ));
            tableHost.replaceChildren(el('div', { class: 'tbl-wrap' }, [el('table', { class: 'tbl' }, [thead, tbody])]));
          } catch (e) {
            // 排序是本地纯计算，正常不会失败；若失败保留原表格并显示友好提示
            tableHost.replaceChildren(el('div', { class: 'empty' }, ['表格排序失败，请刷新页面重试']));
            console.error('[research] 成分股表排序异常', e);
          }
        }

        body.replaceChildren(
          el('div', { class: 'row', style: { marginBottom: '10px' } }, [el('span', { class: 'page__sub' }, ['选择行业']), sel]),
          el('div', { class: 'card', style: { marginBottom: '12px' } }, [el('div', { class: 'page__sub' }, [p.summary])]),
          el('div', { class: 'card', style: { marginBottom: '12px' } }, [
            el('div', { class: 'card__title' }, ['产业链分布']),
            el('div', { class: 'row' }, p.chain.map((c) => el('span', { class: 'tag' }, [`${c.stage} · ${c.name} ${fmtPct(c.pct)}`]))),
          ]),
          tableHost,
        );
        paintMemberTable();
        return;
      }

      if (tab === 'leader') {
        const boards = await api.getBoards('industry');
        const top = [...boards].sort((a, b) => b.pct - a.pct).slice(0, LEADER_LIMIT);
        const host = el('div');
        const paint = () => {
          host.replaceChildren(
            el('div', { class: 'tbl-wrap' }, [
              el('table', { class: 'tbl' }, [
                sortableThead(LEADER_COLUMNS, leaderSort, (next) => {
                  leaderSort = next;
                  paint();
                }),
                el('tbody', {}, sortRows(top, leaderSort).map((b) =>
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
                )),
              ]),
            ]),
          );
        };
        body.replaceChildren(host);
        paint();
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
  return () => host.classList.remove('page--graph');
}
