/**
 * 深度分析页 —— deepthinkcomp_stock 整站集成（单端口）
 * ------------------------------------------------------------------
 * 通过同源 /dt/* 反向代理把 Python FastAPI 的全部页面嵌进 iframe：
 * 持仓管理 / 本周推荐 / 个股详情 / 历史回测 / HTML 报告 / MD 报告 / 日志。
 * 用户只访问糖葫芦的端口；Python 只在内部端口运行，浏览器不可见。
 *
 * 重要：不要在此页做定时 reload。早期版本每 1.5s 轮询引擎状态，
 * 状态文案在「在线/不可用」间抖动时每次都会重载 iframe，
 * 而 iframe 每次重载会发起几十个 API 请求 —— 形成请求风暴
 * （实测 20 秒内 3006 次请求）。状态只在进入时查询一次，刷新只由用户手动触发。
 */

import { api } from '../core/api';
import { el } from '../core/store';
import type { NavCrumb } from '../core/nav';
import { renderCrumbs } from '../ui/crumbs';

/**
 * 把糖葫芦 secid 转成深度分析的 hash 路由（#/stock/sh600519?from=research）。
 * 深度分析前端用 hash 路由调度，没有该 hash 时默认停在「持仓操作卡」。
 * @param secid 糖葫芦 secid，如 1.600519 / 0.002197
 */
function dtStockUrl(secid: string): string {
  const [market, code] = String(secid).split('.');
  const prefix = market === '1' ? 'sh' : market === '0' ? 'sz' : market === '90' ? 'bj' : '';
  if (!prefix || !code) return '/dt/';
  return `/dt/#/stock/${prefix}${code}?from=research`;
}

export async function render(host: HTMLElement, params: Record<string, unknown> = {}): Promise<() => void> {
  /** 支持从其它页面带 secid 直达个股详情（如投研页成分股） */
  const secid = typeof params.secid === 'string' ? params.secid : '';
  /** 树形返回路径：投研 › 行业 › 个股；有则返回条显示在工具条左侧 */
  const crumbs = Array.isArray(params.crumbs) ? (params.crumbs as NavCrumb[]) : [];
  const status = el('span', { class: 'page__sub num' }, ['检测引擎…']);
  const frame = el('iframe', {
    class: 'dt-frame',
    title: '深度分析（deepthinkcomp_stock）',
    src: secid ? dtStockUrl(secid) : '/dt/',
  }) as HTMLIFrameElement;

  /** 手动重载 iframe（用户点击「刷新」时） */
  function reload(): void {
    try {
      frame.contentWindow?.location.reload();
    } catch {
      /* 未就绪时忽略 */
    }
  }

  function openStandalone(): void {
    window.open('/dt/', '_blank', 'noopener');
  }

  /** 左侧：面包屑（若有）+ 原引擎标题，用 dt-bar__left 包住保持整体左对齐 */
  const crumbNode = renderCrumbs(crumbs);
  const left = el('div', { class: 'dt-bar__left' }, [
    ...(crumbNode ? [crumbNode] : []),
    el('div', { class: 'dt-bar__title' }, [
      el('span', { class: 'dt-bar__dot' }),
      el('span', {}, ['深度分析 · DeepThinkCompStock']),
      status,
    ]),
  ]);
  const bar = el('div', { class: 'dt-bar' }, [
    left,
    el('div', { class: 'dt-bar__tools' }, [
      el('button', { class: 'btn btn--sm', title: '刷新', onclick: reload }, ['↻ 刷新']),
      el('button', { class: 'btn btn--sm', title: '新窗口打开', onclick: openStandalone }, ['↗ 独立窗口']),
    ]),
  ]);

  host.classList.add('page--flush');
  host.append(bar, frame);

  // 只查询一次引擎状态用于展示；绝不因为状态变化自动重载 iframe
  try {
    const s = await api.getDtEngine();
    status.textContent = s.ready
      ? `引擎在线 · 内部端口 ${s.port}${s.managed ? ' · 由糖葫芦托管' : ''}`
      : '引擎未就绪（请确认已安装 Python 并配置 DTROOT）';
  } catch {
    status.textContent = '引擎状态不可用';
  }

  return () => undefined;
}
