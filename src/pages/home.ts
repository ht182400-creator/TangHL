/**
 * 首页 —— 概览仪表盘
 * ------------------------------------------------------------------
 * 指数卡片、市场节奏摘要、涨跌幅前列板块、全市场热力缩略与快捷入口。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import { startPolling } from '../core/polling';
import { openStock } from '../core/nav';
import { fmtAmount, fmtOrDash, fmtPct, pctClass } from './table';
import { pctToRgb, squarify } from '../market/heatmap';
import { codeLabel, displayCode } from '../core/secid';
import type { Quote } from '../core/types';

/**
 * 顶部四大指数。
 * `secid` 是内部标识（含市场前缀），只用于请求；
 * **界面上展示的是 `displayCode()` 出来的 SH/SZ + 6 位代码**，
 * 直接把 `1.000001` 这种内部标识甩给用户是错的。
 */
const INDEXES: { secid: string; name: string }[] = [
  { secid: '1.000001', name: '上证指数' },
  { secid: '0.399001', name: '深证成指' },
  { secid: '0.399006', name: '创业板指' },
  { secid: '1.000300', name: '沪深 300' },
];

/** 快捷入口 */
const SHORTCUTS: { page: string; name: string; desc: string }[] = [
  { page: 'quotes', name: '行情', desc: '沪深京全市场实时行情' },
  { page: 'layout', name: '布局', desc: '多窗口超级图表工作台' },
  { page: 'heatmap', name: '热力图', desc: '全市场板块热力分布' },
  { page: 'rrg', name: '相对轮动', desc: '行业相对强弱象限' },
  { page: 'backtest', name: '回测', desc: '策略脚本历史回放' },
];

/** 首页热力缩略图取数条数 */
const HEAT_THUMB_SIZE = 400;
/** 首页热力缩略图最小画布尺寸 */
const HEAT_THUMB_MIN_W = 120;
const HEAT_THUMB_MIN_H = 90;
/** 首页热力缩略图显示名称的最小块尺寸 */
const HEAT_THUMB_LABEL_W = 54;
const HEAT_THUMB_LABEL_H = 18;
/** 首页热力缩略图显示涨跌幅的最小高度 */
const HEAT_THUMB_PCT_H = 30;

/** 全局外壳句柄（main.ts 注入） */
interface ThlShell {
  go(pageId: string, params?: Record<string, unknown>): void;
}

function goPage(pageId: string): void {
  const g = (window as unknown as { __thl?: { shell?: ThlShell } }).__thl;
  g?.shell?.go(pageId);
}

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  const body = el('div');

  /* ------------------------------ 工具 ------------------------------ */

  async function loadIndexes(): Promise<HTMLElement[]> {
    const res = await Promise.allSettled(INDEXES.map((i) => api.getQuote(i.secid)));
    return INDEXES.map((idx, i) => {
      const r = res[i];
      if (r.status !== 'fulfilled' || !r.value) {
        return el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, [idx.name]),
          el('div', { class: 'empty', style: { padding: '12px' } }, ['行情获取失败']),
        ]);
      }
      const q = r.value;
      const src = q.degraded ? (q.source === 'tencent' ? '腾讯' : q.source === 'sina' ? '新浪' : q.source === 'tdx' ? '通达信' : '备用通道') : '';
      return el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, [
          idx.name,
          el('span', { class: 'sp', title: codeLabel(idx.secid) }, [displayCode(idx.secid)]),
          // 降级来源必须标出来：降级通道的指数与个股走的是不同接口，
          // 用户需要知道当前看到的不是主通道口径
          src ? el('span', { class: 'pane__src', title: '主通道暂不可用，当前取自备用通道' }, [`降级 ${src}`]) : null,
        ]),
        el('div', { class: 'stat' }, [
          el('div', { class: 'stat__k' }, ['最新价']),
          el('div', { class: 'stat__v num' }, [Number.isFinite(q.price) ? q.price.toFixed(2) : '—']),
        ]),
        el('div', { class: 'row', style: { justifyContent: 'space-between', marginTop: '6px' } }, [
          el('span', { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
          el('span', { class: 'page__sub num' }, [`${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)}`]),
        ]),
      ]);
    });
  }

  async function loadRhythm(): Promise<HTMLElement> {
    try {
      const r = await api.getMarketRhythm();
      const stat = (k: string, v: string, cls = ''): HTMLElement =>
        el('div', { class: 'stat' }, [
          el('div', { class: 'stat__k' }, [k]),
          el('div', { class: `stat__v num ${cls}` }, [v]),
        ]);
      return el('div', { class: 'grid grid--2' }, [
        stat('涨停家数', fmtOrDash(r.limitUp, 0), 'up'),
        stat('跌停家数', fmtOrDash(r.limitDown, 0), 'down'),
        stat('赚钱效应', fmtOrDash(r.moneyEffect, 1, '%'), r.moneyEffect !== null && r.moneyEffect >= 50 ? 'up' : 'down'),
        stat('封板率', fmtOrDash(r.sealRate, 1, '%')),
        stat('最高连板', fmtOrDash(r.maxConsecutive, 0), 'up'),
        stat('上涨 / 下跌', `${fmtOrDash(r.advancers, 0)} / ${fmtOrDash(r.decliners, 0)}`),
      ]);
    } catch (e) {
      return el('div', { class: 'empty' }, [`节奏数据加载失败：${(e as Error).message}`]);
    }
  }

  async function loadBoards(): Promise<HTMLElement> {
    try {
      const boards = await api.getBoards('industry');
      const sorted = boards.slice().sort((a, b) => b.pct - a.pct);
      const top = sorted.slice(0, 6);
      const bottom = sorted.slice(-6).reverse();
      const row = (b: (typeof sorted)[number]): HTMLElement =>
        el('div', { class: 'row', style: { justifyContent: 'space-between', padding: '3px 0' } }, [
          el('span', {}, [b.name]),
          el('span', { class: 'row' }, [
            el('span', { class: 'page__sub num' }, [fmtAmount(b.amount)]),
            el('span', { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
          ]),
        ]);
      return el('div', { class: 'col' }, [
        el('div', { class: 'page__sub' }, ['领涨板块']),
        ...top.map(row),
        el('div', { class: 'page__sub', style: { marginTop: '8px' } }, ['领跌板块']),
        ...bottom.map(row),
      ]);
    } catch (e) {
      return el('div', { class: 'empty' }, [`板块数据加载失败：${(e as Error).message}`]);
    }
  }

  /** 首页热力缩略图命中测试用的块与代码映射 */
  let thumbRects: ReturnType<typeof squarify> = [];
  const thumbQuotes = new Map<string, Quote>();

  /**
   * 全市场热力缩略图。
   * 之前只画色块、没有交互，用户点它毫无反应；现在给大块写名字，
   * 并把命中结果留给 hover / click 使用。
   */
  async function loadHeatThumb(canvas: HTMLCanvasElement): Promise<void> {
    try {
      const list = await api.getList('all', { sort: 'amount', size: HEAT_THUMB_SIZE });
      thumbQuotes.clear();
      for (const q of list.items) thumbQuotes.set(q.code, q);
      const items = list.items.map((q: Quote) => ({
        code: q.code,
        name: q.name,
        // 盘前成交额为 0 时用总市值兜底，避免缩略图整片空白
        value: q.amount > 0 ? q.amount : (q.marketCap ?? 0),
        pct: q.pct,
        group: q.industry ?? '其他',
        groupName: q.industry ?? '其他',
      })).filter((it) => it.value > 0);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(HEAT_THUMB_MIN_W, rect.width || 600);
      const h = Math.max(HEAT_THUMB_MIN_H, rect.height || 160);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      thumbRects = squarify(items, { x: 0, y: 0, w, h });
      ctx.textBaseline = 'middle';
      ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      for (const r of thumbRects) {
        const [cr, cg, cb] = pctToRgb(r.item.pct);
        ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
        ctx.fillRect(r.x, r.y, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
        if (r.w >= HEAT_THUMB_LABEL_W && r.h >= HEAT_THUMB_LABEL_H) {
          ctx.fillStyle = 'rgba(255,255,255,.92)';
          ctx.fillText(r.item.name, r.x + 3, r.y + (r.h >= HEAT_THUMB_PCT_H ? r.h / 2 - 6 : r.h / 2), r.w - 6);
          if (r.h >= HEAT_THUMB_PCT_H) {
            ctx.fillStyle = 'rgba(255,255,255,.75)';
            ctx.fillText(fmtPct(r.item.pct), r.x + 3, r.y + r.h / 2 + 9, r.w - 6);
          }
        }
      }
    } catch (e) {
      // 缩略图失败不影响其它模块，但要让调用方能在控制台看到原因
      console.warn('[home] 热力缩略图加载失败', e);
    }
  }

  /** 缩略图命中测试：倒序找到最上层色块 */
  function hitThumb(x: number, y: number) {
    for (let i = thumbRects.length - 1; i >= 0; i--) {
      const r = thumbRects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }

  /* ------------------------------ 装配 ------------------------------ */

  async function load(): Promise<void> {
    body.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    const [indexCards, rhythmCard, boardCard] = await Promise.all([
      loadIndexes(),
      loadRhythm(),
      loadBoards(),
    ]);

    const canvas = el('canvas', {
      style: { width: '100%', height: '170px', display: 'block', cursor: 'pointer' },
    }) as HTMLCanvasElement;
    const heatTip = el('div', {
      class: 'card',
      style: {
        position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: '5',
        padding: '4px 6px', fontSize: '11px', lineHeight: '1.5', whiteSpace: 'pre-line',
      },
    });
    const heatWrap = el('div', { style: { position: 'relative' } }, [canvas, heatTip]);

    canvas.addEventListener('mousemove', (e: MouseEvent) => {
      try {
        const box = canvas.getBoundingClientRect();
        const r = hitThumb(e.clientX - box.left, e.clientY - box.top);
        if (!r) {
          heatTip.style.display = 'none';
          return;
        }
        const q = thumbQuotes.get(r.item.code);
        heatTip.textContent = `${r.item.name}　${fmtPct(r.item.pct)}\n成交额 ${fmtAmount(q?.amount ?? r.item.value)}`;
        heatTip.style.display = 'block';
        heatTip.style.left = `${Math.max(0, Math.min(e.clientX - box.left + 8, box.width - 150))}px`;
        heatTip.style.top = `${Math.max(0, e.clientY - box.top - 34)}px`;
      } catch (err) {
        console.warn('[home] 热力缩略图悬浮读数异常', err);
      }
    });
    canvas.addEventListener('mouseleave', () => { heatTip.style.display = 'none'; });
    canvas.addEventListener('click', (e: MouseEvent) => {
      try {
        const box = canvas.getBoundingClientRect();
        const r = hitThumb(e.clientX - box.left, e.clientY - box.top);
        const q = r ? thumbQuotes.get(r.item.code) : undefined;
        if (q) openStock(q.secid);
      } catch (err) {
        console.warn('[home] 热力缩略图点击异常', err);
      }
    });

    body.replaceChildren(
      el('div', { class: 'grid grid--4', style: { marginBottom: '12px' } }, indexCards),
      el('div', { class: 'grid grid--2', style: { marginBottom: '12px' } }, [
        el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, ['市场节奏摘要']),
          rhythmCard,
        ]),
        el('div', { class: 'card' }, [
          el('div', { class: 'card__title' }, ['板块涨跌幅']),
          boardCard,
        ]),
      ]),
      el('div', { class: 'card', style: { marginBottom: '12px' } }, [
        el('div', { class: 'card__title' }, [
          '全市场热力缩略',
          el('span', { class: 'sp' }, ['面积=成交额，颜色=涨跌幅，点击色块看个股']),
          el('button', { class: 'btn btn--sm', onclick: () => goPage('heatmap') }, ['完整热力图']),
        ]),
        heatWrap,
      ]),
      el('div', { class: 'grid grid--4' }, SHORTCUTS.map((s) =>
        el('div', {
          class: 'card',
          style: { cursor: 'pointer' },
          onclick: () => goPage(s.page),
        }, [
          el('div', { class: 'card__title' }, [s.name]),
          el('div', { class: 'page__sub' }, [s.desc]),
          el('div', { class: 'tag', style: { marginTop: '8px' } }, ['进入 →']),
        ]),
      )),
    );

    requestAnimationFrame(() => void loadHeatThumb(canvas));
  }

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['首页']),
      el('span', { class: 'page__sub' }, ['指数、节奏、板块与热力分布总览']),
      el('div', { class: 'page__tools' }, [
        el('button', { class: 'btn btn--sm', onclick: () => void load() }, ['刷新']),
      ]),
    ]),
    body,
  );

  await load();
  // 数据刷新轮询统一走 startPolling：异常隔离 / 防重入 / 页面隐藏暂停（见 core/polling.ts）
  return startPolling(() => void load(), 60_000, 'home');
}
