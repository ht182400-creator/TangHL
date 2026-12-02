/**
 * 深度分析市场综合面板（原生化第四批 P0）
 * ------------------------------------------------------------------
 * 对照审计发现的 4 个缺失模块：区间行情统计 / 盈利预测 / 主力多空 /
 * 融资融券 / 近 5 日主力净流入。数据全部来自 `/deepthink/full`
 * （已有 getDtFull 封装），不新增后端接口。
 *
 * 所有字段可能为 null，显示「—」；只展示接口真实返回的数值。
 */

import { el } from '../core/store';
import { barChart, chartLegend } from '../ui/svgchart';
import { fmtAmount, fmtNum, pctClass } from './table';

/** full 接口的子结构（按实际返回收窄，避免 any） */
interface DtFullLite {
  stats?: { pct_60d?: number | null; pct_360d?: number | null; pct_ytd?: number | null; hi_1y?: number | null; lo_1y?: number | null };
  forecast?: {
    org_num?: number | null; buy_num?: number | null; add_num?: number | null;
    eps_years?: { year: number; mark: string; eps: number | null }[];
  };
  sentiment?: { days?: number; bull_pct?: number | null; bear_pct?: number | null };
  /** 实测返回是数组（最新一期在 [0]），不是单个对象 */
  margin?: { date?: string; rzye?: number; rqye?: number; rzrqye?: number; rzyezb?: number }[] | null;
  /** 实测字段名是 main_net（万元），不是 main */
  day5_funds?: { date?: string; main_net?: number | null; [k: string]: unknown }[];
}

/** 键值行 */
function kv(label: string, value: string, cls = ''): HTMLElement {
  return el('div', { class: 'stock__kv' }, [
    el('span', { class: 'stock__k' }, [label]),
    el('span', { class: `stock__v num ${cls}` }, [value]),
  ]);
}

/** 卡片外壳 */
function card(title: string, badge: string, body: HTMLElement): HTMLElement {
  return el('div', { class: 'card' }, [
    el('div', { class: 'card__title' }, [title, el('span', { class: 'sp' }, [badge])]),
    body,
  ]);
}

/** 百分比显示（null → —） */
function pct(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? '—' : `${fmtNum(v)}%`;
}

/**
 * 区间行情统计卡：60/360 日、年初至今涨跌 + 一年高低。
 * @param price 当前价，用于算「距一年高点」；缺失时不显示该行
 */
export function buildStatsCard(d: DtFullLite, price?: number): HTMLElement {
  const s = d.stats;
  if (!s) return card('区间涨跌', '—', el('div', { class: 'empty' }, ['区间统计暂无数据']));
  const hi = s.hi_1y;
  const lo = s.lo_1y;
  /** 当前价相对一年高点的回撤（负数）；只有价格与高低点都有效时才算 */
  const hasRange = hi != null && lo != null && hi > lo
    && price != null && Number.isFinite(price);
  const fromHigh = hasRange ? ((price as number) - (hi as number)) / (hi as number) * 100 : null;
  return card('区间涨跌', `${s.pct_60d == null ? '—' : pct(s.pct_60d)} / 60日`, el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('近 60 日', pct(s.pct_60d), s.pct_60d == null ? '' : pctClass(s.pct_60d)),
      kv('近 360 日', pct(s.pct_360d), s.pct_360d == null ? '' : pctClass(s.pct_360d)),
      kv('年初至今', pct(s.pct_ytd), s.pct_ytd == null ? '' : pctClass(s.pct_ytd)),
      kv('一年最高', hi == null ? '—' : fmtNum(hi, 2)),
      kv('一年最低', lo == null ? '—' : fmtNum(lo, 2)),
      ...(fromHigh != null ? [kv('距一年高点', pct(fromHigh), pctClass(fromHigh))] : []),
    ]),
    el('div', { class: 'page__sub' }, ['涨跌幅口径：区间首末收盘价；一年高低为日 K 极值']),
  ]));
}

/**
 * 盈利预测卡：机构数 / 买入增持 / 年度 EPS（A=实际，E=预测）。
 */
export function buildForecastCard(d: DtFullLite): HTMLElement {
  const f = d.forecast;
  if (!f || f.org_num == null) {
    return card('盈利预测', '—', el('div', { class: 'empty' }, ['盈利预测暂无数据']));
  }
  const epsRows = (f.eps_years ?? []).map((e) =>
    el('div', { class: 'row', style: { justifyContent: 'space-between', padding: '2px 0' } }, [
      el('span', { class: 'page__sub' }, [`${e.year} ${e.mark}`]),
      el('span', { class: 'num' }, [e.eps == null ? '—' : fmtNum(e.eps, 2)]),
    ]));
  return card('盈利预测', `${f.org_num} 家机构`, el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('覆盖机构', String(f.org_num)),
      kv('买入', f.buy_num == null ? '—' : `${f.buy_num} 家`),
      kv('增持', f.add_num == null ? '—' : `${f.add_num} 家`),
    ]),
    ...(epsRows.length ? [el('div', { class: 'col' }, epsRows)] : [el('div', { class: 'empty' }, ['无 EPS 预测'])]),
    el('div', { class: 'page__sub' }, ['A=已披露实际值，E=机构预测；单位：元/股']),
  ]));
}

/**
 * 主力多空卡：近 N 日阳线占比（注意是 K 线涨跌口径，非新闻情绪）。
 */
export function buildSentimentCard(d: DtFullLite): HTMLElement {
  const s = d.sentiment;
  if (!s || s.bull_pct == null) {
    return card('主力多空', '—', el('div', { class: 'empty' }, ['多空统计暂无数据']));
  }
  const bull = s.bull_pct;
  const bear = s.bear_pct ?? 100 - bull;
  /** 多空条：用 flex 宽度直观展示占比 */
  const bar = el('div', { style: { display: 'flex', height: '10px', borderRadius: '5px', overflow: 'hidden', margin: '8px 0' } }, [
    el('div', { style: { width: `${Math.max(0, Math.min(100, bull))}%`, background: 'var(--up)' } }),
    el('div', { style: { width: `${Math.max(0, Math.min(100, bear))}%`, background: 'var(--down)' } }),
  ]);
  return card('主力多空', `${s.days ?? '—'} 日`, el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('多方(阳线)', pct(bull), pctClass(bull)),
      kv('空方(阴线)', pct(bear), pctClass(-bear)),
    ]),
    bar,
    el('div', { class: 'page__sub' }, ['口径：最近 N 根日 K 阳线占比，非新闻舆情']),
  ]));
}

/**
 * 融资融券卡：最新一期余额（融资/融券/两融合计/融资占比）。
 */
export function buildMarginCard(d: DtFullLite): HTMLElement {
  /** 接口返回数组，最新一期在 [0]；兼容历史单对象口径 */
  const m = Array.isArray(d.margin) ? d.margin[0] : null;
  if (!m || !m.date) return card('融资融券', '—', el('div', { class: 'empty' }, ['两融数据暂无']));
  return card('融资融券', m.date, el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('融资余额', fmtAmount(m.rzye ?? null)),
      kv('融券余额', fmtAmount(m.rqye ?? null)),
      kv('两融合计', fmtAmount(m.rzrqye ?? null)),
      kv('融资余额占比', m.rzyezb == null ? '—' : pct(m.rzyezb * 100)),
    ]),
    el('div', { class: 'page__sub' }, ['最新一期交易所披露值；单位由金额格式化自动换算']),
  ]));
}

/**
 * 近 5 日主力净流入柱图（字段是 day5_funds，不是 day_fund_5d）。
 */
export function buildDay5FundCard(d: DtFullLite): HTMLElement {
  const rows = d.day5_funds ?? [];
  if (!rows.length) return card('近5日主力', '—', el('div', { class: 'empty' }, ['近 5 日主力资金暂无数据']));
  const labels = rows.map((r) => (r.date ?? '').slice(4) || '—');
  /** 实测字段名 main_net，单位万元 */
  const vals = rows.map((r) => r.main_net ?? null);
  return card('近5日主力', `${rows.length} 日`, el('div', { class: 'col' }, [
    barChart(labels, [{ name: '主力净流入', color: 'var(--accent)', values: vals }]),
    chartLegend([{ name: '主力净流入', color: 'var(--accent)' }]),
    el('div', { class: 'stock__kvgrid' }, rows.map((r) =>
      kv(r.date ?? '—', r.main_net == null ? '—' : fmtAmount(r.main_net * 10000),
        r.main_net == null ? '' : pctClass(r.main_net)))),
  ]));
}

/**
 * 一次性构建全部 P0 卡片（供 stock.ts 并行加载 full 后插入）。
 * @param full getDtFull 的响应；null 时每张卡各自显示空态
 */
export function buildDtMarketCards(full: DtFullLite | null, price?: number): HTMLElement[] {
  const d = full ?? {};
  return [
    buildStatsCard(d, price),
    buildForecastCard(d),
    buildSentimentCard(d),
    buildMarginCard(d),
    buildDay5FundCard(d),
  ];
}
