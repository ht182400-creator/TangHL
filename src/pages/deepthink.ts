/**
 * 深度分析页 —— deepthinkcomp_stock 本地引擎集成入口
 * ------------------------------------------------------------------
 * 数据来自本机 Python 服务（默认 127.0.0.1:8899），由 Node 后端代理。
 * 能力：服务状态探活 / 标的搜索 / 实时行情 / K 线摘要 / 财务简表 / 自选股。
 * Python 服务未启动时给出明确指引，不静默失败。
 */

import {
  getDtBacktest,
  getDtFundamentals,
  getDtHealth,
  getDtKline,
  getDtQuote,
  getDtWatchlist,
  searchDt,
  type DtHit,
  type DtStatus,
} from '../core/api';
import { displayCode } from '../core/secid';
import { el } from '../core/store';
import type { SecId } from '../core/types';

/** K 线摘要展示根数 */
const KLIMIT = 12;
/** 财务简表最多展示年份数 */
const FIN_YEARS = 4;

/** 轻量格式化：数字保留两位，非法值显示「—」 */
function fmt(v: unknown, digits = 2): string {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
}

/** 构建一行「标签 + 数值」 */
function kv(label: string, value: string): HTMLElement {
  return el('div', { class: 'kv__row' }, [
    el('span', { class: 'kv__k' }, [label]),
    el('span', { class: 'kv__v num' }, [value]),
  ]);
}

export async function render(host: HTMLElement): Promise<() => void> {
  const statusEl = el('div', { class: 'page__sub' }, ['正在检测本地引擎…']);
  const codeInput = el('input', {
    class: 'input',
    placeholder: '输入代码 / 名称 / 拼音（如 600519）',
    style: { width: '280px' },
  });
  const resultEl = el('div', { class: 'picker__result' });
  const detail = el('div', { class: 'col' });
  let selected: DtHit | null = null;

  /** 查询并渲染选中标的的全部数据 */
  async function load(secid: SecId): Promise<void> {
    detail.replaceChildren(el('div', { class: 'empty' }, ['加载中…']));
    try {
      const [quote, kline, fin] = await Promise.all([
        getDtQuote(secid),
        getDtKline(secid, 'day', KLIMIT).catch(() => [] as unknown[]),
        getDtFundamentals(secid).catch(() => ({}) as Record<string, unknown>),
      ]);
      const q = quote as Record<string, unknown>;
      const rows = Array.isArray(kline) ? kline.slice(-KLIMIT).reverse() : [];
      const years = Array.isArray(fin.years) ? (fin.years as unknown[]).slice(-FIN_YEARS).reverse() : [];
      const revenue = Array.isArray(fin.revenue) ? (fin.revenue as unknown[]).slice(-FIN_YEARS).reverse() : [];
      const profit = Array.isArray(fin.net_profit) ? (fin.net_profit as unknown[]).slice(-FIN_YEARS).reverse() : [];
      const roe = Array.isArray(fin.roe) ? (fin.roe as unknown[]).slice(-FIN_YEARS).reverse() : [];

      const quoteCard = el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, [
          String(q.name ?? selected?.name ?? ''),
          el('span', { class: 'sp num' }, [displayCode(secid)]),
        ]),
        el('div', { class: 'kv' }, [
          kv('现价', fmt(q.price)),
          kv('涨跌', fmt(q.change)),
          kv('涨跌幅', `${fmt(q.change_pct)}%`),
          kv('昨收', fmt(q.pre_close)),
          kv('换手率', `${fmt(q.turnover_pct)}%`),
          kv('量比', fmt(q.volume_ratio)),
          kv('市盈率(动)', fmt(q.pe_dyn)),
          kv('市净率', fmt(q.pb)),
          kv('均价', fmt(q.avg_price)),
          kv('数据来源', String(q.source ?? 'deepthink')),
        ]),
      ]);

      const klineCard = el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['最近日 K（本地通达信优先）']),
        el('div', { class: 'tbl__wrap' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, [
              el('th', {}, ['日期']), el('th', {}, ['开']), el('th', {}, ['高']),
              el('th', {}, ['低']), el('th', {}, ['收']), el('th', {}, ['量']),
            ])]),
            el('tbody', {}, rows.map((r) => {
              const b = r as Record<string, unknown>;
              return el('tr', {}, [
                el('td', {}, [String(b.date ?? '')]),
                el('td', { class: 'num' }, [fmt(b.open)]),
                el('td', { class: 'num' }, [fmt(b.high)]),
                el('td', { class: 'num' }, [fmt(b.low)]),
                el('td', { class: 'num' }, [fmt(b.close)]),
                el('td', { class: 'num' }, [fmt(b.vol ?? b.volume, 0)]),
              ]);
            })),
          ]),
        ]),
      ]);

      const finCard = el('div', { class: 'card' }, [
        el('div', { class: 'card__title' }, ['财务简表（本地面板优先）']),
        el('div', { class: 'tbl__wrap' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, [
              el('th', {}, ['年度']), el('th', {}, ['营收(亿)']),
              el('th', {}, ['净利(亿)']), el('th', {}, ['ROE(%)']),
            ])]),
            el('tbody', {}, years.map((y, i) => el('tr', {}, [
              el('td', {}, [String(y)]),
              el('td', { class: 'num' }, [fmt(Number(revenue[i] ?? 0) / 1e8)]),
              el('td', { class: 'num' }, [fmt(Number(profit[i] ?? 0) / 1e8)]),
              el('td', { class: 'num' }, [fmt(roe[i])]),
            ]))),
          ]),
        ]),
      ]);

      detail.replaceChildren(quoteCard, klineCard, finCard);
    } catch (e) {
      detail.replaceChildren(el('div', { class: 'empty' }, [`加载失败：${(e as Error).message}`]));
    }
  }

  /** 搜索标的并渲染候选列表 */
  async function doSearch(): Promise<void> {
    const q = codeInput.value.trim();
    if (!q) return;
    resultEl.replaceChildren(el('div', { class: 'empty' }, ['搜索中…']));
    try {
      const hits = await searchDt(q);
      if (!hits.length) {
        resultEl.replaceChildren(el('div', { class: 'empty' }, ['没有匹配的标的']));
        return;
      }
      resultEl.replaceChildren(...hits.slice(0, 10).map((h) =>
        el('button', {
          class: 'btn btn--sm',
          onclick: () => {
            selected = h;
            codeInput.value = `${h.name} ${displayCode(h.code)}`;
            resultEl.replaceChildren();
            void load(h.code);
          },
        }, [`${h.name} ${displayCode(h.code)}`]),
      ));
    } catch (e) {
      resultEl.replaceChildren(el('div', { class: 'empty' }, [`搜索失败：${(e as Error).message}`]));
    }
  }

  codeInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') void doSearch();
  });

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['深度分析']),
      el('span', { class: 'page__sub' }, ['deepthinkcomp_stock 本地引擎 · 通达信历史数据 + 财务面板']),
      el('div', { class: 'page__tools' }, [
        codeInput,
        el('button', { class: 'btn btn--sm', onclick: () => void doSearch() }, ['搜索']),
      ]),
    ]),
    statusEl,
    resultEl,
    detail,
  );

  try {
    const st: DtStatus = await getDtHealth();
    statusEl.textContent = st.ok
      ? `本地引擎在线 · Python ${st.python ?? ''} · 自选 ${st.watchlist?.length ?? 0} 只`
      : `本地引擎不可用：${st.message ?? '未知原因'}`;
  } catch (e) {
    statusEl.textContent = `本地引擎未启动：${(e as Error).message}（请运行 start.bat 启动）`;
  }

  return () => undefined;
}
