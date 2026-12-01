/**
 * 深度分析页 —— deepthinkcomp_stock 整站集成（单端口）
 * ------------------------------------------------------------------
 * 通过同源 /dt/* 反向代理把 Python FastAPI 的全部页面嵌进 iframe：
 * 持仓管理 / 本周推荐 / 个股详情 / 历史回测 / HTML 报告 / MD 报告 / 日志。
 * 用户只访问糖葫芦的端口；Python 只在内部端口运行，浏览器不可见。
 */

import { api } from '../core/api';
import { el } from '../core/store';

/** 引擎探活轮询间隔（毫秒） */
const POLL_MS = 1500;
/** iframe 重载间隔下限（毫秒），防止误触 */
const RELOAD_GUARD_MS = 600;

export async function render(host: HTMLElement): Promise<() => void> {
  let timer: number | null = null;
  let destroyed = false;
  let lastReload = 0;

  const status = el('span', { class: 'page__sub num' }, ['检测引擎…']);
  const frame = el('iframe', {
    class: 'dt-frame',
    title: '深度分析（deepthinkcomp_stock）',
    src: '/dt/',
  }) as HTMLIFrameElement;

  /** 重新加载 iframe（带防抖） */
  function reload(): void {
    const now = Date.now();
    if (now - lastReload < RELOAD_GUARD_MS) return;
    lastReload = now;
    try {
      frame.contentWindow?.location.reload();
    } catch {
      /* 跨域/未就绪时忽略 */
    }
  }

  /** 新标签打开完整界面（便于大屏或打印） */
  function openStandalone(): void {
    window.open('/dt/', '_blank', 'noopener');
  }

  const bar = el('div', { class: 'dt-bar' }, [
    el('div', { class: 'dt-bar__title' }, [
      el('span', { class: 'dt-bar__dot' }),
      el('span', {}, ['深度分析 · DeepThinkCompStock']),
      status,
    ]),
    el('div', { class: 'dt-bar__tools' }, [
      el('button', { class: 'btn btn--sm', title: '刷新', onclick: reload }, ['↻ 刷新']),
      el('button', { class: 'btn btn--sm', title: '新窗口打开', onclick: openStandalone }, ['↗ 独立窗口']),
    ]),
  ]);

  host.classList.add('page--flush');
  host.append(bar, frame);

  /** 轮询引擎状态；只在状态发生变化时更新文案 */
  let lastText = '';
  async function poll(): Promise<void> {
    if (destroyed) return;
    try {
      const s = await api.getDtEngine();
      const text = s.ready
        ? `引擎在线 · 内部端口 ${s.port}${s.managed ? ' · 由糖葫芦托管' : ''}`
        : '引擎未就绪（请确认已安装 Python 并配置 DTROOT）';
      if (text !== lastText) {
        lastText = text;
        status.textContent = text;
        if (s.ready) reload();
      }
    } catch {
      if (lastText !== '引擎不可用') {
        lastText = '引擎不可用';
        status.textContent = lastText;
      }
    } finally {
      if (!destroyed) timer = window.setTimeout(() => void poll(), POLL_MS);
    }
  }
  void poll();

  return () => {
    destroyed = true;
    if (timer !== null) window.clearTimeout(timer);
  };
}
