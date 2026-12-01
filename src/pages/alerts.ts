/**
 * 警报页
 * ------------------------------------------------------------------
 * 官网权益表四档都有「警报条件 / 警报品种」额度，Web 版此前只有数据结构、
 * 没有界面，额度恒为 0 —— 名义功能。
 *
 * 这里按官网的口径实现：
 *   - 新建警报：选标的（代码 / 名称 / 拼音）→ 选字段 → 选比较符 → 填阈值；
 *   - 条件用表达式保存（close > 60），判定逻辑在 src/core/alerts.ts；
 *   - 额度按档位生效：单品种条件数上限 + 涉及品种数上限；
 *   - 判定在页面打开时进行（每 30 秒轮询一次行情），
 *     **Web 版没有后台推送服务**，因此触发提示只在页面处于打开状态时出现；
 *   - 触发后记录触发时间，条件进入「已触发」状态（仍可停用 / 删除）。
 */

import { api } from '../core/api';
import { el, store, toast } from '../core/store';
import { displayCode } from '../core/secid';
import { startPolling } from '../core/polling';
import { openStock } from '../core/nav';
import { quota } from '../core/quota';
import {
  ALERT_FIELDS,
  ALERT_OPS,
  buildAlertContext,
  describeExpression,
  evaluateExpression,
  fieldValue,
  formatRule,
  isKnownField,
  type AlertContext,
} from '../core/alerts';
import type { AlertCondition, Bar, Security } from '../core/types';

/** 行情轮询间隔（毫秒） */
const POLL_MS = 30_000;

export async function render(host: HTMLElement, _params: Record<string, unknown>): Promise<() => void> {
  /** 新建表单里选中的标的 */
  let target: { secid: string; code: string; name: string } | null = null;
  /** 每个标的的判定上下文（行情 + 均线） */
  const ctxMap = new Map<string, AlertContext>();
  /** 日线缓存（算均线用） */
  const klineCache = new Map<string, { at: number; bars: Bar[] }>();

  /* ------------------------------ 结构 ------------------------------ */

  const quotaHint = el('span', { class: 'page__sub num' });
  const listHost = el('div', { class: 'col' });

  const symbolInput = el('input', {
    class: 'input',
    placeholder: '输入代码 / 名称 / 拼音搜索标的',
    oninput: (e: Event) => {
      const q = (e.target as HTMLInputElement).value.trim();
      if (!q) {
        symbolResult.replaceChildren();
        return;
      }
      void api.searchSymbols(q, 12).then((hits: Security[]) => {
        symbolResult.replaceChildren(
          ...(hits.length
            ? hits.map((s) =>
              el('div', {
                class: 'picker__row',
                onclick: () => {
                  target = { secid: s.secid, code: s.code, name: s.name };
                  symbolInput.value = `${s.name} ${s.code}`;
                  symbolResult.replaceChildren();
                  nameInput.focus();
                },
              }, [
                el('span', {}, [s.name]),
                el('span', { class: 'page__sub num' }, [displayCode(s.secid)]),
              ]),
            )
            : [el('div', { class: 'empty' }, ['没有匹配的标的'])]),
        );
      });
    },
  });
  const symbolResult = el('div', { class: 'picker__result' });

  const fieldSel = el('select', { class: 'select', 'aria-label': '监控字段' }, ALERT_FIELDS.map((f) =>
    el('option', { value: f.key, selected: f.key === 'close' }, [`${f.name}（${f.unit}）`]),
  ));
  const opSel = el('select', { class: 'select', 'aria-label': '比较方式' }, ALERT_OPS.map((o) =>
    el('option', { value: o.key, selected: o.key === '>' }, [o.name]),
  ));
  const valueInput = el('input', { class: 'input', type: 'number', step: '0.01', placeholder: '阈值', 'aria-label': '阈值' });
  const nameInput = el('input', { class: 'input', placeholder: '备注（可选）', 'aria-label': '备注（可选）' });

  const addBtn = el('button', { class: 'btn btn--primary', onclick: () => void addAlert() }, ['添加警报']);
  const formBox = el('div', { class: 'card' }, [
    el('div', { class: 'card__title' }, ['新建警报']),
    el('div', { class: 'col' }, [
      el('div', { class: 'row' }, [
        el('span', { class: 'page__sub' }, ['标的']),
        symbolInput,
      ]),
      symbolResult,
      el('div', { class: 'row' }, [
        el('span', { class: 'page__sub' }, ['条件']),
        fieldSel,
        opSel,
        valueInput,
        el('span', { class: 'page__sub' }, ['备注']),
        nameInput,
        addBtn,
      ]),
    ]),
  ]);

  host.append(
    el('div', { class: 'page__head' }, [
      el('h2', { class: 'page__title' }, ['警报']),
      el('span', { class: 'page__sub' }, [
        '按行情自动判定条件是否成立（页面打开时每 30 秒检查一次）',
      ]),
      el('div', { class: 'page__tools' }, [quotaHint]),
    ]),
    formBox,
    el('div', { style: { height: '12px' } }),
    listHost,
  );

  /* ------------------------------ 额度 ------------------------------ */

  function quotaInfo(): { perSymbol: number; symbols: number; usedPerSymbol: number; usedSymbols: number } {
    const q = quota();
    const alerts = store.get().alerts;
    const bySymbol = new Map<string, number>();
    for (const a of alerts) bySymbol.set(a.secid, (bySymbol.get(a.secid) ?? 0) + 1);
    let usedPerSymbol = 0;
    for (const n of bySymbol.values()) if (n > usedPerSymbol) usedPerSymbol = n;
    return {
      perSymbol: q.alertsPerSymbol,
      symbols: q.alertSymbols,
      usedPerSymbol,
      usedSymbols: bySymbol.size,
    };
  }

  function updateQuotaHint(): void {
    const q = quotaInfo();
    if (q.perSymbol <= 0) {
      quotaHint.textContent = '免费档不提供警报，升级会员后可用';
      return;
    }
    quotaHint.textContent =
      `条件 ${q.usedPerSymbol}/${q.perSymbol}（单品种）· 品种 ${q.usedSymbols}/${q.symbols}`;
  }

  /* ------------------------------ 新建 ------------------------------ */

  async function addAlert(): Promise<void> {
    if (!target) {
      toast('请先选择标的', 'warn');
      return;
    }
    const value = Number(valueInput.value);
    if (!Number.isFinite(value)) {
      toast('请填写阈值', 'warn');
      return;
    }
    const q = quotaInfo();
    if (q.perSymbol <= 0) {
      toast('免费档不提供警报，升级会员后可用', 'warn');
      return;
    }
    const sameSymbol = store.get().alerts.filter((a) => a.secid === target!.secid).length;
    if (sameSymbol >= q.perSymbol) {
      toast(`单个品种最多 ${q.perSymbol} 个警报条件，当前档位已达上限`, 'warn');
      return;
    }
    const symbolSet = new Set(store.get().alerts.map((a) => a.secid));
    if (!symbolSet.has(target.secid) && symbolSet.size >= q.symbols) {
      toast(`最多监控 ${q.symbols} 个品种，当前档位已达上限`, 'warn');
      return;
    }

    const expr = formatRule({ field: fieldSel.value, op: opSel.value, value });
    if (!isKnownField(fieldSel.value)) {
      toast('条件字段不合法', 'warn');
      return;
    }
    const alert: AlertCondition = {
      id: `al_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      secid: target.secid,
      name: target.name,
      note: nameInput.value.trim() || undefined,
      expression: expr,
      enabled: true,
      triggeredAt: null,
    };
    const alerts = [...store.get().alerts, alert];
    store.set({ alerts });
    void store.pushCloud();
    toast(`已添加警报：${target.name} ${describeExpression(expr)}`, 'ok');

    // 表单复位
    target = null;
    symbolInput.value = '';
    nameInput.value = '';
    valueInput.value = '';
    symbolResult.replaceChildren();
    renderList();
    void evaluate(true);
  }

  /* ------------------------------ 列表 ------------------------------ */

  function renderList(): void {
    const alerts = store.get().alerts;
    updateQuotaHint();
    if (!alerts.length) {
      listHost.replaceChildren(el('div', { class: 'empty' }, ['还没有警报条件']));
      return;
    }
    listHost.replaceChildren(
      ...alerts.map((a) => {
        const ctx = ctxMap.get(a.secid);
        const rule = a.expression.split(' ');
        const field = rule[0] ?? '';
        const cur = ctx ? fieldValue(ctx, field) : null;
        const fdef = ALERT_FIELDS.find((f) => f.key === field);
        const status = a.triggeredAt
          ? el('span', { class: 'tag' }, ['已触发'])
          : a.enabled
            ? el('span', { class: 'tag' }, ['监控中'])
            : el('span', { class: 'tag' }, ['已停用']);
        return el('div', { class: 'card' }, [
          el('div', { class: 'row' }, [
            el('b', { onclick: () => openStock(a.secid) }, [a.name]),
            el('span', { class: 'page__sub num' }, [displayCode(a.secid)]),
            el('span', {}, [describeExpression(a.expression)]),
            a.note ? el('span', { class: 'page__sub' }, [`备注：${a.note}`]) : null,
            status,
            el('span', { style: { flex: '1' } }),
            cur != null && fdef
              ? el('span', { class: 'page__sub num' }, [
                `当前 ${cur.toFixed(fdef.digits)}${fdef.unit}`,
              ])
              : null,
            a.triggeredAt
              ? el('span', { class: 'page__sub num' }, [
                new Date(a.triggeredAt).toLocaleString('zh-CN'),
              ])
              : null,
            el('button', {
              class: 'btn btn--sm',
              onclick: () => {
                store.set({
                  alerts: store.get().alerts.map((x) =>
                    x.id === a.id ? { ...x, enabled: !x.enabled, triggeredAt: null } : x,
                  ),
                });
                void store.pushCloud();
                renderList();
              },
            }, [a.enabled ? '停用' : '启用']),
            el('button', {
              class: 'btn btn--sm btn--danger',
              onclick: () => {
                store.set({ alerts: store.get().alerts.filter((x) => x.id !== a.id) });
                void store.pushCloud();
                renderList();
                toast('已删除警报', 'info');
              },
            }, ['删除']),
          ]),
        ]);
      }),
    );
  }

  /* ------------------------------ 判定 ------------------------------ */

  async function getKline(secid: string): Promise<Bar[]> {
    const hit = klineCache.get(secid);
    if (hit && Date.now() - hit.at < 300_000) return hit.bars;
    try {
      const series = await api.getKline(secid, 101, 1, 80);
      klineCache.set(secid, { at: Date.now(), bars: series.bars });
      return series.bars;
    } catch {
      return hit?.bars ?? [];
    }
  }

  /**
   * 判定所有启用中的条件。
   * @param notify 触发时是否弹提示（首次加载不弹，避免一进页面就刷屏）
   */
  async function evaluate(notify = false): Promise<void> {
    const pending = store.get().alerts.filter((a) => a.enabled && !a.triggeredAt);
    if (!pending.length) return;
    const secids = [...new Set(pending.map((a) => a.secid))];
    let quotes: Awaited<ReturnType<typeof api.getQuotes>> = [];
    try {
      quotes = await api.getQuotes(secids);
    } catch {
      return;
    }
    const qmap = new Map(quotes.map((q) => [q.secid, q]));
    const fired: AlertCondition[] = [];
    for (const a of pending) {
      const q = qmap.get(a.secid);
      if (!q) continue;
      const bars = await getKline(a.secid);
      const base = buildAlertContext(bars);
      if (!base) continue;
      // 实时行情覆盖收盘口径（均线仍取自日线）
      const ctx: AlertContext = {
        ...base,
        close: q.price,
        open: q.open,
        high: q.high,
        low: q.low,
        pct: q.pct,
        volume: q.volume,
        amount: q.amount,
      };
      ctxMap.set(a.secid, ctx);
      const hit = evaluateExpression(a.expression, ctx);
      if (hit) fired.push({ ...a, triggeredAt: Date.now() });
    }
    if (!fired.length) {
      renderList();
      return;
    }
    const ids = new Set(fired.map((a) => a.id));
    store.set({
      alerts: store.get().alerts.map((a) =>
        ids.has(a.id) ? { ...a, triggeredAt: Date.now() } : a,
      ),
    });
    void store.pushCloud();
    for (const a of fired) {
      if (notify) {
        toast(`警报触发：${a.name} ${describeExpression(a.expression)}`, 'ok');
      }
    }
    renderList();
  }

  /* ------------------------------ 生命周期 ------------------------------ */

  renderList();
  await evaluate(false);

  // 行情轮询统一走 startPolling：异常隔离 / 防重入 / 页面隐藏暂停（见 core/polling.ts）
  const stopPolling = startPolling(() => void evaluate(true), POLL_MS, 'alerts');

  return () => {
    stopPolling();
    klineCache.clear();
  };
}
