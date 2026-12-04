/**
 * 筛选器页 —— 可视化条件筛选
 * ------------------------------------------------------------------
 * 条件行 = 字段 + 比较符 + 数值；前端在全市场快照中做命中筛选，
 * 条件数量受会员配额 screenerConditions 限制。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { openStock } from '../core/nav';
import { matchQuote, type ScreenerFieldKey } from '../core/screenerRule';
import { DEFAULT_SORT, type SortState } from '../core/tableSort';
import { renderQuoteTable, fmtAmount } from './table';
import type { AgentMessage, Quote } from '../core/types';

/** 可筛选字段 */
type FieldKey = ScreenerFieldKey;

const FIELDS: { id: FieldKey; name: string; unit: string }[] = [
  { id: 'price', name: '最新价', unit: '元' },
  { id: 'pct', name: '涨跌幅', unit: '%' },
  { id: 'turnover', name: '换手率', unit: '%' },
  { id: 'volumeRatio', name: '量比', unit: '' },
  { id: 'pe', name: '市盈率', unit: '' },
  { id: 'pb', name: '市净率', unit: '' },
  { id: 'amount', name: '成交额', unit: '元' },
  { id: 'marketCap', name: '总市值', unit: '元' },
];

const OPS: { id: string; name: string }[] = [
  { id: '>', name: '大于 >' },
  { id: '<', name: '小于 <' },
  { id: '>=', name: '大于等于 ≥' },
  { id: '<=', name: '小于等于 ≤' },
  { id: '=', name: '等于 =' },
];

interface Condition {
  field: FieldKey;
  op: string;
  value: number;
}

/** 单页上限（后端 /api/list 每页最多 500 条） */
const PAGE_SIZE = 500;
const MARKET_LIMIT = 3000;

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  const conditions: Condition[] = [];
  let quotes: Quote[] = [];
  let loading = false;

  /* ------------------------------ 条件区 ------------------------------ */

  const condHost = el('div', { class: 'col' });
  const countLabel = el('span', { class: 'page__sub num' }, ['条件 0']);
  const resultLabel = el('span', { class: 'page__sub num' }, ['命中 0 只']);

  function conditionLimit(): number {
    return store.get().tier?.quota.screenerConditions ?? 0;
  }

  function fieldOf(id: FieldKey): (typeof FIELDS)[number] {
    return FIELDS.find((f) => f.id === id) ?? FIELDS[0];
  }

  function renderConditions(): void {
    countLabel.textContent = `条件 ${conditions.length} / ${conditionLimit()}`;
    if (!conditions.length) {
      condHost.replaceChildren(el('div', { class: 'empty' }, ['还没有筛选条件，点击「添加条件」开始']));
      return;
    }
    condHost.replaceChildren(
      ...conditions.map((c, idx) => {
        const fieldSel = el('select', { class: 'select', 'aria-label': '筛选字段' }, FIELDS.map((f) =>
          el('option', { value: f.id, selected: f.id === c.field }, [f.name]),
        ));
        fieldSel.addEventListener('change', () => {
          conditions[idx].field = fieldSel.value as FieldKey;
          apply();
        });

        const opSel = el('select', { class: 'select', 'aria-label': '比较方式' }, OPS.map((o) =>
          el('option', { value: o.id, selected: o.id === c.op }, [o.name]),
        ));
        opSel.addEventListener('change', () => {
          conditions[idx].op = opSel.value;
          apply();
        });

        const valInput = el('input', {
          class: 'input',
          type: 'number',
          value: String(c.value),
          'aria-label': `条件 ${idx + 1} 的阈值`,
          style: { width: '120px' },
          oninput: (e: Event) => {
            const v = Number((e.target as HTMLInputElement).value);
            if (Number.isFinite(v)) {
              conditions[idx].value = v;
              apply();
            }
          },
        }) as HTMLInputElement;

        return el('div', { class: 'row' }, [
          el('span', { class: 'page__sub' }, [`条件 ${idx + 1}`]),
          fieldSel,
          opSel,
          valInput,
          el('span', { class: 'page__sub' }, [fieldOf(c.field).unit]),
          // 金额类阈值是「元」为单位的原始值，直接摆在界面上是 100000000 这种数字，
          // 这里补一个人类可读的换算，避免用户怀疑是不是写错了单位。
          fieldOf(c.field).unit === '元' && Math.abs(c.value) >= 1e4
            ? el('span', { class: 'page__sub num' }, [`≈ ${fmtAmount(c.value)}`])
            : null,
          el('button', {
            class: 'btn btn--sm btn--danger',
            onclick: () => {
              conditions.splice(idx, 1);
              renderConditions();
              apply();
            },
          }, ['删除']),
        ]);
      }),
    );
  }

  /* ------------------------------ 筛选逻辑 ------------------------------ */

  /**
   * 字段值为 0 时是否算「有数据」与命中判定，统一在 src/core/screenerRule.ts，
   * 与服务端 Agent（server/screenerRule.mjs）同口径 ——
   * 否则同一个条件在「筛选器」页和「Agent 生成」里命中数不一样。
   */
  function match(q: Quote, c: Condition): boolean {
    return matchQuote(q, c);
  }

  const tableHost = el('div');
  /** 筛选结果表排序状态；条件变化时保留 */
  let tableSort: SortState = { ...DEFAULT_SORT };

  function apply(): void {
    if (!quotes.length) {
      tableHost.replaceChildren(el('div', { class: 'empty' }, ['暂无行情数据']));
      resultLabel.textContent = '命中 0 只';
      return;
    }
    const rows = conditions.length ? quotes.filter((q) => conditions.every((c) => match(q, c))) : quotes;
    resultLabel.textContent = `命中 ${rows.length} 只（样本 ${quotes.length} 只）`;
    const shown = rows.slice(0, 300);
    const paint = () => {
      tableHost.replaceChildren(
        renderQuoteTable(shown, {
          watchable: true,
          emptyText: '没有符合条件的标的',
          onRow: (q) => {
            // 点行 = 打开该股 K 线详情（官网行为）；之前只弹一句 toast，等于没有下一步
            openStock(q.secid);
          },
          clientSort: {
            state: tableSort,
            onSort: (next) => {
              tableSort = next;
              paint();
            },
          },
        }),
      );
    };
    paint();
  }

  /* ------------------------------ 数据加载 ------------------------------ */

  async function fetchMarket(): Promise<Quote[]> {
    const out: Quote[] = [];
    let page = 1;
    while (out.length < MARKET_LIMIT && page <= 10) {
      const data = await api.getList('all', { sort: 'amount', page, size: PAGE_SIZE });
      if (!data.items.length) break;
      out.push(...data.items);
      if (out.length >= data.total) break;
      page++;
    }
    return out;
  }

  async function load(): Promise<void> {
    if (loading) return;
    loading = true;
    tableHost.replaceChildren(el('div', { class: 'empty' }, ['加载全市场行情…']));
    try {
      quotes = await fetchMarket();
      apply();
    } catch (e) {
      tableHost.replaceChildren(el('div', { class: 'empty' }, [`行情加载失败：${(e as Error).message}`]));
    } finally {
      loading = false;
    }
  }

  /* ------------------------------ Agent 生成条件 ------------------------------ */

  const agentOut = el('div', { class: 'col' });

  const agentBtn = el('button', {
    class: 'btn btn--sm',
    onclick: () => {
      if (!store.hasFeature('ai')) {
        toast('AI 生成筛选条件需要 Pro+ 及以上会员', 'warn');
        return;
      }
      if (store.agentQuotaLeft() <= 0) {
        toast('本月 Agent 对话次数已用完，升级会员可提升额度', 'warn');
        return;
      }
      const desc = conditions.length
        ? conditions.map((c) => `${fieldOf(c.field).name} ${c.op} ${c.value}`).join('，')
        : '暂无';
      // 诉求与「可用字段清单」必须分开写：服务端只按诉求段判断用户点名了哪些字段，
      // 否则清单里的每个字段都会被当成用户要求的字段。
      const prompt = `【用户诉求】生成一组全市场股票筛选条件\n`
        + `【可用字段】${FIELDS.map((f) => f.name).join('、')}\n`
        + `【比较符】>、<、>=、<=、=\n`
        + `【已有条件】${desc}\n`
        + `【要求】请给出每个条件的阈值，并说明为什么选这个阈值。`;
      agentBtn.textContent = '生成中…';
      agentOut.replaceChildren(el('div', { class: 'page__sub' }, ['正在生成…']));
      const msg: AgentMessage = { role: 'user', content: prompt, ts: Date.now() };
      store.consumeAgent();
      void api
        .agentChat([msg], { activePage: 'screener' })
        .then((res) => {
          const parts: HTMLElement[] = [el('div', { class: 'msg msg--bot' }, [res.reply])];
          if (res.tools?.length) {
            parts.push(el('div', { class: 'msg__tools' }, res.tools.map((t) => el('span', { class: 'tag' }, [`⚙ ${t}`]))));
          }
          agentOut.replaceChildren(...parts);
          // 服务端把生成的条件一并返回 → 直接落到条件行，用户不用自己抄一遍
          const filters = (res.filters ?? []).filter(
            (f) => FIELDS.some((x) => x.id === f.key) && OPS.some((o) => o.id === f.op) && Number.isFinite(f.value),
          );
          if (!filters.length) return;
          const limit = conditionLimit();
          const usable = filters.slice(0, Math.max(0, limit));
          if (!usable.length) {
            toast('当前档位的筛选条件额度为 0，无法落地 Agent 生成的条件', 'warn');
            return;
          }
          conditions.splice(0, conditions.length, ...usable.map((f) => ({
            field: f.key as FieldKey,
            op: f.op,
            value: f.value,
          })));
          renderConditions();
          apply();
          if (usable.length < filters.length) {
            toast(`已落地 ${usable.length} 条条件（当前档位上限 ${limit} 条，其余未添加）`, 'warn');
          } else {
            toast(`已生成并应用 ${usable.length} 条筛选条件`, 'ok');
          }
        })
        .catch((e) => {
          agentOut.replaceChildren(el('div', { class: 'msg msg--bot' }, [`生成失败：${(e as Error).message}`]));
        })
        .finally(() => {
          agentBtn.textContent = '用 Agent 生成条件';
        });
    },
  }, ['用 Agent 生成条件']);

  /* ------------------------------ 装配 ------------------------------ */

  const addBtn = el('button', {
    class: 'btn btn--sm',
    onclick: () => {
      const limit = conditionLimit();
      if (conditions.length >= limit) {
        toast(
          limit > 0
            ? `当前档位最多使用 ${limit} 个筛选条件，升级会员可使用更多`
            : '免费档不含筛选器条件，升级会员后即可使用',
          'warn',
        );
        return;
      }
      conditions.push({ field: 'pct', op: '>', value: 0 });
      renderConditions();
      apply();
    },
  }, ['添加条件']);

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['筛选器']),
      el('span', { class: 'page__sub' }, ['用可视化条件在全市场中筛选标的']),
      el('div', { class: 'page__tools' }, [
        countLabel,
        addBtn,
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新行情']),
      ]),
    ]),
    el('div', { class: 'grid grid--2' }, [
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['筛选条件']),
        condHost,
      ]),
      el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['AI 辅助生成条件']),
        el('div', { class: 'row' }, [agentBtn]),
        agentOut,
      ]),
    ]),
    el('div', { style: { height: '12px' } }),
    el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, [
        '筛选结果',
        el('span', { class: 'sp' }, [resultLabel]),
      ]),
      tableHost,
    ]),
  );

  renderConditions();
  await load();

  return () => undefined;
}
