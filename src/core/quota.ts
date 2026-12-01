/**
 * 会员配额 —— 统一的读取与用量口径
 * ------------------------------------------------------------------
 * 官网权益表里每档位除了「功能开关」，还有 8 项**额度**：
 *   历史 K 线根数 / 多窗口布局 / 多图 K 线窗口 / 每图指标数量
 *   Agent 对话 / 警报条件 / 警报品种 / 筛选器条件数量
 *
 * 本模块的作用：
 *   1. **统一读法** —— 到处 `store.get().tier?.quota.xxx ?? 0` 会漏，
 *      且各页面各写一套「免费档回退」逻辑，容易出现「有的页面限了、有的没限」；
 *   2. **统一用量口径** —— 让「我的」页能显示「已用 / 上限」，
 *      否则用户看不出自己买到的到底是什么；
 *   3. **把没被强制执行的额度补上** —— 见下方各 limit* 说明。
 *
 * 注意：官网里 Pro+ 与 Ultra 的**功能开关完全相同**，差别只在额度。
 * 所以「Ultra 比 Pro+ 多了什么功能」在原版就是不成立的，
 * 本项目不能靠编造功能来制造差别，只能把额度真实地显示出来并真的生效。
 */

import { store } from './store';
import { countPanes } from '../layout/tree';
import { templateStore } from '../layout/templates';
import { FREE_FEATURES, FREE_INDICATORS, FREE_QUOTA } from './tierDefaults';
import type { TierQuota } from './types';

/**
 * 当前档位的配额。
 * **档位未知时按免费档处理**（而不是「无权限」或 undefined）：
 * 首屏渲染可能早于 `/api/tiers` 返回，若此时一律判为无权限，
 * 用户会先看到一屏灰指标，升级后才知道原来能用 —— 那是明显的体验事故。
 */
export function quota(): TierQuota {
  const q = store.get().tier?.quota;
  if (!q) {
    return {
      ...FREE_QUOTA,
      indicators: [...FREE_INDICATORS],
      features: [...FREE_FEATURES],
    };
  }
  return q;
}

/** 读取单项配额上限 */
export function limitOf<K extends keyof TierQuota>(key: K): number {
  const v = quota()[key];
  return typeof v === 'number' ? v : 0;
}

/** 每图指标数量上限（官网「每图指标数量」） */
export function indicatorLimit(): number {
  return limitOf('indicatorsPerChart');
}

/** 同时可用的 K 线窗格数上限（官网「多图 K 线窗口」） */
export function windowLimit(): number {
  return limitOf('chartWindows');
}

/** 历史 K 线根数上限（官网「查看历史 K 线范围」） */
export function klineLimit(): number {
  return limitOf('klineBars');
}

/** 布局模板数量上限（官网「多窗口布局」） */
export function layoutLimit(): number {
  return limitOf('layouts');
}

/**
 * 按档位裁剪 K 线请求根数（官网「查看历史 K 线范围」）。
 *
 * 注意：当前上游实际能给的深度只有 ~640 根（腾讯）/ ~1023 根（新浪），
 * 远小于各档位的额度（2000~100000），所以这条规则在 Web 版里**几乎不会成为瓶颈**。
 * 仍然要写在这里：规则要真实存在，否则「额度」就只是个摆设数字。
 */
export function clampKlineLimit(requested: number): number {
  return Math.max(1, Math.min(requested, klineLimit()));
}

/* ------------------------------------------------------------------ */
/* 用量                                                                 */
/* ------------------------------------------------------------------ */

export interface QuotaRow {
  key: string;
  /** 权益名称，与官网权益表的措辞对齐 */
  label: string;
  /** 上限 */
  limit: number;
  /** 已用；null 表示「瞬时上限 / 暂不可计量」 */
  used: number | null;
  /** 补充说明 */
  note?: string;
}

/** 当前布局模板的窗格数（没有模板时为 0） */
export function currentPaneCount(): number {
  const id = store.get().activeLayoutId;
  if (!id) return 0;
  const tpl = templateStore().get(id);
  return tpl ? countPanes(tpl.tree) : 0;
}

/** 已配置的警报涉及的品种数 */
export function alertSymbolCount(): number {
  const set = new Set(store.get().alerts.map((a) => a.secid));
  return set.size;
}

/** 单个品种上的最多警报条件数 */
export function maxAlertsPerSymbol(): number {
  const bySymbol = new Map<string, number>();
  for (const a of store.get().alerts) {
    bySymbol.set(a.secid, (bySymbol.get(a.secid) ?? 0) + 1);
  }
  let max = 0;
  for (const n of bySymbol.values()) if (n > max) max = n;
  return max;
}

/**
 * 当前档位的完整权益表（用量已算好）。
 * 「我的」页用它渲染「当前档位权益」面板。
 */
export function quotaRows(): QuotaRow[] {
  const q = quota();
  const s = store.get();
  return [
    { key: 'klineBars', label: '查看历史 K 线范围', limit: q.klineBars, used: null, note: '单次 K 线请求上限' },
    { key: 'layouts', label: '多窗口布局', limit: q.layouts, used: templateStore().list().length },
    { key: 'chartWindows', label: '多图 K 线窗口', limit: q.chartWindows, used: currentPaneCount() },
    {
      key: 'indicatorsPerChart',
      label: '每图指标数量',
      limit: q.indicatorsPerChart,
      used: s.settings.defaultIndicators.length,
    },
    { key: 'agentChats', label: 'Agent 对话', limit: q.agentChats, used: store.agentUsed(), note: '次/月' },
    {
      key: 'alertsPerSymbol',
      label: '警报条件 / 品种',
      limit: q.alertsPerSymbol,
      used: maxAlertsPerSymbol(),
      note: '单个标的上的警报条件数上限',
    },
    {
      key: 'alertSymbols',
      label: '警报品种数',
      limit: q.alertSymbols,
      used: alertSymbolCount(),
      note: '可设警报的标的数上限',
    },
    {
      key: 'screenerConditions',
      label: '筛选器条件数量',
      limit: q.screenerConditions,
      used: null,
      note: '在筛选器页逐条添加',
    },
  ];
}
