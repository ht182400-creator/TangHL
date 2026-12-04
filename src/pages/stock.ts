/**
 * 个股详情页
 * ------------------------------------------------------------------
 * 用户反馈：「为何看不了个股的 K 线详情。网站上可以看。」
 *
 * 根因：全站**没有任何入口**能打开单只标的的 K 线 ——
 *   - 行情页点行无反应；
 *   - 筛选器点行只弹一句 toast；
 *   - 自选页点行是「取消自选」；
 *   - 热力图点方块没有反应。
 * 官网客户端里点任意个股都会进入该股的行情 + K 线详情。
 *
 * 本页按官网的结构实现：
 *   顶部：名称 / 代码 / 现价 / 涨跌额 / 涨跌幅 / 自选
 *   工具条：周期、复权、蜡烛样式、指标（含缠论）
 *   主体：K 线图（主图 + 副图，可缩放平移，十字光标读数）
 *   右侧：行情快照、F10 概览、资金流向、相关资讯
 *
 * 数据全部来自后端真实接口；拿不到就显示「—」，不用 0 冒充。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { displayCode } from '../core/secid';
import { clampKlineLimit, indicatorLimit } from '../core/quota';
import { openStock, type NavCrumb } from '../core/nav';
import { renderCrumbs } from '../ui/crumbs';
import { createChart, type ChartHandle } from '../chart/chart';
import { attachIntradayHover, drawIntraday } from '../chart/intraday';
import { buildChartSpec } from '../chart/plan';
import { INDICATORS } from '../indicators/registry';
import { multiSelect } from '../ui/multiselect';
import { openScriptPanel } from '../ui/scriptPanel';
import { buildF10Card } from './f10';
import { buildDtFinanceCard } from './dtFinance';
import { buildShareholdersCard, buildLhbCard, buildNorthCard, openAnnouncement } from './dtExtra';
import { buildDtMarketCards } from './dtMarket';
import type { DtFinanceFull, DtShareholders, DtNorth } from '../core/api';
import { fmtAmount, fmtNum, fmtOrDash, pctClass } from './table';
import type { Bar, CapitalFlowSummary, Fundamentals, Klt, KlineSeries, NewsItem, Quote, Security } from '../core/types';

/**
 * 时间戳 → 东八区日期（`YYYY-MM-DD`）。
 * K 线的时间戳是「当日 00:00 +08:00」，用本地时区取日期在非东八区机器上会偏一天，
 * 所以这里统一按东八区换算，界面上显示与接口回溯用的是同一个日子。
 */
function cnDayStr(t: number): string {
  const d = new Date(t + 8 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** 周期选项（与布局页一致） */
const KLT_OPTIONS: { v: Klt; n: string }[] = [
  { v: 5, n: '5分' },
  { v: 15, n: '15分' },
  { v: 30, n: '30分' },
  { v: 60, n: '60分' },
  { v: 101, n: '日' },
  { v: 102, n: '周' },
  { v: 103, n: '月' },
];

/** 复权方式 */
const FQT_OPTIONS: { v: 0 | 1 | 2; n: string }[] = [
  { v: 1, n: '前复权' },
  { v: 0, n: '不复权' },
  { v: 2, n: '后复权' },
];

/** 蜡烛样式 */
const STYLE_OPTIONS: { v: 'hollow' | 'ohlc' | 'area' | 'hidden'; n: string }[] = [
  { v: 'hollow', n: '空心蜡烛' },
  { v: 'ohlc', n: '美国线' },
  { v: 'area', n: '面积图' },
  { v: 'hidden', n: '隐藏K线' },
];

/** 默认叠加的指标 */
const DEFAULT_INDICATORS = ['ma', 'vol', 'macd'];

export async function render(host: HTMLElement, params: Record<string, unknown>): Promise<() => void> {
  let secid = params.secid ? String(params.secid) : '';
  let klt: Klt = 101;
  let fqt: 0 | 1 | 2 = 1;
  let style: 'hollow' | 'ohlc' | 'area' | 'hidden' = 'hollow';
  let indicatorIds: string[] = [...DEFAULT_INDICATORS];

  let chart: ChartHandle | null = null;
  let bars: Bar[] = [];
  let quote: Quote | null = null;

  /* ------------------------------ 结构 ------------------------------ */

  const headHost = el('div', { class: 'stock__head' });
  const toolbar = el('div', { class: 'row' });
  const chartHost = el('div', { class: 'stock__chart' });
  const readout = el('div', { class: 'stock__readout' });
  const sideHost = el('div', { class: 'stock__side scroll-x' });
  /** 分时交易台挂载点（与原有 K线+侧栏并存，通过顶部 Tab 切换） */
  const deskHost = el('div', { class: 'stock__desk' });

  /** 树形返回路径（引擎离线时也会走到本降级页，返回条保持一致） */
  const crumbs = Array.isArray(params.crumbs) ? (params.crumbs as NavCrumb[]) : [];
  const crumbNode = renderCrumbs(crumbs);
  const body = el('div', { class: 'stock__body' }, [
    el('div', { class: 'stock__main' }, [chartHost, readout]),
    sideHost,
  ]);
  const root = el('div', { class: 'stock' }, [
    ...(crumbNode ? [crumbNode] : []),
    headHost,
    el('div', { class: 'stock__tabs' }, [
      el('button', { class: 'btn btn--sm is-on', 'data-view': 'kline' }, ['K线详情']),
      el('button', { class: 'btn btn--sm', 'data-view': 'desk' }, ['分时交易台']),
    ]),
    toolbar,
    body,
    deskHost,
  ]);
  host.append(root);

  /* ------------------------------ 工具条 ------------------------------ */

  const kltSel = el('select', { class: 'select', 'aria-label': 'K 线周期' }, KLT_OPTIONS.map((k) =>
    el('option', { value: String(k.v), selected: k.v === klt }, [k.n]),
  ));
  const fqtSel = el('select', { class: 'select', 'aria-label': '复权方式' }, FQT_OPTIONS.map((f) =>
    el('option', { value: String(f.v), selected: f.v === fqt }, [f.n]),
  ));
  const styleSel = el('select', { class: 'select', 'aria-label': 'K 线样式' }, STYLE_OPTIONS.map((s) =>
    el('option', { value: s.v, selected: s.v === style }, [s.n]),
  ));
  const indicatorPicker = multiSelect({
    options: INDICATORS.map((ind) => {
      const unlocked = store.hasIndicator(ind.id);
      return {
        value: ind.id,
        label: unlocked ? ind.name : `${ind.name} 🔒`,
        disabled: !unlocked,
        title: unlocked ? ind.name : `${ind.name}（当前档位不可用，升级会员解锁）`,
      };
    }),
    selected: indicatorIds,
    placeholder: '选择指标',
    width: 210,
    onChange: (values) => {
      const limit = indicatorLimit();
      let ids = values;
      if (limit > 0 && ids.length > limit) {
        ids = ids.slice(0, limit);
        indicatorPicker.setSelected(ids);
        toast(`当前档位每张图最多 ${limit} 个指标，已保留前 ${limit} 个；升级会员可叠加更多`, 'warn');
      }
      indicatorIds = ids;
      indicatorPicker.setTitle(`已选 ${ids.length} 个 · 上限 ${limit}`);
      applySpec();
    },
  });
  indicatorPicker.setTitle(`已选 ${indicatorIds.length} 个 · 上限 ${indicatorLimit()}`);

  kltSel.addEventListener('change', () => {
    klt = Number(kltSel.value) as Klt;
    void loadKline();
  });
  fqtSel.addEventListener('change', () => {
    fqt = Number(fqtSel.value) as 0 | 1 | 2;
    void loadKline();
  });
  styleSel.addEventListener('change', () => {
    style = styleSel.value as typeof style;
    applySpec();
  });
  toolbar.append(
    el('span', { class: 'page__sub' }, ['周期']), kltSel,
    el('span', { class: 'page__sub' }, ['复权']), fqtSel,
    el('span', { class: 'page__sub' }, ['样式']), styleSel,
    el('span', { class: 'page__sub' }, ['指标']), indicatorPicker.root,
    el('button', {
      class: 'btn btn--sm',
      title: '脚本指标：用 TScript 写自定义指标并画到图上',
      onclick: () => openScriptPanel(() => applySpec()),
    }, ['脚本指标']),
    el('span', { style: { flex: '1' } }),
    el('button', { class: 'btn btn--sm', onclick: () => void loadAll() }, ['刷新']),
  );

  /* ------------------------------ 头部 ------------------------------ */

  function renderHead(): void {
    if (!quote) {
      headHost.replaceChildren(el('div', { class: 'page__sub' }, ['加载行情…']));
      return;
    }
    const cls = pctClass(quote.pct);
    const watched = store.isWatched(quote.secid);
    headHost.replaceChildren(
      el('div', { class: 'row' }, [
        el('b', { class: 'stock__name' }, [quote.name || '—']),
        el('span', { class: 'page__sub num' }, [displayCode(quote.secid)]),
        el('span', { class: `stock__price num ${cls}` }, [fmtNum(quote.price)]),
        el('span', { class: `num ${cls}` }, [
          `${quote.change >= 0 ? '+' : ''}${fmtNum(quote.change)}`,
        ]),
        el('span', { class: `num ${cls}` }, [
          `${quote.pct >= 0 ? '+' : ''}${fmtNum(quote.pct)}%`,
        ]),
        // 盘前（未开盘）最新价其实是昨收，必须标出来，不能让人误读成实时价
        quote.stale ? el('span', { class: 'tbl__stale', title: '当前尚未开盘，显示的是上一交易日收盘价' }, ['昨收']) : null,
        el('span', { style: { flex: '1' } }),
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            store.toggleWatch(quote!.secid);
            renderHead();
            toast(watched ? '已移出自选' : '已加入自选', watched ? 'info' : 'ok');
          },
        }, [watched ? '★ 移出自选' : '☆ 加入自选']),
      ]),
    );
  }

  /* ------------------------------ K 线 ------------------------------ */

  function applySpec(): void {
    if (!chart || !bars.length) return;
    chart.setSpec(buildChartSpec(bars, indicatorIds, style, { scripts: store.enabledScripts() }));
  }

  async function loadKline(): Promise<void> {
    if (!secid) return;
    chartHost.replaceChildren(el('div', { class: 'empty' }, ['加载 K 线…']));
    let series: KlineSeries;
    try {
      series = await api.getKline(secid, klt, fqt, clampKlineLimit(1500));
    } catch (e) {
      chartHost.replaceChildren(el('div', { class: 'empty' }, [`K 线加载失败：${(e as Error).message}`]));
      return;
    }
    if (!series.bars.length) {
      chartHost.replaceChildren(el('div', { class: 'empty' }, ['暂无 K 线数据']));
      return;
    }
    bars = series.bars;
    /*
     * IPO 首日只有 1 根 bar 时，服务端拿不到真实昨收（发行价），
     * prevClose 置 0 并标 prevCloseUnknown。这里用已加载的行情快照昨收
     * 修正首根 bar 的涨跌幅，避免头部 +304% / K线 0.00% 自相矛盾。
     */
    if ((series as { prevCloseUnknown?: boolean }).prevCloseUnknown && quote?.prevClose && bars.length) {
      const first = bars[0];
      bars = [{ ...first, pct: ((first.close - quote.prevClose) / quote.prevClose) * 100 }, ...bars.slice(1)];
    }
    chartHost.replaceChildren();
    chart?.destroy();
    chart = createChart(chartHost, { style, showVolume: true, theme: store.get().settings.theme });
    chart.setData(bars);
    applySpec();
    chart.on((e) => {
      if (e.type === 'dblclick' && e.data?.bar) {
        // 双击历史日K某根 → 弹出该日的「日K详情」
        openDayDetail(e.data.bar as Bar);
        return;
      }
      if (e.type !== 'crosshair' || !e.data?.bar) return;
      const b = e.data.bar as Bar;
      readout.textContent = [
        new Date(b.t).toLocaleDateString('zh-CN'),
        `开 ${fmtNum(b.open)}`,
        `高 ${fmtNum(b.high)}`,
        `低 ${fmtNum(b.low)}`,
        `收 ${fmtNum(b.close)}`,
        `涨跌 ${b.pct >= 0 ? '+' : ''}${fmtNum(b.pct)}%`,
        `量 ${fmtAmount(b.volume)}`,
      ].join('　');
    });
    // 降级数据源提示（复权口径可能与主通道不同）
    if (series.source) {
      const name = series.source === 'sina' ? '新浪' : series.source === 'tencent' ? '腾讯' : series.source === 'tdx' ? '通达信' : series.source;
      const adj = series.adjust === 'none' ? '不复权' : series.adjust === 'qfq' ? '前复权' : series.adjust === 'hfq' ? '后复权' : '';
      chartHost.append(el('div', {
        class: 'tbl__src',
        title: '当前使用公开备用通道取数，口径与主通道可能不同',
      }, [`降级数据源 ${name}${adj ? ` · ${adj}` : ''}`]));
    }
  }

  /* ---------------------------- 日K详情 ---------------------------- */
  /**
   * 「日K详情」弹窗 —— 双击历史日K某根时弹出。
   * ------------------------------------------------------------------
   * 之前图表引擎把 stage 的 dblclick 事件**丢掉了**（派发了但没接），
   * 所以双击任何一根日K都毫无反应，用户看到的现象就是
   * 「双击历史日K线里的某一天，怎么不出现那天的详细」。
   *
   * 弹窗内容：
   *   1. 当日行情明细（开/高/低/收、涨跌额、涨跌幅、振幅、量、额、换手率）；
   *   2. 当日分时走势（5 分钟线 + 均价线，昨收为中轴）。
   *
   * 分时取不到时**如实说明原因**，不画空白图充数。
   */
  function openDayDetail(bar: Bar): void {
    const idx = bars.findIndex((b) => b.t === bar.t);
    const prev = idx > 0 ? bars[idx - 1] : undefined;
    const prevClose = prev?.close ?? bar.open;
    const change = prevClose > 0 ? Number((bar.close - prevClose).toFixed(2)) : 0;
    const pct = prevClose > 0 ? Number((((bar.close - prevClose) / prevClose) * 100).toFixed(2)) : bar.pct;
    const amplitude = prevClose > 0 ? Number((((bar.high - bar.low) / prevClose) * 100).toFixed(2)) : null;
    const dayCn = cnDayStr(bar.t);
    const canvas = el('canvas', { class: 'daydetail__chart' });
    const tip = el('div', {
      class: 'card',
      style: {
        position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: '5',
        padding: '4px 6px', fontSize: '11px', lineHeight: '1.5', whiteSpace: 'pre-line',
      },
    });
    const chartBox = el('div', { class: 'daydetail__chartbox' }, [canvas, tip]);
    const note = el('div', { class: 'page__sub' }, ['加载当日分时…']);
    const modal = el('div', { class: 'modal' });
    /** 分时图悬浮监听的清理函数，弹窗关闭时释放 */
    let intradayCleanup: (() => void) | null = null;
    const closeModal = (): void => {
      intradayCleanup?.();
      intradayCleanup = null;
      modal.remove();
    };
    const panel = el('div', { class: 'modal__panel daydetail' }, [
      el('h3', { class: 'modal__title' }, [`日K详情 · ${dayCn} ${quote?.name ?? ''}`]),
      el('div', { class: 'stock__kvgrid' }, [
        kv('开盘', fmtNum(bar.open)),
        kv('最高', fmtNum(bar.high)),
        kv('最低', fmtNum(bar.low)),
        kv('收盘', fmtNum(bar.close)),
        kv('涨跌额', `${change >= 0 ? '+' : ''}${fmtNum(change)}`, pctClass(change)),
        kv('涨跌幅', `${pct >= 0 ? '+' : ''}${fmtNum(pct)}%`, pctClass(pct)),
        kv('振幅', amplitude === null ? '—' : `${fmtNum(amplitude)}%`),
        kv('成交量', fmtAmount(bar.volume)),
        kv('成交额', fmtAmount(bar.amount)),
        kv('换手率', bar.turnover > 0 ? `${fmtNum(bar.turnover)}%` : '—'),
      ]),
      chartBox,
      note,
      el('div', { style: { marginTop: '12px', textAlign: 'right' } }, [
        el('button', { class: 'btn btn--sm', onclick: closeModal }, ['关闭']),
      ]),
    ]);
    modal.append(panel);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    document.body.append(modal);

    if (!secid) return;
    void (async () => {
      try {
        const series = await api.getIntraday(secid, dayCn, fqt);
        const mins = series.bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
        if (!mins.length) {
          /*
           * 分时数据覆盖的真实边界（已实测）：
           * - 本地通达信 .lc1：每只票只缓存约 3 个月（如 920505 为 2026-05-06 ~ 08-14）；
           * - 在线源（腾讯/新浪）：只给最近约 5 个交易日的历史分时。
           * 因此中间大段日期任何源都没有分钟线。旧文案「上游只保留 30 个交易日」
           * 会把用户误导成「再等等就有」，实际是取不到，必须说清。
           */
          note.textContent =
            '该日分时数据不可用：本地通达信分钟线仅覆盖有限历史区间，在线源只提供最近数个交易日；' +
            '这段日期无任何数据源有分钟线。上方日K数据不受影响。';
          return;
        }
        /*
         * 分时与日K必须**同一复权口径**，否则两条曲线对不上。
         * 备用通道的分钟线是不复权的，而日K可能是前复权 ——
         * 差得离谱时宁可不画，也不能给一张错位的分时图。
         */
        const lastClose = mins[mins.length - 1].close;
        const diff = bar.close > 0 ? Math.abs(lastClose - bar.close) / bar.close : 1;
        if (diff > 0.005) {
          note.textContent =
            `该日分时与日K复权口径不一致（收盘价差 ${(diff * 100).toFixed(2)}%），暂不展示分时图`;
          return;
        }
        const ok = drawIntraday(canvas, mins, { prevClose });
        if (!ok) {
          note.textContent = '该日分时数据不可用';
          return;
        }
        intradayCleanup = attachIntradayHover(canvas, mins, { prevClose }, tip);
        const src = series.source ? (series.source === 'sina' ? '新浪' : series.source === 'tencent' ? '腾讯' : series.source === 'tdx' ? '通达信' : series.source) : '东财主通道';
        note.textContent = `当日分时（${src} · ${mins.length} 根 5 分钟线 · 昨收 ${fmtNum(prevClose)}）　价格线 / 均价线 / 成交量柱，悬停查看明细`;
      } catch (e) {
        note.textContent = `分时加载失败：${(e as Error).message}`;
      }
    })();
  }

  /* ------------------------------ 侧栏 ------------------------------ */

  function kv(label: string, value: string, cls = ''): HTMLElement {
    return el('div', { class: 'stock__kv' }, [
      el('span', { class: 'stock__k' }, [label]),
      el('span', { class: `stock__v num ${cls}` }, [value]),
    ]);
  }

  /**
   * 「主力净占比」的口径说明。
   * ------------------------------------------------------------------
   * 占比有三种来路，口径互不相同，必须如实标出来，不能混着比：
   * - upstream   东财 f57 原值；
   * - equivalent 本地按**同口径**（主力净额 ÷ 成交额）算出（新浪降级通道走这条）；
   * - derived    本地兜底算式（分子分母都和成交额口径不同）。
   */
  function ratioTitle(cf: CapitalFlowSummary): string {
    switch (cf.ratioSource) {
      case 'derived':
        return '上游未提供「主力净占比」，此值为本地兜底算式（主力净额 ÷ 各单类净额绝对值之和），与成交额口径不同';
      case 'equivalent':
        return '主力净额 ÷ 当日成交额（与上游 f57 同口径，由本地计算）';
      case 'unknown':
        return '缺少当日成交额，无法计算「主力净占比」';
      default:
        return '主力净额 ÷ 当日成交额（上游原值口径）';
    }
  }

  /** 资金流向卡片下方的口径注脚（降级来源 / 占比算法） */
  function flowNotes(cf: CapitalFlowSummary): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (cf.degraded) {
      const label = cf.source === 'sina' ? '新浪资金流' : (cf.source || '备用通道');
      out.push(el('div', { class: 'page__sub' }, [
        `降级数据源 ${label}（主通道 push2his 暂不可用）`,
      ]));
    }
    if (cf.ratioSource === 'derived') {
      out.push(el('div', { class: 'page__sub' }, [
        '主力净占比为本地兜底算式（上游未提供该口径），与「主力净额 ÷ 成交额」不可直接比较',
      ]));
    } else if (cf.ratioSource === 'equivalent') {
      out.push(el('div', { class: 'page__sub' }, [
        '主力净占比 = 主力净额 ÷ 当日成交额（与东财 f57 同口径）',
      ]));
    } else if (cf.mainRatio === null) {
      out.push(el('div', { class: 'page__sub' }, ['缺少当日成交额，主力净占比无法计算']));
    }
    return out;
  }

  async function loadSide(): Promise<void> {
    sideHost.replaceChildren(el('div', { class: 'empty' }, ['加载基本面…']));
    const cards: HTMLElement[] = [];

    /* --- 行情快照 --- */
    if (quote) {
      cards.push(el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['行情快照']),
        el('div', { class: 'stock__kvgrid' }, [
          kv('最新价', fmtNum(quote.price), pctClass(quote.pct)),
          kv('涨跌额', `${quote.change >= 0 ? '+' : ''}${fmtNum(quote.change)}`, pctClass(quote.pct)),
          kv('涨跌幅', `${quote.pct >= 0 ? '+' : ''}${fmtNum(quote.pct)}%`, pctClass(quote.pct)),
          kv('昨收', fmtNum(quote.prevClose)),
          kv('今开', fmtNum(quote.open)),
          kv('最高', fmtNum(quote.high)),
          kv('最低', fmtNum(quote.low)),
          kv('振幅', `${fmtNum((quote.high - quote.low) / Math.max(quote.prevClose, 0.0001) * 100)}%`),
          kv('成交量', fmtAmount(quote.volume)),
          kv('成交额', fmtAmount(quote.amount)),
          kv('换手率', `${fmtOrDash(quote.turnover)}%`),
          kv('量比', fmtOrDash(quote.volumeRatio)),
          kv('市盈率', quote.pe ? fmtNum(quote.pe) : '—'),
          kv('市净率', quote.pb ? fmtNum(quote.pb) : '—'),
          kv('总市值', fmtAmount(quote.marketCap)),
          kv('流通市值', fmtAmount(quote.floatCap)),
        ]),
      ]));
    }

    /* --- 深度分析数据（并发生成，不阻塞彼此） --- */
    const financePromise: Promise<{ data: DtFinanceFull | null; error?: string }> =
      api.getDtFinanceFull(secid, quote?.price ?? 0)
        .then((data) => ({ data }))
        .catch((e: Error) => ({ data: null, error: e.message }));
    /** 股东户数 / 龙虎榜 / 北向：单数据接口，冷缓存 0.6~0.9s，失败各自降级不影响整页 */
    const holdersPromise: Promise<{ data: DtShareholders | null; error?: string }> =
      api.getDtShareholders(secid).then((data) => ({ data })).catch((e: Error) => ({ data: null, error: e.message }));
    const lhbPromise: Promise<{ data: Awaited<ReturnType<typeof api.getDtLhb>> | null; error?: string }> =
      api.getDtLhb(secid, 5).then((data) => ({ data })).catch((e: Error) => ({ data: null, error: e.message }));
    const northPromise: Promise<{ data: DtNorth | null; error?: string }> =
      api.getDtNorth(secid, 5).then((data) => ({ data })).catch((e: Error) => ({ data: null, error: e.message }));
    /** 市场综合（区间/预测/多空/两融/近5日主力）：复用已有的 full 接口，无新后端 */
    const marketPromise: Promise<Record<string, unknown> | null> =
      api.getDtFull(secid).catch(() => null);

    /* --- F10（官网 9 个子页） --- */
    let f10: Fundamentals | null = null;
    let f10Err = '';
    try {
      f10 = await api.getFundamentals(secid);
    } catch (e) {
      f10Err = (e as Error).message;
    }

    /* --- 相关资讯 --- */
    let newsList: NewsItem[] = [];
    try {
      newsList = await api.getNews(secid, 20);
    } catch {
      newsList = [];
    }

    /* --- 资金流向 --- */
    try {
      const cf = await api.getCapitalFlow(secid);
      const mainCls = cf.main === null ? '' : pctClass(cf.main);
      cards.push(el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['资金流向']),
        el('div', { class: 'stock__kvgrid' }, [
          kv('主力净流入', fmtAmount(cf.main), mainCls),
          el('div', { class: 'stock__kv' }, [
            el('span', { class: 'stock__k', title: ratioTitle(cf) }, ['主力净占比']),
            el('span', { class: 'stock__v num' }, [
              cf.mainRatio === null ? '—' : `${fmtNum(cf.mainRatio)}%`,
            ]),
          ]),
          kv('超大单', fmtAmount(cf.superLarge)),
          kv('大单', fmtAmount(cf.large)),
          kv('中单', fmtAmount(cf.medium)),
          kv('小单', fmtAmount(cf.small)),
        ]),
        ...flowNotes(cf),
      ]));
    } catch {
      cards.push(el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['资金流向']),
        el('div', { class: 'page__sub' }, ['资金流向数据暂不可用']),
      ]));
    }

    /* --- 深度分析财务面板 + 剩余面板（股东/龙虎榜/北向） --- */
    const finance = await financePromise;
    cards.push(buildDtFinanceCard(finance.data, finance.error));
    const holders = await holdersPromise;
    cards.push(buildShareholdersCard(holders.data, holders.error));
    const lhb = await lhbPromise;
    cards.push(buildLhbCard(lhb.data, lhb.error));
    const north = await northPromise;
    cards.push(buildNorthCard(north.data, north.error));

    /* --- 市场综合（区间/预测/多空/两融/近5日主力） --- */
    const market = await marketPromise;
    cards.push(...buildDtMarketCards(market, quote?.price ?? undefined));

    /* --- F10 面板 --- */
    cards.push(buildF10Card({ fundamentals: f10, news: newsList, error: f10Err }));

    /* --- 相关资讯（公司公告带 id 的点击看正文） --- */
    cards.push(el('div', { class: 'card' }, [
      el('div', { class: 'card__title' }, [`相关资讯（${newsList.length}）`]),
      newsList.length
        ? el('div', { class: 'col' }, newsList.slice(0, 8).map((n) => {
          /** 只有公司公告（有 art_code）才绑定正文弹窗，普通资讯保持纯展示 */
          const annId = n.source === '公司公告' && n.id ? n.id : '';
          return el('div', {
            class: 'stock__news',
            title: annId ? '点击查看公告正文' : '',
            style: annId ? { cursor: 'pointer' } : {},
            onclick: annId ? () => void openAnnouncement(annId) : undefined,
          }, [
            el('div', { class: 'stock__newst' }, [n.title]),
            el('div', { class: 'page__sub' }, [
              `${n.source || '—'} · ${new Date(n.publishedAt).toLocaleDateString('zh-CN')}`,
            ]),
          ]);
        }))
        : el('div', { class: 'page__sub' }, ['暂无关联资讯']),
    ]));

    sideHost.replaceChildren(...cards);
  }

  /* ------------------------------ 选股入口 ------------------------------ */

  /**
   * 没有 secid 时（用户直接打开本页），给出搜索入口。
   * 不能只显示「请从行情页进入」——那等于把功能做一半。
   */
  function renderPicker(): void {
    headHost.replaceChildren(el('div', { class: 'row' }, [
      el('b', {}, ['个股详情']),
      el('span', { class: 'page__sub' }, ['搜索代码 / 名称 / 拼音打开任意标的']),
    ]));
    const result = el('div', { class: 'picker__result' });
    const input = el('input', {
      class: 'input',
      placeholder: '输入代码 / 名称 / 拼音，例如 600519 或 茅台',
      oninput: (e: Event) => {
        const q = (e.target as HTMLInputElement).value.trim();
        if (!q) {
          result.replaceChildren();
          return;
        }
        void api.searchSymbols(q, 20).then((list: Security[]) => {
          result.replaceChildren(...list.map((s) =>
            el('div', {
              class: 'picker__row',
              onclick: () => {
                secid = s.secid;
                void loadAll();
              },
            }, [
              el('span', {}, [s.name]),
              el('span', { class: 'page__sub num' }, [displayCode(s.secid)]),
            ])));
        }).catch(() => result.replaceChildren(el('div', { class: 'page__sub' }, ['搜索失败'])));
      },
    });
    chartHost.replaceChildren(el('div', { class: 'stock__picker' }, [input, result]));
    sideHost.replaceChildren();
    readout.textContent = '';
  }

  /* ------------------------------ 装载 ------------------------------ */

  async function loadAll(): Promise<void> {
    if (!secid) {
      renderPicker();
      return;
    }
    headHost.replaceChildren(el('div', { class: 'page__sub' }, ['加载中…']));
    try {
      quote = await api.getQuote(secid);
    } catch (e) {
      quote = null;
      headHost.replaceChildren(el('div', { class: 'page__sub' }, [`行情加载失败：${(e as Error).message}`]));
    }
    renderHead();
    await loadKline();
    await loadSide();
  }

  /* ------------------------------ 交易台切换 ------------------------------ */

  /** 当前视图：kline=原有 K线+侧栏；desk=分时交易台 */
  let view: 'kline' | 'desk' = 'kline';
  /** 交易台清理函数 */
  let deskCleanup: (() => void) | null = null;

  /** 切换视图（双击分时图时也能切回 K线） */
  async function switchView(next: 'kline' | 'desk'): Promise<void> {
    if (view === next) return;
    view = next;
    root.querySelectorAll('.stock__tabs button').forEach((b) =>
      b.classList.toggle('is-on', (b as HTMLElement).dataset.view === next));
    body.style.display = next === 'kline' ? '' : 'none';
    deskHost.style.display = next === 'desk' ? '' : 'none';
    toolbar.style.display = next === 'kline' ? '' : 'none';

    if (next === 'desk') {
      if (!secid) return;
      const { renderTradeDesk } = await import('./tradeDesk');
      deskCleanup = await renderTradeDesk(deskHost, secid, () => { void switchView('kline'); });
    } else {
      deskCleanup?.();
      deskCleanup = null;
      deskHost.replaceChildren();
      chart?.resize();
    }
  }

  root.querySelectorAll<HTMLButtonElement>('.stock__tabs button').forEach((btn) => {
    btn.addEventListener('click', () => { void switchView(btn.dataset.view as 'kline' | 'desk'); });
  });
  deskHost.style.display = 'none';

  /* ------------------------------ 生命周期 ------------------------------ */

  const onResize = () => chart?.resize();
  window.addEventListener('resize', onResize);

  await loadAll();

  return () => {
    window.removeEventListener('resize', onResize);
    indicatorPicker.destroy();
    deskCleanup?.();
    chart?.destroy();
    chart = null;
  };
}

/** 供其它页面调用：打开个股详情 */
export { openStock };
