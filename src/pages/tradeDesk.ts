/**
 * 分时交易台（1:1 复刻深度分析「个股详情」Tab）
 * ------------------------------------------------------------------
 * 三栏布局：左=分时主图+13副图 / 中=五档盘口+盘口统计+分钟明细 / 右=市场综合12小节。
 * 数据源一次请求 `/api/deepthink/quote_detail`（含五档+分时+资金+财务等）。
 *
 * 本页作为全新独立 Tab 挂在个股详情页顶部，与原有 K线+侧栏卡片并存。
 * 交互对齐深度分析：双击分时图切 K线、↑↓选分钟明细、右键配置副图、30s 自动刷新。
 */

import { el } from '../core/store';
import { api, type DtQuoteDetail } from '../core/api';
import { normT, renderMinuteChart, renderSubchart, SUB_TYPES, type SubId } from '../chart/tradeChart';
import { fmtAmount, fmtNum, fmtOrDash, pctClass } from './table';

/** 默认副图（与深度分析一致） */
const DEFAULT_SUBS: SubId[] = ['volfs', 'mainflow', 'game'];
/** 副图配置 localStorage key */
const SUB_CONFIG_KEY = 'tanghulu.tradeDesk.subs';
/** 自动刷新间隔 30 秒（与深度分析一致） */
const REFRESH_MS = 30_000;
/** 分钟明细最大可见条数 */
const DETAIL_LIMIT = 240;

/** 读取副图配置（本地存储，失败回退默认） */
function loadSubs(): SubId[] {
  try {
    const raw = localStorage.getItem(SUB_CONFIG_KEY);
    if (!raw) return [...DEFAULT_SUBS];
    const arr = JSON.parse(raw) as string[];
    const valid = arr.filter((id) => SUB_TYPES.some((s) => s.id === id)) as SubId[];
    return valid.length ? valid.slice(0, 5) : [...DEFAULT_SUBS];
  } catch {
    return [...DEFAULT_SUBS];
  }
}

/** 保存副图配置 */
function saveSubs(ids: SubId[]): void {
  try { localStorage.setItem(SUB_CONFIG_KEY, JSON.stringify(ids)); } catch { /* 隐私模式忽略 */ }
}

/** 格式化：亿/万 */
function yi(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(v / 1e4).toFixed(2)}万`;
  return v.toFixed(2);
}

/** 带符号百分比 */
function sgnPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

/** 键值行 */
function kv(label: string, value: string, cls = ''): HTMLElement {
  return el('div', { class: 'td-kv' }, [
    el('span', { class: 'td-k' }, [label]),
    el('span', { class: `td-v ${cls}` }, [value]),
  ]);
}

/** 小节容器 */
function section(title: string, body: HTMLElement): HTMLElement {
  return el('div', { class: 'td-sec' }, [
    el('div', { class: 'td-sec-h' }, [title]),
    body,
  ]);
}

/**
 * 渲染五档盘口 + 16 项盘口统计。
 */
function renderOrderBook(q: DtQuoteDetail['quote']): HTMLElement {
  if (!q) return el('div', { class: 'empty' }, ['盘口数据暂无']);
  const ob = q.order_book;
  /** 卖5→卖1（倒序），买1→买5 */
  const askRows = (ob?.asks ?? []).slice(0, 5).reverse().map((x, i) =>
    kv(`卖${5 - i}`, `${x.price.toFixed(2)} / ${Math.round(x.vol)}`, 'is-down'));
  const bidRows = (ob?.bids ?? []).slice(0, 5).map((x, i) =>
    kv(`买${i + 1}`, `${x.price.toFixed(2)} / ${Math.round(x.vol)}`, 'is-up'));
  /** 盘口统计 16 项（8 行 × 2 列） */
  const shares = q.total_mv && q.price ? q.total_mv / q.price : 0;
  const floatShares = q.float_mv && q.price ? q.float_mv / q.price : 0;
  const stats = el('div', { class: 'td-kvgrid' }, [
    kv('现价', fmtOrDash(q.price, 2), pctClass(q.change ?? 0)),
    kv('今开', fmtOrDash(q.open, 2)),
    kv('涨跌', q.change == null ? '—' : `${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)}`, pctClass(q.change ?? 0)),
    kv('最高', fmtOrDash(q.high, 2)),
    kv('涨幅', sgnPct(q.change_pct), pctClass(q.change_pct ?? 0)),
    kv('最低', fmtOrDash(q.low, 2)),
    kv('总手', yi(q.volume)),
    kv('量比', fmtOrDash(q.volume_ratio, 2)),
    kv('外盘', yi(q.outer)),
    kv('内盘', yi(q.inner)),
    kv('换手', q.turnover_pct == null ? '—' : `${q.turnover_pct.toFixed(2)}%`),
    kv('股本', yi(shares)),
    kv('净资', q.pb && q.price ? (q.price / q.pb).toFixed(2) : '—'),
    kv('流通', yi(floatShares)),
    kv('收益', q.pe_dyn && q.price ? (q.price / q.pe_dyn).toFixed(2) : '—'),
    kv('PE(动)', fmtOrDash(q.pe_dyn, 2)),
  ]);
  return el('div', { class: 'col' }, [
    el('div', { class: 'td-price' }, [
      el('span', { class: 'num' }, [fmtOrDash(q.price, 2)]),
      el('span', { class: `num ${pctClass(q.change ?? 0)}` }, [
        `${q.change == null ? '' : (q.change >= 0 ? '+' : '')}${fmtOrDash(q.change, 2)}  ${sgnPct(q.change_pct)}`,
      ]),
    ]),
    el('div', { class: 'td-kvgrid' }, askRows),
    el('div', { class: 'td-mid' }, [q.name || q.code || '']),
    el('div', { class: 'td-kvgrid' }, bidRows),
    stats,
  ]);
}

/**
 * 渲染分钟明细列表（时间/价格/量/额，↑↓ 属性），↑↓ 键切换选中。
 */
function renderMinuteDetail(minute: NonNullable<DtQuoteDetail['minute']>): { node: HTMLElement; setActive: (i: number) => void } {
  const rowsHost = el('div', { class: 'td-detail-list' });
  const rows: HTMLElement[] = [];
  let active = -1;

  minute.slice(0, DETAIL_LIMIT).forEach((m, i) => {
    const prev = i > 0 ? minute[i - 1] : null;
    /** 后端分钟 vol/amount 已是增量；这里只做非负值保护 */
    const vol = Math.max(0, m.vol);
    const amt = Math.max(0, m.amount);
    const diff = prev ? m.price - prev.price : 0;
    const arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : ' ';
    const row = el('div', {
      class: 'td-detail-row',
      onclick: () => setActive(i),
    }, [
      el('span', { class: 'num' }, [normT(m.t)]),
      el('span', { class: `num ${pctClass(diff)}` }, [`${m.price.toFixed(2)}${arrow}`]),
      el('span', { class: 'num' }, [fmtNum(vol, 0)]),
      el('span', { class: 'num' }, [fmtNum(amt / 1e4, 1)]),
    ]);
    rows.push(row);
    rowsHost.append(row);
  });

  function setActive(i: number): void {
    if (!rows.length) return;
    active = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach((r, j) => r.classList.toggle('is-active', j === active));
    rows[active].scrollIntoView({ block: 'nearest' });
  }

  const node = el('div', { class: 'col' }, [
    el('div', { class: 'td-detail-head' }, ['时间', '价格', '量(手)', '额(万)']),
    rowsHost,
  ]);
  return { node, setActive };
}

/** 右栏市场综合 12 小节（与深度分析 renderMarketPanel 对齐） */
function renderMarket(d: DtQuoteDetail): HTMLElement {
  const q = d.quote ?? {};
  const s = d.stats ?? {};
  const f = d.finance ?? {};
  const c = d.company ?? {};
  const fc = d.forecast ?? {};
  const mg = d.margin?.[0];

  return el('div', { class: 'col' }, [
    section('行情（日K）', el('div', { class: 'col' }, [
      kv('60日', sgnPct(s.pct_60d), pctClass(s.pct_60d ?? 0)),
      kv('360日', sgnPct(s.pct_360d), pctClass(s.pct_360d ?? 0)),
      kv('今年', sgnPct(s.pct_ytd), pctClass(s.pct_ytd ?? 0)),
      kv('一年高', fmtOrDash(s.hi_1y, 2)),
      kv('一年低', fmtOrDash(s.lo_1y, 2)),
    ])),
    section('估值/市值', el('div', { class: 'col' }, [
      kv('总市值', yi(q.total_mv)), kv('流通市值', yi(q.float_mv)),
      kv('PE(动)', fmtOrDash(q.pe_dyn, 2)), kv('PB', fmtOrDash(q.pb, 2)),
      kv('量比', fmtOrDash(q.volume_ratio, 2)), kv('换手', q.turnover_pct == null ? '—' : `${q.turnover_pct.toFixed(2)}%`),
    ])),
    section('财务（报告期）', el('div', { class: 'col' }, [
      kv('营收', yi(Number(f.revenue))), kv('营收同比', sgnPct(Number(f.yoy_revenue))),
      kv('净利', yi(Number(f.net_profit))), kv('净利同比', sgnPct(Number(f.yoy_profit))),
      kv('EPS', fmtOrDash(Number(f.eps), 2)), kv('ROE', sgnPct(Number(f.roe))),
    ])),
    section('年度净利(亿)', el('div', { class: 'col' }, (d.profit_trend ?? []).map((p) =>
      kv(String(p.year), `${yi(p.net_profit)} / ${sgnPct(p.yoy)}`, pctClass(p.yoy ?? 0))))),
    section('主力多空', el('div', { class: 'col' }, [
      kv('多方', sgnPct(d.sentiment?.bull_pct), pctClass(d.sentiment?.bull_pct ?? 0)),
      kv('空方', sgnPct(d.sentiment?.bear_pct), pctClass(-(d.sentiment?.bear_pct ?? 0))),
      kv('统计天数', String(d.sentiment?.days ?? '—')),
    ])),
    section(`融资融券${mg?.date ? ` (${mg.date})` : ''}`, el('div', { class: 'col' }, [
      kv('融资余额', yi(mg?.rzye)), kv('融券余额', yi(mg?.rqye)),
      kv('两融合计', yi(mg?.rzrqye)), kv('融资占比', mg?.rzyezb == null ? '—' : `${(mg.rzyezb * 100).toFixed(2)}%`),
    ])),
    section('股东户数', el('div', { class: 'col' }, (d.holders ?? []).slice(0, 3).map((h) =>
      kv(h.date.slice(5), `${h.total.toLocaleString()} / ${sgnPct(h.change_pct)}`, pctClass(h.change_pct ?? 0))))),
    section('龙虎榜', el('div', { class: 'col' }, (d.lhb ?? []).slice(0, 2).map((h) =>
      kv(h.date.slice(5), `${yi(h.amount)} / ${sgnPct(h.change_pct)}`, pctClass(h.change_pct ?? 0))))),
    section('公司', el('div', { class: 'col' }, [
      kv('名称', c.org_name || '—'), kv('行业', c.industry || '—'), kv('市场', c.market || '—'),
    ])),
    section('盈利预测', el('div', { class: 'col' }, [
      kv('机构数', String(fc.org_num ?? '—')), kv('买入', String(fc.buy_num ?? '—')), kv('增持', String(fc.add_num ?? '—')),
      ...(fc.eps_years ?? []).map((e) => kv(`${e.year} ${e.mark}`, fmtOrDash(e.eps, 2))),
    ])),
    section(`最新公告 (${(d.announcements ?? []).length})`, el('div', { class: 'col' }, (d.announcements ?? []).slice(0, 10).map((a) =>
      el('div', {
        class: 'td-ann',
        title: a.title,
        onclick: () => { void openAnnouncementById(a.code); },
      }, [el('span', { class: 'page__sub' }, [a.date.slice(5)]), el('span', {}, [a.title])])))),
  ]);
}

/** 公告弹窗懒加载，避免循环依赖 */
async function openAnnouncementById(code: string): Promise<void> {
  if (!code) return;
  try {
    const { openAnnouncement } = await import('./dtExtra');
    await openAnnouncement(code);
  } catch { /* 弹窗失败不影响面板 */ }
}

/**
 * 渲染分时交易台。
 * @param host 挂载容器
 * @param secid 标的 id
 * @param onSwitchKline 双击分时图时切回 K线的回调
 * @returns 清理函数（停止自动刷新/解绑键盘）
 */
export async function renderTradeDesk(
  host: HTMLElement,
  secid: string,
  onSwitchKline: () => void,
): Promise<() => void> {
  let data: DtQuoteDetail | null = null;
  let subs = loadSubs();
  let activeMinute = -1;
  let disposed = false;

  const leftTop = el('div', { class: 'td-chart' });
  const leftSubs = el('div', { class: 'col' });
  const midHost = el('div', { class: 'col' });
  const rightHost = el('div', { class: 'td-right' });
  const status = el('span', { class: 'page__sub' }, ['加载中…']);
  const subConfigBtn = el('button', {
    class: 'btn btn--sm',
    title: '配置副图（最多 5 个）',
    onclick: () => openSubConfig(),
  }, ['⚙ 副图']);

  const root = el('div', { class: 'td-desk' }, [
    el('div', { class: 'td-toolbar' }, [status, subConfigBtn]),
    el('div', { class: 'td-cols' }, [
      el('div', { class: 'td-left' }, [leftTop, leftSubs]),
      el('div', { class: 'td-mid' }, [midHost]),
      rightHost,
    ]),
  ]);
  host.append(root);

  /** 打开副图配置弹窗 */
  function openSubConfig(): void {
    const selects: HTMLSelectElement[] = subs.map((id) => {
      const sel = el('select', { class: 'select' }) as HTMLSelectElement;
      for (const t of SUB_TYPES) {
        sel.append(el('option', { value: t.id, selected: t.id === id }, [t.name]));
      }
      return sel;
    });
    const countSel = el('select', { class: 'select' }) as HTMLSelectElement;
    for (let i = 1; i <= 5; i++) countSel.append(el('option', { value: String(i), selected: i === subs.length }, [`${i} 个副图`]));
    const apply = (): void => {
      subs = selects.slice(0, Number(countSel.value)).map((s) => s.value as SubId);
      saveSubs(subs);
      paintSubs();
      modal.remove();
    };
    const modal = el('div', { class: 'modal-mask' }, [
      el('div', { class: 'card', style: { width: 'min(420px, 92vw)' } }, [
        el('h3', { class: 'card__title' }, ['分钟副图配置']),
        el('div', { class: 'col' }, [countSel, ...selects]),
        el('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '8px' } }, [
          el('button', { class: 'btn btn--sm', onclick: () => modal.remove() }, ['取消']),
          el('button', { class: 'btn btn--sm', onclick: apply }, ['应用']),
        ]),
      ]),
    ]);
    document.body.append(modal);
  }

  /** 绘制副图 */
  function paintSubs(): void {
    /** data 未加载时用最小合法空壳，各副图自身有空态处理 */
    const safe: DtQuoteDetail = data ?? { code: secid };
    leftSubs.replaceChildren(...subs.map((id) => {
      const name = SUB_TYPES.find((t) => t.id === id)?.name ?? id;
      return el('div', { class: 'td-sub' }, [
        el('div', { class: 'td-sub-h' }, [name]),
        renderSubchart(id, safe),
      ]);
    }));
  }

  /** 全量重绘 */
  function paint(): void {
    if (!data) return;
    const q = data.quote ?? {};
    status.textContent = `${q.name || ''} · 数据源 ${q.source || '—'} · ${new Date().toLocaleTimeString('zh-CN')}`;
    leftTop.replaceChildren(renderMinuteChart(data.minute ?? [], q.pre_close || q.price || 0));
    paintSubs();
    midHost.replaceChildren(renderOrderBook(q));
    const detail = renderMinuteDetail(data.minute ?? []);
    midHost.append(detail.node);
    if (activeMinute >= 0) detail.setActive(activeMinute);
    /** 保存 setter 供键盘事件使用 */
    (root as HTMLElement & { _setActive?: (i: number) => void })._setActive = (i) => {
      activeMinute = i;
      detail.setActive(i);
    };
    rightHost.replaceChildren(renderMarket(data));
  }

  /** 加载数据 */
  async function load(): Promise<void> {
    if (disposed) return;
    try {
      data = await api.getDtQuoteDetail(secid as never);
      paint();
    } catch (e) {
      status.textContent = `加载失败：${(e as Error).message}`;
    }
  }

  /** 键盘：↑↓ 选分钟；双击分时切 K线 */
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    const setter = (root as HTMLElement & { _setActive?: (i: number) => void })._setActive;
    setter?.((data?.minute?.length ?? 0) > 0 ? Math.max(0, Math.min((data?.minute?.length ?? 1) - 1,
      (activeMinute < 0 ? -1 : activeMinute) + (e.key === 'ArrowDown' ? 1 : -1))) : 0);
    if (activeMinute < 0) activeMinute = 0;
  };
  document.addEventListener('keydown', onKey);
  leftTop.addEventListener('dblclick', onSwitchKline);

  await load();
  const timer = window.setInterval(() => { void load(); }, REFRESH_MS);

  return () => {
    disposed = true;
    window.clearInterval(timer);
    document.removeEventListener('keydown', onKey);
    leftTop.removeEventListener('dblclick', onSwitchKline);
  };
}
