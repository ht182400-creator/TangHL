/**
 * 分时交易台交互工具：资金流明细弹窗 / 历史分时弹窗 / CSV 导出 / 右键菜单。
 * ------------------------------------------------------------------
 * 1:1 复刻深度分析 single-app.js 的第二批交互，数据口径见 core/tradeDeskData.ts。
 * 所有弹窗统一挂到 document.body，点遮罩或关闭按钮移除，避免污染三栏 DOM。
 */

import { el } from '../core/store';
import { api, type DtQuoteDetail } from '../core/api';
import { normT, renderHistMinuteChart } from '../chart/tradeChart';
import { buildDeskCsv, clampMenuPos, fundDeltas } from '../core/tradeDeskData';
import type { Bar } from '../core/types';

/** 历史分时请求无数据时的提示 */
const HIST_EMPTY = '该交易日暂无分时数据（免费源通常仅保留最近约 30 天）';
/** 资金流明细空态 */
const FUND_EMPTY = '暂无资金流数据';

/** 弹窗骨架：返回遮罩与内容体，点遮罩关闭 */
function modal(title: string, body: HTMLElement, width = 'min(720px, 94vw)'): HTMLElement {
  const mask = el('div', { class: 'modal-mask' });
  const panel = el('div', { class: 'card', style: { width, maxHeight: '86vh', overflow: 'auto' } }, [
    el('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center' } }, [
      el('h3', { class: 'card__title' }, [title]),
      el('button', { class: 'btn btn--sm', 'aria-label': '关闭', onclick: () => mask.remove() }, ['✕']),
    ]),
    body,
  ]);
  mask.append(panel);
  mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
  // Escape 关闭：与深度分析 iframe 公告弹窗一致（dtExtra.ts 也有同样处理）
  const onKey = (e: KeyboardEvent): void => {
    // ✕ / 遮罩关闭时也要解绑，避免全局 keydown 监听随每次开关累积
    if (!mask.isConnected) {
      document.removeEventListener('keydown', onKey);
      return;
    }
    if (e.key !== 'Escape') return;
    mask.remove();
    document.removeEventListener('keydown', onKey);
  };
  document.addEventListener('keydown', onKey);
  document.body.append(mask);
  return mask;
}

/**
 * 资金流明细弹窗：时间/主力/超大单/大单/中单/小单，单位万元。
 * fund[] 为累计元值，这里做相邻差分；首行 0。
 */
export function showFundFlow(d: DtQuoteDetail, code: string): void {
  const f = d.fund ?? [];
  if (!f.length) {
    modal('分钟资金流明细', el('div', { class: 'empty' }, [FUND_EMPTY]), 'min(420px, 92vw)');
    return;
  }
  const rows = fundDeltas(f);
  const body = el('div', { class: 'col' }, [
    el('div', { class: 'page__sub' }, [`${code.toUpperCase()} · ${f.length} 分钟 · 万元（红进绿出）`]),
    el('table', { class: 'wl-table' }, [
      el('thead', {}, [el('tr', {}, [
        '时间', '主力净额', '超大单', '大单', '中单', '小单',
      ].map((h) => el('th', {}, [h])))]),
      el('tbody', {}, rows.map((r) => el('tr', {}, [
        el('td', {}, [normT(r.t)]),
        ...([r.main, r.super_big, r.big, r.mid, r.small] as number[]).map((v) =>
          el('td', { class: v >= 0 ? 'is-up' : 'is-down' }, [`${v >= 0 ? '+' : ''}${v.toFixed(0)}`])),
      ]))),
    ]),
  ]);
  modal('分钟资金流明细', body);
}

/**
 * 导出 CSV：分时（量额差分截零）+ 原始资金流累计值，BOM + 日期文件名。
 */
export function exportDeskCsv(d: DtQuoteDetail, code: string): void {
  try {
    const csv = buildDeskCsv(d, code, new Date().toISOString().slice(0, 10));
    if (!csv) {
      modal('导出 CSV', el('div', { class: 'empty' }, ['暂无数据可导出']), 'min(420px, 92vw)');
      return;
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `${code}_${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    // 延迟回收，避免部分浏览器在 click 尚未开始下载时 URI 已失效
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    modal('导出 CSV', el('div', { class: 'empty' }, [`导出失败：${(e as Error).message}`]), 'min(420px, 92vw)');
  }
}

/**
 * 历史分时弹窗：从选中的 K 线日期拉 /api/deepthink/minute，画价格/均价/成交量。
 * @param secid 标的 id
 * @param code 展示代码
 * @param bar 选中的 K 线（t 为毫秒时间戳）
 */
export function showHistMinute(secid: string, code: string, bar: Bar | null): void {
  if (!bar) {
    modal('历史分时', el('div', { class: 'empty' }, ['请先单击一根 K 线选中日期（或双击直接查看）']), 'min(420px, 92vw)');
    return;
  }
  const d = new Date(bar.t);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateCompact = date.replace(/-/g, '');
  const chartHost = el('div', { class: 'td-hist-chart' });
  const msg = el('div', { class: 'page__sub' }, ['加载中…']);
  const mask = modal(`${code.toUpperCase()} · ${date} 历史分时`, el('div', { class: 'col' }, [chartHost, msg]));

  void (async () => {
    try {
      const raw = await api.getDtMinute(secid as never, dateCompact);
      /** 兼容 {data, meta} 信封与旧版纯数组 */
      const env = raw as { data?: unknown; meta?: { source?: string; local_last_date?: string; mismatch?: boolean } };
      const list = (Array.isArray(raw) ? raw : (env?.data ?? [])) as { t: string; price: number; avg: number; vol: number }[];
      if (!list.length) {
        msg.textContent = HIST_EMPTY;
        chartHost.replaceChildren(renderHistMinuteChart([]));
        return;
      }
      const src = env?.meta?.source;
      const srcNote = src === 'tdx' ? ' · 本地通达信' : src ? ` · 来源 ${src}` : '';
      msg.textContent = `${date} · ${list.length} 点${srcNote}`;
      chartHost.replaceChildren(renderHistMinuteChart(list));
    } catch (e) {
      msg.textContent = `拉取失败：${(e as Error).message}`;
      chartHost.replaceChildren(renderHistMinuteChart([]));
    }
  })();
  // 弹窗被关闭后 async 仍可能回写，节点已脱离 DOM 不会显示，无需额外处理
  void mask;
}

/** 右键菜单项定义 */
export interface CtxItem { id: string; label: string; klineOnly?: boolean; onClick: () => void }

/**
 * 安装交易台全局右键菜单。返回卸载函数，供视图销毁时解绑。
 * @param root 交易台根元素，只有在其内部的右键才弹出
 * @param items 菜单项
 */
export function installContextMenu(root: HTMLElement, items: CtxItem[]): () => void {
  const menu = el('div', { class: 'td-ctx-menu hidden' });
  const byId = new Map<string, HTMLElement>();
  for (const it of items) {
    const node = el('div', {
      class: 'td-ctx-item',
      onclick: () => { hide(); it.onClick(); },
    }, [it.label]);
    byId.set(it.id, node);
    menu.append(node);
  }
  document.body.append(menu);

  function hide(): void { menu.classList.add('hidden'); }

  const onContext = (e: MouseEvent): void => {
    if (!root.contains(e.target as Node)) { hide(); return; }
    e.preventDefault();
    const inKline = !!(e.target as HTMLElement).closest('.td-kline-view');
    for (const it of items) {
      const node = byId.get(it.id);
      if (node) node.style.display = it.klineOnly && !inKline ? 'none' : '';
    }
    const pos = clampMenuPos(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    menu.style.left = `${pos.left}px`;
    menu.style.top = `${pos.top}px`;
    menu.classList.remove('hidden');
  };
  const onClick = (e: MouseEvent): void => { if (!menu.contains(e.target as Node)) hide(); };
  document.addEventListener('contextmenu', onContext);
  document.addEventListener('click', onClick);

  return () => {
    document.removeEventListener('contextmenu', onContext);
    document.removeEventListener('click', onClick);
    menu.remove();
  };
}
