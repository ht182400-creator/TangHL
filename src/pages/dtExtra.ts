/**
 * 深度分析剩余面板（原生化第二批）
 * ------------------------------------------------------------------
 * 股东户数趋势 / 龙虎榜 / 北向资金 / 公告正文。
 * 数据全部走 `/api/deepthink/*` 单数据接口（冷缓存 0.6~0.9s），
 * 不碰 `/api/stock/full` 重聚合（4~8s）。
 *
 * 图表用轻量 SVG（项目无 ECharts 依赖，chart.ts 只适合 K 线），
 * 缺失值一律显示「—」，不用 0 冒充。
 */

import { el } from '../core/store';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtNum, fmtOrDash, pctClass } from './table';
import type { DtShareholders, DtLhbRow, DtNorth, DtAnnouncement } from '../core/api';
import { api } from '../core/api';

/** SVG 图表尺寸常量（提取避免魔法数字） */
const CHART_W = 220;
const CHART_H = 52;
const CHART_PAD = 4;
/** 公告正文弹窗最大高度 */
const ANN_BODY_MAX_H = 420;

/**
 * 轻量 SVG 折线图（带面积填充）。
 * @param values 数值序列（旧→新）
 * @param color 线条颜色
 * @returns SVG 节点
 */
function sparkline(values: number[], color: string): SVGElement {
  const wrap = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wrap.setAttribute('viewBox', `0 0 ${CHART_W} ${CHART_H}`);
  wrap.setAttribute('width', '100%');
  wrap.setAttribute('height', String(CHART_H));
  wrap.setAttribute('preserveAspectRatio', 'none');
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return wrap;

  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = max - min || 1;
  /** 数值 → 画布 y 坐标（上为高值） */
  const y = (v: number): number => CHART_PAD + (1 - (v - min) / span) * (CHART_H - 2 * CHART_PAD);
  /** 索引 → 画布 x 坐标 */
  const x = (i: number): number => CHART_PAD + (i / Math.max(values.length - 1, 1)) * (CHART_W - 2 * CHART_PAD);

  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  area.setAttribute('points', `${CHART_PAD},${CHART_H - CHART_PAD} ${pts} ${CHART_W - CHART_PAD},${CHART_H - CHART_PAD}`);
  area.setAttribute('fill', color);
  area.setAttribute('opacity', '0.16');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', pts);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', '1.6');
  wrap.append(area, line);
  return wrap;
}

/** 键值行 */
function kv(label: string, value: string, cls = ''): HTMLElement {
  return el('div', { class: 'stock__kv' }, [
    el('span', { class: 'stock__k' }, [label]),
    el('span', { class: `stock__v num ${cls}` }, [value]),
  ]);
}

/**
 * 小表格（沿用 f10 的 tbl--mini 口径）。
 * 传 sort 时启用表头排序；本表的行值本身就是原始值（非格式化串），可直接排序。
 */
function table(
  headers: string[],
  rows: (string | number | null | undefined)[][],
  sort?: { columns: SortColumn<string>[]; values: (string | number | null | undefined)[][] },
): HTMLElement {
  const host = el('div');
  const paint = (state: SortState = { ...DEFAULT_SORT }) => {
    const order = sort
      ? sortRows(sort.values.map((_, i) => i), state, (i, key) => {
          const v = sort.values[i][Number(key)];
          return v === null || v === undefined || v === '' ? null : v;
        })
      : rows.map((_, i) => i);
    host.replaceChildren(
      el('div', { class: 'tbl-wrap' }, [
        el('table', { class: 'tbl tbl--mini' }, [
          sort
            ? sortableThead(sort.columns, state, (next) => paint(next))
            : el('thead', {}, [el('tr', {}, headers.map((h) => el('th', {}, [h])))]),
          el('tbody', {}, order.map((i) => el('tr', {}, rows[i].map((c) =>
            el('td', {}, [c === null || c === undefined || c === '' ? '—' : String(c)]),
          )))),
        ]),
      ]),
    );
  };
  paint();
  return host;
}

/** 卡片外壳 */
function cardShell(title: string, badge: string, body: HTMLElement): HTMLElement {
  return el('div', { class: 'card' }, [
    el('div', { class: 'card__title' }, [title, el('span', { class: 'sp' }, [badge])]),
    body,
  ]);
}

/**
 * 股东户数卡片：最新户数 / 户均持股 / 变化率 + 近 5 期趋势线。
 * @param data 接口返回；error 时显示友好错误
 */
export function buildShareholdersCard(data: DtShareholders | null, error?: string): HTMLElement {
  if (!data || data.error || error) {
    return cardShell('股东户数', '—', el('div', { class: 'empty' }, [
      `股东户数暂不可用：${data?.error || error || '数据未就绪'}`,
    ]));
  }
  const trend = data.trend ?? [];
  if (!trend.length) return cardShell('股东户数', '—', el('div', { class: 'empty' }, ['股东户数暂无数据']));

  const newest = trend[0];
  const changeCls = newest.change_pct == null ? '' : pctClass(-newest.change_pct);
  const body = el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('最新户数', fmtNum(newest.holders ?? data.total ?? 0, 0)),
      kv('较上期', newest.change_pct == null ? '—' : `${fmtNum(newest.change_pct)}%`, changeCls),
      kv('户均持股', fmtNum(data.avg_holding ?? 0, 0)),
    ]),
    sparkline([...trend].reverse().map((r) => r.holders), 'var(--accent)'),
    el('div', { class: 'page__sub' }, [`${trend[trend.length - 1].date} → ${newest.date}`]),
  ]);
  return cardShell('股东户数', `${trend.length} 期`, body);
}

/**
 * 龙虎榜卡片：最近 N 次上榜记录表格。
 * @param data 接口返回
 */
export function buildLhbCard(data: { rows?: DtLhbRow[]; count?: number; error?: string } | null, error?: string): HTMLElement {
  const rows = data?.rows ?? [];
  if (!data || data.error || error || !rows.length) {
    return cardShell('龙虎榜', '—', el('div', { class: 'empty' }, [
      data?.error || error ? `龙虎榜暂不可用：${data?.error || error}` : '近期无上榜记录',
    ]));
  }
  const headers = ['日期', '成交额', '上榜原因', '涨跌'];
  const tableRows = rows.map((r) => [
    r.date,
    fmtAmount(r.amount),
    r.explain || '—',
    r.change_pct == null ? '—' : `${fmtNum(r.change_pct)}%`,
  ]);
  // 排序用原始值：涨跌列展示的是格式化串，按「+1.23%」文本排会得到错误顺序
  const sortValues = rows.map((r) => [r.date, r.amount, r.explain || '', r.change_pct]);
  return cardShell('龙虎榜', `${rows.length} 次`, table(headers, tableRows, {
    columns: [
      { key: '0', label: headers[0], dir: 'desc' },
      { key: '1', label: headers[1], dir: 'desc' },
      { key: '2', label: headers[2], dir: 'asc' },
      { key: '3', label: headers[3], dir: 'desc' },
    ],
    values: sortValues,
  }));
}

/**
 * 北向资金卡片：最新持股 / 市值 / 占比 + 近 N 期趋势线。
 * @param data 接口返回
 */
export function buildNorthCard(data: DtNorth | null, error?: string): HTMLElement {
  if (!data || data.error || error) {
    return cardShell('北向资金', '—', el('div', { class: 'empty' }, [
      `北向资金暂不可用：${data?.error || error || '数据未就绪'}`,
    ]));
  }
  const rows = data.rows ?? [];
  if (!rows.length && !data.latest_date) {
    return cardShell('北向资金', '—', el('div', { class: 'empty' }, ['该股无北向持股数据']));
  }
  /** 占比可能为 null（上游无数据），收窄后再传给 pctClass 避免 undefined */
  const ratio = data.ratio ?? null;
  const body = el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, [
      kv('最新日期', data.latest_date || '—'),
      kv('持股', data.holdings == null ? '—' : `${fmtNum(data.holdings)} 万股`),
      kv('持股市值', fmtAmount(data.hold_value ?? null)),
      kv('占比', ratio == null ? '—' : `${fmtNum(ratio)}%`, ratio == null ? '' : pctClass(ratio)),
    ]),
    ...(rows.length >= 2
      ? [sparkline([...rows].reverse().map((r) => r.holdings), '#34d399')]
      : []),
  ]);
  return cardShell('北向资金', data.latest_date || '—', body);
}

/**
 * 公告正文弹窗（点击公告列表项调用）。
 * ------------------------------------------------------------------
 * 用原生 dialog 语义 + 显式关闭按钮；正文失败时给友好提示，不静默吞异常。
 * @param artCode 东财 art_code（来自 api.getNews 的 id）
 */
export async function openAnnouncement(artCode: string): Promise<void> {
  if (!artCode) return;
  const mask = el('div', {
    class: 'modal-mask',
    style: { position: 'fixed', inset: '0', zIndex: '9999', background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  });
  const title = el('div', { class: 'card__title' }, ['公告正文']);
  const content = el('div', {
    class: 'page__sub',
    style: { whiteSpace: 'pre-wrap', maxHeight: `${ANN_BODY_MAX_H}px`, overflow: 'auto', lineHeight: '1.7' },
  }, ['加载中…']);
  const closeBtn = el('button', { class: 'btn btn--sm' }, ['关闭']);
  const pdfLink = el('a', { class: 'btn btn--sm', target: '_blank', rel: 'noopener', style: { display: 'none' } }, ['打开 PDF']);
  /** 点击遮罩空白处 / 关闭按钮都关闭弹窗 */
  const close = (): void => { mask.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  closeBtn.addEventListener('click', close);
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  document.addEventListener('keydown', onKey);
  mask.append(el('div', { class: 'card', style: { width: 'min(720px, 92vw)', maxHeight: '86vh', overflow: 'auto' } }, [
    title, content,
    el('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '8px', marginTop: '12px' } }, [pdfLink, closeBtn]),
  ]));
  document.body.append(mask);

  try {
    const d: DtAnnouncement = await api.getDtAnnouncement(artCode);
    if (d.error) { content.textContent = `公告正文获取失败：${d.error}`; return; }
    title.textContent = `${d.date ? d.date + '  ' : ''}${d.title || '公告'}`;
    content.textContent = d.content || '（无正文内容）';
    if (d.pdf_url) {
      (pdfLink as HTMLAnchorElement).href = d.pdf_url;
      pdfLink.style.display = '';
    }
  } catch (e) {
    content.textContent = `公告正文获取失败：${(e as Error).message}`;
  }
}
