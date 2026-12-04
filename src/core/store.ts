/**
 * 糖葫芦 Web 版 · 全局状态存储
 * ------------------------------------------------------------------
 * 极简发布订阅 + localStorage 持久化 + 账号云同步。
 */

import type { AccountState, AlertCondition, Klt, Note, Tier, TierId } from './types';
import { api, setAuthToken } from './api';
import { FREE_FEATURES, FREE_INDICATORS } from './tierDefaults';

export interface Settings {
  theme: 'dark' | 'light';
  candleStyle: 'hollow' | 'ohlc' | 'area' | 'hidden';
  klt: Klt;
  fqt: 0 | 1 | 2;
  showVolume: boolean;
  showGrid: boolean;
  /** 默认指标 */
  defaultIndicators: string[];
  /** Agent 每分钟对话上限的本地计数 */
  agentUsage: { month: string; count: number };
}

export interface WatchGroup {
  id: string;
  name: string;
  secids: string[];
}

/**
 * 行情表的动态列配置（官网权益表「行情动态列配置」）。
 * visible：显示中的列 key；order：全部列的顺序。
 */
export interface QuoteColumnConfig {
  visible: string[];
  order: string[];
}

/**
 * 自定义指标脚本（TScript）。
 *
 * 「AI 写指标」之前只产出文本，图表引擎不执行 —— 现在有解释器了，
 * 生成的脚本要能**存下来并画到图上**，所以这里保存脚本库。
 */
export interface ScriptDef {
  id: string;
  name: string;
  /** TScript 源码（`名称: 表达式;` 每行一条） */
  code: string;
  /** 是否画到图上 */
  enabled: boolean;
  /** 创建时间 */
  createdAt: number;
}

export interface AppState {
  account: AccountState;
  tier: Tier | null;
  tiers: Tier[];
  settings: Settings;
  watchGroups: WatchGroup[];
  notes: Note[];
  alerts: AlertCondition[];
  activePage: string;
  /**
   * 当前页面的路由参数（如个股详情页的 secid）。
   *
   * 必须持久化：标签页本身在刷新后会按 activePage 恢复，
   * 参数丢了的话「个股详情」刷新后就会退化成搜索入口。
   */
  activeParams: Record<string, unknown>;
  /** 布局页当前模板 id */
  activeLayoutId: string | null;
  /** 全局搜索框内容 */
  search: string;
  /** 行情表动态列配置 */
  quoteColumns: QuoteColumnConfig;
  /** 自定义指标脚本库（TScript） */
  scripts: ScriptDef[];
}

const KEY = 'tanghulu.state.v1';

/**
 * 行情表默认列配置。
 * 默认显示全部列、保持自然顺序 —— 动态列配置是「用户可改」，
 * 不是「默认就少给几列」。
 */
export const DEFAULT_QUOTE_COLUMNS: QuoteColumnConfig = {
  visible: [
    'name', 'price', 'pct', 'change', 'volume', 'amount',
    'turnover', 'volumeRatio', 'pe', 'pb', 'marketCap', 'amplitude',
  ],
  order: [
    'name', 'price', 'pct', 'change', 'volume', 'amount',
    'turnover', 'volumeRatio', 'pe', 'pb', 'marketCap', 'amplitude',
  ],
};

const defaultSettings = (): Settings => ({
  theme: 'dark',
  candleStyle: 'hollow',
  klt: 101,
  fqt: 1,
  showVolume: true,
  showGrid: true,
  defaultIndicators: ['ma'],
  agentUsage: { month: '', count: 0 },
});

const initialState = (): AppState => ({
  account: { user: null, token: null, syncedAt: 0 },
  tier: null,
  tiers: [],
  settings: defaultSettings(),
  watchGroups: [
    { id: 'default', name: '我的自选', secids: ['1.600519', '0.300750', '1.601318', '0.000858', '1.688981'] },
  ],
  notes: [],
  alerts: [],
  activePage: 'home',
  activeParams: {},
  activeLayoutId: null,
  search: '',
  quoteColumns: { visible: [...DEFAULT_QUOTE_COLUMNS.visible], order: [...DEFAULT_QUOTE_COLUMNS.order] },
  scripts: [],
});

type Listener = (state: AppState) => void;

class Store {
  private state: AppState = initialState();
  private listeners = new Set<Listener>();
  private saveTimer: number | null = null;

  constructor() {
    this.load();
  }

  get(): AppState {
    return this.state;
  }

  set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
    const p = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    // 令牌变化时同步给 API 客户端，保证后续请求带上 Authorization 头
    if (p.account) setAuthToken(this.state.account.token);
    this.emit();
    this.scheduleSave();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn(this.state);
      } catch (e) {
        console.error('[store] listener error', e);
      }
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.save(), 300);
  }

  save(): void {
    try {
      const { account, ...rest } = this.state;
      localStorage.setItem(KEY, JSON.stringify(rest));
      // 退出登录时 token 变 null：必须删除旧 token，否则刷新后被 load() 读回，退出形同虚设
      if (account.token) localStorage.setItem(`${KEY}.token`, account.token);
      else localStorage.removeItem(`${KEY}.token`);
    } catch {
      /* 存储不可用时忽略 */
    }
  }

  load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state = {
          ...this.state,
          ...parsed,
          settings: { ...defaultSettings(), ...(parsed.settings ?? {}) },
          scripts: Array.isArray(parsed.scripts) ? parsed.scripts : [],
        };
      }
      const token = localStorage.getItem(`${KEY}.token`);
      if (token) this.state.account = { ...this.state.account, token };
    } catch {
      /* ignore */
    }
    // 立刻把令牌同步给 API 客户端，后续请求才会带上 Authorization 头
    setAuthToken(this.state.account.token);
  }

  /* ----------------------------- 账号 ----------------------------- */

  async bootstrap(): Promise<void> {
    // 先用本地令牌换取服务端会话，再拉档位
    setAuthToken(this.state.account.token);
    const [tiers, account] = await Promise.all([
      api.getTiers().catch(() => [] as Tier[]),
      api.getAccount().catch(() => ({ user: null, token: null, syncedAt: 0 })),
    ]);
    const tier = tiers.find((t) => t.id === (account.user?.tier ?? 'free')) ?? tiers[0] ?? null;
    const token = account.token ?? this.state.account.token ?? null;
    setAuthToken(token);
    this.set({ tiers, tier, account: { ...account, token } });
    if (account.token) {
      await this.pullCloud();
    }
  }

  async login(phone: string, code: string): Promise<void> {
    const account = await api.login(phone, code);
    setAuthToken(account.token);
    this.set({ account });
    const tier = this.state.tiers.find((t) => t.id === account.user?.tier) ?? this.state.tier;
    this.set({ tier });
    await this.pullCloud();
  }

  async logout(): Promise<void> {
    await api.logout().catch(() => undefined);
    setAuthToken(null);
    this.set({ account: { user: null, token: null, syncedAt: 0 } });
  }

  /** 购买 / 续费会员档位 */
  async purchaseTier(tierId: TierId, cycle: 'monthly' | 'quarterly' | 'yearly'): Promise<void> {
    const res = await api.subscribe(tierId, cycle);
    const user = res.user as AppState['account']['user'];
    const tier = this.state.tiers.find((t) => t.id === tierId) ?? this.state.tier;
    this.set({ account: { ...this.state.account, user }, tier });
  }

  /* --------------------------- 云同步 --------------------------- */

  private async pullCloud(): Promise<void> {
    if (!this.state.account.token) return;
    try {
      const [groups, notes, alerts] = await Promise.all([
        api.getUserData<WatchGroup[]>('watchGroups'),
        api.getUserData<Note[]>('notes'),
        api.getUserData<AlertCondition[]>('alerts'),
      ]);
      const patch: Partial<AppState> = {};
      if (Array.isArray(groups) && groups.length) patch.watchGroups = groups;
      if (Array.isArray(notes)) patch.notes = notes;
      if (Array.isArray(alerts)) patch.alerts = alerts;
      if (Object.keys(patch).length) this.set(patch);
    } catch {
      /* 未登录或网络失败时使用本地数据 */
    }
  }

  async pushCloud(): Promise<void> {
    if (!this.state.account.token) return;
    const { watchGroups, notes, alerts } = this.state;
    await Promise.all([
      api.putUserData('watchGroups', watchGroups).catch(() => undefined),
      api.putUserData('notes', notes).catch(() => undefined),
      api.putUserData('alerts', alerts).catch(() => undefined),
    ]).catch(() => undefined);
  }

  /* --------------------------- 自定义脚本 --------------------------- */

  /** 新增或覆盖一个脚本（同名同 id 视为覆盖） */
  saveScript(script: { id?: string; name: string; code: string; enabled?: boolean }): ScriptDef {
    const id = script.id || `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const prev = this.state.scripts.find((s) => s.id === id);
    const next: ScriptDef = {
      id,
      name: script.name,
      code: script.code,
      enabled: script.enabled ?? prev?.enabled ?? true,
      createdAt: prev?.createdAt ?? Date.now(),
    };
    this.set({ scripts: [...this.state.scripts.filter((s) => s.id !== id), next] });
    return next;
  }

  removeScript(id: string): void {
    this.set({ scripts: this.state.scripts.filter((s) => s.id !== id) });
  }

  toggleScript(id: string, enabled?: boolean): void {
    this.set({
      scripts: this.state.scripts.map((s) =>
        s.id === id ? { ...s, enabled: enabled ?? !s.enabled } : s,
      ),
    });
  }

  /** 当前需要画到图上的脚本 */
  enabledScripts(): ScriptDef[] {
    return this.state.scripts.filter((s) => s.enabled && s.code.trim());
  }


  toggleWatch(secid: string, groupId = 'default'): void {
    const groups = this.state.watchGroups.map((g) => {
      if (g.id !== groupId) return g;
      const has = g.secids.includes(secid);
      return { ...g, secids: has ? g.secids.filter((s) => s !== secid) : [...g.secids, secid] };
    });
    this.set({ watchGroups: groups });
    void this.pushCloud();
  }

  isWatched(secid: string, groupId = 'default'): boolean {
    return this.state.watchGroups.find((g) => g.id === groupId)?.secids.includes(secid) ?? false;
  }

  /* --------------------------- 会员门控 --------------------------- */

  tierId(): TierId {
    return this.state.account.user?.tier ?? 'free';
  }

  hasFeature(feature: string): boolean {
    // 档位未知时按免费档判定，避免首屏（tiers 还没回来）把页面全锁上
    const feats = this.state.tier?.quota.features;
    return (feats ?? FREE_FEATURES).includes(feature);
  }

  hasIndicator(id: string): boolean {
    const list = this.state.tier?.quota.indicators;
    return (list ?? FREE_INDICATORS).includes(id as never);
  }

  /** Agent 对话次数（按自然月） */
  agentUsed(): number {
    const month = new Date().toISOString().slice(0, 7);
    if (this.state.settings.agentUsage.month !== month) return 0;
    return this.state.settings.agentUsage.count;
  }

  agentQuotaLeft(): number {
    const total = this.state.tier?.quota.agentChats ?? 0;
    return Math.max(0, total - this.agentUsed());
  }

  consumeAgent(): void {
    const month = new Date().toISOString().slice(0, 7);
    const usage = this.state.settings.agentUsage;
    const count = usage.month === month ? usage.count + 1 : 1;
    this.set({ settings: { ...this.state.settings, agentUsage: { month, count } } });
  }
}

export const store = new Store();

/* ------------------------------------------------------------------ */
/* DOM 工具                                                             */
/* ------------------------------------------------------------------ */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  children: (Node | string | null | undefined)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v as object);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'dataset' && typeof v === 'object') {
      Object.assign(node.dataset, v as object);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  /*
   * 无障碍（WCAG 2.2 · 1.3.1 / 3.3.2 / 4.1.2）：表单控件必须有可访问名。
   *
   * placeholder 本身就是给用户看的字段说明，把它**提升为 aria-label** 即可，
   * 不必在二十多个页面里各写一遍 aria-label（也免得以后新增控件又漏一个）。
   * 显式传了 aria-label / aria-labelledby / title 的控件不受影响。
   */
  if (
    (tag === 'input' || tag === 'select' || tag === 'textarea') &&
    !node.hasAttribute('aria-label') &&
    !node.hasAttribute('aria-labelledby') &&
    !node.hasAttribute('title')
  ) {
    const ph = node.getAttribute('placeholder');
    if (ph && ph.trim()) node.setAttribute('aria-label', ph.trim());
  }
  for (const c of children) {
    if (c === null || c === undefined) continue;
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** 轻量 toast 提示 */
export function toast(message: string, kind: 'info' | 'ok' | 'warn' = 'info'): void {
  const layer = document.getElementById('toast-layer');
  if (!layer) return;
  const node = el('div', { class: `toast toast--${kind}` }, [message]);
  layer.append(node);
  window.setTimeout(() => {
    node.classList.add('is-out');
    window.setTimeout(() => node.remove(), 260);
  }, 2600);
}

/** 应用主题到 <html> */
export function applyTheme(theme: 'dark' | 'light'): void {
  document.documentElement.dataset.theme = theme;
}
