/**
 * 分时交易台主图 + 13 种分钟副图（1:1 复刻深度分析）
 * ------------------------------------------------------------------
 * 与已有的 `intraday.ts`（日K详情弹窗的分时图）不同：本模块服务于独立的
 * 「分时交易台」三栏页，数据来自 `/api/deepthink/quote_detail` 的 minute[]/fund[]。
 *
 * 公式对齐深度分析 single-app.js:707-1007：
 *   - fund[] 是累计值（元），每分钟净额用差分 Δ；
 *   - minute[].vol/amount 后端已差分，直接画。
 * 用轻量 SVG（项目无 ECharts），空数据返回友好空态不抛异常。
 */

import type { DtQuoteDetail } from '../core/api';

/** 画布尺寸（viewBox 固定，CSS 缩放） */
const W = 480;
const H = 120;
const PAD_X = 6;
const PAD_Y = 8;

type Minute = NonNullable<DtQuoteDetail['minute']>[number];
type Fund = NonNullable<DtQuoteDetail['fund']>[number];

/** 副图类型清单（与深度分析 13 种一致） */
export const SUB_TYPES = [
  { id: 'volfs', name: 'VOLFS 成交量' },
  { id: 'mainflow', name: '主力追踪' },
  { id: 'game', name: '资金博弈' },
  { id: 'smallnet', name: '散户净额' },
  { id: 'bignet', name: '大单净额' },
  { id: 'superbig', name: '超大单净额' },
  { id: 'middlenet', name: '中单净额' },
  { id: 'power', name: '买卖力道' },
  { id: 'turnover', name: '换手率' },
  { id: 'outerbuy', name: '外盘内盘差' },
  { id: 'amtdiff', name: '成交额差分' },
  { id: 'mainratio', name: '主力占比' },
  { id: 'day5', name: '近5日主力' },
] as const;
export type SubId = typeof SUB_TYPES[number]['id'];

/** 创建 SVG 元素 */
function svg(tag: string, attrs: Record<string, string> = {}): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function root(): SVGElement {
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: '100%', preserveAspectRatio: 'none' });
}

/** 时间 "0930" → "09:30" */
export function normT(t: string): string {
  const s = String(t ?? '').replace(':', '');
  return s.length >= 4 ? `${s.slice(0, 2)}:${s.slice(2, 4)}` : s;
}

/** 零轴辅助线 */
function guide(y: number): SVGElement {
  return svg('line', { x1: String(PAD_X), y1: String(y), x2: String(W - PAD_X), y2: String(y), stroke: 'var(--outline)', opacity: '0.5' });
}

/** 折线（null 断点） */
function polyline(vals: (number | null)[], min: number, span: number, color: string, dash = ''): SVGElement {
  const pts = vals.map((v, i) => {
    if (v == null || !Number.isFinite(v)) return '';
    const x = PAD_X + (i / Math.max(vals.length - 1, 1)) * (W - 2 * PAD_X);
    const y = PAD_Y + (1 - (v - min) / (span || 1)) * (H - 2 * PAD_Y);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).filter(Boolean).join(' ');
  return svg('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': '1.4', ...(dash ? { 'stroke-dasharray': dash } : {}) });
}

/**
 * 柱状（按涨跌幅上色）。
 * span 由 range() 保证 ≥1，colorFn 四个调用点全部传入——
 * 删掉原先 `span || 1` 与 `colorFn ? ... : 'var(--accent)'` 两处不可达防御，
 * 避免死分支污染覆盖率，也让口径更诚实。
 */
function bars(vals: number[], min: number, span: number, colorFn: (v: number, i: number) => string): SVGElement {
  const g = svg('g');
  const bw = (W - 2 * PAD_X) / Math.max(vals.length, 1);
  const zero = PAD_Y + (1 - (0 - min) / span) * (H - 2 * PAD_Y);
  vals.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const y = PAD_Y + (1 - (v - min) / span) * (H - 2 * PAD_Y);
    g.append(svg('rect', {
      x: (PAD_X + i * bw).toFixed(1), y: Math.min(y, zero).toFixed(1),
      width: Math.max(1, bw - 1).toFixed(1), height: Math.max(0.5, Math.abs(zero - y)).toFixed(1),
      fill: colorFn(v, i), opacity: '0.85',
    }));
  });
  return g;
}

/** 含 0 轴的范围 */
function range(vals: number[]): { min: number; span: number } {
  const valid = vals.filter(Number.isFinite);
  if (!valid.length) return { min: 0, span: 1 };
  const min = Math.min(0, ...valid);
  const max = Math.max(0, ...valid);
  return { min, span: max - min || 1 };
}

/** 空态文本 */
function emptyText(s: SVGElement, text: string): SVGElement {
  const t = svg('text', { x: String(W / 2), y: String(H / 2), fill: 'var(--text-3)', 'text-anchor': 'middle', 'font-size': '10' });
  t.textContent = text;
  s.append(t);
  return s;
}

/**
 * 分时主图：现价白线 + 均价黄虚线 + 涨跌幅蓝虚线（右轴独立归一化）。
 */
export function renderMinuteChart(minute: Minute[], preClose: number): SVGElement {
  const s = root();
  if (minute.length < 2) return emptyText(s, '暂无分时数据');
  const prices = minute.map((m) => m.price);
  const avgs = minute.map((m) => m.avg);
  const all = [...prices, ...avgs];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.1 || lo * 0.005;
  const min = lo - pad;
  const span = hi - lo + 2 * pad;
  const base = preClose || prices[0];
  const maxAbs = Math.max(0.01, ...prices.map((p) => Math.abs((p - base) / base * 100)));
  const pctVals = prices.map((p) => (p - base) / base * 100);

  s.append(guide(PAD_Y + (1 - (base - min) / span) * (H - 2 * PAD_Y)));
  s.append(polyline(pctVals, -maxAbs * 1.2, maxAbs * 2.4, '#388bfd', '3 2'));
  s.append(polyline(avgs, min, span, '#ffd700', '5 3'));
  s.append(polyline(prices, min, span, '#f0f6fc'));
  return s;
}

/** 累计值 → 每分钟净额（保留负值，净流出必须可见） */
function delta(vals: number[]): number[] {
  return vals.map((v, i) => (i === 0 ? v : v - vals[i - 1]));
}

/**
 * 单个副图。
 * @param id 副图类型
 * @param d quote_detail
 * @param day5 近 5 日主力（来自 getDtFull）
 */
export function renderSubchart(id: SubId, d: DtQuoteDetail, day5?: { date: string; main_net: number }[]): SVGElement {
  const s = root();
  const m = d.minute ?? [];
  const f = d.fund ?? [];
  const q = d.quote ?? {};

  switch (id) {
    case 'volfs': {
      if (!m.length) return emptyText(s, '暂无数据');
      const vals = m.map((x) => x.vol);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (_, i) =>
        m[i].price >= (m[i - 1]?.price ?? m[i].price) ? '#f85149' : '#3fb950'));
      break;
    }
    case 'mainflow': {
      if (!f.length) return emptyText(s, '暂无数据');
      const vals = f.map((x) => x.main / 1e8);
      const r = range(vals);
      s.append(guide(H / 2), polyline(vals, r.min, r.span, '#a371f7'));
      break;
    }
    case 'game': {
      if (!f.length) return emptyText(s, '暂无数据');
      const main = delta(f.map((x) => x.main)).map((v) => v / 1e4);
      const small = delta(f.map((x) => x.small)).map((v) => v / 1e4);
      const r = range([...main, ...small]);
      /** 异动阈值：|Δmain| 中位数 × 3（对齐深度分析） */
      const sorted = [...main].map(Math.abs).sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)] || 0;
      s.append(guide(H / 2));
      s.append(bars(main, r.min, r.span, (v) => (med > 0 && Math.abs(v) > med * 3) ? '#ff8c00' : '#a371f7'));
      s.append(polyline(small, r.min, r.span, '#ffd700'));
      break;
    }
    case 'smallnet':
    case 'bignet':
    case 'superbig':
    case 'middlenet': {
      if (!f.length) return emptyText(s, '暂无数据');
      const key = { smallnet: 'small', bignet: 'big', superbig: 'super_big', middlenet: 'mid' }[id] as keyof Fund;
      const vals = delta(f.map((x) => Number(x[key]))).map((v) => v / 1e4);
      const r = range(vals);
      const color = id === 'smallnet' ? '#ffd700' : id === 'bignet' ? '#f85149' : id === 'superbig' ? '#a371f7' : '#58a6ff';
      s.append(guide(H / 2), polyline(vals, r.min, r.span, color));
      break;
    }
    case 'power': {
      if (!f.length) return emptyText(s, '暂无数据');
      const vals = delta(f.map((x) => x.main - x.small)).map((v) => v / 1e4);
      const r = range(vals);
      s.append(guide(H / 2), polyline(vals, r.min, r.span, '#3fb950'));
      break;
    }
    case 'turnover': {
      if (!m.length || !q.turnover_pct) return emptyText(s, '暂无数据');
      /** 日换手率线性累计（与深度分析口径一致） */
      const vals = m.map((_, i) => q.turnover_pct! / 240 * (i + 1));
      const r = range(vals);
      s.append(polyline(vals, r.min, r.span, '#58a6ff'));
      break;
    }
    case 'outerbuy': {
      if (!q.outer || !q.inner) return emptyText(s, '暂无数据');
      const diff = q.outer - q.inner;
      const label = svg('text', { x: String(W / 2), y: String(H / 2), fill: '#58a6ff', 'text-anchor': 'middle', 'font-size': '11' });
      label.textContent = `外盘−内盘 ${diff > 0 ? '+' : ''}${diff.toFixed(0)}（日级快照）`;
      s.append(guide(H / 2), label);
      break;
    }
    case 'amtdiff': {
      if (!m.length) return emptyText(s, '暂无数据');
      const vals = m.map((x) => x.amount / 1e4);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (_, i) =>
        m[i].price >= (m[i - 1]?.price ?? m[i].price) ? '#f85149' : '#3fb950'));
      break;
    }
    case 'mainratio': {
      if (!f.length || !m.length) return emptyText(s, '暂无数据');
      const vals = f.map((x, i) => (m[i]?.amount ? x.main / m[i].amount * 100 : 0));
      const r = range(vals);
      s.append(guide(H / 2), polyline(vals, r.min, r.span, '#a371f7'));
      break;
    }
    case 'day5': {
      if (!day5?.length) return emptyText(s, '近5日主力暂无数据');
      /** main_net 单位万元 → 亿元 */
      const vals = day5.map((x) => x.main_net / 1e4);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (v) => v >= 0 ? '#f85149' : '#3fb950'));
      break;
    }
  }
  return s;
}

/** 历史分时画布高度（比分钟副图高，价格+成交量双轴） */
const HIST_H = 220;
/** 成交量区占画布高度比例 */
const HIST_VOL_RATIO = 0.28;

/**
 * 历史分时弹窗图：价格线 + 均价虚线（主区）+ 成交量柱（下方副区）。
 * 数据来自 /api/deepthink/minute?secid=&date=，字段 {t, price, avg, vol}。
 * @param minute 历史分钟数据
 */
export function renderHistMinuteChart(minute: { t: string; price: number; avg: number; vol: number }[]): SVGElement {
  const s = svg('svg', { viewBox: `0 0 ${W} ${HIST_H}`, width: '100%', height: '100%', preserveAspectRatio: 'none' });
  if (minute.length < 2) return emptyText(s, '暂无历史分时数据');
  const priceH = HIST_H * (1 - HIST_VOL_RATIO);
  const volY = priceH + PAD_Y;
  const volH = HIST_H - priceH - 2 * PAD_Y;

  const prices = minute.map((m) => m.price);
  const avgs = minute.map((m) => m.avg);
  const lo = Math.min(...prices, ...avgs);
  const hi = Math.max(...prices, ...avgs);
  const pad = (hi - lo) * 0.1 || lo * 0.005 || 0.01;
  const min = lo - pad;
  const span = hi - lo + 2 * pad;
  /** 复用 polyline 但改写 y 映射（历史图更高） */
  const plot = (vals: (number | null)[], color: string, dash = ''): SVGElement => {
    const pts = vals.map((v, i) => {
      if (v == null || !Number.isFinite(v)) return '';
      const x = PAD_X + (i / Math.max(vals.length - 1, 1)) * (W - 2 * PAD_X);
      const y = PAD_Y + (1 - (v - min) / span) * (priceH - 2 * PAD_Y);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).filter(Boolean).join(' ');
    return svg('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': '1.4', ...(dash ? { 'stroke-dasharray': dash } : {}) });
  };

  s.append(plot(avgs, '#ffd700', '5 3'));
  s.append(plot(prices, '#f0f6fc'));

  const vols = minute.map((m) => Number(m.vol) || 0);
  const vmax = Math.max(1, ...vols);
  const bw = (W - 2 * PAD_X) / vols.length;
  const volG = svg('g');
  vols.forEach((v, i) => {
    const h = (v / vmax) * volH;
    volG.append(svg('rect', {
      x: (PAD_X + i * bw).toFixed(1), y: (volY + volH - h).toFixed(1),
      width: Math.max(1, bw - 1).toFixed(1), height: Math.max(0.5, h).toFixed(1),
      fill: '#8b949e', opacity: '0.6',
    }));
  });
  s.append(volG);
  return s;
}
