/**
 * 深度分析财务面板卡片（原生化第一批）
 * ------------------------------------------------------------------
 * 数据源：Python 引擎 `/api/deepthink/finance_full`，本地 parquet 面板，
 * 零网络、毫秒级。用于替代 iframe「深度分析」里的财务分析 10 子视图。
 *
 * 第一批只做「表格 + KPI」，不引 ECharts（tanghulu 的 chart 模块是 K 线专用），
 * 图表放第二批。缺失值一律显示「—」，不用 0 冒充。
 */

import { el } from '../core/store';
import { sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { barChart, chartLegend, lineChart, radarChart } from '../ui/svgchart';
import { fmtNum, fmtOrDash } from './table';
import type {
  DtFinanceFull, DtFinanceRow, DtFinanceTable,
} from '../core/api';

/** 财务面板子页 */
type FinTab =
  | 'indicators' | 'diagnose' | 'trend' | 'valuation' | 'dupont'
  | 'quarterly' | 'changes' | 'cashflow' | 'balance' | 'volume';

const TABS: { id: FinTab; name: string }[] = [
  { id: 'indicators', name: '财务指标' },
  { id: 'diagnose', name: '财务诊断' },
  { id: 'trend', name: '成长趋势' },
  { id: 'valuation', name: '估值分析' },
  { id: 'dupont', name: '杜邦分析' },
  { id: 'quarterly', name: '单季度' },
  { id: 'changes', name: '变动说明' },
  { id: 'cashflow', name: '现金流' },
  { id: 'balance', name: '资产负债' },
  { id: 'volume', name: '本地量价' },
];

/** 诊断五维中文名 */
const DIM_NAMES: Record<string, string> = {
  profit: '盈利', growth: '成长', solvency: '偿债', cash: '现金流', oper: '运营',
};

/** 数值格式化：百分比 / 金额 / 普通（沿用 table.ts 的口径） */
function cell(v: number | null | undefined, kind?: string): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (kind === 'pct') return fmtNum(v, 2) + '%';
  if (kind === 'money') return fmtOrDash(v, 2);
  return fmtNum(v, 2);
}

/**
 * 小表格：表头 + 数据行。
 * 财务表是「行=指标、列=报告期」的透视表：支持按任意报告期数值排序，
 * 便于快速找出「哪期某个指标最高」；首列指标名按文本升序。
 */
function table(headers: string[], rows: (string | number | null | undefined)[][]): HTMLElement {
  const columns: SortColumn<string>[] = headers.map((label, i) => ({
    key: String(i),
    label,
    dir: i === 0 ? 'asc' : 'desc',
  }));
  const host = el('div');
  const paint = (state: SortState = { key: '0', dir: 'asc' }) => {
    const order = sortRows(rows.map((_, i) => i), state, (i, key) => {
      const v = rows[i][Number(key)];
      return v === null || v === undefined || v === '' ? null : v;
    });
    host.replaceChildren(
      el('div', { class: 'tbl-wrap' }, [
        el('table', { class: 'tbl tbl--mini' }, [
          sortableThead(columns, state, (next) => paint(next)),
          el('tbody', {}, order.map((i) => el('tr', {}, rows[i].map((c) =>
            el('td', { class: typeof c === 'number' ? 'num' : '' }, [c === null || c === undefined ? '—' : String(c)]),
          )))),
        ]),
      ]),
    );
  };
  paint();
  return host;
}

/** 键值卡：一行一个指标 */
function kvList(items: [string, string][]): HTMLElement {
  return el('div', { class: 'col' }, items.map(([k, v]) =>
    el('div', { class: 'row', style: { justifyContent: 'space-between', gap: '12px', padding: '2px 0' } }, [
      el('span', { class: 'page__sub' }, [k]),
      el('span', { class: 'num' }, [v]),
    ]),
  ));
}

/** 报告期 YYYYMMDD → YYYY-MM-DD（表头更窄） */
function shortPeriod(p: string): string {
  return /^\d{8}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4, 6)}-${p.slice(6)}` : p;
}

/** 财务指标表：27 项 × N 期 */
function indicatorsBody(t: DtFinanceTable): HTMLElement {
  if (!t?.rows?.length) return el('div', { class: 'empty' }, ['财务指标暂无数据']);
  const head = ['指标', ...t.periods.map(shortPeriod)];
  const rows = t.rows.map((r: DtFinanceRow) => [
    r.label,
    ...t.periods.map((_, i) => cell(r.values?.[i], r.kind)),
  ]);
  return el('div', { class: 'col' }, [
    el('div', { class: 'page__sub' }, [`报表期 ${t.periods.length} 期 · 来源 ${t.source || 'local_panel'}`]),
    table(head, rows),
  ]);
}

/** 财务诊断：综合评分 + 五维 */
function diagnoseBody(d: DtFinanceFull['diag']): HTMLElement {
  if (!d) return el('div', { class: 'empty' }, ['财务诊断暂无数据']);
  const dims = Object.entries(d.dims ?? {}).map(([k, v]) => [DIM_NAMES[k] || k, cell(v, 'pct')] as [string, string]);
  const detail = Object.entries(d.detail ?? {}).map(([k, v]) => {
    const names: Record<string, string> = {
      roe_ttm: 'ROE(TTM)', roe_period: 'ROE(报告期)', gp_margin: '毛利率', np_margin: '净利率',
      rev_yoy: '营收同比', np_yoy: '净利同比', debt_ratio: '资产负债率', current_ratio: '流动比率',
      ocf_to_np: '经营现金流/净利', asset_turnover: '总资产周转率',
    };
    return [names[k] || k, cell(v)] as [string, string];
  });
  /** 五维雷达图：直观看出「盈利/成长/偿债/现金流/运营」短板 */
  const dimItems = Object.entries(d.dims ?? {}).map(([k, v]) => ({ label: DIM_NAMES[k] || k, value: v }));
  return el('div', { class: 'col' }, [
    el('div', { class: 'row', style: { alignItems: 'baseline', gap: '12px' } }, [
      el('span', { class: 'stat__v' }, [cell(d.score)]),
      el('span', { class: 'page__sub' }, [`/ 100 综合评分 · ${d.period}`]),
    ]),
    el('div', { class: 'row', style: { justifyContent: 'center' } }, [radarChart(dimItems)]),
    el('div', { class: 'grid grid--2' }, [kvList(dims), kvList(detail)]),
  ]);
}

/** 成长趋势：营收/净利/ROE 序列 */
function trendBody(card: DtFinanceFull['card']): HTMLElement {
  /** Python 的 trend 是动态的 {periods, <指标>: number[]}，这里显式收窄类型 */
  const t = card?.trend as { periods?: string[] } | undefined;
  const periods = t?.periods ?? [];
  if (!periods.length) return el('div', { class: 'empty' }, ['成长趋势暂无数据']);
  const rows: (string | number | null | undefined)[][] = [];
  const series: { key: string; label: string; kind?: string }[] = [
    { key: 'rev_ttm_yi', label: '营收TTM(亿)' }, { key: 'np_ttm_yi', label: '净利TTM(亿)' },
    { key: 'roe_ttm', label: 'ROE(TTM)%' }, { key: 'gp_margin', label: '毛利率%', kind: 'pct' },
    { key: 'np_margin', label: '净利率%', kind: 'pct' }, { key: 'rev_yoy', label: '营收同比%', kind: 'pct' },
    { key: 'np_yoy', label: '净利同比%', kind: 'pct' }, { key: 'eps', label: '每股收益' },
  ];
  const raw = (t ?? {}) as Record<string, unknown>;
  for (const s of series) {
    const vals = raw[s.key];
    if (Array.isArray(vals)) rows.push([s.label, ...periods.map((_, i) => cell(vals[i] as number, s.kind))]);
  }
  /** 柱：营收/净利 TTM（亿元，同量纲）；线：ROE/毛利率/净利率（各自归一化看趋势） */
  const rev = (raw.rev_ttm_yi as number[]) || [];
  const np = (raw.np_ttm_yi as number[]) || [];
  const roe = (raw.roe_ttm as number[]) || (raw.roe as number[]) || [];
  const gp = (raw.gp_margin as number[]) || [];
  const npMargin = (raw.np_margin as number[]) || [];
  return el('div', { class: 'col' }, [
    barChart(periods, [
      { name: '营收TTM(亿)', color: 'var(--accent)', values: rev },
      { name: '净利TTM(亿)', color: '#f59e0b', values: np },
    ]),
    lineChart(periods, [
      { name: 'ROE', color: '#34d399', values: roe },
      { name: '毛利率', color: '#60a5fa', values: gp },
      { name: '净利率', color: '#f472b6', values: npMargin },
    ]),
    chartLegend([
      { name: '营收TTM', color: 'var(--accent)' }, { name: '净利TTM', color: '#f59e0b' },
      { name: 'ROE', color: '#34d399' }, { name: '毛利率', color: '#60a5fa' }, { name: '净利率', color: '#f472b6' },
    ]),
    table(['指标', ...periods.map(shortPeriod)], rows),
  ]);
}

/** 估值分析：PE/PB/PS + 每股 + 规模 */
function valuationBody(card: DtFinanceFull['card']): HTMLElement {
  if (!card) return el('div', { class: 'empty' }, ['估值数据暂无']);
  const v = card.valuation ?? {};
  const latest = card.latest ?? {};
  return el('div', { class: 'grid grid--2' }, [
    kvList([
      ['现价', cell(v.price)], ['PE(TTM)', cell(v.pe_ttm)], ['PB', cell(v.pb)], ['PS(TTM)', cell(v.ps_ttm)],
      ['每股营收', cell(v.rev_per_share)], ['每股收益TTM', cell(v.eps_ttm)],
    ]),
    kvList([
      ['总资产(亿)', cell(latest.total_assets_yi)], ['净资产(亿)', cell(latest.total_equity_yi)],
      ['归母净利(亿)', cell(latest.np_parent_yi)], ['营收TTM(亿)', cell(latest.rev_ttm_yi)],
      ['净利TTM(亿)', cell(latest.np_ttm_yi)], ['股东户数', cell(latest.holders)],
    ]),
  ]);
}

/** 杜邦分析：三因子 + 判读 */
function dupontBody(d: DtFinanceFull['dupont']): HTMLElement {
  if (!d?.periods?.length) return el('div', { class: 'empty' }, ['杜邦分析暂无数据']);
  const rows = [
    ['ROE%', ...d.periods.map((_, i) => cell(d.roe?.[i], 'pct'))],
    ['销售净利率%', ...d.periods.map((_, i) => cell(d.npm?.[i], 'pct'))],
    ['总资产周转率', ...d.periods.map((_, i) => cell(d.turnover?.[i]))],
    ['权益乘数', ...d.periods.map((_, i) => cell(d.equity_mult?.[i]))],
  ];
  return el('div', { class: 'col' }, [
    el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [d.driver_desc || d.driver || '']),
    lineChart(d.periods, [
      { name: 'ROE', color: 'var(--accent)', values: d.roe ?? [] },
      { name: '销售净利率', color: '#f59e0b', values: d.npm ?? [] },
    ]),
    chartLegend([{ name: 'ROE', color: 'var(--accent)' }, { name: '销售净利率', color: '#f59e0b' }]),
    table(['指标', ...d.periods.map(shortPeriod)], rows),
  ]);
}

/** 单季度：通用期表 */
function rowsBody(data: { periods?: string[]; rows?: DtFinanceRow[]; note?: string } | undefined): HTMLElement {
  if (!data?.rows?.length) return el('div', { class: 'empty' }, ['暂无数据']);
  /** 营业总收入/归母净利单季柱图（同量纲亿元） */
  const rev = data.rows.find((r) => r.key === 'rev_q')?.values ?? [];
  const np = data.rows.find((r) => r.key === 'np_q')?.values ?? [];
  const periods = data.periods ?? [];
  return el('div', { class: 'col' }, [
    barChart(periods, [
      { name: '营业总收入(亿)', color: 'var(--accent)', values: rev },
      { name: '归母净利(亿)', color: '#f59e0b', values: np },
    ]),
    chartLegend([{ name: '营业总收入', color: 'var(--accent)' }, { name: '归母净利', color: '#f59e0b' }]),
    ...(data.note ? [el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [data.note])] : []),
    table(['指标', ...periods.map(shortPeriod)],
      data.rows.map((r) => [r.label, ...periods.map((_, i) => cell(r.values?.[i], r.kind))])),
  ]);
}

/** 变动说明：从财务指标表首末两期算环比，前端纯计算 */
function changesBody(t: DtFinanceTable | undefined): HTMLElement {
  if (!t?.rows?.length || t.periods.length < 2) return el('div', { class: 'empty' }, ['至少两期数据才能计算变动']);
  const rows = t.rows
    .map((r) => {
      const last = r.values?.[r.values.length - 1];
      const prev = r.values?.[r.values.length - 2];
      if (last == null || prev == null || !Number.isFinite(last) || !Number.isFinite(prev) || prev === 0) return null;
      const pct = ((last - prev) / Math.abs(prev)) * 100;
      return { label: r.label, pct, magnitude: Math.abs(pct) };
    })
    .filter((x): x is { label: string; pct: number; magnitude: number } => x !== null)
    .sort((a, b) => b.magnitude - a.magnitude)
    .slice(0, 12);
  if (!rows.length) return el('div', { class: 'empty' }, ['无可计算的有效变动']);
  return el('div', { class: 'col' }, [
    el('div', { class: 'page__sub' }, [`${shortPeriod(t.periods[t.periods.length - 2])} → ${shortPeriod(t.periods[t.periods.length - 1])} 环比变动`]),
    table(['指标', '环比'], rows.map((r) => [r.label, (r.pct >= 0 ? '+' : '') + cell(r.pct, 'pct')])),
  ]);
}

/** 资产负债：结构 + 比率 */
function balanceBody(d: DtFinanceFull['balance']): HTMLElement {
  if (!d?.periods?.length) return el('div', { class: 'empty' }, ['资产负债暂无数据']);
  const ratioItems = Object.entries(d.ratios ?? {}).map(([k, v]) => {
    const names: Record<string, string> = {
      current_assets_pct: '流动资产占比', current_liab_pct: '流动负债占比', debt_ratio: '资产负债率',
      current_ratio: '流动比率', quick_ratio: '速动比率',
    };
    return [names[k] || k, cell(v, k.endsWith('_pct') || k === 'debt_ratio' ? 'pct' : '')] as [string, string];
  });
  /** 总资产/总负债/净资产柱图（同量纲亿元） */
  const pick = (key: string): (number | null)[] =>
    (d.rows ?? []).find((r) => r.key === key)?.values ?? [];
  return el('div', { class: 'col' }, [
    barChart(d.periods, [
      { name: '总资产', color: 'var(--accent)', values: pick('ta') },
      { name: '总负债', color: '#f87171', values: pick('tl') },
      { name: '净资产', color: '#34d399', values: pick('te') },
    ]),
    chartLegend([
      { name: '总资产', color: 'var(--accent)' }, { name: '总负债', color: '#f87171' },
      { name: '净资产', color: '#34d399' },
    ]),
    kvList(ratioItems),
    table(['科目', ...d.periods.map(shortPeriod)],
      (d.rows ?? []).map((r) => [r.label, ...d.periods.map((_, i) => cell(r.values?.[i], r.kind))])),
  ]);
}

/** 现金流：质量卡 + 期表 */
function cashflowBody(d: DtFinanceFull['cashflow']): HTMLElement {
  if (!d?.periods?.length) return el('div', { class: 'empty' }, ['现金流暂无数据']);
  const q = d.quality ?? {};
  const items: [string, string][] = [
    ['经营现金流/净利', cell(q.ocf_to_np)], ['销售现金比率', cell(q.cash_recovery, 'pct')],
    ['销售收现/营收', cell(q.sales_cash_to_rev, 'pct')], ['每股现金流', cell(q.cf_per_share)],
    ['经营现金流TTM(亿)', cell(q.ocf_ttm_yi)],
  ];
  /** 经营现金流/资本开支/自由现金流柱图（同量纲亿元） */
  const pick = (key: string): (number | null)[] =>
    (d.rows ?? []).find((r) => r.key === key)?.values ?? [];
  return el('div', { class: 'col' }, [
    barChart(d.periods, [
      { name: '经营现金流', color: 'var(--accent)', values: pick('ocf_q') },
      { name: '资本开支', color: '#f87171', values: pick('capex_q') },
      { name: '自由现金流', color: '#34d399', values: pick('fcf_q') },
    ]),
    chartLegend([
      { name: '经营现金流', color: 'var(--accent)' }, { name: '资本开支', color: '#f87171' },
      { name: '自由现金流', color: '#34d399' },
    ]),
    kvList(items),
    ...(d.note ? [el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [d.note])] : []),
    table(['指标', ...d.periods.map(shortPeriod)],
      (d.rows ?? []).map((r) => [r.label, ...d.periods.map((_, i) => cell(r.values?.[i], r.kind))])),
  ]);
}

/** 本地量价：周度量价配合 */
function volumeBody(d: DtFinanceFull['volume']): HTMLElement {
  const latest = d?.latest;
  if (!d?.periods?.length) return el('div', { class: 'empty' }, ['本地量价暂无数据']);
  const items: [string, string][] = [
    ['周期', shortPeriod(String(latest?.period ?? ''))],
    ['收盘', cell(latest?.close as number)],
    ['涨跌幅', cell(latest?.chg_pct as number, 'pct')],
    ['放量倍数', cell(latest?.vol_ratio as number)],
    ['成交额(亿)', cell(latest?.amount_yi as number)],
    ['量能趋势', cell(latest?.vol_trend_pct as number, 'pct')],
    ['量价配合', String(latest?.pattern ?? '—')],
  ];
  return el('div', { class: 'col' }, [
    /** 周度成交额柱图（亿元） */
    barChart(d.periods, [
      { name: '成交额(亿)', color: 'var(--accent)', values: d.amount_yi ?? [] },
    ]),
    /** 收盘价折线（独立归一化，仅看趋势） */
    lineChart(d.periods, [
      { name: '收盘价', color: '#f59e0b', values: d.close ?? [] },
    ]),
    chartLegend([{ name: '成交额', color: 'var(--accent)' }, { name: '收盘价(趋势)', color: '#f59e0b' }]),
    kvList(items),
    ...(d.tip ? [el('div', { class: 'page__sub', style: { whiteSpace: 'normal' } }, [d.tip])] : []),
  ]);
}

/**
 * 构建财务面板卡片（10 子页）。
 * @param data finance_full 响应；error 时整卡显示友好错误
 */
export function buildDtFinanceCard(data: DtFinanceFull | null, error?: string): HTMLElement {
  let tab: FinTab = 'indicators';
  const body = el('div', { class: 'col' });
  const tabs = el('div', { class: 'seg seg--wrap' });

  const paint = (): void => {
    if (!data || data.error) {
      body.replaceChildren(el('div', { class: 'empty' }, [
        `财务面板暂不可用：${data?.error || error || '数据未就绪'}`,
      ]));
      return;
    }
    switch (tab) {
      case 'indicators': body.replaceChildren(indicatorsBody(data.table as DtFinanceTable)); break;
      case 'diagnose': body.replaceChildren(diagnoseBody(data.diag)); break;
      case 'trend': body.replaceChildren(trendBody(data.card)); break;
      case 'valuation': body.replaceChildren(valuationBody(data.card)); break;
      case 'dupont': body.replaceChildren(dupontBody(data.dupont)); break;
      case 'quarterly': body.replaceChildren(rowsBody(data.quarterly)); break;
      case 'changes': body.replaceChildren(changesBody(data.table)); break;
      case 'cashflow': body.replaceChildren(cashflowBody(data.cashflow)); break;
      case 'balance': body.replaceChildren(balanceBody(data.balance)); break;
      case 'volume': body.replaceChildren(volumeBody(data.volume)); break;
    }
  };

  for (const t of TABS) {
    const btn = el('button', {
      class: t.id === tab ? 'is-on' : '',
      title: `${t.name}（来自本地财务面板）`,
      onclick: () => {
        tab = t.id;
        tabs.querySelectorAll('button').forEach((b) => b.classList.remove('is-on'));
        btn.classList.add('is-on');
        paint();
      },
    }, [t.name]);
    tabs.append(btn);
  }
  paint();

  return el('div', { class: 'card card--f10' }, [
    el('div', { class: 'card__title' }, [
      '财务面板',
      el('span', { class: 'sp' }, [data?.source === 'local_panel' ? '本地面板' : '—']),
    ]),
    tabs,
    body,
  ]);
}
