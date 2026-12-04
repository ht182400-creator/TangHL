/**
 * F10 面板 —— 官网权益表列出的 9 个子页
 * ------------------------------------------------------------------
 * 官网权益表四档都写着「F10：概览 / 业务构成 / 股东与治理 / 资本运作 /
 * 财务体检 / 同行对比 / 五力评分 / 历史趋势 / 公告事件」。
 *
 * 此前 Web 版只在右侧放了一张「F10 概览」卡片：
 * 业务构成、股东、财务体检、同行对比、五力评分这些数据后端**已经取到**
 * （Fundamentals.segments / holders / periods / peers / fiveForces），
 * 却没有任何界面 —— 属于「数据在手、功能不在」。
 *
 * 这里补齐成 9 个子页：
 *   - 每个子页都渲染真实数据；
 *   - 上游确实给不了的（如资本运作事件流）如实说明，不用占位糊弄。
 */

import { el, store } from '../core/store';
import { DEFAULT_SORT, sortRows, type SortState } from '../core/tableSort';
import { sortableThead, type SortColumn } from '../ui/sortableTable';
import { fmtAmount, fmtNum, fmtOrDash } from './table';
import { themeOf } from '../chart/theme';
import type { Fundamentals, NewsItem } from '../core/types';

/**
 * F10 小表的排序列用「列索引字符串」（"0"/"1"/...），与 values 矩阵下标对应。
 * 文本列升序，数值列降序。
 */
const idxCols = (labels: string[], textIdx: number[] = [0]): SortColumn<string>[] =>
  labels.map((label, i) => ({ key: String(i), label, dir: textIdx.includes(i) ? 'asc' : 'desc' }));

/** F10 子页 */
export type F10Tab =
  | 'overview' | 'segment' | 'holder' | 'capital' | 'financial'
  | 'peers' | 'forces' | 'trend' | 'announcement';

const TABS: { id: F10Tab; name: string }[] = [
  { id: 'overview', name: '概览' },
  { id: 'segment', name: '业务构成' },
  { id: 'holder', name: '股东与治理' },
  { id: 'capital', name: '资本运作' },
  { id: 'financial', name: '财务体检' },
  { id: 'peers', name: '同行对比' },
  { id: 'forces', name: '五力评分' },
  { id: 'trend', name: '历史趋势' },
  { id: 'announcement', name: '公告事件' },
];

/** 资本运作相关的事件关键词（用于从资讯里挑出并购/增发/回购/重组等） */
const CAPITAL_KEYWORDS = ['重组', '收购', '并购', '增发', '定增', '回购', '减持', '增持', '中标', '投资', '股权', '分拆', '要约'];

/** 五力评分维度 */
const FORCES: { key: keyof Fundamentals['fiveForces']; name: string; desc: string }[] = [
  { key: 'supplier', name: '供应商议价能力', desc: '上游是否容易压价' },
  { key: 'buyer', name: '购买者议价能力', desc: '下游是否容易压价' },
  { key: 'rival', name: '同业竞争程度', desc: '行业内卷得有多狠' },
  { key: 'substitute', name: '替代品威胁', desc: '是否容易被新产品替代' },
  { key: 'entrant', name: '新进入者威胁', desc: '是否容易被新玩家抢份额' },
];

export interface F10Input {
  fundamentals: Fundamentals | null;
  news: NewsItem[];
  /** 基本面接口的失败原因 */
  error?: string;
}

/**
 * 小表格：表头 + 数据行。
 * 传 sort 配置时启用表头排序；values 是与 rows 平行的原始值矩阵——
 * 展示单元格已格式化（如「1.23亿」「+5.00%」），排序必须用原始数，不能解析字符串。
 */
function table(
  headers: string[],
  rows: (string | HTMLElement)[][],
  sort?: { columns: SortColumn<string>[]; values: (string | number | null)[][] },
): HTMLElement {
  const host = el('div');
  const paint = (state: SortState = { ...DEFAULT_SORT }) => {
    // 按当前列重排展示行与原始值，保持两者一一对应
    const order = sort
      ? sortRows(sort.values.map((_, i) => i), state, (i, key) => sort.values[i][Number(key)] ?? null)
      : rows.map((_, i) => i);
    host.replaceChildren(
      el('div', { class: 'tbl-wrap' }, [
        el('table', { class: 'tbl tbl--mini' }, [
          sort
            ? sortableThead(sort.columns, state, (next) => paint(next))
            : el('thead', {}, [el('tr', {}, headers.map((h) => el('th', {}, [h])))]),
          el('tbody', {}, order.map((i) => el('tr', {}, rows[i].map((c) =>
            el('td', {}, [typeof c === 'string' ? c : c]),
          )))),
        ]),
      ]),
    );
  };
  paint();
  return host;
}

/** 空态（不是占位，是如实说明） */
function empty(text: string): HTMLElement {
  return el('div', { class: 'empty' }, [text]);
}

/* ------------------------------------------------------------------ */
/* 各子页内容                                                          */
/* ------------------------------------------------------------------ */

function overviewBody(f: Fundamentals): HTMLElement {
  const rows: HTMLElement[] = [];
  const kv = (k: string, v: string): void => {
    rows.push(el('div', { class: 'stock__kv' }, [
      el('span', { class: 'stock__k' }, [k]),
      el('span', { class: 'stock__v num' }, [v]),
    ]));
  };
  kv('所属行业', f.industry || '—');
  kv('上市日期', f.listDate || '—');
  kv('总股本', fmtAmount(f.totalShares));
  kv('流通股本', fmtAmount(f.floatShares));
  kv('员工人数', f.employees === null ? '—' : String(f.employees));
  kv('官网', f.website || '—');
  kv('主营画像', f.portrait?.text ? f.portrait.text.slice(0, 40) + '…' : '—');

  return el('div', { class: 'col' }, [
    el('div', { class: 'stock__kvgrid' }, rows),
    f.mainBusiness
      ? el('div', { class: 'stock__desc' }, [el('b', {}, ['主营业务']), el('span', {}, [f.mainBusiness])])
      : null,
    f.portrait?.text
      ? el('div', { class: 'stock__desc' }, [el('b', {}, ['主营画像']), el('span', {}, [f.portrait.text])])
      : null,
  ]);
}

function segmentBody(f: Fundamentals): HTMLElement {
  if (!f.segments.length) return empty('上游未提供业务构成数据');
  const headers = ['维度', '名称', '收入', '占比', '毛利率', '同比'];
  return table(
    headers,
    f.segments.map((s) => [
      s.typeLabel || s.type || '—',
      s.name,
      fmtAmount(s.revenue),
      `${fmtNum(s.revenueRatio)}%`,
      s.grossMargin === null || s.grossMargin === undefined ? '—' : `${fmtNum(s.grossMargin)}%`,
      s.yoy === null || s.yoy === undefined ? '—' : `${s.yoy >= 0 ? '+' : ''}${fmtNum(s.yoy)}%`,
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      values: f.segments.map((s) => [s.typeLabel || s.type || '', s.name, s.revenue, s.revenueRatio, s.grossMargin, s.yoy]),
    },
  );
}

function holderBody(f: Fundamentals): HTMLElement {
  if (!f.holders.length) return empty('上游未提供股东数据');
  const headers = ['类型', '股东名称', '持股数', '持股比例', '较上期'];
  return table(
    headers,
    f.holders.map((h) => [
      h.kind,
      h.name,
      fmtAmount(h.shares),
      `${fmtNum(h.ratio)}%`,
      h.change === null || h.change === undefined ? '—' : `${h.change >= 0 ? '+' : ''}${fmtNum(h.change)}%`,
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      values: f.holders.map((h) => [h.kind, h.name, h.shares, h.ratio, h.change]),
    },
  );
}

function capitalBody(f: Fundamentals, news: NewsItem[]): HTMLElement {
  const events = news.filter((n) => CAPITAL_KEYWORDS.some((k) => n.title.includes(k)));
  const head: HTMLElement[] = [
    el('div', { class: 'stock__desc' }, [
      el('b', {}, ['说明']),
      el('span', {}, ['上游未提供结构化的资本运作事件库，这里按公告/资讯标题中的并购、增发、回购等关键词筛选。']),
    ]),
  ];
  if (!events.length) {
    head.push(empty('未检索到相关资本运作事件'));
    return el('div', { class: 'col' }, head);
  }
  head.push(el('div', { class: 'col' }, events.slice(0, 20).map((n) =>
    el('div', { class: 'stock__news' }, [
      el('div', { class: 'stock__newst' }, [n.title]),
      el('div', { class: 'page__sub' }, [
        `${n.source || '—'} · ${new Date(n.publishedAt).toLocaleDateString('zh-CN')}`,
      ]),
    ]),
  )));
  return el('div', { class: 'col' }, head);
}

function financialBody(f: Fundamentals): HTMLElement {
  if (!f.periods.length) return empty('上游未提供财报数据');
  const headers = ['报告期', '营业收入', '同比', '净利润', '同比', '毛利率', '净利率', 'ROE', '负债率'];
  return table(
    headers,
    f.periods.map((p) => [
      p.period,
      fmtAmount(p.revenue),
      p.revenueYoy === null ? '—' : `${p.revenueYoy >= 0 ? '+' : ''}${fmtNum(p.revenueYoy)}%`,
      fmtAmount(p.netProfit),
      p.netProfitYoy === null ? '—' : `${p.netProfitYoy >= 0 ? '+' : ''}${fmtNum(p.netProfitYoy)}%`,
      p.grossMargin === null ? '—' : `${fmtNum(p.grossMargin)}%`,
      p.netMargin === null ? '—' : `${fmtNum(p.netMargin)}%`,
      p.roe === null ? '—' : `${fmtNum(p.roe)}%`,
      p.debtRatio === null ? '—' : `${fmtNum(p.debtRatio)}%`,
    ]),
    {
      columns: idxCols(headers, [0]),
      values: f.periods.map((p) => [
        p.period, p.revenue, p.revenueYoy, p.netProfit, p.netProfitYoy,
        p.grossMargin, p.netMargin, p.roe, p.debtRatio,
      ]),
    },
  );
}

function peersBody(f: Fundamentals): HTMLElement {
  if (!f.peers.length) return empty('上游未提供同行对比数据');
  const headers = ['名称', '代码', '市盈率', '市净率', '涨跌幅', '总市值'];
  return table(
    headers,
    f.peers.map((p) => [
      p.name,
      p.code,
      // 负市盈率 = 亏损，直接给数字没法比较，也容易被当成「低估值」
      p.pe === null || p.pe === undefined ? '—' : p.pe < 0 ? '亏损' : fmtNum(p.pe),
      fmtOrDash(p.pb),
      `${p.pct >= 0 ? '+' : ''}${fmtNum(p.pct)}%`,
      fmtAmount(p.marketCap),
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      // 负 PE 是亏损，排序时应排末尾（不能当「低估值」排最前），故传 null
      values: f.peers.map((p) => [p.name, p.code, p.pe !== null && p.pe < 0 ? null : p.pe, p.pb, p.pct, p.marketCap]),
    },
  );
}

function forcesBody(f: Fundamentals): HTMLElement {
  return el('div', { class: 'col' }, FORCES.map((d) => {
    const v = f.fiveForces?.[d.key] ?? 0;
    return el('div', { class: 'stock__force' }, [
      el('div', { class: 'row' }, [
        el('b', {}, [d.name]),
        el('span', { style: { flex: '1' } }),
        el('span', { class: 'page__sub num' }, [`${Math.round(v)} / 100`]),
      ]),
      el('div', { class: 'stock__bar' }, [
        el('div', { class: 'stock__barfill', style: { width: `${Math.max(0, Math.min(100, v))}%` } }),
      ]),
      el('div', { class: 'page__sub' }, [d.desc]),
    ]);
  }));
}

/** 历史趋势：营收 / 净利润按报告期 */
function trendBody(f: Fundamentals): HTMLElement {
  if (!f.periods.length) return empty('上游未提供财报数据');
  const canvas = el('canvas', { style: { width: '100%', height: '150px', display: 'block' } }) as HTMLCanvasElement;
  const box = el('div', { class: 'canvasbox' }, [
    canvas,
    el('div', { class: 'canvasbox__empty' }, ['暂无足够报告期数据']),
  ]);
  // 报告期按时间正序画
  const ps = [...f.periods].reverse();
  const draw = (): void => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, rect.width || 320);
    const h = 150;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const values = ps.map((p) => p.revenue ?? 0);
    const profits = ps.map((p) => p.netProfit ?? 0);
    const max = Math.max(1, ...values.map(Math.abs), ...profits.map(Math.abs));
    const bw = Math.max(3, (w - 24) / ps.length - 4);
    const y = (v: number): number => h - 20 - (Math.abs(v) / max) * (h - 40);
    const zero = y(0);
    // 颜色跟主题走（浅色主题下白色基准线与浅色文字在白底上等于没画）
    const T = themeOf(store.get().settings.theme);
    ctx.strokeStyle = T.axis;
    ctx.beginPath();
    ctx.moveTo(0, zero);
    ctx.lineTo(w, zero);
    ctx.stroke();
    ps.forEach((p, i) => {
      const x = 12 + i * ((w - 24) / ps.length);
      ctx.fillStyle = T.primary;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x, y(p.revenue ?? 0), bw, Math.abs(zero - y(p.revenue ?? 0)));
      ctx.globalAlpha = 1;
      ctx.fillStyle = (p.netProfit ?? 0) >= 0 ? T.up : T.down;
      ctx.fillRect(x + bw + 1, y(p.netProfit ?? 0), bw, Math.abs(zero - y(p.netProfit ?? 0)));
    });
    ctx.fillStyle = T.textSub;
    ctx.font = '10px sans-serif';
    ctx.fillText('蓝=营收  红/绿=净利', 10, 12);
    if (ps.length) {
      ctx.fillText(ps[0].period, 12, h - 4);
      const last = ps[ps.length - 1].period;
      ctx.fillText(last, w - 10 - ctx.measureText(last).width, h - 4);
    }
    box.querySelector('.canvasbox__empty')?.classList.add('is-hidden');
  };
  // 首次布局后尺寸才确定，延后一帧再画
  requestAnimationFrame(draw);
  return el('div', { class: 'col' }, [box]);
}

function announcementBody(news: NewsItem[]): HTMLElement {
  if (!news.length) return empty('暂无关联公告');
  return el('div', { class: 'col' }, news.slice(0, 30).map((n) =>
    el('div', { class: 'stock__news' }, [
      el('div', { class: 'stock__newst' }, [n.title]),
      el('div', { class: 'page__sub' }, [
        `${n.source || '—'} · ${new Date(n.publishedAt).toLocaleDateString('zh-CN')}`,
      ]),
    ]),
  ));
}

/* ------------------------------------------------------------------ */
/* 组装                                                                */
/* ------------------------------------------------------------------ */

/**
 * 构建 F10 卡片（带 9 个子页）。
 * @param input 基本面 + 资讯
 */
export function buildF10Card(input: F10Input): HTMLElement {
  let tab: F10Tab = 'overview';
  const body = el('div', { class: 'col' });
  const tabs = el('div', { class: 'seg seg--wrap' });

  const paint = (): void => {
    if (!input.fundamentals) {
      body.replaceChildren(empty(input.error ? `基本面暂不可用：${input.error}` : '基本面暂不可用'));
      return;
    }
    const f = input.fundamentals;
    switch (tab) {
      case 'overview': body.replaceChildren(overviewBody(f)); break;
      case 'segment': body.replaceChildren(segmentBody(f)); break;
      case 'holder': body.replaceChildren(holderBody(f)); break;
      case 'capital': body.replaceChildren(capitalBody(f, input.news)); break;
      case 'financial': body.replaceChildren(financialBody(f)); break;
      case 'peers': body.replaceChildren(peersBody(f)); break;
      case 'forces': body.replaceChildren(forcesBody(f)); break;
      case 'trend': body.replaceChildren(trendBody(f)); break;
      case 'announcement': body.replaceChildren(announcementBody(input.news)); break;
    }
  };

  for (const t of TABS) {
    const btn = el('button', {
      class: t.id === tab ? 'is-on' : '',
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
    el('div', { class: 'card__title' }, ['F10']),
    tabs,
    body,
  ]);
}
