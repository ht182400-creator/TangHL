var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/core/secid.ts
function marketOf(secid) {
  const i = String(secid).indexOf(".");
  return i > 0 ? String(secid).slice(0, i) : "";
}
function codeOf(secid) {
  const s = String(secid);
  const i = s.indexOf(".");
  return i > 0 ? s.slice(i + 1) : s;
}
function displayCode(secid) {
  const m = marketOf(secid);
  const c = codeOf(secid);
  const abbr = MARKET_ABBR[m] ?? m;
  if (!abbr) return c;
  if (c.startsWith(abbr)) return c;
  return `${abbr}${c}`;
}
function marketName(secid) {
  return MARKET_CN[marketOf(secid)] ?? "\u672A\u77E5\u5E02\u573A";
}
function codeLabel(secid) {
  return `${displayCode(secid)} \xB7 ${marketName(secid)}`;
}
var MARKET_ABBR, MARKET_CN;
var init_secid = __esm({
  "src/core/secid.ts"() {
    "use strict";
    MARKET_ABBR = {
      "1": "SH",
      "0": "SZ",
      "90": "BK",
      "100": "SH",
      "47": "BJ",
      "115": "BJ"
    };
    MARKET_CN = {
      "1": "\u4E0A\u4EA4\u6240",
      "0": "\u6DF1\u4EA4\u6240",
      "90": "\u677F\u5757",
      "100": "\u4E0A\u4EA4\u6240",
      "47": "\u5317\u4EA4\u6240",
      "115": "\u5317\u4EA4\u6240"
    };
  }
});

// src/core/api.ts
function setAuthToken(token) {
  authToken = token ? String(token) : null;
}
async function request(path, init) {
  let res;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...authToken ? { Authorization: `Bearer ${authToken}` } : {},
        ...init?.headers ?? {}
      }
    });
  } catch (e) {
    throw new ApiError(`\u7F51\u7EDC\u8BF7\u6C42\u5931\u8D25\uFF1A${e.message}`, 0, path);
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(`\u54CD\u5E94\u89E3\u6790\u5931\u8D25\uFF08${res.status}\uFF09`, res.status, path);
  }
  if (!res.ok) {
    throw new ApiError(body?.message || body?.error || `HTTP ${res.status}`, res.status, path);
  }
  return body;
}
function qs(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === void 0 || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
function cached(key, loader, ttl = CACHE_TTL) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttl) return Promise.resolve(hit.data);
  return loader().then((data) => {
    cache.set(key, { at: Date.now(), data });
    return data;
  }).catch((err) => {
    if (hit) return hit.data;
    throw err;
  });
}
function invalidateCache(prefix) {
  if (!prefix) return cache.clear();
  for (const k of Array.from(cache.keys())) if (k.includes(prefix)) cache.delete(k);
}
function getQuotes(secids) {
  if (!secids.length) return Promise.resolve([]);
  return cached(`quotes:${secids.join(",")}`, () => request(`/quotes${qs({ secids: secids.join(",") })}`));
}
function getQuote(secid) {
  return cached(`quote:${secid}`, () => request(`/quote${qs({ secid })}`));
}
function getKline(secid, klt = 101, fqt = 1, limit = 1200) {
  return cached(`kline:${secid}:${klt}:${fqt}:${limit}`, () => request(`/kline${qs({ secid, klt, fqt, limit })}`), 15e3);
}
function getIntraday(secid, day, fqt = 1) {
  const d = day.replace(/-/g, "");
  return cached(`intraday:${secid}:${d}:${fqt}`, () => request(`/kline${qs({ secid, klt: 5, fqt, beg: d, end: d, limit: 240 })}`), 6e4);
}
function getList(board, opts = {}) {
  const { sort = "pct", page = 1, size = 50, asc = false } = opts;
  return cached(`list:${board}:${sort}:${page}:${size}:${asc}`, async () => {
    const data = await request(`/list${qs({ board, sort, page, size, asc: asc ? "1" : "0" })}`);
    if (!data.degraded) return data;
    return {
      ...data,
      items: data.items.map((q) => ({ ...q, degraded: true, source: data.source }))
    };
  });
}
function searchSymbols(q, limit = 20) {
  return request(`/search${qs({ q, limit })}`);
}
function getBoards(type = "industry") {
  return cached(`boards:${type}`, () => request(`/boards${qs({ type })}`), 3e4);
}
function getBoardMembers(secid, limit = 100) {
  return cached(`members:${secid}:${limit}`, () => request(`/board-members${qs({ secid, limit })}`), 2e4);
}
function getMarketRhythm() {
  return cached("rhythm", () => request("/market-rhythm"), 3e4);
}
function getDragonTiger(date) {
  return request(`/dragon-tiger${qs({ date })}`);
}
function getCapitalFlow(secid) {
  return cached(`flow:${secid}`, () => request(`/capital-flow${qs({ secid })}`), 2e4);
}
function getFundamentals(secid) {
  return cached(`fund:${secid}`, () => request(`/fundamentals${qs({ secid })}`), 3e5);
}
function getNews(secid, size = 30) {
  return request(`/news${qs({ secid, size })}`);
}
function researchSearch(q, size = 12) {
  return request(`/research/search${qs({ q, size })}`);
}
function getIndustryGraph() {
  return cached("industry-graph", () => request("/research/industry-graph"), 6e4);
}
function getIndustryPanorama(industry) {
  return request(`/research/industry${qs({ industry })}`);
}
function getDtEngine() {
  return request("/dt/engine");
}
function getDtHealth() {
  return request("/deepthink/health");
}
function searchDt(q) {
  return request(`/deepthink/search${qs({ q })}`);
}
function getDtQuote(secid) {
  return request(`/deepthink/quote${qs({ secid })}`);
}
function getDtKline(secid, period = "day", limit = 260) {
  return request(`/deepthink/kline${qs({ secid, period, limit })}`);
}
function getDtMinute(secid, date = "") {
  return request(`/deepthink/minute${qs({ secid, date })}`);
}
function getDtFundamentals(secid, price = 0) {
  return request(`/deepthink/fundamentals${qs({ secid, price: price || void 0 })}`);
}
function getDtFull(secid) {
  return request(`/deepthink/full${qs({ secid })}`);
}
function getDtQuoteDetail(secid) {
  return request(`/deepthink/quote_detail${qs({ secid })}`);
}
function getDtFinanceFull(secid, price = 0, periods = 8) {
  return cached(`dt-finance:${secid}:${price}`, () => request(`/deepthink/finance_full${qs({ secid, price: price || void 0, periods })}`), 3e5);
}
function getDtShareholders(secid) {
  return cached(`dt-holders:${secid}`, () => request(`/deepthink/shareholders${qs({ secid })}`), 3e5);
}
function getDtLhb(secid, limit = 5) {
  return cached(`dt-lhb:${secid}:${limit}`, () => request(`/deepthink/lhb${qs({ secid, limit })}`), 3e5);
}
function getDtNorth(secid, limit = 5) {
  return cached(`dt-north:${secid}:${limit}`, () => request(`/deepthink/north${qs({ secid, limit })}`), 3e5);
}
function getDtAnnouncement(artCode) {
  return request(`/deepthink/announcement${qs({ artCode })}`);
}
function getDtBacktest() {
  return request("/deepthink/backtest");
}
function getDtWatchlist() {
  return request("/deepthink/watchlist");
}
function getTiers() {
  return cached("tiers", () => request("/tiers"), 6e5);
}
function getAccount() {
  return request("/account");
}
function getTestAccounts() {
  return cached("test-accounts", () => request("/test-accounts"), 6e5);
}
function requestLoginCode(phone) {
  return request("/auth/code", { method: "POST", body: JSON.stringify({ phone }) });
}
function login(phone, code) {
  return request("/auth/login", { method: "POST", body: JSON.stringify({ phone, code }) });
}
function logout() {
  return request("/auth/logout", { method: "POST" });
}
function subscribe(tier, cycle) {
  return request("/subscribe", { method: "POST", body: JSON.stringify({ tier, cycle }) });
}
function restorePurchase() {
  return request("/subscribe/restore", { method: "POST" });
}
function agentChat(messages, context) {
  return request("/agent/chat", { method: "POST", body: JSON.stringify({ messages, context }) });
}
function generateTscript(prompt2, kind = "indicator") {
  return request("/agent/tscript", { method: "POST", body: JSON.stringify({ prompt: prompt2, kind }) });
}
function runBacktest(config) {
  return request("/backtest", { method: "POST", body: JSON.stringify(config) });
}
function getUserData(key) {
  return request(`/user-data/${encodeURIComponent(key)}`);
}
function putUserData(key, value) {
  return request(`/user-data/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify(value) });
}
var BASE, authToken, ApiError, cache, CACHE_TTL, api;
var init_api = __esm({
  "src/core/api.ts"() {
    "use strict";
    BASE = "/api";
    authToken = null;
    ApiError = class extends Error {
      constructor(message, status, path) {
        super(message);
        this.status = status;
        this.path = path;
        this.name = "ApiError";
      }
    };
    cache = /* @__PURE__ */ new Map();
    CACHE_TTL = 8e3;
    api = {
      getQuotes,
      getQuote,
      getKline,
      getIntraday,
      getList,
      searchSymbols,
      getBoards,
      getBoardMembers,
      getMarketRhythm,
      getDragonTiger,
      getCapitalFlow,
      getFundamentals,
      getNews,
      researchSearch,
      getIndustryGraph,
      getIndustryPanorama,
      getTiers,
      getAccount,
      getTestAccounts,
      requestLoginCode,
      login,
      logout,
      subscribe,
      restorePurchase,
      agentChat,
      generateTscript,
      runBacktest,
      getUserData,
      putUserData,
      getDtEngine,
      getDtHealth,
      searchDt,
      getDtQuote,
      getDtKline,
      getDtMinute,
      getDtFundamentals,
      getDtFull,
      getDtQuoteDetail,
      getDtFinanceFull,
      getDtBacktest,
      getDtWatchlist,
      getDtShareholders,
      getDtLhb,
      getDtNorth,
      getDtAnnouncement,
      invalidateCache
    };
  }
});

// src/core/tierDefaults.ts
var FREE_INDICATORS, FREE_FEATURES, FREE_QUOTA;
var init_tierDefaults = __esm({
  "src/core/tierDefaults.ts"() {
    "use strict";
    FREE_INDICATORS = [
      "ma",
      "ema",
      "macd",
      "boll",
      "atr",
      "rsi",
      "kdj",
      "vol",
      "supertrend",
      "smartmoney",
      "vp_range",
      "pd_range",
      "ad_range",
      "vp_single"
    ];
    FREE_FEATURES = ["home", "quotes", "kline", "dragon", "watchlist"];
    FREE_QUOTA = {
      klineBars: 2e3,
      layouts: 1,
      chartWindows: 1,
      indicatorsPerChart: 3,
      agentChats: 0,
      alertsPerSymbol: 0,
      alertSymbols: 0,
      screenerConditions: 0
    };
  }
});

// src/core/store.ts
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === void 0 || v === null || v === false) continue;
    if (k === "class") node.className = String(v);
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === "dataset" && typeof v === "object") {
      Object.assign(node.dataset, v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  if ((tag === "input" || tag === "select" || tag === "textarea") && !node.hasAttribute("aria-label") && !node.hasAttribute("aria-labelledby") && !node.hasAttribute("title")) {
    const ph = node.getAttribute("placeholder");
    if (ph && ph.trim()) node.setAttribute("aria-label", ph.trim());
  }
  for (const c of children) {
    if (c === null || c === void 0) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}
function toast(message, kind = "info") {
  const layer = document.getElementById("toast-layer");
  if (!layer) return;
  const node = el("div", { class: `toast toast--${kind}` }, [message]);
  layer.append(node);
  window.setTimeout(() => {
    node.classList.add("is-out");
    window.setTimeout(() => node.remove(), 260);
  }, 2600);
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}
var KEY, DEFAULT_QUOTE_COLUMNS, defaultSettings, initialState, Store, store;
var init_store = __esm({
  "src/core/store.ts"() {
    "use strict";
    init_api();
    init_tierDefaults();
    KEY = "tanghulu.state.v1";
    DEFAULT_QUOTE_COLUMNS = {
      visible: [
        "name",
        "price",
        "pct",
        "change",
        "volume",
        "amount",
        "turnover",
        "volumeRatio",
        "pe",
        "pb",
        "marketCap",
        "amplitude"
      ],
      order: [
        "name",
        "price",
        "pct",
        "change",
        "volume",
        "amount",
        "turnover",
        "volumeRatio",
        "pe",
        "pb",
        "marketCap",
        "amplitude"
      ]
    };
    defaultSettings = () => ({
      theme: "dark",
      candleStyle: "hollow",
      klt: 101,
      fqt: 1,
      showVolume: true,
      showGrid: true,
      defaultIndicators: ["ma"],
      agentUsage: { month: "", count: 0 }
    });
    initialState = () => ({
      account: { user: null, token: null, syncedAt: 0 },
      tier: null,
      tiers: [],
      settings: defaultSettings(),
      watchGroups: [
        { id: "default", name: "\u6211\u7684\u81EA\u9009", secids: ["1.600519", "0.300750", "1.601318", "0.000858", "1.688981"] }
      ],
      notes: [],
      alerts: [],
      activePage: "home",
      activeParams: {},
      activeLayoutId: null,
      search: "",
      quoteColumns: { visible: [...DEFAULT_QUOTE_COLUMNS.visible], order: [...DEFAULT_QUOTE_COLUMNS.order] },
      scripts: []
    });
    Store = class {
      state = initialState();
      listeners = /* @__PURE__ */ new Set();
      saveTimer = null;
      constructor() {
        this.load();
      }
      get() {
        return this.state;
      }
      set(patch) {
        const p = typeof patch === "function" ? patch(this.state) : patch;
        this.state = { ...this.state, ...p };
        if (p.account) setAuthToken(this.state.account.token);
        this.emit();
        this.scheduleSave();
      }
      subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      }
      emit() {
        for (const fn of this.listeners) {
          try {
            fn(this.state);
          } catch (e) {
            console.error("[store] listener error", e);
          }
        }
      }
      scheduleSave() {
        if (this.saveTimer) window.clearTimeout(this.saveTimer);
        this.saveTimer = window.setTimeout(() => this.save(), 300);
      }
      save() {
        try {
          const { account, ...rest } = this.state;
          localStorage.setItem(KEY, JSON.stringify(rest));
          if (account.token) localStorage.setItem(`${KEY}.token`, account.token);
          else localStorage.removeItem(`${KEY}.token`);
        } catch {
        }
      }
      load() {
        try {
          const raw = localStorage.getItem(KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            this.state = {
              ...this.state,
              ...parsed,
              settings: { ...defaultSettings(), ...parsed.settings ?? {} },
              scripts: Array.isArray(parsed.scripts) ? parsed.scripts : []
            };
          }
          const token = localStorage.getItem(`${KEY}.token`);
          if (token) this.state.account = { ...this.state.account, token };
        } catch {
        }
        setAuthToken(this.state.account.token);
      }
      /* ----------------------------- 账号 ----------------------------- */
      async bootstrap() {
        setAuthToken(this.state.account.token);
        const [tiers, account] = await Promise.all([
          api.getTiers().catch(() => []),
          api.getAccount().catch(() => ({ user: null, token: null, syncedAt: 0 }))
        ]);
        const tier = tiers.find((t) => t.id === (account.user?.tier ?? "free")) ?? tiers[0] ?? null;
        const token = account.token ?? this.state.account.token ?? null;
        setAuthToken(token);
        this.set({ tiers, tier, account: { ...account, token } });
        if (account.token) {
          await this.pullCloud();
        }
      }
      async login(phone, code) {
        const account = await api.login(phone, code);
        setAuthToken(account.token);
        this.set({ account });
        const tier = this.state.tiers.find((t) => t.id === account.user?.tier) ?? this.state.tier;
        this.set({ tier });
        await this.pullCloud();
      }
      async logout() {
        await api.logout().catch(() => void 0);
        setAuthToken(null);
        this.set({ account: { user: null, token: null, syncedAt: 0 } });
      }
      /** 购买 / 续费会员档位 */
      async purchaseTier(tierId, cycle) {
        const res = await api.subscribe(tierId, cycle);
        const user = res.user;
        const tier = this.state.tiers.find((t) => t.id === tierId) ?? this.state.tier;
        this.set({ account: { ...this.state.account, user }, tier });
      }
      /* --------------------------- 云同步 --------------------------- */
      async pullCloud() {
        if (!this.state.account.token) return;
        try {
          const [groups, notes, alerts] = await Promise.all([
            api.getUserData("watchGroups"),
            api.getUserData("notes"),
            api.getUserData("alerts")
          ]);
          const patch = {};
          if (Array.isArray(groups) && groups.length) patch.watchGroups = groups;
          if (Array.isArray(notes)) patch.notes = notes;
          if (Array.isArray(alerts)) patch.alerts = alerts;
          if (Object.keys(patch).length) this.set(patch);
        } catch {
        }
      }
      async pushCloud() {
        if (!this.state.account.token) return;
        const { watchGroups, notes, alerts } = this.state;
        await Promise.all([
          api.putUserData("watchGroups", watchGroups).catch(() => void 0),
          api.putUserData("notes", notes).catch(() => void 0),
          api.putUserData("alerts", alerts).catch(() => void 0)
        ]).catch(() => void 0);
      }
      /* --------------------------- 自定义脚本 --------------------------- */
      /** 新增或覆盖一个脚本（同名同 id 视为覆盖） */
      saveScript(script) {
        const id = script.id || `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const prev = this.state.scripts.find((s) => s.id === id);
        const next = {
          id,
          name: script.name,
          code: script.code,
          enabled: script.enabled ?? prev?.enabled ?? true,
          createdAt: prev?.createdAt ?? Date.now()
        };
        this.set({ scripts: [...this.state.scripts.filter((s) => s.id !== id), next] });
        return next;
      }
      removeScript(id) {
        this.set({ scripts: this.state.scripts.filter((s) => s.id !== id) });
      }
      toggleScript(id, enabled) {
        this.set({
          scripts: this.state.scripts.map(
            (s) => s.id === id ? { ...s, enabled: enabled ?? !s.enabled } : s
          )
        });
      }
      /** 当前需要画到图上的脚本 */
      enabledScripts() {
        return this.state.scripts.filter((s) => s.enabled && s.code.trim());
      }
      toggleWatch(secid, groupId = "default") {
        const groups = this.state.watchGroups.map((g) => {
          if (g.id !== groupId) return g;
          const has = g.secids.includes(secid);
          return { ...g, secids: has ? g.secids.filter((s) => s !== secid) : [...g.secids, secid] };
        });
        this.set({ watchGroups: groups });
        void this.pushCloud();
      }
      isWatched(secid, groupId = "default") {
        return this.state.watchGroups.find((g) => g.id === groupId)?.secids.includes(secid) ?? false;
      }
      /* --------------------------- 会员门控 --------------------------- */
      tierId() {
        return this.state.account.user?.tier ?? "free";
      }
      hasFeature(feature) {
        const feats = this.state.tier?.quota.features;
        return (feats ?? FREE_FEATURES).includes(feature);
      }
      hasIndicator(id) {
        const list = this.state.tier?.quota.indicators;
        return (list ?? FREE_INDICATORS).includes(id);
      }
      /** Agent 对话次数（按自然月） */
      agentUsed() {
        const month = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
        if (this.state.settings.agentUsage.month !== month) return 0;
        return this.state.settings.agentUsage.count;
      }
      agentQuotaLeft() {
        const total = this.state.tier?.quota.agentChats ?? 0;
        return Math.max(0, total - this.agentUsed());
      }
      consumeAgent() {
        const month = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
        const usage = this.state.settings.agentUsage;
        const count = usage.month === month ? usage.count + 1 : 1;
        this.set({ settings: { ...this.state.settings, agentUsage: { month, count } } });
      }
    };
    store = new Store();
  }
});

// src/core/features.ts
function featureLabel(id) {
  return FEATURE_LABELS[id] ?? id;
}
var FEATURE_LABELS;
var init_features = __esm({
  "src/core/features.ts"() {
    "use strict";
    FEATURE_LABELS = {
      // 基础行情
      home: "\u9996\u9875\u603B\u89C8",
      quotes: "\u884C\u60C5\u5217\u8868",
      kline: "K \u7EBF\u56FE\u8868",
      dragon: "\u9F99\u864E\u699C",
      watchlist: "\u81EA\u9009\u80A1",
      search: "\u5168\u5C40\u641C\u7D22",
      // 指标与分布
      supertrend: "\u8D85\u7EA7\u8D8B\u52BF",
      smartmoney: "\u806A\u660E\u94B1",
      distribution: "\u6210\u4EA4\u91CF\u5206\u5E03",
      // 研究
      f10: "F10 \u57FA\u672C\u9762",
      research: "\u6295\u7814\u8D44\u6599",
      industry: "\u884C\u4E1A\u5206\u6790",
      leaderboard: "\u9F99\u864E\u699C\u6392\u884C",
      replay: "\u8D70\u52BF\u56DE\u653E",
      // 进阶功能
      screener: "\u6761\u4EF6\u7B5B\u9009\u5668",
      chan: "\u7F20\u8BBA\u6307\u6807",
      tunnel: "\u591A\u7A7A\u96A7\u9053",
      dynamicColumns: "\u52A8\u6001\u5217",
      rrg: "\u76F8\u5BF9\u8F6E\u52A8",
      capital: "\u8D44\u91D1\u76D1\u63A7",
      style: "\u5E02\u573A\u98CE\u683C",
      backtest: "\u7B56\u7565\u56DE\u6D4B",
      ai: "AI \u52A9\u624B",
      // Pro 及以上专属页面
      stockDetail: "\u4E2A\u80A1\u8BE6\u60C5",
      drawing: "\u7ED8\u56FE\u5DE5\u5177"
    };
  }
});

// src/indicators/basic.ts
function sma(src, n) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length === 0) return out;
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= n) sum -= src[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}
function ema(src, n) {
  const out = new Array(src.length).fill(0);
  if (!src.length) return out;
  const period = Math.max(1, n);
  const alpha = 2 / (period + 1);
  out[0] = src[0];
  for (let i = 1; i < src.length; i++) out[i] = alpha * src[i] + (1 - alpha) * out[i - 1];
  return out;
}
function macdOf(src, fast = 12, slow = 26, signal = 9) {
  const ef = ema(src, fast);
  const es2 = ema(src, slow);
  const dif = ef.map((v, i) => v - es2[i]);
  const dea = ema(dif, signal);
  const hist = dif.map((v, i) => 2 * (v - dea[i]));
  return { dif, dea, hist };
}
function bollOf(src, n = 20, k = 2) {
  const len = src.length;
  const mid = new Array(len).fill(null);
  const upper = new Array(len).fill(null);
  const lower = new Array(len).fill(null);
  if (n <= 0) return { mid, upper, lower };
  for (let i = n - 1; i < len; i++) {
    let sum = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) sum += src[k2];
    const m = sum / n;
    let sq = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) {
      const d = src[k2] - m;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / n);
    mid[i] = m;
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
  }
  return { mid, upper, lower };
}
function trueRange(bars2) {
  return bars2.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars2[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
}
function wilderSmooth(src, n) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length < n) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += src[i];
  let prev = sum / n;
  out[n - 1] = prev;
  for (let i = n; i < src.length; i++) {
    prev = (prev * (n - 1) + src[i]) / n;
    out[i] = prev;
  }
  return out;
}
function atrOf(bars2, n = 14) {
  return wilderSmooth(trueRange(bars2), n);
}
function rsiOf(src, n = 14) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = src[i] - src[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    gain = (gain * (n - 1) + (d > 0 ? d : 0)) / n;
    loss = (loss * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
function kdjOf(bars2, n = 9, m1 = 3, m2 = 3) {
  const len = bars2.length;
  const k = new Array(len).fill(null);
  const d = new Array(len).fill(null);
  const j = new Array(len).fill(null);
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < len; i++) {
    if (i < n - 1) continue;
    let hh = -Infinity;
    let ll = Infinity;
    for (let p = i - n + 1; p <= i; p++) {
      if (bars2[p].high > hh) hh = bars2[p].high;
      if (bars2[p].low < ll) ll = bars2[p].low;
    }
    const rsv = hh === ll ? 50 : (bars2[i].close - ll) / (hh - ll) * 100;
    const curK = ((m1 - 1) * prevK + rsv) / m1;
    const curD = ((m2 - 1) * prevD + curK) / m2;
    prevK = curK;
    prevD = curD;
    k[i] = curK;
    d[i] = curD;
    j[i] = 3 * curK - 2 * curD;
  }
  return { k, d, j };
}
var closesOf, volumesOf;
var init_basic = __esm({
  "src/indicators/basic.ts"() {
    "use strict";
    closesOf = (bars2) => bars2.map((b) => b.close);
    volumesOf = (bars2) => bars2.map((b) => b.volume);
  }
});

// src/indicators/advanced.ts
function superTrend(bars2, period = 10, mult = 3) {
  const len = bars2.length;
  const upper = new Array(len).fill(null);
  const lower = new Array(len).fill(null);
  const direction = new Array(len).fill(null);
  const line = new Array(len).fill(null);
  const atr = atrOf(bars2, period);
  let finalUpper = 0;
  let finalLower = 0;
  let prevUpper = 0;
  let prevLower = 0;
  let trend = 1;
  let started = false;
  for (let i = 0; i < len; i++) {
    const a = atr[i];
    if (a === null || a === void 0) continue;
    const hl2 = (bars2[i].high + bars2[i].low) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;
    if (!started) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = 1;
      started = true;
    } else {
      if (trend === -1 && bars2[i].close > prevUpper) trend = 1;
      else if (trend === 1 && bars2[i].close < prevLower) trend = -1;
      const pc = bars2[i - 1].close;
      finalUpper = pc < prevUpper ? Math.min(basicUpper, prevUpper) : basicUpper;
      finalLower = pc > prevLower ? Math.max(basicLower, prevLower) : basicLower;
    }
    upper[i] = finalUpper;
    lower[i] = finalLower;
    direction[i] = trend;
    line[i] = trend === 1 ? finalLower : finalUpper;
    prevUpper = finalUpper;
    prevLower = finalLower;
  }
  return { upper, lower, direction, line };
}
function smartMoney(bars2, ratioPeriod = 20) {
  const len = bars2.length;
  const flow = new Array(len).fill(0);
  const cumulative = new Array(len).fill(0);
  const direction = new Array(len).fill(0);
  const volumeRatio = new Array(len).fill(null);
  const v = volumesOf(bars2);
  const vma = sma(v, ratioPeriod);
  let cum = 0;
  for (let i = 0; i < len; i++) {
    const b = bars2[i];
    let dir = 0;
    if (b.close > b.open) dir = 1;
    else if (b.close < b.open) dir = -1;
    else if (i > 0) dir = Math.sign(b.close - bars2[i - 1].close);
    const ratio = vma[i] && vma[i] > 0 ? v[i] / vma[i] : 1;
    volumeRatio[i] = vma[i] ? ratio : null;
    const weight = Math.min(ratio, 3);
    const net = dir * v[i] * weight;
    cum += net;
    flow[i] = net;
    cumulative[i] = cum;
    direction[i] = dir;
  }
  return { flow, cumulative, direction, volumeRatio };
}
var init_advanced = __esm({
  "src/indicators/advanced.ts"() {
    "use strict";
    init_basic();
  }
});

// src/indicators/distribution.ts
function vpSingle(bars2, buckets = 20) {
  const len = bars2.length;
  const rows = Array.from({ length: buckets }, () => new Array(len).fill(0));
  if (buckets <= 0) return rows;
  for (let i = 0; i < len; i++) {
    const b = bars2[i];
    const range2 = b.high - b.low;
    if (range2 <= 0) {
      rows[0][i] = b.volume;
      continue;
    }
    const bh = range2 / buckets;
    for (let r = 0; r < buckets; r++) {
      const lo = b.low + r * bh;
      const hi = lo + bh;
      const overlap2 = Math.min(hi, b.high) - Math.max(lo, b.low);
      if (overlap2 > 0) rows[r][i] = b.volume * overlap2 / range2;
    }
  }
  return rows;
}
function bucketize(bars2, values, low, high, buckets, weighted) {
  const len = bars2.length;
  const rows = Array.from({ length: buckets }, () => new Array(len).fill(0));
  const histogram = new Array(buckets).fill(0);
  const size = high > low ? (high - low) / buckets : 0;
  for (let i = 0; i < len; i++) {
    const v = values[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    const w = weighted ? bars2[i].volume : 1;
    histogram[idx] += w;
    for (let r = 0; r < buckets; r++) {
      const prev = i > 0 ? rows[r][i - 1] : 0;
      rows[r][i] = prev + (r === idx ? w : 0);
    }
  }
  let pocIndex = 0;
  for (let r = 1; r < buckets; r++) if (histogram[r] > histogram[pocIndex]) pocIndex = r;
  const poc = size > 0 ? low + (pocIndex + 0.5) * size : low;
  return { rows, histogram, bucketLow: low, bucketHigh: high, bucketSize: size, pocIndex, poc, count: len };
}
function vpRange(bars2, buckets = 24) {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars2) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars2.length) {
    low = 0;
    high = 0;
  }
  const closes = bars2.map((b) => b.close);
  const base = bucketize(bars2, closes, low, high, buckets, true);
  const amps = bars2.map((b) => b.close ? (b.high - b.low) / b.close * 100 : 0);
  const avgAmplitude2 = amps.length ? amps.reduce((a, c) => a + c, 0) / amps.length : 0;
  const maxAmplitude = amps.length ? Math.max(...amps) : 0;
  return { ...base, avgAmplitude: avgAmplitude2, maxAmplitude };
}
function pdRange(bars2, buckets = 24) {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars2) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars2.length) {
    low = 0;
    high = 0;
  }
  const closes = bars2.map((b) => b.close);
  const base = bucketize(bars2, closes, low, high, buckets, false);
  const size = base.bucketSize;
  const amountHistogram = new Array(buckets).fill(0);
  for (let i = 0; i < bars2.length; i++) {
    const v = closes[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    amountHistogram[idx] += bars2[i].close * bars2[i].volume;
  }
  return { ...base, amountHistogram };
}
function adRange(bars2, buckets = 24) {
  const amps = bars2.map((b) => b.high - b.low);
  const low = amps.length ? Math.min(...amps) : 0;
  const high = amps.length ? Math.max(...amps) : 0;
  const base = bucketize(bars2, amps, low, high, buckets, false);
  const size = base.bucketSize;
  const avgAmplitudePerBucket = new Array(buckets).fill(0);
  const sumAmp = new Array(buckets).fill(0);
  for (let i = 0; i < bars2.length; i++) {
    const v = amps[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    sumAmp[idx] += v;
  }
  for (let r = 0; r < buckets; r++) {
    avgAmplitudePerBucket[r] = base.histogram[r] > 0 ? sumAmp[r] / base.histogram[r] : 0;
  }
  return { ...base, avgAmplitudePerBucket };
}
var init_distribution = __esm({
  "src/indicators/distribution.ts"() {
    "use strict";
  }
});

// src/chan/merge.ts
function hasContainment(a, b) {
  const aContainsB = a.high >= b.high && a.low <= b.low;
  const bContainsA = b.high >= a.high && b.low <= a.low;
  return aContainsB || bContainsA;
}
function mergeBars(bars2) {
  const out = [];
  let cur = null;
  const create = (i, b) => {
    const prev = out.length ? out[out.length - 1] : null;
    let dir = "none";
    if (prev) {
      if (b.high > prev.high && b.low > prev.low) dir = "up";
      else if (b.high < prev.high && b.low < prev.low) dir = "down";
    }
    return {
      index: out.length,
      high: b.high,
      low: b.low,
      time: b.t,
      dir,
      startIndex: i,
      endIndex: i,
      highIndex: i,
      lowIndex: i
    };
  };
  for (let i = 0; i < bars2.length; i++) {
    const b = bars2[i];
    if (!cur) {
      cur = create(i, b);
      continue;
    }
    if (hasContainment(cur, b)) {
      if (cur.dir === "up") {
        if (b.high > cur.high) {
          cur.high = b.high;
          cur.highIndex = i;
        }
        if (b.low > cur.low) {
          cur.low = b.low;
          cur.lowIndex = i;
        }
      } else if (cur.dir === "down") {
        if (b.high < cur.high) {
          cur.high = b.high;
          cur.highIndex = i;
        }
        if (b.low < cur.low) {
          cur.low = b.low;
          cur.lowIndex = i;
        }
      } else {
        let up;
        if (b.high > cur.high) up = true;
        else if (b.high < cur.high) up = false;
        else up = b.low > cur.low;
        if (up) {
          cur.dir = "up";
          if (b.high > cur.high) {
            cur.high = b.high;
            cur.highIndex = i;
          }
          if (b.low > cur.low) {
            cur.low = b.low;
            cur.lowIndex = i;
          }
        } else {
          cur.dir = "down";
          if (b.high < cur.high) {
            cur.high = b.high;
            cur.highIndex = i;
          }
          if (b.low < cur.low) {
            cur.low = b.low;
            cur.lowIndex = i;
          }
        }
      }
      cur.endIndex = i;
    } else {
      cur.emitIndex = i;
      out.push(cur);
      cur = create(i, b);
    }
  }
  return out;
}
var init_merge = __esm({
  "src/chan/merge.ts"() {
    "use strict";
  }
});

// src/chan/fenxing.ts
function findFenxing(merged) {
  const out = [];
  const seen = [];
  for (let i = 2; i + 2 < merged.length; i++) {
    const isTop = merged[i].high > merged[i - 1].high && merged[i].high > merged[i - 2].high && merged[i].high >= merged[i + 1].high && merged[i].high >= merged[i + 2].high;
    const isBottom = merged[i].low < merged[i - 1].low && merged[i].low < merged[i - 2].low && merged[i].low <= merged[i + 1].low && merged[i].low <= merged[i + 2].low;
    if (!isTop && !isBottom) continue;
    let type;
    if (isTop && isBottom) {
      if (merged[i].dir === "up") type = "top";
      else if (merged[i].dir === "down") type = "bottom";
      else type = out.length && out[out.length - 1].type === "top" ? "bottom" : "top";
    } else {
      type = isTop ? "top" : "bottom";
    }
    const rawIndex = type === "top" ? merged[i].highIndex ?? merged[i].startIndex ?? i : merged[i].lowIndex ?? merged[i].startIndex ?? i;
    const price = type === "top" ? merged[i].high : merged[i].low;
    const confirmedAt = merged[i + 2].emitIndex ?? merged[i + 2].startIndex ?? i;
    const fx = { index: i, price, type, confirmedAt, rawIndex };
    if (out.length === 0) {
      out.push(fx);
      seen.push(confirmedAt);
      continue;
    }
    const prev = out[out.length - 1];
    if (fx.type === prev.type) {
      const anchor = out.length >= 2 ? out[out.length - 2] : null;
      const gapOk = anchor ? fx.index - anchor.index >= 4 : true;
      const moreExtreme = fx.type === "top" ? fx.price > prev.price : fx.price < prev.price;
      if (moreExtreme && gapOk) {
        fx.firstSeenAt = seen[out.length - 1];
        out[out.length - 1] = fx;
      }
    } else {
      if (fx.index - prev.index >= 4) {
        out.push(fx);
        seen.push(confirmedAt);
      }
    }
  }
  for (let k = 0; k < out.length; k++) {
    if (out[k].firstSeenAt === void 0) out[k].firstSeenAt = seen[k];
  }
  return out;
}
var init_fenxing = __esm({
  "src/chan/fenxing.ts"() {
    "use strict";
  }
});

// src/chan/bi.ts
function buildBis(fenxing, bars2) {
  const out = [];
  if (fenxing.length < 2) return out;
  const merged = mergeBars(bars2);
  const rawOf = (fx) => fx.rawIndex ?? fx.index;
  const priceOf = (fx) => fx.price;
  const extremeOk = (a, b) => {
    for (let k = a.index + 1; k < b.index; k++) {
      const m = merged[k];
      if (!m) continue;
      if (b.type === "top") {
        if (m.high > priceOf(b)) return false;
        if (m.low < priceOf(a)) return false;
      } else {
        if (m.low < priceOf(b)) return false;
        if (m.high > priceOf(a)) return false;
      }
    }
    return true;
  };
  let i = 0;
  while (i + 2 < fenxing.length) {
    const a = fenxing[i];
    const b = fenxing[i + 1];
    const lock = fenxing[i + 2];
    if (b.index - a.index < 4) {
      i += 1;
      continue;
    }
    if (!extremeOk(a, b)) {
      i += 1;
      continue;
    }
    const type = b.type === "top" ? "up" : "down";
    out.push({
      startIndex: rawOf(a),
      endIndex: rawOf(b),
      startPrice: priceOf(a),
      endPrice: priceOf(b),
      type,
      // 确认时刻 = 锁定该笔的分型位置被占位的时刻
      confirmedAt: lock.firstSeenAt ?? lock.confirmedAt
    });
    i += 1;
  }
  return out;
}
var init_bi = __esm({
  "src/chan/bi.ts"() {
    "use strict";
    init_merge();
  }
});

// src/chan/duanduan.ts
function buildDuanduans(bis, bars2) {
  const out = [];
  if (bis.length < 3) return out;
  let biStart = 0;
  while (biStart < bis.length) {
    const up = bis[biStart].type === "up";
    const elems = [];
    for (let i = biStart + 1; i < bis.length; i++) {
      if (bis[i].type === "down" === up) elems.push(i);
    }
    let center = -1;
    for (let k = 1; k + 1 < elems.length; k++) {
      const e12 = elems[k - 1], e22 = elems[k], e32 = elems[k + 1];
      const isTop = highOf(bis[e22]) > highOf(bis[e12]) && highOf(bis[e22]) > highOf(bis[e32]);
      const isBottom = lowOf(bis[e22]) < lowOf(bis[e12]) && lowOf(bis[e22]) < lowOf(bis[e32]);
      if (up ? isTop : isBottom) {
        center = k;
        break;
      }
    }
    if (center < 0) break;
    const e1 = elems[center - 1], e2 = elems[center], e3 = elems[center + 1];
    let confirmAt = Math.max(bis[e1].confirmedAt, bis[e2].confirmedAt, bis[e3].confirmedAt);
    const gap = up ? highOf(bis[e1]) < lowOf(bis[e3]) : lowOf(bis[e1]) > highOf(bis[e3]);
    if (gap) {
      let gapCenter = -1;
      for (let k = center + 1; k + 1 < elems.length; k++) {
        const f1 = elems[k - 1], f2 = elems[k], f3 = elems[k + 1];
        const isTop = highOf(bis[f2]) > highOf(bis[f1]) && highOf(bis[f2]) > highOf(bis[f3]);
        const isBottom = lowOf(bis[f2]) < lowOf(bis[f1]) && lowOf(bis[f2]) < lowOf(bis[f3]);
        if (up ? isBottom : isTop) {
          gapCenter = k;
          break;
        }
      }
      if (gapCenter < 0) break;
      confirmAt = Math.max(confirmAt, bis[elems[gapCenter - 1]].confirmedAt, bis[elems[gapCenter]].confirmedAt, bis[elems[gapCenter + 1]].confirmedAt);
    }
    const start = bis[biStart];
    const end = up ? { index: bis[e2].startIndex, price: bis[e2].startPrice } : { index: bis[e2].endIndex, price: bis[e2].endPrice };
    out.push({
      startIndex: start.startIndex,
      endIndex: end.index,
      startPrice: start.startPrice,
      endPrice: end.price,
      up,
      confirmedAt: confirmAt
    });
    biStart = e2;
    if (biStart >= bis.length) break;
  }
  return out;
}
var highOf, lowOf;
var init_duanduan = __esm({
  "src/chan/duanduan.ts"() {
    "use strict";
    highOf = (b) => Math.max(b.startPrice, b.endPrice);
    lowOf = (b) => Math.min(b.startPrice, b.endPrice);
  }
});

// src/chan/zhongshu.ts
function evaluate(bis, s) {
  if (s + 2 >= bis.length) return null;
  const zg = Math.min(rangeOf(bis[s]).high, rangeOf(bis[s + 1]).high, rangeOf(bis[s + 2]).high);
  const zd = Math.max(rangeOf(bis[s]).low, rangeOf(bis[s + 1]).low, rangeOf(bis[s + 2]).low);
  if (zd >= zg) return null;
  let endBi = s + 2;
  let j = s + 3;
  let ended = false;
  let exitBi = null;
  while (j < bis.length) {
    const r = rangeOf(bis[j]);
    if (overlap(r, zd, zg)) {
      endBi = j;
      j += 1;
      continue;
    }
    if (j + 1 < bis.length) {
      const r2 = rangeOf(bis[j + 1]);
      if (overlap(r2, zd, zg)) {
        endBi = j + 1;
        j += 2;
        continue;
      }
    }
    ended = true;
    exitBi = j;
    break;
  }
  return { s, endBi, zd, zg, nextStart: j, ended, exitBi, len: endBi - s + 1 };
}
function buildZhongshus(bis, bars2, version = "classic") {
  const out = [];
  if (bis.length < 3) return out;
  const smart = version === "smart";
  let i = 0;
  while (i + 2 < bis.length) {
    const best = evaluate(bis, i);
    if (!best) {
      i += 1;
      continue;
    }
    let zd = best.zd;
    let zg = best.zg;
    let confirmedAt;
    if (smart) {
      if (i + 3 >= bis.length) break;
      const r4 = rangeOf(bis[i + 3]);
      const nzg = Math.min(zg, r4.high);
      const nzd = Math.max(zd, r4.low);
      if (nzd < nzg) {
        zg = nzg;
        zd = nzd;
      }
      confirmedAt = bis[i + 3].confirmedAt;
    } else {
      confirmedAt = bis[best.s + 2].confirmedAt;
    }
    let level = 1;
    const prev = out[out.length - 1];
    if (prev && zd <= prev.zg && zg >= prev.zd) level = prev.level + 1;
    out.push({
      startIndex: bis[best.s].startIndex,
      endIndex: bis[best.endBi].endIndex,
      zd,
      zg,
      level,
      version: smart ? "smart" : "classic",
      // 成立确认时刻：形成中枢的那一笔被确认的那根 K 线（固定，不随后续行情变化）
      confirmedAt,
      // 终结时刻：离开中枢的那一笔被确认时；仍在延伸中为 null
      endedAt: best.ended && best.exitBi != null && best.exitBi < bis.length ? bis[best.exitBi].confirmedAt : null
    });
    const next = best.ended ? best.nextStart : bis.length;
    i = next > best.endBi + 1 ? next : best.endBi + 1;
    if (i + 2 >= bis.length) break;
  }
  return out;
}
var rangeOf, overlap;
var init_zhongshu = __esm({
  "src/chan/zhongshu.ts"() {
    "use strict";
    rangeOf = (b) => ({ low: Math.min(b.startPrice, b.endPrice), high: Math.max(b.startPrice, b.endPrice) });
    overlap = (r, zd, zg) => r.low <= zg && r.high >= zd;
  }
});

// src/chan/tradepoint.ts
function findTradePoints(zhongshus, bis, duanduans, bars2) {
  const out = [];
  if (!zhongshus.length || !bis.length) return out;
  for (const zs of zhongshus) {
    let firstBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex >= zs.startIndex) {
        firstBi = i;
        break;
      }
    }
    let lastBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex <= zs.endIndex) lastBi = i;
    }
    if (firstBi < 0 || lastBi < firstBi) continue;
    let exitIdx = -1;
    let exitUp = false;
    for (let i = lastBi + 1; i < bis.length; i++) {
      const b = bis[i];
      if (b.type === "up" && b.endPrice > zs.zg) {
        exitIdx = i;
        exitUp = true;
        break;
      }
      if (b.type === "down" && b.endPrice < zs.zd) {
        exitIdx = i;
        exitUp = false;
        break;
      }
    }
    if (exitIdx < 0) continue;
    const exit = bis[exitIdx];
    const exitAmp = Math.abs(exit.endPrice - exit.startPrice);
    let prevSame = null;
    for (let i = Math.min(lastBi, bis.length - 1); i >= 0; i--) {
      if (bis[i].type === exit.type) {
        prevSame = bis[i];
        break;
      }
    }
    const prevAmp = prevSame ? Math.abs(prevSame.endPrice - prevSame.startPrice) : 0;
    const divergence = prevAmp > 0 && exitAmp < prevAmp * DIVERGENCE_RATIO;
    if (exitUp) {
      let s1Price = null;
      if (divergence) {
        s1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: "S1", price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const pull = bis[exitIdx + 1];
      if (pull) {
        if (pull.endPrice > zs.zg) {
          out.push({ index: pull.endIndex, type: "B3", price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
        const rebound = bis[exitIdx + 2];
        if (rebound && s1Price !== null && rebound.endPrice < s1Price) {
          out.push({ index: rebound.endIndex, type: "S2", price: rebound.endPrice, confirmedAt: rebound.confirmedAt });
        }
      }
    } else {
      let b1Price = null;
      if (divergence) {
        b1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: "B1", price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const rally = bis[exitIdx + 1];
      if (rally) {
        if (rally.endPrice < zs.zd) {
          out.push({ index: rally.endIndex, type: "S3", price: rally.endPrice, confirmedAt: rally.confirmedAt });
        }
        const pull = bis[exitIdx + 2];
        if (pull && b1Price !== null && pull.endPrice > b1Price) {
          out.push({ index: pull.endIndex, type: "B2", price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
      }
    }
  }
  const order = { B1: 0, B2: 1, B3: 2, S1: 0, S2: 1, S3: 2 };
  out.sort((a, b) => a.index - b.index || order[a.type] - order[b.type]);
  return out;
}
var DIVERGENCE_RATIO;
var init_tradepoint = __esm({
  "src/chan/tradepoint.ts"() {
    "use strict";
    DIVERGENCE_RATIO = 0.9;
  }
});

// src/chan/tunnel.ts
function computeTunnel(bars2, bis) {
  const n = bars2.length;
  const upper = new Array(n).fill(null);
  const lower = new Array(n).fill(null);
  const direction = new Array(n).fill(null);
  let lastTop = null;
  let lastBottom = null;
  let lastDir = null;
  let biIdx = 0;
  for (let i = 0; i < n; i++) {
    while (biIdx < bis.length && bis[biIdx].confirmedAt <= i) {
      const b = bis[biIdx];
      if (b.type === "up") {
        lastTop = b.endPrice;
        lastDir = 1;
      } else {
        lastBottom = b.endPrice;
        lastDir = -1;
      }
      biIdx++;
    }
    upper[i] = lastTop;
    lower[i] = lastBottom;
    direction[i] = lastDir;
  }
  return { upper, lower, direction };
}
var init_tunnel = __esm({
  "src/chan/tunnel.ts"() {
    "use strict";
  }
});

// src/chan/index.ts
function runChan(bars2, opts) {
  const merged = mergeBars(bars2);
  const fenxing = findFenxing(merged);
  const bis = buildBis(fenxing, bars2);
  const duanduans = buildDuanduans(bis, bars2);
  const zhongshus = buildZhongshus(bis, bars2, opts?.zhongshuVersion ?? "classic");
  const tradePoints = findTradePoints(zhongshus, bis, duanduans, bars2);
  const tunnel = computeTunnel(bars2, bis);
  return { merged, fenxing, bis, duanduans, zhongshus, tradePoints, tunnel };
}
var init_chan = __esm({
  "src/chan/index.ts"() {
    "use strict";
    init_merge();
    init_fenxing();
    init_bi();
    init_duanduan();
    init_zhongshu();
    init_tradepoint();
    init_tunnel();
    init_merge();
    init_fenxing();
    init_bi();
    init_duanduan();
    init_zhongshu();
    init_tradepoint();
    init_tunnel();
  }
});

// src/indicators/registry.ts
function computeIndicator(id, bars2, params) {
  const spec = SPEC_MAP.get(id);
  if (!spec) throw new Error(`\u672A\u77E5\u6307\u6807\uFF1A${String(id)}`);
  const len = bars2.length;
  const p = { ...DEFAULT_PARAMS[id] ?? {}, ...params ?? {} };
  switch (id) {
    case "ma": {
      const periods = [p.n, p.n2, p.n3].filter((x) => x && x > 0);
      const src = closesOf(bars2);
      return { id, values: periods.map((n) => sma(src, n)) };
    }
    case "ema": {
      const periods = [p.n, p.n2].filter((x) => x && x > 0);
      const src = closesOf(bars2);
      return { id, values: periods.map((n) => ema(src, n)) };
    }
    case "macd": {
      const { dif, dea, hist } = macdOf(closesOf(bars2), p.fast, p.slow, p.signal);
      return { id, values: [dif, dea, hist] };
    }
    case "boll": {
      const { mid, upper, lower } = bollOf(closesOf(bars2), p.n, p.k);
      return { id, values: [mid, upper, lower] };
    }
    case "atr": {
      return { id, values: [atrOf(bars2, p.n)] };
    }
    case "rsi": {
      return { id, values: [rsiOf(closesOf(bars2), p.n)] };
    }
    case "kdj": {
      const { k, d, j } = kdjOf(bars2, p.n, p.m1, p.m2);
      return { id, values: [k, d, j] };
    }
    case "vol": {
      const v = volumesOf(bars2);
      return { id, values: [v, sma(v, p.fast), sma(v, p.slow)] };
    }
    case "supertrend": {
      const st = superTrend(bars2, p.period, p.mult);
      return { id, values: [st.upper, st.lower, st.direction], meta: { st_line: st.line } };
    }
    case "smartmoney": {
      const sm = smartMoney(bars2, p.ratioPeriod);
      return {
        id,
        values: [sm.flow, sm.cumulative, sm.direction],
        meta: {
          volume_ratio: sm.volumeRatio,
          cumulative_total: sm.cumulative.length ? sm.cumulative[sm.cumulative.length - 1] : 0
        }
      };
    }
    case "tunnel": {
      const chan = runChan(bars2);
      const t = computeTunnel(bars2, chan.bis);
      return { id, values: [t.upper, t.lower, t.direction], meta: { bis_count: chan.bis.length } };
    }
    case "chan_merge": {
      const merged = mergeBars(bars2);
      const high = nullRow(len);
      const low = nullRow(len);
      for (const m of merged) {
        const i = m.startIndex ?? m.index;
        if (i >= 0 && i < len) {
          high[i] = m.high;
          low[i] = m.low;
        }
      }
      return { id, values: [high, low], meta: { merged } };
    }
    case "chan_fenxing": {
      const merged = mergeBars(bars2);
      const fxs = findFenxing(merged);
      const top = nullRow(len);
      const bottom = nullRow(len);
      for (const f of fxs) {
        const i = f.rawIndex ?? f.index;
        if (i >= 0 && i < len) {
          if (f.type === "top") top[i] = f.price;
          else bottom[i] = f.price;
        }
      }
      return { id, values: [top, bottom], meta: { fenxing: fxs } };
    }
    case "chan_bi": {
      const chan = runChan(bars2);
      const up = nullRow(len);
      const down = nullRow(len);
      for (const b of chan.bis) {
        const row = b.type === "up" ? up : down;
        if (b.startIndex >= 0 && b.startIndex < len) row[b.startIndex] = b.startPrice;
        if (b.endIndex >= 0 && b.endIndex < len) row[b.endIndex] = b.endPrice;
      }
      return { id, values: [up, down], meta: { bis: chan.bis } };
    }
    case "chan_duanduan": {
      const chan = runChan(bars2);
      const up = nullRow(len);
      const down = nullRow(len);
      for (const d of chan.duanduans) {
        const row = d.up ? up : down;
        if (d.startIndex >= 0 && d.startIndex < len) row[d.startIndex] = d.startPrice;
        if (d.endIndex >= 0 && d.endIndex < len) row[d.endIndex] = d.endPrice;
      }
      return { id, values: [up, down], meta: { duanduans: chan.duanduans } };
    }
    case "chan_zhongshu": {
      const chan = runChan(bars2, { zhongshuVersion: p.smart >= 1 ? "smart" : "classic" });
      const zg = nullRow(len);
      const zd = nullRow(len);
      for (const z of chan.zhongshus) {
        for (let i = z.startIndex; i <= z.endIndex && i < len; i++) {
          if (i < 0) continue;
          zg[i] = z.zg;
          zd[i] = z.zd;
        }
      }
      return { id, values: [zg, zd], meta: { zhongshus: chan.zhongshus } };
    }
    case "vp_single": {
      const rows = vpSingle(bars2, p.buckets);
      return { id, values: rows, meta: { bucket_count: rows.length } };
    }
    case "vp_range": {
      const r = vpRange(bars2, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          poc: r.poc,
          poc_index: r.pocIndex,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize,
          avg_amplitude: r.avgAmplitude,
          max_amplitude: r.maxAmplitude
        }
      };
    }
    case "pd_range": {
      const r = pdRange(bars2, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          amount_histogram: r.amountHistogram,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize
        }
      };
    }
    case "ad_range": {
      const r = adRange(bars2, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          avg_amplitude_per_bucket: r.avgAmplitudePerBucket,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize
        }
      };
    }
    default:
      throw new Error(`\u672A\u77E5\u6307\u6807\uFF1A${String(id)}`);
  }
}
var INDICATORS, DEFAULT_PARAMS, SPEC_MAP, nullRow;
var init_registry = __esm({
  "src/indicators/registry.ts"() {
    "use strict";
    init_basic();
    init_advanced();
    init_distribution();
    init_chan();
    INDICATORS = [
      {
        id: "ma",
        name: "MA \u5747\u7EBF",
        pane: "main",
        draw: "line",
        warmup: 2,
        params: [
          { key: "n", label: "\u5468\u671F", default: 5, min: 2, max: 250, step: 1 },
          { key: "n2", label: "\u5468\u671F2", default: 10, min: 0, max: 250, step: 1 },
          { key: "n3", label: "\u5468\u671F3", default: 20, min: 0, max: 250, step: 1 }
        ]
      },
      {
        id: "ema",
        name: "EMA \u6307\u6570\u5747\u7EBF",
        pane: "main",
        draw: "line",
        warmup: 1,
        params: [
          { key: "n", label: "\u5468\u671F", default: 12, min: 2, max: 250, step: 1 },
          { key: "n2", label: "\u5468\u671F2", default: 26, min: 0, max: 250, step: 1 }
        ]
      },
      {
        id: "macd",
        name: "MACD",
        pane: "sub",
        draw: "custom",
        custom: "macd",
        warmup: 26,
        params: [
          { key: "fast", label: "\u5FEB\u7EBF", default: 12, min: 2, max: 100, step: 1 },
          { key: "slow", label: "\u6162\u7EBF", default: 26, min: 3, max: 200, step: 1 },
          { key: "signal", label: "\u4FE1\u53F7", default: 9, min: 2, max: 100, step: 1 }
        ]
      },
      {
        id: "boll",
        name: "BOLL \u5E03\u6797\u5E26",
        pane: "main",
        draw: "band",
        warmup: 20,
        params: [
          { key: "n", label: "\u5468\u671F", default: 20, min: 5, max: 250, step: 1 },
          { key: "k", label: "\u500D\u6570", default: 2, min: 0.5, max: 5, step: 0.1 }
        ]
      },
      {
        id: "atr",
        name: "ATR \u771F\u5B9E\u6CE2\u5E45",
        pane: "main",
        draw: "line",
        warmup: 14,
        params: [{ key: "n", label: "\u5468\u671F", default: 14, min: 2, max: 250, step: 1 }]
      },
      {
        id: "rsi",
        name: "RSI \u76F8\u5BF9\u5F3A\u5F31",
        pane: "sub",
        draw: "line",
        warmup: 15,
        params: [{ key: "n", label: "\u5468\u671F", default: 14, min: 2, max: 250, step: 1 }]
      },
      {
        id: "kdj",
        name: "KDJ \u968F\u673A\u6307\u6807",
        pane: "sub",
        draw: "line",
        warmup: 9,
        params: [
          { key: "n", label: "RSV", default: 9, min: 2, max: 250, step: 1 },
          { key: "m1", label: "K \u5E73\u6ED1", default: 3, min: 1, max: 100, step: 1 },
          { key: "m2", label: "D \u5E73\u6ED1", default: 3, min: 1, max: 100, step: 1 }
        ]
      },
      {
        id: "vol",
        name: "VOL \u6210\u4EA4\u91CF",
        pane: "sub",
        draw: "histogram",
        warmup: 10,
        params: [
          { key: "fast", label: "\u5747\u91CF\u5FEB\u7EBF", default: 5, min: 1, max: 250, step: 1 },
          { key: "slow", label: "\u5747\u91CF\u6162\u7EBF", default: 10, min: 1, max: 250, step: 1 }
        ]
      },
      {
        id: "supertrend",
        name: "\u8D85\u7EA7\u8D8B\u52BF",
        pane: "main",
        draw: "step",
        warmup: 10,
        params: [
          { key: "period", label: "ATR \u5468\u671F", default: 10, min: 2, max: 250, step: 1 },
          { key: "mult", label: "\u500D\u6570", default: 3, min: 0.5, max: 10, step: 0.1 }
        ]
      },
      {
        id: "smartmoney",
        name: "\u806A\u660E\u94B1",
        pane: "sub",
        draw: "area",
        warmup: 20,
        params: [{ key: "ratioPeriod", label: "\u91CF\u6BD4\u5468\u671F", default: 20, min: 2, max: 250, step: 1 }]
      },
      {
        id: "tunnel",
        name: "\u591A\u7A7A\u96A7\u9053",
        pane: "main",
        draw: "step",
        warmup: 5,
        custom: "tunnel",
        params: []
      },
      {
        id: "chan_merge",
        name: "\u7F20\u8BBA\xB7\u5305\u542B\u5904\u7406",
        pane: "main",
        draw: "custom",
        custom: "chan_merge",
        warmup: 2,
        params: []
      },
      {
        id: "chan_fenxing",
        name: "\u7F20\u8BBA\xB7\u5206\u578B",
        pane: "main",
        draw: "custom",
        custom: "chan_fenxing",
        warmup: 5,
        params: []
      },
      {
        id: "chan_bi",
        name: "\u7F20\u8BBA\xB7\u7B14",
        pane: "main",
        draw: "custom",
        custom: "chan_bi",
        warmup: 5,
        params: []
      },
      {
        id: "chan_duanduan",
        name: "\u7F20\u8BBA\xB7\u7EBF\u6BB5",
        pane: "main",
        draw: "custom",
        custom: "chan_duanduan",
        warmup: 9,
        params: []
      },
      {
        id: "chan_zhongshu",
        name: "\u7F20\u8BBA\xB7\u4E2D\u67A2",
        pane: "main",
        draw: "custom",
        custom: "chan_zhongshu",
        warmup: 9,
        params: [{ key: "smart", label: "\u667A\u80FD\u7248\u4E2D\u67A2", default: 0, min: 0, max: 1, step: 1 }]
      },
      {
        id: "vp_single",
        name: "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u5355\u6839K\uFF09",
        pane: "sub",
        draw: "custom",
        custom: "vp_single",
        warmup: 1,
        params: [{ key: "buckets", label: "\u6876\u6570", default: 20, min: 5, max: 100, step: 1 }]
      },
      {
        id: "vp_range",
        name: "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u533A\u95F4\uFF09",
        pane: "sub",
        draw: "custom",
        custom: "vp_range",
        warmup: 1,
        params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
      },
      {
        id: "pd_range",
        name: "\u4EF7\u683C\u5206\u5E03",
        pane: "sub",
        draw: "custom",
        custom: "pd_range",
        warmup: 1,
        params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
      },
      {
        id: "ad_range",
        name: "\u632F\u5E45\u5206\u5E03",
        pane: "sub",
        draw: "custom",
        custom: "ad_range",
        warmup: 1,
        params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
      }
    ];
    DEFAULT_PARAMS = {
      ma: { n: 5, n2: 10, n3: 20 },
      ema: { n: 12, n2: 26 },
      macd: { fast: 12, slow: 26, signal: 9 },
      boll: { n: 20, k: 2 },
      atr: { n: 14 },
      rsi: { n: 14 },
      kdj: { n: 9, m1: 3, m2: 3 },
      vol: { fast: 5, slow: 10 },
      supertrend: { period: 10, mult: 3 },
      smartmoney: { ratioPeriod: 20 },
      tunnel: {},
      chan_merge: {},
      chan_fenxing: {},
      chan_bi: {},
      chan_duanduan: {},
      chan_zhongshu: { smart: 0 },
      vp_single: { buckets: 20 },
      vp_range: { buckets: 24 },
      pd_range: { buckets: 24 },
      ad_range: { buckets: 24 }
    };
    SPEC_MAP = new Map(INDICATORS.map((s) => [s.id, s]));
    nullRow = (len) => new Array(len).fill(null);
  }
});

// src/core/rrgTerms.ts
function termRows() {
  return [
    { k: "RS-Ratio\uFF08\u76F8\u5BF9\u5F3A\u5F31\u6BD4\uFF09", v: RS_RATIO_HINT },
    { k: "RS-Momentum\uFF08\u76F8\u5BF9\u52A8\u91CF\uFF09", v: RS_MOMENTUM_HINT },
    { k: "\u8C61\u9650 \xB7 \u9886\u5148", v: `${QUAD_MEANING.leading.rule} \u2014\u2014 ${QUAD_MEANING.leading.brief}` },
    { k: "\u8C61\u9650 \xB7 \u6539\u5584", v: `${QUAD_MEANING.improving.rule} \u2014\u2014 ${QUAD_MEANING.improving.brief}` },
    { k: "\u8C61\u9650 \xB7 \u8870\u9000", v: `${QUAD_MEANING.weakening.rule} \u2014\u2014 ${QUAD_MEANING.weakening.brief}` },
    { k: "\u8C61\u9650 \xB7 \u6EDE\u540E", v: `${QUAD_MEANING.lagging.rule} \u2014\u2014 ${QUAD_MEANING.lagging.brief}` }
  ];
}
var RS_RATIO_CN, RS_MOMENTUM_CN, RS_RATIO_HINT, RS_MOMENTUM_HINT, QUAD_MEANING;
var init_rrgTerms = __esm({
  "src/core/rrgTerms.ts"() {
    "use strict";
    RS_RATIO_CN = "\u76F8\u5BF9\u5F3A\u5F31\u6BD4";
    RS_MOMENTUM_CN = "\u76F8\u5BF9\u52A8\u91CF";
    RS_RATIO_HINT = `RS-Ratio\uFF08${RS_RATIO_CN}\uFF09\uFF1A\u6807\u7684\u76F8\u5BF9\u57FA\u51C6\u7684\u5F3A\u5F31\uFF0C\u57FA\u51C6 = 100\u3002\u5927\u4E8E 100 \u8868\u793A\u76F8\u5BF9\u57FA\u51C6\u8D70\u5F3A\uFF0C\u5C0F\u4E8E 100 \u8868\u793A\u76F8\u5BF9\u8D70\u5F31\u3002`;
    RS_MOMENTUM_HINT = `RS-Momentum\uFF08${RS_MOMENTUM_CN}\uFF09\uFF1A\u8FD1\u671F\u76F8\u5BF9\u5F3A\u5F31\u7684\u53D8\u5316\u901F\u5EA6\uFF0C\u57FA\u51C6 = 100\u3002\u5927\u4E8E 100 \u8868\u793A\u8FD1\u671F\u5728\u52A0\u901F\u8DD1\u8D62\u57FA\u51C6\uFF0C\u5C0F\u4E8E 100 \u8868\u793A\u52A8\u91CF\u8F6C\u5F31\u3002\uFF08\u91CF\u7EB2\u4E0E\u300C\u76F8\u5BF9\u8F6E\u52A8\u300D\u9875\u4E00\u81F4\uFF1A100 \xB1 3\u03C3\u3002\uFF09`;
    QUAD_MEANING = {
      leading: {
        name: "\u9886\u5148",
        rule: "RS-Ratio \u2265 100 \u4E14 RS-Momentum \u2265 100",
        brief: "\u76F8\u5BF9\u5F3A\u5EA6\u4E0E\u76F8\u5BF9\u52A8\u91CF\u90FD\u5728\u57FA\u51C6\u4E4B\u4E0A \u2014\u2014 \u8D70\u52BF\u6700\u5F3A\u7684\u4E00\u8C61\u9650\u3002"
      },
      improving: {
        name: "\u6539\u5584",
        rule: "RS-Ratio < 100 \u4E14 RS-Momentum \u2265 100",
        brief: "\u5F3A\u5EA6\u8FD8\u6CA1\u56DE\u5230\u57FA\u51C6\u4E4B\u4E0A\uFF0C\u4F46\u52A8\u91CF\u5DF2\u7ECF\u8F6C\u6B63 \u2014\u2014 \u6B63\u5728\u6539\u5584\u3002"
      },
      weakening: {
        name: "\u8870\u9000",
        rule: "RS-Ratio \u2265 100 \u4E14 RS-Momentum < 100",
        brief: "\u5F3A\u5EA6\u4ECD\u5728\u57FA\u51C6\u4E4B\u4E0A\uFF0C\u4F46\u52A8\u91CF\u5DF2\u7ECF\u8F6C\u5F31 \u2014\u2014 \u6DA8\u52BF\u5728\u8870\u7AED\u3002"
      },
      lagging: {
        name: "\u6EDE\u540E",
        rule: "RS-Ratio < 100 \u4E14 RS-Momentum < 100",
        brief: "\u5F3A\u5EA6\u4E0E\u52A8\u91CF\u90FD\u5728\u57FA\u51C6\u4E4B\u4E0B \u2014\u2014 \u6700\u5F31\u7684\u4E00\u8C61\u9650\u3002"
      }
    };
  }
});

// src/market/rrg.ts
var rrg_exports = {};
__export(rrg_exports, {
  RRG_MAX_FRAME_MS: () => RRG_MAX_FRAME_MS,
  RRG_MIN_FRAME_MS: () => RRG_MIN_FRAME_MS,
  RRG_QUAD_COLOR: () => RRG_QUAD_COLOR,
  RRG_QUAD_LABEL: () => RRG_QUAD_LABEL,
  RRG_SPEED_STEPS: () => RRG_SPEED_STEPS,
  RRG_TRAIL_DAYS: () => RRG_TRAIL_DAYS,
  RRG_TRAIL_SEGMENTS: () => RRG_TRAIL_SEGMENTS,
  alignRrgAxes: () => alignRrgAxes,
  catmullRom: () => catmullRom,
  computeRrg: () => computeRrg,
  computeRsFromPrices: () => computeRsFromPrices,
  rankFrames: () => rankFrames,
  rrgAxis: () => rrgAxis,
  rrgBubbleAlpha: () => rrgBubbleAlpha,
  rrgBubbleRadius: () => rrgBubbleRadius,
  rrgFrameAt: () => rrgFrameAt,
  rrgFrameStepMs: () => rrgFrameStepMs,
  rrgHeadRadius: () => rrgHeadRadius,
  rrgHeadStrokeWidth: () => rrgHeadStrokeWidth,
  rrgQuadrant: () => rrgQuadrant,
  rrgTailWindow: () => rrgTailWindow,
  rrgTrailSegments: () => rrgTrailSegments
});
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function sigmoid(z) {
  return 1 / (1 + Math.exp(-1.5 * z));
}
function zscore(values) {
  const n = values.length;
  if (n === 0) return [];
  let sum = 0;
  for (const v of values) sum += isFinite(v) ? v : 0;
  const mean = sum / n;
  let varSum = 0;
  for (const v of values) {
    const d = (isFinite(v) ? v : 0) - mean;
    varSum += d * d;
  }
  const sd = Math.sqrt(varSum / n);
  if (!(sd > 0)) return values.map(() => 0);
  return values.map((v) => ((isFinite(v) ? v : 0) - mean) / sd);
}
function rrgQuadrant(ratio, mom) {
  if (ratio >= 100) return mom >= 100 ? "leading" : "weakening";
  return mom >= 100 ? "improving" : "lagging";
}
function crPoint(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
  const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
  return [x, y];
}
function catmullRom(points) {
  const n = points.length;
  if (n === 0) return [];
  if (n === 1) return [[points[0][0], points[0][1]]];
  const p = [
    [points[0][0], points[0][1]],
    ...points.map((q) => [q[0], q[1]]),
    [points[n - 1][0], points[n - 1][1]]
  ];
  const out = [];
  const segs = n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = p[i];
    const p1 = p[i + 1];
    const p2 = p[i + 2];
    const p3 = p[i + 3];
    const isLast = i === segs - 1;
    const uStep = isLast ? 1 / 9 * (9 / 8) : 1 / 9;
    for (let j = 0; j < 9; j++) {
      out.push(crPoint(p0, p1, p2, p3, j * uStep));
    }
  }
  return out;
}
function cumulativeGain(s, frame2) {
  const pct2 = s.pct;
  if (!pct2 || !pct2.length) return 0;
  let e = 1;
  const last = Math.min(frame2, pct2.length - 1);
  for (let p = 0; p <= last; p++) {
    const v = pct2[p];
    if (!isFinite(v)) continue;
    e *= 1 + v / 100;
  }
  return (e - 1) * 100;
}
function amountWeighted(s, frame2) {
  const pct2 = s.pct;
  const amt = s.amt;
  const last = pct2 ? Math.min(frame2, pct2.length - 1) : frame2;
  const useAmt = !!amt && amt.length > 0;
  let num3 = 0;
  let den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame2 - p) / RANK_DECAY);
    const pv = pct2 && p < pct2.length && isFinite(pct2[p]) ? pct2[p] : 0;
    if (useAmt) {
      const a = p < amt.length && isFinite(amt[p]) ? amt[p] : 0;
      num3 += pv * a * w;
      den += a * w;
    } else {
      num3 += pv * w;
      den += w;
    }
  }
  if (den > 0) return num3 / den;
  num3 = 0;
  den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame2 - p) / RANK_DECAY);
    const pv = pct2 && p < pct2.length && isFinite(pct2[p]) ? pct2[p] : 0;
    num3 += pv * w;
    den += w;
  }
  return den > 0 ? num3 / den : 0;
}
function avgAmplitude(s, frame2) {
  const start = Math.max(0, frame2 - RANK_AMP_WINDOW + 1);
  const pick = (arr) => {
    if (!arr || !arr.length) return [];
    const out = [];
    for (let p = start; p <= frame2; p++) {
      if (p < arr.length && isFinite(arr[p])) out.push(arr[p]);
    }
    return out;
  };
  let vals = pick(s.amplitude);
  if (!vals.length && s.pct) {
    vals = [];
    for (let p = start; p <= frame2; p++) {
      if (p < s.pct.length && isFinite(s.pct[p])) vals.push(Math.abs(s.pct[p]));
    }
  }
  if (!vals.length) vals = pick(s.vol);
  if (!vals.length) return 0;
  let sum = 0;
  for (const v of vals) sum += v;
  return sum / vals.length;
}
function rankFrames(series, frames, mode) {
  const out = [];
  const total = Math.max(0, Math.floor(frames));
  for (let f = 0; f < total; f++) {
    const eRaw = [];
    const xRaw = [];
    const aRaw = [];
    for (const s of series) {
      eRaw.push(cumulativeGain(s, f));
      xRaw.push(amountWeighted(s, f));
      aRaw.push(avgAmplitude(s, f));
    }
    const zE = zscore(eRaw);
    const zx = zscore(xRaw);
    const zA = zscore(aRaw);
    const row = [];
    for (let i = 0; i < series.length; i++) {
      let score;
      switch (mode) {
        case "uniform":
          score = 0.5;
          break;
        case "pctChg":
          score = sigmoid(zE[i]);
          break;
        case "amplitude":
          score = sigmoid(zA[i]);
          break;
        case "amount":
          score = sigmoid(zx[i]);
          break;
        case "composite":
        default:
          score = 0.4 * zE[i] + 0.3 * sigmoid(zE[i]) + 0.3 * zx[i];
          break;
      }
      row.push(clamp(Math.round(1 + 11 * score), 1, 12));
    }
    out.push(row);
  }
  return out;
}
function stats(values) {
  let n = 0;
  let sum = 0;
  for (const v of values) {
    if (!isFinite(v)) continue;
    n++;
    sum += v;
  }
  if (!n) return { mean: 100, sd: 0 };
  const mean = sum / n;
  let acc = 0;
  for (const v of values) {
    if (!isFinite(v)) continue;
    acc += (v - mean) * (v - mean);
  }
  return { mean, sd: n > 1 ? Math.sqrt(acc / n) : 0 };
}
function alignRrgAxes(series, opt = {}) {
  const k = opt.k ?? 3;
  const clip = opt.clip ?? 3;
  const allR = [];
  const allM = [];
  for (const s of series) {
    for (const v of s.r) if (isFinite(v)) allR.push(v);
    for (const v of s.m) if (isFinite(v)) allM.push(v);
  }
  const sr = stats(allR);
  const sm = stats(allM);
  const map = (v, mean, sd) => {
    if (!isFinite(v)) return v;
    if (!(sd > 0)) return v;
    let z = (v - mean) / sd;
    if (z > clip) z = clip;
    else if (z < -clip) z = -clip;
    return 100 + k * z;
  };
  return series.map((s) => ({
    ...s,
    r: s.r.map((v) => map(v, sr.mean, sr.sd)),
    m: s.m.map((v) => map(v, sm.mean, sm.sd))
  }));
}
function rrgAxis(chartW, bodyH, rMin, rMax, mMin, mMax) {
  const w = chartW > 0 ? chartW : 1;
  const h = bodyH > 0 ? bodyH : 1;
  let g = Math.max(Math.abs(rMax - 100), Math.abs(rMin - 100), 0.5);
  let o = Math.max(Math.abs(mMax - 100), Math.abs(mMin - 100), 0.5);
  const i = w / h;
  if (g / o < i) g = o * i;
  else o = g / i;
  g *= 1.1;
  o *= 1.1;
  const x = (v) => (v - (100 - g)) * (w / (2 * g));
  const y = (v) => h - (v - (100 - o)) * (h / (2 * o));
  return { rMin, rMax, mMin, mMax, g, o, cx: x(100), cy: y(100), chartW: w, bodyH: h, x, y };
}
function computeRrg(series, mode, chartW, bodyH) {
  let rMin = Infinity;
  let rMax = -Infinity;
  let mMin = Infinity;
  let mMax = -Infinity;
  let frames = 0;
  for (const s of series) {
    const len = Math.min(s.r.length, s.m.length);
    if (len > frames) frames = len;
    for (let i = 0; i < s.r.length; i++) {
      const v = s.r[i];
      if (!isFinite(v)) continue;
      if (v < rMin) rMin = v;
      if (v > rMax) rMax = v;
    }
    for (let i = 0; i < s.m.length; i++) {
      const v = s.m[i];
      if (!isFinite(v)) continue;
      if (v < mMin) mMin = v;
      if (v > mMax) mMax = v;
    }
  }
  if (!isFinite(rMin)) {
    rMin = 100;
    rMax = 100;
  }
  if (!isFinite(mMin)) {
    mMin = 100;
    mMax = 100;
  }
  const axis = rrgAxis(chartW, bodyH, rMin, rMax, mMin, mMax);
  const perframe = rankFrames(series, frames, mode);
  const trails = [];
  for (const s of series) {
    const raw = [];
    const len = Math.min(s.r.length, s.m.length);
    for (let i = 0; i < len; i++) {
      const rv = s.r[i];
      const mv = s.m[i];
      if (!isFinite(rv) || !isFinite(mv)) continue;
      raw.push([axis.x(rv), axis.y(mv)]);
    }
    const smooth = catmullRom(raw);
    let quad = "leading";
    for (let i = len - 1; i >= 0; i--) {
      if (isFinite(s.r[i]) && isFinite(s.m[i])) {
        quad = rrgQuadrant(s.r[i], s.m[i]);
        break;
      }
    }
    trails.push({ code: s.code, name: s.name, raw, smooth, quad });
  }
  return {
    rMin: axis.rMin,
    rMax: axis.rMax,
    mMin: axis.mMin,
    mMax: axis.mMax,
    g: axis.g,
    o: axis.o,
    cx: axis.cx,
    cy: axis.cy,
    frames,
    trails,
    perframe,
    chartW: axis.chartW,
    bodyH: axis.bodyH
  };
}
function rrgFrameAt(model, m) {
  const n = model.frames;
  if (!Number.isFinite(n) || n <= 1) return 0;
  const p = clamp(isFinite(m) ? m : 0, 0, 1);
  return clamp(Math.round(p * (n - 1)), 0, n - 1);
}
function rrgFrameStepMs(frames, speed) {
  const n = isFinite(frames) && frames > 1 ? frames : 1;
  const sp = speed > 0 ? speed : 1;
  return Math.round(clamp(RRG_PLAYBACK_TOTAL_MS / n / sp, RRG_MIN_FRAME_MS, RRG_MAX_FRAME_MS));
}
function rrgTailWindow(model, seriesIndex, frameIndex, days) {
  const trail = model.trails[seriesIndex];
  const frames = Math.max(1, model.frames);
  const d = Math.max(1, Math.min(frames, Math.floor(days ?? frames)));
  const lt = Math.max(0, Math.min(1, d / frames));
  const frame2 = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));
  const smooth = trail?.smooth ?? [];
  const raw = trail?.raw ?? [];
  const e = Math.max(0, smooth.length - 1);
  const head = Math.min(e, Math.max(0, frame2 * 9));
  const start = Math.floor(Math.max(0, Math.min(e, head - e * lt)));
  const rawE = Math.max(0, raw.length - 1);
  const cRaw = Math.min(rawE, Math.max(0, Math.min(raw.length, frame2 + 1) - 1));
  const tailLen = Math.max(1, Math.min(rawE, Math.round(rawE * lt)));
  const rawStart = Math.max(0, Math.min(rawE, cRaw - tailLen));
  return { smoothStart: start, smoothEnd: head, rawStart, rawEnd: cRaw };
}
function rrgTrailSegments(model, seriesIndex, frameIndex, days) {
  const trail = model.trails[seriesIndex];
  const out = [];
  if (!trail || !trail.smooth.length) return out;
  const frame2 = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));
  const win = rrgTailWindow(model, seriesIndex, frame2, days);
  const smooth = trail.smooth;
  const head = win.smoothEnd;
  const start = win.smoothStart;
  const span = head - start;
  if (span <= 0) return out;
  const weight = model.perframe[frame2] && model.perframe[frame2][seriesIndex] ? model.perframe[frame2][seriesIndex] : 1;
  const segCount = RRG_TRAIL_SEGMENTS;
  const per = span / segCount;
  for (let k = 0; k < segCount; k++) {
    const from = start + Math.floor(k * per);
    const to = Math.min(head, start + Math.floor((k + 1) * per));
    if (to <= from || from >= smooth.length) continue;
    out.push({
      k,
      alpha: (50 + 205 * k / 7) / 255,
      width: clamp((1 + 2 * k / 7) * (weight / 3), 0.5, 20),
      points: smooth.slice(from, to + 1)
    });
  }
  return out;
}
function rrgBubbleRadius(weight, headRatio) {
  const w = isFinite(weight) ? weight : 1;
  const h = clamp(isFinite(headRatio) ? headRatio : 0, 0, 1);
  return clamp(w * (0.35 + 0.2 * h), 1.5, 12);
}
function rrgBubbleAlpha(headRatio) {
  const h = clamp(isFinite(headRatio) ? headRatio : 0, 0, 1);
  return (40 + 215 * h) / 255;
}
function rrgHeadRadius(weight) {
  const w = isFinite(weight) ? weight : 1;
  return clamp(clamp(w, 1, 16) * 0.8, 3, 16);
}
function rrgHeadStrokeWidth(headRadius) {
  const l = isFinite(headRadius) ? headRadius : 0;
  return clamp(l * 0.22, 1, 2.5);
}
function computeRsFromPrices(stockBars, benchmarkBars) {
  const n = stockBars ? stockBars.length : 0;
  const r = new Array(n).fill(NaN);
  const m = new Array(n).fill(NaN);
  if (!n || !benchmarkBars || !benchmarkBars.length) return { r, m };
  const bench = benchmarkBars.filter((b) => b && isFinite(b.close) && b.close > 0 && isFinite(b.t)).slice().sort((a, b) => a.t - b.t);
  if (!bench.length) return { r, m };
  const idx = new Array(n).fill(-1);
  let cursor = 0;
  for (let i = 0; i < n; i++) {
    const b = stockBars[i];
    if (!b || !isFinite(b.t)) continue;
    while (cursor + 1 < bench.length && bench[cursor + 1].t <= b.t) cursor++;
    if (bench[cursor].t <= b.t) idx[i] = cursor;
  }
  const rel = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (idx[i] < 0) continue;
    const sc = stockBars[i].close;
    const bc = bench[idx[i]].close;
    if (!isFinite(sc) || sc <= 0 || !isFinite(bc) || bc <= 0) continue;
    rel[i] = sc / bc;
  }
  const base = rel.find((v) => isFinite(v));
  if (base === void 0 || !isFinite(base) || base === 0) return { r, m };
  const diff = new Array(n).fill(NaN);
  let prev = NaN;
  const diffs = [];
  for (let i = 0; i < n; i++) {
    if (!isFinite(rel[i])) {
      prev = NaN;
      continue;
    }
    if (isFinite(prev)) {
      diff[i] = rel[i] - prev;
      diffs.push(diff[i]);
    }
    prev = rel[i];
  }
  const meanDiff = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
  let absSum = 0;
  for (const d of diffs) absSum += Math.abs(d - meanDiff);
  const scale = diffs.length ? absSum / diffs.length : 0;
  for (let i = 0; i < n; i++) {
    if (!isFinite(rel[i])) continue;
    r[i] = 100 * rel[i] / base;
    if (!isFinite(diff[i])) {
      m[i] = 100;
      continue;
    }
    const dev = diff[i] - meanDiff;
    m[i] = scale > 0 ? 100 + 100 * dev / scale : 100;
  }
  return { r, m };
}
var RRG_QUAD_LABEL, RRG_QUAD_COLOR, RRG_SPEED_STEPS, RRG_TRAIL_SEGMENTS, RANK_DECAY, RANK_AMP_WINDOW, RRG_PLAYBACK_TOTAL_MS, RRG_MIN_FRAME_MS, RRG_MAX_FRAME_MS, RRG_TRAIL_DAYS;
var init_rrg = __esm({
  "src/market/rrg.ts"() {
    "use strict";
    RRG_QUAD_LABEL = {
      leading: "\u9886\u5148",
      improving: "\u6539\u5584",
      lagging: "\u6EDE\u540E",
      weakening: "\u8870\u9000"
    };
    RRG_QUAD_COLOR = {
      leading: [255, 0, 0],
      improving: [0, 255, 0],
      lagging: [204, 51, 255],
      weakening: [51, 153, 255]
    };
    RRG_SPEED_STEPS = [0.5, 1, 2, 4];
    RRG_TRAIL_SEGMENTS = 8;
    RANK_DECAY = 5;
    RANK_AMP_WINDOW = 5;
    RRG_PLAYBACK_TOTAL_MS = 16e3;
    RRG_MIN_FRAME_MS = 40;
    RRG_MAX_FRAME_MS = 3e3;
    RRG_TRAIL_DAYS = 5;
  }
});

// src/core/nav.ts
function shell() {
  const g = window.__thl;
  return g?.shell;
}
function goPage(pageId, params) {
  shell()?.go(pageId, params);
}
function openStock(secid, crumbs = []) {
  if (!secid) return Promise.resolve();
  goPage("stock", crumbs.length ? { secid, crumbs } : { secid });
  return Promise.resolve();
}
var init_nav = __esm({
  "src/core/nav.ts"() {
    "use strict";
  }
});

// src/ui/crumbs.ts
function renderCrumbs(crumbs) {
  if (!Array.isArray(crumbs) || crumbs.length === 0) return null;
  const wrap = el("div", { class: "crumbs", "aria-label": "\u8FD4\u56DE\u8DEF\u5F84" });
  crumbs.forEach((crumb, index) => {
    if (index > 0) wrap.append(el("span", { class: "crumbs__sep", "aria-hidden": "true" }, ["\u203A"]));
    const isLast = index === crumbs.length - 1;
    if (isLast || !crumb.pageId) {
      wrap.append(el("span", { class: "crumbs__cur", title: crumb.label }, [crumb.label]));
      return;
    }
    const target = crumb;
    wrap.append(
      el("button", {
        class: "crumbs__link",
        type: "button",
        title: `\u8FD4\u56DE ${target.label}`,
        onclick: () => {
          goPage(target.pageId, target.params);
        }
      }, [target.label])
    );
  });
  return wrap;
}
var init_crumbs = __esm({
  "src/ui/crumbs.ts"() {
    "use strict";
    init_store();
    init_nav();
  }
});

// src/pages/deepthink.ts
var deepthink_exports = {};
__export(deepthink_exports, {
  render: () => render
});
function dtStockUrl(secid) {
  const [market, code] = String(secid).split(".");
  const prefix = market === "1" ? "sh" : market === "0" ? "sz" : market === "90" ? "bj" : "";
  if (!prefix || !code) return "/dt/";
  return `/dt/#/stock/${prefix}${code}?from=research`;
}
async function render(host, params = {}) {
  const secid = typeof params.secid === "string" ? params.secid : "";
  const crumbs = Array.isArray(params.crumbs) ? params.crumbs : [];
  const status = el("span", { class: "page__sub num" }, ["\u68C0\u6D4B\u5F15\u64CE\u2026"]);
  const frame2 = el("iframe", {
    class: "dt-frame",
    title: "\u6DF1\u5EA6\u5206\u6790\uFF08deepthinkcomp_stock\uFF09",
    src: secid ? dtStockUrl(secid) : "/dt/"
  });
  function reload() {
    try {
      frame2.contentWindow?.location.reload();
    } catch {
    }
  }
  function openStandalone() {
    window.open("/dt/", "_blank", "noopener");
  }
  const crumbNode = renderCrumbs(crumbs);
  const left = el("div", { class: "dt-bar__left" }, [
    ...crumbNode ? [crumbNode] : [],
    el("div", { class: "dt-bar__title" }, [
      el("span", { class: "dt-bar__dot" }),
      el("span", {}, ["\u6DF1\u5EA6\u5206\u6790 \xB7 DeepThinkCompStock"]),
      status
    ])
  ]);
  const bar = el("div", { class: "dt-bar" }, [
    left,
    el("div", { class: "dt-bar__tools" }, [
      el("button", { class: "btn btn--sm", title: "\u5237\u65B0", onclick: reload }, ["\u21BB \u5237\u65B0"]),
      el("button", { class: "btn btn--sm", title: "\u65B0\u7A97\u53E3\u6253\u5F00", onclick: openStandalone }, ["\u2197 \u72EC\u7ACB\u7A97\u53E3"])
    ])
  ]);
  host.classList.add("page--flush");
  host.append(bar, frame2);
  try {
    const s = await api.getDtEngine();
    status.textContent = s.ready ? `\u5F15\u64CE\u5728\u7EBF \xB7 \u5185\u90E8\u7AEF\u53E3 ${s.port}${s.managed ? " \xB7 \u7531\u7CD6\u846B\u82A6\u6258\u7BA1" : ""}` : "\u5F15\u64CE\u672A\u5C31\u7EEA\uFF08\u8BF7\u786E\u8BA4\u5DF2\u5B89\u88C5 Python \u5E76\u914D\u7F6E DTROOT\uFF09";
  } catch {
    status.textContent = "\u5F15\u64CE\u72B6\u6001\u4E0D\u53EF\u7528";
  }
  return () => void 0;
}
var init_deepthink = __esm({
  "src/pages/deepthink.ts"() {
    "use strict";
    init_api();
    init_store();
    init_crumbs();
  }
});

// src/core/polling.ts
function startPolling(fn, intervalMs, label = "poll") {
  let effective = Math.max(MIN_INTERVAL_MS, intervalMs);
  if (effective !== intervalMs) {
    console.error(`[polling] ${label} \u95F4\u9694 ${intervalMs}ms \u4F4E\u4E8E\u4E0B\u9650\uFF0C\u5DF2\u62AC\u5230 ${MIN_INTERVAL_MS}ms`);
  }
  const entry = {
    fn,
    intervalMs: effective,
    label,
    timer: null,
    busy: false,
    consecutiveErrors: 0
  };
  entries.add(entry);
  hookVisibility();
  if (!document.hidden) entry.timer = window.setInterval(() => void tick(entry), effective);
  return () => stop(entry);
}
async function tick(entry) {
  if (entry.busy) return;
  entry.busy = true;
  try {
    await entry.fn();
    entry.consecutiveErrors = 0;
  } catch (e) {
    entry.consecutiveErrors += 1;
    console.error(`[polling] ${entry.label} \u7B2C ${entry.consecutiveErrors} \u8F6E\u5237\u65B0\u5931\u8D25`, e);
    if (entry.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
      console.error(`[polling] ${entry.label} \u8FDE\u7EED ${entry.consecutiveErrors} \u8F6E\u5931\u8D25\uFF0C\u81EA\u52A8\u505C\u6B62\u8F6E\u8BE2`);
      stop(entry);
    }
  } finally {
    entry.busy = false;
  }
}
function stop(entry) {
  if (entry.timer !== null) {
    window.clearInterval(entry.timer);
    entry.timer = null;
  }
  entries.delete(entry);
}
function hookVisibility() {
  if (visibilityHooked) return;
  visibilityHooked = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      for (const entry of entries) {
        if (entry.timer !== null) {
          window.clearInterval(entry.timer);
          entry.timer = null;
        }
      }
      return;
    }
    for (const entry of entries) {
      void tick(entry);
      if (entry.timer === null) {
        entry.timer = window.setInterval(() => void tick(entry), entry.intervalMs);
      }
    }
  });
}
var entries, MAX_CONSECUTIVE_ERRORS, MIN_INTERVAL_MS, visibilityHooked;
var init_polling = __esm({
  "src/core/polling.ts"() {
    "use strict";
    entries = /* @__PURE__ */ new Set();
    MAX_CONSECUTIVE_ERRORS = 5;
    MIN_INTERVAL_MS = 5e3;
    visibilityHooked = false;
  }
});

// src/core/tableSort.ts
function nextSort(current, clicked, defaultDir = "desc") {
  if (current.key === clicked) {
    return { key: clicked, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  return { key: clicked, dir: defaultDir };
}
function sortIndicator(current, key) {
  if (current.key !== key) return "";
  return current.dir === "asc" ? " \u2191" : " \u2193";
}
function sortValue(row, key) {
  if (row === null || row === void 0) return null;
  const v = row[key];
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  return null;
}
function sortRows(rows, state, valueOf = sortValue) {
  if (!state.key) return [...rows];
  const factor = state.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = valueOf(a, state.key);
    const bv = valueOf(b, state.key);
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    if (typeof av === "string" && typeof bv === "string") {
      return av.localeCompare(bv, "zh-CN") * factor;
    }
    return (av - bv) * factor;
  });
}
function sortMembers(rows, state) {
  return sortRows(rows, state);
}
var DEFAULT_SORT;
var init_tableSort = __esm({
  "src/core/tableSort.ts"() {
    "use strict";
    DEFAULT_SORT = { key: "pct", dir: "desc" };
  }
});

// src/ui/sortableTable.ts
function sortableThead(columns, state, onSort) {
  const tr = el("tr");
  for (const c of columns) {
    if (c.sortable === false) {
      tr.append(el("th", {}, [c.label]));
      continue;
    }
    const active = state.key === c.key;
    const dir = c.dir ?? "desc";
    tr.append(
      el("th", {
        class: active ? "is-sorted" : "",
        "aria-sort": active ? state.dir === "asc" ? "ascending" : "descending" : "none",
        title: `\u70B9\u51FB\u6309\u300C${c.label}\u300D\u6392\u5E8F${active ? `\uFF08\u5F53\u524D${state.dir === "asc" ? "\u5347\u5E8F" : "\u964D\u5E8F"}\uFF0C\u518D\u70B9\u5207\u6362\uFF09` : ""}`,
        role: "button",
        tabindex: "0",
        onclick: () => onSort(nextSort(state, c.key, dir)),
        onkeydown: (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onSort(nextSort(state, c.key, dir));
          }
        }
      }, [c.label + sortIndicator(state, c.key)])
    );
  }
  return el("thead", {}, [tr]);
}
var init_sortableTable = __esm({
  "src/ui/sortableTable.ts"() {
    "use strict";
    init_store();
    init_tableSort();
  }
});

// src/core/format.ts
function fmtAmount(v) {
  if (v === null || v === void 0 || !Number.isFinite(v)) return "\u2014";
  const n = Number(v);
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}\u4E07\u4EBF`;
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}\u4EBF`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(2)}\u4E07`;
  return n.toFixed(0);
}
var fmtPct, fmtNum, fmtOrDash, pctClass;
var init_format = __esm({
  "src/core/format.ts"() {
    "use strict";
    fmtPct = (v) => v === null || v === void 0 || !Number.isFinite(v) ? "\u2014" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
    fmtNum = (v, d = 2) => v === null || v === void 0 || !Number.isFinite(v) ? "\u2014" : v.toFixed(d);
    fmtOrDash = (v, d = 2, suffix = "") => v === null || v === void 0 || !Number.isFinite(v) ? "\u2014" : `${Number(v).toFixed(d)}${suffix}`;
    pctClass = (v) => v == null || !Number.isFinite(v) ? "flat" : v > 0 ? "up" : v < 0 ? "down" : "flat";
  }
});

// src/pages/table.ts
function columnsFromConfig(cfg) {
  if (!cfg) return QUOTE_COLUMNS;
  const visible = new Set(cfg.visible);
  const byKey = new Map(QUOTE_COLUMNS.map((c) => [c.key, c]));
  const out = [];
  for (const key of cfg.order ?? []) {
    const col = byKey.get(key);
    if (col && visible.has(key)) out.push(col);
  }
  for (const col of QUOTE_COLUMNS) {
    if (!out.some((c) => c.key === col.key) && visible.has(col.key)) out.push(col);
  }
  if (!out.some((c) => c.key === "name")) {
    const nameCol = byKey.get("name");
    if (nameCol) out.unshift(nameCol);
  }
  return out;
}
function quoteSortColumns(cols) {
  return cols.map((c) => ({
    key: c.key,
    label: c.label,
    // 名称文本升序；涨跌幅等数值列降序
    dir: c.key === "name" || c.key === "leaderName" ? "asc" : "desc",
    sortable: c.sort !== false
  }));
}
function quoteSortValue(q, key) {
  if (key === "amplitude") {
    const denom = Math.max(q.prevClose, 1e-4);
    const v = (q.high - q.low) / denom * 100;
    return Number.isFinite(v) ? v : null;
  }
  return sortValue(q, key);
}
function renderQuoteTable(rows, opts = {}) {
  const cols = opts.columns ?? QUOTE_COLUMNS;
  const degraded = opts.degraded ?? rows.some((r) => r.degraded === true);
  const labelOf = (c) => (degraded ? degradedCaliberLabel(c.key, rows) : void 0) ?? c.label;
  const ordered = opts.clientSort ? sortRows(rows, opts.clientSort.state, quoteSortValue) : rows;
  const sortCfg = opts.clientSort ?? opts.serverSort;
  const thead = sortCfg ? sortableThead(quoteSortColumns(cols), sortCfg.state, sortCfg.onSort) : el("thead", {}, [
    el("tr", {}, cols.map(
      (c) => el("th", { style: c.width ? { width: c.width } : void 0 }, [labelOf(c)])
    ))
  ]);
  const tbody = el("tbody");
  if (!rows.length) {
    tbody.append(el("tr", {}, [el("td", { colspan: String(cols.length) }, [el("div", { class: "empty" }, [opts.emptyText ?? "\u6682\u65E0\u6570\u636E"])])]));
  }
  for (const q of ordered) {
    const tr = el("tr", {
      onclick: () => opts.onRow?.(q),
      ondblclick: () => opts.onRowDbl?.(q),
      style: { cursor: opts.onRow || opts.onRowDbl ? "pointer" : "default" }
    });
    for (const c of cols) {
      if (c.key === "name") {
        const watched = store.isWatched(q.secid);
        tr.append(
          el("td", {}, [
            el("div", { class: "tbl__name" }, [
              opts.watchable ? el("span", {
                class: "chip",
                style: { height: "18px", padding: "0 6px", fontSize: "11px" },
                title: watched ? "\u53D6\u6D88\u81EA\u9009" : "\u52A0\u5165\u81EA\u9009",
                onclick: (e) => {
                  e.stopPropagation();
                  store.toggleWatch(q.secid);
                  toast(watched ? "\u5DF2\u79FB\u51FA\u81EA\u9009" : "\u5DF2\u52A0\u5165\u81EA\u9009", watched ? "info" : "ok");
                }
              }, [watched ? "\u2605" : "\u2606"]) : null,
              el("span", {}, [q.name]),
              el("span", { class: "tbl__code" }, [q.code])
            ])
          ])
        );
        continue;
      }
      const text = c.render ? c.render(q) : String(q[c.key] ?? "");
      const cls = c.key === "pct" || c.key === "change" ? pctClass(q.pct) : "";
      if (c.key === "price" && q.stale) {
        tr.append(el("td", {
          class: "num",
          title: "\u5F53\u524D\u5C1A\u672A\u5F00\u76D8\uFF0C\u663E\u793A\u7684\u662F\u4E0A\u4E00\u4EA4\u6613\u65E5\u6536\u76D8\u4EF7"
        }, [
          text,
          el("span", { class: "tbl__stale" }, ["\u6628\u6536"])
        ]));
        continue;
      }
      tr.append(el("td", { class: `${cls} num` }, [text]));
    }
    tbody.append(tr);
  }
  return el("div", { class: "tbl-wrap" }, [el("table", { class: "tbl" }, [thead, tbody])]);
}
async function loadQuoteTable(host, board, opts = {}) {
  const wrap = el("div");
  const loading = el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]);
  wrap.append(loading);
  host.append(wrap);
  let sort = opts.sort ?? "pct";
  let asc = opts.asc ?? false;
  let page = 1;
  const size = opts.size ?? 50;
  async function load() {
    try {
      const data = await api.getList(board, { sort, page, size, asc });
      loading.remove();
      wrap.replaceChildren(
        renderQuoteTable(data.items, {
          ...opts,
          degraded: data.degraded === true,
          // 表头可点：点击后回调页面重新拉全量数据（服务端排序），不只对当前页排序
          serverSort: opts.onSortChange ? {
            state: { key: sort, dir: asc ? "asc" : "desc" },
            onSort: (next) => {
              sort = next.key;
              asc = next.dir === "asc";
              page = 1;
              opts.onSortChange?.(next);
              void load();
            }
          } : void 0,
          onRow: (q) => {
            opts.onRow?.(q);
          }
        })
      );
      if (data.degraded) {
        const src = data.source === "sina" ? "\u65B0\u6D6A" : data.source ?? "\u5907\u7528\u901A\u9053";
        const caliber = data.items.find((q) => q.peCaliber)?.peCaliber;
        const peNote = caliber === "static" ? "\u5E02\u76C8\u7387\u4E3A\u9759\u6001\u53E3\u5F84\uFF08\u4E3B\u901A\u9053\u4E3A\u52A8\u6001\uFF09" : "\u5E02\u76C8\u7387\u53E3\u5F84\u4E0E\u4E3B\u901A\u9053\u4E00\u81F4";
        wrap.prepend(
          el("div", {
            class: "tbl__src",
            title: `\u4E3B\u901A\u9053\u6682\u4E0D\u53EF\u7528\uFF08${data.degradedReason ?? "\u672A\u77E5\u539F\u56E0"}\uFF09\uFF0C\u5F53\u524D\u6570\u636E\u53D6\u81EA${src}\u516C\u5F00\u901A\u9053`
          }, [`\u964D\u7EA7\u6570\u636E\u6E90 ${src} \xB7 ${peNote} \xB7 \u91CF\u6BD4\u7F3A\u5931\u663E\u793A\u300C\u2014\u300D`])
        );
      }
      wrap.append(
        el("div", { class: "row", style: { justifyContent: "flex-end", padding: "8px 4px" } }, [
          el("button", {
            class: "btn btn--sm",
            onclick: () => {
              if (page > 1) {
                page--;
                void load();
              }
            }
          }, ["\u4E0A\u4E00\u9875"]),
          el("span", { class: "page__sub" }, [`\u7B2C ${page} \u9875 / \u5171 ${data.total} \u53EA`]),
          el("button", {
            class: "btn btn--sm",
            onclick: () => {
              page++;
              void load();
            }
          }, ["\u4E0B\u4E00\u9875"])
        ])
      );
    } catch (e) {
      loading.textContent = `\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`;
    }
  }
  void load();
  return () => wrap.remove();
}
var QUOTE_COLUMNS, degradedCaliberLabel;
var init_table = __esm({
  "src/pages/table.ts"() {
    "use strict";
    init_api();
    init_store();
    init_tableSort();
    init_sortableTable();
    init_format();
    QUOTE_COLUMNS = [
      { key: "name", label: "\u540D\u79F0/\u4EE3\u7801", sort: true },
      { key: "price", label: "\u6700\u65B0\u4EF7", sort: true, render: (q) => fmtNum(q.price) },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", sort: true, render: (q) => fmtPct(q.pct) },
      { key: "change", label: "\u6DA8\u8DCC\u989D", sort: true, render: (q) => fmtNum(q.change) },
      { key: "volume", label: "\u6210\u4EA4\u91CF", sort: true, render: (q) => fmtAmount(q.volume) },
      { key: "amount", label: "\u6210\u4EA4\u989D", sort: true, render: (q) => fmtAmount(q.amount) },
      { key: "turnover", label: "\u6362\u624B\u7387", sort: true, render: (q) => `${fmtOrDash(q.turnover)}%` },
      { key: "volumeRatio", label: "\u91CF\u6BD4", sort: true, render: (q) => fmtOrDash(q.volumeRatio) },
      { key: "pe", label: "\u5E02\u76C8\u7387", sort: true, render: (q) => q.pe ? fmtNum(q.pe) : "\u2014" },
      { key: "pb", label: "\u5E02\u51C0\u7387", sort: true, render: (q) => q.pb ? fmtNum(q.pb) : "\u2014" },
      { key: "marketCap", label: "\u603B\u5E02\u503C", sort: true, render: (q) => fmtAmount(q.marketCap) },
      { key: "amplitude", label: "\u632F\u5E45", sort: true, render: (q) => `${fmtNum((q.high - q.low) / Math.max(q.prevClose, 1e-4) * 100)}%` }
    ];
    degradedCaliberLabel = (key, rows) => {
      if (key === "pe") {
        const caliber = rows.find((r) => r.peCaliber)?.peCaliber;
        return caliber === "static" ? "\u5E02\u76C8\u7387(\u9759)" : "\u5E02\u76C8\u7387(\u52A8)";
      }
      if (key === "volumeRatio") return "\u91CF\u6BD4(\u7F3A)";
      return void 0;
    };
  }
});

// src/market/heatmap.ts
function applyGroupWeight(total, n, mode = "avg") {
  const t = isFinite(total) && total > 0 ? total : 0;
  const cnt = n > 0 ? n : 0;
  switch (mode) {
    case "raw":
      return t;
    case "sqrt":
      return Math.sqrt(t);
    case "logn":
      return Math.log(1 + t);
    case "equal":
      return 1;
    case "avg":
    default:
      return cnt > 0 ? t / cnt : 0;
  }
}
function buildHeatGroups(items, mode = "avg") {
  const map = /* @__PURE__ */ new Map();
  for (const it of items) {
    if (!it || !isFinite(it.value) || it.value <= 0) continue;
    const key = it.group || "";
    const arr = map.get(key);
    if (arr) arr.push(it);
    else map.set(key, [it]);
  }
  const groups = [];
  for (const [key, list] of map) {
    let total = 0;
    let sumPct = 0;
    for (const it of list) {
      total += it.value;
      sumPct += isFinite(it.pct) ? it.pct : 0;
    }
    groups.push({
      key,
      name: list[0].groupName || key,
      items: list,
      total,
      weight: applyGroupWeight(total, list.length, mode),
      avgPct: list.length ? sumPct / list.length : 0
    });
  }
  groups.sort((a, b) => b.weight - a.weight || b.total - a.total || a.key.localeCompare(b.key));
  return groups;
}
function rowRatio(values, group, groupValue, total, side, maxSide) {
  let ratio = 0;
  const long = maxSide * (groupValue / total);
  for (const idx of group) {
    const v = values[idx];
    if (!(v > 0)) continue;
    const short = side * (v / groupValue);
    if (!(short > 0)) continue;
    const r = Math.max(long / short, short / long);
    if (r > ratio) ratio = r;
  }
  return ratio;
}
function squarify(items, rect) {
  if (!items || !items.length) return [];
  const values = items.map((it) => isFinite(it.value) && it.value > 0 ? it.value : 0);
  let total = 0;
  for (const v of values) total += v;
  const degenerate = !(rect.w > 0 && rect.h > 0);
  if (total <= 0 || degenerate) {
    return items.map((it) => ({ item: it, x: rect.x, y: rect.y, w: 0, h: 0 }));
  }
  const out = [];
  let remaining = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  let remTotal = total;
  let i = 0;
  while (i < items.length) {
    const landscape = remaining.w >= remaining.h;
    const maxSide = landscape ? remaining.w : remaining.h;
    const side = landscape ? remaining.h : remaining.w;
    const group = [];
    let groupValue = 0;
    let bestRatio = Infinity;
    let j = i;
    while (j < items.length) {
      const candValue = groupValue + values[j];
      const cand = group.concat([j]);
      const candRatio = rowRatio(values, cand, candValue, remTotal, side, maxSide);
      if (group.length > 0 && candRatio > bestRatio) break;
      group.push(j);
      groupValue = candValue;
      bestRatio = candRatio;
      j++;
    }
    if (!group.length) {
      group.push(j);
      groupValue = values[j];
      j++;
    }
    const rowLen = maxSide * (groupValue / remTotal);
    let acc = 0;
    for (const idx of group) {
      const thickness = side * (values[idx] / groupValue);
      const r = landscape ? { item: items[idx], x: remaining.x, y: remaining.y + acc, w: rowLen, h: thickness } : { item: items[idx], x: remaining.x + acc, y: remaining.y, w: thickness, h: rowLen };
      out.push(r);
      acc += thickness;
    }
    remaining = landscape ? { x: remaining.x + rowLen, y: remaining.y, w: remaining.w - rowLen, h: remaining.h } : { x: remaining.x, y: remaining.y + rowLen, w: remaining.w, h: remaining.h - rowLen };
    remTotal -= groupValue;
    i = j;
  }
  return out;
}
function pctToRgb(pct2) {
  if (!isFinite(pct2)) return [HEAT_FLAT_RGB[0], HEAT_FLAT_RGB[1], HEAT_FLAT_RGB[2]];
  const i = Math.pow(Math.min(Math.abs(pct2), 10) / 10, 0.7);
  const base = pct2 > 0 ? HEAT_UP_RGB : pct2 < 0 ? HEAT_DOWN_RGB : HEAT_FLAT_RGB;
  return [
    Math.round(22 + (base[0] - 22) * i),
    Math.round(22 + (base[1] - 22) * i),
    Math.round(30 + (base[2] - 30) * i)
  ];
}
function layoutTreemap(groups, rect) {
  const layoutGroups = [];
  const rects = [];
  if (!groups || !groups.length) return { groups: layoutGroups, rects };
  const pseudo = groups.map((g) => ({
    code: g.key,
    name: g.name,
    value: g.weight,
    pct: g.avgPct,
    group: g.key,
    groupName: g.name
  }));
  const placed = squarify(pseudo, rect);
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const pr = placed[i];
    if (!pr) continue;
    layoutGroups.push({ group: g, x: pr.x, y: pr.y, w: pr.w, h: pr.h });
    const inner = { x: pr.x, y: pr.y + HEAT_HEADER_H, w: pr.w, h: pr.h - HEAT_HEADER_H };
    if (!(inner.w > 0) || !(inner.h > 0)) continue;
    const sorted = g.items.slice().sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const cells = squarify(sorted, inner);
    for (const c of cells) {
      rects.push({
        item: c.item,
        x: c.x,
        y: c.y,
        w: Math.max(0, c.w - HEAT_CELL_GAP),
        h: Math.max(0, c.h - HEAT_CELL_GAP)
      });
    }
  }
  return { groups: layoutGroups, rects };
}
function heatLegendStops() {
  const stops = [];
  for (let o = 0; o < 28; o++) stops.push(-3.4 + o * (6.8 / 27));
  return stops;
}
function heatStats(items) {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const it of items) {
    const p = it ? it.pct : 0;
    if (p > 0) up++;
    else if (p < 0) down++;
    else flat++;
  }
  return { total: items ? items.length : 0, up, down, flat };
}
function heatPercentile(values, q) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const ratio = Math.max(0, Math.min(1, q));
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio));
  return sorted[idx];
}
var HEAT_HEADER_H, HEAT_CELL_GAP, HEAT_FLAT_RGB, HEAT_UP_RGB, HEAT_DOWN_RGB;
var init_heatmap = __esm({
  "src/market/heatmap.ts"() {
    "use strict";
    HEAT_HEADER_H = 18;
    HEAT_CELL_GAP = 1;
    HEAT_FLAT_RGB = [156, 163, 175];
    HEAT_UP_RGB = [242, 54, 69];
    HEAT_DOWN_RGB = [8, 153, 129];
  }
});

// src/pages/home.ts
var home_exports = {};
__export(home_exports, {
  render: () => render2
});
function goPage2(pageId) {
  const g = window.__thl;
  g?.shell?.go(pageId);
}
async function render2(host, _params) {
  const body = el("div");
  async function loadIndexes() {
    const res = await Promise.allSettled(INDEXES.map((i) => api.getQuote(i.secid)));
    return INDEXES.map((idx, i) => {
      const r = res[i];
      if (r.status !== "fulfilled" || !r.value) {
        return el("div", { class: "card" }, [
          el("div", { class: "card__title" }, [idx.name]),
          el("div", { class: "empty", style: { padding: "12px" } }, ["\u884C\u60C5\u83B7\u53D6\u5931\u8D25"])
        ]);
      }
      const q = r.value;
      const src = q.degraded ? q.source === "tencent" ? "\u817E\u8BAF" : q.source === "sina" ? "\u65B0\u6D6A" : q.source === "tdx" ? "\u901A\u8FBE\u4FE1" : "\u5907\u7528\u901A\u9053" : "";
      return el("div", { class: "card" }, [
        el("div", { class: "card__title" }, [
          idx.name,
          el("span", { class: "sp", title: codeLabel(idx.secid) }, [displayCode(idx.secid)]),
          // 降级来源必须标出来：降级通道的指数与个股走的是不同接口，
          // 用户需要知道当前看到的不是主通道口径
          src ? el("span", { class: "pane__src", title: "\u4E3B\u901A\u9053\u6682\u4E0D\u53EF\u7528\uFF0C\u5F53\u524D\u53D6\u81EA\u5907\u7528\u901A\u9053" }, [`\u964D\u7EA7 ${src}`]) : null
        ]),
        el("div", { class: "stat" }, [
          el("div", { class: "stat__k" }, ["\u6700\u65B0\u4EF7"]),
          el("div", { class: "stat__v num" }, [Number.isFinite(q.price) ? q.price.toFixed(2) : "\u2014"])
        ]),
        el("div", { class: "row", style: { justifyContent: "space-between", marginTop: "6px" } }, [
          el("span", { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
          el("span", { class: "page__sub num" }, [`${q.change >= 0 ? "+" : ""}${q.change.toFixed(2)}`])
        ])
      ]);
    });
  }
  async function loadRhythm() {
    try {
      const r = await api.getMarketRhythm();
      const stat = (k, v, cls = "") => el("div", { class: "stat" }, [
        el("div", { class: "stat__k" }, [k]),
        el("div", { class: `stat__v num ${cls}` }, [v])
      ]);
      return el("div", { class: "grid grid--2" }, [
        stat("\u6DA8\u505C\u5BB6\u6570", fmtOrDash(r.limitUp, 0), "up"),
        stat("\u8DCC\u505C\u5BB6\u6570", fmtOrDash(r.limitDown, 0), "down"),
        stat("\u8D5A\u94B1\u6548\u5E94", fmtOrDash(r.moneyEffect, 1, "%"), r.moneyEffect !== null && r.moneyEffect >= 50 ? "up" : "down"),
        stat("\u5C01\u677F\u7387", fmtOrDash(r.sealRate, 1, "%")),
        stat("\u6700\u9AD8\u8FDE\u677F", fmtOrDash(r.maxConsecutive, 0), "up"),
        stat("\u4E0A\u6DA8 / \u4E0B\u8DCC", `${fmtOrDash(r.advancers, 0)} / ${fmtOrDash(r.decliners, 0)}`)
      ]);
    } catch (e) {
      return el("div", { class: "empty" }, [`\u8282\u594F\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]);
    }
  }
  async function loadBoards() {
    try {
      const boards = await api.getBoards("industry");
      const sorted = boards.slice().sort((a, b) => b.pct - a.pct);
      const top = sorted.slice(0, 6);
      const bottom = sorted.slice(-6).reverse();
      const row = (b) => el("div", { class: "row", style: { justifyContent: "space-between", padding: "3px 0" } }, [
        el("span", {}, [b.name]),
        el("span", { class: "row" }, [
          el("span", { class: "page__sub num" }, [fmtAmount(b.amount)]),
          el("span", { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)])
        ])
      ]);
      return el("div", { class: "col" }, [
        el("div", { class: "page__sub" }, ["\u9886\u6DA8\u677F\u5757"]),
        ...top.map(row),
        el("div", { class: "page__sub", style: { marginTop: "8px" } }, ["\u9886\u8DCC\u677F\u5757"]),
        ...bottom.map(row)
      ]);
    } catch (e) {
      return el("div", { class: "empty" }, [`\u677F\u5757\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]);
    }
  }
  let thumbRects = [];
  const thumbQuotes = /* @__PURE__ */ new Map();
  async function loadHeatThumb(canvas) {
    try {
      const list = await api.getList("all", { sort: "amount", size: HEAT_THUMB_SIZE });
      thumbQuotes.clear();
      for (const q of list.items) thumbQuotes.set(q.code, q);
      const items = list.items.map((q) => ({
        code: q.code,
        name: q.name,
        // 盘前成交额为 0 时用总市值兜底，避免缩略图整片空白
        value: q.amount > 0 ? q.amount : q.marketCap ?? 0,
        pct: q.pct,
        group: q.industry ?? "\u5176\u4ED6",
        groupName: q.industry ?? "\u5176\u4ED6"
      })).filter((it) => it.value > 0);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(HEAT_THUMB_MIN_W, rect.width || 600);
      const h = Math.max(HEAT_THUMB_MIN_H, rect.height || 160);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      thumbRects = squarify(items, { x: 0, y: 0, w, h });
      ctx.textBaseline = "middle";
      ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      for (const r of thumbRects) {
        const [cr, cg, cb] = pctToRgb(r.item.pct);
        ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
        ctx.fillRect(r.x, r.y, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
        if (r.w >= HEAT_THUMB_LABEL_W && r.h >= HEAT_THUMB_LABEL_H) {
          ctx.fillStyle = "rgba(255,255,255,.92)";
          ctx.fillText(r.item.name, r.x + 3, r.y + (r.h >= HEAT_THUMB_PCT_H ? r.h / 2 - 6 : r.h / 2), r.w - 6);
          if (r.h >= HEAT_THUMB_PCT_H) {
            ctx.fillStyle = "rgba(255,255,255,.75)";
            ctx.fillText(fmtPct(r.item.pct), r.x + 3, r.y + r.h / 2 + 9, r.w - 6);
          }
        }
      }
    } catch (e) {
      console.warn("[home] \u70ED\u529B\u7F29\u7565\u56FE\u52A0\u8F7D\u5931\u8D25", e);
    }
  }
  function hitThumb(x, y) {
    for (let i = thumbRects.length - 1; i >= 0; i--) {
      const r = thumbRects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    const [indexCards, rhythmCard, boardCard] = await Promise.all([
      loadIndexes(),
      loadRhythm(),
      loadBoards()
    ]);
    const canvas = el("canvas", {
      style: { width: "100%", height: "170px", display: "block", cursor: "pointer" }
    });
    const heatTip = el("div", {
      class: "card",
      style: {
        position: "absolute",
        display: "none",
        pointerEvents: "none",
        zIndex: "5",
        padding: "4px 6px",
        fontSize: "11px",
        lineHeight: "1.5",
        whiteSpace: "pre-line"
      }
    });
    const heatWrap = el("div", { style: { position: "relative" } }, [canvas, heatTip]);
    canvas.addEventListener("mousemove", (e) => {
      try {
        const box = canvas.getBoundingClientRect();
        const r = hitThumb(e.clientX - box.left, e.clientY - box.top);
        if (!r) {
          heatTip.style.display = "none";
          return;
        }
        const q = thumbQuotes.get(r.item.code);
        heatTip.textContent = `${r.item.name}\u3000${fmtPct(r.item.pct)}
\u6210\u4EA4\u989D ${fmtAmount(q?.amount ?? r.item.value)}`;
        heatTip.style.display = "block";
        heatTip.style.left = `${Math.max(0, Math.min(e.clientX - box.left + 8, box.width - 150))}px`;
        heatTip.style.top = `${Math.max(0, e.clientY - box.top - 34)}px`;
      } catch (err) {
        console.warn("[home] \u70ED\u529B\u7F29\u7565\u56FE\u60AC\u6D6E\u8BFB\u6570\u5F02\u5E38", err);
      }
    });
    canvas.addEventListener("mouseleave", () => {
      heatTip.style.display = "none";
    });
    canvas.addEventListener("click", (e) => {
      try {
        const box = canvas.getBoundingClientRect();
        const r = hitThumb(e.clientX - box.left, e.clientY - box.top);
        const q = r ? thumbQuotes.get(r.item.code) : void 0;
        if (q) openStock(q.secid);
      } catch (err) {
        console.warn("[home] \u70ED\u529B\u7F29\u7565\u56FE\u70B9\u51FB\u5F02\u5E38", err);
      }
    });
    body.replaceChildren(
      el("div", { class: "grid grid--4", style: { marginBottom: "12px" } }, indexCards),
      el("div", { class: "grid grid--2", style: { marginBottom: "12px" } }, [
        el("div", { class: "card" }, [
          el("div", { class: "card__title" }, ["\u5E02\u573A\u8282\u594F\u6458\u8981"]),
          rhythmCard
        ]),
        el("div", { class: "card" }, [
          el("div", { class: "card__title" }, ["\u677F\u5757\u6DA8\u8DCC\u5E45"]),
          boardCard
        ])
      ]),
      el("div", { class: "card", style: { marginBottom: "12px" } }, [
        el("div", { class: "card__title" }, [
          "\u5168\u5E02\u573A\u70ED\u529B\u7F29\u7565",
          el("span", { class: "sp" }, ["\u9762\u79EF=\u6210\u4EA4\u989D\uFF0C\u989C\u8272=\u6DA8\u8DCC\u5E45\uFF0C\u70B9\u51FB\u8272\u5757\u770B\u4E2A\u80A1"]),
          el("button", { class: "btn btn--sm", onclick: () => goPage2("heatmap") }, ["\u5B8C\u6574\u70ED\u529B\u56FE"])
        ]),
        heatWrap
      ]),
      el("div", { class: "grid grid--4" }, SHORTCUTS.map(
        (s) => el("div", {
          class: "card",
          style: { cursor: "pointer" },
          onclick: () => goPage2(s.page)
        }, [
          el("div", { class: "card__title" }, [s.name]),
          el("div", { class: "page__sub" }, [s.desc]),
          el("div", { class: "tag", style: { marginTop: "8px" } }, ["\u8FDB\u5165 \u2192"])
        ])
      ))
    );
    requestAnimationFrame(() => void loadHeatThumb(canvas));
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u9996\u9875"]),
      el("span", { class: "page__sub" }, ["\u6307\u6570\u3001\u8282\u594F\u3001\u677F\u5757\u4E0E\u70ED\u529B\u5206\u5E03\u603B\u89C8"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  return startPolling(() => void load(), 6e4, "home");
}
var INDEXES, SHORTCUTS, HEAT_THUMB_SIZE, HEAT_THUMB_MIN_W, HEAT_THUMB_MIN_H, HEAT_THUMB_LABEL_W, HEAT_THUMB_LABEL_H, HEAT_THUMB_PCT_H;
var init_home = __esm({
  "src/pages/home.ts"() {
    "use strict";
    init_api();
    init_store();
    init_polling();
    init_nav();
    init_table();
    init_heatmap();
    init_secid();
    INDEXES = [
      { secid: "1.000001", name: "\u4E0A\u8BC1\u6307\u6570" },
      { secid: "0.399001", name: "\u6DF1\u8BC1\u6210\u6307" },
      { secid: "0.399006", name: "\u521B\u4E1A\u677F\u6307" },
      { secid: "1.000300", name: "\u6CAA\u6DF1 300" }
    ];
    SHORTCUTS = [
      { page: "quotes", name: "\u884C\u60C5", desc: "\u6CAA\u6DF1\u4EAC\u5168\u5E02\u573A\u5B9E\u65F6\u884C\u60C5" },
      { page: "layout", name: "\u5E03\u5C40", desc: "\u591A\u7A97\u53E3\u8D85\u7EA7\u56FE\u8868\u5DE5\u4F5C\u53F0" },
      { page: "heatmap", name: "\u70ED\u529B\u56FE", desc: "\u5168\u5E02\u573A\u677F\u5757\u70ED\u529B\u5206\u5E03" },
      { page: "rrg", name: "\u76F8\u5BF9\u8F6E\u52A8", desc: "\u884C\u4E1A\u76F8\u5BF9\u5F3A\u5F31\u8C61\u9650" },
      { page: "backtest", name: "\u56DE\u6D4B", desc: "\u7B56\u7565\u811A\u672C\u5386\u53F2\u56DE\u653E" }
    ];
    HEAT_THUMB_SIZE = 400;
    HEAT_THUMB_MIN_W = 120;
    HEAT_THUMB_MIN_H = 90;
    HEAT_THUMB_LABEL_W = 54;
    HEAT_THUMB_LABEL_H = 18;
    HEAT_THUMB_PCT_H = 30;
  }
});

// src/layout/arrangements.ts
function arrangementsForCount(n, cap = LAYOUT_CONST.MAX_WINDOWS) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (a) => {
    const key = a.bigLeft ? "big" : a.rows.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(a);
  };
  if (!Number.isFinite(n) || n < 1 || n > cap) return out;
  const total = Math.floor(n);
  const l = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(total))));
  const nearRows = [];
  let rest = total;
  while (rest > 0) {
    const take = Math.min(l, rest);
    nearRows.push(take);
    rest -= take;
  }
  push({
    count: total,
    label: total % l === 0 ? `${total / l}\xD7${l}` : `${total}\u683C`,
    rows: nearRows,
    bigLeft: false
  });
  for (let i = 2; i <= 4; i++) {
    if (total % i !== 0) continue;
    const f = total / i;
    if (f <= 8) {
      push({
        count: total,
        label: `${f}\xD7${i}`,
        rows: new Array(i).fill(f),
        bigLeft: false
      });
    }
    if (i !== f && f >= 2 && f <= 4 && i <= 8) {
      push({
        count: total,
        label: `${i}\xD7${f}`,
        rows: new Array(f).fill(i),
        bigLeft: false
      });
    }
  }
  if (total <= 4) {
    push({ count: total, label: `1\xD7${total}`, rows: [total], bigLeft: false });
  }
  if (total <= 6) {
    push({
      count: total,
      label: `${total}\xD71`,
      rows: new Array(total).fill(1),
      bigLeft: false
    });
  }
  if (total >= 3 && total <= 9) {
    push({
      count: total,
      label: `\u4E3B\u56FE+${total - 1}`,
      rows: [],
      bigLeft: true
    });
  }
  return out;
}
function allArrangements(cap = LAYOUT_CONST.MAX_WINDOWS) {
  const out = [];
  for (let n = 1; n <= cap; n++) out.push(...arrangementsForCount(n, cap));
  return out;
}
function arrangementKey(arr, index) {
  return `${arr.label}#${index}`;
}
function cellsOf(arr) {
  if (arr.bigLeft) {
    const side = Math.max(1, arr.count - 1);
    const cells2 = [
      { x: 0, y: 0, w: LAYOUT_CONST.BIG_LEFT_RATIO, h: 1 }
    ];
    for (let r = 0; r < side; r++) {
      cells2.push({
        x: LAYOUT_CONST.BIG_LEFT_RATIO,
        y: r / side,
        w: 1 - LAYOUT_CONST.BIG_LEFT_RATIO,
        h: 1 / side
      });
    }
    return cells2;
  }
  const rows = arr.rows.length ? arr.rows : [arr.count];
  const C = rows.length;
  const cells = [];
  for (let n = 0; n < C; n++) {
    const s = Math.max(1, rows[n]);
    for (let r = 0; r < s; r++) {
      cells.push({
        x: r / s,
        y: n / C,
        w: 1 / s,
        h: C ? 1 / C : 1
      });
    }
  }
  return cells;
}
var LAYOUT_CONST, ALL_ARRANGEMENT_COUNTS;
var init_arrangements = __esm({
  "src/layout/arrangements.ts"() {
    "use strict";
    LAYOUT_CONST = {
      SPLIT_W: 4,
      MAX_WINDOWS: 16,
      RATIO_MIN: 0.05,
      RATIO_MAX: 0.95,
      BIG_LEFT_RATIO: 0.62,
      MIN_SLOT: 0.05,
      GRID_STEP: 0.05,
      EDGE_HIT: 8,
      CORNER_HIT: 14,
      SNAP_THRESHOLD: 0.015,
      SNAP_TARGETS: [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1],
      STRETCH_TOL: 0.02
    };
    ALL_ARRANGEMENT_COUNTS = [
      1,
      2,
      4,
      4,
      3,
      4,
      2,
      4,
      2,
      2,
      1,
      3,
      1,
      2,
      2,
      2
    ];
  }
});

// src/layout/tree.ts
function countPanes(root2) {
  if (root2.k === "pane") return 1;
  return countPanes(root2.first) + countPanes(root2.second);
}
function nextNodeId(prefix = "n") {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq.toString(36)}`;
}
function clampRatio(ratio) {
  if (!Number.isFinite(ratio)) return LAYOUT_CONST.RATIO_MIN;
  return Math.min(
    LAYOUT_CONST.RATIO_MAX,
    Math.max(LAYOUT_CONST.RATIO_MIN, ratio)
  );
}
function makePane(componentKey, args, id) {
  return { k: "pane", componentKey, args: args ?? null, id: id ?? nextNodeId("pane") };
}
function makeSplit(axis, first, second, ratio, id) {
  return {
    k: "split",
    axis,
    first,
    second,
    id: id ?? nextNodeId("split"),
    ratio: clampRatio(ratio)
  };
}
function insertPaneBeside(root2, id, extra, axis = "horizontal") {
  if (root2.k === "pane") {
    if (root2.id !== id) return root2;
    return makeSplit(axis, root2, extra, 0.5);
  }
  const first = insertPaneBeside(root2.first, id, extra, axis);
  const second = insertPaneBeside(root2.second, id, extra, axis);
  if (first === root2.first && second === root2.second) return root2;
  return { ...root2, first, second };
}
function evenSplit(list, axis) {
  if (!list.length) {
    throw new Error("evenSplit: \u7A7A\u5217\u8868");
  }
  if (list.length === 1) return list[0];
  return makeSplit(axis, list[0], evenSplit(list.slice(1), axis), 1 / list.length);
}
function buildTree(arr, mk) {
  const panes = [];
  for (let i = 0; i < arr.count; i++) panes.push(mk(i));
  if (arr.bigLeft) {
    const rest = panes.slice(1);
    if (!rest.length) return panes[0] ?? makePane("empty");
    return makeSplit(
      "horizontal",
      panes[0],
      evenSplit(rest, "vertical"),
      LAYOUT_CONST.BIG_LEFT_RATIO
    );
  }
  const rows = arr.rows.length ? arr.rows : [arr.count];
  const rowNodes = [];
  let idx = 0;
  for (const size of rows) {
    const cells = panes.slice(idx, idx + size);
    idx += size;
    if (!cells.length) continue;
    rowNodes.push(cells.length === 1 ? cells[0] : evenSplit(cells, "horizontal"));
  }
  if (!rowNodes.length) return panes[0] ?? makePane("empty");
  return evenSplit(rowNodes, "vertical");
}
function rectsOf(tree, x, y, w, h, gap = LAYOUT_CONST.SPLIT_W) {
  const panes = [];
  const splits = [];
  const walk = (node, nx, ny, nw, nh) => {
    if (node.k === "pane") {
      panes.push({ node, x: nx, y: ny, w: nw, h: nh });
      return;
    }
    const ratio = clampRatio(node.ratio);
    if (node.axis === "horizontal") {
      const usable = Math.max(0, nw - gap);
      const leftW = usable * ratio;
      const rightX = nx + leftW + gap;
      const rightW = usable - leftW;
      splits.push({
        node,
        x: nx + leftW,
        y: ny,
        w: gap,
        h: nh,
        axis: "horizontal",
        cx: nx + leftW + gap / 2,
        cy: ny + nh / 2,
        cw: gap,
        ch: nh
      });
      walk(node.first, nx, ny, leftW, nh);
      walk(node.second, rightX, ny, rightW, nh);
    } else {
      const usable = Math.max(0, nh - gap);
      const topH = usable * ratio;
      const bottomY = ny + topH + gap;
      const bottomH = usable - topH;
      splits.push({
        node,
        x: nx,
        y: ny + topH,
        w: nw,
        h: gap,
        axis: "vertical",
        cx: nx + nw / 2,
        cy: ny + topH + gap / 2,
        cw: nw,
        ch: gap
      });
      walk(node.first, nx, ny, nw, topH);
      walk(node.second, nx, bottomY, nw, bottomH);
    }
  };
  walk(tree, x, y, w, h);
  return { panes, splits };
}
function updateRatio(tree, id, ratio) {
  if (tree.k === "pane") return tree;
  const first = updateRatio(tree.first, id, ratio);
  const second = updateRatio(tree.second, id, ratio);
  if (first !== tree.first || second !== tree.second) {
    return { ...tree, first, second };
  }
  if (tree.id === id) {
    return { ...tree, ratio: clampRatio(ratio) };
  }
  return tree;
}
var idSeq;
var init_tree = __esm({
  "src/layout/tree.ts"() {
    "use strict";
    init_arrangements();
    idSeq = 0;
  }
});

// src/layout/templates.ts
function getStorage() {
  try {
    if (typeof localStorage !== "undefined" && localStorage) return localStorage;
  } catch {
  }
  return null;
}
function readRaw() {
  const st = getStorage();
  if (st) {
    try {
      return st.getItem(LAYOUT_STORAGE_KEY);
    } catch {
      return null;
    }
  }
  return memory.get(LAYOUT_STORAGE_KEY) ?? null;
}
function writeRaw(text) {
  const st = getStorage();
  if (st) {
    try {
      st.setItem(LAYOUT_STORAGE_KEY, text);
      return;
    } catch {
    }
  }
  memory.set(LAYOUT_STORAGE_KEY, text);
}
function nextTemplateId() {
  templateSeq += 1;
  return `tpl-${Date.now().toString(36)}-${templateSeq.toString(36)}`;
}
function isTemplate(x) {
  if (!x || typeof x !== "object") return false;
  const t = x;
  return typeof t.id === "string" && typeof t.name === "string" && !!t.tree;
}
function readAll() {
  const raw = readRaw();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isTemplate);
  } catch {
    return [];
  }
}
function writeAll(list) {
  try {
    writeRaw(JSON.stringify(list));
  } catch {
  }
}
function templateStore() {
  return {
    list() {
      return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
    },
    get(id) {
      return readAll().find((t) => t.id === id);
    },
    save(name, tree) {
      const now = Date.now();
      const tpl = {
        id: nextTemplateId(),
        name: name || "\u672A\u547D\u540D\u5E03\u5C40",
        tree,
        createdAt: now,
        updatedAt: now
      };
      const list = readAll();
      list.push(tpl);
      writeAll(list);
      return tpl;
    },
    remove(id) {
      const list = readAll().filter((t) => t.id !== id);
      writeAll(list);
    },
    rename(id, name) {
      const list = readAll();
      let touched = false;
      for (const t of list) {
        if (t.id === id) {
          t.name = name || t.name;
          t.updatedAt = Date.now();
          touched = true;
          break;
        }
      }
      if (touched) writeAll(list);
    },
    /** 上传本地模板到云端；失败静默忽略（继续用本地存储） */
    async syncToCloud() {
      try {
        await putUserData(LAYOUT_STORAGE_KEY, readAll());
      } catch {
      }
    },
    /** 拉取云端模板并与本地合并（同 id 以云端为准）；失败静默忽略 */
    async pullFromCloud() {
      try {
        const remote = await getUserData(LAYOUT_STORAGE_KEY);
        if (!Array.isArray(remote)) return;
        const clean = remote.filter(isTemplate);
        if (!clean.length) return;
        const local = readAll();
        const merged = /* @__PURE__ */ new Map();
        for (const t of local) merged.set(t.id, t);
        for (const t of clean) merged.set(t.id, t);
        writeAll(Array.from(merged.values()));
      } catch {
      }
    }
  };
}
var LAYOUT_STORAGE_KEY, memory, templateSeq;
var init_templates = __esm({
  "src/layout/templates.ts"() {
    "use strict";
    init_api();
    LAYOUT_STORAGE_KEY = "tanghulu.layouts.v1";
    memory = /* @__PURE__ */ new Map();
    templateSeq = 0;
  }
});

// src/core/quota.ts
function quota() {
  const q = store.get().tier?.quota;
  if (!q) {
    return {
      ...FREE_QUOTA,
      indicators: [...FREE_INDICATORS],
      features: [...FREE_FEATURES]
    };
  }
  return q;
}
function limitOf(key) {
  const v = quota()[key];
  return typeof v === "number" ? v : 0;
}
function indicatorLimit() {
  return limitOf("indicatorsPerChart");
}
function windowLimit() {
  return limitOf("chartWindows");
}
function klineLimit() {
  return limitOf("klineBars");
}
function layoutLimit() {
  return limitOf("layouts");
}
function clampKlineLimit(requested) {
  return Math.max(1, Math.min(requested, klineLimit()));
}
function currentPaneCount() {
  const id = store.get().activeLayoutId;
  if (!id) return 0;
  const tpl = templateStore().get(id);
  return tpl ? countPanes(tpl.tree) : 0;
}
function alertSymbolCount() {
  const set = new Set(store.get().alerts.map((a) => a.secid));
  return set.size;
}
function maxAlertsPerSymbol() {
  const bySymbol = /* @__PURE__ */ new Map();
  for (const a of store.get().alerts) {
    bySymbol.set(a.secid, (bySymbol.get(a.secid) ?? 0) + 1);
  }
  let max = 0;
  for (const n of bySymbol.values()) if (n > max) max = n;
  return max;
}
function quotaRows() {
  const q = quota();
  const s = store.get();
  return [
    { key: "klineBars", label: "\u67E5\u770B\u5386\u53F2 K \u7EBF\u8303\u56F4", limit: q.klineBars, used: null, note: "\u5355\u6B21 K \u7EBF\u8BF7\u6C42\u4E0A\u9650" },
    { key: "layouts", label: "\u591A\u7A97\u53E3\u5E03\u5C40", limit: q.layouts, used: templateStore().list().length },
    { key: "chartWindows", label: "\u591A\u56FE K \u7EBF\u7A97\u53E3", limit: q.chartWindows, used: currentPaneCount() },
    {
      key: "indicatorsPerChart",
      label: "\u6BCF\u56FE\u6307\u6807\u6570\u91CF",
      limit: q.indicatorsPerChart,
      used: s.settings.defaultIndicators.length
    },
    { key: "agentChats", label: "Agent \u5BF9\u8BDD", limit: q.agentChats, used: store.agentUsed(), note: "\u6B21/\u6708" },
    {
      key: "alertsPerSymbol",
      label: "\u8B66\u62A5\u6761\u4EF6 / \u54C1\u79CD",
      limit: q.alertsPerSymbol,
      used: maxAlertsPerSymbol(),
      note: "\u5355\u4E2A\u6807\u7684\u4E0A\u7684\u8B66\u62A5\u6761\u4EF6\u6570\u4E0A\u9650"
    },
    {
      key: "alertSymbols",
      label: "\u8B66\u62A5\u54C1\u79CD\u6570",
      limit: q.alertSymbols,
      used: alertSymbolCount(),
      note: "\u53EF\u8BBE\u8B66\u62A5\u7684\u6807\u7684\u6570\u4E0A\u9650"
    },
    {
      key: "screenerConditions",
      label: "\u7B5B\u9009\u5668\u6761\u4EF6\u6570\u91CF",
      limit: q.screenerConditions,
      used: null,
      note: "\u5728\u7B5B\u9009\u5668\u9875\u9010\u6761\u6DFB\u52A0"
    }
  ];
}
var init_quota = __esm({
  "src/core/quota.ts"() {
    "use strict";
    init_store();
    init_tree();
    init_templates();
    init_tierDefaults();
  }
});

// src/core/tierGate.ts
function tierNameForFeature(feature, tiers) {
  const list = tiers ?? store.get().tiers;
  for (const t of list) {
    if (t.quota.features.includes(feature)) return t.name;
  }
  return null;
}
function featureLockText(feature, featureName) {
  const need = tierNameForFeature(feature);
  return need ? `${featureName}\u9700\u8981 ${need} \u4F1A\u5458` : `${featureName}\u6682\u672A\u5F00\u653E`;
}
var init_tierGate = __esm({
  "src/core/tierGate.ts"() {
    "use strict";
    init_store();
  }
});

// src/chart/stage.ts
function prefersReducedMotion() {
  try {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
function createStage(container, opts) {
  const interactive = opts?.interactive !== false;
  const animated = opts?.animated !== false;
  const canvas = document.createElement("canvas");
  canvas.style.display = "block";
  canvas.style.position = "absolute";
  canvas.style.left = "0px";
  canvas.style.top = "0px";
  canvas.style.touchAction = "none";
  canvas.style.userSelect = "none";
  canvas.style.webkitUserSelect = "none";
  try {
    const cs = getComputedStyle(container);
    if (!cs || cs.position === "static") container.style.position = "relative";
  } catch {
    container.style.position = "relative";
  }
  container.appendChild(canvas);
  const ctxRaw = canvas.getContext("2d");
  if (!ctxRaw) throw new Error("[chart] \u65E0\u6CD5\u521B\u5EFA Canvas 2D \u4E0A\u4E0B\u6587");
  const ctx = ctxRaw;
  let w = 0;
  let h = 0;
  let scale = 1;
  let raf = 0;
  let looping = false;
  let animating = false;
  let dirty = true;
  const painters = [];
  const resizeCbs = [];
  const pointerCbs = [];
  function measure() {
    const rect = typeof container.getBoundingClientRect === "function" ? container.getBoundingClientRect() : { width: 0, height: 0 };
    const nw = Math.max(1, rect.width || container.clientWidth || 1);
    const nh = Math.max(1, rect.height || container.clientHeight || 1);
    const dpr = typeof window !== "undefined" && window.devicePixelRatio ? Math.min(2, window.devicePixelRatio) : 1;
    if (nw === w && nh === h && dpr === scale) return false;
    w = nw;
    h = nh;
    scale = dpr;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    return true;
  }
  function paint() {
    if (!dirty) return;
    dirty = false;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < painters.length; i++) {
      painters[i](ctx, w, h);
    }
  }
  function frame2() {
    raf = requestAnimationFrame(frame2);
    paint();
  }
  function invalidate() {
    dirty = true;
    if (!animating) paint();
  }
  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function dispatch(e) {
    for (let i = 0; i < pointerCbs.length; i++) {
      pointerCbs[i](e);
    }
  }
  const onPointerDown = (ev) => {
    const p = local(ev);
    dispatch({
      type: "pointerdown",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: ev.pointerId,
      original: ev
    });
  };
  const onPointerMove = (ev) => {
    const p = local(ev);
    dispatch({
      type: "pointermove",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: ev.pointerId,
      original: ev
    });
  };
  const onPointerUp = (ev) => {
    const p = local(ev);
    dispatch({
      type: "pointerup",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: ev.pointerId,
      original: ev
    });
  };
  const onPointerLeave = (ev) => {
    const p = local(ev);
    dispatch({
      type: "pointerleave",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: ev.pointerId,
      original: ev
    });
  };
  const onWheel = (ev) => {
    if (ev.cancelable) ev.preventDefault();
    const p = local(ev);
    dispatch({
      type: "wheel",
      x: p.x,
      y: p.y,
      button: 0,
      deltaX: ev.deltaX,
      deltaY: ev.deltaY,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: -1,
      original: ev
    });
  };
  const onClick = (ev) => {
    const p = local(ev);
    dispatch({
      type: "click",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: -1,
      original: ev
    });
  };
  const onDblClick = (ev) => {
    const p = local(ev);
    dispatch({
      type: "dblclick",
      x: p.x,
      y: p.y,
      button: ev.button,
      deltaX: 0,
      deltaY: 0,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      pointerId: -1,
      original: ev
    });
  };
  const onContextMenu = (ev) => {
    if (ev.cancelable) ev.preventDefault();
  };
  if (interactive) {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("dblclick", onDblClick);
    canvas.addEventListener("contextmenu", onContextMenu);
  }
  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (measure()) {
        dirty = true;
        for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
        invalidate();
      }
    });
    ro.observe(container);
  }
  const onWindowResize = () => {
    if (measure()) {
      dirty = true;
      for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
      invalidate();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("resize", onWindowResize);
  }
  measure();
  dirty = true;
  const stage = {
    canvas,
    ctx,
    get w() {
      return w;
    },
    get h() {
      return h;
    },
    get scale() {
      return scale;
    },
    start() {
      if (looping) return;
      looping = true;
      dirty = true;
      if (animated && !prefersReducedMotion()) {
        animating = true;
        raf = requestAnimationFrame(frame2);
      } else {
        animating = false;
        paint();
      }
    },
    stop() {
      looping = false;
      animating = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    destroy() {
      stage.stop();
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", onWindowResize);
      }
      if (interactive) {
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerUp);
        canvas.removeEventListener("pointerleave", onPointerLeave);
        canvas.removeEventListener("wheel", onWheel);
        canvas.removeEventListener("click", onClick);
        canvas.removeEventListener("dblclick", onDblClick);
        canvas.removeEventListener("contextmenu", onContextMenu);
      }
      painters.length = 0;
      resizeCbs.length = 0;
      pointerCbs.length = 0;
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
    onPaint(fn) {
      painters.push(fn);
      invalidate();
    },
    invalidate,
    resize() {
      if (measure()) {
        dirty = true;
        for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
        invalidate();
      }
    },
    onResize(fn) {
      resizeCbs.push(fn);
    },
    onPointer(fn) {
      pointerCbs.push(fn);
      return () => {
        const idx = pointerCbs.indexOf(fn);
        if (idx >= 0) pointerCbs.splice(idx, 1);
      };
    }
  };
  return stage;
}
var pxAlign;
var init_stage = __esm({
  "src/chart/stage.ts"() {
    "use strict";
    pxAlign = {
      px: (e, t) => t > 0 ? Math.round(e * t) / t : Math.round(e),
      ln: (e, t) => t > 0 ? (Math.round(e * t - 0.5) + 0.5) / t : e + 0.5,
      hair: (t) => t > 0 ? 1 / t : 1
    };
  }
});

// src/chart/scales.ts
function clamp2(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
function isValidBar(b) {
  if (!b) return false;
  const c = Number(b.close);
  return Number.isFinite(c) && c > 0;
}
function priceRange(bars2, i0, i1) {
  let lo = Infinity;
  let hi = -Infinity;
  let n = 0;
  const start = Math.max(0, Math.floor(i0));
  const end = Math.min(bars2.length - 1, Math.floor(i1));
  for (let i = start; i <= end; i++) {
    const b = bars2[i];
    if (!isValidBar(b)) continue;
    const l = Number.isFinite(b.low) && b.low > 0 ? b.low : b.close;
    const h = Number.isFinite(b.high) && b.high > 0 ? b.high : b.close;
    if (!Number.isFinite(l) || !Number.isFinite(h)) continue;
    if (l < lo) lo = l;
    if (h > hi) hi = h;
    n++;
  }
  if (!n || !Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { lo: 0, hi: 1 };
  }
  if (hi < lo) {
    const t = hi;
    hi = lo;
    lo = t;
  }
  if (hi - lo < 1e-9) {
    const c = (hi + lo) / 2;
    const d = Math.max(0.01, Math.abs(c) * 5e-3);
    lo = c - d;
    hi = c + d;
  }
  const pad = (hi - lo) * 0.06;
  return { lo: lo - pad, hi: hi + pad };
}
function clampRange(n, i0, i1) {
  let a = Math.max(0, Math.min(n, Math.floor(i0)));
  let b = Math.max(0, Math.min(n, Math.floor(i1)));
  if (b < a) {
    const t = a;
    a = b;
    b = t;
  }
  if (b === a) b = Math.min(n, a + 1);
  if (b === a) b = a + 1;
  return [a, b];
}
function makeGeomFrom(rect, bars2, i0, i1, lo, hi) {
  const x = rect.x;
  const y = rect.y;
  const w = Math.max(1, rect.w);
  const h = Math.max(1, rect.h);
  const a = i0;
  const b = Math.max(i1, i0 + 1);
  const span = Math.max(1, b - a);
  let l = Number.isFinite(lo) ? lo : 0;
  let u = Number.isFinite(hi) ? hi : l + 1;
  if (u <= l) {
    const c = (l + u) / 2;
    const d = Math.max(0.01, Math.abs(c) * 0.01);
    l = c - d;
    u = c + d;
  }
  const bw = w / span;
  const ky = h / (u - l);
  return {
    x,
    y,
    w,
    h,
    i0: a,
    i1: b,
    bars: bars2,
    lo: l,
    hi: u,
    bw,
    ky,
    xOf(i) {
      return x + (i - a + 0.5) * bw;
    },
    yOf(p) {
      return y + (u - p) * ky;
    },
    priceOf(yy) {
      return u - (yy - y) / ky;
    },
    idxOf(xx) {
      return clamp2(a + Math.floor((xx - x) / bw), a, b - 1);
    }
  };
}
function makeGeom(rect, bars2, i0, i1) {
  const [a, b] = clampRange(bars2.length, i0, i1);
  const { lo, hi } = priceRange(bars2, a, b);
  return makeGeomFrom(rect, bars2, a, b, lo, hi);
}
var init_scales = __esm({
  "src/chart/scales.ts"() {
    "use strict";
  }
});

// src/chart/theme.ts
function themeOf(name) {
  return name === "light" ? LIGHT_THEME : DARK_THEME;
}
function withAlpha(color, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  if (c.startsWith("#")) {
    let hex = c.slice(1);
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a})`;
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a})`;
    }
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (m) {
    const parts = m[1].split(",").map((s) => s.trim());
    const r = parts[0] ?? "0";
    const g = parts[1] ?? "0";
    const b = parts[2] ?? "0";
    return `rgba(${r},${g},${b},${a})`;
  }
  return c;
}
var DARK_THEME, LIGHT_THEME;
var init_theme = __esm({
  "src/chart/theme.ts"() {
    "use strict";
    DARK_THEME = {
      up: "#F23645",
      down: "#089981",
      primary: "#5F92FF",
      grid: "rgba(255,255,255,.055)",
      axis: "rgba(255,255,255,.10)",
      text: "#EEF1F5",
      textSub: "#B6BFC9",
      textWeak: "#2D343D",
      canvasBg: "#0E1218",
      panelBg: "#151A22",
      bgLow: "#151A22",
      bgHigh: "#1B2027",
      bgHighest: "#202730",
      bgDarkest: "#0B0E14",
      crosshair: "rgba(238,241,245,.45)",
      crosshairLabel: "#2D343D",
      crosshairText: "#EEF1F5",
      volumeUp: "rgba(242,54,69,.75)",
      volumeDown: "rgba(8,153,129,.75)",
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      fontMono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace',
      series: ["#5F92FF", "#FBBF24", "#A78BFA", "#22C55E", "#F97316"],
      overlay: ["#FBBF24", "#60A5FA", "#A78BFA", "#22C55E", "#F97316", "#3DA5FF", "#EF4444"],
      indicator: {
        dif: "#F2F3F5",
        dea: "#F0A020",
        hist: "#F23645",
        band: "#5F92FF",
        vol: "#3D7EFF",
        ma: "#F0A020",
        ma5: "#F0A020",
        ma10: "#8A8F99",
        k: "#F2F3F5",
        d: "#F0A020",
        j: "#5F92FF",
        up: "#089981",
        down: "#F23645",
        flow: "#5F92FF",
        cum: "#F0A020",
        chanBi: "#F23645",
        chanDu: "#FBBF24",
        chanZhong: "#A78BFA",
        chanTrade: "#22C55E"
      },
      // 象限色沿用原版引擎的 RGB（深色底上是原样 1:1）
      quad: {
        leading: "rgb(255,0,0)",
        improving: "rgb(0,255,0)",
        lagging: "rgb(204,51,255)",
        weakening: "rgb(51,153,255)"
      },
      tipBg: "rgba(12,18,30,.92)",
      tipBorder: "rgba(255,255,255,.14)",
      tipText: "#E6EDF7",
      tipTextSub: "#9FB0C9"
    };
    LIGHT_THEME = {
      up: "#E23A45",
      down: "#0A9B80",
      primary: "#3A7BFF",
      grid: "rgba(0,0,0,.06)",
      axis: "rgba(0,0,0,.14)",
      text: "#1B2027",
      textSub: "#5C6673",
      textWeak: "#B9C0C9",
      canvasBg: "#FFFFFF",
      panelBg: "#F5F7FA",
      bgLow: "#F5F7FA",
      bgHigh: "#EDF0F4",
      bgHighest: "#E7EBF0",
      bgDarkest: "#DFE4EA",
      crosshair: "rgba(27,32,39,.45)",
      crosshairLabel: "#5C6673",
      crosshairText: "#FFFFFF",
      volumeUp: "rgba(226,58,69,.7)",
      volumeDown: "rgba(10,155,128,.7)",
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      fontMono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace',
      /*
       * 浅色底上的深色变体（对照度实测 / WCAG 1.4.11 与 1.4.3）：
       *   #3A7BFF 3.85  #B45309 5.02  #7C3AED 5.70  #0E8A46 4.43  #D9540A 4.02
       *   （均为白底 #FFFFFF 上的实测值）
       */
      series: ["#3A7BFF", "#B45309", "#7C3AED", "#0E8A46", "#D9540A"],
      overlay: ["#B45309", "#3A7BFF", "#7C3AED", "#0E8A46", "#D9540A", "#0E7490", "#C9243A"],
      indicator: {
        dif: "#334155",
        dea: "#B45309",
        hist: "#C9243A",
        band: "#3A7BFF",
        vol: "#3A7BFF",
        ma: "#B45309",
        ma5: "#B45309",
        ma10: "#64748B",
        k: "#334155",
        d: "#B45309",
        j: "#2F6FE0",
        up: "#0E8A46",
        down: "#C9243A",
        flow: "#3A7BFF",
        cum: "#B45309",
        chanBi: "#C9243A",
        chanDu: "#B45309",
        chanZhong: "#7C3AED",
        chanTrade: "#0E8A46"
      },
      // 原版象限色在白底上会消失（绿 rgb(0,255,0) 只有 1.37:1），浅色主题改用等价深色变体
      quad: {
        leading: "#C81E24",
        improving: "#0B7A3D",
        lagging: "#A21BB8",
        weakening: "#1D63C7"
      },
      tipBg: "rgba(255,255,255,.96)",
      tipBorder: "rgba(15,23,42,.16)",
      tipText: "#16203A",
      tipTextSub: "#4A5872"
    };
  }
});

// src/chart/candles.ts
function bodyWidth(bw) {
  const b = Math.max(0, bw);
  return Math.max(1, Math.floor(b - Math.max(1, b * 0.3)));
}
function drawCandles(ctx, geom, style, theme, opts) {
  if (style === "hidden") return;
  if (style === "area") {
    drawAreaChart(ctx, geom, theme);
    return;
  }
  const bg = opts?.bg ?? theme.canvasBg;
  const bars2 = geom.bars;
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars2[i];
    if (!isValidBar(b)) continue;
    const up = b.close >= b.open;
    const color = up ? theme.up : theme.down;
    if (style === "hollow") {
      drawHollowCandle(ctx, geom, b, i, color, bg);
    } else {
      drawOhlcCandle(ctx, geom, b, i, color);
    }
  }
}
function drawHollowCandle(ctx, geom, b, i, color, bg) {
  const bodyW = bodyWidth(geom.bw);
  const pad = Math.round((bodyW - 1) / 2);
  const isUp = b.close >= b.open;
  const cx = Math.round(geom.xOf(i));
  const yH = geom.yOf(b.high);
  const yL = geom.yOf(b.low);
  const yO = geom.yOf(b.open);
  const yC = geom.yOf(b.close);
  const top = Math.min(yO, yC);
  const hgt = Math.max(1, Math.abs(yC - yO));
  ctx.fillStyle = color;
  ctx.fillRect(cx, yH, 1, Math.max(1, yL - yH));
  ctx.fillRect(cx - pad, top, bodyW, hgt);
  if (isUp && bodyW >= 5 && hgt >= 3) {
    ctx.fillStyle = bg;
    ctx.fillRect(cx - pad + 1, top + 1, bodyW - 2, hgt - 2);
  }
}
function drawOhlcCandle(ctx, geom, b, i, color) {
  const cx = Math.round(geom.xOf(i));
  const yH = geom.yOf(b.high);
  const yL = geom.yOf(b.low);
  const tick2 = Math.max(1, Math.floor(bodyWidth(geom.bw) / 2));
  ctx.fillStyle = color;
  ctx.fillRect(cx, yH, 1, Math.max(1, yL - yH));
  ctx.fillRect(cx - tick2, Math.round(geom.yOf(b.open)), tick2, 1);
  ctx.fillRect(cx, Math.round(geom.yOf(b.close)), tick2, 1);
}
function drawAreaChart(ctx, geom, theme) {
  const bars2 = geom.bars;
  const pts = [];
  let last = null;
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars2[i];
    if (!isValidBar(b)) continue;
    pts.push(geom.xOf(i), geom.yOf(b.close));
    last = b;
  }
  if (pts.length < 4) return;
  const up = !last || last.close >= last.open;
  const color = up ? theme.up : theme.down;
  const base = geom.y + geom.h;
  const grad = ctx.createLinearGradient(0, geom.y, 0, base);
  grad.addColorStop(0, withAlpha(color, 0.32));
  grad.addColorStop(1, withAlpha(color, 0));
  ctx.beginPath();
  ctx.moveTo(pts[0], base);
  for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.lineTo(pts[pts.length - 2], base);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}
function drawVolume(ctx, geom, theme) {
  const bars2 = geom.bars;
  const bodyW = bodyWidth(geom.bw);
  const base = geom.yOf(0);
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars2[i];
    if (!isValidBar(b)) continue;
    const v = Number.isFinite(b.volume) ? b.volume : 0;
    if (v <= 0) continue;
    const y = geom.yOf(v);
    const h = Math.max(1, base - y);
    const x = Math.round(geom.xOf(i) - bodyW / 2);
    ctx.fillStyle = b.close >= b.open ? theme.volumeUp : theme.volumeDown;
    ctx.fillRect(x, base - h, bodyW, h);
  }
}
var init_candles = __esm({
  "src/chart/candles.ts"() {
    "use strict";
    init_scales();
    init_theme();
  }
});

// src/chart/chart.ts
function computeLayout(w, h, spec) {
  const contentW = Math.max(1, w - AXIS_W);
  const contentH = Math.max(1, h - AXIS_H);
  const MAIN_MIN = 60;
  const subHeights = spec.subPanes.map((p) => Math.max(40, p.height || 80));
  let subTotal = subHeights.reduce((s, x) => s + x, 0);
  let volH = spec.showVolume ? Math.round(Math.min(120, Math.max(36, contentH * 0.18))) : 0;
  const MIN_SUB = 20;
  const VOL_MIN = 24;
  const space = contentH - MAIN_MIN;
  const scaleSubs = (budget) => {
    if (subTotal <= 0) return;
    const k = budget / subTotal;
    for (let i = 0; i < subHeights.length; i++) {
      subHeights[i] = Math.max(MIN_SUB, Math.round(subHeights[i] * k));
    }
    subTotal = subHeights.reduce((s, x) => s + x, 0);
    if (subTotal > budget) {
      const k2 = budget / subTotal;
      for (let i = 0; i < subHeights.length; i++) {
        subHeights[i] = Math.round(subHeights[i] * k2);
      }
      subTotal = subHeights.reduce((s, x) => s + x, 0);
    }
  };
  if (subTotal + volH > space) {
    const subMinTotal = spec.subPanes.length * MIN_SUB;
    if (subMinTotal + VOL_MIN <= space) {
      volH = Math.min(volH, Math.max(VOL_MIN, space - subMinTotal));
      scaleSubs(space - volH);
    } else {
      volH = 0;
      scaleSubs(space);
    }
  }
  const mainH = Math.min(contentH, Math.max(MAIN_MIN, contentH - volH - subTotal));
  const main = { x: 0, y: 0, w: contentW, h: mainH };
  let y = mainH;
  let vol = null;
  if (spec.showVolume && volH > 0) {
    vol = { x: 0, y, w: contentW, h: volH };
    y += volH;
  }
  const subs2 = [];
  spec.subPanes.forEach((p, i) => {
    const ph = Math.max(0, subHeights[i] ?? 0);
    if (ph <= 0) return;
    const th = ph >= 30 ? SUB_TITLE_H : Math.max(8, Math.floor(ph * 0.4));
    subs2.push({
      spec: p,
      rect: { x: 0, y, w: contentW, h: Math.max(0, ph - th) },
      height: ph,
      titleH: th
    });
    y += ph;
  });
  return { main, vol, subs: subs2, contentH };
}
function fmtMD(t) {
  const d = new Date(t);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}
function fmtVol(v) {
  const n = Number.isFinite(v) ? v : 0;
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)}\u4EBF\u624B`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(2)}\u4E07\u624B`;
  return `${Math.round(n)}\u624B`;
}
function seriesRange(series, i0, i1) {
  let lo = Infinity;
  let hi = -Infinity;
  const eat = (arr) => {
    if (!arr) return;
    for (let i = i0; i < i1; i++) {
      const v = arr[i];
      if (v == null || !Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  };
  for (const s of series) {
    eat(s.data);
    eat(s.data2);
    const base = s.baseline ?? (s.kind === "histogram" ? 0 : void 0);
    if (base != null && Number.isFinite(base)) {
      if (base < lo) lo = base;
      if (base > hi) hi = base;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1 };
  if (hi - lo < 1e-9) {
    const c = (hi + lo) / 2;
    const d = Math.max(0.01, Math.abs(c) * 0.01);
    lo = c - d;
    hi = c + d;
  }
  const pad = (hi - lo) * 0.08;
  return { lo: lo - pad, hi: hi + pad };
}
function drawSeries(ctx, s, geom, theme, scale) {
  const data = s.data || [];
  const kind = s.kind || "line";
  const color = s.color || theme.primary;
  const width = s.width ?? 1.4;
  const i0 = geom.i0;
  const i1 = geom.i1;
  const val = (i) => {
    const v = data[i];
    return v == null || !Number.isFinite(v) ? null : v;
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  switch (kind) {
    case "histogram": {
      const base = s.baseline ?? geom.lo;
      const bodyW = Math.max(1, Math.floor(geom.bw * 0.7));
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        const y = geom.yOf(v);
        const y0 = geom.yOf(base);
        const top = Math.min(y, y0);
        const h = Math.max(1, Math.abs(y0 - y));
        const x = Math.round(geom.xOf(i) - bodyW / 2);
        ctx.fillRect(x, top, bodyW, h);
      }
      break;
    }
    case "points": {
      const r = Math.max(1.5, width);
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        ctx.beginPath();
        ctx.arc(geom.xOf(i), geom.yOf(v), r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "band": {
      const lower = s.data2;
      if (!lower) {
        drawLine(ctx, geom, data, color, width, scale);
        break;
      }
      ctx.beginPath();
      let started = false;
      for (let i = i0; i < i1; i++) {
        const v = data[i];
        if (v == null) continue;
        const x = geom.xOf(i);
        if (!started) {
          ctx.moveTo(x, geom.yOf(v));
          started = true;
        } else ctx.lineTo(x, geom.yOf(v));
      }
      if (!started) break;
      for (let i = i1 - 1; i >= i0; i--) {
        const v = lower[i];
        if (v == null) continue;
        ctx.lineTo(geom.xOf(i), geom.yOf(v));
      }
      ctx.closePath();
      ctx.fillStyle = s.fill || withAlpha(color, 0.16);
      ctx.fill();
      drawLine(ctx, geom, data, color, width, scale);
      drawLine(ctx, geom, lower, color, width, scale);
      break;
    }
    case "step": {
      ctx.beginPath();
      let started = false;
      let prevY = 0;
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) {
          started = false;
          continue;
        }
        const x = geom.xOf(i);
        const y = geom.yOf(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        }
        prevY = y;
      }
      ctx.stroke();
      break;
    }
    case "area": {
      const base = s.baseline ?? geom.lo;
      const y0 = geom.yOf(base);
      ctx.beginPath();
      let started = false;
      let firstX = 0;
      let lastX = 0;
      for (let i = i0; i < i1; i++) {
        const v = val(i);
        if (v == null) continue;
        const x = geom.xOf(i);
        const y = geom.yOf(v);
        if (!started) {
          firstX = x;
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
        lastX = x;
      }
      if (!started) break;
      const grad = ctx.createLinearGradient(0, geom.y, 0, geom.y + geom.h);
      grad.addColorStop(0, withAlpha(color, 0.28));
      grad.addColorStop(1, withAlpha(color, 0));
      ctx.save();
      ctx.lineTo(lastX, y0);
      ctx.lineTo(firstX, y0);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
      drawLine(ctx, geom, data, color, width, scale);
      break;
    }
    case "line":
    default: {
      drawLine(ctx, geom, data, color, width, scale);
      break;
    }
  }
  ctx.restore();
}
function drawLine(ctx, geom, data, color, width, scale) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  let started = false;
  for (let i = geom.i0; i < geom.i1; i++) {
    const v = data[i];
    if (v == null || !Number.isFinite(v)) {
      started = false;
      continue;
    }
    const x = pxAlign.px(geom.xOf(i), scale);
    const y = pxAlign.px(geom.yOf(v), scale);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}
function createChart(container, opts) {
  const spec = {
    bars: [],
    overlays: [],
    subPanes: [],
    style: opts?.style ?? "hollow",
    showVolume: opts?.showVolume ?? true,
    showGrid: true,
    theme: opts?.theme ?? "dark"
  };
  let range2 = { i0: 0, i1: 0 };
  let userAdjusted = false;
  let crosshair = null;
  const listeners = /* @__PURE__ */ new Set();
  let destroyed = false;
  const stage = createStage(container, { interactive: true, animated: true });
  function defaultCount(n) {
    const w = stage.w || 640;
    const fit = Math.floor((w - AXIS_W) / 7);
    return Math.max(20, Math.min(DEFAULT_BARS, n, fit));
  }
  function currentGeom() {
    const w = stage.w;
    const h = stage.h;
    if (!w || !h) return null;
    const layout = computeLayout(w, h, spec);
    return makeGeom(layout.main, spec.bars, range2.i0, range2.i1);
  }
  function emit(type, data) {
    listeners.forEach((cb) => {
      try {
        cb({ type, data });
      } catch (err) {
        console.error("[chart] \u4E8B\u4EF6\u56DE\u8C03\u5F02\u5E38", err);
      }
    });
  }
  function setRangeInternal(i0, i1) {
    const n = spec.bars.length;
    let a = Math.max(0, Math.min(n, Math.floor(i0)));
    let b = Math.max(0, Math.min(n, Math.floor(i1)));
    if (b < a) {
      const t = a;
      a = b;
      b = t;
    }
    if (b === a) b = Math.min(n, a + 1);
    if (b === a) b = a + 1;
    range2 = { i0: a, i1: b };
    stage.invalidate();
  }
  function render24(ctx, w, h) {
    const theme = themeOf(spec.theme);
    const scale = stage.scale;
    const layout = computeLayout(w, h, spec);
    const geom = makeGeom(layout.main, spec.bars, range2.i0, range2.i1);
    const bars2 = spec.bars;
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, w, h);
    if (layout.vol) {
      ctx.fillStyle = theme.panelBg;
      ctx.fillRect(layout.vol.x, layout.vol.y, layout.vol.w, layout.vol.h);
    }
    for (const s of layout.subs) {
      ctx.fillStyle = theme.panelBg;
      ctx.fillRect(s.rect.x, s.rect.y, s.rect.w, s.rect.h);
    }
    if (spec.showGrid) {
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = pxAlign.hair(scale);
      ctx.beginPath();
      for (let k = 0; k <= 4; k++) {
        const y = pxAlign.ln(geom.y + geom.h * k / 4, scale);
        ctx.moveTo(geom.x, y);
        ctx.lineTo(geom.x + geom.w, y);
      }
      ctx.stroke();
    }
    if (spec.style === "area") {
      drawAreaChart(ctx, geom, theme);
    } else {
      drawCandles(ctx, geom, spec.style, theme, { bg: theme.canvasBg });
    }
    const helpers = {
      px: (e) => pxAlign.px(e, scale),
      ln: (e) => pxAlign.ln(e, scale)
    };
    for (const ov of spec.overlays) {
      if (ov.series && ov.series.length) {
        const sub = layout.subs[0];
        for (const s of ov.series) {
          if (s.panel === "sub" && sub) {
            const r = seriesRange(sub.spec.series, range2.i0, range2.i1);
            const sg = makeGeomFrom(sub.rect, bars2, range2.i0, range2.i1, r.lo, r.hi);
            drawSeries(ctx, s, sg, theme, scale);
          } else {
            drawSeries(ctx, s, geom, theme, scale);
          }
        }
      }
      if (ov.draw) {
        try {
          ov.draw(ctx, geom, helpers);
        } catch (err) {
          console.error("[chart] overlay \u7ED8\u5236\u5F02\u5E38", ov.id, err);
        }
      }
    }
    if (layout.vol) {
      let maxV = 0;
      for (let i = range2.i0; i < range2.i1; i++) {
        const b = bars2[i];
        if (b && Number.isFinite(b.volume) && b.volume > maxV) maxV = b.volume;
      }
      const vg = makeGeomFrom(
        layout.vol,
        bars2,
        range2.i0,
        range2.i1,
        0,
        maxV > 0 ? maxV : 1
      );
      drawVolume(ctx, vg, theme);
      ctx.fillStyle = theme.textSub;
      ctx.font = `10px ${theme.fontFamily}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("\u6210\u4EA4\u91CF", layout.vol.x + 6, layout.vol.y + 3);
    }
    for (const slot of layout.subs) {
      const r = seriesRange(slot.spec.series, range2.i0, range2.i1);
      const sg = makeGeomFrom(
        slot.rect,
        bars2,
        range2.i0,
        range2.i1,
        r.lo,
        r.hi
      );
      if (spec.showGrid) {
        ctx.strokeStyle = theme.grid;
        ctx.lineWidth = pxAlign.hair(scale);
        ctx.beginPath();
        for (let k = 0; k <= 2; k++) {
          const y = pxAlign.ln(sg.y + sg.h * k / 2, scale);
          ctx.moveTo(sg.x, y);
          ctx.lineTo(sg.x + sg.w, y);
        }
        ctx.stroke();
      }
      for (const s of slot.spec.series) {
        drawSeries(ctx, s, sg, theme, scale);
      }
      ctx.fillStyle = theme.textSub;
      ctx.font = `10px ${theme.fontFamily}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(slot.spec.title, slot.rect.x + 6, slot.rect.y + 3);
      ctx.font = `9px ${theme.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(r.hi.toFixed(2), w - 5, sg.y + 2);
      if (sg.h >= 26) {
        ctx.fillText(r.lo.toFixed(2), w - 5, sg.y + sg.h - 12);
      }
    }
    ctx.fillStyle = theme.textSub;
    ctx.font = `9px ${theme.fontMono}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let k = 0; k <= 4; k++) {
      const y = geom.y + geom.h * k / 4;
      const price = geom.priceOf(y);
      ctx.fillText(price.toFixed(2), w - 4, y);
    }
    const axisTop = h - AXIS_H;
    ctx.strokeStyle = theme.axis;
    ctx.lineWidth = pxAlign.hair(scale);
    ctx.beginPath();
    ctx.moveTo(0, pxAlign.ln(axisTop, scale));
    ctx.lineTo(w, pxAlign.ln(axisTop, scale));
    ctx.stroke();
    const count = Math.max(1, geom.i1 - geom.i0);
    const step = Math.max(1, Math.ceil(count / 6));
    ctx.font = `10px ${theme.fontMono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = geom.i0; i < geom.i1; i += step) {
      const b = bars2[i];
      if (!b) continue;
      const x = pxAlign.px(geom.xOf(i), scale);
      if (spec.showGrid) {
        ctx.strokeStyle = theme.grid;
        ctx.beginPath();
        ctx.moveTo(x, geom.y);
        ctx.lineTo(x, geom.y + geom.h);
        ctx.stroke();
      }
      ctx.strokeStyle = theme.axis;
      ctx.beginPath();
      ctx.moveTo(x, axisTop);
      ctx.lineTo(x, axisTop + 4);
      ctx.stroke();
      if (crosshair && Math.abs(x - crosshair.x) < 34) continue;
      ctx.fillStyle = theme.textSub;
      ctx.fillText(fmtMD(b.t), x, axisTop + 5);
    }
    drawLegend(ctx, geom, theme, scale);
    if (crosshair) {
      drawCrosshair(ctx, geom, layout, theme, scale, w, h);
    }
  }
  function drawLegend(ctx, geom, theme, scale) {
    const items = [];
    for (const ov of spec.overlays) {
      for (const s of ov.series || []) {
        const arr = s.data;
        let last = null;
        for (let i = range2.i1 - 1; i >= range2.i0; i--) {
          const v = arr?.[i];
          if (v != null && Number.isFinite(v)) {
            last = v;
            break;
          }
        }
        items.push(`${s.name}${last == null ? "" : ` ${last.toFixed(2)}`}`);
      }
    }
    if (!items.length) return;
    ctx.font = `10px ${theme.fontFamily}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const limitX = geom.x + geom.w - 60;
    const startX = geom.x + 6;
    const MAX_ROWS = 3;
    const rows = [];
    let cur = [];
    let x = startX;
    let truncated = false;
    for (const it of items) {
      const tw = ctx.measureText(it).width;
      if (x > startX && x + tw > limitX) {
        if (rows.length + 1 >= MAX_ROWS) {
          truncated = true;
          break;
        }
        rows.push(cur);
        cur = [];
        x = startX;
      }
      cur.push({ text: it, x });
      x += tw + 12;
    }
    if (cur.length) rows.push(cur);
    const lineH = 12;
    rows.forEach((r, ri) => {
      const y = geom.y + 4 + ri * lineH;
      let right = startX;
      for (const it of r) right = Math.max(right, it.x + ctx.measureText(it.text).width);
      ctx.save();
      ctx.globalAlpha = 0.62;
      ctx.fillStyle = theme.canvasBg;
      ctx.fillRect(startX - 3, y - 1, right - startX + 6, lineH);
      ctx.restore();
      ctx.fillStyle = theme.textSub;
      for (const it of r) ctx.fillText(it.text, it.x, y);
    });
    if (truncated) {
      const last = rows[rows.length - 1];
      const lastItem = last[last.length - 1];
      const y = geom.y + 4 + (rows.length - 1) * lineH;
      ctx.fillStyle = theme.textSub;
      ctx.fillText("\u2026", lastItem.x + ctx.measureText(lastItem.text).width + 12, y);
    }
  }
  function drawCrosshair(ctx, geom, layout, theme, scale, w, h) {
    if (!crosshair) return;
    const ch = crosshair;
    const bottom = layout.vol ? layout.vol.y + layout.vol.h : geom.y + geom.h;
    ctx.strokeStyle = theme.crosshair;
    ctx.lineWidth = pxAlign.hair(scale);
    ctx.setLineDash([4, 3]);
    const cx = pxAlign.ln(ch.x, scale);
    ctx.beginPath();
    ctx.moveTo(cx, geom.y);
    ctx.lineTo(cx, bottom);
    ctx.stroke();
    if (ch.y >= geom.y && ch.y <= geom.y + geom.h) {
      const cy = pxAlign.ln(ch.y, scale);
      ctx.beginPath();
      ctx.moveTo(geom.x, cy);
      ctx.lineTo(geom.x + geom.w, cy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (ch.y >= geom.y && ch.y <= geom.y + geom.h) {
      const price = geom.priceOf(ch.y);
      drawTag(
        ctx,
        w - AXIS_W + 2,
        ch.y,
        price.toFixed(2),
        theme,
        scale,
        "right"
      );
    }
    const bar = spec.bars[ch.i];
    if (bar) {
      drawTag(
        ctx,
        ch.x,
        h - AXIS_H + 2,
        fmtMD(bar.t),
        theme,
        scale,
        "center"
      );
    }
    const b = spec.bars[ch.i];
    if (b) {
      const pct2 = Number.isFinite(b.pct) ? b.pct : 0;
      const txt = `\u5F00 ${b.open.toFixed(2)}  \u9AD8 ${b.high.toFixed(2)}  \u4F4E ${b.low.toFixed(2)}  \u6536 ${b.close.toFixed(2)}  \u91CF ${fmtVol(b.volume)}  ${pct2 >= 0 ? "+" : ""}${pct2.toFixed(2)}%`;
      ctx.font = `11px ${theme.fontFamily}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = theme.text;
      ctx.fillText(txt, geom.x + 6, geom.y + 20);
    }
  }
  function drawTag(ctx, x, y, text, theme, scale, align) {
    ctx.font = `10px ${theme.fontMono}`;
    const tw = ctx.measureText(text).width;
    const padX = 4;
    const hgt = 14;
    let left = x - padX;
    if (align === "center") left = x - tw / 2 - padX;
    else if (align === "right") left = x - tw - padX * 2;
    const top = y - hgt / 2;
    ctx.fillStyle = theme.crosshairLabel;
    ctx.fillRect(left, top, tw + padX * 2, hgt);
    ctx.fillStyle = theme.crosshairText;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left + padX, top + hgt / 2);
  }
  const pointers = /* @__PURE__ */ new Map();
  let drag = null;
  let pinch = null;
  let longPressTimer = 0;
  function applyZoom(px, newCount) {
    const geom = currentGeom();
    const n = spec.bars.length;
    if (!geom || !n) return;
    const count = geom.i1 - geom.i0;
    const next = clamp2(Math.round(newCount), MIN_BARS, Math.max(MIN_BARS, n));
    const rel = clamp2((px - geom.x) / geom.w, 0, 1);
    const anchor = geom.i0 + rel * count;
    let i0 = Math.round(anchor - rel * next);
    let i1 = i0 + next;
    if (i0 < 0) {
      i0 = 0;
      i1 = next;
    }
    if (i1 > n) {
      i1 = n;
      i0 = Math.max(0, n - next);
    }
    setRangeInternal(i0, i1);
    userAdjusted = true;
    emit("zoom", { i0, i1, count: next, anchor });
  }
  function updateCrosshair(x, y) {
    const geom = currentGeom();
    if (!geom || !spec.bars.length) return;
    if (x < geom.x || x > geom.x + geom.w) {
      if (crosshair) {
        crosshair = null;
        stage.invalidate();
        emit("crosshair", null);
      }
      return;
    }
    const i = geom.idxOf(x);
    crosshair = { x, y, i };
    stage.invalidate();
    emit("crosshair", {
      i,
      bar: spec.bars[i] || null,
      x,
      y,
      price: geom.priceOf(y)
    });
  }
  function onPointer(e) {
    switch (e.type) {
      case "pointerdown": {
        pointers.set(e.pointerId, { x: e.x, y: e.y });
        if (pointers.size === 2) {
          const [a, b] = Array.from(pointers.values());
          pinch = {
            dist: Math.hypot(a.x - b.x, a.y - b.y),
            count: range2.i1 - range2.i0
          };
          drag = null;
          return;
        }
        drag = { x: e.x, y: e.y, i0: range2.i0, i1: range2.i1, moved: false };
        try {
          const pe = e.original;
          if (pe && typeof pe.pointerId === "number" && stage.canvas.setPointerCapture) {
            stage.canvas.setPointerCapture(pe.pointerId);
          }
        } catch {
        }
        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
          const geom = currentGeom();
          const i = geom ? geom.idxOf(e.x) : 0;
          emit("longpress", { i, bar: spec.bars[i] || null, x: e.x, y: e.y });
        }, LONG_PRESS_MS);
        break;
      }
      case "pointermove": {
        if (pointers.has(e.pointerId)) {
          pointers.set(e.pointerId, { x: e.x, y: e.y });
        }
        if (pointers.size === 2 && pinch) {
          const [a, b] = Array.from(pointers.values());
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch.dist > 0 && dist > 0) {
            const factor = pinch.dist / dist;
            applyZoom((a.x + b.x) / 2, Math.round(pinch.count * factor));
          }
          updateCrosshair(e.x, e.y);
          return;
        }
        if (drag) {
          const geom = currentGeom();
          if (geom) {
            const dx = e.x - drag.x;
            const dy = e.y - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) > MOVE_TOL) {
              drag.moved = true;
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = 0;
              }
            }
            if (drag.moved) {
              const shift = Math.round(-dx / geom.bw);
              if (shift !== 0) {
                const n = spec.bars.length;
                let i0 = drag.i0 + shift;
                let i1 = drag.i1 + shift;
                if (i0 < 0) {
                  const d = -i0;
                  i0 = 0;
                  i1 = Math.min(n, i1 + d);
                }
                if (i1 > n) {
                  const d = i1 - n;
                  i1 = n;
                  i0 = Math.max(0, i0 - d);
                }
                setRangeInternal(i0, i1);
                userAdjusted = true;
                emit("pan", { i0, i1 });
              }
            }
          }
        }
        updateCrosshair(e.x, e.y);
        break;
      }
      case "pointerup":
      case "pointercancel": {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = null;
        if (longPressTimer) {
          clearTimeout(longPressTimer);
          longPressTimer = 0;
        }
        if (drag) {
          if (!drag.moved && e.type === "pointerup") {
            const geom = currentGeom();
            const i = geom ? geom.idxOf(e.x) : 0;
            emit("click", {
              i,
              bar: spec.bars[i] || null,
              x: e.x,
              y: e.y
            });
          }
          drag = null;
        }
        break;
      }
      case "dblclick": {
        const geom = currentGeom();
        if (!geom || !spec.bars.length) break;
        if (e.x < geom.x || e.x > geom.x + geom.w) break;
        const i = geom.idxOf(e.x);
        emit("dblclick", {
          i,
          bar: spec.bars[i] || null,
          x: e.x,
          y: e.y
        });
        break;
      }
      case "pointerleave": {
        if (crosshair) {
          crosshair = null;
          stage.invalidate();
          emit("crosshair", null);
        }
        break;
      }
      case "wheel": {
        const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
        const geom = currentGeom();
        const count = geom ? geom.i1 - geom.i0 : 0;
        applyZoom(e.x, Math.round(count * factor));
        break;
      }
      default:
        break;
    }
  }
  const offPointer = stage.onPointer(onPointer);
  stage.onPaint((ctx, w, h) => {
    if (!destroyed) render24(ctx, w, h);
  });
  stage.onResize(() => {
    if (userAdjusted || destroyed) return;
    const n = spec.bars.length;
    if (!n) return;
    const count = defaultCount(n);
    range2 = { i0: Math.max(0, n - count), i1: n };
  });
  const handle = {
    setData(bars2) {
      const prevLen = spec.bars.length;
      const prevCount = range2.i1 - range2.i0;
      const wasAtEnd = range2.i1 >= prevLen;
      spec.bars = bars2 || [];
      const n = spec.bars.length;
      if (wasAtEnd) {
        const count = Math.max(1, prevCount || defaultCount(n));
        range2 = { i0: Math.max(0, n - count), i1: n };
      } else {
        range2 = { i0: Math.min(range2.i0, n), i1: Math.min(range2.i1, n) };
        if (range2.i1 <= range2.i0) range2 = { i0: Math.max(0, n - 1), i1: n };
      }
      stage.invalidate();
    },
    setSpec(patch) {
      if (!patch) return;
      Object.assign(spec, patch);
      stage.invalidate();
    },
    getGeom() {
      return currentGeom();
    },
    setRange(i0, i1) {
      setRangeInternal(i0, i1);
    },
    getRange() {
      return { i0: range2.i0, i1: range2.i1 };
    },
    resetRange() {
      const n = spec.bars.length;
      const count = defaultCount(n);
      userAdjusted = false;
      range2 = { i0: Math.max(0, n - count), i1: n };
      stage.invalidate();
    },
    resize() {
      stage.resize();
    },
    destroy() {
      destroyed = true;
      if (longPressTimer) clearTimeout(longPressTimer);
      longPressTimer = 0;
      offPointer();
      listeners.clear();
      stage.destroy();
    },
    on(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    }
  };
  stage.start();
  return handle;
}
var AXIS_W, AXIS_H, SUB_TITLE_H, DEFAULT_BARS, MIN_BARS, LONG_PRESS_MS, MOVE_TOL;
var init_chart = __esm({
  "src/chart/chart.ts"() {
    "use strict";
    init_stage();
    init_scales();
    init_candles();
    init_theme();
    AXIS_W = 56;
    AXIS_H = 18;
    SUB_TITLE_H = 14;
    DEFAULT_BARS = 120;
    MIN_BARS = 5;
    LONG_PRESS_MS = 500;
    MOVE_TOL = 3;
  }
});

// src/core/tscript.ts
function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "	" || c === "\r" || c === "\n") {
      i += 1;
      continue;
    }
    if (isDigit(c) || c === "." && isDigit(src[i + 1] ?? "")) {
      let j = i;
      while (j < src.length && (isDigit(src[j]) || src[j] === ".")) j += 1;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new Error(`\u65E0\u6CD5\u89E3\u6790\u7684\u6570\u5B57\u300C${src.slice(i, j)}\u300D`);
      out.push({ t: "num", v });
      i = j;
      continue;
    }
    if (isIdentStart(c)) {
      let j = i;
      while (j < src.length && isIdentPart(src[j])) j += 1;
      out.push({ t: "id", v: src.slice(i, j).toUpperCase() });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      out.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.includes(c)) {
      out.push({ t: "op", v: c });
      i += 1;
      continue;
    }
    throw new Error(`\u65E0\u6CD5\u8BC6\u522B\u7684\u5B57\u7B26\u300C${c}\u300D`);
  }
  out.push({ t: "eof" });
  return out;
}
function toSeries(v, n) {
  return v.kind === "num" ? new Array(n).fill(v.v) : v.s;
}
function asConst(v) {
  if (v.kind === "num") return v.v;
  const s = v.s;
  if (!s.length) return null;
  let first = null;
  for (const x of s) {
    if (x === null || !Number.isFinite(x)) return null;
    if (first === null) first = x;
    else if (first !== x) return null;
  }
  return first;
}
function zip(a, b, fn) {
  const n = Math.max(a.length, b.length);
  const out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x === null || x === void 0 || y === null || y === void 0) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out[i] = fn(x, y);
  }
  return out;
}
function map1(a, fn) {
  const out = new Array(a.length).fill(null);
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === null || x === void 0 || !Number.isFinite(x)) continue;
    out[i] = fn(x);
  }
  return out;
}
function windowValues(src, i, len) {
  if (len <= 0) return null;
  if (i < len - 1) return null;
  const out = [];
  for (let k = i - len + 1; k <= i; k++) {
    const v = src[k];
    if (v === null || v === void 0 || !Number.isFinite(v)) return null;
    out.push(v);
  }
  return out;
}
function baseEnv(bars2) {
  const n = bars2.length;
  const close2 = bars2.map((b) => Number.isFinite(b.close) ? b.close : null);
  const open = bars2.map((b) => Number.isFinite(b.open) ? b.open : null);
  const high = bars2.map((b) => Number.isFinite(b.high) ? b.high : null);
  const low = bars2.map((b) => Number.isFinite(b.low) ? b.low : null);
  const vol = bars2.map((b) => Number.isFinite(b.volume) ? b.volume : null);
  const amount = bars2.map((b) => Number.isFinite(b.amount) ? b.amount : null);
  const lc = close2.map((_, i) => i === 0 ? null : close2[i - 1]);
  const env = /* @__PURE__ */ new Map();
  env.set("CLOSE", close2);
  env.set("OPEN", open);
  env.set("HIGH", high);
  env.set("LOW", low);
  env.set("VOL", vol);
  env.set("VOLUME", vol);
  env.set("AMOUNT", amount);
  env.set("AMO", amount);
  env.set("LC", lc);
  env.set("C", close2);
  env.set("O", open);
  env.set("H", high);
  env.set("L", low);
  env.set("V", vol);
  return env;
}
function stripBlockComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}
function stripLineComment(line) {
  const idx = line.indexOf("//");
  return idx >= 0 ? line.slice(0, idx) : line;
}
function parseTscript(code) {
  const stmts = [];
  const errors = [];
  const lines = stripBlockComments(String(code ?? "")).split(/\r?\n/);
  let pane = "main";
  let group = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const directive = /^\s*\/\/\s*@pane\s*[:=]\s*(main|sub)\b/i.exec(raw);
    if (directive) {
      pane = directive[1].toLowerCase();
      group += 1;
      continue;
    }
    const body = stripLineComment(raw).trim();
    if (!body) continue;
    try {
      const parser = new Parser(tokenize(body));
      const stmt = parser.parseStatement();
      if (!stmt) continue;
      stmt.pane = pane;
      stmt.group = group;
      stmt.line = lineNo;
      stmts.push(stmt);
    } catch (e) {
      errors.push({ line: lineNo, message: e.message });
    }
  }
  return { stmts, errors };
}
function evalTscript(code, bars2) {
  const { stmts, errors } = parseTscript(code);
  const ev = new Evaluator(bars2);
  const outputs = [];
  for (const stmt of stmts) {
    try {
      const v = ev.evalNode(stmt.expr);
      const values = toSeries(v, bars2.length);
      ev.define(stmt.name, values);
      outputs.push({ name: stmt.name, pane: stmt.pane, group: stmt.group, values });
    } catch (e) {
      errors.push({ line: stmt.line, message: e.message });
      const empty2 = new Array(bars2.length).fill(null);
      ev.define(stmt.name, empty2);
      outputs.push({ name: stmt.name, pane: stmt.pane, group: stmt.group, values: empty2 });
    }
  }
  return { outputs, errors };
}
function tscriptOutputNames(code) {
  return parseTscript(code).stmts.map((s) => s.name);
}
var TWO_CHAR_OPS, ONE_CHAR_OPS, isDigit, isIdentStart, isIdentPart, Parser, NUM, num, ser, FUNCS, Evaluator;
var init_tscript = __esm({
  "src/core/tscript.ts"() {
    "use strict";
    TWO_CHAR_OPS = [">=", "<=", "==", "<>", "!=", "&&", "||"];
    ONE_CHAR_OPS = [">", "<", "=", "+", "-", "*", "/", "%", "(", ")", ",", ";", ":"];
    isDigit = (c) => c >= "0" && c <= "9";
    isIdentStart = (c) => /[A-Za-z_]/.test(c) || /[\u4e00-\u9fa5]/.test(c);
    isIdentPart = (c) => isIdentStart(c) || isDigit(c);
    Parser = class {
      constructor(toks) {
        this.toks = toks;
      }
      pos = 0;
      peek() {
        return this.toks[this.pos];
      }
      peekAt(offset) {
        return this.toks[Math.min(this.pos + offset, this.toks.length - 1)];
      }
      /**
       * 该标识符是否是**运算符关键字**而不是函数名。
       *
       * `AND` / `OR` / `NOT` 既能当二元运算符（`A>1 AND B>2`），
       * 也能当函数（`AND(A>1, B>2)`）——
       * 后面紧跟 `(` 时必须按函数解析，否则会把 `AND(` 的左括号吃掉。
       */
      isKeywordOp(name, offset = 0) {
        const t = this.peekAt(offset);
        if (t.t !== "id" || t.v !== name) return false;
        const next = this.peekAt(offset + 1);
        return !(next.t === "op" && next.v === "(");
      }
      next() {
        const t = this.toks[this.pos];
        if (t.t !== "eof") this.pos += 1;
        return t;
      }
      expectOp(op) {
        const t = this.next();
        if (t.t !== "op" || t.v !== op) {
          throw new Error(`\u7F3A\u5C11\u300C${op}\u300D`);
        }
      }
      isOp(op) {
        const t = this.peek();
        return t.t === "op" && t.v === op;
      }
      /** 解析一条语句：NAME : EXPR ; */
      parseStatement() {
        while (this.isOp(";")) this.next();
        const head = this.next();
        if (head.t === "eof") return null;
        if (head.t !== "id") throw new Error("\u8BED\u53E5\u5FC5\u987B\u4EE5\u300C\u8F93\u51FA\u540D:\u300D\u5F00\u5934");
        const name = head.v;
        this.expectOp(":");
        const expr = this.parseExpr();
        if (this.isOp(";")) this.next();
        return { name, expr, pane: "main", group: 0, line: 0 };
      }
      parseExpr() {
        return this.parseOr();
      }
      parseOr() {
        let l = this.parseAnd();
        for (; ; ) {
          const t = this.peek();
          if (this.isKeywordOp("OR")) {
            this.next();
            l = { k: "bin", op: "OR", l, r: this.parseAnd() };
            continue;
          }
          if (t.t === "op" && t.v === "||") {
            this.next();
            l = { k: "bin", op: "OR", l, r: this.parseAnd() };
            continue;
          }
          return l;
        }
      }
      parseAnd() {
        let l = this.parseCmp();
        for (; ; ) {
          const t = this.peek();
          if (this.isKeywordOp("AND")) {
            this.next();
            l = { k: "bin", op: "AND", l, r: this.parseCmp() };
            continue;
          }
          if (t.t === "op" && t.v === "&&") {
            this.next();
            l = { k: "bin", op: "AND", l, r: this.parseCmp() };
            continue;
          }
          return l;
        }
      }
      parseCmp() {
        const l = this.parseAdd();
        const t = this.peek();
        if (t.t === "op" && [">", "<", ">=", "<=", "=", "==", "<>", "!="].includes(t.v)) {
          this.next();
          const op = t.v === "==" ? "=" : t.v === "!=" ? "<>" : t.v;
          return { k: "bin", op, l, r: this.parseAdd() };
        }
        return l;
      }
      parseAdd() {
        let l = this.parseMul();
        for (; ; ) {
          const t = this.peek();
          if (t.t === "op" && (t.v === "+" || t.v === "-")) {
            this.next();
            l = { k: "bin", op: t.v, l, r: this.parseMul() };
            continue;
          }
          return l;
        }
      }
      parseMul() {
        let l = this.parseUnary();
        for (; ; ) {
          const t = this.peek();
          if (t.t === "op" && (t.v === "*" || t.v === "/" || t.v === "%")) {
            this.next();
            l = { k: "bin", op: t.v, l, r: this.parseUnary() };
            continue;
          }
          return l;
        }
      }
      parseUnary() {
        const t = this.peek();
        if (t.t === "op" && (t.v === "-" || t.v === "+")) {
          this.next();
          return { k: "un", op: t.v, e: this.parseUnary() };
        }
        if (t.t === "op" && t.v === "!") {
          this.next();
          return { k: "un", op: "NOT", e: this.parseUnary() };
        }
        if (this.isKeywordOp("NOT")) {
          this.next();
          return { k: "un", op: "NOT", e: this.parseUnary() };
        }
        return this.parsePrimary();
      }
      parsePrimary() {
        const t = this.next();
        if (t.t === "num") return { k: "num", v: t.v };
        if (t.t === "op" && t.v === "(") {
          const e = this.parseExpr();
          this.expectOp(")");
          return e;
        }
        if (t.t === "id") {
          const name = t.v;
          if (this.isOp("(")) {
            this.next();
            const args = [];
            if (!this.isOp(")")) {
              for (; ; ) {
                args.push(this.parseExpr());
                if (this.isOp(",")) {
                  this.next();
                  continue;
                }
                break;
              }
            }
            this.expectOp(")");
            return { k: "call", name, args };
          }
          return { k: "var", name };
        }
        throw new Error("\u8868\u8FBE\u5F0F\u610F\u5916\u7ED3\u675F");
      }
    };
    NUM = { kind: "num", v: 0 };
    num = (v) => ({ kind: "num", v });
    ser = (s) => ({ kind: "series", s });
    FUNCS = {
      /* ---- 均线类 ---- */
      MA: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        if (len <= 0) return ser(out);
        for (let i = 0; i < ctx.n; i++) {
          const w = windowValues(x, i, len);
          if (!w) continue;
          out[i] = w.reduce((a, b) => a + b, 0) / w.length;
        }
        return ser(out);
      },
      EMA: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        if (len <= 0) return ser(out);
        const alpha = 2 / (len + 1);
        let prev = null;
        for (let i = 0; i < ctx.n; i++) {
          const v = x[i];
          if (v === null || v === void 0 || !Number.isFinite(v)) {
            prev = null;
            continue;
          }
          prev = prev === null ? v : alpha * v + (1 - alpha) * prev;
          out[i] = prev;
        }
        return ser(out);
      },
      SMA: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const m = asConst(args[2] ?? NUM) ?? 1;
        const out = new Array(ctx.n).fill(null);
        if (len <= 0 || m <= 0) return ser(out);
        let prev = null;
        for (let i = 0; i < ctx.n; i++) {
          const v = x[i];
          if (v === null || v === void 0 || !Number.isFinite(v)) {
            prev = null;
            continue;
          }
          prev = prev === null ? v : (m * v + (len - m) * prev) / len;
          out[i] = prev;
        }
        return ser(out);
      },
      /* ---- 引用与窗口统计 ---- */
      REF: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const n = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        if (n < 0) return ser(out);
        for (let i = n; i < ctx.n; i++) out[i] = x[i - n];
        return ser(out);
      },
      HHV: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          const w = windowValues(x, i, len);
          if (!w) continue;
          out[i] = Math.max(...w);
        }
        return ser(out);
      },
      LLV: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          const w = windowValues(x, i, len);
          if (!w) continue;
          out[i] = Math.min(...w);
        }
        return ser(out);
      },
      STD: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          const w = windowValues(x, i, len);
          if (!w) continue;
          const mean = w.reduce((a, b) => a + b, 0) / w.length;
          const acc = w.reduce((a, b) => a + (b - mean) * (b - mean), 0);
          out[i] = Math.sqrt(acc / w.length);
        }
        return ser(out);
      },
      SUM: (args, ctx) => {
        const x = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          const w = windowValues(x, i, len);
          if (!w) continue;
          out[i] = w.reduce((a, b) => a + b, 0);
        }
        return ser(out);
      },
      /* ---- 数学 ---- */
      ABS: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => Math.abs(x))),
      SQRT: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => x < 0 ? null : Math.sqrt(x))),
      LOG: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => x <= 0 ? null : Math.log(x))),
      EXP: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => Math.exp(x))),
      POW: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        return ser(zip(a, b, (x, y) => {
          const v = Math.pow(x, y);
          return Number.isFinite(v) ? v : null;
        }));
      },
      MAX: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        return ser(zip(a, b, (x, y) => Math.max(x, y)));
      },
      MIN: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        return ser(zip(a, b, (x, y) => Math.min(x, y)));
      },
      ROUND: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const d = asConst(args[1] ?? NUM) ?? 0;
        const p = 10 ** d;
        return ser(map1(a, (x) => Math.round(x * p) / p));
      },
      CONST: (args, ctx) => {
        const v = asConst(args[0] ?? NUM) ?? 0;
        return ser(new Array(ctx.n).fill(v));
      },
      /* ---- 信号 ---- */
      CROSS: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        const out = new Array(ctx.n).fill(0);
        for (let i = 1; i < ctx.n; i++) {
          const a0 = a[i - 1];
          const a1 = a[i];
          const b0 = b[i - 1];
          const b1 = b[i];
          if (a0 === null || a1 === null || b0 === null || b1 === null) continue;
          if (a0 <= b0 && a1 > b1) out[i] = 1;
        }
        return ser(out);
      },
      IF: (args, ctx) => {
        const c = toSeries(args[0] ?? NUM, ctx.n);
        const a = toSeries(args[1] ?? NUM, ctx.n);
        const b = toSeries(args[2] ?? NUM, ctx.n);
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          const cv = c[i];
          if (cv === null || cv === void 0 || !Number.isFinite(cv)) continue;
          out[i] = cv !== 0 ? a[i] : b[i];
        }
        return ser(out);
      },
      COUNT: (args, ctx) => {
        const c = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          if (i < len - 1) continue;
          let k = 0;
          let ok = true;
          for (let p = i - len + 1; p <= i; p++) {
            const v = c[p];
            if (v === null || v === void 0 || !Number.isFinite(v)) {
              ok = false;
              break;
            }
            if (v !== 0) k += 1;
          }
          if (ok) out[i] = k;
        }
        return ser(out);
      },
      EVERY: (args, ctx) => {
        const c = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          if (i < len - 1) continue;
          let all = true;
          let ok = true;
          for (let p = i - len + 1; p <= i; p++) {
            const v = c[p];
            if (v === null || v === void 0 || !Number.isFinite(v)) {
              ok = false;
              break;
            }
            if (v === 0) all = false;
          }
          if (ok) out[i] = all ? 1 : 0;
        }
        return ser(out);
      },
      EXIST: (args, ctx) => {
        const c = toSeries(args[0] ?? NUM, ctx.n);
        const len = asConst(args[1] ?? NUM) ?? 0;
        const out = new Array(ctx.n).fill(null);
        for (let i = 0; i < ctx.n; i++) {
          if (i < len - 1) continue;
          let any = false;
          let ok = true;
          for (let p = i - len + 1; p <= i; p++) {
            const v = c[p];
            if (v === null || v === void 0 || !Number.isFinite(v)) {
              ok = false;
              break;
            }
            if (v !== 0) any = true;
          }
          if (ok) out[i] = any ? 1 : 0;
        }
        return ser(out);
      },
      BARSLAST: (args, ctx) => {
        const c = toSeries(args[0] ?? NUM, ctx.n);
        const out = new Array(ctx.n).fill(null);
        let last = -1;
        for (let i = 0; i < ctx.n; i++) {
          const v = c[i];
          if (v !== null && v !== void 0 && Number.isFinite(v) && v !== 0) last = i;
          out[i] = last >= 0 ? i - last : null;
        }
        return ser(out);
      },
      /* ---- 逻辑（既能写 AND(A,B)，也能写 A AND B）---- */
      AND: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        return ser(zip(a, b, (x, y) => x !== 0 && y !== 0 ? 1 : 0));
      },
      OR: (args, ctx) => {
        const a = toSeries(args[0] ?? NUM, ctx.n);
        const b = toSeries(args[1] ?? NUM, ctx.n);
        return ser(zip(a, b, (x, y) => x !== 0 || y !== 0 ? 1 : 0));
      },
      NOT: (args, ctx) => ser(map1(toSeries(args[0] ?? NUM, ctx.n), (x) => x === 0 ? 1 : 0))
    };
    Evaluator = class {
      constructor(bars2) {
        this.bars = bars2;
        this.env = baseEnv(bars2);
      }
      env;
      evalNode(node) {
        switch (node.k) {
          case "num":
            return num(node.v);
          case "var": {
            const s = this.env.get(node.name);
            if (!s) throw new Error(`\u672A\u77E5\u53D8\u91CF\u300C${node.name}\u300D`);
            return ser(s);
          }
          case "call": {
            const fn = FUNCS[node.name];
            if (!fn) throw new Error(`\u672A\u77E5\u51FD\u6570\u300C${node.name}\u300D`);
            const args = node.args.map((a) => this.evalNode(a));
            return fn(args, { n: this.bars.length });
          }
          case "un": {
            const v = this.evalNode(node.e);
            const s = toSeries(v, this.bars.length);
            if (node.op === "NOT") {
              return ser(map1(s, (x) => x === 0 ? 1 : 0));
            }
            if (node.op === "-") return ser(map1(s, (x) => -x));
            return ser(s);
          }
          case "bin": {
            const l = toSeries(this.evalNode(node.l), this.bars.length);
            const r = toSeries(this.evalNode(node.r), this.bars.length);
            switch (node.op) {
              case "+":
                return ser(zip(l, r, (a, b) => a + b));
              case "-":
                return ser(zip(l, r, (a, b) => a - b));
              case "*":
                return ser(zip(l, r, (a, b) => a * b));
              case "/":
                return ser(zip(l, r, (a, b) => b === 0 ? null : a / b));
              case "%":
                return ser(zip(l, r, (a, b) => b === 0 ? null : a % b));
              case ">":
                return ser(zip(l, r, (a, b) => a > b ? 1 : 0));
              case "<":
                return ser(zip(l, r, (a, b) => a < b ? 1 : 0));
              case ">=":
                return ser(zip(l, r, (a, b) => a >= b ? 1 : 0));
              case "<=":
                return ser(zip(l, r, (a, b) => a <= b ? 1 : 0));
              case "=":
                return ser(zip(l, r, (a, b) => a === b ? 1 : 0));
              case "<>":
                return ser(zip(l, r, (a, b) => a !== b ? 1 : 0));
              case "AND":
                return ser(zip(l, r, (a, b) => a !== 0 && b !== 0 ? 1 : 0));
              case "OR":
                return ser(zip(l, r, (a, b) => a !== 0 || b !== 0 ? 1 : 0));
              default:
                throw new Error(`\u672A\u77E5\u8FD0\u7B97\u7B26\u300C${node.op}\u300D`);
            }
          }
        }
      }
      define(name, s) {
        this.env.set(name, s);
      }
    };
  }
});

// src/chart/plan.ts
function planSeries(id, result, spec, theme = "dark") {
  const v = result.values;
  const empty2 = () => [];
  const C = themeOf(theme).indicator;
  const mk = (suffix, name, data, kind, color, extra) => ({
    id: `${id}_${suffix}`,
    name,
    data,
    kind,
    color,
    width: 1.2,
    ...extra
  });
  switch (id) {
    case "macd":
      return [
        mk("dif", "DIF", v[0] ?? empty2(), "line", C.dif),
        mk("dea", "DEA", v[1] ?? empty2(), "line", C.dea),
        mk("hist", "MACD", v[2] ?? empty2(), "histogram", C.hist, { baseline: 0 })
      ];
    case "boll": {
      const band = mk("band", spec?.name ?? "BOLL", v[1] ?? empty2(), "band", C.band, { width: 1 });
      band.data2 = v[2] ?? empty2();
      return [band, mk("mid", "MA", v[0] ?? empty2(), "line", C.ma)];
    }
    case "vol":
      return [
        mk("vol", "\u6210\u4EA4\u91CF", v[0] ?? empty2(), "histogram", C.vol, { baseline: 0 }),
        mk("ma5", "MA5", v[1] ?? empty2(), "line", C.ma5),
        mk("ma10", "MA10", v[2] ?? empty2(), "line", C.ma10)
      ];
    case "kdj":
      return [
        mk("k", "K", v[0] ?? empty2(), "line", C.k),
        mk("d", "D", v[1] ?? empty2(), "line", C.d),
        mk("j", "J", v[2] ?? empty2(), "line", C.j)
      ];
    case "supertrend": {
      const dir = v[2] ?? empty2();
      const line = result.meta?.st_line ?? v[0] ?? empty2();
      return [
        mk("up", "\u8D85\u7EA7\u8D8B\u52BF", line.map((x, i) => dir[i] === 1 ? x : null), "step", C.up, { width: 1.4 }),
        mk("down", "\u8D85\u7EA7\u8D8B\u52BF", line.map((x, i) => dir[i] === -1 ? x : null), "step", C.down, { width: 1.4 })
      ];
    }
    case "tunnel":
      return [
        mk("upper", "\u96A7\u9053\u4E0A\u8F68", v[0] ?? empty2(), "step", C.up, { width: 1.2 }),
        mk("lower", "\u96A7\u9053\u4E0B\u8F68", v[1] ?? empty2(), "step", C.down, { width: 1.2 })
      ];
    case "smartmoney":
      return [
        mk("flow", "\u806A\u660E\u94B1", v[0] ?? empty2(), "area", C.flow, { baseline: 0 }),
        mk("cum", "\u7D2F\u8BA1", v[1] ?? empty2(), "line", C.cum)
      ];
    default: {
      const kind = spec?.draw === "histogram" ? "histogram" : spec?.draw === "band" ? "band" : spec?.draw === "area" ? "area" : spec?.draw === "step" ? "step" : "line";
      const palette = themeOf(theme).overlay;
      return v.map((row, si) => mk(String(si), spec?.name ?? id, row, kind, palette[si % palette.length], {
        baseline: kind === "histogram" ? 0 : void 0
      }));
    }
  }
}
function drawChanOverlay(ctx, geom, helpers, chan, theme = "dark") {
  const C = themeOf(theme).indicator;
  ctx.strokeStyle = C.chanBi;
  ctx.lineWidth = 1.4;
  for (const bi of chan.bis) {
    ctx.beginPath();
    ctx.moveTo(geom.xOf(bi.startIndex), geom.yOf(bi.startPrice));
    ctx.lineTo(geom.xOf(bi.endIndex), geom.yOf(bi.endPrice));
    ctx.stroke();
  }
  ctx.strokeStyle = C.chanDu;
  ctx.lineWidth = 1.8;
  for (const dd of chan.duanduans) {
    ctx.beginPath();
    ctx.moveTo(geom.xOf(dd.startIndex), geom.yOf(dd.startPrice));
    ctx.lineTo(geom.xOf(dd.endIndex), geom.yOf(dd.endPrice));
    ctx.stroke();
  }
  ctx.strokeStyle = C.chanZhong;
  ctx.fillStyle = theme === "light" ? "rgba(124,58,237,.12)" : "rgba(167,139,250,.12)";
  ctx.lineWidth = 1;
  for (const zs of chan.zhongshus) {
    const x1 = geom.xOf(zs.startIndex);
    const x2 = geom.xOf(zs.endIndex);
    const y1 = geom.yOf(zs.zg);
    const y2 = geom.yOf(zs.zd);
    ctx.fillRect(x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1));
    ctx.strokeRect(x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1));
  }
  ctx.fillStyle = C.chanTrade;
  ctx.font = "10px sans-serif";
  for (const tp of chan.tradePoints) {
    const x = geom.xOf(tp.index);
    const y = geom.yOf(tp.price);
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(tp.type, x + 4, y - 2);
  }
}
function buildChartSpec(bars2, indicatorIds, style, opts = {}) {
  const overlays = [];
  const subSeries = [];
  const allowed = opts.allowed ?? ((id) => store.hasIndicator(id));
  const theme = opts.theme ?? store.get().settings.theme;
  const overlayPalette = themeOf(theme).overlay;
  for (const id of indicatorIds) {
    if (!allowed(id)) continue;
    let result;
    try {
      result = computeIndicator(id, bars2, {});
    } catch {
      continue;
    }
    const spec = INDICATORS.find((i) => i.id === id);
    if (id.startsWith("chan_")) {
      const chan = runChan(bars2);
      overlays.push({
        id,
        name: spec?.name ?? id,
        draw: (ctx, geom, helpers) => drawChanOverlay(ctx, geom, helpers, chan, theme)
      });
      continue;
    }
    const series = planSeries(id, result, spec, theme);
    if (spec?.pane === "sub") {
      subSeries.push(...series);
    } else {
      overlays.push({ id, name: spec?.name ?? id, series });
    }
  }
  const subPanes = [];
  for (const id of indicatorIds) {
    const spec = INDICATORS.find((i) => i.id === id);
    if (!spec || spec.pane !== "sub") continue;
    const rows = subSeries.filter((s) => s.id.startsWith(`${id}_`));
    if (rows.length) subPanes.push({ title: spec.name, height: 80, series: rows });
  }
  for (const [si, script] of (opts.scripts ?? []).entries()) {
    if (!script.code?.trim()) continue;
    let res;
    try {
      res = evalTscript(script.code, bars2);
    } catch {
      continue;
    }
    if (res.errors.length && !res.outputs.length) continue;
    const mainBlocks = /* @__PURE__ */ new Map();
    const subBlocks = /* @__PURE__ */ new Map();
    res.outputs.forEach((o, oi) => {
      if (!o.values.some((v) => v !== null)) return;
      const def = {
        id: `ts_${si}_${oi}_${o.name}`,
        name: o.name,
        data: o.values,
        kind: "line",
        color: overlayPalette[oi % overlayPalette.length],
        width: 1.2
      };
      const bucket = o.pane === "sub" ? subBlocks : mainBlocks;
      const rows = bucket.get(o.group) ?? [];
      rows.push(def);
      bucket.set(o.group, rows);
    });
    const scriptName = script.name || "\u811A\u672C\u6307\u6807";
    let mi = 0;
    for (const [, rows] of mainBlocks) {
      overlays.push({ id: `ts_${si}_${mi++}_${scriptName}`, name: scriptName, series: rows });
    }
    let bi = 0;
    for (const [, rows] of subBlocks) {
      const label = rows[0].name;
      const title = bi === 0 ? rows.length === 1 ? `${scriptName} \xB7 ${label}` : scriptName : `${scriptName} \xB7 ${label}`;
      subPanes.push({ title, height: 80, series: rows });
      bi += 1;
    }
  }
  return {
    bars: bars2,
    overlays,
    subPanes,
    style,
    // 选了 VOL 指标时，VOL 副图本身已经画了成交量柱，
    // 再叠一层内置成交量副区就是**同一个数据画两遍**（个股详情页实测可见）。
    showVolume: !indicatorIds.includes("vol"),
    showGrid: true,
    theme
  };
}
var OVERLAY_COLORS;
var init_plan = __esm({
  "src/chart/plan.ts"() {
    "use strict";
    init_store();
    init_registry();
    init_chan();
    init_tscript();
    init_theme();
    OVERLAY_COLORS = themeOf("dark").overlay;
  }
});

// src/ui/multiselect.ts
function multiSelect(opts) {
  let selected = new Set(opts.selected);
  const label = el("span", { class: "ms__btn-label" });
  const caret = el("span", { class: "ms__caret" }, ["\u25BE"]);
  const trigger = el("button", {
    class: "ms__btn",
    type: "button",
    onclick: (e) => {
      e.stopPropagation();
      toggle();
    }
  }, [label, caret]);
  const panel = el("div", { class: "ms__panel" });
  const root2 = el("div", { class: "ms" }, [trigger, panel]);
  if (opts.width) root2.style.width = `${opts.width}px`;
  const boxes = [];
  for (const o of opts.options) {
    const box = el("input", { type: "checkbox", class: "ms__box" });
    box.checked = selected.has(o.value);
    box.disabled = !!o.disabled;
    boxes.push(box);
    const row = el("label", {
      class: "ms__row" + (o.disabled ? " is-disabled" : ""),
      title: o.title ?? ""
    }, [
      box,
      el("span", { class: "ms__name" }, [o.label])
    ]);
    box.addEventListener("change", () => {
      if (box.checked) selected.add(o.value);
      else selected.delete(o.value);
      syncLabel();
      opts.onChange([...selected]);
    });
    panel.append(row);
  }
  function open() {
    root2.classList.add("is-open");
    document.addEventListener("click", onDocClick, true);
  }
  function close2() {
    root2.classList.remove("is-open");
    document.removeEventListener("click", onDocClick, true);
  }
  function destroy() {
    close2();
    document.removeEventListener("keydown", onKey);
  }
  function toggle() {
    if (root2.classList.contains("is-open")) close2();
    else open();
  }
  function onDocClick(e) {
    if (!root2.contains(e.target)) close2();
  }
  function onKey(e) {
    if (e.key === "Escape") close2();
  }
  document.addEventListener("keydown", onKey);
  function syncLabel() {
    const names = opts.options.filter((o) => selected.has(o.value)).map((o) => o.label);
    if (!names.length) {
      label.textContent = opts.placeholder ?? "\u672A\u9009\u62E9";
      label.classList.add("is-empty");
      return;
    }
    label.classList.remove("is-empty");
    const shown = names.slice(0, 2).join("\u3001");
    label.textContent = names.length > 2 ? `${shown} \u7B49 ${names.length} \u9879` : shown;
    label.title = names.join("\u3001");
  }
  syncLabel();
  return {
    root: root2,
    getSelected: () => [...selected],
    setSelected(values) {
      selected = new Set(values);
      boxes.forEach((b, i) => {
        b.checked = selected.has(opts.options[i].value);
      });
      syncLabel();
    },
    setTitle(text) {
      trigger.title = text;
    },
    close: close2,
    destroy
  };
}
var init_multiselect = __esm({
  "src/ui/multiselect.ts"() {
    "use strict";
    init_store();
  }
});

// src/ui/scriptPanel.ts
function openScriptPanel(onChange) {
  const modal2 = el("div", { class: "modal" });
  const listHost = el("div", { class: "script-list" });
  const nameInput = el("input", {
    class: "input script-name",
    placeholder: "\u811A\u672C\u540D\u79F0\uFF0C\u4F8B\u5982\u300C\u53CC\u5747\u7EBF\u300D"
  });
  const codeInput = el("textarea", {
    class: "textarea script-code",
    rows: "12",
    spellcheck: "false",
    placeholder: "MA5: MA(CLOSE,5);\nMA20: MA(CLOSE,20);\nDIFF: MA5-MA20;"
  });
  const checkBox = el("div", { class: "page__sub" });
  let editingId = "";
  function validate() {
    const code = codeInput.value;
    if (!code.trim()) {
      checkBox.textContent = "\u4EE3\u7801\u4E3A\u7A7A";
      checkBox.className = "page__sub";
      return;
    }
    const parsed = parseTscript(code);
    if (parsed.errors.length) {
      checkBox.textContent = `\u8BED\u6CD5\u9519\u8BEF\uFF1A${parsed.errors.map((e) => `\u7B2C ${e.line} \u884C ${e.message}`).join("\uFF1B")}`;
      checkBox.className = "page__sub";
      checkBox.style.color = "var(--down)";
      return;
    }
    const names = tscriptOutputNames(code);
    const subs2 = parsed.stmts.filter((s) => s.pane === "sub").length;
    checkBox.textContent = names.length ? `\u6821\u9A8C\u901A\u8FC7\uFF1A${names.length} \u6761\u8F93\u51FA\uFF08${names.join(" / ")}\uFF09${subs2 ? `\uFF0C\u5176\u4E2D ${subs2} \u6761\u753B\u5728\u526F\u56FE` : ""}` : "\u6CA1\u6709\u89E3\u6790\u51FA\u4EFB\u4F55\u8F93\u51FA\u8BED\u53E5\uFF08\u6BCF\u884C\u9700\u8981\u300C\u8F93\u51FA\u540D: \u8868\u8FBE\u5F0F;\u300D\uFF09";
    checkBox.className = "page__sub";
    checkBox.style.color = "var(--up)";
  }
  function renderList() {
    listHost.replaceChildren();
    const scripts = store.get().scripts;
    if (!scripts.length) {
      listHost.append(el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u811A\u672C\u3002\u8BA9 Agent \u5199\u4E00\u4E2A\u6307\u6807\uFF0C\u6216\u5728\u4E0B\u9762\u65B0\u5EFA\u3002"]));
      return;
    }
    for (const s of scripts) {
      const parsed = parseTscript(s.code);
      const bad = parsed.errors.length;
      listHost.append(
        el("div", { class: "script-item" + (s.enabled ? " is-on" : "") }, [
          el("div", { style: { flex: "1", minWidth: "0" } }, [
            el("div", {}, [s.name || "\u672A\u547D\u540D\u811A\u672C"]),
            el("div", { class: "page__sub" }, [
              bad ? `\u26A0 ${bad} \u5904\u8BED\u6CD5\u9519\u8BEF` : `${tscriptOutputNames(s.code).length} \u6761\u8F93\u51FA`
            ])
          ]),
          el("button", {
            class: "btn btn--sm" + (s.enabled ? " is-on" : ""),
            title: s.enabled ? "\u505C\u7528\uFF08\u4E0D\u518D\u753B\u5230\u56FE\u4E0A\uFF09" : "\u542F\u7528\uFF08\u753B\u5230\u56FE\u4E0A\uFF09",
            onclick: () => {
              store.toggleScript(s.id);
              renderList();
              onChange?.();
            }
          }, [s.enabled ? "\u5DF2\u542F\u7528" : "\u5DF2\u505C\u7528"]),
          el("button", {
            class: "btn btn--sm",
            onclick: () => {
              editingId = s.id;
              nameInput.value = s.name;
              codeInput.value = s.code;
              validate();
            }
          }, ["\u7F16\u8F91"]),
          el("button", {
            class: "btn btn--sm",
            onclick: () => {
              store.removeScript(s.id);
              if (editingId === s.id) {
                editingId = "";
                nameInput.value = "";
                codeInput.value = "";
              }
              renderList();
              validate();
              onChange?.();
              toast("\u811A\u672C\u5DF2\u5220\u9664", "ok");
            }
          }, ["\u5220\u9664"])
        ])
      );
    }
  }
  codeInput.addEventListener("input", validate);
  const saveBtn = el("button", {
    class: "btn btn--primary btn--sm",
    onclick: () => {
      const name = nameInput.value.trim() || "\u81EA\u5B9A\u4E49\u6307\u6807";
      const code = codeInput.value;
      const parsed = parseTscript(code);
      if (parsed.errors.length) {
        toast(`\u811A\u672C\u6709 ${parsed.errors.length} \u5904\u8BED\u6CD5\u9519\u8BEF\uFF0C\u8BF7\u5148\u4FEE\u6B63`, "warn");
        validate();
        return;
      }
      if (!tscriptOutputNames(code).length) {
        toast("\u811A\u672C\u6CA1\u6709\u4EFB\u4F55\u8F93\u51FA\u8BED\u53E5\uFF0C\u753B\u4E0D\u51FA\u7EBF", "warn");
        return;
      }
      store.saveScript({ id: editingId || void 0, name, code, enabled: true });
      editingId = "";
      nameInput.value = "";
      codeInput.value = "";
      renderList();
      validate();
      onChange?.();
      toast(`\u300C${name}\u300D\u5DF2\u4FDD\u5B58\u5E76\u753B\u5230\u56FE\u4E0A`, "ok");
    }
  }, ["\u4FDD\u5B58\u5E76\u4E0A\u56FE"]);
  const newBtn = el("button", {
    class: "btn btn--sm",
    onclick: () => {
      editingId = "";
      nameInput.value = "";
      codeInput.value = "MA5: MA(CLOSE,5);\nMA20: MA(CLOSE,20);\n";
      validate();
    }
  }, ["\u65B0\u5EFA\u811A\u672C"]);
  const panel = el("div", { class: "modal__panel", style: { width: "min(880px, 94vw)" } }, [
    el("h3", { class: "modal__title" }, ["\u811A\u672C\u6307\u6807\uFF08TScript\uFF09"]),
    el("div", { class: "page__sub", style: { marginBottom: "8px" } }, [
      "\u542F\u7528\u540E\u7684\u811A\u672C\u4F1A\u753B\u5230\u6240\u6709 K \u7EBF\u56FE\u4E0A\uFF1A\u9ED8\u8BA4\u753B\u5728\u4E3B\u56FE\uFF0C\u811A\u672C\u91CC\u7528\u300C// @pane: sub\u300D\u5F00\u5934\u7684\u8BED\u53E5\u753B\u5728\u526F\u56FE\u3002"
    ]),
    listHost,
    el("div", { class: "row", style: { marginTop: "10px" } }, [
      el("b", {}, ["\u811A\u672C\u4EE3\u7801"]),
      newBtn,
      el("span", { style: { flex: "1" } }),
      saveBtn
    ]),
    el("div", { style: { marginTop: "6px" } }, [nameInput]),
    el("div", { style: { marginTop: "6px" } }, [codeInput]),
    checkBox,
    el("details", { style: { marginTop: "8px" } }, [
      el("summary", { class: "page__sub" }, ["\u8BED\u6CD5\u901F\u67E5"]),
      el("div", { class: "page__sub", style: { marginTop: "4px", lineHeight: "1.7" } }, [
        "\u53D8\u91CF\uFF1ACLOSE / OPEN / HIGH / LOW / VOL / AMOUNT / LC\uFF08\u6628\u6536\uFF09",
        el("br"),
        "\u51FD\u6570\uFF1AMA EMA SMA REF HHV LLV STD SUM ABS SQRT LOG POW MAX MIN ROUND CROSS IF COUNT EVERY EXIST BARSLAST CONST",
        el("br"),
        "\u903B\u8F91\uFF1AAND / OR / NOT\uFF08\u4E5F\u53EF\u5199\u6210 A>1 AND B>1\uFF09",
        el("br"),
        "\u526F\u56FE\uFF1A\u5355\u72EC\u4E00\u884C\u5199\u300C// @pane: sub\u300D\uFF0C\u5176\u540E\u7684\u8BED\u53E5\u753B\u5230\u526F\u56FE"
      ])
    ]),
    el("div", { style: { marginTop: "12px", textAlign: "right" } }, [
      el("button", { class: "btn btn--sm", onclick: () => modal2.remove() }, ["\u5173\u95ED"])
    ])
  ]);
  modal2.append(panel);
  modal2.addEventListener("click", (e) => {
    if (e.target === modal2) modal2.remove();
  });
  document.body.append(modal2);
  renderList();
  validate();
}
var init_scriptPanel = __esm({
  "src/ui/scriptPanel.ts"() {
    "use strict";
    init_store();
    init_tscript();
  }
});

// src/layout/defaultSymbols.ts
function defaultSymbolAt(index) {
  const n = DEFAULT_PANE_SYMBOLS.length;
  const i = (index % n + n) % n;
  return DEFAULT_PANE_SYMBOLS[i];
}
var DEFAULT_PANE_SYMBOLS;
var init_defaultSymbols = __esm({
  "src/layout/defaultSymbols.ts"() {
    "use strict";
    DEFAULT_PANE_SYMBOLS = [
      { secid: "1.600519", name: "\u8D35\u5DDE\u8305\u53F0" },
      { secid: "0.300750", name: "\u5B81\u5FB7\u65F6\u4EE3" },
      { secid: "1.601318", name: "\u4E2D\u56FD\u5E73\u5B89" },
      { secid: "0.000858", name: "\u4E94\u7CAE\u6DB2" },
      { secid: "1.688981", name: "\u4E2D\u82AF\u56FD\u9645" },
      { secid: "0.002594", name: "\u6BD4\u4E9A\u8FEA" },
      { secid: "1.600036", name: "\u62DB\u5546\u94F6\u884C" },
      { secid: "0.300059", name: "\u4E1C\u65B9\u8D22\u5BCC" },
      { secid: "1.601899", name: "\u7D2B\u91D1\u77FF\u4E1A" },
      { secid: "0.000651", name: "\u683C\u529B\u7535\u5668" },
      { secid: "1.600276", name: "\u6052\u745E\u533B\u836F" },
      { secid: "0.002415", name: "\u6D77\u5EB7\u5A01\u89C6" },
      { secid: "1.601012", name: "\u9686\u57FA\u7EFF\u80FD" },
      { secid: "0.300760", name: "\u8FC8\u745E\u533B\u7597" },
      { secid: "1.600887", name: "\u4F0A\u5229\u80A1\u4EFD" },
      { secid: "0.002714", name: "\u7267\u539F\u80A1\u4EFD" }
    ];
  }
});

// src/layout/panes.ts
function defaultComponentFor(i) {
  return DEFAULT_COMPONENTS[i] ?? "kline";
}
function buildDefaultTree(arr) {
  let klineSeq = 0;
  return buildTree(arr, (i) => {
    const key = defaultComponentFor(i);
    if (key !== "kline") return makePane(key, null);
    const sym = defaultSymbolAt(klineSeq++);
    return makePane(key, { secid: sym.secid, name: sym.name });
  });
}
function watchlistSecids() {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const g of store.get().watchGroups) {
    for (const s of g.secids) {
      if (seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}
function paneArgs(node) {
  return node.args ?? {};
}
function paneTitle(node) {
  const args = paneArgs(node);
  const secid = args.secid ? String(args.secid) : "";
  const name = args.name ? String(args.name) : "";
  if (node.componentKey === "kline") {
    if (name) return name;
    if (secid) return displayCode(secid);
    return "K \u7EBF\uFF08\u672A\u9009\u6807\u7684\uFF09";
  }
  if (node.componentKey === "listChart") return "\u5217\u8868 K \u7EBF";
  return PANE_ENTRIES.find((p) => p.key === node.componentKey)?.name ?? node.componentKey;
}
function paneTitleHint(node) {
  const args = paneArgs(node);
  if (node.componentKey === "kline") {
    const secid = args.secid ? String(args.secid) : "";
    const name = args.name ? String(args.name) : "";
    if (secid) return `${name || "\u672A\u547D\u540D"} ${displayCode(secid)} \xB7 \u70B9\u51FB\u6807\u9898\u53EF\u5207\u6362\u6807\u7684`;
    return "\u5C1A\u672A\u9009\u62E9\u6807\u7684 \xB7 \u70B9\u51FB\u6807\u9898\u9009\u62E9";
  }
  return "";
}
function replacePane(root2, id, fn) {
  if (root2.k === "pane") return root2.id === id ? fn(root2) : root2;
  return {
    ...root2,
    first: replacePane(root2.first, id, fn),
    second: replacePane(root2.second, id, fn)
  };
}
function prunePane(root2, id) {
  if (root2.k === "pane") return root2.id === id ? null : root2;
  const first = prunePane(root2.first, id);
  if (!first) return root2.second;
  const second = prunePane(root2.second, id);
  if (!second) return root2.first;
  return { ...root2, first, second };
}
function removePane(root2, id) {
  try {
    return prunePane(root2, id) ?? root2;
  } catch (exc) {
    console.error("[layout] \u5220\u9664\u7A97\u683C\u5931\u8D25\uFF0C\u4FDD\u6301\u539F\u5E03\u5C40: %s", exc);
    return root2;
  }
}
function collectPanes(root2) {
  if (root2.k === "pane") return [root2];
  return [...collectPanes(root2.first), ...collectPanes(root2.second)];
}
function markDegradedSource(body, series) {
  if (!series.source) return;
  const name = series.source === "sina" ? "\u65B0\u6D6A" : series.source === "tencent" ? "\u817E\u8BAF" : series.source === "tdx" ? "\u901A\u8FBE\u4FE1" : series.source;
  const adj = series.adjust === "none" ? "\u4E0D\u590D\u6743" : series.adjust === "qfq" ? "\u524D\u590D\u6743" : series.adjust === "hfq" ? "\u540E\u590D\u6743" : "";
  const head = body.closest(".pane")?.querySelector(".pane__head");
  if (!head || head.querySelector(".pane__src")) return;
  const spacer = head.querySelector(".sp");
  const badge = el("span", { class: "pane__src", title: "\u5F53\u524D\u4F7F\u7528\u516C\u5F00\u5907\u7528\u901A\u9053\u53D6\u6570\uFF0C\u53E3\u5F84\u4E0E\u4E3B\u901A\u9053\u53EF\u80FD\u4E0D\u540C" }, [
    `\u964D\u7EA7\u6570\u636E\u6E90 ${name}${adj ? ` \xB7 ${adj}` : ""}`
  ]);
  if (spacer) head.insertBefore(badge, spacer);
  else head.append(badge);
}
async function renderSimple(body, title, loader) {
  body.replaceChildren(el("div", { class: "pane__empty" }, [`\u52A0\u8F7D${title}\u2026`]));
  try {
    body.replaceChildren(await loader());
  } catch (e) {
    body.replaceChildren(el("div", { class: "pane__empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
  }
}
async function renderSimplePaneBody(body, key) {
  switch (key) {
    case "dragon":
      await renderSimple(body, "\u9F99\u864E\u699C", async () => {
        const rows = await api.getDragonTiger();
        let state = { ...DEFAULT_SORT };
        const host = el("div");
        const paint = () => {
          host.replaceChildren(
            el("div", { class: "tbl-wrap" }, [
              el("table", { class: "tbl" }, [
                sortableThead(PANE_DRAGON_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el("tbody", {}, sortRows(rows, state).slice(0, 40).map(
                  (r) => el("tr", {}, [
                    el("td", {}, [r.name]),
                    el("td", { class: `num ${r.netAmount >= 0 ? "up" : "down"}` }, [(r.netAmount / 1e8).toFixed(2) + "\u4EBF"]),
                    el("td", { class: `num ${r.pct >= 0 ? "up" : "down"}` }, [`${r.pct.toFixed(2)}%`])
                  ])
                ))
              ])
            ])
          );
        };
        paint();
        return host;
      });
      return true;
    case "news":
      await renderSimple(body, "\u8D44\u8BAF", async () => {
        const items = await api.getNews(void 0, 20);
        return el("div", { class: "col" }, items.slice(0, 20).map(
          (it) => el("div", { style: { padding: "4px 0", borderBottom: "1px solid var(--surface-1)" } }, [
            el("div", { style: { fontSize: "12px" } }, [it.title]),
            el("div", { class: "page__sub" }, [it.source])
          ])
        ));
      });
      return true;
    case "stats":
      await renderSimple(body, "\u7EDF\u8BA1", async () => {
        const r = await api.getMarketRhythm();
        return el("div", { class: "grid grid--2" }, [
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u4E0A\u6DA8"]), el("div", { class: "stat__v num up" }, [fmtOrDash(r.advancers, 0)])]),
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u4E0B\u8DCC"]), el("div", { class: "stat__v num down" }, [fmtOrDash(r.decliners, 0)])]),
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u6DA8\u505C"]), el("div", { class: "stat__v num up" }, [fmtOrDash(r.limitUp, 0)])]),
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u8D5A\u94B1\u6548\u5E94"]), el("div", { class: "stat__v num" }, [fmtOrDash(r.moneyEffect, 0, "%")])])
        ]);
      });
      return true;
    case "capital":
      await renderSimple(body, "\u8D44\u91D1\u76D1\u63A7", async () => {
        const boards = await api.getBoards("industry");
        let state = { ...DEFAULT_SORT };
        const host = el("div");
        const paint = () => {
          host.replaceChildren(
            el("div", { class: "tbl-wrap" }, [
              el("table", { class: "tbl" }, [
                sortableThead(PANE_CAPITAL_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el("tbody", {}, sortRows(boards, state).slice(0, 20).map(
                  (b) => el("tr", {}, [
                    el("td", {}, [b.name]),
                    el("td", { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? "up" : "down"}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === void 0 ? "\u2014" : (b.mainNetInflow / 1e8).toFixed(2) + "\u4EBF"
                    ]),
                    el("td", { class: `num ${b.pct >= 0 ? "up" : "down"}` }, [`${b.pct.toFixed(2)}%`])
                  ])
                ))
              ])
            ])
          );
        };
        paint();
        return host;
      });
      return true;
    case "rhythm":
      await renderSimple(body, "\u8282\u594F", async () => {
        const r = await api.getMarketRhythm();
        return el("div", { class: "col" }, [
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u6DA8\u505C / \u8DCC\u505C"]), el("div", { class: "stat__v num" }, [`${fmtOrDash(r.limitUp, 0)} / ${fmtOrDash(r.limitDown, 0)}`])]),
          el("div", { class: "stat" }, [el("div", { class: "stat__k" }, ["\u6700\u9AD8\u8FDE\u677F"]), el("div", { class: "stat__v num up" }, [fmtOrDash(r.maxConsecutive, 0)])])
        ]);
      });
      return true;
    case "notes":
      body.replaceChildren(
        el("div", { class: "col" }, [
          el("div", { class: "page__sub" }, ["\u590D\u76D8\u7B14\u8BB0"]),
          ...store.get().notes.slice(0, 20).map(
            (n) => el("div", { class: "card", style: { padding: "8px" } }, [
              el("div", { style: { fontSize: "12px" } }, [n.title || "\u672A\u547D\u540D"]),
              el("div", { class: "page__sub" }, [(n.content || "").slice(0, 60)])
            ])
          )
        ])
      );
      return true;
    default:
      return false;
  }
}
var PANE_DRAGON_COLUMNS, PANE_CAPITAL_COLUMNS, PANE_ENTRIES, DEFAULT_COMPONENTS, KLT_OPTIONS;
var init_panes = __esm({
  "src/layout/panes.ts"() {
    "use strict";
    init_secid();
    init_store();
    init_api();
    init_tableSort();
    init_sortableTable();
    init_table();
    init_tree();
    init_defaultSymbols();
    PANE_DRAGON_COLUMNS = [
      { key: "name", label: "\u540D\u79F0", dir: "asc" },
      { key: "netAmount", label: "\u51C0\u4E70\u5165", dir: "desc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" }
    ];
    PANE_CAPITAL_COLUMNS = [
      { key: "name", label: "\u677F\u5757", dir: "asc" },
      { key: "mainNetInflow", label: "\u4E3B\u529B\u51C0\u6D41\u5165", dir: "desc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" }
    ];
    PANE_ENTRIES = [
      { key: "kline", name: "K\u7EBF" },
      { key: "listChart", name: "\u5217\u8868K\u7EBF" },
      { key: "heatmap", name: "\u70ED\u529B\u56FE" },
      { key: "rrg", name: "\u76F8\u5BF9\u8F6E\u52A8" },
      { key: "notes", name: "\u7B14\u8BB0" },
      { key: "stats", name: "\u7EDF\u8BA1" },
      { key: "dragon", name: "\u9F99\u864E\u699C" },
      { key: "news", name: "\u65B0\u95FB" },
      { key: "capital", name: "\u8D44\u91D1\u76D1\u63A7" },
      { key: "rhythm", name: "\u8282\u594F" }
    ];
    DEFAULT_COMPONENTS = ["kline", "kline", "listChart", "heatmap", "rrg"];
    KLT_OPTIONS = [
      { v: 1, n: "1\u5206" },
      { v: 5, n: "5\u5206" },
      { v: 15, n: "15\u5206" },
      { v: 30, n: "30\u5206" },
      { v: 60, n: "60\u5206" },
      { v: 101, n: "\u65E5" },
      { v: 102, n: "\u5468" },
      { v: 103, n: "\u6708" }
    ];
  }
});

// src/layout/pickers.ts
function openModal(build) {
  const modal2 = el("div", { class: "modal" });
  modal2.append(build(modal2));
  const onKey = (e) => {
    if (!modal2.isConnected) {
      document.removeEventListener("keydown", onKey);
      return;
    }
    if (e.key === "Escape") modal2.remove();
  };
  modal2.addEventListener("click", (e) => {
    if (e.target === modal2) modal2.remove();
  });
  document.addEventListener("keydown", onKey);
  document.body.append(modal2);
  return modal2;
}
function openComponentPicker(node, onPick) {
  openModal(
    (modal2) => el("div", { class: "modal__panel" }, [
      el("h3", { class: "modal__title" }, ["\u9009\u62E9\u7EC4\u4EF6"]),
      el("div", { class: "row" }, PANE_ENTRIES.map(
        (p) => el("button", {
          class: "btn btn--sm",
          onclick: () => {
            onPick(p.key);
            modal2.remove();
          }
        }, [p.name])
      )),
      el("div", { style: { marginTop: "12px", textAlign: "right" } }, [
        el("button", { class: "btn btn--sm", onclick: () => modal2.remove() }, ["\u5173\u95ED"])
      ])
    ])
  );
}
function openAddPanePicker(opts) {
  const { count, limit, targetId, onAdd } = opts;
  if (count >= limit) {
    toast(
      limit > 0 ? `\u5F53\u524D\u6863\u4F4D\u6700\u591A\u540C\u65F6\u5F00 ${limit} \u4E2A K \u7EBF\u7A97\u53E3\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u5F00\u66F4\u591A` : "\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u591A\u7A97\u53E3\u5E03\u5C40\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u5373\u53EF\u4F7F\u7528",
      "warn"
    );
    return;
  }
  openModal(
    (modal2) => el("div", { class: "modal__panel" }, [
      el("h3", { class: "modal__title" }, ["\u6DFB\u52A0\u9762\u677F"]),
      el("div", { class: "page__sub" }, [
        targetId ? "\u65B0\u7A97\u683C\u4F1A\u843D\u5728\u9009\u4E2D\u7A97\u683C\u65C1\u8FB9\uFF08\u8BE5\u7A97\u683C\u88AB\u5288\u6210\u4E24\u534A\uFF09" : "\u5F53\u524D\u6CA1\u6709\u53EF\u62C6\u5206\u7684\u7A97\u683C"
      ]),
      el("div", { class: "row", style: { marginTop: "10px" } }, PANE_ENTRIES.map(
        (p) => el("button", {
          class: "btn btn--sm",
          onclick: () => {
            if (!targetId) {
              toast("\u5F53\u524D\u6CA1\u6709\u53EF\u62C6\u5206\u7684\u7A97\u683C", "warn");
              return;
            }
            onAdd(p.key, p.name);
            modal2.remove();
          }
        }, [p.name])
      )),
      el("div", { style: { marginTop: "12px", textAlign: "right" } }, [
        el("button", { class: "btn btn--sm", onclick: () => modal2.remove() }, ["\u5173\u95ED"])
      ])
    ])
  );
}
function openSymbolPicker(opts) {
  const { names, onPick } = opts;
  const input = el("input", {
    class: "input",
    placeholder: "\u641C\u7D22\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3",
    oninput: (e) => {
      void doSearch(e.target.value.trim());
    }
  });
  const result = el("div", { class: "picker__result" });
  const symbolRow = (secid, name, code) => el("button", {
    class: "picker__row",
    onclick: () => {
      onPick(secid, name);
      modal2.remove();
      toast(`\u5DF2\u8F7D\u5165\u300C${name}\u300D`, "ok");
    }
  }, [
    el("span", {}, [name]),
    el("span", { class: "tbl__code" }, [code]),
    el("span", { class: "page__sub num" }, [displayCode(secid)])
  ]);
  const watchlistBlock = () => {
    const ids = store.get().watchGroups[0]?.secids ?? [];
    if (!ids.length) return el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u81EA\u9009\u80A1\uFF0C\u5148\u53BB\u300C\u81EA\u9009\u300D\u9875\u6DFB\u52A0"]);
    const nameMap = /* @__PURE__ */ new Map();
    for (const [secid, nm] of Object.entries(names)) nameMap.set(secid, nm);
    return el("div", {}, [
      el("div", { class: "page__sub" }, ["\u6211\u7684\u81EA\u9009"]),
      ...ids.map((secid) => symbolRow(secid, nameMap.get(secid) ?? displayCode(secid), secid.split(".")[1] ?? secid))
    ]);
  };
  let timer = null;
  const doSearch = async (q) => {
    if (timer) window.clearTimeout(timer);
    if (!q) {
      result.replaceChildren(watchlistBlock());
      return;
    }
    timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hits = await api.searchSymbols(q, 20);
          result.replaceChildren(
            hits.length ? el("div", {}, hits.map((s) => symbolRow(s.secid, s.name, s.code))) : el("div", { class: "empty" }, ["\u6CA1\u6709\u5339\u914D\u7684\u6807\u7684"])
          );
        } catch {
          result.replaceChildren(el("div", { class: "empty" }, ["\u641C\u7D22\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5"]));
        }
      })();
    }, 220);
  };
  const modal2 = openModal(
    () => el("div", { class: "modal__panel" }, [
      el("h3", { class: "modal__title" }, ["\u9009\u62E9\u6807\u7684"]),
      input,
      result,
      el("div", { style: { marginTop: "12px", textAlign: "right" } }, [
        el("button", { class: "btn btn--sm", onclick: () => modal2.remove() }, ["\u5173\u95ED"])
      ])
    ])
  );
  result.replaceChildren(watchlistBlock());
  input.focus();
}
var init_pickers = __esm({
  "src/layout/pickers.ts"() {
    "use strict";
    init_store();
    init_secid();
    init_api();
    init_panes();
  }
});

// src/market/heatRank.ts
var heatRank_exports = {};
__export(heatRank_exports, {
  createHeatRank: () => createHeatRank
});
function fmtPct2(pct2) {
  return `${pct2 >= 0 ? "+" : ""}${pct2.toFixed(2)}%`;
}
function fmtValue(v) {
  if (!Number.isFinite(v)) return "\u2014";
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}\u4EBF`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(2)}\u4E07`;
  return v.toFixed(0);
}
function pctClass2(pct2) {
  return pct2 > 0 ? "up" : pct2 < 0 ? "down" : "flat";
}
function createHeatRank(host, opts = {}) {
  const limit = opts.limit && opts.limit > 0 ? opts.limit : DEFAULT_RANK_LIMIT;
  const root2 = el("div", { class: "hrank" });
  let metric = opts.metric ?? "pct";
  let lastItems = [];
  host.replaceChildren(root2);
  function setData(items) {
    try {
      lastItems = items;
      const sorted = items.slice().sort((a, b) => b.pct - a.pct);
      let shown = sorted;
      if (sorted.length > limit) {
        const head = Math.ceil(limit / 2);
        const tail = limit - head;
        shown = [...sorted.slice(0, head), ...sorted.slice(-tail)];
      }
      const scaleRef = Math.max(
        MIN_SCALE_PCT,
        heatPercentile(shown.map((it) => Math.abs(it.pct)), SCALE_QUANTILE)
      );
      const amountMax = shown.reduce((mx, it) => Math.max(mx, Math.abs(it.value)), 1);
      const amountLogMax = Math.log(amountMax) / Math.log(LOG_SCALE_BASE);
      const scaleHint = metric === "pct" ? `\u6761\u5F62\u957F\u5EA6=\u6DA8\u8DCC\u5E45\uFF08\u4E2D\u7EBF=0%\uFF09\uFF5C\u6EE1\u683C \u2248 \xB1${scaleRef.toFixed(2)}%\uFF5C\u8F6F\u9971\u548C\uFF1A\u6781\u7AEF\u6DA8\u8DCC\u6E10\u8FD1\u6EE1\u683C` : `\u6761\u5F62\u957F\u5EA6=\u6210\u4EA4\u989D\uFF08\u5BF9\u6570\u523B\u5EA6\uFF0C\u4E0E\u6DA8\u8DCC\u65E0\u5173\uFF09\uFF5C\u6EE1\u683C\u2248${fmtValue(amountMax)}\uFF5C\u989C\u8272\u4ECD\u8868\u793A\u6DA8\u8DCC`;
      root2.replaceChildren(
        el("div", { class: "hrank__scale num" }, [scaleHint]),
        el("div", { class: "hrank__head" }, [
          el("span", {}, ["#"]),
          el("span", {}, ["\u540D\u79F0 / \u5206\u7EC4"]),
          el("span", {}, ["\u5F3A\u5F31"]),
          el("span", {}, ["\u6DA8\u8DCC\u5E45"]),
          el("span", {}, ["\u6210\u4EA4\u989D"])
        ])
      );
      shown.forEach((it, i) => {
        const [r, g, b] = pctToRgb(it.pct);
        const width = metric === "pct" ? Math.min(
          CENTER_PERCENT,
          Math.max(MIN_BAR_PERCENT, Math.tanh(Math.abs(it.pct) / scaleRef) * CENTER_PERCENT)
        ) : Math.min(
          CENTER_PERCENT,
          Math.max(
            MIN_BAR_PERCENT,
            Math.log(Math.max(1, Math.abs(it.value))) / Math.log(LOG_SCALE_BASE) / Math.max(1, amountLogMax) * CENTER_PERCENT
          )
        );
        const left = metric === "amount" ? 0 : it.pct >= 0 ? CENTER_PERCENT : CENTER_PERCENT - width;
        const row = el("div", {
          class: "hrank__row",
          title: `${it.name} ${fmtPct2(it.pct)} \xB7 ${it.groupName} \xB7 ${fmtValue(it.value)}`,
          onclick: () => {
            try {
              if (opts.onPick) {
                opts.onPick(it);
              } else if (it.secid) {
                openStock(it.secid);
              }
            } catch (e) {
              console.warn("[heatRank] \u70B9\u51FB\u699C\u5355\u884C\u5F02\u5E38", e);
            }
          }
        }, [
          el("span", { class: "hrank__rank num" }, [String(i + 1).padStart(3, "0")]),
          el("span", { class: "hrank__name" }, [
            it.name,
            el("small", { class: "hrank__group" }, [it.groupName])
          ]),
          el("span", { class: "hrank__bar" }, [
            el("i", {
              style: {
                left: `${left}%`,
                width: `${width}%`,
                background: `rgb(${r},${g},${b})`
              }
            })
          ]),
          el("span", { class: `hrank__pct num ${pctClass2(it.pct)}` }, [fmtPct2(it.pct)]),
          el("span", { class: "hrank__value num" }, [fmtValue(it.value)])
        ]);
        root2.append(row);
      });
    } catch (e) {
      root2.replaceChildren(el("div", { class: "pane__empty" }, ["\u70ED\u529B\u699C\u6E32\u67D3\u5931\u8D25"]));
      console.error("[heatRank] \u6E32\u67D3\u5F02\u5E38", e);
    }
  }
  return {
    setData,
    setMetric(next) {
      metric = next;
      setData(lastItems);
    },
    destroy() {
      root2.remove();
    }
  };
}
var DEFAULT_RANK_LIMIT, CENTER_PERCENT, MIN_BAR_PERCENT, SCALE_QUANTILE, MIN_SCALE_PCT, LOG_SCALE_BASE;
var init_heatRank = __esm({
  "src/market/heatRank.ts"() {
    "use strict";
    init_store();
    init_nav();
    init_heatmap();
    DEFAULT_RANK_LIMIT = 400;
    CENTER_PERCENT = 50;
    MIN_BAR_PERCENT = 1.5;
    SCALE_QUANTILE = 0.95;
    MIN_SCALE_PCT = 1;
    LOG_SCALE_BASE = 10;
  }
});

// src/market/rrgData.ts
var rrgData_exports = {};
__export(rrgData_exports, {
  DEFAULT_BOARD_COUNT: () => DEFAULT_BOARD_COUNT,
  RRG_PERIODS: () => RRG_PERIODS,
  loadRrgSeries: () => loadRrgSeries,
  rrgPeriodOption: () => rrgPeriodOption
});
function rrgPeriodOption(period) {
  return RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
}
function buildBenchmark(all) {
  const byT = /* @__PURE__ */ new Map();
  for (const s of all) {
    for (const b of s.bars) {
      const arr = byT.get(b.t);
      if (arr) arr.push(b.close);
      else byT.set(b.t, [b.close]);
    }
  }
  return Array.from(byT.entries()).sort((a, b) => a[0] - b[0]).map(([t, closes]) => ({
    t,
    open: closes[0],
    high: Math.max(...closes),
    low: Math.min(...closes),
    close: closes.reduce((a, b) => a + b, 0) / closes.length,
    volume: 0,
    amount: 0,
    pct: 0,
    turnover: 0
  }));
}
async function loadRrgSeries(boardCount = DEFAULT_BOARD_COUNT, period = "1d") {
  const key = `${boardCount}|${period}`;
  const cached2 = seriesCache.get(key);
  if (cached2 && Date.now() - cached2.at < CACHE_TTL_MS) return cached2.data;
  const data = await fetchRrgSeries(boardCount, period);
  seriesCache.set(key, { at: Date.now(), data });
  return data;
}
async function fetchRrgSeries(boardCount, period) {
  const opt = rrgPeriodOption(period);
  let boards = [];
  try {
    boards = (await api.getBoards("industry")).filter((b) => !!b.secid && !!b.code).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, boardCount);
  } catch {
    return [];
  }
  if (!boards.length) return [];
  const results = await Promise.all(
    boards.map(async (b) => {
      try {
        const k = await api.getKline(b.secid, opt.klt, 1, opt.limit);
        return { board: b, bars: k.bars };
      } catch {
        return null;
      }
    })
  );
  const valid = results.filter((r) => !!r && r.bars.length > 30);
  if (!valid.length) return [];
  const bench = buildBenchmark(valid);
  const rawSeries = valid.map(({ board, bars: bars2 }) => {
    const { r, m } = computeRsFromPrices(bars2, bench);
    return {
      code: board.code,
      name: board.name,
      r,
      m,
      pct: bars2.map((b) => b.pct),
      amt: bars2.map((b) => b.amount),
      amplitude: bars2.map((b, i) => {
        const prev = i > 0 ? bars2[i - 1].close : b.open;
        return prev > 0 ? (b.high - b.low) / prev * 100 : 0;
      }),
      vol: bars2.map((b) => b.volume)
    };
  });
  return alignRrgAxes(rawSeries);
}
var DEFAULT_BOARD_COUNT, RRG_PERIODS, CACHE_TTL_MS, seriesCache;
var init_rrgData = __esm({
  "src/market/rrgData.ts"() {
    "use strict";
    init_api();
    init_rrg();
    DEFAULT_BOARD_COUNT = 10;
    RRG_PERIODS = [
      { id: "1d", name: "\u65E5", klt: 101, limit: 250 },
      { id: "1w", name: "\u5468", klt: 102, limit: 250 },
      { id: "30min", name: "30\u5206", klt: 30, limit: 500 },
      { id: "5min", name: "5\u5206", klt: 5, limit: 1e3 }
    ];
    CACHE_TTL_MS = 6e4;
    seriesCache = /* @__PURE__ */ new Map();
  }
});

// src/market/rrgMini.ts
var rrgMini_exports = {};
__export(rrgMini_exports, {
  MINI_RRG_TRAIL_DAYS: () => MINI_RRG_TRAIL_DAYS,
  RRG_QUAD_LABEL: () => RRG_QUAD_LABEL,
  drawMiniRrg: () => drawMiniRrg,
  miniQuadrants: () => miniQuadrants
});
function drawMiniRrg(ctx, model, series, w, h, progress = 1, opts = {}) {
  if (!model || !model.trails.length) return;
  const showLabels = opts.showLabels ?? true;
  const trailDays = Math.max(1, Math.floor(opts.trailPoints ?? MINI_RRG_TRAIL_DAYS));
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = "middle";
  const frame2 = rrgFrameAt(model, progress);
  const cx = model.cx;
  const cy = model.cy;
  const quads = [
    { q: "improving", x: 0, y: 0, w: cx, h: cy, label: "\u6539\u5584" },
    { q: "leading", x: cx, y: 0, w: w - cx, h: cy, label: "\u9886\u5148" },
    { q: "lagging", x: 0, y: cy, w: cx, h: h - cy, label: "\u6EDE\u540E" },
    { q: "weakening", x: cx, y: cy, w: w - cx, h: h - cy, label: "\u8870\u9000" }
  ];
  for (const q of quads) {
    if (q.w <= 0 || q.h <= 0) continue;
    const c = RRG_QUAD_COLOR[q.q];
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.07)`;
    ctx.fillRect(q.x, q.y, q.w, q.h);
    if (showLabels && q.w > 46 && q.h > 30) {
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.6)`;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x + 6, q.y + 13);
    }
  }
  ctx.strokeStyle = "rgba(255,255,255,.28)";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(255,255,255,.45)";
  ctx.font = "10px ui-monospace, monospace";
  ctx.fillText("100", cx + 4, cy - 4);
  for (let i = 0; i < model.trails.length; i++) {
    const trail = model.trails[i];
    const segs = rrgTrailSegments(model, i, frame2, trailDays);
    const c = RRG_QUAD_COLOR[trail.quad];
    for (const seg of segs) {
      if (seg.points.length < 2) continue;
      ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${seg.alpha.toFixed(3)})`;
      ctx.lineWidth = seg.width;
      ctx.lineJoin = "round";
      ctx.beginPath();
      seg.points.forEach((p, k) => {
        if (k === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      });
      ctx.stroke();
    }
  }
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  for (let i = 0; i < model.trails.length; i++) {
    const trail = model.trails[i];
    const raw = trail.raw;
    const win = rrgTailWindow(model, i, frame2, trailDays);
    if (win.rawEnd < 0) continue;
    const weight = model.perframe[frame2]?.[i] ?? 1;
    const c = RRG_QUAD_COLOR[trail.quad];
    const denom = win.rawEnd - 1 - win.rawStart;
    for (let j = win.rawStart; j < win.rawEnd; j++) {
      const headRatio = denom > 0 ? (j - win.rawStart) / denom : 0;
      const wj = model.perframe[Math.min(j, model.frames - 1)]?.[i] ?? weight;
      const r = rrgBubbleRadius(wj, headRatio);
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${rrgBubbleAlpha(headRatio).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(raw[j][0], raw[j][1], r, 0, Math.PI * 2);
      ctx.fill();
    }
    const head = raw[win.rawEnd];
    if (!head) continue;
    const hr = rrgHeadRadius(weight);
    ctx.beginPath();
    ctx.arc(head[0], head[1], hr, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,.92)";
    ctx.lineWidth = rrgHeadStrokeWidth(hr);
    ctx.stroke();
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.9)`;
    ctx.fill();
    const name = trail.name;
    const showName = w > 220 || Math.abs((series[i]?.r[Math.min(frame2, (series[i]?.r.length ?? 1) - 1)] ?? 100) - 100) > 3;
    if (showName) {
      ctx.fillStyle = "#EEF1F5";
      ctx.fillText(name, head[0] + hr + 3, head[1] + 3);
    }
  }
}
function miniQuadrants(model, series, frame2) {
  const out = /* @__PURE__ */ new Map();
  for (let i = 0; i < model.trails.length; i++) {
    const s = series[i];
    if (!s) continue;
    const idx = Math.min(frame2, s.r.length - 1);
    const r = s.r[idx];
    const m = s.m[idx];
    if (!Number.isFinite(r) || !Number.isFinite(m)) continue;
    out.set(model.trails[i].code, rrgQuadrant(r, m));
  }
  return out;
}
var MINI_RRG_TRAIL_DAYS;
var init_rrgMini = __esm({
  "src/market/rrgMini.ts"() {
    "use strict";
    init_rrg();
    MINI_RRG_TRAIL_DAYS = 20;
  }
});

// src/pages/layoutPage.ts
var layoutPage_exports = {};
__export(layoutPage_exports, {
  ALL_ARRANGEMENT_COUNTS: () => ALL_ARRANGEMENT_COUNTS,
  arrangementsForCount: () => arrangementsForCount,
  render: () => render3
});
async function render3(host) {
  const runtimes = /* @__PURE__ */ new Map();
  const paneNamesCache = {};
  function initialArrangement() {
    const limit = Math.max(1, windowLimit());
    let best = allArrangements()[0];
    for (const a of allArrangements()) if (a.count <= limit && a.count > best.count) best = a;
    return best;
  }
  const startArrangement = initialArrangement();
  let tree = buildDefaultTree(startArrangement);
  let arrangement = startArrangement;
  let activePaneId = "";
  let arrangementIndex = allArrangements().findIndex((a) => a.count === startArrangement.count && a.rows.join() === startArrangement.rows.join());
  const presetHost = el("div", { class: "layout-grid" });
  const templateHost = el("div", { class: "row" });
  const kltSel = el("select", { class: "select", "aria-label": "K \u7EBF\u5468\u671F" }, KLT_OPTIONS.map(
    (k) => el("option", { value: String(k.v), selected: k.v === store.get().settings.klt }, [k.n])
  ));
  const styleSel = el("select", { class: "select", "aria-label": "K \u7EBF\u6837\u5F0F" }, [
    { v: "hollow", n: "\u7A7A\u5FC3\u8721\u70DB" },
    { v: "ohlc", n: "\u7F8E\u56FD\u7EBF" },
    { v: "area", n: "\u9762\u79EF\u56FE" },
    { v: "hidden", n: "\u9690\u85CFK\u7EBF" }
  ].map((s) => el("option", { value: s.v, selected: s.v === store.get().settings.candleStyle }, [s.n])));
  const indicatorPicker = multiSelect({
    options: INDICATORS.map((ind) => {
      const unlocked = store.hasIndicator(ind.id);
      return {
        value: ind.id,
        label: unlocked ? ind.name : `${ind.name} \u{1F512}`,
        disabled: !unlocked,
        title: unlocked ? ind.name : `${ind.name}\uFF08\u5F53\u524D\u6863\u4F4D\u4E0D\u53EF\u7528\uFF0C\u5347\u7EA7\u4F1A\u5458\u89E3\u9501\uFF09`
      };
    }),
    selected: store.hasIndicator("ma") ? ["ma"] : [],
    placeholder: "\u9009\u62E9\u6307\u6807",
    width: 200,
    onChange: (ids) => applyIndicators(ids)
  });
  indicatorPicker.setTitle(`\u5DF2\u9009 ${indicatorPicker.getSelected().length} \u4E2A \xB7 \u4E0A\u9650 ${indicatorLimit()}`);
  function applyIndicators(ids) {
    const limit = indicatorLimit();
    let next = ids;
    if (next.length > limit) {
      next = next.slice(0, limit);
      indicatorPicker.setSelected(next);
      toast(
        limit > 0 ? `\u5F53\u524D\u6863\u4F4D\u6BCF\u5F20\u56FE\u6700\u591A ${limit} \u4E2A\u6307\u6807\uFF0C\u5DF2\u4FDD\u7559\u524D ${limit} \u4E2A\uFF1B\u5347\u7EA7\u4F1A\u5458\u53EF\u53E0\u52A0\u66F4\u591A` : "\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u6307\u6807\u53E0\u52A0\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u5373\u53EF\u4F7F\u7528",
        "warn"
      );
    }
    indicatorPicker.setTitle(`\u5DF2\u9009 ${next.length} \u4E2A \xB7 \u4E0A\u9650 ${limit}`);
    for (const p of collectPanes(tree)) {
      if (p.componentKey === "kline") {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...n.args ?? {}, indicators: next } }));
      }
    }
    renderWorkspace();
  }
  const quotaHint = el("span", { class: "page__sub num" }, ["\u7A97\u683C 0/0"]);
  function updateQuotaHint() {
    quotaHint.textContent = `\u7A97\u683C ${countPanes(tree)}/${windowLimit()}`;
  }
  let playing = false;
  let playSpeed = 1;
  let replayPos = 1;
  const replayLabel = el("span", { class: "page__sub num" }, ["\u2014"]);
  const playBtn = el("button", { class: "btn btn--sm" }, ["\u25B6 \u56DE\u64AD"]);
  const speedSel = el("select", { class: "select", "aria-label": "\u56DE\u64AD\u901F\u5EA6" }, [0.5, 1, 2, 4].map((s) => el("option", { value: String(s), selected: s === 1 }, [`${s}x`])));
  playBtn.addEventListener("click", () => {
    playing = !playing;
    playBtn.textContent = playing ? "\u275A\u275A \u6682\u505C" : "\u25B6 \u56DE\u64AD";
    if (playing) startReplay();
    else stopReplay();
  });
  speedSel.addEventListener("change", () => {
    playSpeed = Number(speedSel.value);
  });
  let replayTimer = null;
  function stopReplay() {
    if (replayTimer) window.clearInterval(replayTimer);
    replayTimer = null;
  }
  function startReplay() {
    stopReplay();
    replayPos = 0;
    replayTimer = window.setInterval(() => {
      replayPos += 0.02 * playSpeed;
      if (replayPos >= 1) {
        replayPos = 1;
        playing = false;
        playBtn.textContent = "\u25B6 \u56DE\u64AD";
        stopReplay();
      }
      applyReplay();
    }, 100);
  }
  function applyReplay() {
    for (const rt of runtimes.values()) {
      const chart = rt.chart;
      if (!chart) continue;
      const range2 = chart.getRange();
      const total = range2.i1 - range2.i0;
      const count = Math.max(20, Math.round(total * (1 - replayPos)));
      const i1 = range2.i1;
      chart.setRange(Math.max(0, i1 - count), i1);
      replayLabel.textContent = `${Math.round(replayPos * 100)}%`;
    }
  }
  const workspace = el("div", { class: "workspace" });
  const toolbarRow = el("div", { class: "row", style: { marginBottom: "8px" } }, [
    el("span", { class: "page__sub" }, ["\u9884\u7F6E\u5E03\u5C40"]),
    el("span", { class: "page__sub" }, ["\xB7 39 \u79CD\u6392\u6CD5 \xB7 1\u201316 \u683C"]),
    el("button", {
      class: "btn btn--sm",
      onclick: () => {
        const name = prompt("\u4FDD\u5B58\u5E03\u5C40\u6A21\u677F\u540D\u79F0", `\u5E03\u5C40 ${(/* @__PURE__ */ new Date()).toLocaleTimeString("zh-CN")}`);
        if (!name) return;
        const limit = layoutLimit();
        if (templateStore().list().length >= limit) {
          toast(`\u5F53\u524D\u6863\u4F4D\u6700\u591A\u4FDD\u5B58 ${limit} \u4E2A\u5E03\u5C40\u6A21\u677F\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u4FDD\u5B58\u66F4\u591A`, "warn");
          return;
        }
        templateStore().save(name, tree);
        renderTemplates();
        toast("\u5E03\u5C40\u5DF2\u4FDD\u5B58", "ok");
      }
    }, ["\u4FDD\u5B58\u6A21\u677F"]),
    el("button", {
      class: "btn btn--sm",
      title: "\u6DFB\u52A0\u4E00\u4E2A\u7A97\u683C\uFF08\u628A\u9009\u4E2D\u7684\u7A97\u683C\u5288\u6210\u4E24\u534A\uFF0C\u65B0\u683C\u843D\u5728\u65C1\u8FB9\uFF09",
      onclick: () => addPane()
    }, ["\u6DFB\u52A0\u9762\u677F"]),
    el("span", { class: "page__sub" }, ["\u5468\u671F"]),
    kltSel,
    el("span", { class: "page__sub" }, ["\u6837\u5F0F"]),
    styleSel,
    el("span", { class: "page__sub" }, ["\u6307\u6807"]),
    indicatorPicker.root,
    el("button", {
      class: "btn btn--sm",
      title: "\u811A\u672C\u6307\u6807\uFF1A\u7528 TScript \u5199\u81EA\u5B9A\u4E49\u6307\u6807\u5E76\u753B\u5230\u56FE\u4E0A",
      onclick: () => openScriptPanel(() => renderWorkspace())
    }, ["\u811A\u672C\u6307\u6807"]),
    // 额度常驻可见：用户随时能看到自己开了几个窗格、上限是多少
    quotaHint,
    playBtn,
    speedSel,
    replayLabel
  ]);
  const toolbar = el("div", {
    style: {
      position: "absolute",
      inset: "0 0 auto 0",
      zIndex: "10",
      background: "var(--surface-solid)",
      borderBottom: "1px solid var(--outline)",
      padding: "8px 12px",
      maxHeight: "46%",
      overflow: "auto"
    }
  }, [
    toolbarRow,
    presetHost,
    el("div", { style: { height: "8px" } }),
    templateHost
  ]);
  let paneFill = "default";
  const fillSeg = el("div", { class: "seg" }, [
    el("button", {
      class: "is-on",
      title: "\u9ED8\u8BA4\uFF1A\u524D 5 \u683C\u653E\u56FA\u5B9A\u7EC4\u4EF6\uFF0C\u5176\u4F59\u653E K \u7EBF",
      onclick: () => setPaneFill("default")
    }, ["\u9ED8\u8BA4"]),
    el("button", {
      title: "\u5217\u8868K\u7EBF\uFF1A\u6240\u6709\u683C\u5B50\u90FD\u662F K \u7EBF\uFF0C\u6309\u81EA\u9009\u987A\u5E8F\u81EA\u52A8\u586B\u6EE1",
      onclick: () => setPaneFill("listKline")
    }, ["\u5217\u8868K\u7EBF"])
  ]);
  function buildTreeFor(arr) {
    if (paneFill !== "listKline") return buildDefaultTree(arr);
    const secids = watchlistSecids();
    if (!secids.length) return buildDefaultTree(arr);
    let seq = 0;
    return buildTree(arr, () => {
      const secid = secids[seq % secids.length];
      seq += 1;
      return makePane("kline", { secid, name: "" });
    });
  }
  function setPaneFill(mode) {
    paneFill = mode;
    fillSeg.querySelectorAll("button").forEach((b, i) => {
      b.classList.toggle("is-on", (i === 0 ? "default" : "listKline") === mode);
    });
    tree = buildTreeFor(arrangement);
    renderWorkspace();
    if (mode === "listKline") {
      const n = watchlistSecids().length;
      toast(
        n ? `\u683C\u5B50\u5185\u5BB9\uFF1A\u5217\u8868K\u7EBF\uFF08\u6309\u81EA\u9009\u987A\u5E8F\u586B\u5165 ${countPanes(tree)} \u683C\uFF0C\u81EA\u9009\u5171 ${n} \u53EA\uFF09` : "\u683C\u5B50\u5185\u5BB9\uFF1A\u5217\u8868K\u7EBF\uFF08\u8FD8\u6CA1\u6709\u81EA\u9009\u80A1\uFF0C\u5148\u53BB\u300C\u81EA\u9009\u300D\u9875\u6DFB\u52A0\uFF09",
        n ? "ok" : "warn"
      );
    } else {
      toast("\u683C\u5B50\u5185\u5BB9\uFF1A\u9ED8\u8BA4", "ok");
    }
  }
  const sideHost = el("aside", { class: "layout-side" });
  const sideBtn = el("button", { class: "btn btn--sm", title: "\u6253\u5F00\u81EA\u9009\u4FA7\u680F\uFF1A\u70B9\u8C01\u6362\u8C01" }, ["\u81EA\u9009"]);
  let sideOpen = false;
  function syncWorkspaceTop() {
    const h = Math.max(0, Math.round(toolbar.offsetHeight));
    const px = `${h}px`;
    workspace.style.top = px;
    sideHost.style.top = px;
  }
  sideBtn.addEventListener("click", () => {
    sideOpen = !sideOpen;
    sideBtn.classList.toggle("is-on", sideOpen);
    sideHost.style.display = sideOpen ? "flex" : "none";
    workspace.style.right = sideOpen ? "260px" : "0";
    if (sideOpen) void renderSide();
    renderWorkspace();
  });
  function applyToActivePane(secid, name) {
    if (!activePaneId) {
      toast("\u5148\u70B9\u4E00\u4E0B\u8981\u66FF\u6362\u7684\u7A97\u683C\u9009\u4E2D\u5B83\uFF0C\u518D\u70B9\u81EA\u9009\u80A1", "warn");
      return;
    }
    const pane = collectPanes(tree).find((p) => p.id === activePaneId);
    if (!pane) {
      toast("\u9009\u4E2D\u7684\u7A97\u683C\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9", "warn");
      return;
    }
    const wasTool = pane.componentKey !== "kline" && pane.componentKey !== "listChart";
    tree = replacePane(tree, pane.id, (p) => ({
      ...p,
      componentKey: "kline",
      args: { ...p.args ?? {}, secid, name }
    }));
    renderWorkspace();
    toast(
      wasTool ? `\u300C${name || displayCode(secid)}\u300D\u5DF2\u8F7D\u5165\u9009\u4E2D\u7684\u7A97\u683C\uFF08\u539F\u7EC4\u4EF6\u88AB\u66FF\u6362\u4E3A K \u7EBF\uFF09` : `\u300C${name || displayCode(secid)}\u300D\u5DF2\u8F7D\u5165\u9009\u4E2D\u7684\u7A97\u683C`,
      "ok"
    );
  }
  async function renderSide() {
    sideHost.replaceChildren(el("div", { class: "layout-side__head" }, ["\u6211\u7684\u81EA\u9009"]));
    const secids = watchlistSecids();
    if (!secids.length) {
      sideHost.append(el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u81EA\u9009\u80A1\uFF0C\u5148\u53BB\u300C\u81EA\u9009\u300D\u9875\u6DFB\u52A0"]));
      return;
    }
    let quotes = [];
    try {
      quotes = await api.getQuotes(secids.slice(0, 40));
    } catch {
      quotes = [];
    }
    const byId = new Map(quotes.map((q) => [q.secid, q]));
    const list = el("div", { class: "layout-side__list" });
    for (const secid of secids.slice(0, 40)) {
      const q = byId.get(secid);
      list.append(el("div", {
        class: "layout-side__item",
        title: "\u70B9\u51FB\u540E\uFF1A\u9009\u4E2D\u7684\u7A97\u683C\u6362\u6210\u8FD9\u53EA\u7968\u7684 K \u7EBF",
        onclick: () => applyToActivePane(secid, q?.name ?? "")
      }, [
        el("span", { class: "layout-side__name" }, [q?.name || displayCode(secid)]),
        el("span", {
          class: `num ${q ? q.pct >= 0 ? "up" : "down" : ""}`
        }, [q ? `${q.pct >= 0 ? "+" : ""}${q.pct.toFixed(2)}%` : "\u2014"])
      ]));
    }
    sideHost.append(list);
  }
  toolbarRow.append(el("span", { class: "page__sub" }, ["\u683C\u5B50\u5185\u5BB9"]), fillSeg, sideBtn);
  function renderPresets() {
    presetHost.replaceChildren();
    const all = allArrangements();
    all.forEach((a, idx) => {
      const cells = cellsOf(a);
      const preview = el("div", { class: "layout-thumb__preview" });
      const rows = a.bigLeft ? [1, a.count - 1] : Array.from({ length: a.rows.length }, (_, r) => a.rows[r]);
      const maxRows = Math.max(...rows, 1);
      preview.style.gridTemplateRows = `repeat(${maxRows}, 1fr)`;
      for (const row of rows) {
        const rowEl = el("div", { style: { display: "grid", gap: "2px", gridTemplateColumns: `repeat(${row}, 1fr)` } });
        for (let i = 0; i < row; i++) rowEl.append(el("div", { style: { background: "var(--surface-highest)", borderRadius: "2px" } }));
        preview.append(rowEl);
      }
      const key = arrangementKey(a, idx);
      const winLimit = windowLimit();
      const overLimit = a.count > winLimit;
      const thumb = el("div", {
        class: "layout-thumb" + (key === arrangementKey(arrangement, arrangementIndex) ? " is-on" : "") + (overLimit ? " is-locked" : ""),
        title: overLimit ? `${a.label}\uFF08${a.count} \u683C\uFF09\xB7 \u5F53\u524D\u6863\u4F4D\u6700\u591A ${winLimit} \u4E2A\u7A97\u53E3\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u5F00\u66F4\u591A` : `${a.label}\uFF08${a.count} \u683C\uFF09`,
        onclick: () => {
          const limit = windowLimit();
          if (a.count > limit) {
            toast(
              limit > 0 ? `\u5F53\u524D\u6863\u4F4D\u6700\u591A\u540C\u65F6\u5F00 ${limit} \u4E2A K \u7EBF\u7A97\u53E3\uFF0C\u300C${a.label}\u300D\u662F ${a.count} \u683C\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u5F00\u66F4\u591A` : "\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u591A\u7A97\u53E3\u5E03\u5C40\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u5373\u53EF\u4F7F\u7528",
              "warn"
            );
            return;
          }
          arrangementIndex = idx;
          arrangement = a;
          tree = buildTreeFor(a);
          renderPresets();
          renderWorkspace();
        }
      }, [preview, el("div", {}, [`${a.label}`]), el("div", { class: "page__sub" }, [`${a.count} \u683C`])]);
      presetHost.append(thumb);
    });
    syncWorkspaceTop();
  }
  function renderTemplates() {
    templateHost.replaceChildren();
    const list = templateStore().list();
    if (!list.length) {
      templateHost.append(el("span", { class: "page__sub" }, ["\u6682\u65E0\u4FDD\u5B58\u7684\u5E03\u5C40\u6A21\u677F"]));
      return;
    }
    for (const tpl of list) {
      templateHost.append(
        el("span", {
          class: "chip",
          title: "\u70B9\u51FB\u5E94\u7528\u8BE5\u5E03\u5C40",
          onclick: () => {
            const limit = windowLimit();
            const panes = countPanes(tpl.tree);
            if (panes > limit) {
              toast(
                limit > 0 ? `\u300C${tpl.name}\u300D\u6709 ${panes} \u4E2A\u7A97\u53E3\uFF0C\u8D85\u8FC7\u5F53\u524D\u6863\u4F4D\u7684 ${limit} \u4E2A\u4E0A\u9650\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u5F00\u66F4\u591A` : "\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u591A\u7A97\u53E3\u5E03\u5C40\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u5373\u53EF\u4F7F\u7528",
                "warn"
              );
              return;
            }
            tree = tpl.tree;
            renderWorkspace();
            toast(`\u5DF2\u5E94\u7528\u300C${tpl.name}\u300D`, "ok");
          }
        }, [tpl.name]),
        el("span", {
          class: "chip",
          title: "\u5220\u9664",
          onclick: (e) => {
            e.stopPropagation();
            templateStore().remove(tpl.id);
            renderTemplates();
          }
        }, ["\u2715"])
      );
    }
    syncWorkspaceTop();
  }
  function destroyRuntime(paneId) {
    const rt = runtimes.get(paneId);
    if (!rt) return;
    rt.chart?.destroy();
    if (rt.timer) window.clearInterval(rt.timer);
    rt.cleanup?.();
    rt.cleanup = void 0;
    runtimes.delete(paneId);
  }
  function destroyAllRuntimes() {
    for (const id of Array.from(runtimes.keys())) destroyRuntime(id);
  }
  async function renderPaneBody(node, body) {
    const args = paneArgs(node);
    const rt = runtimes.get(node.id) ?? {};
    runtimes.set(node.id, rt);
    switch (node.componentKey) {
      case "kline":
        await renderKlinePane(node, body, rt, args);
        break;
      case "listChart":
        await renderListPane(node, body, args);
        break;
      case "heatmap":
        await renderHeatmapPane(node, body, rt);
        break;
      case "rrg":
        await renderRrgPane(body, rt);
        break;
      case "dragon":
      case "news":
      case "stats":
      case "capital":
      case "rhythm":
      case "notes":
        await renderSimplePaneBody(body, node.componentKey);
        break;
      default:
        body.replaceChildren(el("div", { class: "pane__empty" }, ["\u7A7A\u7A97\u683C"]));
    }
  }
  async function renderKlinePane(node, body, rt, args) {
    const rawSecid = args.secid ? String(args.secid) : "";
    if (!rawSecid) {
      body.replaceChildren(
        el("div", { class: "pane__empty" }, [
          el("div", {}, ["\u8BE5\u7A97\u683C\u5C1A\u672A\u9009\u62E9\u6807\u7684"]),
          el("div", { class: "page__sub" }, ["\u70B9\u51FB\u7A97\u683C\u6807\u9898\u5373\u53EF\u641C\u7D22\u5E76\u9009\u62E9\u80A1\u7968"])
        ])
      );
      return;
    }
    const secid = rawSecid;
    const klt = Number(args.klt ?? kltSel.value);
    const style = String(args.style ?? styleSel.value);
    const indicatorIds = args.indicators ?? selectedIndicators();
    const host2 = el("div", { class: "chart-host" });
    body.replaceChildren(host2);
    let series;
    try {
      series = await api.getKline(secid, klt, 1, clampKlineLimit(1500));
    } catch (e) {
      body.replaceChildren(el("div", { class: "pane__empty" }, [`K \u7EBF\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
      return;
    }
    if (!series.bars.length) {
      body.replaceChildren(el("div", { class: "pane__empty" }, ["\u6682\u65E0 K \u7EBF\u6570\u636E"]));
      return;
    }
    const chart = rt.chart ?? createChart(host2, { style, showVolume: true, theme: store.get().settings.theme });
    rt.chart = chart;
    chart.setData(series.bars);
    chart.setSpec(buildChartSpec(series.bars, indicatorIds, style, { scripts: store.enabledScripts() }));
    markDegradedSource(body, series);
  }
  function selectedIndicators() {
    return indicatorPicker.getSelected();
  }
  async function renderListPane(node, body, args) {
    body.replaceChildren(el("div", { class: "pane__empty" }, ["\u52A0\u8F7D\u884C\u60C5\u2026"]));
    const secids = args.secids ?? store.get().watchGroups[0]?.secids ?? [];
    const klinePanes = collectPanes(tree).filter((p) => p.componentKey === "kline");
    if (!klinePanes.length) {
      body.replaceChildren(el("div", { class: "pane__empty" }, ["\u5F53\u524D\u5E03\u5C40\u6CA1\u6709 K \u7EBF\u7A97\u683C\uFF0C\u5148\u628A\u67D0\u4E2A\u7A97\u683C\u5207\u6362\u4E3A K \u7EBF\u518D\u6765\u9009\u80A1"]));
      return;
    }
    const savedTarget = args.targetPaneId ? String(args.targetPaneId) : "";
    let targetId = klinePanes.some((p) => p.id === savedTarget) ? savedTarget : klinePanes[0].id;
    const targetSel = el(
      "select",
      { class: "select select--mini", "aria-label": "\u70ED\u529B\u56FE\u76EE\u6807" },
      klinePanes.map((p, i) => el("option", {
        value: p.id,
        selected: p.id === targetId
      }, [`K\u7EBF\u7A97\u683C ${i + 1} \xB7 ${paneTitle(p)}`]))
    );
    const apply = (q) => {
      setPaneArg(node, "targetPaneId", targetId);
      setPaneArgById(targetId, "secid", q.secid);
      setPaneArgById(targetId, "name", q.name);
      toast(`\u5DF2\u5C06\u300C${q.name}\u300D\u8F7D\u5165 K\u7EBF\u7A97\u683C ${klinePanes.findIndex((p) => p.id === targetId) + 1}`, "ok");
    };
    targetSel.addEventListener("change", () => {
      targetId = targetSel.value;
      setPaneArg(node, "targetPaneId", targetId);
    });
    try {
      const quotes = await api.getQuotes(secids.slice(0, 40));
      for (const q of quotes) paneNamesCache[q.secid] = q.name;
      const tableHost = el("div");
      let sortState = { ...DEFAULT_SORT };
      const DOUBLE_CLICK_GUARD_MS = 220;
      let clickTimer;
      const cancelPendingClick = () => {
        if (clickTimer !== void 0) {
          clearTimeout(clickTimer);
          clickTimer = void 0;
        }
      };
      const paintTable = () => {
        tableHost.replaceChildren(
          renderQuoteTable(quotes, {
            watchable: false,
            onRow: (q) => {
              cancelPendingClick();
              clickTimer = setTimeout(() => {
                clickTimer = void 0;
                apply(q);
              }, DOUBLE_CLICK_GUARD_MS);
            },
            onRowDbl: (q) => {
              cancelPendingClick();
              apply(q);
              openStock(q.secid);
            },
            clientSort: {
              state: sortState,
              onSort: (next) => {
                sortState = next;
                paintTable();
              }
            }
          })
        );
      };
      paintTable();
      const table4 = tableHost;
      const bar = el("div", { class: "pane__tip" }, [
        el("span", { class: "page__sub" }, ["\u70B9\u51FB\u4E2A\u80A1\u8F7D\u5165\u5230"]),
        targetSel,
        el("span", { class: "page__sub" }, ["\xB7 \u53CC\u51FB\u6253\u5F00\u4E2A\u80A1\u8BE6\u60C5"])
      ]);
      body.replaceChildren(el("div", { class: "pane__stack" }, [bar, table4]));
      body.querySelectorAll(".tbl tbody tr").forEach((tr) => {
        tr.setAttribute("draggable", "true");
        tr.addEventListener("dragstart", (e) => {
          const idx = Array.from(tr.parentElement?.children ?? []).indexOf(tr);
          const q = quotes[idx];
          if (!q) return;
          e.dataTransfer?.setData("text/thl-symbol", JSON.stringify({ secid: q.secid, name: q.name }));
        });
      });
    } catch (e) {
      body.replaceChildren(el("div", { class: "pane__empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  async function renderHeatmapPane(node, body, rt) {
    const host2 = el("div", { class: "chart-host chart-host--flush" });
    body.replaceChildren(host2);
    try {
      const { createHeatRank: createHeatRank2 } = await Promise.resolve().then(() => (init_heatRank(), heatRank_exports));
      const list = await api.getList("all", { sort: "amount", size: 600 });
      const items = list.items.map((q) => ({
        code: q.code,
        secid: q.secid,
        name: q.name,
        // 成交额为 0 时用总市值兜底，保证盘前也有榜单
        value: q.amount > 0 ? q.amount : q.marketCap ?? 0,
        pct: q.pct,
        group: q.industry ?? "\u5176\u4ED6",
        groupName: q.industry ?? "\u5176\u4ED6"
      })).filter((it) => it.value > 0);
      const rank = createHeatRank2(host2, { limit: 120 });
      rank.setData(items);
      rt.cleanup?.();
      rt.cleanup = () => rank.destroy();
    } catch (e) {
      body.replaceChildren(el("div", { class: "pane__empty" }, [`\u70ED\u529B\u699C\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  async function renderRrgPane(body, rt) {
    if (!store.hasFeature("rrg")) {
      const need = tierNameForFeature("rrg");
      body.replaceChildren(
        el("div", { class: "pane__empty" }, [
          el("div", {}, [featureLockText("rrg", "\u76F8\u5BF9\u8F6E\u52A8")]),
          el("div", { class: "page__sub" }, [
            need ? `\u5F53\u524D\u6863\u4F4D\u4E0D\u542B\u8BE5\u529F\u80FD\uFF0C\u5347\u7EA7\u5230 ${need} \u540E\u53EF\u5728\u300C\u76F8\u5BF9\u8F6E\u52A8\u300D\u9875\u67E5\u770B\u5B8C\u6574\u7248` : "\u53EF\u5728\u300C\u76F8\u5BF9\u8F6E\u52A8\u300D\u9875\u67E5\u770B"
          ])
        ])
      );
      return;
    }
    const canvas = el("canvas", { class: "chart-host chart-host--flush" });
    body.replaceChildren(canvas);
    body.append(el("div", { class: "pane__loading" }, ["\u52A0\u8F7D\u884C\u4E1A\u8F6E\u52A8\u2026"]));
    try {
      const { loadRrgSeries: loadRrgSeries2 } = await Promise.resolve().then(() => (init_rrgData(), rrgData_exports));
      const { computeRrg: computeRrg3 } = await Promise.resolve().then(() => (init_rrg(), rrg_exports));
      const { drawMiniRrg: drawMiniRrg2 } = await Promise.resolve().then(() => (init_rrgMini(), rrgMini_exports));
      const series = await loadRrgSeries2(6);
      if (!series.length) {
        body.replaceChildren(el("div", { class: "pane__empty" }, ["\u884C\u4E1A\u677F\u5757\u6570\u636E\u4E0D\u53EF\u7528\uFF0C\u6682\u65F6\u65E0\u6CD5\u8BA1\u7B97\u8F6E\u52A8"]));
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = () => {
        const w2 = Math.max(120, canvas.clientWidth || 300);
        const h2 = Math.max(100, canvas.clientHeight || 200);
        canvas.width = Math.round(w2 * dpr);
        canvas.height = Math.round(h2 * dpr);
        return { w: w2, h: h2 };
      };
      const { w, h } = size();
      const model = computeRrg3(series, "composite", w, h);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMiniRrg2(ctx, model, series, w, h, 1, { showLabels: w > 200 });
      body.querySelector(".pane__loading")?.remove();
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
        const nw = Math.max(120, canvas.clientWidth || 300);
        const nh = Math.max(100, canvas.clientHeight || 200);
        if (nw === w && nh === h) return;
        canvas.width = Math.round(nw * dpr);
        canvas.height = Math.round(nh * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const m2 = computeRrg3(series, "composite", nw, nh);
        drawMiniRrg2(ctx, m2, series, nw, nh, 1, { showLabels: nw > 200 });
      }) : null;
      ro?.observe(canvas);
      rt.cleanup?.();
      rt.cleanup = () => ro?.disconnect();
    } catch (e) {
      body.replaceChildren(el("div", { class: "pane__empty" }, [`\u76F8\u5BF9\u8F6E\u52A8\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  function setPaneArg(node, key, value) {
    tree = replacePane(tree, node.id, (p) => ({ ...p, args: { ...p.args ?? {}, [key]: value } }));
    renderWorkspace();
  }
  function setPaneArgById(paneId, key, value) {
    let hit = false;
    tree = replacePane(tree, paneId, (p) => {
      hit = true;
      return { ...p, args: { ...p.args ?? {}, [key]: value } };
    });
    if (hit) renderWorkspace();
  }
  function renderWorkspace() {
    destroyAllRuntimes();
    workspace.replaceChildren();
    updateQuotaHint();
    const rect = workspace.getBoundingClientRect();
    const w = Math.max(320, rect.width);
    const h = Math.max(240, rect.height);
    const { panes, splits } = rectsOf(tree, 0, 0, w, h, LAYOUT_CONST.SPLIT_W);
    for (const p of panes) {
      const node = p.node;
      const paneEl = el("div", {
        class: "pane" + (node.id === activePaneId ? " is-active" : ""),
        style: { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` },
        dataset: { paneId: node.id },
        onclick: () => {
          activePaneId = node.id;
          workspace.querySelectorAll(".pane").forEach((n) => n.classList.remove("is-active"));
          paneEl.classList.add("is-active");
        },
        ondblclick: () => pickComponentFor(node),
        ondragover: (e) => {
          e.preventDefault();
          paneEl.style.borderColor = "var(--accent)";
        },
        ondragleave: () => {
          paneEl.style.borderColor = "";
        },
        ondrop: (e) => {
          e.preventDefault();
          paneEl.style.borderColor = "";
          handleDrop(node, e);
        }
      });
      const head = el("div", { class: "pane__head" }, [
        // 标题可点击：K 线窗格点标题即可换标的（这是「选择不了个股」的主路径）
        el("b", {
          class: node.componentKey === "kline" ? "pane__title is-clickable" : "pane__title",
          title: paneTitleHint(node),
          onclick: (e) => {
            e.stopPropagation();
            if (node.componentKey === "kline") pickSymbolFor(node);
          }
        }, [paneTitle(node)]),
        el("span", { class: "sp" }, [
          el("span", {
            title: "\u5207\u6362\u7EC4\u4EF6",
            style: { cursor: "pointer" },
            onclick: (e) => {
              e.stopPropagation();
              pickComponentFor(node);
            }
          }, ["\u27F3"]),
          el("span", {
            title: "\u5173\u95ED\u7A97\u683C",
            style: { cursor: "pointer" },
            onclick: (e) => {
              e.stopPropagation();
              tree = removePane(tree, node.id);
              renderWorkspace();
            }
          }, ["\u2715"])
        ])
      ]);
      const body = el("div", { class: "pane__body" });
      paneEl.append(head, body);
      workspace.append(paneEl);
      void renderPaneBody(node, body);
    }
    for (const s of splits) {
      const bar = el("div", {
        class: `pane__split ${s.axis === "horizontal" ? "is-v" : "is-h"}`,
        style: { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px` }
      });
      attachSplitDrag(bar, s);
      workspace.append(bar);
    }
  }
  function attachSplitDrag(bar, s) {
    bar.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const start = s.axis === "horizontal" ? e.clientX : e.clientY;
      const extent = s.axis === "horizontal" ? s.cw : s.ch;
      const move = (ev) => {
        const pos = s.axis === "horizontal" ? ev.clientX : ev.clientY;
        const ratio = (pos - start) / Math.max(1, extent);
        tree = updateRatio(tree, s.node.id, ratio);
        renderWorkspace();
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }
  function handleDrop(node, e) {
    const raw = e.dataTransfer?.getData("text/thl-symbol");
    const comp = e.dataTransfer?.getData("text/thl-component");
    if (raw) {
      try {
        const { secid, name } = JSON.parse(raw);
        tree = replacePane(tree, node.id, (p) => ({ ...p, args: { ...p.args ?? {}, secid, name } }));
        renderWorkspace();
        return;
      } catch {
      }
    }
    if (comp) {
      tree = replacePane(tree, node.id, (p) => ({ ...p, componentKey: comp }));
      renderWorkspace();
    }
  }
  function pickComponentFor(node) {
    openComponentPicker(node, (key) => {
      tree = replacePane(tree, node.id, (n) => ({ ...n, componentKey: key }));
      renderWorkspace();
    });
  }
  function addPane() {
    const panes = collectPanes(tree);
    const targetId = activePaneId && panes.some((p) => p.id === activePaneId) ? activePaneId : panes[0]?.id ?? "";
    openAddPanePicker({
      count: panes.length,
      limit: windowLimit(),
      targetId,
      onAdd: (key, name) => {
        tree = insertPaneBeside(tree, targetId, makePane(key, null));
        renderWorkspace();
        toast(`\u5DF2\u6DFB\u52A0\u300C${name}\u300D\u9762\u677F`, "ok");
      }
    });
  }
  function pickSymbolFor(node) {
    openSymbolPicker({
      names: paneNamesCache,
      onPick: (secid, name) => {
        setPaneArgById(node.id, "secid", secid);
        setPaneArgById(node.id, "name", name);
      }
    });
  }
  kltSel.addEventListener("change", () => {
    const klt = Number(kltSel.value);
    store.set({ settings: { ...store.get().settings, klt } });
    for (const p of collectPanes(tree)) {
      if (p.componentKey === "kline") {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...n.args ?? {}, klt } }));
      }
    }
    renderWorkspace();
  });
  styleSel.addEventListener("change", () => {
    const style = styleSel.value;
    store.set({ settings: { ...store.get().settings, candleStyle: style } });
    for (const p of collectPanes(tree)) {
      if (p.componentKey === "kline") {
        tree = replacePane(tree, p.id, (n) => ({ ...n, args: { ...n.args ?? {}, style } }));
      }
    }
    renderWorkspace();
  });
  host.style.position = "relative";
  host.style.height = "100%";
  host.style.minHeight = "560px";
  workspace.style.position = "absolute";
  workspace.style.top = "190px";
  workspace.style.bottom = "0";
  workspace.style.left = "0";
  workspace.style.right = "0";
  workspace.style.height = "auto";
  host.append(toolbar, workspace, sideHost);
  renderPresets();
  renderTemplates();
  syncWorkspaceTop();
  renderWorkspace();
  const onResize = () => {
    syncWorkspaceTop();
    renderWorkspace();
  };
  window.addEventListener("resize", onResize);
  return () => {
    stopReplay();
    destroyAllRuntimes();
    indicatorPicker.destroy();
    window.removeEventListener("resize", onResize);
  };
}
var init_layoutPage = __esm({
  "src/pages/layoutPage.ts"() {
    "use strict";
    init_api();
    init_store();
    init_secid();
    init_quota();
    init_tierGate();
    init_nav();
    init_arrangements();
    init_tree();
    init_templates();
    init_chart();
    init_plan();
    init_registry();
    init_multiselect();
    init_scriptPanel();
    init_tableSort();
    init_table();
    init_panes();
    init_pickers();
  }
});

// src/pages/quotes.ts
var quotes_exports = {};
__export(quotes_exports, {
  render: () => render4
});
async function render4(host) {
  let board = "all";
  let sort = "pct";
  let asc = false;
  const tabs = el("div", { class: "row" });
  const sortSel = el("select", {
    class: "select",
    "aria-label": "\u6392\u5E8F\u5B57\u6BB5",
    onchange: (e) => {
      sort = e.target.value;
      asc = false;
      void refresh();
    }
  }, SORTS.map((s) => el("option", { value: s.id }, [s.name])));
  const body = el("div");
  const search = el("input", {
    class: "input",
    placeholder: "\u641C\u7D22\u4EE3\u7801\u6216\u540D\u79F0",
    oninput: (e) => {
      const q = e.target.value.trim();
      if (!q) {
        result.replaceChildren(listHost);
        return;
      }
      void api.searchSymbols(q, 30).then((items) => {
        result.replaceChildren(
          el("div", { class: "empty" }, [`\u300C${q}\u300D\u5339\u914D ${items.length} \u4E2A\u7ED3\u679C`])
        );
      }).catch(() => void 0);
    }
  });
  for (const b of BOARDS) {
    tabs.append(
      el("span", {
        class: "chip" + (b.id === board ? " is-on" : ""),
        dataset: { board: b.id },
        onclick: (e) => {
          board = b.id;
          tabs.querySelectorAll(".chip").forEach((c) => c.classList.remove("is-on"));
          e.currentTarget.classList.add("is-on");
          void refresh();
        }
      }, [b.name])
    );
  }
  const listHost = el("div");
  const result = el("div");
  result.append(listHost);
  let cleanup = null;
  async function refresh() {
    cleanup?.();
    cleanup = await loadQuoteTable(listHost, board, {
      sort,
      asc,
      size: 60,
      watchable: true,
      columns: columnsFromConfig(store.get().quoteColumns),
      onRow: (q) => openStock(q.secid),
      // 表头点击后同步顶部下拉框（服务端排序字段以列 key 为准）
      onSortChange: (next) => {
        sort = next.key;
        asc = next.dir === "asc";
        sortSel.value = SORTS.some((s) => s.id === sort) ? sort : "";
      }
    });
  }
  const colPanel = el("div", { class: "colpop" });
  let colPanelOpen = false;
  function currentConfig() {
    const cfg = store.get().quoteColumns;
    const visible = cfg.visible.filter((k) => QUOTE_COLUMNS.some((c) => c.key === k));
    const order = cfg.order.filter((k) => QUOTE_COLUMNS.some((c) => c.key === k));
    for (const c of QUOTE_COLUMNS) {
      if (!order.includes(c.key)) order.push(c.key);
    }
    return { visible, order };
  }
  function saveConfig(cfg) {
    store.set({ quoteColumns: cfg });
    void refresh();
  }
  function renderColPanel() {
    const cfg = currentConfig();
    const visible = new Set(cfg.visible);
    const rows = QUOTE_COLUMNS.map((c, idx) => {
      const on = visible.has(c.key);
      return el("div", { class: "colpop__row" }, [
        el("label", { class: "colpop__label" }, [
          el("input", {
            type: "checkbox",
            checked: on,
            onchange: (e) => {
              const checked = e.target.checked;
              const next = new Set(currentConfig().visible);
              if (checked) next.add(c.key);
              else next.delete(c.key);
              if (!next.has("name")) {
                e.target.checked = true;
                toast("\u300C\u540D\u79F0/\u4EE3\u7801\u300D\u5217\u4E0D\u80FD\u9690\u85CF", "warn");
                return;
              }
              saveConfig({ visible: [...next], order: currentConfig().order });
              renderColPanel();
            }
          }),
          el("span", {}, [c.label])
        ]),
        el("span", { class: "colpop__btns" }, [
          el("button", {
            class: "btn btn--sm",
            disabled: idx === 0,
            title: "\u4E0A\u79FB",
            onclick: () => {
              const order = currentConfig().order;
              const at = order.indexOf(c.key);
              if (at <= 0) return;
              [order[at - 1], order[at]] = [order[at], order[at - 1]];
              saveConfig({ visible: currentConfig().visible, order });
              renderColPanel();
            }
          }, ["\u2191"]),
          el("button", {
            class: "btn btn--sm",
            disabled: idx === QUOTE_COLUMNS.length - 1,
            title: "\u4E0B\u79FB",
            onclick: () => {
              const order = currentConfig().order;
              const at = order.indexOf(c.key);
              if (at < 0 || at >= order.length - 1) return;
              [order[at + 1], order[at]] = [order[at], order[at + 1]];
              saveConfig({ visible: currentConfig().visible, order });
              renderColPanel();
            }
          }, ["\u2193"])
        ])
      ]);
    });
    colPanel.replaceChildren(
      el("div", { class: "colpop__head" }, [
        el("b", {}, ["\u5217\u8BBE\u7F6E"]),
        el("span", { style: { flex: "1" } }),
        el("button", {
          class: "btn btn--sm",
          onclick: () => {
            const all = QUOTE_COLUMNS.map((c) => c.key);
            saveConfig({ visible: all, order: all });
            renderColPanel();
            toast("\u5DF2\u6062\u590D\u9ED8\u8BA4\u5217", "info");
          }
        }, ["\u6062\u590D\u9ED8\u8BA4"])
      ]),
      el("div", { class: "colpop__list" }, rows)
    );
  }
  const colBtn = el("button", {
    class: "btn btn--sm",
    onclick: (e) => {
      e.stopPropagation();
      colPanelOpen = !colPanelOpen;
      colPanel.classList.toggle("is-open", colPanelOpen);
      if (colPanelOpen) renderColPanel();
    }
  }, ["\u5217\u8BBE\u7F6E"]);
  const colWrap = el("div", { class: "colpop__wrap" }, [colBtn, colPanel]);
  if (!store.hasFeature("dynamicColumns")) {
    colWrap.replaceChildren(
      el("button", {
        class: "btn btn--sm",
        title: "\u884C\u60C5\u52A8\u6001\u5217\u914D\u7F6E\u9700\u8981 Pro \u53CA\u4EE5\u4E0A\u4F1A\u5458",
        onclick: () => toast("\u884C\u60C5\u52A8\u6001\u5217\u914D\u7F6E\u9700\u8981 Pro \u53CA\u4EE5\u4E0A\u4F1A\u5458", "warn")
      }, ["\u5217\u8BBE\u7F6E"])
    );
  }
  const onDocClick = (e) => {
    if (!colPanelOpen) return;
    if (colWrap.contains(e.target)) return;
    colPanelOpen = false;
    colPanel.classList.remove("is-open");
  };
  document.addEventListener("click", onDocClick);
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u884C\u60C5"]),
      el("span", { class: "page__sub" }, ["\u6CAA\u6DF1\u4EAC\u5168\u5E02\u573A\u5B9E\u65F6\u884C\u60C5\uFF0C\u53EF\u52A0\u5165\u81EA\u9009\u6216\u62D6\u5165\u5E03\u5C40\u7A97\u683C"]),
      el("div", { class: "page__tools" }, [search, sortSel, colWrap])
    ]),
    tabs,
    el("div", { style: { height: "12px" } }),
    result
  );
  await refresh();
  return () => {
    cleanup?.();
    document.removeEventListener("click", onDocClick);
  };
}
var BOARDS, SORTS;
var init_quotes = __esm({
  "src/pages/quotes.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_table();
    BOARDS = [
      { id: "all", name: "\u6CAA\u6DF1\u4EAC A \u80A1" },
      { id: "sh", name: "\u6CAA\u5E02\u4E3B\u677F" },
      { id: "sz", name: "\u6DF1\u5E02\u4E3B\u677F" },
      { id: "cyb", name: "\u521B\u4E1A\u677F" },
      { id: "kcb", name: "\u79D1\u521B\u677F" },
      { id: "bj", name: "\u5317\u4EA4\u6240" },
      { id: "hs300", name: "\u6CAA\u6DF1 300" },
      { id: "zz500", name: "\u4E2D\u8BC1 500" },
      { id: "index", name: "\u6307\u6570" },
      { id: "etf", name: "\u573A\u5185\u57FA\u91D1" }
    ];
    SORTS = [
      { id: "pct", name: "\u6DA8\u8DCC\u5E45" },
      { id: "name", name: "\u540D\u79F0" },
      { id: "price", name: "\u6700\u65B0\u4EF7" },
      { id: "change", name: "\u6DA8\u8DCC\u989D" },
      { id: "amount", name: "\u6210\u4EA4\u989D" },
      { id: "volume", name: "\u6210\u4EA4\u91CF" },
      { id: "turnover", name: "\u6362\u624B\u7387" },
      { id: "volumeRatio", name: "\u91CF\u6BD4" },
      { id: "pe", name: "\u5E02\u76C8\u7387" },
      { id: "pb", name: "\u5E02\u51C0\u7387" },
      { id: "marketCap", name: "\u603B\u5E02\u503C" },
      { id: "amplitude", name: "\u632F\u5E45" },
      { id: "year", name: "\u5E74\u521D\u81F3\u4ECA" }
    ];
  }
});

// src/core/screenerRule.ts
function matchQuote(q, c) {
  const raw = q[c.field];
  if (raw === null || raw === void 0 || !Number.isFinite(raw)) return false;
  const min = SCREENER_FIELD_MIN[c.field];
  if (min !== null && !(Number(raw) > min)) return false;
  const v = Number(raw);
  switch (c.op) {
    case ">":
      return v > c.value;
    case "<":
      return v < c.value;
    case ">=":
      return v >= c.value;
    case "<=":
      return v <= c.value;
    case "=":
      return Math.abs(v - c.value) < 1e-9;
    default:
      return false;
  }
}
var SCREENER_FIELD_MIN;
var init_screenerRule = __esm({
  "src/core/screenerRule.ts"() {
    "use strict";
    SCREENER_FIELD_MIN = {
      price: 0,
      pct: null,
      turnover: null,
      volumeRatio: null,
      pe: 0,
      pb: 0,
      amount: 0,
      marketCap: 0
    };
  }
});

// src/pages/screener.ts
var screener_exports = {};
__export(screener_exports, {
  render: () => render5
});
async function render5(host, _params) {
  const conditions = [];
  let quotes = [];
  let loading = false;
  const condHost = el("div", { class: "col" });
  const countLabel = el("span", { class: "page__sub num" }, ["\u6761\u4EF6 0"]);
  const resultLabel = el("span", { class: "page__sub num" }, ["\u547D\u4E2D 0 \u53EA"]);
  function conditionLimit() {
    return store.get().tier?.quota.screenerConditions ?? 0;
  }
  function fieldOf(id) {
    return FIELDS.find((f) => f.id === id) ?? FIELDS[0];
  }
  function renderConditions() {
    countLabel.textContent = `\u6761\u4EF6 ${conditions.length} / ${conditionLimit()}`;
    if (!conditions.length) {
      condHost.replaceChildren(el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u7B5B\u9009\u6761\u4EF6\uFF0C\u70B9\u51FB\u300C\u6DFB\u52A0\u6761\u4EF6\u300D\u5F00\u59CB"]));
      return;
    }
    condHost.replaceChildren(
      ...conditions.map((c, idx) => {
        const fieldSel = el("select", { class: "select", "aria-label": "\u7B5B\u9009\u5B57\u6BB5" }, FIELDS.map(
          (f) => el("option", { value: f.id, selected: f.id === c.field }, [f.name])
        ));
        fieldSel.addEventListener("change", () => {
          conditions[idx].field = fieldSel.value;
          apply();
        });
        const opSel = el("select", { class: "select", "aria-label": "\u6BD4\u8F83\u65B9\u5F0F" }, OPS.map(
          (o) => el("option", { value: o.id, selected: o.id === c.op }, [o.name])
        ));
        opSel.addEventListener("change", () => {
          conditions[idx].op = opSel.value;
          apply();
        });
        const valInput = el("input", {
          class: "input",
          type: "number",
          value: String(c.value),
          "aria-label": `\u6761\u4EF6 ${idx + 1} \u7684\u9608\u503C`,
          style: { width: "120px" },
          oninput: (e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) {
              conditions[idx].value = v;
              apply();
            }
          }
        });
        return el("div", { class: "row" }, [
          el("span", { class: "page__sub" }, [`\u6761\u4EF6 ${idx + 1}`]),
          fieldSel,
          opSel,
          valInput,
          el("span", { class: "page__sub" }, [fieldOf(c.field).unit]),
          // 金额类阈值是「元」为单位的原始值，直接摆在界面上是 100000000 这种数字，
          // 这里补一个人类可读的换算，避免用户怀疑是不是写错了单位。
          fieldOf(c.field).unit === "\u5143" && Math.abs(c.value) >= 1e4 ? el("span", { class: "page__sub num" }, [`\u2248 ${fmtAmount(c.value)}`]) : null,
          el("button", {
            class: "btn btn--sm btn--danger",
            onclick: () => {
              conditions.splice(idx, 1);
              renderConditions();
              apply();
            }
          }, ["\u5220\u9664"])
        ]);
      })
    );
  }
  function match(q, c) {
    return matchQuote(q, c);
  }
  const tableHost = el("div");
  let tableSort = { ...DEFAULT_SORT };
  function apply() {
    if (!quotes.length) {
      tableHost.replaceChildren(el("div", { class: "empty" }, ["\u6682\u65E0\u884C\u60C5\u6570\u636E"]));
      resultLabel.textContent = "\u547D\u4E2D 0 \u53EA";
      return;
    }
    const rows = conditions.length ? quotes.filter((q) => conditions.every((c) => match(q, c))) : quotes;
    resultLabel.textContent = `\u547D\u4E2D ${rows.length} \u53EA\uFF08\u6837\u672C ${quotes.length} \u53EA\uFF09`;
    const shown = rows.slice(0, 300);
    const paint = () => {
      tableHost.replaceChildren(
        renderQuoteTable(shown, {
          watchable: true,
          emptyText: "\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u6807\u7684",
          onRow: (q) => {
            openStock(q.secid);
          },
          clientSort: {
            state: tableSort,
            onSort: (next) => {
              tableSort = next;
              paint();
            }
          }
        })
      );
    };
    paint();
  }
  async function fetchMarket() {
    const out = [];
    let page = 1;
    while (out.length < MARKET_LIMIT && page <= 10) {
      const data = await api.getList("all", { sort: "amount", page, size: PAGE_SIZE });
      if (!data.items.length) break;
      out.push(...data.items);
      if (out.length >= data.total) break;
      page++;
    }
    return out;
  }
  async function load() {
    if (loading) return;
    loading = true;
    tableHost.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u5168\u5E02\u573A\u884C\u60C5\u2026"]));
    try {
      quotes = await fetchMarket();
      apply();
    } catch (e) {
      tableHost.replaceChildren(el("div", { class: "empty" }, [`\u884C\u60C5\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    } finally {
      loading = false;
    }
  }
  const agentOut = el("div", { class: "col" });
  const agentBtn = el("button", {
    class: "btn btn--sm",
    onclick: () => {
      if (!store.hasFeature("ai")) {
        toast("AI \u751F\u6210\u7B5B\u9009\u6761\u4EF6\u9700\u8981 Pro+ \u53CA\u4EE5\u4E0A\u4F1A\u5458", "warn");
        return;
      }
      if (store.agentQuotaLeft() <= 0) {
        toast("\u672C\u6708 Agent \u5BF9\u8BDD\u6B21\u6570\u5DF2\u7528\u5B8C\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u63D0\u5347\u989D\u5EA6", "warn");
        return;
      }
      const desc = conditions.length ? conditions.map((c) => `${fieldOf(c.field).name} ${c.op} ${c.value}`).join("\uFF0C") : "\u6682\u65E0";
      const prompt2 = `\u3010\u7528\u6237\u8BC9\u6C42\u3011\u751F\u6210\u4E00\u7EC4\u5168\u5E02\u573A\u80A1\u7968\u7B5B\u9009\u6761\u4EF6
\u3010\u53EF\u7528\u5B57\u6BB5\u3011${FIELDS.map((f) => f.name).join("\u3001")}
\u3010\u6BD4\u8F83\u7B26\u3011>\u3001<\u3001>=\u3001<=\u3001=
\u3010\u5DF2\u6709\u6761\u4EF6\u3011${desc}
\u3010\u8981\u6C42\u3011\u8BF7\u7ED9\u51FA\u6BCF\u4E2A\u6761\u4EF6\u7684\u9608\u503C\uFF0C\u5E76\u8BF4\u660E\u4E3A\u4EC0\u4E48\u9009\u8FD9\u4E2A\u9608\u503C\u3002`;
      agentBtn.textContent = "\u751F\u6210\u4E2D\u2026";
      agentOut.replaceChildren(el("div", { class: "page__sub" }, ["\u6B63\u5728\u751F\u6210\u2026"]));
      const msg = { role: "user", content: prompt2, ts: Date.now() };
      store.consumeAgent();
      void api.agentChat([msg], { activePage: "screener" }).then((res) => {
        const parts = [el("div", { class: "msg msg--bot" }, [res.reply])];
        if (res.tools?.length) {
          parts.push(el("div", { class: "msg__tools" }, res.tools.map((t) => el("span", { class: "tag" }, [`\u2699 ${t}`]))));
        }
        agentOut.replaceChildren(...parts);
        const filters = (res.filters ?? []).filter(
          (f) => FIELDS.some((x) => x.id === f.key) && OPS.some((o) => o.id === f.op) && Number.isFinite(f.value)
        );
        if (!filters.length) return;
        const limit = conditionLimit();
        const usable = filters.slice(0, Math.max(0, limit));
        if (!usable.length) {
          toast("\u5F53\u524D\u6863\u4F4D\u7684\u7B5B\u9009\u6761\u4EF6\u989D\u5EA6\u4E3A 0\uFF0C\u65E0\u6CD5\u843D\u5730 Agent \u751F\u6210\u7684\u6761\u4EF6", "warn");
          return;
        }
        conditions.splice(0, conditions.length, ...usable.map((f) => ({
          field: f.key,
          op: f.op,
          value: f.value
        })));
        renderConditions();
        apply();
        if (usable.length < filters.length) {
          toast(`\u5DF2\u843D\u5730 ${usable.length} \u6761\u6761\u4EF6\uFF08\u5F53\u524D\u6863\u4F4D\u4E0A\u9650 ${limit} \u6761\uFF0C\u5176\u4F59\u672A\u6DFB\u52A0\uFF09`, "warn");
        } else {
          toast(`\u5DF2\u751F\u6210\u5E76\u5E94\u7528 ${usable.length} \u6761\u7B5B\u9009\u6761\u4EF6`, "ok");
        }
      }).catch((e) => {
        agentOut.replaceChildren(el("div", { class: "msg msg--bot" }, [`\u751F\u6210\u5931\u8D25\uFF1A${e.message}`]));
      }).finally(() => {
        agentBtn.textContent = "\u7528 Agent \u751F\u6210\u6761\u4EF6";
      });
    }
  }, ["\u7528 Agent \u751F\u6210\u6761\u4EF6"]);
  const addBtn = el("button", {
    class: "btn btn--sm",
    onclick: () => {
      const limit = conditionLimit();
      if (conditions.length >= limit) {
        toast(
          limit > 0 ? `\u5F53\u524D\u6863\u4F4D\u6700\u591A\u4F7F\u7528 ${limit} \u4E2A\u7B5B\u9009\u6761\u4EF6\uFF0C\u5347\u7EA7\u4F1A\u5458\u53EF\u4F7F\u7528\u66F4\u591A` : "\u514D\u8D39\u6863\u4E0D\u542B\u7B5B\u9009\u5668\u6761\u4EF6\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u5373\u53EF\u4F7F\u7528",
          "warn"
        );
        return;
      }
      conditions.push({ field: "pct", op: ">", value: 0 });
      renderConditions();
      apply();
    }
  }, ["\u6DFB\u52A0\u6761\u4EF6"]);
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u7B5B\u9009\u5668"]),
      el("span", { class: "page__sub" }, ["\u7528\u53EF\u89C6\u5316\u6761\u4EF6\u5728\u5168\u5E02\u573A\u4E2D\u7B5B\u9009\u6807\u7684"]),
      el("div", { class: "page__tools" }, [
        countLabel,
        addBtn,
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0\u884C\u60C5"])
      ])
    ]),
    el("div", { class: "grid grid--2" }, [
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u7B5B\u9009\u6761\u4EF6"]),
        condHost
      ]),
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["AI \u8F85\u52A9\u751F\u6210\u6761\u4EF6"]),
        el("div", { class: "row" }, [agentBtn]),
        agentOut
      ])
    ]),
    el("div", { style: { height: "12px" } }),
    el("div", { class: "card" }, [
      el("div", { class: "card__title" }, [
        "\u7B5B\u9009\u7ED3\u679C",
        el("span", { class: "sp" }, [resultLabel])
      ]),
      tableHost
    ])
  );
  renderConditions();
  await load();
  return () => void 0;
}
var FIELDS, OPS, PAGE_SIZE, MARKET_LIMIT;
var init_screener = __esm({
  "src/pages/screener.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_screenerRule();
    init_tableSort();
    init_table();
    FIELDS = [
      { id: "price", name: "\u6700\u65B0\u4EF7", unit: "\u5143" },
      { id: "pct", name: "\u6DA8\u8DCC\u5E45", unit: "%" },
      { id: "turnover", name: "\u6362\u624B\u7387", unit: "%" },
      { id: "volumeRatio", name: "\u91CF\u6BD4", unit: "" },
      { id: "pe", name: "\u5E02\u76C8\u7387", unit: "" },
      { id: "pb", name: "\u5E02\u51C0\u7387", unit: "" },
      { id: "amount", name: "\u6210\u4EA4\u989D", unit: "\u5143" },
      { id: "marketCap", name: "\u603B\u5E02\u503C", unit: "\u5143" }
    ];
    OPS = [
      { id: ">", name: "\u5927\u4E8E >" },
      { id: "<", name: "\u5C0F\u4E8E <" },
      { id: ">=", name: "\u5927\u4E8E\u7B49\u4E8E \u2265" },
      { id: "<=", name: "\u5C0F\u4E8E\u7B49\u4E8E \u2264" },
      { id: "=", name: "\u7B49\u4E8E =" }
    ];
    PAGE_SIZE = 500;
    MARKET_LIMIT = 3e3;
  }
});

// src/core/quoteStream.ts
function unionSecids() {
  const all = /* @__PURE__ */ new Set();
  for (const s of subs) for (const secid of s.secids) all.add(secid);
  return [...all];
}
function close() {
  if (es) {
    es.close();
    es = null;
  }
}
function rebuild() {
  close();
  const secids = unionSecids();
  if (!secids.length || document.hidden) return;
  let opened = false;
  es = new EventSource(`/api/stream/quotes?secids=${encodeURIComponent(secids.join(","))}`);
  es.onopen = () => {
    opened = true;
    errorStreak = 0;
  };
  es.onerror = () => {
    errorStreak += 1;
    if (!opened && errorStreak >= MAX_ERROR_STREAK) fallbackAll();
  };
  es.addEventListener("quotes", (ev) => {
    try {
      const { quotes } = JSON.parse(ev.data);
      const arrived = new Map(quotes.map((q) => [q.secid, q]));
      for (const sub of subs) {
        const mine = [...sub.secids].map((s) => arrived.get(s)).filter(Boolean);
        if (mine.length) sub.listener(mine);
      }
    } catch (e) {
      console.error("[quoteStream] \u63A8\u9001\u6570\u636E\u89E3\u6790\u5931\u8D25", e);
    }
  });
}
function fallbackAll() {
  console.error("[quoteStream] SSE \u8FDE\u7EED\u5931\u8D25\uFF0C\u56DE\u9000\u8F6E\u8BE2");
  close();
  const list = [...subs];
  subs.clear();
  for (const sub of list) sub.onFallback?.();
}
function subscribeQuotes(secids, listener, onFallback) {
  if (!secids.length) return () => {
  };
  subs.add({ secids: new Set(secids), listener, onFallback });
  hookVisibility2();
  rebuild();
  return () => {
    for (const s of subs) {
      if (s.listener === listener) {
        subs.delete(s);
        break;
      }
    }
    if (subs.size) rebuild();
    else close();
  };
}
function hookVisibility2() {
  if (visibilityHooked2) return;
  visibilityHooked2 = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) close();
    else if (subs.size) rebuild();
  });
}
var MAX_ERROR_STREAK, es, errorStreak, subs, visibilityHooked2;
var init_quoteStream = __esm({
  "src/core/quoteStream.ts"() {
    "use strict";
    MAX_ERROR_STREAK = 3;
    es = null;
    errorStreak = 0;
    subs = /* @__PURE__ */ new Set();
    visibilityHooked2 = false;
  }
});

// src/pages/watchlist.ts
var watchlist_exports = {};
__export(watchlist_exports, {
  render: () => render6
});
async function render6(host) {
  let activeGroup = store.get().watchGroups[0]?.id ?? "default";
  let stopStream = null;
  let stopPoll = null;
  let tableSort = { ...DEFAULT_SORT };
  const groupBar = el("div", { class: "row" });
  const tableHost = el("div");
  function paintTable(quotes) {
    tableHost.replaceChildren(
      renderQuoteTable(quotes, {
        watchable: true,
        // 点行 = 打开该股 K 线详情；取消自选请点行首的 ☆（行内按钮，不冒泡）
        onRow: (q) => openStock(q.secid),
        clientSort: {
          state: tableSort,
          onSort: (next) => {
            tableSort = next;
            paintTable(quotes);
          }
        }
      })
    );
  }
  function renderGroups() {
    groupBar.replaceChildren();
    for (const g of store.get().watchGroups) {
      groupBar.append(
        el("span", {
          class: "chip" + (g.id === activeGroup ? " is-on" : ""),
          onclick: () => {
            activeGroup = g.id;
            renderGroups();
            void refresh();
            applyLive();
          }
        }, [`${g.name} (${g.secids.length})`])
      );
    }
    groupBar.append(
      el("span", {
        class: "chip",
        onclick: () => {
          const name = prompt("\u65B0\u5EFA\u81EA\u9009\u5206\u7EC4\u540D\u79F0");
          if (!name) return;
          const id = `g_${Date.now().toString(36)}`;
          store.set({ watchGroups: [...store.get().watchGroups, { id, name, secids: [] }] });
          activeGroup = id;
          renderGroups();
          void refresh();
          applyLive();
        }
      }, ["\uFF0B \u65B0\u5EFA\u5206\u7EC4"])
    );
    groupBar.append(
      el("span", {
        class: "chip",
        onclick: async () => {
          const group = store.get().watchGroups.find((g) => g.id === activeGroup);
          if (!group) return;
          const q = prompt("\u8F93\u5165\u8981\u52A0\u5165\u81EA\u9009\u7684\u4EE3\u7801\u6216\u540D\u79F0");
          if (!q) return;
          const hits = await api.searchSymbols(q, 5);
          if (!hits.length) {
            toast("\u672A\u627E\u5230\u5339\u914D\u6807\u7684", "warn");
            return;
          }
          const secids = store.get().watchGroups.map(
            (g) => g.id === activeGroup ? { ...g, secids: [.../* @__PURE__ */ new Set([...g.secids, hits[0].secid])] } : g
          );
          store.set({ watchGroups: secids });
          await store.pushCloud();
          void refresh();
          applyLive();
        }
      }, ["\uFF0B \u6DFB\u52A0\u6807\u7684"])
    );
  }
  async function refresh() {
    const group = store.get().watchGroups.find((g) => g.id === activeGroup);
    const secids = group?.secids ?? [];
    if (!secids.length) {
      tableHost.replaceChildren(el("div", { class: "empty" }, ["\u8BE5\u5206\u7EC4\u6682\u65E0\u81EA\u9009\uFF0C\u70B9\u51FB\u300C\uFF0B \u6DFB\u52A0\u6807\u7684\u300D\u5F00\u59CB"]));
      return;
    }
    tableHost.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const quotes = await api.getQuotes(secids);
      paintTable(quotes);
    } catch (e) {
      tableHost.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  function applyLive() {
    stopStream?.();
    stopStream = null;
    stopPoll?.();
    stopPoll = null;
    const group = store.get().watchGroups.find((g) => g.id === activeGroup);
    const secids = group?.secids ?? [];
    if (!secids.length) return;
    stopStream = subscribeQuotes(
      secids,
      (quotes) => paintTable(quotes),
      () => {
        stopPoll = startPolling(() => void refresh(), 15e3, "watchlist");
      }
    );
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u81EA\u9009"]),
      el("span", { class: "page__sub" }, ["\u81EA\u9009\u968F\u8D26\u53F7\u540C\u6B65\uFF0C\u4E94\u7AEF\u901A\u7528"])
    ]),
    groupBar,
    el("div", { style: { height: "12px" } }),
    tableHost
  );
  renderGroups();
  await refresh();
  applyLive();
  return () => {
    stopStream?.();
    stopPoll?.();
  };
}
var init_watchlist = __esm({
  "src/pages/watchlist.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_polling();
    init_quoteStream();
    init_tableSort();
    init_table();
  }
});

// src/core/alerts.ts
function parseExpression(expr) {
  const m = EXPR_RE.exec(String(expr ?? ""));
  if (!m) return null;
  return { field: m[1], op: m[2], value: Number(m[3]) };
}
function formatRule(rule) {
  return `${rule.field} ${rule.op} ${rule.value}`;
}
function isKnownField(field) {
  return ALERT_FIELDS.some((f) => f.key === field);
}
function buildAlertContext(bars2) {
  const valid = (bars2 ?? []).filter((b) => b && Number.isFinite(b.close) && b.close > 0);
  if (!valid.length) return null;
  const last = valid[valid.length - 1];
  const ma = (n) => {
    if (valid.length < n) return null;
    let sum = 0;
    for (let i = valid.length - n; i < valid.length; i++) sum += valid[i].close;
    return sum / n;
  };
  return {
    close: last.close,
    open: Number.isFinite(last.open) ? last.open : last.close,
    high: Number.isFinite(last.high) ? last.high : last.close,
    low: Number.isFinite(last.low) ? last.low : last.close,
    pct: Number.isFinite(last.pct) ? last.pct : 0,
    volume: Number.isFinite(last.volume) ? last.volume : 0,
    amount: Number.isFinite(last.amount) ? last.amount : 0,
    ma5: ma(5),
    ma10: ma(10),
    ma20: ma(20)
  };
}
function evaluateExpression(expr, ctx) {
  const rule = parseExpression(expr);
  if (!rule) return null;
  const v = ctx[rule.field];
  if (v == null || !Number.isFinite(v)) return null;
  switch (rule.op) {
    case ">":
      return v > rule.value;
    case ">=":
      return v >= rule.value;
    case "<":
      return v < rule.value;
    case "<=":
      return v <= rule.value;
    case "==":
      return Math.abs(v - rule.value) < 1e-9;
    default:
      return null;
  }
}
function describeExpression(expr) {
  const rule = parseExpression(expr);
  if (!rule) return String(expr ?? "");
  const f = ALERT_FIELDS.find((x) => x.key === rule.field);
  const op = ALERT_OPS.find((o) => o.key === rule.op);
  const digits = f?.digits ?? 2;
  return `${f?.name ?? rule.field} ${op?.name ?? rule.op} ${rule.value.toFixed(digits)}${f?.unit ?? ""}`;
}
function fieldValue(ctx, field) {
  const v = ctx[field];
  return v == null || !Number.isFinite(v) ? null : v;
}
var ALERT_FIELDS, ALERT_OPS, EXPR_RE;
var init_alerts = __esm({
  "src/core/alerts.ts"() {
    "use strict";
    ALERT_FIELDS = [
      { key: "close", name: "\u6700\u65B0\u4EF7", unit: "\u5143", digits: 2 },
      { key: "open", name: "\u4ECA\u5F00", unit: "\u5143", digits: 2 },
      { key: "high", name: "\u6700\u9AD8", unit: "\u5143", digits: 2 },
      { key: "low", name: "\u6700\u4F4E", unit: "\u5143", digits: 2 },
      { key: "pct", name: "\u6DA8\u8DCC\u5E45", unit: "%", digits: 2 },
      { key: "volume", name: "\u6210\u4EA4\u91CF", unit: "\u624B", digits: 0 },
      { key: "amount", name: "\u6210\u4EA4\u989D", unit: "\u5143", digits: 0 },
      { key: "ma5", name: "MA5", unit: "\u5143", digits: 2 },
      { key: "ma10", name: "MA10", unit: "\u5143", digits: 2 },
      { key: "ma20", name: "MA20", unit: "\u5143", digits: 2 }
    ];
    ALERT_OPS = [
      { key: ">", name: "\u5927\u4E8E" },
      { key: ">=", name: "\u5927\u4E8E\u7B49\u4E8E" },
      { key: "<", name: "\u5C0F\u4E8E" },
      { key: "<=", name: "\u5C0F\u4E8E\u7B49\u4E8E" },
      { key: "==", name: "\u7B49\u4E8E" }
    ];
    EXPR_RE = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|==|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/;
  }
});

// src/pages/alerts.ts
var alerts_exports = {};
__export(alerts_exports, {
  render: () => render7
});
async function render7(host, _params) {
  let target = null;
  const ctxMap = /* @__PURE__ */ new Map();
  const klineCache = /* @__PURE__ */ new Map();
  const quotaHint = el("span", { class: "page__sub num" });
  const listHost = el("div", { class: "col" });
  const symbolInput = el("input", {
    class: "input",
    placeholder: "\u8F93\u5165\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3\u641C\u7D22\u6807\u7684",
    oninput: (e) => {
      const q = e.target.value.trim();
      if (!q) {
        symbolResult.replaceChildren();
        return;
      }
      void api.searchSymbols(q, 12).then((hits) => {
        symbolResult.replaceChildren(
          ...hits.length ? hits.map(
            (s) => el("div", {
              class: "picker__row",
              onclick: () => {
                target = { secid: s.secid, code: s.code, name: s.name };
                symbolInput.value = `${s.name} ${s.code}`;
                symbolResult.replaceChildren();
                nameInput.focus();
              }
            }, [
              el("span", {}, [s.name]),
              el("span", { class: "page__sub num" }, [displayCode(s.secid)])
            ])
          ) : [el("div", { class: "empty" }, ["\u6CA1\u6709\u5339\u914D\u7684\u6807\u7684"])]
        );
      });
    }
  });
  const symbolResult = el("div", { class: "picker__result" });
  const fieldSel = el("select", { class: "select", "aria-label": "\u76D1\u63A7\u5B57\u6BB5" }, ALERT_FIELDS.map(
    (f) => el("option", { value: f.key, selected: f.key === "close" }, [`${f.name}\uFF08${f.unit}\uFF09`])
  ));
  const opSel = el("select", { class: "select", "aria-label": "\u6BD4\u8F83\u65B9\u5F0F" }, ALERT_OPS.map(
    (o) => el("option", { value: o.key, selected: o.key === ">" }, [o.name])
  ));
  const valueInput = el("input", { class: "input", type: "number", step: "0.01", placeholder: "\u9608\u503C", "aria-label": "\u9608\u503C" });
  const nameInput = el("input", { class: "input", placeholder: "\u5907\u6CE8\uFF08\u53EF\u9009\uFF09", "aria-label": "\u5907\u6CE8\uFF08\u53EF\u9009\uFF09" });
  const addBtn = el("button", { class: "btn btn--primary", onclick: () => void addAlert() }, ["\u6DFB\u52A0\u8B66\u62A5"]);
  const formBox = el("div", { class: "card" }, [
    el("div", { class: "card__title" }, ["\u65B0\u5EFA\u8B66\u62A5"]),
    el("div", { class: "col" }, [
      el("div", { class: "row" }, [
        el("span", { class: "page__sub" }, ["\u6807\u7684"]),
        symbolInput
      ]),
      symbolResult,
      el("div", { class: "row" }, [
        el("span", { class: "page__sub" }, ["\u6761\u4EF6"]),
        fieldSel,
        opSel,
        valueInput,
        el("span", { class: "page__sub" }, ["\u5907\u6CE8"]),
        nameInput,
        addBtn
      ])
    ])
  ]);
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u8B66\u62A5"]),
      el("span", { class: "page__sub" }, [
        "\u6309\u884C\u60C5\u81EA\u52A8\u5224\u5B9A\u6761\u4EF6\u662F\u5426\u6210\u7ACB\uFF08\u9875\u9762\u6253\u5F00\u65F6\u6BCF 30 \u79D2\u68C0\u67E5\u4E00\u6B21\uFF09"
      ]),
      el("div", { class: "page__tools" }, [quotaHint])
    ]),
    formBox,
    el("div", { style: { height: "12px" } }),
    listHost
  );
  function quotaInfo() {
    const q = quota();
    const alerts = store.get().alerts;
    const bySymbol = /* @__PURE__ */ new Map();
    for (const a of alerts) bySymbol.set(a.secid, (bySymbol.get(a.secid) ?? 0) + 1);
    let usedPerSymbol = 0;
    for (const n of bySymbol.values()) if (n > usedPerSymbol) usedPerSymbol = n;
    return {
      perSymbol: q.alertsPerSymbol,
      symbols: q.alertSymbols,
      usedPerSymbol,
      usedSymbols: bySymbol.size
    };
  }
  function updateQuotaHint() {
    const q = quotaInfo();
    if (q.perSymbol <= 0) {
      quotaHint.textContent = "\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u8B66\u62A5\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u53EF\u7528";
      return;
    }
    quotaHint.textContent = `\u6761\u4EF6 ${q.usedPerSymbol}/${q.perSymbol}\uFF08\u5355\u54C1\u79CD\uFF09\xB7 \u54C1\u79CD ${q.usedSymbols}/${q.symbols}`;
  }
  async function addAlert() {
    if (!target) {
      toast("\u8BF7\u5148\u9009\u62E9\u6807\u7684", "warn");
      return;
    }
    const value = Number(valueInput.value);
    if (!Number.isFinite(value)) {
      toast("\u8BF7\u586B\u5199\u9608\u503C", "warn");
      return;
    }
    const q = quotaInfo();
    if (q.perSymbol <= 0) {
      toast("\u514D\u8D39\u6863\u4E0D\u63D0\u4F9B\u8B66\u62A5\uFF0C\u5347\u7EA7\u4F1A\u5458\u540E\u53EF\u7528", "warn");
      return;
    }
    const sameSymbol = store.get().alerts.filter((a) => a.secid === target.secid).length;
    if (sameSymbol >= q.perSymbol) {
      toast(`\u5355\u4E2A\u54C1\u79CD\u6700\u591A ${q.perSymbol} \u4E2A\u8B66\u62A5\u6761\u4EF6\uFF0C\u5F53\u524D\u6863\u4F4D\u5DF2\u8FBE\u4E0A\u9650`, "warn");
      return;
    }
    const symbolSet = new Set(store.get().alerts.map((a) => a.secid));
    if (!symbolSet.has(target.secid) && symbolSet.size >= q.symbols) {
      toast(`\u6700\u591A\u76D1\u63A7 ${q.symbols} \u4E2A\u54C1\u79CD\uFF0C\u5F53\u524D\u6863\u4F4D\u5DF2\u8FBE\u4E0A\u9650`, "warn");
      return;
    }
    const expr = formatRule({ field: fieldSel.value, op: opSel.value, value });
    if (!isKnownField(fieldSel.value)) {
      toast("\u6761\u4EF6\u5B57\u6BB5\u4E0D\u5408\u6CD5", "warn");
      return;
    }
    const alert = {
      id: `al_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      secid: target.secid,
      name: target.name,
      note: nameInput.value.trim() || void 0,
      expression: expr,
      enabled: true,
      triggeredAt: null
    };
    const alerts = [...store.get().alerts, alert];
    store.set({ alerts });
    void store.pushCloud();
    toast(`\u5DF2\u6DFB\u52A0\u8B66\u62A5\uFF1A${target.name} ${describeExpression(expr)}`, "ok");
    target = null;
    symbolInput.value = "";
    nameInput.value = "";
    valueInput.value = "";
    symbolResult.replaceChildren();
    renderList();
    void evaluate2(true);
  }
  function renderList() {
    const alerts = store.get().alerts;
    updateQuotaHint();
    if (!alerts.length) {
      listHost.replaceChildren(el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u8B66\u62A5\u6761\u4EF6"]));
      return;
    }
    listHost.replaceChildren(
      ...alerts.map((a) => {
        const ctx = ctxMap.get(a.secid);
        const rule = a.expression.split(" ");
        const field = rule[0] ?? "";
        const cur = ctx ? fieldValue(ctx, field) : null;
        const fdef = ALERT_FIELDS.find((f) => f.key === field);
        const status = a.triggeredAt ? el("span", { class: "tag" }, ["\u5DF2\u89E6\u53D1"]) : a.enabled ? el("span", { class: "tag" }, ["\u76D1\u63A7\u4E2D"]) : el("span", { class: "tag" }, ["\u5DF2\u505C\u7528"]);
        return el("div", { class: "card" }, [
          el("div", { class: "row" }, [
            el("b", { onclick: () => openStock(a.secid) }, [a.name]),
            el("span", { class: "page__sub num" }, [displayCode(a.secid)]),
            el("span", {}, [describeExpression(a.expression)]),
            a.note ? el("span", { class: "page__sub" }, [`\u5907\u6CE8\uFF1A${a.note}`]) : null,
            status,
            el("span", { style: { flex: "1" } }),
            cur != null && fdef ? el("span", { class: "page__sub num" }, [
              `\u5F53\u524D ${cur.toFixed(fdef.digits)}${fdef.unit}`
            ]) : null,
            a.triggeredAt ? el("span", { class: "page__sub num" }, [
              new Date(a.triggeredAt).toLocaleString("zh-CN")
            ]) : null,
            el("button", {
              class: "btn btn--sm",
              onclick: () => {
                store.set({
                  alerts: store.get().alerts.map(
                    (x) => x.id === a.id ? { ...x, enabled: !x.enabled, triggeredAt: null } : x
                  )
                });
                void store.pushCloud();
                renderList();
              }
            }, [a.enabled ? "\u505C\u7528" : "\u542F\u7528"]),
            el("button", {
              class: "btn btn--sm btn--danger",
              onclick: () => {
                store.set({ alerts: store.get().alerts.filter((x) => x.id !== a.id) });
                void store.pushCloud();
                renderList();
                toast("\u5DF2\u5220\u9664\u8B66\u62A5", "info");
              }
            }, ["\u5220\u9664"])
          ])
        ]);
      })
    );
  }
  async function getKline2(secid) {
    const hit = klineCache.get(secid);
    if (hit && Date.now() - hit.at < 3e5) return hit.bars;
    try {
      const series = await api.getKline(secid, 101, 1, 80);
      klineCache.set(secid, { at: Date.now(), bars: series.bars });
      return series.bars;
    } catch {
      return hit?.bars ?? [];
    }
  }
  async function evaluate2(notify = false) {
    const pending = store.get().alerts.filter((a) => a.enabled && !a.triggeredAt);
    if (!pending.length) return;
    const secids = [...new Set(pending.map((a) => a.secid))];
    let quotes = [];
    try {
      quotes = await api.getQuotes(secids);
    } catch {
      return;
    }
    const qmap = new Map(quotes.map((q) => [q.secid, q]));
    const fired = [];
    for (const a of pending) {
      const q = qmap.get(a.secid);
      if (!q) continue;
      const bars2 = await getKline2(a.secid);
      const base = buildAlertContext(bars2);
      if (!base) continue;
      const ctx = {
        ...base,
        close: q.price,
        open: q.open,
        high: q.high,
        low: q.low,
        pct: q.pct,
        volume: q.volume,
        amount: q.amount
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
      alerts: store.get().alerts.map(
        (a) => ids.has(a.id) ? { ...a, triggeredAt: Date.now() } : a
      )
    });
    void store.pushCloud();
    for (const a of fired) {
      if (notify) {
        toast(`\u8B66\u62A5\u89E6\u53D1\uFF1A${a.name} ${describeExpression(a.expression)}`, "ok");
      }
    }
    renderList();
  }
  renderList();
  await evaluate2(false);
  const stopPolling = startPolling(() => void evaluate2(true), POLL_MS, "alerts");
  return () => {
    stopPolling();
    klineCache.clear();
  };
}
var POLL_MS;
var init_alerts2 = __esm({
  "src/pages/alerts.ts"() {
    "use strict";
    init_api();
    init_store();
    init_secid();
    init_polling();
    init_nav();
    init_quota();
    init_alerts();
    POLL_MS = 3e4;
  }
});

// src/market/heatRender.ts
function createHeatRenderer(host, opts = {}) {
  const compact = opts.compact ?? false;
  const base = document.createElement("canvas");
  const fx = document.createElement("canvas");
  base.dataset.testid = "heatmap-treemap-base";
  fx.dataset.testid = "heatmap-treemap-fx";
  for (const c of [base, fx]) {
    c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  }
  fx.style.pointerEvents = "none";
  host.style.position = "relative";
  host.append(base, fx);
  const bctx = base.getContext("2d");
  const fctx = fx.getContext("2d");
  if (!bctx || !fctx) throw new Error("\u70ED\u529B\u56FE\uFF1A2d \u4E0A\u4E0B\u6587\u521B\u5EFA\u5931\u8D25");
  const B = bctx;
  const F = fctx;
  let groups = [];
  let items = [];
  let layout = { groups: [], rects: [] };
  let hot = [];
  let w = 0;
  let h = 0;
  let dpr = 1;
  let hover = null;
  let selected = null;
  let lastProgress = 1;
  let raf = 0;
  let destroyed = false;
  function measure() {
    const rect = host.getBoundingClientRect();
    const nw = Math.max(80, Math.round(rect.width));
    const nh = Math.max(60, Math.round(rect.height));
    if (nw === w && nh === h) return false;
    w = nw;
    h = nh;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    base.width = Math.round(w * dpr);
    base.height = Math.round(h * dpr);
    fx.width = Math.round(w * dpr);
    fx.height = Math.round(h * dpr);
    return true;
  }
  function relayout() {
    layout = layoutTreemap(groups, { x: 0, y: 0, w, h });
    hot = items.filter((it) => Math.abs(it.pct) >= PULSE_ABS_PCT).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, PULSE_MAX);
  }
  function font(size) {
    return `${size}px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif`;
  }
  function drawGroupHeaders(ctx) {
    ctx.textBaseline = "middle";
    ctx.font = font(compact ? 10 : 11);
    for (const g of layout.groups) {
      if (g.w <= 0 || g.h <= 0) continue;
      const h2 = Math.min(HEAT_HEADER_H, g.h);
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(g.x, g.y, g.w, h2);
      ctx.fillStyle = "#EEF1F5";
      const ext = opts.groupPct?.(g.group.name);
      const pct2 = ext === null || ext === void 0 ? g.group.avgPct : ext;
      const label = g.w > 70 ? `${g.group.name}  ${pct2 >= 0 ? "+" : ""}${pct2.toFixed(2)}%` : g.group.name;
      ctx.fillText(label, g.x + 4, g.y + h2 / 2, Math.max(10, g.w - 8));
    }
  }
  function drawCells(ctx, progress) {
    const n = layout.rects.length;
    if (!n) return;
    const order = layout.rects.map((r, i) => ({ r, i, area: r.w * r.h })).sort((a, b) => b.area - a.area);
    const maxArea = order[0]?.area || 1;
    ctx.textBaseline = "middle";
    ctx.font = font(compact ? 10 : 11);
    for (const { r, area } of order) {
      if (r.w <= 0 || r.h <= 0) continue;
      const delay = (1 - area / maxArea) * STAGGER;
      const local = Math.min(1, Math.max(0, (progress - delay) / (1 - STAGGER)));
      const ease = 1 - Math.pow(1 - local, 3);
      if (ease <= 0) continue;
      const [cr, cg, cb] = pctToRgb(r.item.pct);
      ctx.globalAlpha = ease;
      const sw = r.w * (0.92 + 0.08 * ease);
      const sh = r.h * (0.92 + 0.08 * ease);
      const sx = r.x + (r.w - sw) / 2;
      const sy = r.y + (r.h - sh) / 2;
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(sx, sy, sw, sh);
      const labelMin = compact ? 24 : 34;
      if (r.w > labelMin && r.h > (compact ? 11 : 14)) {
        const twoLine = r.h > (compact ? 24 : 34);
        const cy = twoLine ? r.y + r.h / 2 - 6 : r.y + r.h / 2;
        ctx.fillStyle = "rgba(255,255,255,.92)";
        ctx.fillText(r.item.name, r.x + 3, cy, r.w - 6);
        if (twoLine) {
          ctx.fillStyle = "rgba(255,255,255,.75)";
          const pctText = `${r.item.pct >= 0 ? "+" : ""}${r.item.pct.toFixed(2)}%`;
          ctx.fillText(pctText, r.x + 3, r.y + r.h / 2 + 9, r.w - 6);
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  function drawBase(progress) {
    B.setTransform(dpr, 0, 0, dpr, 0, 0);
    B.clearRect(0, 0, w, h);
    drawGroupHeaders(B);
    drawCells(B, progress);
  }
  function drawFx(now) {
    F.setTransform(dpr, 0, 0, dpr, 0, 0);
    F.clearRect(0, 0, w, h);
    if (!REDUCED_MOTION?.matches) {
      const phase = now % PULSE_PERIOD / PULSE_PERIOD;
      for (let i = 0; i < hot.length; i++) {
        const r = layout.rects.find((x) => x.item === hot[i]);
        if (!r || r.w <= 0 || r.h <= 0) continue;
        const p = (phase + i / hot.length) % 1;
        const alpha = Math.sin(p * Math.PI) * 0.75;
        if (alpha <= 0.02) continue;
        const [cr, cg, cb] = pctToRgb(r.item.pct);
        F.strokeStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`;
        F.lineWidth = 2;
        F.strokeRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      }
    }
    if (hover) {
      const r = layout.rects.find((x) => x.item === hover);
      if (r) {
        F.fillStyle = "rgba(255,255,255,.16)";
        F.fillRect(r.x, r.y, r.w, r.h);
        F.strokeStyle = "rgba(255,255,255,.92)";
        F.lineWidth = 1.5;
        F.strokeRect(r.x + 0.75, r.y + 0.75, Math.max(0, r.w - 1.5), Math.max(0, r.h - 1.5));
      }
    }
    if (selected) {
      const r = layout.rects.find((x) => x.item === selected);
      if (r) {
        F.strokeStyle = "#5F92FF";
        F.lineWidth = 2;
        F.strokeRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      }
    }
  }
  function needAnimation() {
    return !REDUCED_MOTION?.matches && hot.length > 0;
  }
  function frame2(now) {
    if (destroyed) return;
    drawFx(now);
    if (needAnimation()) {
      raf = requestAnimationFrame(frame2);
    } else {
      raf = 0;
    }
  }
  function startLoop() {
    if (raf) return;
    raf = requestAnimationFrame(frame2);
  }
  function hitTest(x, y) {
    for (let i = layout.rects.length - 1; i >= 0; i--) {
      const r = layout.rects[i];
      if (r.w <= 0 || r.h <= 0) continue;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.item;
    }
    return null;
  }
  const onMove = (e) => {
    const rect = host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const it = hitTest(x, y);
    const changed = it !== hover;
    hover = it;
    if (changed || it) {
      if (!raf) drawFx(performance.now());
    }
    opts.onHover?.(it, x, y);
  };
  const onLeave = () => {
    hover = null;
    if (!raf) drawFx(performance.now());
    opts.onHover?.(null, 0, 0);
  };
  const onClick = (e) => {
    const rect = host.getBoundingClientRect();
    const it = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    selected = it;
    if (!raf) drawFx(performance.now());
    opts.onSelect?.(it);
  };
  base.addEventListener("mousemove", onMove);
  base.addEventListener("mouseleave", onLeave);
  base.addEventListener("click", onClick);
  const onVisChange = () => {
    if (destroyed || document.hidden) return;
    if (lastProgress < 1) {
      drawBase(1);
      lastProgress = 1;
    }
  };
  document.addEventListener("visibilitychange", onVisChange);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    if (destroyed) return;
    if (measure()) {
      relayout();
      drawBase(1);
      lastProgress = 1;
      startLoop();
    }
  }) : null;
  ro?.observe(host);
  return {
    setData(nextGroups, nextItems) {
      groups = nextGroups;
      items = nextItems;
      measure();
      relayout();
      drawBase(1);
      lastProgress = 1;
      drawFx(performance.now());
      startLoop();
    },
    resize() {
      if (measure()) {
        relayout();
        drawBase(1);
        lastProgress = 1;
        drawFx(performance.now());
      }
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVisChange);
      base.removeEventListener("mousemove", onMove);
      base.removeEventListener("mouseleave", onLeave);
      base.removeEventListener("click", onClick);
      base.remove();
      fx.remove();
    }
  };
}
var STAGGER, PULSE_ABS_PCT, PULSE_MAX, PULSE_PERIOD, REDUCED_MOTION;
var init_heatRender = __esm({
  "src/market/heatRender.ts"() {
    "use strict";
    init_heatmap();
    STAGGER = 0.42;
    PULSE_ABS_PCT = 5;
    PULSE_MAX = 24;
    PULSE_PERIOD = 1800;
    REDUCED_MOTION = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  }
});

// src/pages/heatmapPage.ts
var heatmapPage_exports = {};
__export(heatmapPage_exports, {
  render: () => render8
});
async function render8(host, _params) {
  let viewMode = "rank";
  let groupMode = "industry";
  let metricMode = "amount";
  let weightMode = "avg";
  let barMetric = "pct";
  let quotes = [];
  let codeMap = /* @__PURE__ */ new Map();
  let industryMap = /* @__PURE__ */ new Map();
  let conceptMap = /* @__PURE__ */ new Map();
  let boardMap = /* @__PURE__ */ new Map();
  let layout = { groups: [], rects: [] };
  let items = [];
  const segView = el("div", { class: "seg" });
  const segGroup = el("div", { class: "seg" });
  const segMetric = el("div", { class: "seg" });
  const segWeight = el("div", { class: "seg" });
  const segBar = el("div", { class: "seg" });
  const viewSubtitle = el("span", { class: "page__sub" }, ["\u6309\u6DA8\u8DCC\u5E45\u6392\u5E8F\uFF0C\u6761\u5F62\u957F\u5EA6=\u76F8\u5BF9\u5F3A\u5F31"]);
  const weightHint = el("div", {
    class: "page__sub num",
    style: { padding: "0 14px 6px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }
  });
  function fillSeg(seg, list, current, onPick) {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el("button", {
          class: "btn btn--sm" + (it.id === current ? " is-on" : ""),
          title: it.desc,
          style: { border: "none", borderRadius: "0", height: "26px" },
          onclick: () => {
            onPick(it.id);
            syncSegs();
            void redraw();
          }
        }, [it.name])
      );
    }
  }
  function syncSegs() {
    fillSeg(segView, VIEW_MODES, viewMode, (id) => {
      viewMode = id;
    });
    fillSeg(segGroup, GROUP_MODES, groupMode, (id) => {
      groupMode = id;
    });
    fillSeg(segMetric, METRIC_MODES, metricMode, (id) => {
      metricMode = id;
    });
    fillSeg(segWeight, WEIGHT_MODES, weightMode, (id) => {
      weightMode = id;
    });
    fillSeg(segBar, BAR_METRICS, barMetric, (id) => {
      barMetric = id;
      rankHandle.setMetric(barMetric);
    });
  }
  const canvasHost = el("div", {
    style: { position: "relative", flex: "1", minHeight: "0", overflow: "hidden" }
  });
  const tooltip = el("div", {
    class: "card",
    style: {
      position: "absolute",
      pointerEvents: "none",
      display: "none",
      padding: "6px 8px",
      zIndex: "20",
      fontSize: "12px",
      lineHeight: "1.6",
      whiteSpace: "nowrap"
    }
  });
  const canvasArea = canvasHost;
  const rankHost = el("div", {
    style: { position: "relative", flex: "1", minHeight: "0", overflow: "hidden", display: "none" }
  });
  const rankHandle = createHeatRank(rankHost, { limit: RANK_LIMIT });
  const legendCanvas = el("canvas", {
    // IMP-005：图例色带画布加稳定标识，与 treemap 底图区分
    "data-testid": "heatmap-legend-canvas",
    style: { width: "100%", height: "8px", display: "block" }
  });
  const statLine = el("div", { class: "row" });
  const legendBar = el("div", {
    style: { padding: "6px 14px", borderTop: "1px solid var(--border)", background: "var(--surface-solid)" }
  }, [
    el("div", { class: "heat-legend", style: { background: "none", padding: "0" } }, [legendCanvas]),
    el("div", { class: "row", style: { justifyContent: "space-between", marginTop: "4px" } }, [
      el("div", { class: "legend" }, [
        el("span", {}, [el("i", { style: { background: "rgb(8,153,129)" } }), "\u8DCC"]),
        el("span", {}, [el("i", { style: { background: "rgb(156,163,175)" } }), "\u5E73"]),
        el("span", {}, [el("i", { style: { background: "rgb(242,54,69)" } }), "\u6DA8"])
      ]),
      statLine
    ])
  ]);
  const detail = el("div", {
    style: {
      padding: "8px 14px",
      borderTop: "1px solid var(--border)",
      background: "var(--surface-solid)",
      minHeight: "56px"
    }
  }, [el("div", { class: "page__sub" }, ["\u70B9\u51FB\u4EFB\u610F\u8272\u5757\u67E5\u770B\u4E2A\u80A1\u8BE6\u60C5"])]);
  async function fetchMarket() {
    const out = [];
    let page = 1;
    while (out.length < MARKET_LIMIT2 && page <= 10) {
      const data = await api.getList("all", { sort: "amount", page, size: PAGE_SIZE2 });
      if (!data.items.length) break;
      out.push(...data.items);
      if (out.length >= data.total) break;
      page++;
    }
    return out;
  }
  async function buildBoardMemberMap(type, boardLimit) {
    const map = /* @__PURE__ */ new Map();
    try {
      const boards = await api.getBoards(type);
      const top = boards.slice().sort((a, b) => b.amount - a.amount).slice(0, boardLimit);
      let cursor = 0;
      let failed = 0;
      const worker = async () => {
        while (cursor < top.length) {
          const b = top[cursor++];
          try {
            const members = await api.getBoardMembers(b.secid, BOARD_MEMBER_LIMIT);
            for (const m of members) {
              if (!map.has(m.secid)) map.set(m.secid, b.name);
            }
          } catch (e) {
            failed++;
            console.warn(`[heatmap] ${type} \u677F\u5757 ${b.name} \u6210\u5206\u80A1\u62C9\u53D6\u5931\u8D25`, e);
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(BOARD_FETCH_CONCURRENCY, top.length) }, worker)
      );
      if (failed) console.warn(`[heatmap] ${type} \u677F\u5757\u6210\u5206\u80A1\u5931\u8D25 ${failed}/${top.length}`);
    } catch (e) {
      console.warn(`[heatmap] ${type} \u677F\u5757\u5217\u8868\u4E0D\u53EF\u7528`, e);
    }
    return map;
  }
  async function load() {
    canvasArea.style.opacity = "0.5";
    try {
      const [list, boards] = await Promise.all([
        fetchMarket(),
        api.getBoards("industry").catch(() => [])
      ]);
      quotes = list;
      codeMap = new Map(list.map((q) => [q.code, q]));
      boardMap = new Map(
        boards.map((b) => [
          b.name,
          { pct: b.pct, upCount: b.upCount, downCount: b.downCount }
        ])
      );
      const needIndustryFallback = quotes.some((q) => !q.industry);
      const [industry, concept] = await Promise.all([
        needIndustryFallback ? buildBoardMemberMap("industry", INDUSTRY_BOARD_LIMIT) : Promise.resolve(/* @__PURE__ */ new Map()),
        buildBoardMemberMap("concept", CONCEPT_BOARD_LIMIT)
      ]);
      industryMap = industry;
      conceptMap = concept;
    } catch (e) {
      toast(`\u5168\u5E02\u573A\u884C\u60C5\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`, "warn");
    }
    canvasArea.style.opacity = "1";
    redraw();
  }
  function buildItems() {
    const out = [];
    for (const q of quotes) {
      const primary = metricMode === "amount" ? q.amount : q.volume;
      const value = primary > 0 ? primary : q.marketCap ?? 0;
      if (!(value > 0)) continue;
      let group = "\u5168\u90E8";
      if (groupMode === "industry") group = q.industry || industryMap.get(q.secid) || "\u5176\u4ED6";
      else if (groupMode === "concept") group = conceptMap.get(q.secid) || "\u5176\u4ED6";
      out.push({
        code: q.code,
        secid: q.secid,
        name: q.name,
        value,
        pct: q.pct,
        group,
        groupName: group
      });
    }
    return out;
  }
  function drawLegend() {
    const stops = heatLegendStops();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = legendCanvas.clientWidth || 600;
    const h = 8;
    legendCanvas.width = Math.round(w * dpr);
    legendCanvas.height = Math.round(h * dpr);
    const ctx = legendCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const segW = w / stops.length;
    for (let i = 0; i < stops.length; i++) {
      const [r, g, b] = pctToRgb(stops[i]);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(i * segW, 0, Math.ceil(segW), h);
    }
  }
  function redraw() {
    items = buildItems();
    const groups = buildHeatGroups(items, weightMode);
    const st = heatStats(items);
    statLine.replaceChildren(
      el("span", { class: "page__sub num" }, [`\u5171 ${st.total}`]),
      el("span", { class: "num up" }, [`\u6DA8 ${st.up}`]),
      el("span", { class: "num down" }, [`\u8DCC ${st.down}`]),
      el("span", { class: "num flat" }, [`\u5E73 ${st.flat}`]),
      el("span", { class: "page__sub num" }, [`\u5206\u7EC4 ${groups.length}`])
    );
    if (viewMode === "rank") {
      viewSubtitle.textContent = "\u6309\u6DA8\u8DCC\u5E45\u6392\u5E8F\uFF0C\u6761\u5F62\u957F\u5EA6=\u76F8\u5BF9\u5F3A\u5F31\uFF0C\u7EA2\u6DA8\u7EFF\u8DCC";
      weightHint.textContent = "\u699C\u5355\u89C6\u56FE \uFF5C \u5206\u7EC4\u51B3\u5B9A\u201C\u5206\u7EC4\u201D\u5217\uFF0C\u9762\u79EF\u6307\u6807\u51B3\u5B9A\u6210\u4EA4\u989D\u5217\uFF1B\u6743\u91CD\u8BBE\u7F6E\u53EA\u5BF9\u9762\u79EF\u56FE\u751F\u6548";
      canvasArea.style.display = "none";
      rankHost.style.display = "block";
      rankHandle.setData(items);
      detail.replaceChildren(el("div", { class: "page__sub" }, ["\u70B9\u51FB\u4EFB\u610F\u884C\u67E5\u770B\u4E2A\u80A1\u8BE6\u60C5"]));
    } else {
      viewSubtitle.textContent = "\u9762\u79EF=\u6210\u4EA4\u989D/\u6210\u4EA4\u91CF\uFF0C\u8272\u6DF1=\u6DA8\u8DCC\u5E45\uFF0C\u6781\u503C\u5757\u547C\u5438\u63D0\u793A";
      const desc = WEIGHT_MODES.find((m) => m.id === weightMode)?.desc ?? "";
      if (groups.length < 2) {
        weightHint.textContent = `\u6743\u91CD\uFF1A${desc} \uFF5C \u5F53\u524D\u53EA\u6709 1 \u4E2A\u7EC4\uFF0C\u5207\u6362\u6743\u91CD\u4E0D\u6539\u53D8\u5E03\u5C40`;
      } else {
        const [a, b] = groups;
        const ratio = b.weight > 0 ? (a.weight / b.weight).toFixed(2) : "\u2014";
        weightHint.textContent = `\u6743\u91CD\uFF1A${desc} \uFF5C \u7EC4\u9762\u79EF\u6BD4 ${a.name} ${ratio} : 1 ${b.name}`;
      }
      rankHost.style.display = "none";
      canvasArea.style.display = "block";
      layout = { groups: [], rects: [] };
      renderer.resize();
      renderer.setData(groups, items);
      detail.replaceChildren(el("div", { class: "page__sub" }, ["\u70B9\u51FB\u4EFB\u610F\u8272\u5757\u67E5\u770B\u4E2A\u80A1\u8BE6\u60C5"]));
    }
    drawLegend();
  }
  function onHover(item, x, y) {
    if (!item) {
      tooltip.style.display = "none";
      return;
    }
    const q = codeMap.get(item.code);
    tooltip.replaceChildren(
      el("div", { style: { fontWeight: "600" } }, [item.name]),
      el("div", { class: `num ${pctClass(item.pct)}` }, [fmtPct(item.pct)]),
      el("div", { class: "page__sub num" }, [
        metricMode === "amount" ? `\u6210\u4EA4\u989D ${fmtAmount(q?.amount ?? 0)}` : `\u6210\u4EA4\u91CF ${fmtAmount(q?.volume ?? 0)}`
      ])
    );
    tooltip.style.display = "block";
    const rect = canvasArea.getBoundingClientRect();
    const tx = Math.min(x + 12, rect.width - 170);
    tooltip.style.left = `${Math.max(0, tx)}px`;
    tooltip.style.top = `${Math.max(0, y + 12)}px`;
  }
  function onSelect(item) {
    if (!item) return;
    const q = codeMap.get(item.code);
    if (!q) return;
    const stat = (k, v, cls = "") => el("div", { class: "stat" }, [
      el("div", { class: "stat__k" }, [k]),
      el("div", { class: `stat__v num ${cls}` }, [v])
    ]);
    detail.replaceChildren(
      el("div", { class: "row", style: { justifyContent: "space-between", alignItems: "center" } }, [
        el("div", { class: "row" }, [
          el("b", {}, [q.name]),
          el("span", { class: "tbl__code" }, [q.code]),
          el("span", { class: "tag" }, [q.industry ?? "\u2014"])
        ]),
        el("div", { class: "row" }, [
          el("span", { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
          el("span", { class: "num" }, [q.price.toFixed(2)]),
          // 打开该股的 K 线详情（官网行为：热力图点方块 → 看个股）
          el("button", {
            class: "btn btn--sm",
            onclick: () => openStock(q.secid)
          }, ["\u6253\u5F00\u8BE6\u60C5"])
        ])
      ]),
      el("div", { class: "grid grid--4", style: { marginTop: "6px" } }, [
        stat("\u6210\u4EA4\u989D", fmtAmount(q.amount)),
        stat("\u6210\u4EA4\u91CF", fmtAmount(q.volume)),
        stat("\u6362\u624B\u7387", q.turnover === null || q.turnover === void 0 ? "\u2014" : `${q.turnover.toFixed(2)}%`),
        stat("\u91CF\u6BD4", q.volumeRatio === null || q.volumeRatio === void 0 ? "\u2014" : q.volumeRatio.toFixed(2)),
        stat("\u603B\u5E02\u503C", fmtAmount(q.marketCap)),
        stat("\u5E02\u76C8\u7387", q.pe ? q.pe.toFixed(2) : "\u2014"),
        stat("\u5E02\u51C0\u7387", q.pb ? q.pb.toFixed(2) : "\u2014"),
        stat("\u4ECA\u5F00 / \u6700\u9AD8 / \u6700\u4F4E", `${q.open.toFixed(2)} / ${q.high.toFixed(2)} / ${q.low.toFixed(2)}`)
      ])
    );
  }
  const renderer = createHeatRenderer(canvasHost, {
    groupPct: (name) => {
      const b = boardMap.get(name);
      return b ? b.pct : null;
    },
    onHover,
    onSelect
  });
  canvasHost.append(tooltip);
  const root2 = el("div", {
    style: { position: "absolute", inset: "0", display: "flex", flexDirection: "column" }
  }, [
    el("div", {
      style: { padding: "8px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface-solid)" }
    }, [
      el("div", { class: "row" }, [
        el("b", {}, ["\u5168\u5E02\u573A\u70ED\u529B\u56FE"]),
        viewSubtitle,
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub" }, ["\u89C6\u56FE"]),
        segView,
        el("span", { class: "page__sub" }, ["\u5206\u7EC4"]),
        segGroup,
        el("span", { class: "page__sub" }, ["\u9762\u79EF"]),
        segMetric,
        el("span", { class: "page__sub" }, ["\u6743\u91CD"]),
        segWeight,
        el("span", { class: "page__sub" }, ["\u699C\u5355\u6761\u957F"]),
        segBar,
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ]),
      weightHint
    ]),
    canvasArea,
    rankHost,
    legendBar,
    detail
  ]);
  host.style.position = "relative";
  host.style.height = "100%";
  host.append(root2);
  syncSegs();
  await load();
  const onResize = () => {
    if (viewMode === "treemap") renderer.resize();
    redraw();
  };
  window.addEventListener("resize", onResize);
  return () => {
    window.removeEventListener("resize", onResize);
    renderer.destroy();
    rankHandle.destroy();
  };
}
var VIEW_MODES, GROUP_MODES, METRIC_MODES, WEIGHT_MODES, MARKET_LIMIT2, PAGE_SIZE2, INDUSTRY_BOARD_LIMIT, CONCEPT_BOARD_LIMIT, BOARD_MEMBER_LIMIT, BOARD_FETCH_CONCURRENCY, RANK_LIMIT, BAR_METRICS;
var init_heatmapPage = __esm({
  "src/pages/heatmapPage.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_table();
    init_heatmap();
    init_heatRender();
    init_heatRank();
    VIEW_MODES = [
      { id: "rank", name: "\u699C\u5355", desc: "\u6309\u6DA8\u8DCC\u5E45\u6392\u5E8F\uFF0C\u6761\u5F62\u4ECE\u4E2D\u5FC3\u5411\u4E24\u4FA7\u5C55\u5F00\uFF1B\u4E0D\u7528\u9762\u79EF\uFF0C\u8BFB\u6570\u6700\u6E05\u695A" },
      { id: "treemap", name: "\u9762\u79EF", desc: "\u4F20\u7EDF Treemap\uFF1A\u9762\u79EF=\u6210\u4EA4\u989D/\u6210\u4EA4\u91CF\uFF0C\u989C\u8272=\u6DA8\u8DCC\u5E45" }
    ];
    GROUP_MODES = [
      { id: "industry", name: "\u884C\u4E1A" },
      { id: "concept", name: "\u6982\u5FF5" },
      { id: "all", name: "\u5168\u90E8" }
    ];
    METRIC_MODES = [
      { id: "amount", name: "\u6210\u4EA4\u989D" },
      { id: "volume", name: "\u6210\u4EA4\u91CF" }
    ];
    WEIGHT_MODES = [
      { id: "raw", name: "\u5408\u8BA1", desc: "\u7EC4\u9762\u79EF = \u7EC4\u5185\u6210\u4EA4\u989D\u4E4B\u548C\uFF1B\u771F\u5B9E\u8D44\u91D1\u4F53\u91CF\uFF0C\u5934\u90E8\u7EC4\u6700\u7A81\u51FA" },
      { id: "avg", name: "\u5747\u503C", desc: "\u7EC4\u9762\u79EF = \u7EC4\u603B\u989D \xF7 \u7EC4\u5185\u53EA\u6570\uFF1B\u770B\u5355\u7968\u5E73\u5747\u6D3B\u8DC3\u5EA6\uFF08\u9ED8\u8BA4\uFF09" },
      { id: "sqrt", name: "\u5E73\u65B9\u6839", desc: "\u7EC4\u9762\u79EF = \u221A(\u7EC4\u603B\u989D)\uFF1B\u538B\u7F29\u5934\u90E8\u7EC4\u5DEE\u5F02\uFF0C\u5C0F\u7EC4\u66F4\u53EF\u89C1" },
      { id: "logn", name: "\u5BF9\u6570", desc: "\u7EC4\u9762\u79EF = ln(1 + \u7EC4\u603B\u989D)\uFF1B\u5F3A\u538B\u7F29\uFF0C\u9002\u5408\u7EC4\u95F4\u5DEE\u51E0\u4E2A\u6570\u91CF\u7EA7" },
      { id: "equal", name: "\u7B49\u6743", desc: "\u6BCF\u7EC4\u9762\u79EF\u76F8\u540C\uFF1B\u53EA\u6BD4\u8F83\u7EC4\u5185\u6DA8\u8DCC\u989C\u8272\uFF0C\u4E0D\u6BD4\u4F53\u91CF" }
    ];
    MARKET_LIMIT2 = 2500;
    PAGE_SIZE2 = 500;
    INDUSTRY_BOARD_LIMIT = 80;
    CONCEPT_BOARD_LIMIT = 24;
    BOARD_MEMBER_LIMIT = 500;
    BOARD_FETCH_CONCURRENCY = 8;
    RANK_LIMIT = 600;
    BAR_METRICS = [
      { id: "pct", name: "\u6DA8\u8DCC", desc: "\u6761\u5F62\u957F\u5EA6=\u6DA8\u8DCC\u5E45\uFF0C\u4E2D\u7EBF=0%\uFF0C\u7EA2\u6DA8\u7EFF\u8DCC\uFF1B\u957F\u5EA6\u4E0E\u6210\u4EA4\u989D\u65E0\u5173" },
      { id: "amount", name: "\u6210\u4EA4\u989D", desc: "\u6761\u5F62\u957F\u5EA6=\u6210\u4EA4\u989D\uFF08log10 \u523B\u5EA6\uFF09\uFF0C\u989C\u8272\u4ECD\u8868\u793A\u6DA8\u8DCC\u5E45\uFF1B3\u4EBF/15\u4EBF/30\u4EBF \u90FD\u80FD\u770B\u6E05" }
    ];
  }
});

// src/pages/rrgPage.ts
var rrgPage_exports = {};
__export(rrgPage_exports, {
  render: () => render9
});
async function render9(host, _params) {
  let rankMode = "composite";
  let speed = 1;
  let playing = false;
  let progress = 1;
  let timer = null;
  let trailDays = RRG_TRAIL_DAYS;
  let period = "1d";
  let series = [];
  let model = null;
  const segRank = el("div", { class: "seg" });
  const segSpeed = el("div", { class: "seg" });
  const segPeriod = el("div", { class: "seg" });
  const frameLabel = el("span", { class: "page__sub num" }, ["\u2014"]);
  const stepLabel = el("span", { class: "page__sub num" }, ["\u2014"]);
  const playBtn = el("button", { class: "btn btn--sm" }, ["\u25B6 \u56DE\u653E"]);
  let manualFrameMs = null;
  const frameMsInput = el("input", {
    type: "number",
    min: String(RRG_MIN_FRAME_MS),
    max: String(RRG_MAX_FRAME_MS),
    step: "50",
    placeholder: "\u81EA\u52A8",
    title: "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF0C1x \u57FA\u51C6\uFF09\u3002\u7559\u7A7A=\u81EA\u52A8\uFF08\u7EA616\u79D2\u4E00\u8F6E\uFF09\uFF1B\u586B 400 \u8868\u793A\u6BCF\u5E27 400ms\uFF0C\u6570\u503C\u8D8A\u5927\u8D8A\u6162\uFF1B\u5B9E\u9645\u65F6\u95F4\u4F1A\u6309\u500D\u901F\u7F29\u653E\u3002",
    style: { width: "76px" },
    "aria-label": "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF09"
  });
  const trailSel = el("select", { class: "select select--mini", "aria-label": "\u5C3E\u8FF9\u5929\u6570" }, TRAIL_DAYS_OPTIONS.map(
    (t) => el("option", { value: String(t.v), selected: t.v === trailDays }, [t.n])
  ));
  trailSel.addEventListener("change", () => {
    trailDays = Number(trailSel.value);
    draw();
  });
  const range2 = el("input", {
    type: "range",
    min: "0",
    max: "1000",
    value: "1000",
    "aria-label": "\u56DE\u653E\u8FDB\u5EA6",
    style: { flex: "1", minWidth: "160px" },
    oninput: (e) => {
      progress = Number(e.target.value) / 1e3;
      draw();
    }
  });
  function clampFrameMs(ms) {
    return Math.min(RRG_MAX_FRAME_MS, Math.max(RRG_MIN_FRAME_MS, Math.round(ms)));
  }
  function currentStepMs() {
    if (manualFrameMs !== null) {
      const sp = speed > 0 ? speed : 1;
      return clampFrameMs(manualFrameMs / sp);
    }
    return model ? rrgFrameStepMs(model.frames, speed) : 0;
  }
  function updateStepLabel() {
    const ms = currentStepMs();
    stepLabel.textContent = ms > 0 ? `\xB7 ${ms}ms/\u5E27${manualFrameMs === null ? "\uFF08\u81EA\u52A8\uFF09" : "\uFF08\u624B\u52A8\uFF09"}` : "";
  }
  function applyFrameMsInput() {
    const raw = frameMsInput.value.trim();
    if (!raw) {
      manualFrameMs = null;
      toast("\u5DF2\u6062\u590D\u81EA\u52A8\u5E27\u95F4\u9694", "ok");
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < RRG_MIN_FRAME_MS || n > RRG_MAX_FRAME_MS) {
        frameMsInput.value = "";
        manualFrameMs = null;
        toast(`\u5E27\u95F4\u9694\u9700\u5728 ${RRG_MIN_FRAME_MS}~${RRG_MAX_FRAME_MS}ms \u4E4B\u95F4\uFF0C\u5DF2\u6062\u590D\u81EA\u52A8`, "warn");
      } else {
        manualFrameMs = clampFrameMs(n);
        frameMsInput.value = String(manualFrameMs);
        toast(`\u5DF2\u8BBE\u4E3A ${manualFrameMs}ms/\u5E27\uFF081x \u57FA\u51C6\uFF09\uFF0C\u500D\u901F\u4F1A\u518D\u7F29\u653E`, "ok");
      }
    }
    updateStepLabel();
    if (playing) {
      stopPlay();
      startPlay(false);
    }
  }
  frameMsInput.addEventListener("change", applyFrameMsInput);
  function fillSeg(seg, list, current, onPick) {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el("button", {
          class: it.id === current ? "is-on" : "",
          onclick: () => {
            onPick(it.id);
            syncSegs();
            rebuildModel();
          }
        }, [it.name])
      );
    }
  }
  function syncSegs() {
    fillSeg(segRank, RANK_MODES, rankMode, (id) => {
      rankMode = id;
    });
    fillSeg(segSpeed, RRG_SPEED_STEPS.map((s) => ({ id: String(s), name: `${s}x` })), String(speed), (id) => {
      speed = Number(id);
      updateStepLabel();
      if (playing) {
        stopPlay();
        startPlay(false);
      }
    });
    syncPeriodSeg();
  }
  function syncPeriodSeg() {
    segPeriod.replaceChildren();
    for (const p of RRG_PERIODS) {
      segPeriod.append(
        el("button", {
          class: p.id === period ? "is-on" : "",
          title: `\u5468\u671F\uFF1A${p.name}\uFF08\u53D6 ${p.limit} \u6839 ${p.name} K \u7EBF\uFF09`,
          onclick: () => {
            if (period === p.id) return;
            period = p.id;
            syncPeriodSeg();
            void load();
          }
        }, [p.name])
      );
    }
  }
  const canvas = el("canvas", {
    style: { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" }
  });
  const chartArea = el("div", {
    style: { position: "relative", flex: "1", minWidth: "0" }
  }, [canvas]);
  const sideHost = el("div", {
    class: "scroll-x",
    style: {
      width: "300px",
      flex: "none",
      borderLeft: "1px solid var(--border)",
      overflowY: "auto",
      padding: "8px 10px",
      background: "var(--surface-solid)"
    }
  });
  async function load() {
    const opt = RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
    sideHost.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u884C\u4E1A\u6570\u636E\uFF08${opt.name}\uFF09\u2026`]));
    const loaded = await loadRrgSeries(BOARD_COUNT, period);
    if (!loaded.length) {
      sideHost.replaceChildren(el("div", { class: "empty" }, ["\u884C\u4E1A\u677F\u5757\u6216 K \u7EBF\u6570\u636E\u4E0D\u53EF\u7528\uFF0C\u6682\u65F6\u65E0\u6CD5\u8BA1\u7B97\u76F8\u5BF9\u8F6E\u52A8"]));
      return;
    }
    series = loaded;
    rebuildModel();
  }
  function rebuildModel() {
    if (!series.length) return;
    const rect = chartArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    model = computeRrg(series, rankMode, w, h);
    progress = 1;
    range2.value = "1000";
    draw();
  }
  function quadColor(quad) {
    return themeOf(store.get().settings.theme).quad[quad];
  }
  function withAlpha2(color, alpha) {
    if (color.startsWith("rgb(")) {
      return color.replace("rgb(", "rgba(").replace(")", `,${alpha})`);
    }
    return color;
  }
  function draw() {
    if (!model) return;
    const T = themeOf(store.get().settings.theme);
    const rect = chartArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const frame2 = rrgFrameAt(model, progress);
    const cx = model.cx;
    const cy = model.cy;
    const quads = [
      { q: "improving", x: 0, y: 0, w: cx, h: cy, label: "\u6539\u5584" },
      { q: "leading", x: cx, y: 0, w: w - cx, h: cy, label: "\u9886\u5148" },
      { q: "lagging", x: 0, y: cy, w: cx, h: h - cy, label: "\u6EDE\u540E" },
      { q: "weakening", x: cx, y: cy, w: w - cx, h: h - cy, label: "\u8870\u9000" }
    ];
    for (const q of quads) {
      if (q.w <= 0 || q.h <= 0) continue;
      ctx.fillStyle = withAlpha2(quadColor(q.q), 0.07);
      ctx.fillRect(q.x, q.y, q.w, q.h);
      ctx.fillStyle = withAlpha2(quadColor(q.q), 0.55);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x + 8, q.y + 16);
    }
    ctx.strokeStyle = T.axis;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = T.textSub;
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillText("100", cx + 4, cy - 4);
    const days = trailDays > 0 ? trailDays : void 0;
    for (let i = 0; i < model.trails.length; i++) {
      const trail = model.trails[i];
      const segs = rrgTrailSegments(model, i, frame2, days);
      const color = quadColor(trail.quad);
      for (const seg of segs) {
        if (seg.points.length < 2) continue;
        ctx.strokeStyle = withAlpha2(color, seg.alpha);
        ctx.lineWidth = seg.width;
        ctx.lineJoin = "round";
        ctx.beginPath();
        seg.points.forEach((p, k) => {
          if (k === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
      }
    }
    for (let i = 0; i < model.trails.length; i++) {
      const trail = model.trails[i];
      const raw = trail.raw;
      const win = rrgTailWindow(model, i, frame2, days);
      if (win.rawEnd < 0) continue;
      const weight = model.perframe[frame2]?.[i] ?? 1;
      const color = quadColor(trail.quad);
      const denom = win.rawEnd - 1 - win.rawStart;
      for (let j = win.rawStart; j < win.rawEnd; j++) {
        const headRatio = denom > 0 ? (j - win.rawStart) / denom : 0;
        const wj = model.perframe[Math.min(j, model.frames - 1)]?.[i] ?? weight;
        const r = rrgBubbleRadius(wj, headRatio);
        ctx.fillStyle = withAlpha2(color, rrgBubbleAlpha(headRatio));
        ctx.beginPath();
        ctx.arc(raw[j][0], raw[j][1], r, 0, Math.PI * 2);
        ctx.fill();
      }
      const head = raw[win.rawEnd];
      if (!head) continue;
      const hr = rrgHeadRadius(weight);
      ctx.beginPath();
      ctx.arc(head[0], head[1], hr, 0, Math.PI * 2);
      ctx.strokeStyle = T.crosshair;
      ctx.lineWidth = rrgHeadStrokeWidth(hr);
      ctx.stroke();
      ctx.fillStyle = withAlpha2(color, 0.9);
      ctx.fill();
      ctx.fillStyle = T.text;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(trail.name, head[0] + hr + 3, head[1] + 3);
    }
    frameLabel.textContent = `\u7B2C ${frame2 + 1} / ${model.frames} \u5E27`;
    updateStepLabel();
    renderSide(frame2);
  }
  function renderSide(frame2) {
    if (!model) return;
    const md = model;
    const rows = md.trails.map((trail, i) => {
      const s = series[i];
      const idx = Math.min(frame2, s.r.length - 1);
      const r = s.r[idx];
      const m = s.m[idx];
      const quad = Number.isFinite(r) && Number.isFinite(m) ? rrgQuadrant(r, m) : trail.quad;
      const weight = md.perframe[frame2]?.[i] ?? 1;
      return { trail, i, r, m, quad, weight };
    });
    rows.sort((a, b) => QUAD_ORDER[a.quad] - QUAD_ORDER[b.quad] || b.weight - a.weight);
    sideHost.replaceChildren(
      // 术语说明：RS-Ratio / RS-Momentum / 四象限的含义写在侧栏顶部，
      // 用户不用离开页面就能查（官网只给缩写与四个字，没有任何解释）
      el("div", { class: "card__title" }, ["\u672F\u8BED\u8BF4\u660E"]),
      el(
        "div",
        { class: "stock__kvgrid", style: { gridTemplateColumns: "minmax(0,1fr)" } },
        termRows().map((r) => el("div", { class: "stock__desc" }, [
          el("b", {}, [r.k]),
          el("span", {}, [r.v])
        ]))
      ),
      el("div", { class: "card__title", style: { marginTop: "10px" } }, [`\u5F53\u524D\u5E27\u6392\u540D\uFF08${rows.length} \u4E2A\u884C\u4E1A\uFF09`]),
      el("div", { class: "legend", style: { marginBottom: "6px" } }, [
        el("span", {}, [el("i", { style: { background: quadColor("leading") } }), "\u9886\u5148"]),
        el("span", {}, [el("i", { style: { background: quadColor("improving") } }), "\u6539\u5584"]),
        el("span", {}, [el("i", { style: { background: quadColor("weakening") } }), "\u8870\u9000"]),
        el("span", {}, [el("i", { style: { background: quadColor("lagging") } }), "\u6EDE\u540E"])
      ]),
      el("div", { class: "col" }, rows.map(
        (row) => el("div", {
          class: "row",
          style: { justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--surface-1)" }
        }, [
          el("div", { class: "row" }, [
            el("span", { style: { width: "8px", height: "8px", borderRadius: "50%", background: quadColor(row.quad), display: "inline-block" } }),
            el("span", {}, [row.trail.name])
          ]),
          el("div", { class: "row" }, [
            el("span", { class: "page__sub num" }, [`RS ${Number.isFinite(row.r) ? row.r.toFixed(2) : "\u2014"}`]),
            el("span", { class: "page__sub num" }, [`M ${Number.isFinite(row.m) ? row.m.toFixed(2) : "\u2014"}`]),
            el("span", {
              class: "tag",
              title: `${QUAD_MEANING[row.quad]?.rule ?? ""} \u2014\u2014 ${QUAD_MEANING[row.quad]?.brief ?? ""}`
            }, [RRG_QUAD_LABEL[row.quad]])
          ])
        ])
      ))
    );
  }
  function stopPlay() {
    if (timer) window.clearInterval(timer);
    timer = null;
    playing = false;
    playBtn.textContent = "\u25B6 \u56DE\u653E";
  }
  function startPlay(reset) {
    if (!model) {
      toast("\u6570\u636E\u52A0\u8F7D\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u56DE\u653E", "warn");
      return;
    }
    playing = true;
    playBtn.textContent = "\u275A\u275A \u6682\u505C";
    if (reset && progress >= 1) {
      progress = 0;
      range2.value = "0";
      draw();
    }
    const stepMs = currentStepMs();
    updateStepLabel();
    timer = window.setInterval(() => {
      if (!model) return;
      progress += 1 / Math.max(1, model.frames - 1);
      if (progress >= 1) {
        progress = 1;
        stopPlay();
      }
      range2.value = String(Math.round(progress * 1e3));
      draw();
    }, stepMs);
  }
  playBtn.addEventListener("click", () => {
    if (playing) {
      stopPlay();
      return;
    }
    startPlay(true);
  });
  const root2 = el("div", {
    style: { position: "absolute", inset: "0", display: "flex", flexDirection: "column" }
  }, [
    el("div", {
      style: { padding: "8px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface-solid)" }
    }, [
      el("div", { class: "row" }, [
        el("b", {}, ["\u76F8\u5BF9\u8F6E\u52A8 RRG"]),
        el("span", { class: "page__sub" }, [`\u7B49\u6743\u884C\u4E1A\u7EC4\u5408\u4E3A\u57FA\u51C6\uFF0CRS \u57FA\u51C6 = 100`]),
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub" }, ["\u6392\u540D"]),
        segRank,
        el("span", { class: "page__sub" }, ["\u901F\u5EA6"]),
        segSpeed,
        el("span", { class: "page__sub" }, ["\u5468\u671F"]),
        segPeriod,
        el("span", { class: "page__sub" }, ["\u5C3E\u8FF9"]),
        trailSel,
        playBtn,
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ]),
      el("div", { class: "row", style: { marginTop: "6px" } }, [
        range2,
        frameLabel,
        stepLabel,
        el("span", { style: { flex: "1" } }),
        el("span", {
          class: "page__sub",
          title: "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF0C1x \u57FA\u51C6\uFF09\u3002\u7559\u7A7A=\u81EA\u52A8\uFF08\u7EA616\u79D2\u4E00\u8F6E\uFF09\uFF1B\u586B 400 \u8868\u793A\u6BCF\u5E27 400ms\uFF0C\u6570\u503C\u8D8A\u5927\u8D8A\u6162\uFF1B\u5B9E\u9645\u65F6\u95F4\u4F1A\u6309\u500D\u901F\u7F29\u653E\u3002"
        }, ["\u5355\u5E27\u65F6\u95F4(ms)"]),
        frameMsInput,
        el("span", { class: "page__sub", style: { fontSize: "11px" } }, ["\u7559\u7A7A=\u81EA\u52A8\uFF0C\u8D8A\u5927\u8D8A\u6162"])
      ])
    ]),
    el("div", { style: { flex: "1", display: "flex", minHeight: "0" } }, [chartArea, sideHost])
  ]);
  host.style.position = "relative";
  host.style.height = "100%";
  host.append(root2);
  syncSegs();
  await load();
  if (!series.length) toast("\u884C\u4E1A\u8F6E\u52A8\u6570\u636E\u4E3A\u7A7A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", "warn");
  const onResize = () => {
    if (model) rebuildModel();
  };
  window.addEventListener("resize", onResize);
  return () => {
    stopPlay();
    window.removeEventListener("resize", onResize);
  };
}
var RANK_MODES, QUAD_ORDER, BOARD_COUNT, TRAIL_DAYS_OPTIONS;
var init_rrgPage = __esm({
  "src/pages/rrgPage.ts"() {
    "use strict";
    init_store();
    init_rrgData();
    init_rrgTerms();
    init_theme();
    init_rrg();
    RANK_MODES = [
      { id: "composite", name: "\u7EFC\u5408" },
      // 官网引擎 RANK_MODES 里这一档叫「均匀」（uniform），
      // 不是「等权」——「等权」在官网指的是另一件事（等权行业组合基准），混用会误导。
      { id: "uniform", name: "\u5747\u5300" },
      { id: "pctChg", name: "\u6DA8\u5E45" },
      { id: "amplitude", name: "\u632F\u5E45" },
      { id: "amount", name: "\u6210\u4EA4\u989D" }
    ];
    QUAD_ORDER = {
      leading: 0,
      improving: 1,
      weakening: 2,
      lagging: 3
    };
    BOARD_COUNT = 10;
    TRAIL_DAYS_OPTIONS = [
      { v: RRG_TRAIL_DAYS, n: "5 \u5929" },
      { v: 10, n: "10 \u5929" },
      { v: 20, n: "20 \u5929" },
      { v: 60, n: "60 \u5929" },
      { v: 0, n: "\u5168\u90E8" }
    ];
  }
});

// src/market/rrgAnalytics.ts
function safeAxis(v) {
  return Number.isFinite(v) ? v : AXIS_BASE;
}
function rrgIntensity(r, m) {
  const rv = safeAxis(r) - AXIS_BASE;
  const mv = safeAxis(m) - AXIS_BASE;
  return Math.hypot(rv, mv);
}
function computeRrgStats(model, series, frame2, recentWindow = DEFAULT_RECENT_WINDOW) {
  try {
    const win = Number.isFinite(recentWindow) && recentWindow > 0 ? Math.floor(recentWindow) : DEFAULT_RECENT_WINDOW;
    const maxFrame = Math.max(0, model.frames - 1);
    const f = Math.min(maxFrame, Math.max(0, Math.floor(Number.isFinite(frame2) ? frame2 : 0)));
    return series.map((s, i) => {
      const len = Math.min(s.r.length, s.m.length, model.frames);
      const idx = Math.min(f, Math.max(0, len - 1));
      const dwell = { leading: 0, improving: 0, lagging: 0, weakening: 0 };
      let pathLength = 0;
      let intensitySum = 0;
      let maxIntensity = 0;
      let crossCount = 0;
      let prevQuad = null;
      const firstR = safeAxis(s.r[0]);
      const firstM = safeAxis(s.m[0]);
      for (let j = 0; j < len && j <= idx; j++) {
        const r2 = safeAxis(s.r[j]);
        const m2 = safeAxis(s.m[j]);
        const intensity = rrgIntensity(r2, m2);
        intensitySum += intensity;
        if (intensity > maxIntensity) maxIntensity = intensity;
        if (j > 0) {
          const pr = safeAxis(s.r[j - 1]);
          const pm = safeAxis(s.m[j - 1]);
          pathLength += Math.hypot(r2 - pr, m2 - pm);
        }
        const quad = rrgQuadrant(r2, m2);
        dwell[quad]++;
        if (prevQuad !== null && prevQuad !== quad) crossCount++;
        prevQuad = quad;
      }
      const counted = idx + 1;
      const r = safeAxis(s.r[idx]);
      const m = safeAxis(s.m[idx]);
      const back = Math.max(0, idx - win);
      return {
        code: s.code,
        name: s.name,
        frame: idx,
        r,
        m,
        quad: rrgQuadrant(r, m),
        intensity: rrgIntensity(r, m),
        avgIntensity: counted > 0 ? intensitySum / counted : 0,
        maxIntensity,
        pathLength,
        netMove: [r - firstR, m - firstM],
        crossCount,
        dwell,
        recentDelta: r - safeAxis(s.r[back]),
        weight: model.perframe[f]?.[i] ?? 1
      };
    });
  } catch (e) {
    console.error("[rrgAnalytics] computeRrgStats \u5F02\u5E38", e);
    return [];
  }
}
function buildQuadMatrix(series, endFrame, cols, weights) {
  const colCount = Math.max(MIN_MATRIX_COLS, Math.floor(Number.isFinite(cols) ? cols : DEFAULT_MATRIX_COLS));
  const last = Math.max(0, Math.floor(Number.isFinite(endFrame) ? endFrame : 0));
  const colFrames = [];
  for (let c = 0; c < colCount; c++) {
    const from = Math.floor((last + 1) * c / colCount);
    const to = Math.max(from, Math.floor((last + 1) * (c + 1) / colCount) - 1);
    colFrames.push([from, Math.min(last, to)]);
  }
  const cells = series.map(
    (s, i) => colFrames.map(([, to]) => {
      const idx = Math.min(to, Math.max(0, s.r.length - 1, s.m.length - 1));
      const safeIdx = Math.min(idx, s.r.length - 1, s.m.length - 1);
      const r = safeAxis(s.r[safeIdx] ?? AXIS_BASE);
      const m = safeAxis(s.m[safeIdx] ?? AXIS_BASE);
      return {
        frame: to,
        quad: rrgQuadrant(r, m),
        r,
        m,
        weight: weights?.[to]?.[i] ?? 1
      };
    })
  );
  return {
    codes: series.map((s) => s.code),
    names: series.map((s) => s.name),
    cells,
    colFrames
  };
}
var AXIS_BASE, DEFAULT_RECENT_WINDOW, DEFAULT_MATRIX_COLS, MIN_MATRIX_COLS;
var init_rrgAnalytics = __esm({
  "src/market/rrgAnalytics.ts"() {
    "use strict";
    init_rrg();
    AXIS_BASE = 100;
    DEFAULT_RECENT_WINDOW = 5;
    DEFAULT_MATRIX_COLS = 60;
    MIN_MATRIX_COLS = 2;
  }
});

// src/market/rrgScene3d.ts
function createRrgScene3d(canvas, model, series, theme) {
  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let zoom = DEFAULT_ZOOM;
  let headPoints = [];
  function project(px, py, t, w, h) {
    const nx = (px / Math.max(1, model.chartW) - 0.5) * 2;
    const ny = (py / Math.max(1, model.bodyH) - 0.5) * 2;
    const nz = (t - 0.5) * 2 * DEPTH_SCALE;
    const sx = nx * zoom;
    const sy = ny * zoom;
    const sz = nz * zoom;
    const x1 = sx * Math.cos(yaw) + sz * Math.sin(yaw);
    const z1 = -sx * Math.sin(yaw) + sz * Math.cos(yaw);
    const y2 = sy * Math.cos(pitch) - z1 * Math.sin(pitch);
    const z2 = sy * Math.sin(pitch) + z1 * Math.cos(pitch);
    const scale = FOCAL / Math.max(0.5, FOCAL + z2);
    return {
      x: w / 2 + x1 * scale * (w / 2) * VIEW_FILL,
      y: h / 2 + y2 * scale * (h / 2) * VIEW_FILL,
      z: z2,
      scale
    };
  }
  function drawGrid(ctx, w, h, endT) {
    const corners = [
      [0, 0],
      [model.chartW, 0],
      [model.chartW, model.bodyH],
      [0, model.bodyH]
    ];
    ctx.lineWidth = 1;
    for (let f = 0; f <= Math.floor(endT * (model.frames - 1)); f += GRID_STEP) {
      const t = f / Math.max(1, model.frames - 1);
      const pts = corners.map(([px, py]) => project(px, py, t, w, h));
      ctx.strokeStyle = withAlpha(theme.grid, f === 0 ? 1 : 0.6);
      ctx.beginPath();
      pts.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.closePath();
      ctx.stroke();
      if (pts.length) {
        ctx.fillStyle = theme.textSub;
        ctx.font = "10px ui-monospace, monospace";
        ctx.fillText(`F${f + 1}`, pts[0].x + 3, pts[0].y - 3);
      }
    }
    for (const [px, py] of corners) {
      const a = project(px, py, 0, w, h);
      const b = project(px, py, endT, w, h);
      ctx.strokeStyle = withAlpha(theme.axis, 0.8);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  function draw(frame2, selected) {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, w, h);
    const f = Math.min(model.frames - 1, Math.max(0, Math.floor(Number.isFinite(frame2) ? frame2 : 0)));
    const endT = f / Math.max(1, model.frames - 1);
    drawGrid(ctx, w, h, endT);
    headPoints = [];
    const lines = [];
    for (let i = 0; i < series.length; i++) {
      const trail = model.trails[i];
      const raw = trail.raw;
      const smooth = trail.smooth;
      const s = series[i];
      if (!raw.length) continue;
      const lastRaw = Math.min(f, raw.length - 1);
      const pts = [];
      for (let j = 0; j <= lastRaw; j += SAMPLE_STEP) {
        const si = Math.min(smooth.length - 1, j * SMOOTH_PER_FRAME);
        const [px, py] = smooth[si] ?? raw[j];
        pts.push(project(px, py, j / Math.max(1, model.frames - 1), w, h));
      }
      if (pts.length && (pts.length - 1) * SAMPLE_STEP < lastRaw) {
        const si = Math.min(smooth.length - 1, lastRaw * SMOOTH_PER_FRAME);
        const [px, py] = smooth[si] ?? raw[lastRaw];
        pts.push(project(px, py, endT, w, h));
      }
      if (!pts.length) continue;
      const quad = rrgQuadrant(s.r[lastRaw] ?? 100, s.m[lastRaw] ?? 100);
      const depth = pts.reduce((sum, p) => sum + p.z, 0) / pts.length;
      lines.push({
        pts,
        recent: pts.slice(Math.max(0, pts.length - RECENT_WINDOW - 1)),
        depth,
        color: theme.quad[quad],
        i
      });
    }
    lines.sort((a, b) => a.depth - b.depth);
    for (const line of lines) {
      if (line.pts.length < 2) continue;
      const dim = selected !== -1 && selected !== line.i;
      ctx.lineJoin = "round";
      ctx.strokeStyle = withAlpha(line.color, dim ? 0.04 : 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      line.pts.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.stroke();
      if (line.recent.length > 1) {
        ctx.strokeStyle = withAlpha(line.color, dim ? 0.12 : 0.95);
        ctx.lineWidth = selected === line.i ? 2.6 : 1.7;
        ctx.beginPath();
        line.recent.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.stroke();
      }
    }
    for (let i = 0; i < series.length; i++) {
      const trail = model.trails[i];
      const s = series[i];
      const lastRaw = Math.min(f, trail.raw.length - 1);
      if (lastRaw < 0) continue;
      const p = project(trail.raw[lastRaw][0], trail.raw[lastRaw][1], endT, w, h);
      const quad = rrgQuadrant(s.r[lastRaw] ?? 100, s.m[lastRaw] ?? 100);
      const weight = model.perframe[f]?.[i] ?? 1;
      const radius = Math.max(2.5, Math.min(9, weight * 0.5)) * p.scale;
      const dim = selected !== -1 && selected !== i;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(theme.quad[quad], dim ? 0.2 : 0.95);
      ctx.fill();
      if (selected === i) {
        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!dim && (selected === i || weight >= 6)) {
        ctx.fillStyle = theme.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(s.name, p.x + radius + 4, p.y + 3 + (i % 3 - 1) * 12);
      }
      headPoints.push({ i, name: s.name, x: p.x, y: p.y, quad, r: s.r[lastRaw], m: s.m[lastRaw] });
    }
  }
  return {
    draw,
    view: () => ({ yaw, pitch, zoom }),
    setView(nextYaw, nextPitch, nextZoom) {
      yaw = Number.isFinite(nextYaw) ? nextYaw : DEFAULT_YAW;
      pitch = Math.max(-1.4, Math.min(1.4, Number.isFinite(nextPitch) ? nextPitch : DEFAULT_PITCH));
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(nextZoom) ? nextZoom : DEFAULT_ZOOM));
    },
    resetView() {
      yaw = DEFAULT_YAW;
      pitch = DEFAULT_PITCH;
      zoom = DEFAULT_ZOOM;
    },
    heads: () => headPoints.slice(),
    destroy() {
      headPoints = [];
    }
  };
}
var FOCAL, DEPTH_SCALE, VIEW_FILL, GRID_STEP, SMOOTH_PER_FRAME, SAMPLE_STEP, RECENT_WINDOW, DEFAULT_YAW, DEFAULT_PITCH, DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM;
var init_rrgScene3d = __esm({
  "src/market/rrgScene3d.ts"() {
    "use strict";
    init_theme();
    init_rrg();
    FOCAL = 6;
    DEPTH_SCALE = 1.5;
    VIEW_FILL = 0.7;
    GRID_STEP = 50;
    SMOOTH_PER_FRAME = 9;
    SAMPLE_STEP = 3;
    RECENT_WINDOW = 30;
    DEFAULT_YAW = -0.85;
    DEFAULT_PITCH = 0.3;
    DEFAULT_ZOOM = 1;
    MIN_ZOOM = 0.5;
    MAX_ZOOM = 3;
  }
});

// src/pages/rrgAnalyticsPage.ts
var rrgAnalyticsPage_exports = {};
__export(rrgAnalyticsPage_exports, {
  render: () => render10
});
async function render10(host, _params) {
  let rankMode = "composite";
  let speed = 1;
  let period = "1d";
  let view = "stats";
  let sortKey = "intensity";
  let progress = 1;
  let playing = false;
  let timer = null;
  let manualFrameMs = null;
  let selected = -1;
  let hovered = -1;
  let series = [];
  let model = null;
  let scene3d = null;
  let dragging = false;
  let dragX = 0;
  let dragY = 0;
  const segView = el("div", { class: "seg" });
  const segRank = el("div", { class: "seg" });
  const segSpeed = el("div", { class: "seg" });
  const segPeriod = el("div", { class: "seg" });
  const segSort = el("div", { class: "seg" });
  const frameLabel = el("span", { class: "page__sub num" }, ["\u2014"]);
  const stepLabel = el("span", { class: "page__sub num" }, ["\u2014"]);
  const playBtn = el("button", { class: "btn btn--sm" }, ["\u25B6 \u56DE\u653E"]);
  const frameMsInput = el("input", {
    type: "number",
    min: String(RRG_MIN_FRAME_MS),
    max: String(RRG_MAX_FRAME_MS),
    step: "50",
    placeholder: "\u81EA\u52A8",
    title: "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF0C1x \u57FA\u51C6\uFF09\u3002\u7559\u7A7A=\u81EA\u52A8\uFF1B\u6570\u503C\u8D8A\u5927\u8D8A\u6162\uFF1B\u5B9E\u9645\u6309\u500D\u901F\u7F29\u653E\u3002",
    style: { width: "76px" },
    "aria-label": "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF09"
  });
  const range2 = el("input", {
    type: "range",
    min: "0",
    max: String(RANGE_MAX),
    value: String(RANGE_MAX),
    "aria-label": "\u56DE\u653E\u8FDB\u5EA6",
    style: { flex: "1", minWidth: "160px" },
    oninput: (e) => {
      progress = Number(e.target.value) / RANGE_MAX;
      draw();
    }
  });
  function fillSeg(seg, list, current, onPick) {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el("button", {
          class: it.id === current ? "is-on" : "",
          title: it.desc,
          onclick: () => {
            onPick(it.id);
            syncSegs();
            draw();
          }
        }, [it.name])
      );
    }
  }
  function syncSegs() {
    fillSeg(segView, VIEW_MODES2, view, (id) => {
      view = id;
    });
    fillSeg(segRank, RANK_MODES2, rankMode, (id) => {
      rankMode = id;
    });
    fillSeg(segSpeed, RRG_SPEED_STEPS.map((s) => ({ id: String(s), name: `${s}x` })), String(speed), (id) => {
      speed = Number(id);
      updateStepLabel();
      if (playing) {
        stopPlay();
        startPlay(false);
      }
    });
    fillSeg(segPeriod, RRG_PERIODS.map((p) => ({ id: p.id, name: p.name })), period, (id) => {
      if (period === id) return;
      period = id;
      void load();
    });
    fillSeg(segSort, SORT_KEYS, sortKey, (id) => {
      sortKey = id;
    });
    segSort.style.display = view === "stats" ? "" : "none";
  }
  function currentStepMs() {
    if (manualFrameMs !== null) {
      const sp = speed > 0 ? speed : 1;
      return Math.min(RRG_MAX_FRAME_MS, Math.max(RRG_MIN_FRAME_MS, Math.round(manualFrameMs / sp)));
    }
    return model ? rrgFrameStepMs(model.frames, speed) : 0;
  }
  function updateStepLabel() {
    const ms = currentStepMs();
    stepLabel.textContent = ms > 0 ? `\xB7 ${ms}ms/\u5E27${manualFrameMs === null ? "\uFF08\u81EA\u52A8\uFF09" : "\uFF08\u624B\u52A8\uFF09"}` : "";
  }
  function applyFrameMsInput() {
    const raw = frameMsInput.value.trim();
    if (!raw) {
      manualFrameMs = null;
      toast("\u5DF2\u6062\u590D\u81EA\u52A8\u5E27\u95F4\u9694", "ok");
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < RRG_MIN_FRAME_MS || n > RRG_MAX_FRAME_MS) {
        frameMsInput.value = "";
        manualFrameMs = null;
        toast(`\u5E27\u95F4\u9694\u9700\u5728 ${RRG_MIN_FRAME_MS}~${RRG_MAX_FRAME_MS}ms \u4E4B\u95F4\uFF0C\u5DF2\u6062\u590D\u81EA\u52A8`, "warn");
      } else {
        manualFrameMs = Math.round(n);
        frameMsInput.value = String(manualFrameMs);
        toast(`\u5DF2\u8BBE\u4E3A ${manualFrameMs}ms/\u5E27\uFF081x \u57FA\u51C6\uFF09`, "ok");
      }
    }
    updateStepLabel();
    if (playing) {
      stopPlay();
      startPlay(false);
    }
  }
  frameMsInput.addEventListener("change", applyFrameMsInput);
  const statsHost = el("div", { class: "ra-stats" });
  const matrixCanvas = el("canvas", { class: "ra-canvas", "data-testid": "rrg-matrix-canvas" });
  const scene2dCanvas = el("canvas", { class: "ra-canvas", "data-testid": "rrg-scene2d-canvas" });
  const scene3dCanvas = el("canvas", { class: "ra-canvas", "data-testid": "rrg-scene3d-canvas" });
  const tooltip = el("div", {
    class: "card ra-tip",
    style: { position: "absolute", pointerEvents: "none", display: "none", zIndex: "20" }
  });
  const viewHint = el("div", {
    class: "page__sub",
    style: { position: "absolute", left: "10px", bottom: "8px", pointerEvents: "none" }
  }, ["\u62D6\u52A8\u65CB\u8F6C \xB7 \u6EDA\u8F6E\u7F29\u653E"]);
  const resetViewBtn = el("button", {
    class: "btn btn--sm",
    style: { position: "absolute", right: "10px", bottom: "8px" },
    onclick: () => {
      scene3d?.resetView();
      draw();
    }
  }, ["\u91CD\u7F6E\u89C6\u89D2"]);
  const matrixArea = el("div", { class: "ra-view" }, [matrixCanvas, tooltip]);
  const scene2dArea = el("div", { class: "ra-view" }, [scene2dCanvas, tooltip]);
  const scene3dArea = el("div", { class: "ra-view" }, [scene3dCanvas, viewHint, resetViewBtn, tooltip]);
  const viewHost = el("div", { class: "ra-host" }, [statsHost, matrixArea, scene2dArea, scene3dArea]);
  function syncViews() {
    statsHost.style.display = view === "stats" ? "" : "none";
    matrixArea.style.display = view === "matrix" ? "" : "none";
    scene2dArea.style.display = view === "scene2d" ? "" : "none";
    scene3dArea.style.display = view === "scene3d" ? "" : "none";
    tooltip.style.display = "none";
  }
  async function load() {
    const opt = RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
    statsHost.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u884C\u4E1A\u6570\u636E\uFF08${opt.name}\uFF09\u2026`]));
    try {
      const loaded = await loadRrgSeries(BOARD_COUNT2, period);
      if (!loaded.length) {
        statsHost.replaceChildren(el("div", { class: "empty" }, ["\u884C\u4E1A\u6570\u636E\u4E0D\u53EF\u7528\uFF0C\u6682\u65F6\u65E0\u6CD5\u5206\u6790"]));
        return;
      }
      series = loaded;
      rebuildModel();
    } catch (e) {
      console.error("[rrgAnalytics] \u6570\u636E\u52A0\u8F7D\u5F02\u5E38", e);
      statsHost.replaceChildren(el("div", { class: "empty" }, ["\u884C\u4E1A\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5"]));
      toast("\u884C\u4E1A\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", "warn");
    }
  }
  function rebuildModel() {
    if (!series.length) return;
    const rect = viewHost.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    model = computeRrg(series, rankMode, w, h);
    scene3d = createRrgScene3d(scene3dCanvas, model, series, themeOf(store.get().settings.theme));
    progress = 1;
    range2.value = String(RANGE_MAX);
    draw();
  }
  function palette() {
    return themeOf(store.get().settings.theme);
  }
  function draw() {
    syncViews();
    if (!model) return;
    const frame2 = rrgFrameAt(model, progress);
    frameLabel.textContent = `\u7B2C ${frame2 + 1} / ${model.frames} \u5E27`;
    updateStepLabel();
    if (view === "stats") renderStats(frame2);
    else if (view === "matrix") renderMatrix(frame2);
    else if (view === "scene2d") renderScene2d(frame2);
    else if (view === "scene3d") renderScene3d(frame2);
  }
  function renderStats(frame2) {
    if (!model) return;
    const stats2 = computeRrgStats(model, series, frame2, RECENT_WINDOW2);
    stats2.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") return bv - av;
      return String(av).localeCompare(String(bv));
    });
    const head = el("div", { class: "ra-tr ra-tr--head" }, [
      el("span", {}, ["\u884C\u4E1A"]),
      el("span", {}, ["\u8C61\u9650"]),
      el("span", {}, ["RS"]),
      el("span", {}, ["\u52A8\u91CF"]),
      el("span", {}, ["\u5F3A\u5EA6"]),
      el("span", {}, ["\u5747\u5F3A"]),
      el("span", {}, ["\u8DEF\u5F84"]),
      el("span", {}, ["\u8DE8\u8C61\u9650"]),
      el("span", {}, ["\u9886\u5148/\u6539\u5584/\u6EDE\u540E/\u8870\u9000"]),
      el("span", {}, ["\u8FD15\u5E27\u0394RS"]),
      el("span", {}, ["\u6743\u91CD"])
    ]);
    const rows = stats2.map((st) => {
      const i = series.findIndex((s) => s.code === st.code);
      const color = palette().quad[st.quad];
      return el("div", {
        class: "ra-tr" + (selected === i ? " is-selected" : ""),
        onclick: () => {
          selected = selected === i ? -1 : i;
          renderStats(frame2);
        }
      }, [
        el("span", { class: "ra-name" }, [
          el("i", { class: "ra-dot", style: { background: color } }),
          st.name
        ]),
        el("span", { class: "ra-tag", style: { color } }, [RRG_QUAD_LABEL[st.quad]]),
        el("span", { class: "num" }, [st.r.toFixed(2)]),
        el("span", { class: "num" }, [st.m.toFixed(2)]),
        el("span", { class: "num ra-strong" }, [st.intensity.toFixed(2)]),
        el("span", { class: "num" }, [st.avgIntensity.toFixed(2)]),
        el("span", { class: "num" }, [st.pathLength.toFixed(1)]),
        el("span", { class: "num" }, [String(st.crossCount)]),
        el("span", { class: "num ra-dwell" }, [
          `${st.dwell.leading}/${st.dwell.improving}/${st.dwell.lagging}/${st.dwell.weakening}`
        ]),
        el("span", { class: `num ${st.recentDelta >= 0 ? "up" : "down"}` }, [`${st.recentDelta >= 0 ? "+" : ""}${st.recentDelta.toFixed(2)}`]),
        el("span", { class: "num" }, [st.weight.toFixed(1)])
      ]);
    });
    statsHost.replaceChildren(head, ...rows);
  }
  function hitMatrix(e) {
    const rect = matrixCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left - MATRIX_LABEL_W;
    const y = e.clientY - rect.top - MATRIX_HEAD_H;
    if (x < 0 || y < 0 || !series.length) return null;
    const colW = Math.max(1, (rect.width - MATRIX_LABEL_W) / MATRIX_COLS);
    const col = Math.floor(x / colW);
    const row = Math.floor(y / MATRIX_ROW_H);
    if (col < 0 || col >= MATRIX_COLS || row < 0 || row >= series.length) return null;
    return { row, col };
  }
  function renderMatrix(frame2) {
    if (!model) return;
    const rect = matrixArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(120, series.length * MATRIX_ROW_H + MATRIX_HEAD_H + 8);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    matrixCanvas.width = Math.round(w * dpr);
    matrixCanvas.height = Math.round(h * dpr);
    matrixCanvas.style.width = `${w}px`;
    matrixCanvas.style.height = `${h}px`;
    const ctx = matrixCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const T = palette();
    const matrix = buildQuadMatrix(series, frame2, MATRIX_COLS, model.perframe);
    const colW = Math.max(1, (w - MATRIX_LABEL_W) / MATRIX_COLS);
    const currentCol = Math.floor((frame2 + 1) / model.frames * MATRIX_COLS) - 1;
    ctx.fillStyle = T.textSub;
    ctx.font = "10px ui-monospace, monospace";
    for (let c = 0; c < MATRIX_COLS; c += 10) {
      ctx.fillText(`F${matrix.colFrames[c][1] + 1}`, MATRIX_LABEL_W + c * colW + 2, 12);
    }
    matrix.cells.forEach((cells, row) => {
      const y = MATRIX_HEAD_H + row * MATRIX_ROW_H;
      ctx.fillStyle = row === selected ? T.bgHigh : T.textSub;
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(series[row].name, 6, y + MATRIX_ROW_H / 2 + 4);
      cells.forEach((cell2, col) => {
        const alpha = Math.min(1, 0.35 + cell2.weight / 18);
        ctx.fillStyle = withAlpha(T.quad[cell2.quad], alpha);
        ctx.fillRect(MATRIX_LABEL_W + col * colW + 0.5, y + 2, Math.max(1, colW - 1), MATRIX_ROW_H - 4);
      });
    });
    if (currentCol >= 0) {
      const x = MATRIX_LABEL_W + currentCol * colW;
      ctx.strokeStyle = T.text;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, MATRIX_HEAD_H - 2, colW, series.length * MATRIX_ROW_H + 2);
    }
  }
  matrixCanvas.addEventListener("mousemove", (e) => {
    const hit = hitMatrix(e);
    if (!hit || !model) {
      tooltip.style.display = "none";
      hovered = -1;
      return;
    }
    hovered = hit.row;
    const cell2 = buildQuadMatrix(series, rrgFrameAt(model, progress), MATRIX_COLS, model.perframe).cells[hit.row]?.[hit.col];
    if (!cell2) return;
    tooltip.replaceChildren(
      el("div", {}, [series[hit.row].name]),
      el("div", { class: "page__sub" }, [`\u7B2C ${cell2.frame + 1} \u5E27 \xB7 ${RRG_QUAD_LABEL[cell2.quad]}`]),
      el("div", { class: "page__sub num" }, [`RS ${cell2.r.toFixed(2)} / M ${cell2.m.toFixed(2)}`])
    );
    tooltip.style.display = "";
    tooltip.style.left = `${e.offsetX + 12}px`;
    tooltip.style.top = `${e.offsetY + 12}px`;
  });
  matrixCanvas.addEventListener("mouseleave", () => {
    tooltip.style.display = "none";
    hovered = -1;
  });
  matrixCanvas.addEventListener("click", (e) => {
    const hit = hitMatrix(e);
    if (!hit || !model) return;
    selected = hit.row;
    const matrix = buildQuadMatrix(series, rrgFrameAt(model, progress), MATRIX_COLS, model.perframe);
    const frame2 = matrix.colFrames[hit.col]?.[1] ?? 0;
    progress = frame2 / Math.max(1, model.frames - 1);
    range2.value = String(Math.round(progress * RANGE_MAX));
    draw();
  });
  function renderScene2d(frame2) {
    if (!model) return;
    const rect = scene2dArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    scene2dCanvas.width = Math.round(w * dpr);
    scene2dCanvas.height = Math.round(h * dpr);
    scene2dCanvas.style.width = `${w}px`;
    scene2dCanvas.style.height = `${h}px`;
    const ctx = scene2dCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);
    const cx = model.cx;
    const cy = model.cy;
    const quads = [
      { q: "improving", x: 0, y: 0, w: cx, h: cy, label: "\u6539\u5584" },
      { q: "leading", x: cx, y: 0, w: w - cx, h: cy, label: "\u9886\u5148" },
      { q: "lagging", x: 0, y: cy, w: cx, h: h - cy, label: "\u6EDE\u540E" },
      { q: "weakening", x: cx, y: cy, w: w - cx, h: h - cy, label: "\u8870\u9000" }
    ];
    for (const q of quads) {
      if (q.w <= 0 || q.h <= 0) continue;
      ctx.fillStyle = withAlpha(T.quad[q.q], 0.07);
      ctx.fillRect(q.x, q.y, q.w, q.h);
      ctx.fillStyle = withAlpha(T.quad[q.q], 0.6);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(RRG_QUAD_LABEL[q.q], q.x + 8, q.y + 16);
    }
    ctx.strokeStyle = T.axis;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    const md = model;
    md.trails.forEach((trail, i) => {
      const dim = selected !== -1 && selected !== i;
      const color = T.quad[trail.quad];
      if (trail.smooth.length > 1) {
        ctx.strokeStyle = withAlpha(color, dim ? 0.04 : 0.14);
        ctx.lineWidth = 1;
        ctx.beginPath();
        trail.smooth.forEach((p, k) => k === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
        ctx.stroke();
      }
      const last = Math.min(frame2, trail.raw.length - 1);
      if (last < 0) return;
      const from = Math.max(0, last - SCENE2D_RECENT_WINDOW);
      if (last > from) {
        ctx.strokeStyle = withAlpha(color, dim ? 0.12 : 0.9);
        ctx.lineWidth = selected === i ? 2.4 : 1.6;
        ctx.beginPath();
        for (let j = from; j <= last; j++) {
          const p = trail.raw[j];
          if (j === from) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      const [x, y] = trail.raw[last];
      const weight = md.perframe[frame2]?.[i] ?? 1;
      const r = Math.max(3, Math.min(10, weight * 0.6));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, dim ? 0.25 : 0.95);
      ctx.fill();
      if (selected === i) {
        ctx.strokeStyle = T.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!dim && (selected === i || weight >= 6)) {
        ctx.fillStyle = T.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(trail.name, x + r + 3, y + 3 + (i % 3 - 1) * 12);
      }
    });
  }
  function renderScene3d(frame2) {
    if (!model || !scene3d) return;
    const rect = scene3dArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (scene3dCanvas.width !== Math.round(w * dpr) || scene3dCanvas.height !== Math.round(h * dpr)) {
      scene3dCanvas.width = Math.round(w * dpr);
      scene3dCanvas.height = Math.round(h * dpr);
      scene3dCanvas.style.width = `${w}px`;
      scene3dCanvas.style.height = `${h}px`;
    }
    const ctx = scene3dCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scene3d.draw(frame2, selected);
  }
  scene3dCanvas.addEventListener("mousedown", (e) => {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
  });
  scene3dCanvas.addEventListener("mousemove", (e) => {
    if (!dragging || !scene3d) return;
    const v = scene3d.view();
    scene3d.setView(
      v.yaw + (e.clientX - dragX) * DRAG_SENSITIVITY,
      v.pitch - (e.clientY - dragY) * DRAG_SENSITIVITY,
      v.zoom
    );
    dragX = e.clientX;
    dragY = e.clientY;
    draw();
  });
  scene3dCanvas.addEventListener("wheel", (e) => {
    if (!scene3d) return;
    e.preventDefault();
    const v = scene3d.view();
    scene3d.setView(v.yaw, v.pitch, v.zoom * (1 - e.deltaY * WHEEL_SENSITIVITY));
    draw();
  }, { passive: false });
  scene3dCanvas.addEventListener("mousemove", (e) => {
    if (view !== "scene3d" || !scene3d || dragging) return;
    const rect = scene3dCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestDist = HIT_RADIUS;
    for (const h of scene3d.heads()) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = { i: h.i, name: h.name, quad: h.quad, r: h.r, m: h.m };
      }
    }
    if (!best) {
      tooltip.style.display = "none";
      hovered = -1;
      return;
    }
    hovered = best.i;
    tooltip.replaceChildren(
      el("div", {}, [best.name]),
      el("div", { class: "page__sub" }, [RRG_QUAD_LABEL[best.quad]]),
      el("div", { class: "page__sub num" }, [`RS ${best.r.toFixed(2)} / M ${best.m.toFixed(2)}`])
    );
    tooltip.style.display = "";
    tooltip.style.left = `${e.offsetX + 12}px`;
    tooltip.style.top = `${e.offsetY + 12}px`;
  });
  scene3dCanvas.addEventListener("mouseleave", () => {
    tooltip.style.display = "none";
  });
  scene3dCanvas.addEventListener("click", () => {
    if (hovered >= 0) {
      selected = selected === hovered ? -1 : hovered;
      draw();
    }
  });
  function stopPlay() {
    if (timer) window.clearInterval(timer);
    timer = null;
    playing = false;
    playBtn.textContent = "\u25B6 \u56DE\u653E";
  }
  function startPlay(reset) {
    if (!model) return;
    playing = true;
    playBtn.textContent = "\u275A\u275A \u6682\u505C";
    if (reset && progress >= 1) {
      progress = 0;
      range2.value = "0";
      draw();
    }
    const stepMs = currentStepMs();
    updateStepLabel();
    timer = window.setInterval(() => {
      if (!model) return;
      progress += 1 / Math.max(1, model.frames - 1);
      if (progress >= 1) {
        progress = 1;
        stopPlay();
      }
      range2.value = String(Math.round(progress * RANGE_MAX));
      draw();
    }, stepMs);
  }
  playBtn.addEventListener("click", () => {
    if (playing) stopPlay();
    else startPlay(true);
  });
  const root2 = el("div", {
    style: { position: "absolute", inset: "0", display: "flex", flexDirection: "column" }
  }, [
    el("div", {
      style: { padding: "8px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface-solid)" }
    }, [
      el("div", { class: "row" }, [
        el("b", {}, ["\u8F6E\u52A8\u8F68\u8FF9\u5206\u6790"]),
        el("span", { class: "page__sub" }, ["\u7EDF\u8BA1\u8868 \xB7 \u65F6\u95F4\u77E9\u9635 \xB7 2D / 3D \u8F68\u8FF9\uFF0C\u56DB\u89C6\u56FE\u8054\u52A8"]),
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub" }, ["\u89C6\u56FE"]),
        segView,
        el("span", { class: "page__sub" }, ["\u6392\u5E8F"]),
        segSort,
        el("span", { class: "page__sub" }, ["\u6392\u540D"]),
        segRank,
        el("span", { class: "page__sub" }, ["\u5468\u671F"]),
        segPeriod,
        el("span", { class: "page__sub" }, ["\u901F\u5EA6"]),
        segSpeed,
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ]),
      el("div", { class: "row", style: { marginTop: "6px" } }, [
        range2,
        frameLabel,
        stepLabel,
        playBtn,
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub", title: "\u5355\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF0C1x \u57FA\u51C6\uFF09\u3002\u7559\u7A7A=\u81EA\u52A8\uFF1B\u6570\u503C\u8D8A\u5927\u8D8A\u6162\u3002" }, ["\u5355\u5E27\u65F6\u95F4(ms)"]),
        frameMsInput,
        el("span", { class: "page__sub", style: { fontSize: "11px" } }, ["\u7559\u7A7A=\u81EA\u52A8\uFF0C\u8D8A\u5927\u8D8A\u6162"])
      ])
    ]),
    viewHost
  ]);
  host.style.position = "relative";
  host.style.height = "100%";
  host.append(root2);
  syncSegs();
  await load();
  if (!series.length) toast("\u884C\u4E1A\u8F6E\u52A8\u6570\u636E\u4E3A\u7A7A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", "warn");
  const onResize = () => {
    if (model) rebuildModel();
  };
  window.addEventListener("resize", onResize);
  return () => {
    stopPlay();
    window.removeEventListener("resize", onResize);
    scene3d?.destroy();
  };
}
var VIEW_MODES2, RANK_MODES2, SORT_KEYS, BOARD_COUNT2, MATRIX_COLS, MATRIX_ROW_H, MATRIX_LABEL_W, MATRIX_HEAD_H, RANGE_MAX, RECENT_WINDOW2, HIT_RADIUS, SCENE2D_RECENT_WINDOW, DRAG_SENSITIVITY, WHEEL_SENSITIVITY;
var init_rrgAnalyticsPage = __esm({
  "src/pages/rrgAnalyticsPage.ts"() {
    "use strict";
    init_store();
    init_rrgData();
    init_rrg();
    init_rrgAnalytics();
    init_rrgScene3d();
    init_theme();
    VIEW_MODES2 = [
      { id: "stats", name: "\u7EDF\u8BA1\u8868", desc: "\u6BCF\u4E2A\u884C\u4E1A\u7684\u5F3A\u5EA6\u3001\u8DEF\u5F84\u3001\u8DE8\u8C61\u9650\u6B21\u6570\u4E0E\u8FD1\u671F\u53D8\u5316\uFF0C\u53EF\u6392\u5E8F" },
      { id: "matrix", name: "\u65F6\u95F4\u77E9\u9635", desc: "\u6A2A\u8F74\u65F6\u95F4\u3001\u7EB5\u8F74\u884C\u4E1A\u3001\u989C\u8272=\u8C61\u9650\uFF1B\u70B9\u51FB\u683C\u5B50\u8DF3\u5230\u8BE5\u5E27" },
      { id: "scene2d", name: "2D \u8F68\u8FF9", desc: "\u4F20\u7EDF\u56DB\u8C61\u9650\u6563\u70B9 + \u65F6\u95F4\u6ED1\u6746\uFF0C\u6700\u6613\u8BFB\u7684\u5E73\u9762\u89C6\u56FE" },
      { id: "scene3d", name: "3D \u8F68\u8FF9", desc: "x=RS\u3001y=\u52A8\u91CF\u3001z=\u65F6\u95F4\uFF1B\u62D6\u52A8\u65CB\u8F6C\u3001\u6EDA\u8F6E\u7F29\u653E" }
    ];
    RANK_MODES2 = [
      { id: "composite", name: "\u7EFC\u5408" },
      { id: "uniform", name: "\u5747\u5300" },
      { id: "pctChg", name: "\u6DA8\u5E45" },
      { id: "amplitude", name: "\u632F\u5E45" },
      { id: "amount", name: "\u6210\u4EA4\u989D" }
    ];
    SORT_KEYS = [
      { id: "intensity", name: "\u5F3A\u5EA6" },
      { id: "r", name: "RS" },
      { id: "crossCount", name: "\u8DE8\u8C61\u9650" },
      { id: "recentDelta", name: "\u8FD1\u671F\u53D8\u5316" },
      { id: "pathLength", name: "\u8DEF\u5F84" }
    ];
    BOARD_COUNT2 = 10;
    MATRIX_COLS = 60;
    MATRIX_ROW_H = 22;
    MATRIX_LABEL_W = 96;
    MATRIX_HEAD_H = 18;
    RANGE_MAX = 1e3;
    RECENT_WINDOW2 = 5;
    HIT_RADIUS = 12;
    SCENE2D_RECENT_WINDOW = 20;
    DRAG_SENSITIVITY = 8e-3;
    WHEEL_SENSITIVITY = 12e-4;
  }
});

// src/pages/capital.ts
var capital_exports = {};
__export(capital_exports, {
  render: () => render11
});
async function render11(host) {
  const body = el("div");
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const boards = await api.getBoards("industry");
      const hasFlow = boards.some((b) => b.mainNetInflow !== null && b.mainNetInflow !== void 0);
      const aggregated = boards.some((b) => b.flowSource === "sina-aggregated");
      const sorted = hasFlow ? [...boards].sort((a, b) => (b.mainNetInflow ?? 0) - (a.mainNetInflow ?? 0)) : [...boards].sort((a, b) => b.amount - a.amount);
      const top = sorted.slice(0, 20);
      const bottom = [...sorted].reverse().slice(0, 10);
      const boardTable = (rows, title) => {
        let state = { ...DEFAULT_SORT };
        const host2 = el("div");
        const paint = () => {
          host2.replaceChildren(
            el("div", { class: "tbl-wrap" }, [
              el("table", { class: "tbl" }, [
                sortableThead(BOARD_COLUMNS, state, (next) => {
                  state = next;
                  paint();
                }),
                el("tbody", {}, sortRows(rows, state).map(
                  (b) => el("tr", {}, [
                    el("td", {}, [b.name]),
                    el("td", { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el("td", { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? "up" : "down"}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === void 0 ? "\u2014" : fmtAmount(b.mainNetInflow)
                    ]),
                    el("td", { class: "num" }, [fmtAmount(b.amount)]),
                    el("td", { class: "num" }, [`${b.upCount}/${b.downCount}`]),
                    el("td", {}, [`${b.leaderName} ${fmtPct(b.leaderPct)}`])
                  ])
                ))
              ])
            ])
          );
        };
        const card2 = el("div", { class: "card" }, [
          el("div", { class: "card__title" }, [title]),
          host2
        ]);
        paint();
        return card2;
      };
      const children = [];
      if (!hasFlow) {
        children.push(
          el("div", { class: "page__sub", style: { marginBottom: "10px" } }, [
            "\u5F53\u524D\u4E0A\u6E38\u672A\u63D0\u4F9B\u677F\u5757\u4E3B\u529B\u51C0\u6D41\u5165\uFF0C\u699C\u5355\u5DF2\u6539\u4E3A\u6309\u6210\u4EA4\u989D\u6392\u5E8F\uFF0C\u300C\u4E3B\u529B\u51C0\u6D41\u5165\u300D\u5217\u663E\u793A\u300C\u2014\u300D\u3002"
          ])
        );
      } else if (aggregated) {
        children.push(
          el("div", { class: "page__sub", style: { marginBottom: "10px" } }, [
            "\u4E1C\u8D22\u4E3B\u901A\u9053\u6682\u4E0D\u53EF\u7528\uFF1A\u4E3B\u529B\u51C0\u6D41\u5165\u53D6\u81EA\u65B0\u6D6A\u8D44\u91D1\u6D41\uFF0C\u6309\u6210\u4EA4\u989D\u524D 20 \u5927\u6210\u5206\u80A1\u805A\u5408\uFF08\u53E3\u5F84\u504F\u4FDD\u5B88\uFF0C\u975E\u4E0A\u6E38\u539F\u503C\uFF09\u3002"
          ])
        );
      }
      children.push(
        el("div", { class: "grid grid--2" }, [
          boardTable(top, hasFlow ? "\u4E3B\u529B\u51C0\u6D41\u5165\u524D\u5217\u677F\u5757" : "\u6210\u4EA4\u989D\u524D\u5217\u677F\u5757"),
          boardTable(bottom, hasFlow ? "\u4E3B\u529B\u51C0\u6D41\u51FA\u524D\u5217\u677F\u5757" : "\u6210\u4EA4\u989D\u9760\u540E\u677F\u5757")
        ])
      );
      body.replaceChildren(...children);
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u8D44\u91D1\u76D1\u63A7"]),
      el("span", { class: "page__sub" }, ["\u6309\u677F\u5757\u7EDF\u8BA1\u7684\u4E3B\u529B\u8D44\u91D1\u51C0\u6D41\u5165 / \u51C0\u6D41\u51FA\u6392\u884C"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  return startPolling(() => void load(), 6e4, "capital");
}
var BOARD_COLUMNS;
var init_capital = __esm({
  "src/pages/capital.ts"() {
    "use strict";
    init_api();
    init_store();
    init_polling();
    init_tableSort();
    init_sortableTable();
    init_table();
    BOARD_COLUMNS = [
      { key: "name", label: "\u677F\u5757", dir: "asc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "mainNetInflow", label: "\u4E3B\u529B\u51C0\u6D41\u5165", dir: "desc" },
      { key: "amount", label: "\u6210\u4EA4\u989D", dir: "desc" },
      { key: "upCount", label: "\u6DA8/\u8DCC\u5BB6\u6570", dir: "desc" },
      { key: "leaderName", label: "\u9886\u6DA8\u80A1", dir: "asc" }
    ];
  }
});

// src/market/capitalFlow.ts
function safeDivide(a, b) {
  return Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : null;
}
function computeFlowMetrics(boards) {
  const rates = boards.map((b) => safeDivide(b.mainNetInflow ?? NaN, b.amount)).filter((v) => v !== null).map((v) => v * 100);
  const mean = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const variance = rates.length ? rates.reduce((sum, v) => sum + (v - mean) ** 2, 0) / rates.length : 0;
  const sd = Math.sqrt(variance);
  const metrics = boards.map((b) => {
    const ratio = safeDivide(b.mainNetInflow ?? NaN, b.amount);
    const netRate = ratio === null ? null : ratio * 100;
    const breadthRaw = safeDivide(b.upCount, b.upCount + b.downCount);
    const strength = netRate === null ? 50 : Math.max(0, Math.min(100, 50 + (sd > 0 ? (netRate - mean) / sd : 0) * STRENGTH_SCALE));
    let quadrant = null;
    if (netRate !== null) {
      if (b.pct >= 0 && netRate >= 0) quadrant = "strongIn";
      else if (b.pct < 0 && netRate >= 0) quadrant = "weakIn";
      else if (b.pct >= 0 && netRate < 0) quadrant = "strongOut";
      else quadrant = "weakOut";
    }
    return {
      code: b.code,
      name: b.name,
      pct: b.pct,
      amount: b.amount,
      mainNetInflow: b.mainNetInflow ?? null,
      netRate,
      breadth: breadthRaw === null ? 0.5 : breadthRaw,
      strength,
      quadrant,
      divergence: 0,
      source: b.flowSource
    };
  });
  const valid = metrics.filter((m) => m.netRate !== null);
  const pctSorted = metrics.slice().sort((a, b) => a.pct - b.pct);
  const rateSorted = valid.slice().sort((a, b) => (a.netRate ?? 0) - (b.netRate ?? 0));
  const pctRank = new Map(pctSorted.map((m, i) => [m.code, i / Math.max(1, pctSorted.length - 1)]));
  const rateRank = new Map(rateSorted.map((m, i) => [m.code, i / Math.max(1, rateSorted.length - 1)]));
  for (const m of valid) {
    const p = pctRank.get(m.code) ?? 0.5;
    const r = rateRank.get(m.code) ?? 0.5;
    m.divergence = Math.abs(p - r);
  }
  return metrics;
}
function marketTemperature(metrics) {
  const valid = metrics.filter((m) => m.netRate !== null);
  if (!valid.length) {
    return { score: 50, label: "QUIET", validCount: 0, totalCount: metrics.length, inflowCount: 0, avgRate: 0 };
  }
  const inflowCount = valid.filter((m) => m.netRate > 0).length;
  const positiveRatio = inflowCount / valid.length;
  const avgRate = valid.reduce((sum, m) => sum + m.netRate, 0) / valid.length;
  const rateTerm = Math.max(-TEMP_RATE_CLAMP, Math.min(TEMP_RATE_CLAMP, avgRate));
  const score = Math.max(
    0,
    Math.min(100, 50 + (positiveRatio - 0.5) * TEMP_BREADTH_WEIGHT + rateTerm * TEMP_RATE_WEIGHT)
  );
  const label = score >= TEMP_RISK_ON ? "RISK ON" : score >= TEMP_MIXED ? "MIXED" : score >= TEMP_QUIET ? "QUIET" : "RISK OFF";
  return {
    score: Math.round(score),
    label,
    validCount: valid.length,
    totalCount: metrics.length,
    inflowCount,
    avgRate: Number(avgRate.toFixed(2))
  };
}
function findDivergences(metrics, limit) {
  return metrics.filter((m) => m.netRate !== null).sort((a, b) => b.divergence - a.divergence).slice(0, Math.max(0, limit));
}
var FLOW_QUADRANT_LABEL, STRENGTH_SCALE, TEMP_BREADTH_WEIGHT, TEMP_RATE_WEIGHT, TEMP_RATE_CLAMP, TEMP_RISK_ON, TEMP_MIXED, TEMP_QUIET;
var init_capitalFlow = __esm({
  "src/market/capitalFlow.ts"() {
    "use strict";
    FLOW_QUADRANT_LABEL = {
      strongIn: "\u987A\u52BF\u62A2\u7B79",
      weakIn: "\u9006\u52BF\u5438\u7B79",
      strongOut: "\u9AD8\u4F4D\u6D3E\u53D1",
      weakOut: "\u5F31\u52BF\u6740\u8DCC"
    };
    STRENGTH_SCALE = 15;
    TEMP_BREADTH_WEIGHT = 60;
    TEMP_RATE_WEIGHT = 8;
    TEMP_RATE_CLAMP = 3;
    TEMP_RISK_ON = 70;
    TEMP_MIXED = 55;
    TEMP_QUIET = 40;
  }
});

// src/pages/capitalFlowPage.ts
var capitalFlowPage_exports = {};
__export(capitalFlowPage_exports, {
  render: () => render12
});
async function render12(host, _params) {
  let boardType = "industry";
  let view = "quadrant";
  let boards = [];
  let metrics = [];
  let selected = -1;
  let timer = null;
  const segView = el("div", { class: "seg" });
  const segType = el("div", { class: "seg" });
  const thermometer = el("div", { class: "cf-thermo" });
  function fillSeg(seg, list, current, onPick) {
    seg.replaceChildren();
    for (const it of list) {
      seg.append(
        el("button", {
          class: it.id === current ? "is-on" : "",
          title: it.desc,
          onclick: () => {
            onPick(it.id);
            syncSegs();
            draw();
          }
        }, [it.name])
      );
    }
  }
  function syncSegs() {
    fillSeg(segView, VIEW_MODES3, view, (id) => {
      view = id;
    });
    fillSeg(segType, BOARD_TYPES, boardType, (id) => {
      if (boardType === id) return;
      boardType = id;
      void load();
    });
  }
  const quadCanvas = el("canvas", { class: "cf-canvas", "data-testid": "capitalflow-quadrant-canvas" });
  const treeCanvas = el("canvas", { class: "cf-canvas", "data-testid": "capitalflow-treemap-canvas" });
  const tip = el("div", {
    class: "card cf-tip",
    style: { position: "absolute", pointerEvents: "none", display: "none", zIndex: "20" }
  });
  const quadArea = el("div", { class: "cf-view" }, [quadCanvas, tip]);
  const treeArea = el("div", { class: "cf-view" }, [treeCanvas, tip]);
  const divergenceHost = el("div", { class: "cf-table" });
  const tableHost = el("div", { class: "cf-table" });
  const viewHost = el("div", { class: "ra-host" }, [quadArea, treeArea, divergenceHost, tableHost]);
  function syncViews() {
    quadArea.style.display = view === "quadrant" ? "" : "none";
    treeArea.style.display = view === "treemap" ? "" : "none";
    divergenceHost.style.display = view === "divergence" ? "" : "none";
    tableHost.style.display = view === "table" ? "" : "none";
    tip.style.display = "none";
  }
  async function load() {
    try {
      boards = await api.getBoards(boardType);
      metrics = computeFlowMetrics(boards);
      selected = -1;
      renderThermometer();
      draw();
    } catch (e) {
      console.error("[capitalFlow] \u677F\u5757\u8D44\u91D1\u6570\u636E\u52A0\u8F7D\u5931\u8D25", e);
      toast("\u8D44\u91D1\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", "warn");
      tableHost.replaceChildren(el("div", { class: "empty" }, ["\u8D44\u91D1\u6570\u636E\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5"]));
    }
  }
  function renderThermometer() {
    const t = marketTemperature(metrics);
    const aggregated = metrics.some((m) => m.source === "sina-aggregated");
    const note = aggregated ? "\u8D44\u91D1\u53E3\u5F84\uFF1A\u4E1C\u8D22\u4E3B\u901A\u9053\u6682\u4E0D\u53EF\u7528\uFF0C\u53D6\u81EA\u65B0\u6D6A\u8D44\u91D1\u6D41\u6309\u6210\u4EA4\u989D\u524D 20 \u5927\u6210\u5206\u80A1\u805A\u5408\uFF08\u504F\u4FDD\u5B88\uFF09" : "\u8D44\u91D1\u53E3\u5F84\uFF1A\u4E1C\u8D22\u4E3B\u529B\u51C0\u6D41\u5165\u539F\u503C\uFF08f62\uFF09";
    const barColor = t.score >= 55 ? QUAD_COLORS.strongIn : t.score >= 40 ? QUAD_COLORS.strongOut : QUAD_COLORS.weakOut;
    thermometer.replaceChildren(
      el("div", { class: "cf-thermo__main" }, [
        el("div", { class: "cf-thermo__score num", style: { color: barColor } }, [String(t.score)]),
        el("div", {}, [
          el("div", { class: "cf-thermo__label", style: { color: barColor } }, [t.label]),
          el("div", { class: "page__sub" }, [
            `${t.inflowCount}/${t.validCount} \u4E2A\u677F\u5757\u51C0\u6D41\u5165 \xB7 \u5E73\u5747\u51C0\u6D41\u5165\u7387 ${t.avgRate >= 0 ? "+" : ""}${t.avgRate}%`
          ])
        ])
      ]),
      el("div", { class: "cf-thermo__bar" }, [
        el("i", { style: { width: `${t.score}%`, background: barColor } })
      ]),
      el("div", { class: "page__sub", style: { marginTop: "4px" } }, [note])
    );
  }
  function draw() {
    syncViews();
    if (!metrics.length) return;
    if (view === "quadrant") renderQuadrant();
    else if (view === "treemap") renderTreemap();
    else if (view === "divergence") renderDivergence();
    else renderTable();
  }
  function renderQuadrant() {
    const rect = quadArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    quadCanvas.width = Math.round(w * dpr);
    quadCanvas.height = Math.round(h * dpr);
    quadCanvas.style.width = `${w}px`;
    quadCanvas.style.height = `${h}px`;
    const ctx = quadCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);
    const valid = metrics.filter((m) => m.netRate !== null);
    if (!valid.length) {
      ctx.fillStyle = T.textSub;
      ctx.font = '13px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u677F\u5757\u8D44\u91D1\u6570\u636E\uFF0C\u65E0\u6CD5\u7ED8\u5236\u56DB\u8C61\u9650", 20, 28);
      return;
    }
    const maxPct = Math.max(1, ...valid.map((m) => Math.abs(m.pct))) * 1.1;
    const maxRate = Math.max(0.1, ...valid.map((m) => Math.abs(m.netRate ?? 0))) * 1.1;
    const plotW = w - QUAD_PAD * 2;
    const plotH = h - QUAD_PAD * 2;
    const cx = QUAD_PAD + plotW / 2;
    const cy = QUAD_PAD + plotH / 2;
    const px = (pct2) => cx + pct2 / maxPct * (plotW / 2);
    const py = (rate) => cy - rate / maxRate * (plotH / 2);
    const quads = [
      { q: "strongIn", x: cx + 8, y: QUAD_PAD + 14, label: "\u987A\u52BF\u62A2\u7B79 \xB7 \u6DA8\u4E14\u6D41\u5165" },
      { q: "weakIn", x: QUAD_PAD + 8, y: QUAD_PAD + 14, label: "\u9006\u52BF\u5438\u7B79 \xB7 \u8DCC\u4F46\u6D41\u5165" },
      { q: "strongOut", x: cx + 8, y: h - QUAD_PAD + 16, label: "\u9AD8\u4F4D\u6D3E\u53D1 \xB7 \u6DA8\u4F46\u6D41\u51FA" },
      { q: "weakOut", x: QUAD_PAD + 8, y: h - QUAD_PAD + 16, label: "\u5F31\u52BF\u6740\u8DCC \xB7 \u8DCC\u4E14\u6D41\u51FA" }
    ];
    for (const q of quads) {
      ctx.fillStyle = withAlpha(QUAD_COLORS[q.q], 0.05);
      ctx.fillRect(
        q.q === "strongIn" || q.q === "strongOut" ? cx : QUAD_PAD,
        q.q === "strongIn" || q.q === "weakIn" ? QUAD_PAD : cy,
        plotW / 2,
        plotH / 2
      );
      ctx.fillStyle = withAlpha(QUAD_COLORS[q.q], 0.75);
      ctx.font = '12px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(q.label, q.x, q.y);
    }
    ctx.strokeStyle = T.axis;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, QUAD_PAD);
    ctx.lineTo(cx, h - QUAD_PAD);
    ctx.moveTo(QUAD_PAD, cy);
    ctx.lineTo(w - QUAD_PAD, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = T.textSub;
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillText(`\u6DA8\u8DCC 0%`, cx + 4, cy - 4);
    ctx.fillText(`\u8D44\u91D1 0%`, QUAD_PAD + 2, cy - 4);
    ctx.fillText(`\xB1${maxPct.toFixed(1)}%`, w - QUAD_PAD - 44, cy + 14);
    ctx.fillText(`\xB1${maxRate.toFixed(2)}%`, cx + 4, QUAD_PAD + 10);
    const logMin = Math.log(Math.max(1, Math.min(...valid.map((m) => m.amount))));
    const logMax = Math.log(Math.max(2, Math.max(...valid.map((m) => m.amount))));
    valid.forEach((m) => {
      const x = px(m.pct);
      const y = py(m.netRate ?? 0);
      const ratio = (Math.log(Math.max(1, m.amount)) - logMin) / Math.max(1e-6, logMax - logMin);
      const r = BUBBLE_MIN + ratio * (BUBBLE_MAX - BUBBLE_MIN);
      const dim = selected >= 0 && selected !== metrics.indexOf(m);
      const color = m.quadrant ? QUAD_COLORS[m.quadrant] : T.primary;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, dim ? 0.15 : 0.7);
      ctx.fill();
      if (selected === metrics.indexOf(m)) {
        ctx.strokeStyle = T.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!dim && (r >= 10 || selected === metrics.indexOf(m))) {
        ctx.fillStyle = T.text;
        ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(m.name, x + r + 2, y + 3);
      }
    });
  }
  function hitQuadrant(e) {
    const rect = quadCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const valid = metrics.filter((m) => m.netRate !== null);
    if (!valid.length) return -1;
    const maxPct = Math.max(1, ...valid.map((m) => Math.abs(m.pct))) * 1.1;
    const maxRate = Math.max(0.1, ...valid.map((m) => Math.abs(m.netRate ?? 0))) * 1.1;
    const plotW = rect.width - QUAD_PAD * 2;
    const plotH = rect.height - QUAD_PAD * 2;
    const cx = QUAD_PAD + plotW / 2;
    const cy = QUAD_PAD + plotH / 2;
    let best = -1;
    let bestD = BUBBLE_MAX + 2;
    for (const m of valid) {
      const mx = cx + m.pct / maxPct * (plotW / 2);
      const my = cy - (m.netRate ?? 0) / maxRate * (plotH / 2);
      const d = Math.hypot(mx - x, my - y);
      if (d < bestD) {
        bestD = d;
        best = metrics.indexOf(m);
      }
    }
    return best;
  }
  function showTip(m, e) {
    tip.replaceChildren(
      el("div", {}, [m.name]),
      el("div", { class: "page__sub" }, [
        `\u6DA8\u8DCC ${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(2)}% \xB7 \u51C0\u6D41\u5165\u7387 ${m.netRate !== null ? `${m.netRate >= 0 ? "+" : ""}${m.netRate.toFixed(2)}%` : "\u2014"}`
      ]),
      el("div", { class: "page__sub num" }, [
        `\u51C0\u989D ${fmtAmount3(m.mainNetInflow)} \xB7 \u6210\u4EA4\u989D ${fmtAmount3(m.amount)}`
      ]),
      el("div", { class: "page__sub" }, [
        m.quadrant ? FLOW_QUADRANT_LABEL[m.quadrant] : "\u8D44\u91D1\u6570\u636E\u4E0D\u53EF\u7528"
      ])
    );
    tip.style.display = "";
    tip.style.left = `${e.offsetX + 12}px`;
    tip.style.top = `${e.offsetY + 12}px`;
  }
  quadCanvas.addEventListener("mousemove", (e) => {
    if (view !== "quadrant") return;
    const idx = hitQuadrant(e);
    if (idx < 0) {
      tip.style.display = "none";
      return;
    }
    showTip(metrics[idx], e);
  });
  quadCanvas.addEventListener("mouseleave", () => {
    tip.style.display = "none";
  });
  quadCanvas.addEventListener("click", (e) => {
    const idx = hitQuadrant(e);
    selected = selected === idx ? -1 : idx;
    renderQuadrant();
  });
  function renderTreemap() {
    const rect = treeArea.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(260, rect.height || 520);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    treeCanvas.width = Math.round(w * dpr);
    treeCanvas.height = Math.round(h * dpr);
    treeCanvas.style.width = `${w}px`;
    treeCanvas.style.height = `${h}px`;
    const ctx = treeCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const T = palette();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = T.canvasBg;
    ctx.fillRect(0, 0, w, h);
    const items = metrics.filter((m) => m.amount > 0).map((m) => ({
      code: m.code,
      name: m.name,
      value: m.amount,
      pct: m.pct,
      group: m.code,
      groupName: m.name
    }));
    const rects = squarify(items, { x: 0, y: 0, w, h });
    const maxRate = Math.max(0.1, ...metrics.map((m) => Math.abs(m.netRate ?? 0)));
    for (const r of rects) {
      const m = metrics.find((x) => x.code === r.item.code);
      if (!m) continue;
      const rate = m.netRate;
      const color = rate === null ? T.textSub : rate >= 0 ? T.up : T.down;
      const alpha = rate === null ? 0.1 : Math.min(0.85, 0.12 + Math.abs(rate) / maxRate * 0.7);
      ctx.fillStyle = withAlpha(color, alpha);
      ctx.fillRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      if (r.w > 44 && r.h > 24) {
        ctx.fillStyle = T.text;
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.fillText(m.name, r.x + 5, r.y + 16);
        ctx.fillStyle = withAlpha(T.text, 0.8);
        ctx.font = "10px ui-monospace, monospace";
        ctx.fillText(
          rate === null ? "\u2014" : `${rate >= 0 ? "+" : ""}${rate.toFixed(2)}%`,
          r.x + 5,
          r.y + 30
        );
      }
    }
  }
  function tableRows(rows) {
    return rows.map(
      (m) => el("div", { class: "ra-tr" }, [
        el("span", { class: "ra-name" }, [m.name]),
        el("span", { class: `num ${m.pct >= 0 ? "up" : "down"}` }, [`${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(2)}%`]),
        el("span", { class: `num ${(m.mainNetInflow ?? 0) >= 0 ? "up" : "down"}` }, [fmtAmount3(m.mainNetInflow)]),
        el("span", { class: "num" }, [`${m.netRate !== null ? `${m.netRate >= 0 ? "+" : ""}${m.netRate.toFixed(2)}%` : "\u2014"}`]),
        el("span", { class: "num" }, [m.strength.toFixed(0)]),
        el("span", { class: "num" }, [m.divergence.toFixed(2)]),
        el("span", { class: "ra-tag", style: { color: m.quadrant ? QUAD_COLORS[m.quadrant] : void 0 } }, [
          m.quadrant ? FLOW_QUADRANT_LABEL[m.quadrant] : "\u2014"
        ])
      ])
    );
  }
  function renderDivergence() {
    const rows = findDivergences(metrics, DIVERGENCE_LIMIT);
    divergenceHost.replaceChildren(
      el("div", { class: "cf-warn" }, ["\u5355\u65E5\u5F02\u52A8\u4E0D\u7B49\u4E8E\u4E70\u5356\u4FE1\u53F7\uFF1A\u9700\u7ED3\u5408\u5F53\u65E5/5\u65E5/20\u65E5\u4E09\u4E2A\u5468\u671F\u540C\u5411\u624D\u53EB\u6301\u7EED"]),
      el("div", { class: "ra-tr ra-tr--head" }, [
        el("span", {}, ["\u677F\u5757"]),
        el("span", {}, ["\u6DA8\u8DCC"]),
        el("span", {}, ["\u4E3B\u529B\u51C0\u989D"]),
        el("span", {}, ["\u51C0\u6D41\u5165\u7387"]),
        el("span", {}, ["\u5F3A\u5EA6"]),
        el("span", {}, ["\u80CC\u79BB\u5206"]),
        el("span", {}, ["\u8C61\u9650"])
      ]),
      ...tableRows(rows)
    );
  }
  function renderTable() {
    const rows = metrics.filter((m) => m.mainNetInflow !== null).sort((a, b) => (b.mainNetInflow ?? 0) - (a.mainNetInflow ?? 0));
    tableHost.replaceChildren(
      el("div", { class: "ra-tr ra-tr--head" }, [
        el("span", {}, ["\u677F\u5757"]),
        el("span", {}, ["\u6DA8\u8DCC"]),
        el("span", {}, ["\u4E3B\u529B\u51C0\u989D"]),
        el("span", {}, ["\u51C0\u6D41\u5165\u7387"]),
        el("span", {}, ["\u5F3A\u5EA6"]),
        el("span", {}, ["\u80CC\u79BB\u5206"]),
        el("span", {}, ["\u8C61\u9650"])
      ]),
      ...tableRows(rows)
    );
  }
  function palette() {
    return themeOf(store.get().settings.theme);
  }
  function fmtAmount3(v) {
    if (v === null || !Number.isFinite(v)) return "\u2014";
    const a = Math.abs(v);
    if (a >= 1e8) return `${(v / 1e8).toFixed(2)}\u4EBF`;
    if (a >= 1e4) return `${(v / 1e4).toFixed(2)}\u4E07`;
    return v.toFixed(0);
  }
  const root2 = el("div", {
    style: { position: "absolute", inset: "0", display: "flex", flexDirection: "column" }
  }, [
    el("div", {
      style: { padding: "8px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface-solid)" }
    }, [
      el("div", { class: "row" }, [
        el("b", {}, ["\u8D44\u91D1\u6D41\u5411\u5206\u6790"]),
        el("span", { class: "page__sub" }, ["\u56DB\u8C61\u9650\u8BCA\u65AD \xB7 \u8D44\u91D1\u70ED\u529B \xB7 \u80CC\u79BB\u5F02\u52A8"]),
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub" }, ["\u89C6\u56FE"]),
        segView,
        el("span", { class: "page__sub" }, ["\u8303\u56F4"]),
        segType,
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    thermometer,
    viewHost
  ]);
  host.style.position = "relative";
  host.style.height = "100%";
  host.append(root2);
  syncSegs();
  await load();
  const onResize = () => draw();
  window.addEventListener("resize", onResize);
  timer = window.setInterval(() => void load(), POLL_INTERVAL);
  return () => {
    if (timer) window.clearInterval(timer);
    window.removeEventListener("resize", onResize);
  };
}
var VIEW_MODES3, BOARD_TYPES, QUAD_COLORS, QUAD_PAD, BUBBLE_MIN, BUBBLE_MAX, DIVERGENCE_LIMIT, POLL_INTERVAL;
var init_capitalFlowPage = __esm({
  "src/pages/capitalFlowPage.ts"() {
    "use strict";
    init_api();
    init_store();
    init_theme();
    init_heatmap();
    init_capitalFlow();
    VIEW_MODES3 = [
      { id: "quadrant", name: "\u56DB\u8C61\u9650", desc: "x=\u6DA8\u8DCC\u5E45\u3001y=\u4E3B\u529B\u51C0\u6D41\u5165\u7387\uFF1B\u4E00\u773C\u8BC6\u522B\u62A2\u7B79/\u5438\u7B79/\u6D3E\u53D1/\u6740\u8DCC" },
      { id: "treemap", name: "\u8D44\u91D1\u70ED\u529B", desc: "\u9762\u79EF=\u6210\u4EA4\u989D\u3001\u989C\u8272=\u4E3B\u529B\u51C0\u6D41\u5165\u7387\uFF1B\u7EA2=\u5438\u91D1\uFF0C\u7EFF=\u5931\u8840" },
      { id: "divergence", name: "\u80CC\u79BB\u699C", desc: "\u6DA8\u8DCC\u6392\u540D\u4E0E\u8D44\u91D1\u6392\u540D\u5DEE\u5F02\u6700\u5927\u7684\u677F\u5757\uFF1B\u4EC5\u4EE3\u8868\u5355\u65E5\u5F02\u52A8" },
      { id: "table", name: "\u660E\u7EC6\u8868", desc: "\u5168\u90E8\u6709\u8D44\u91D1\u6570\u636E\u7684\u677F\u5757\uFF0C\u6309\u4E3B\u529B\u51C0\u989D\u6392\u5E8F" }
    ];
    BOARD_TYPES = [
      { id: "industry", name: "\u884C\u4E1A" },
      { id: "concept", name: "\u6982\u5FF5" }
    ];
    QUAD_COLORS = {
      strongIn: "#F23645",
      weakIn: "#089981",
      strongOut: "#F0A020",
      weakOut: "#5F92FF"
    };
    QUAD_PAD = 56;
    BUBBLE_MIN = 4;
    BUBBLE_MAX = 18;
    DIVERGENCE_LIMIT = 15;
    POLL_INTERVAL = 6e4;
  }
});

// src/pages/rhythm.ts
var rhythm_exports = {};
__export(rhythm_exports, {
  render: () => render13
});
async function render13(host) {
  const body = el("div");
  let ladderSort = { key: "", dir: "desc" };
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const r = await api.getMarketRhythm();
      const stat = (k, v, cls = "") => el("div", { class: "stat" }, [
        el("div", { class: "stat__k" }, [k]),
        el("div", { class: `stat__v num ${cls}` }, [v])
      ]);
      const n = (v, suffix = "") => v === null || v === void 0 || !Number.isFinite(v) ? "\u2014" : `${Number(v).toFixed(1)}${suffix}`;
      const ladderHost = el("div");
      const paintLadder = () => {
        ladderHost.replaceChildren(
          el("div", { class: "tbl-wrap" }, [
            el("table", { class: "tbl" }, [
              sortableThead(LADDER_COLUMNS, ladderSort, (next) => {
                ladderSort = next;
                paintLadder();
              }),
              el("tbody", {}, sortRows(r.limitUpLeaders, ladderSort).map(
                (q) => el("tr", {
                  // 个股行双击打开详情（K线 + 分时），与行情表交互一致
                  ondblclick: () => openStock(q.secid),
                  title: "\u53CC\u51FB\u67E5\u770B\u4E2A\u80A1 K \u7EBF\u4E0E\u5206\u65F6",
                  style: { cursor: "pointer" }
                }, [
                  el("td", {}, [q.name]),
                  el("td", { class: "num up" }, [String(q._consecutive ?? 1)]),
                  el("td", { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
                  el("td", { class: "num" }, [fmtAmount(q.amount)]),
                  el("td", {}, [q.industry ?? "\u2014"])
                ])
              ))
            ])
          ])
        );
      };
      body.replaceChildren(
        el("div", { class: "grid grid--4", style: { marginBottom: "12px" } }, [
          stat("\u6DA8\u505C\u5BB6\u6570", fmtOrDash(r.limitUp, 0), "up"),
          stat("\u8DCC\u505C\u5BB6\u6570", fmtOrDash(r.limitDown, 0), "down"),
          stat("\u70B8\u677F\u5BB6\u6570", fmtOrDash(r.brokenLimit, 0)),
          stat("\u6700\u9AD8\u8FDE\u677F", fmtOrDash(r.maxConsecutive, 0), "up"),
          stat("\u8D5A\u94B1\u6548\u5E94", n(r.moneyEffect, "%"), r.moneyEffect !== null && r.moneyEffect >= 50 ? "up" : "down"),
          stat("\u5C01\u677F\u7387", n(r.sealRate, "%")),
          stat("\u4E0A\u6DA8\u5BB6\u6570", fmtOrDash(r.advancers, 0), "up"),
          stat("\u4E0B\u8DCC\u5BB6\u6570", fmtOrDash(r.decliners, 0), "down")
        ]),
        el("div", { class: "grid grid--2" }, [
          el("div", { class: "card" }, [
            el("div", { class: "card__title" }, ["\u6DA8\u505C\u68AF\u961F"]),
            ladderHost
          ]),
          el("div", { class: "card" }, [
            el("div", { class: "card__title" }, ["\u70ED\u95E8\u884C\u4E1A"]),
            el(
              "div",
              { class: "col" },
              r.hotIndustries.length ? r.hotIndustries.map(
                (h) => el("div", { class: "row", style: { justifyContent: "space-between" } }, [
                  el("span", {}, [h.name]),
                  el("span", { class: "row" }, [
                    el("span", { class: "tag" }, [`${h.limitUp} \u53EA\u6DA8\u505C`]),
                    el("span", { class: `num ${pctClass(h.pct)}` }, [fmtPct(h.pct)])
                  ])
                ])
              ) : [el("div", { class: "empty" }, ["\u6682\u65E0\u6570\u636E"])]
            )
          ])
        ])
      );
      paintLadder();
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u8282\u594F"]),
      el("span", { class: "page__sub" }, ["\u5E02\u573A\u60C5\u7EEA\u6E29\u5EA6\uFF1A\u6DA8\u505C\u68AF\u961F\u3001\u8D5A\u94B1\u6548\u5E94\u4E0E\u5C01\u677F\u7387"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  return startPolling(() => void load(), 6e4, "rhythm");
}
var LADDER_COLUMNS;
var init_rhythm = __esm({
  "src/pages/rhythm.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_polling();
    init_tableSort();
    init_sortableTable();
    init_table();
    LADDER_COLUMNS = [
      { key: "name", label: "\u540D\u79F0", dir: "asc" },
      { key: "_consecutive", label: "\u8FDE\u677F", dir: "desc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "amount", label: "\u5C01\u5355\u8D44\u91D1", dir: "desc" },
      { key: "industry", label: "\u6240\u5C5E\u884C\u4E1A", dir: "asc" }
    ];
  }
});

// src/pages/dragon.ts
var dragon_exports = {};
__export(dragon_exports, {
  render: () => render14
});
async function render14(host) {
  const body = el("div");
  let dragonSort = { ...DEFAULT_SORT };
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const rows = await api.getDragonTiger();
      const host2 = el("div");
      const paint = () => {
        const tbody = el("tbody");
        for (const r of sortRows(rows, dragonSort)) {
          tbody.append(
            el("tr", {}, [
              el("td", {}, [
                el("div", { class: "tbl__name" }, [
                  el("span", {}, [r.name]),
                  el("span", { class: "tbl__code" }, [r.code])
                ])
              ]),
              el("td", { style: { textAlign: "left", whiteSpace: "normal", maxWidth: "260px" } }, [r.reason || "\u2014"]),
              el("td", { class: "num" }, [fmtAmount(r.buyAmount)]),
              el("td", { class: "num" }, [fmtAmount(r.sellAmount)]),
              el("td", { class: `num ${r.netAmount >= 0 ? "up" : "down"}` }, [fmtAmount(r.netAmount)]),
              // 上游可能缺买入占比/换手率：显示「—」而非 crash（原 toFixed 无兜底）
              el("td", { class: "num" }, [fmtOrDash(r.buyRatio, 2, "%")]),
              el("td", { class: "num" }, [fmtOrDash(r.turnover, 2, "%")]),
              el("td", { class: `num ${pctClass(r.pct)}` }, [fmtPct(r.pct)])
            ])
          );
        }
        host2.replaceChildren(el("div", { class: "tbl-wrap" }, [
          el("table", { class: "tbl" }, [
            sortableThead(DRAGON_COLUMNS, dragonSort, (next) => {
              dragonSort = next;
              paint();
            }),
            tbody
          ])
        ]));
      };
      paint();
      body.replaceChildren(host2);
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u9F99\u864E\u699C"]),
      el("span", { class: "page__sub" }, ["\u6BCF\u65E5\u516C\u5F00\u62AB\u9732\u7684\u5F02\u52A8\u4E2A\u80A1\u4E0E\u5E2D\u4F4D\u4E70\u5356\u60C5\u51B5"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  return startPolling(() => void load(), 12e4, "dragon");
}
var DRAGON_COLUMNS;
var init_dragon = __esm({
  "src/pages/dragon.ts"() {
    "use strict";
    init_api();
    init_store();
    init_polling();
    init_tableSort();
    init_sortableTable();
    init_table();
    DRAGON_COLUMNS = [
      { key: "name", label: "\u540D\u79F0/\u4EE3\u7801", dir: "asc" },
      { key: "reason", label: "\u4E0A\u699C\u539F\u56E0", dir: "asc" },
      { key: "buyAmount", label: "\u4E70\u5165\u989D", dir: "desc" },
      { key: "sellAmount", label: "\u5356\u51FA\u989D", dir: "desc" },
      { key: "netAmount", label: "\u51C0\u4E70\u5165", dir: "desc" },
      { key: "buyRatio", label: "\u4E70\u5165\u5360\u6BD4", dir: "desc" },
      { key: "turnover", label: "\u6362\u624B\u7387", dir: "desc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" }
    ];
  }
});

// src/pages/notes.ts
var notes_exports = {};
__export(notes_exports, {
  render: () => render15
});
function newId() {
  return `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
async function render15(host) {
  const list = el("div", { class: "col" });
  const editor = el("textarea", { class: "textarea", placeholder: "\u8BB0\u5F55\u4F60\u7684\u590D\u76D8\u601D\u8DEF\u3001\u4EA4\u6613\u8BA1\u5212\u4E0E\u7ED3\u8BBA\u2026" });
  const titleInput = el("input", { class: "input", placeholder: "\u6807\u9898" });
  const tagInput = el("input", { class: "input", placeholder: "\u6807\u7B7E\uFF08\u9017\u53F7\u5206\u9694\uFF09" });
  let editingId = null;
  function renderList() {
    const notes = [...store.get().notes].sort((a, b) => b.updatedAt - a.updatedAt);
    list.replaceChildren();
    if (!notes.length) {
      list.append(el("div", { class: "empty" }, ["\u8FD8\u6CA1\u6709\u7B14\u8BB0\uFF0C\u5728\u53F3\u4FA7\u5199\u7B2C\u4E00\u6761\u5427"]));
      return;
    }
    for (const n of notes) {
      list.append(
        el("div", { class: "card", style: { cursor: "pointer" }, onclick: () => loadNote(n.id) }, [
          el("div", { class: "card__title" }, [
            el("span", {}, [n.title || "\u672A\u547D\u540D\u7B14\u8BB0"]),
            el("span", { class: "sp" }, [new Date(n.updatedAt).toLocaleString("zh-CN")])
          ]),
          el("div", { class: "page__sub", style: { whiteSpace: "pre-wrap" } }, [
            (n.content || "").slice(0, 120) + ((n.content || "").length > 120 ? "\u2026" : "")
          ]),
          n.tags.length ? el("div", { class: "row", style: { marginTop: "8px" } }, n.tags.map((t) => el("span", { class: "tag" }, [t]))) : null
        ])
      );
    }
  }
  function loadNote(id) {
    const n = store.get().notes.find((x) => x.id === id);
    if (!n) return;
    editingId = id;
    titleInput.value = n.title;
    editor.value = n.content;
    tagInput.value = n.tags.join(",");
  }
  function resetEditor() {
    editingId = null;
    titleInput.value = "";
    editor.value = "";
    tagInput.value = "";
  }
  async function save() {
    const title = titleInput.value.trim();
    const content = editor.value;
    if (!title && !content) {
      toast("\u8BF7\u586B\u5199\u6807\u9898\u6216\u5185\u5BB9", "warn");
      return;
    }
    const tags = tagInput.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    const notes = [...store.get().notes];
    const idx = notes.findIndex((n) => n.id === editingId);
    if (idx >= 0) {
      notes[idx] = { ...notes[idx], title, content, tags, updatedAt: Date.now() };
    } else {
      notes.unshift({ id: newId(), title, content, tags, createdAt: Date.now(), updatedAt: Date.now() });
    }
    store.set({ notes });
    await store.pushCloud();
    toast("\u5DF2\u4FDD\u5B58", "ok");
    resetEditor();
    renderList();
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u7B14\u8BB0"]),
      el("span", { class: "page__sub" }, ["\u590D\u76D8\u7B14\u8BB0\u4E0E\u7814\u7A76\u8BB0\u5F55\uFF0C\u767B\u5F55\u540E\u81EA\u52A8\u540C\u6B65\u5230\u5168\u90E8\u8BBE\u5907"])
    ]),
    el("div", { class: "grid grid--2" }, [
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u6211\u7684\u7B14\u8BB0", el("span", { class: "sp" }, [`${store.get().notes.length} \u6761`])]),
        list
      ]),
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u7F16\u8F91"]),
        el("div", { class: "col" }, [
          titleInput,
          tagInput,
          editor,
          el("div", { class: "row" }, [
            el("button", { class: "btn btn--primary", onclick: () => void save() }, ["\u4FDD\u5B58"]),
            el("button", { class: "btn", onclick: resetEditor }, ["\u65B0\u5EFA"]),
            el("button", {
              class: "btn btn--danger",
              onclick: () => {
                if (!editingId) return;
                store.set({ notes: store.get().notes.filter((n) => n.id !== editingId) });
                void store.pushCloud();
                resetEditor();
                renderList();
              }
            }, ["\u5220\u9664"])
          ])
        ])
      ])
    ])
  );
  renderList();
  return () => void 0;
}
var init_notes = __esm({
  "src/pages/notes.ts"() {
    "use strict";
    init_store();
  }
});

// src/pages/news.ts
var news_exports = {};
__export(news_exports, {
  render: () => render16
});
async function render16(host) {
  const body = el("div", { class: "col" });
  const input = el("input", {
    class: "input",
    placeholder: "\u8F93\u5165\u80A1\u7968\u4EE3\u7801\u67E5\u770B\u8BE5\u516C\u53F8\u516C\u544A\uFF08\u5982 600519\uFF09",
    style: { width: "220px" }
  });
  async function load(secid) {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const items = await api.getNews(secid, 40);
      body.replaceChildren();
      if (!items.length) {
        body.append(el("div", { class: "empty" }, ["\u6682\u65E0\u8D44\u8BAF"]));
        return;
      }
      for (const it of items) {
        const detail = el("div", {
          class: "page__sub",
          style: { whiteSpace: "normal", marginTop: "6px", display: "none" }
        }, [it.summary || "\u8BE5\u6761\u8D44\u8BAF\u6682\u65E0\u66F4\u591A\u5185\u5BB9"]);
        const card2 = el("div", {
          class: "card",
          style: { padding: "12px", cursor: it.url ? "pointer" : "default" },
          title: it.url ? "\u70B9\u51FB\u6253\u5F00\u539F\u6587" : "\u70B9\u51FB\u5C55\u5F00\u5185\u5BB9",
          onclick: () => {
            if (it.url) {
              window.open(it.url, "_blank", "noopener,noreferrer");
              return;
            }
            detail.style.display = detail.style.display === "none" ? "" : "none";
          }
        }, [
          el("div", { class: "card__title", style: { marginBottom: "6px" } }, [
            el("span", { style: { whiteSpace: "normal" } }, [it.title]),
            el("span", { class: "sp" }, [new Date(it.publishedAt).toLocaleDateString("zh-CN")])
          ]),
          el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [it.summary || it.source]),
          detail
        ]);
        body.append(card2);
      }
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u8D44\u8BAF"]),
      el("span", { class: "page__sub" }, ["\u4E0A\u5E02\u516C\u53F8\u516C\u544A\u4E0E\u516C\u5F00\u5E02\u573A\u8D44\u8BAF"]),
      el("div", { class: "page__tools" }, [
        input,
        el("button", {
          class: "btn btn--sm",
          onclick: () => {
            const code = input.value.trim();
            if (!code) {
              void load();
              return;
            }
            const market = code.startsWith("6") || code.startsWith("9") ? "1" : "0";
            void load(`${market}.${code}`);
          }
        }, ["\u67E5\u8BE2"])
      ])
    ]),
    body
  );
  await load();
  return () => void 0;
}
var init_news = __esm({
  "src/pages/news.ts"() {
    "use strict";
    init_api();
    init_store();
  }
});

// src/pages/research.ts
var research_exports = {};
__export(research_exports, {
  render: () => render17
});
async function render17(host, params = {}) {
  const wantTab = params.tab;
  let tab = wantTab === "graph" || wantTab === "panorama" || wantTab === "leader" || wantTab === "search" ? wantTab : "graph";
  let industry = typeof params.industry === "string" ? params.industry : "";
  let memberSort = { ...DEFAULT_SORT };
  let graphSort = { ...DEFAULT_SORT };
  let leaderSort = { ...DEFAULT_SORT };
  const body = el("div");
  const input = el("input", { class: "input", placeholder: "\u68C0\u7D22\u884C\u4E1A\u3001\u4EA7\u54C1\u3001\u6982\u5FF5\u76F8\u5173\u7814\u62A5\u4E0E\u8D44\u8BAF", style: { width: "320px" } });
  const tabs = el("div", { class: "seg" });
  const TABS3 = [
    { id: "graph", name: "\u884C\u4E1A\u56FE\u8C31" },
    { id: "panorama", name: "\u884C\u4E1A\u5168\u666F" },
    { id: "leader", name: "\u677F\u5757\u9F99\u5934" },
    { id: "search", name: "\u667A\u80FD\u68C0\u7D22" }
  ];
  for (const t of TABS3) {
    tabs.append(
      el("button", {
        class: tab === t.id ? "is-on" : "",
        onclick: () => {
          tab = t.id;
          tabs.querySelectorAll("button").forEach((b) => b.classList.remove("is-on"));
          tabs.querySelector(`button:nth-child(${TABS3.indexOf(t) + 1})`)?.classList.add("is-on");
          void refresh();
        }
      }, [t.name])
    );
  }
  async function refresh() {
    host.classList.remove("page--graph");
    body.className = "";
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      if (tab === "graph") {
        host.classList.add("page--graph");
        body.className = "research__body--graph";
        const graph = await api.getIndustryGraph();
        const byLevel = /* @__PURE__ */ new Map();
        for (const n of graph.nodes) {
          const list = byLevel.get(n.level === 1 ? "\u884C\u4E1A\u677F\u5757" : "\u6982\u5FF5\u677F\u5757") ?? [];
          list.push(n);
          byLevel.set(n.level === 1 ? "\u884C\u4E1A\u677F\u5757" : "\u6982\u5FF5\u677F\u5757", list);
        }
        const groups = [
          { title: "\u884C\u4E1A\u677F\u5757", nodes: byLevel.get("\u884C\u4E1A\u677F\u5757") ?? [] },
          { title: "\u6982\u5FF5\u677F\u5757", nodes: byLevel.get("\u6982\u5FF5\u677F\u5757") ?? [] }
        ];
        const hosts = groups.map(() => el("div", { class: "research__table-host" }));
        const cells = groups.map((g, i) => el("div", { class: "card" }, [
          el("div", { class: "card__title" }, [g.title, el("span", { class: "sp" }, [`${g.nodes.length}`])]),
          hosts[i]
        ]));
        const paintAll = () => {
          groups.forEach((g, i) => {
            const rows = sortRows(g.nodes, graphSort).slice(0, GRAPH_LIMIT);
            hosts[i].replaceChildren(
              el("div", { class: "tbl-wrap" }, [
                el("table", { class: "tbl" }, [
                  sortableThead(GRAPH_COLUMNS, graphSort, (next) => {
                    graphSort = next;
                    paintAll();
                  }),
                  el("tbody", {}, rows.map(
                    (n) => el("tr", {
                      // 点击板块 → 切到「行业全景」并选中该板块，查看详细成分股
                      onclick: () => {
                        industry = n.name;
                        tab = "panorama";
                        tabs.querySelectorAll("button").forEach((b) => b.classList.remove("is-on"));
                        tabs.querySelector("button:nth-child(2)")?.classList.add("is-on");
                        void refresh();
                      },
                      title: "\u70B9\u51FB\u67E5\u770B\u6210\u5206\u80A1",
                      style: { cursor: "pointer" }
                    }, [
                      el("td", {}, [n.name]),
                      el("td", { class: `num ${pctClass(n.pct)}` }, [fmtPct(n.pct)]),
                      el("td", { class: "num" }, [fmtAmount(n.amount)]),
                      el("td", { class: "num" }, [String(n.count)]),
                      el("td", {}, [`${n.leader} ${fmtPct(n.leaderPct)}`])
                    ])
                  ))
                ])
              ])
            );
          });
        };
        body.replaceChildren(el("div", { class: "grid grid--2" }, cells));
        paintAll();
        return;
      }
      if (tab === "panorama") {
        let paintMemberTable2 = function() {
          try {
            const rows = sortMembers(p.members, memberSort).slice(0, MEMBER_LIMIT);
            const thead = sortableThead(MEMBER_COLUMNS, memberSort, (next) => {
              memberSort = next;
              paintMemberTable2();
            });
            const tbody = el("tbody", {}, rows.map(
              (m) => el("tr", {
                // 成分股双击打开个股详情（K线 + 分时），并带上树形返回路径：
                // 「投研」回行业图谱、「行业名」回行业全景并恢复本次选中行业
                ondblclick: () => openStock(m.secid, [
                  { label: "\u6295\u7814", pageId: "research", params: { tab: "graph" } },
                  { label: industry || "\u884C\u4E1A\u5168\u666F", pageId: "research", params: { tab: "panorama", industry } },
                  { label: m.name }
                ]),
                title: "\u53CC\u51FB\u67E5\u770B\u4E2A\u80A1\u8BE6\u60C5\uFF08\u53EF\u6CBF\u9876\u90E8\u8DEF\u5F84\u8FD4\u56DE\u672C\u884C\u4E1A\uFF09",
                style: { cursor: "pointer" }
              }, [
                el("td", {}, [`${m.name} `, el("span", { class: "tbl__code" }, [m.code])]),
                el("td", { class: "num" }, [m.price.toFixed(2)]),
                el("td", { class: `num ${pctClass(m.pct)}` }, [fmtPct(m.pct)]),
                el("td", { class: "num" }, [fmtAmount(m.amount)])
              ])
            ));
            tableHost.replaceChildren(el("div", { class: "tbl-wrap" }, [el("table", { class: "tbl" }, [thead, tbody])]));
          } catch (e) {
            tableHost.replaceChildren(el("div", { class: "empty" }, ["\u8868\u683C\u6392\u5E8F\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u91CD\u8BD5"]));
            console.error("[research] \u6210\u5206\u80A1\u8868\u6392\u5E8F\u5F02\u5E38", e);
          }
        };
        var paintMemberTable = paintMemberTable2;
        const boards = await api.getBoards("industry");
        const sel = el("select", { class: "select", "aria-label": "\u9009\u62E9\u884C\u4E1A" }, boards.map((b) => el("option", { value: b.name }, [b.name])));
        sel.addEventListener("change", () => {
          industry = sel.value;
          void refresh();
        });
        if (!industry) industry = boards[0]?.name ?? "";
        sel.value = industry;
        const p = await api.getIndustryPanorama(industry);
        const tableHost = el("div");
        body.replaceChildren(
          el("div", { class: "row", style: { marginBottom: "10px" } }, [el("span", { class: "page__sub" }, ["\u9009\u62E9\u884C\u4E1A"]), sel]),
          el("div", { class: "card", style: { marginBottom: "12px" } }, [el("div", { class: "page__sub" }, [p.summary])]),
          el("div", { class: "card", style: { marginBottom: "12px" } }, [
            el("div", { class: "card__title" }, ["\u4EA7\u4E1A\u94FE\u5206\u5E03"]),
            el("div", { class: "row" }, p.chain.map((c) => el("span", { class: "tag" }, [`${c.stage} \xB7 ${c.name} ${fmtPct(c.pct)}`])))
          ]),
          tableHost
        );
        paintMemberTable2();
        return;
      }
      if (tab === "leader") {
        const boards = await api.getBoards("industry");
        const top = [...boards].sort((a, b) => b.pct - a.pct).slice(0, LEADER_LIMIT);
        const host2 = el("div");
        const paint = () => {
          host2.replaceChildren(
            el("div", { class: "tbl-wrap" }, [
              el("table", { class: "tbl" }, [
                sortableThead(LEADER_COLUMNS, leaderSort, (next) => {
                  leaderSort = next;
                  paint();
                }),
                el("tbody", {}, sortRows(top, leaderSort).map(
                  (b) => el("tr", {}, [
                    el("td", {}, [b.name]),
                    el("td", { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el("td", {}, [b.leaderName]),
                    el("td", { class: `num ${pctClass(b.leaderPct)}` }, [fmtPct(b.leaderPct)]),
                    el("td", { class: `num ${(b.mainNetInflow ?? 0) >= 0 ? "up" : "down"}` }, [
                      b.mainNetInflow === null || b.mainNetInflow === void 0 ? "\u2014" : fmtAmount(b.mainNetInflow)
                    ])
                  ])
                ))
              ])
            ])
          );
        };
        body.replaceChildren(host2);
        paint();
        return;
      }
      const q = input.value.trim();
      if (!q) {
        body.replaceChildren(el("div", { class: "empty" }, ["\u8F93\u5165\u5173\u952E\u8BCD\u540E\u6309\u300C\u68C0\u7D22\u300D\uFF0C\u4F8B\u5982\u300C\u767D\u9152 \u63D0\u4EF7\u300D\u300C\u50A8\u80FD \u653F\u7B56\u300D"]));
        return;
      }
      const docs = await api.researchSearch(q, 20);
      body.replaceChildren(
        el(
          "div",
          { class: "col" },
          docs.length ? docs.map(
            (d) => el("div", { class: "card" }, [
              el("div", { class: "card__title" }, [
                el("span", { style: { whiteSpace: "normal" } }, [d.title]),
                el("span", { class: "sp" }, [`${d.source} \xB7 ${new Date(d.publishedAt).toLocaleDateString("zh-CN")}`])
              ]),
              el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [d.snippet])
            ])
          ) : [el("div", { class: "empty" }, ["\u6CA1\u6709\u68C0\u7D22\u5230\u76F8\u5173\u5185\u5BB9"])]
        )
      );
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u6295\u7814"]),
      el("span", { class: "page__sub" }, ["\u884C\u4E1A\u7ED3\u6784\u3001\u4EA7\u4E1A\u94FE\u4E0E\u516C\u5F00\u4FE1\u606F\u68C0\u7D22"]),
      el("div", { class: "page__tools" }, [
        input,
        el("button", { class: "btn btn--sm btn--primary", onclick: () => void refresh() }, ["\u68C0\u7D22"]),
        tabs
      ])
    ]),
    body
  );
  await refresh();
  return () => host.classList.remove("page--graph");
}
var MEMBER_LIMIT, MEMBER_COLUMNS, GRAPH_COLUMNS, LEADER_COLUMNS, GRAPH_LIMIT, LEADER_LIMIT;
var init_research = __esm({
  "src/pages/research.ts"() {
    "use strict";
    init_api();
    init_store();
    init_nav();
    init_tableSort();
    init_sortableTable();
    init_table();
    MEMBER_LIMIT = 60;
    MEMBER_COLUMNS = [
      { key: "name", label: "\u540D\u79F0", dir: "asc" },
      { key: "price", label: "\u6700\u65B0\u4EF7", dir: "desc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "amount", label: "\u6210\u4EA4\u989D", dir: "desc" }
    ];
    GRAPH_COLUMNS = [
      { key: "name", label: "\u540D\u79F0", dir: "asc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "amount", label: "\u6210\u4EA4\u989D", dir: "desc" },
      { key: "count", label: "\u6210\u5206\u6570", dir: "desc" },
      { key: "leader", label: "\u9886\u6DA8\u80A1", dir: "asc" }
    ];
    LEADER_COLUMNS = [
      { key: "name", label: "\u884C\u4E1A", dir: "asc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "leaderName", label: "\u9886\u6DA8\u80A1", dir: "asc" },
      { key: "leaderPct", label: "\u9886\u6DA8\u5E45", dir: "desc" },
      { key: "mainNetInflow", label: "\u4E3B\u529B\u51C0\u6D41\u5165", dir: "desc" }
    ];
    GRAPH_LIMIT = 2e3;
    LEADER_LIMIT = 20;
  }
});

// src/market/style.ts
function styleColor(s, i, theme = "dark") {
  if (s.color) return s.color;
  const palette = themeOf(theme).series;
  return palette[i % palette.length];
}
function synthBar(t, close2, prevClose) {
  return {
    t,
    open: prevClose,
    high: Math.max(prevClose, close2),
    low: Math.min(prevClose, close2),
    close: close2,
    volume: 0,
    amount: 0,
    pct: prevClose > 0 ? (close2 / prevClose - 1) * 100 : 0,
    turnover: 0
  };
}
function lastFinite(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (isFinite(arr[i])) return arr[i];
  }
  return NaN;
}
function computeMarketStyle(series, benchmarkBars) {
  const usable = (series || []).filter((s) => s && s.bars && s.bars.length > 0);
  if (!usable.length) return { styles: [], benchmark: [] };
  const tsSet = /* @__PURE__ */ new Set();
  for (const s of usable) {
    for (const b of s.bars) {
      if (b && isFinite(b.t)) tsSet.add(b.t);
    }
  }
  const timeline = Array.from(tsSet).sort((a, b) => a - b);
  const curves = /* @__PURE__ */ new Map();
  for (const s of usable) {
    const base = s.bars[0].close;
    const m = /* @__PURE__ */ new Map();
    if (isFinite(base) && base > 0) {
      for (const b of s.bars) {
        if (b && isFinite(b.close) && b.close > 0) m.set(b.t, b.close / base);
      }
    }
    curves.set(s.code, m);
  }
  const bench = (benchmarkBars || []).filter((b) => b && isFinite(b.close) && b.close > 0);
  const baseLevel = bench.length ? bench[0].close : 1;
  const benchmark = [];
  for (const t of timeline) {
    let sum = 0;
    let n = 0;
    for (const s of usable) {
      const curve = curves.get(s.code);
      if (!curve) continue;
      const v = curve.get(t);
      if (v === void 0 || !isFinite(v)) continue;
      sum += v;
      n++;
    }
    if (n > 0) benchmark.push({ t, value: baseLevel * (sum / n) });
  }
  const benchBars = benchmark.map(
    (p, i) => synthBar(p.t, p.value, i > 0 ? benchmark[i - 1].value : p.value)
  );
  const raw = usable.map((s) => {
    const { r, m } = computeRsFromPrices(s.bars, benchBars);
    const t = s.bars.map((b) => b.t);
    return { code: s.code, name: s.name, rs: r, mom: m, t };
  });
  const aligned = alignRrgAxes(raw.map((s) => ({ code: s.code, name: s.name, r: s.rs, m: s.mom })));
  const styles = raw.map((s, i) => {
    const rs = aligned[i]?.r ?? s.rs;
    const mom = aligned[i]?.m ?? s.mom;
    const lastR = lastFinite(rs);
    const lastM = lastFinite(mom);
    return {
      ...s,
      rs,
      mom,
      quad: rrgQuadrant(isFinite(lastR) ? lastR : 100, isFinite(lastM) ? lastM : 100)
    };
  });
  return { styles, benchmark };
}
var init_style = __esm({
  "src/market/style.ts"() {
    "use strict";
    init_rrg();
    init_rrg();
    init_theme();
  }
});

// src/pages/style.ts
var style_exports = {};
__export(style_exports, {
  render: () => render18
});
function cnDayStr(t) {
  const d = new Date(t + 8 * 36e5);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function cnMD(t) {
  return cnDayStr(t).slice(5);
}
function buildModel(series) {
  const timeline = Array.from(new Set(series.flatMap((s) => s.t))).filter((t) => isFinite(t)).sort((a, b) => a - b);
  const values = series.map((s) => {
    const m = /* @__PURE__ */ new Map();
    s.t.forEach((t, i) => m.set(t, s.rs[i]));
    return m;
  });
  return { series, timeline, values };
}
async function render18(host) {
  const body = el("div");
  let cleanup = null;
  const theme = store.get().settings.theme;
  const T = themeOf(theme);
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const settled = await Promise.allSettled(
        STYLE_INDEXES.map(async (s) => {
          const k = await api.getKline(s.code, 101, 1, STYLE_BARS);
          return { ...s, bars: k.bars };
        })
      );
      const ok = settled.filter((r) => r.status === "fulfilled").map((r) => r.value).filter((o) => o.bars && o.bars.length > 0);
      if (!ok.length) {
        body.replaceChildren(el("div", { class: "empty" }, ["\u6682\u65E0\u98CE\u683C\u6570\u636E"]));
        return;
      }
      const benchBars = ok.find((o) => o.code === "1.000300")?.bars ?? [];
      const ms = computeMarketStyle(ok, benchBars);
      const styles = ms.styles;
      if (!styles.length) {
        body.replaceChildren(el("div", { class: "empty" }, ["\u6682\u65E0\u98CE\u683C\u6570\u636E"]));
        return;
      }
      const model = buildModel(styles);
      const t0 = model.timeline[0];
      const t1 = model.timeline[model.timeline.length - 1];
      const rangeText = t0 && t1 ? `${cnDayStr(t0)} ~ ${cnDayStr(t1)}\uFF08${model.timeline.length} \u4E2A\u4EA4\u6613\u65E5\uFF09` : "\u2014";
      const canvas = el("canvas", { style: { width: "100%", height: "300px", display: "block" } });
      const card2 = el("div", { class: "card" }, [
        el("div", { class: "card__title" }, [
          "\u98CE\u683C\u76F8\u5BF9\u5F3A\u5F31\u66F2\u7EBF\uFF08\u57FA\u51C6=100\uFF09",
          el("span", { class: "sp" }, [rangeText])
        ]),
        canvas,
        el("div", { class: "legend" }, styles.map(
          (s, si) => el("span", {}, [el("i", { style: { background: styleColor(s, si, theme) } }), s.name])
        ))
      ]);
      const terms = el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u672F\u8BED\u8BF4\u660E"]),
        el(
          "div",
          { class: "stock__kvgrid", style: { gridTemplateColumns: "minmax(0,1fr)" } },
          termRows().map((r) => el("div", { class: "stock__desc" }, [
            el("b", {}, [r.k]),
            el("span", {}, [r.v])
          ]))
        )
      ]);
      body.replaceChildren(card2, terms, el(
        "div",
        { class: "grid grid--2", style: { marginTop: "12px" } },
        styles.map((s) => {
          const lastRs = lastFinite(s.rs);
          const lastMom = lastFinite(s.mom);
          const key = ["leading", "improving", "lagging", "weakening"].includes(s.quad) ? s.quad : "lagging";
          const quadText = QUAD_MEANING[key]?.name ?? s.quad;
          const cls = lastRs >= 100 ? "up" : "down";
          return el("div", { class: "card" }, [
            // s.code 是内部 secid（如 1.000300），界面上展示市场前缀 + 6 位代码
            el("div", { class: "card__title" }, [s.name, el("span", { class: "sp" }, [displayCode(s.code)])]),
            el("div", { class: "grid grid--2" }, [
              el("div", { class: "stat" }, [
                el("div", { class: "stat__k", title: RS_RATIO_HINT }, [`RS-Ratio ${RS_RATIO_CN}`]),
                el("div", { class: `stat__v num ${cls}` }, [lastRs.toFixed(2)])
              ]),
              el("div", { class: "stat" }, [
                el("div", { class: "stat__k", title: RS_MOMENTUM_HINT }, [`RS-Momentum ${RS_MOMENTUM_CN}`]),
                el("div", { class: "stat__v num" }, [lastMom.toFixed(2)])
              ])
            ]),
            el("div", { class: "row", style: { marginTop: "8px" } }, [
              el("span", {
                class: "tag",
                title: `${QUAD_MEANING[key].rule} \u2014\u2014 ${QUAD_MEANING[key].brief}`
              }, [`\u8C61\u9650\uFF1A${quadText}`])
            ])
          ]);
        })
      ));
      requestAnimationFrame(() => {
        const off = mountChart(canvas, model);
        cleanup = () => off();
      });
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  function mountChart(canvas, model) {
    let hover = -1;
    const PAD_L2 = 46;
    const PAD_R2 = 14;
    const PAD_T2 = 12;
    const PAD_B2 = 26;
    function draw() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const plotW = w - PAD_L2 - PAD_R2;
      const plotH = h - PAD_T2 - PAD_B2;
      if (plotW <= 10 || plotH <= 10) return;
      const n = model.timeline.length;
      if (!n) return;
      let lo = 100;
      let hi = 100;
      for (const m of model.values) {
        for (const v of m.values()) {
          if (!isFinite(v)) continue;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      if (hi - lo < 1) hi = lo + 1;
      const pad = (hi - lo) * 0.1;
      const y0 = lo - pad;
      const y1 = hi + pad;
      const x = (i) => n <= 1 ? PAD_L2 + plotW / 2 : PAD_L2 + i / (n - 1) * plotW;
      const y = (v) => PAD_T2 + plotH - (v - y0) / (y1 - y0) * plotH;
      ctx.strokeStyle = T.grid;
      ctx.fillStyle = T.textSub;
      ctx.font = `10px ${T.fontMono}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let g = 0; g <= 4; g++) {
        const v = y0 + (y1 - y0) * g / 4;
        const yy = y(v);
        ctx.beginPath();
        ctx.moveTo(PAD_L2, yy);
        ctx.lineTo(w - PAD_R2, yy);
        ctx.stroke();
        ctx.fillText(v.toFixed(1), PAD_L2 - 6, yy);
      }
      ctx.strokeStyle = T.axis;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD_L2, y(100));
      ctx.lineTo(w - PAD_R2, y(100));
      ctx.stroke();
      ctx.setLineDash([]);
      model.series.forEach((s, si) => {
        const m = model.values[si];
        ctx.strokeStyle = styleColor(s, si, theme);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const v = m.get(model.timeline[i]);
          if (v === void 0 || !isFinite(v)) {
            started = false;
            continue;
          }
          const xx = x(i);
          const yy = y(v);
          if (!started) {
            ctx.moveTo(xx, yy);
            started = true;
          } else {
            ctx.lineTo(xx, yy);
          }
        }
        ctx.stroke();
      });
      ctx.fillStyle = T.textSub;
      ctx.font = `10px ${T.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const labelCount = Math.min(6, n);
      for (let k = 0; k < labelCount; k++) {
        const i = labelCount === 1 ? 0 : Math.round(k / (labelCount - 1) * (n - 1));
        const label = cnMD(model.timeline[i]);
        const xx = Math.min(Math.max(x(i), PAD_L2 + 12), w - PAD_R2 - 12);
        ctx.fillText(label, xx, PAD_T2 + plotH + 7);
      }
      if (hover >= 0 && hover < n) {
        const xx = x(hover);
        ctx.strokeStyle = T.crosshair;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xx, PAD_T2);
        ctx.lineTo(xx, PAD_T2 + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        const rows = model.series.map((s, si) => ({
          name: s.name,
          color: styleColor(s, si, theme),
          v: model.values[si].get(model.timeline[hover])
        }));
        const boxW = 168;
        const boxH = rows.length * 14 + 22;
        const bx = Math.min(Math.max(xx + 10, PAD_L2), w - PAD_R2 - boxW);
        const by = PAD_T2 + 4;
        ctx.fillStyle = T.tipBg;
        ctx.strokeStyle = T.tipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = T.tipText;
        ctx.font = `10px ${T.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(cnDayStr(model.timeline[hover]), bx + 8, by + 11);
        rows.forEach((r, i) => {
          const ry = by + 26 + i * 14;
          ctx.fillStyle = r.color;
          ctx.fillRect(bx + 8, ry - 3.5, 7, 7);
          ctx.fillStyle = T.tipTextSub;
          ctx.font = `10px ${T.fontFamily}`;
          ctx.fillText(r.name, bx + 20, ry);
          ctx.fillStyle = T.tipText;
          ctx.font = `10px ${T.fontMono}`;
          ctx.textAlign = "right";
          ctx.fillText(r.v === void 0 || !isFinite(r.v) ? "\u2014" : r.v.toFixed(2), bx + boxW - 8, ry);
          ctx.textAlign = "left";
        });
      }
    }
    const onMove = (ev) => {
      const rect = canvas.getBoundingClientRect();
      const plotW = rect.width - PAD_L2 - PAD_R2;
      if (plotW <= 0 || !model.timeline.length) return;
      const mx = ev.clientX - rect.left;
      const i = Math.round((mx - PAD_L2) / plotW * (model.timeline.length - 1));
      const next = Math.min(Math.max(i, 0), model.timeline.length - 1);
      if (next === hover) return;
      hover = next;
      draw();
    };
    const onLeave = () => {
      if (hover < 0) return;
      hover = -1;
      draw();
    };
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    draw();
    return () => {
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
      ro.disconnect();
    };
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u5E02\u573A\u98CE\u683C"]),
      el("span", { class: "page__sub" }, ["\u5927\u76D8 / \u5C0F\u76D8\u3001\u6210\u957F / \u4EF7\u503C\u7684\u76F8\u5BF9\u5F3A\u5F31\u8F6E\u52A8"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  cleanup = () => void 0;
  return () => cleanup?.();
}
var STYLE_INDEXES, STYLE_BARS;
var init_style2 = __esm({
  "src/pages/style.ts"() {
    "use strict";
    init_store();
    init_api();
    init_secid();
    init_style();
    init_theme();
    init_rrgTerms();
    STYLE_INDEXES = [
      { code: "1.000300", name: "\u5927\u76D8\u84DD\u7B79\uFF08\u6CAA\u6DF1300\uFF09" },
      { code: "1.000016", name: "\u8D85\u5927\u76D8\uFF08\u4E0A\u8BC150\uFF09" },
      { code: "1.000852", name: "\u5C0F\u76D8\u6210\u957F\uFF08\u4E2D\u8BC11000\uFF09" },
      { code: "0.399006", name: "\u6210\u957F\u98CE\u683C\uFF08\u521B\u4E1A\u677F\u6307\uFF09" },
      { code: "1.000905", name: "\u4E2D\u76D8\uFF08\u4E2D\u8BC1500\uFF09" }
    ];
    STYLE_BARS = 250;
  }
});

// src/pages/backtest.ts
var backtest_exports = {};
__export(backtest_exports, {
  render: () => render19
});
async function render19(host, _params) {
  let secid = "1.600519";
  let secName = "\u8D35\u5DDE\u8305\u53F0";
  let klt = 101;
  let initialCapital = 5e5;
  let commission = 25e-5;
  let slippage = 0;
  let tPlusOne = true;
  let running = false;
  const searchInput = el("input", {
    class: "input",
    placeholder: "\u8F93\u5165\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3\u641C\u7D22",
    style: { minWidth: "220px" }
  });
  const searchResult = el("div", { class: "col" });
  const secTag = el("span", { class: "tag" }, [`${secName}\uFF08${displayCode(secid)}\uFF09`]);
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    if (!q) {
      searchResult.replaceChildren();
      return;
    }
    searchTimer = window.setTimeout(() => {
      void api.searchSymbols(q, 20).then((items) => {
        if (!items.length) {
          searchResult.replaceChildren(el("div", { class: "page__sub" }, ["\u6CA1\u6709\u5339\u914D\u7684\u6807\u7684"]));
          return;
        }
        searchResult.replaceChildren(
          ...items.map(
            (it) => el("div", {
              class: "chip",
              onclick: () => {
                secid = it.secid;
                secName = it.name;
                secTag.textContent = `${it.name}\uFF08${displayCode(it.secid)}\uFF09`;
                searchInput.value = `${it.code} ${it.name}`;
                searchResult.replaceChildren();
                toast(`\u5DF2\u9009\u62E9 ${it.name}`, "ok");
              }
            }, [it.name, el("span", { class: "tbl__code" }, [it.code])])
          )
        );
      }).catch(() => searchResult.replaceChildren(el("div", { class: "page__sub" }, ["\u641C\u7D22\u5931\u8D25"])));
    }, 260);
  });
  const kltSel = el("select", { class: "select", "aria-label": "K \u7EBF\u5468\u671F" }, KLT_OPTIONS2.map(
    (k) => el("option", { value: String(k.v), selected: k.v === klt }, [k.n])
  ));
  kltSel.addEventListener("change", () => {
    klt = Number(kltSel.value);
  });
  const capitalInput = el("input", {
    class: "input",
    type: "number",
    value: String(initialCapital),
    min: "1000",
    step: "10000",
    "aria-label": "\u521D\u59CB\u8D44\u91D1",
    style: { width: "120px" },
    oninput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v > 0) initialCapital = v;
    }
  });
  const commissionInput = el("input", {
    class: "input",
    type: "number",
    value: String(commission),
    min: "0",
    step: "0.0001",
    "aria-label": "\u624B\u7EED\u8D39\u7387",
    style: { width: "110px" },
    oninput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v >= 0) commission = v;
    }
  });
  const slippageInput = el("input", {
    class: "input",
    type: "number",
    value: String(slippage),
    min: "0",
    step: "0.0005",
    "aria-label": "\u6ED1\u70B9",
    style: { width: "110px" },
    oninput: (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v >= 0) slippage = v;
    }
  });
  const tplusBtn = el("span", {
    class: "chip is-on",
    title: "\u5F00\u542F\u540E\u5F53\u65E5\u4E70\u5165\u4E0D\u53EF\u5356\u51FA",
    onclick: () => {
      tPlusOne = !tPlusOne;
      tplusBtn.classList.toggle("is-on", tPlusOne);
      tplusBtn.textContent = tPlusOne ? "T+1 \u5F00" : "T+1 \u5173";
    }
  }, ["T+1 \u5F00"]);
  const scriptArea = el("textarea", {
    class: "textarea",
    rows: "7",
    style: { width: "100%", minHeight: "150px", fontFamily: "ui-monospace, Consolas, monospace" },
    placeholder: "\u63CF\u8FF0\u4F60\u7684\u7B56\u7565\uFF0C\u4F8B\u5982\uFF1A5 \u65E5\u5747\u7EBF\u4E0A\u7A7F 20 \u65E5\u5747\u7EBF\u4E70\u5165\uFF0C\u4E0B\u7A7F\u5356\u51FA"
  });
  scriptArea.value = PRESETS[0].script;
  const presetRow = el("div", { class: "row", style: { marginTop: "6px" } }, PRESETS.map(
    (p) => el("span", {
      class: "chip",
      onclick: () => {
        scriptArea.value = p.script;
        toast(`\u5DF2\u8F7D\u5165\u300C${p.name}\u300D\u6A21\u677F`, "ok");
      }
    }, [p.name])
  ));
  const promptInput = el("input", {
    class: "input",
    placeholder: "\u7528\u81EA\u7136\u8BED\u8A00\u63CF\u8FF0\u7B56\u7565\uFF0C\u5982\u300C20 \u65E5\u7EBF\u4E0A\u7A7F 60 \u65E5\u7EBF\u4E70\u5165\u300D",
    style: { flex: "1", minWidth: "220px" }
  });
  const aiExplain = el("div", { class: "page__sub" });
  const aiBtn = el("button", {
    class: "btn btn--sm",
    onclick: () => {
      if (!store.hasFeature("ai")) {
        toast("AI \u751F\u6210\u7B56\u7565\u9700\u8981 Pro+ \u53CA\u4EE5\u4E0A\u4F1A\u5458", "warn");
        return;
      }
      const prompt2 = promptInput.value.trim();
      if (!prompt2) {
        toast("\u8BF7\u5148\u63CF\u8FF0\u4F60\u7684\u7B56\u7565", "warn");
        return;
      }
      aiBtn.textContent = "\u751F\u6210\u4E2D\u2026";
      void api.generateTscript(prompt2, "strategy").then((res) => {
        scriptArea.value = res.code;
        aiExplain.textContent = res.explanation || "\u5DF2\u751F\u6210\u7B56\u7565\u811A\u672C";
        toast("\u7B56\u7565\u811A\u672C\u5DF2\u751F\u6210", "ok");
      }).catch((e) => {
        aiExplain.textContent = `\u751F\u6210\u5931\u8D25\uFF1A${e.message}`;
      }).finally(() => {
        aiBtn.textContent = "AI \u751F\u6210";
      });
    }
  }, ["AI \u751F\u6210"]);
  const statHost = el("div", { class: "grid grid--4" });
  const paramsHost = el("div", { class: "page__sub" });
  const equityCanvas = el("canvas", {
    style: { width: "100%", height: "260px", display: "block" }
  });
  const equityEmpty = el("div", { class: "canvasbox__empty" }, [
    "\u5C1A\u672A\u8FD0\u884C\u56DE\u6D4B\u3002\u70B9\u51FB\u300C\u5F00\u59CB\u56DE\u6D4B\u300D\u540E\uFF0C\u8FD9\u91CC\u663E\u793A\u51C0\u503C\u66F2\u7EBF\u4E0E\u56DE\u64A4\u3002"
  ]);
  const equityBox = el("div", { class: "canvasbox" }, [equityCanvas, equityEmpty]);
  const tradeHost = el("div");
  let tradeSort = { key: "date", dir: "asc" };
  const resultArea = el("div", { class: "col" }, [
    el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u56DE\u6D4B\u7ED3\u679C"]),
      paramsHost,
      statHost
    ]),
    el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u51C0\u503C\u66F2\u7EBF\u4E0E\u56DE\u64A4"]),
      equityBox
    ]),
    el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u9010\u7B14\u4EA4\u6613"]),
      tradeHost
    ])
  ]);
  async function run() {
    if (running) return;
    running = true;
    runBtn.disabled = true;
    runBtn.textContent = "\u56DE\u6D4B\u4E2D\u2026";
    statHost.replaceChildren(el("div", { class: "empty" }, ["\u6B63\u5728\u56DE\u6D4B\u2026"]));
    paramsHost.replaceChildren();
    try {
      const result = await api.runBacktest({
        secid,
        klt,
        fqt: 1,
        initialCapital,
        commission,
        slippage,
        tPlusOne,
        script: scriptArea.value
      });
      renderResult(result);
    } catch (e) {
      statHost.replaceChildren(el("div", { class: "empty" }, [`\u56DE\u6D4B\u5931\u8D25\uFF1A${e.message}`]));
      equityEmpty.classList.remove("is-hidden");
    } finally {
      running = false;
      runBtn.disabled = false;
      runBtn.textContent = "\u5F00\u59CB\u56DE\u6D4B";
    }
  }
  const runBtn = el("button", { class: "btn btn--primary", onclick: () => void run() }, ["\u5F00\u59CB\u56DE\u6D4B"]);
  function emptyReason(result) {
    const d = result.diagnostics;
    if (!d) {
      return [el("div", { class: "page__sub" }, ["\u8BE5\u7B56\u7565\u5728\u6B64\u6807\u7684\u4E0A\u6CA1\u6709\u4EA7\u751F\u4EA4\u6613"])];
    }
    if (d.buySignals > 0) {
      const suggested = d.suggestedCapital;
      const out2 = [
        el("div", { class: "page__sub" }, [
          `\u7B56\u7565\u300C${d.strategy}\u300D\u4EA7\u751F\u4E86 ${d.buySignals} \u4E2A\u4E70\u5165\u4FE1\u53F7\uFF0C\u4F46\u521D\u59CB\u8D44\u91D1 ${fmtAmount(initialCapital)} \u4E0D\u8DB3\u4EE5\u4E70\u5165 1 \u624B\uFF08100 \u80A1\uFF09\uFF1B\u8BE5\u6807\u7684 1 \u624B\u7EA6\u9700 ${fmtAmount(d.minLotCost ?? 0)}\u3002`
        ])
      ];
      if (suggested) {
        out2.push(
          el("div", { class: "row", style: { marginTop: "8px", justifyContent: "center" } }, [
            el("span", {
              class: "chip",
              onclick: () => {
                initialCapital = suggested;
                capitalInput.value = String(suggested);
                toast(`\u521D\u59CB\u8D44\u91D1\u5DF2\u8C03\u6574\u4E3A ${fmtAmount(suggested)}`, "ok");
                void run();
              }
            }, [`\u6309\u5EFA\u8BAE\u8D44\u91D1 ${fmtAmount(suggested)} \u91CD\u8DD1`])
          ])
        );
      }
      return out2;
    }
    const out = [
      el("div", { class: "page__sub" }, [
        `\u7B56\u7565\u300C${d.strategy}\u300D\u5728\u6B64\u6807\u7684\u7684 ${result.equity.length} \u6839 K \u7EBF\u4E0A\u6CA1\u6709\u4EA7\u751F\u4E70\u5165\u4FE1\u53F7\uFF0C\u53EF\u5C1D\u8BD5\u66F4\u6362\u6807\u7684\u3001\u5468\u671F\u6216\u7B56\u7565\u53C2\u6570\u3002`
      ])
    ];
    if (d.strategyType === "ma" && d.paramsSource === "default") {
      out.push(
        el("div", { class: "page__sub" }, [
          "\u6CE8\u610F\uFF1A\u811A\u672C\u91CC\u6CA1\u6709\u53EF\u8BC6\u522B\u7684\u5747\u7EBF\u5468\u671F\uFF0C\u5F53\u524D\u8DD1\u7684\u662F\u9ED8\u8BA4\u53C2\u6570 MA5 / MA20\u3002"
        ])
      );
    }
    return out;
  }
  function paramsNote(result) {
    const d = result.diagnostics;
    if (!d) return null;
    if (d.strategyType !== "ma") {
      return el("div", { class: "page__sub" }, [`\u8BC6\u522B\u7B56\u7565\uFF1A${d.strategy}`]);
    }
    const fast = d.strategyFast ?? 5;
    const slow = d.strategySlow ?? 20;
    if (d.paramsSource === "script") {
      return el("div", { class: "page__sub" }, [`\u8BC6\u522B\u7B56\u7565\uFF1A${d.strategy}\uFF08\u5468\u671F\u6765\u81EA\u811A\u672C\uFF09`]);
    }
    return el("div", { class: "page__sub" }, [
      `\u8BC6\u522B\u7B56\u7565\uFF1A${d.strategy} \u2014\u2014 \u811A\u672C\u672A\u7ED9\u51FA\u660E\u786E\u7684\u5747\u7EBF\u5468\u671F\uFF0C\u5DF2\u4F7F\u7528\u9ED8\u8BA4\u53C2\u6570 MA${fast} / MA${slow}\u3002`
    ]);
  }
  function renderResult(result) {
    const s = result.stats;
    const stat = (k, v, cls = "") => el("div", { class: "stat" }, [
      el("div", { class: "stat__k" }, [k]),
      el("div", { class: `stat__v num ${cls}` }, [v])
    ]);
    const note = paramsNote(result);
    if (note) paramsHost.replaceChildren(note);
    else paramsHost.replaceChildren();
    statHost.replaceChildren(
      stat("\u603B\u6536\u76CA", `${s.totalReturn.toFixed(2)}%`, s.totalReturn >= 0 ? "up" : "down"),
      stat("\u5E74\u5316\u6536\u76CA", `${s.annualReturn.toFixed(2)}%`, s.annualReturn >= 0 ? "up" : "down"),
      stat("\u6700\u5927\u56DE\u64A4", `${s.maxDrawdown.toFixed(2)}%`, "down"),
      stat("\u80DC\u7387", `${s.winRate.toFixed(2)}%`),
      stat("\u76C8\u4E8F\u6BD4", s.profitFactor.toFixed(2)),
      stat("\u4EA4\u6613\u6B21\u6570", String(s.tradeCount)),
      stat("\u590F\u666E\u6BD4\u7387", s.sharpe.toFixed(2)),
      stat("\u671F\u672B\u51C0\u503C", fmtAmount(initialCapital * (1 + s.totalReturn / 100)))
    );
    drawEquity(result);
    equityEmpty.classList.add("is-hidden");
    if (!result.trades.length) {
      tradeHost.replaceChildren(el("div", { class: "empty" }, emptyReason(result)));
      return;
    }
    const paintTrades = () => {
      const rows = sortRows(result.trades, tradeSort).map((t) => {
        const d = new Date(t.date);
        const dateText = Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : String(t.date);
        return el("tr", {}, [
          el("td", { class: "num" }, [dateText]),
          el("td", { class: `num ${t.side === "buy" ? "up" : "down"}` }, [t.side === "buy" ? "\u4E70\u5165" : "\u5356\u51FA"]),
          el("td", { class: "num" }, [fmtNum(t.price)]),
          el("td", { class: "num" }, [String(t.shares)]),
          el("td", { class: "num" }, [fmtAmount(t.amount)]),
          el("td", { class: "num" }, [fmtAmount(t.fee)]),
          el("td", {}, [t.reason])
        ]);
      });
      tradeHost.replaceChildren(
        el("div", { class: "tbl-wrap" }, [
          el("table", { class: "tbl" }, [
            sortableThead(TRADE_COLUMNS, tradeSort, (next) => {
              tradeSort = next;
              paintTrades();
            }),
            el("tbody", {}, rows)
          ])
        ])
      );
    };
    paintTrades();
  }
  function drawEquity(result) {
    const rect = equityCanvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || 640);
    const h = Math.max(160, rect.height || 260);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    equityCanvas.width = Math.round(w * dpr);
    equityCanvas.height = Math.round(h * dpr);
    const ctx = equityCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const eq = result.equity;
    if (!eq.length) return;
    let peak = -Infinity;
    const dd = eq.map((p) => {
      peak = Math.max(peak, p.value);
      return peak > 0 ? (peak - p.value) / peak : 0;
    });
    const values = eq.map((p) => p.value);
    const vMin = Math.min(...values);
    const vMax = Math.max(...values);
    const pad = (vMax - vMin) * 0.12 || Math.max(1, vMax * 0.02);
    const y0 = vMin - pad;
    const y1 = vMax + pad;
    const left = 56;
    const right = 16;
    const top = 12;
    const bottom = 24;
    const plotW = w - left - right;
    const plotH = h - top - bottom;
    const x = (i) => left + i / Math.max(1, eq.length - 1) * plotW;
    const y = (v) => top + plotH - (v - y0) / (vMax - y0 || 1) * plotH;
    const T = themeOf(store.get().settings.theme);
    ctx.strokeStyle = T.grid;
    ctx.fillStyle = T.textSub;
    ctx.font = `10px ${T.fontMono}`;
    for (let g = 0; g <= 4; g++) {
      const v = y0 + (y1 - y0) * g / 4;
      const yy = y(v);
      ctx.beginPath();
      ctx.moveTo(left, yy);
      ctx.lineTo(w - right, yy);
      ctx.stroke();
      ctx.fillText(fmtAmount(v), 6, yy + 3);
    }
    const maxDd = Math.max(...dd, 1e-4);
    ctx.beginPath();
    ctx.moveTo(x(0), y(values[0]));
    for (let i = 1; i < eq.length; i++) ctx.lineTo(x(i), y(values[i]));
    for (let i = eq.length - 1; i >= 0; i--) {
      const yy = y(values[i]) + dd[i] / maxDd * plotH * 0.35;
      ctx.lineTo(x(i), yy);
    }
    ctx.closePath();
    ctx.fillStyle = T.up === "#F23645" ? "rgba(242,54,69,.16)" : "rgba(226,58,69,.16)";
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < eq.length; i++) {
      if (i === 0) ctx.moveTo(x(i), y(values[i]));
      else ctx.lineTo(x(i), y(values[i]));
    }
    ctx.strokeStyle = result.stats.totalReturn >= 0 ? T.up : T.down;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.strokeStyle = T.axis;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y(initialCapital));
    ctx.lineTo(w - right, y(initialCapital));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u56DE\u6D4B"]),
      el("span", { class: "page__sub" }, ["\u7528\u5386\u53F2\u884C\u60C5\u9A8C\u8BC1\u4F60\u7684\u4EA4\u6613\u7B56\u7565"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void run() }, ["\u5237\u65B0\u7ED3\u679C"])
      ])
    ]),
    el("div", { class: "grid grid--2" }, [
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u56DE\u6D4B\u53C2\u6570"]),
        el("div", { class: "col" }, [
          el("div", { class: "row" }, [el("span", { class: "page__sub" }, ["\u6807\u7684"]), searchInput]),
          searchResult,
          el("div", { class: "row" }, [
            el("span", { class: "page__sub" }, ["\u5F53\u524D\u6807\u7684"]),
            secTag
          ]),
          el("div", { class: "row" }, [
            el("span", { class: "page__sub" }, ["\u5468\u671F"]),
            kltSel,
            el("span", { class: "page__sub" }, ["\u521D\u59CB\u8D44\u91D1"]),
            capitalInput
          ]),
          el("div", { class: "row" }, [
            el("span", { class: "page__sub" }, ["\u624B\u7EED\u8D39\u7387"]),
            commissionInput,
            el("span", { class: "page__sub" }, ["\u6ED1\u70B9"]),
            slippageInput,
            tplusBtn
          ])
        ]),
        el("div", { class: "card__title", style: { marginTop: "12px" } }, ["\u7B56\u7565\u811A\u672C"]),
        scriptArea,
        presetRow,
        el("div", { class: "row", style: { marginTop: "8px" } }, [
          promptInput,
          aiBtn
        ]),
        aiExplain,
        el("div", { class: "row", style: { marginTop: "10px" } }, [runBtn])
      ]),
      el("div", { class: "col" }, [
        el("div", { class: "card" }, [
          el("div", { class: "card__title" }, ["\u8BF4\u660E"]),
          el("div", { class: "page__sub" }, [
            "\u56DE\u6D4B\u5F15\u64CE\u5185\u7F6E\u5747\u7EBF\u91D1\u53C9\u3001MACD\u3001KDJ\u3001RSI\u3001\u7A81\u7834\u4E0E\u5E03\u6797\u516D\u7C7B\u7B56\u7565\uFF0C\u811A\u672C\u4E2D\u5305\u542B\u5BF9\u5E94\u5173\u952E\u8BCD\u5373\u53EF\u547D\u4E2D\uFF1B",
            "\u624B\u7EED\u8D39\u6309\u6210\u4EA4\u989D\u6BD4\u4F8B\u6536\u53D6\uFF08\u6700\u4F4E 5 \u5143\uFF09\uFF0C\u6ED1\u70B9\u6309\u4EF7\u683C\u6BD4\u4F8B\u5F71\u54CD\u6210\u4EA4\u4EF7\uFF0CT+1 \u5F00\u542F\u65F6\u5F53\u65E5\u4E70\u5165\u6B21\u65E5\u624D\u53EF\u5356\u51FA\u3002",
            "\u4E70\u5165\u6700\u5C0F\u5355\u4F4D\u4E3A 1 \u624B\uFF08100 \u80A1\uFF09\uFF0C\u521D\u59CB\u8D44\u91D1\u4E0D\u8DB3 1 \u624B\u65F6\u65E0\u6CD5\u5EFA\u4ED3\u2014\u2014\u7ED3\u679C\u533A\u4F1A\u63D0\u793A\u6240\u9700\u6700\u4F4E\u8D44\u91D1\u5E76\u53EF\u4E00\u952E\u8C03\u6574\u3002"
          ])
        ])
      ])
    ]),
    el("div", { style: { height: "12px" } }),
    resultArea
  );
  return () => {
    if (searchTimer) window.clearTimeout(searchTimer);
  };
}
var TRADE_COLUMNS, KLT_OPTIONS2, PRESETS;
var init_backtest = __esm({
  "src/pages/backtest.ts"() {
    "use strict";
    init_api();
    init_store();
    init_tableSort();
    init_sortableTable();
    init_table();
    init_secid();
    init_theme();
    TRADE_COLUMNS = [
      { key: "date", label: "\u65E5\u671F", dir: "asc" },
      { key: "side", label: "\u65B9\u5411", dir: "asc" },
      { key: "price", label: "\u4EF7\u683C", dir: "desc" },
      { key: "shares", label: "\u6570\u91CF", dir: "desc" },
      { key: "amount", label: "\u91D1\u989D", dir: "desc" },
      { key: "fee", label: "\u624B\u7EED\u8D39", dir: "desc" },
      { key: "reason", label: "\u539F\u56E0", dir: "asc" }
    ];
    KLT_OPTIONS2 = [
      { v: 101, n: "\u65E5\u7EBF" },
      { v: 102, n: "\u5468\u7EBF" },
      { v: 60, n: "60 \u5206\u949F" },
      { v: 30, n: "30 \u5206\u949F" },
      { v: 15, n: "15 \u5206\u949F" }
    ];
    PRESETS = [
      { name: "\u5747\u7EBF\u91D1\u53C9", script: "// \u5747\u7EBF\u91D1\u53C9\uFF1AMA5 \u4E0A\u7A7F MA20 \u4E70\u5165\uFF0C\u4E0B\u7A7F\u5356\u51FA\nma(5) > ma(20)" },
      { name: "MACD", script: "// MACD \u91D1\u53C9\u4E70\u5165 / \u6B7B\u53C9\u5356\u51FA\nmacd(12,26)" },
      { name: "KDJ", script: "// KDJ \u8D85\u5356\u4E70\u5165 / \u8D85\u4E70\u5356\u51FA\nkdj" },
      { name: "RSI", script: "// RSI \u8D85\u5356\u4E70\u5165\uFF08<30\uFF09/ \u8D85\u4E70\u5356\u51FA\uFF08>70\uFF09\nrsi < 30, rsi > 70" },
      { name: "\u7A81\u7834", script: "// 20 \u65E5\u65B0\u9AD8\u7A81\u7834\u4E70\u5165\uFF0C\u8DCC\u7834 10 \u65E5\u4F4E\u70B9\u5356\u51FA\n20\u65E5\u65B0\u9AD8\u7A81\u7834\uFF0C\u8DCC\u783410\u65E5\u4F4E\u70B9\u5356\u51FA" },
      { name: "\u5E03\u6797", script: "// \u5E03\u6797\u5E26\u7A81\u7834\nboll(20,2)" }
    ];
  }
});

// src/pages/stats.ts
var stats_exports = {};
__export(stats_exports, {
  render: () => render20
});
async function render20(host) {
  const body = el("div");
  let boardSort = { ...DEFAULT_SORT };
  async function load() {
    body.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      const [rhythm, industry, concept] = await Promise.all([
        api.getMarketRhythm(),
        api.getBoards("industry"),
        api.getBoards("concept")
      ]);
      const [gainers, losers] = await Promise.all([
        api.getList("all", { sort: "pct", size: 100 }),
        api.getList("all", { sort: "pct", size: 100, asc: true })
      ]);
      const list = gainers;
      const bucket = (label, items, cls) => el("div", { class: "card" }, [
        el("div", { class: "card__title" }, [label, el("span", { class: "sp" }, [`${items.length} \u53EA`])]),
        el("div", { class: "col" }, [
          el("table", { class: "tbl" }, [
            el("thead", {}, [
              el("tr", {}, [el("th", {}, ["\u540D\u79F0"]), el("th", {}, ["\u6DA8\u8DCC\u5E45"]), el("th", {}, ["\u6210\u4EA4\u989D"])])
            ]),
            el(
              "tbody",
              {},
              items.slice(0, 12).map(
                (q) => el("tr", {}, [
                  el("td", {}, [q.name]),
                  el("td", { class: `num ${pctClass(q.pct)}` }, [fmtPct(q.pct)]),
                  el("td", { class: "num" }, [fmtAmount(q.amount)])
                ])
              )
            )
          ])
        ])
      ]);
      const boardTable = (rows, title) => {
        const host2 = el("div");
        const paint = () => {
          host2.replaceChildren(
            el("div", { class: "tbl-wrap" }, [
              el("table", { class: "tbl" }, [
                sortableThead(BOARD_COLUMNS2, boardSort, (next) => {
                  boardSort = next;
                  paintAll();
                }),
                el("tbody", {}, sortRows(rows, boardSort).slice(0, BOARD_LIMIT).map(
                  (b) => el("tr", {}, [
                    el("td", {}, [b.name]),
                    el("td", { class: `num ${pctClass(b.pct)}` }, [fmtPct(b.pct)]),
                    el("td", { class: "num" }, [fmtAmount(b.amount)]),
                    el("td", { class: "num" }, [`${b.upCount}/${b.downCount}`]),
                    el("td", {}, [`${b.leaderName} ${fmtPct(b.leaderPct)}`])
                  ])
                ))
              ])
            ])
          );
        };
        return { card: el("div", { class: "card" }, [
          el("div", { class: "card__title" }, [title]),
          host2
        ]), paint };
      };
      const industryTable = boardTable(industry, "\u884C\u4E1A\u677F\u5757");
      const conceptTable = boardTable(concept, "\u6982\u5FF5\u677F\u5757");
      let paintAll = () => void 0;
      paintAll = () => {
        industryTable.paint();
        conceptTable.paint();
      };
      body.replaceChildren(
        el("div", { class: "grid grid--4", style: { marginBottom: "12px" } }, [
          el("div", { class: "stat" }, [
            el("div", { class: "stat__k" }, ["\u4E0A\u6DA8\u5BB6\u6570"]),
            el("div", { class: "stat__v num up" }, [fmtOrDash(rhythm.advancers, 0)])
          ]),
          el("div", { class: "stat" }, [
            el("div", { class: "stat__k" }, ["\u4E0B\u8DCC\u5BB6\u6570"]),
            el("div", { class: "stat__v num down" }, [fmtOrDash(rhythm.decliners, 0)])
          ]),
          el("div", { class: "stat" }, [
            el("div", { class: "stat__k" }, ["\u6DA8\u505C / \u8DCC\u505C"]),
            el("div", { class: "stat__v num" }, [`${fmtOrDash(rhythm.limitUp, 0)} / ${fmtOrDash(rhythm.limitDown, 0)}`])
          ]),
          el("div", { class: "stat" }, [
            el("div", { class: "stat__k" }, ["\u8D5A\u94B1\u6548\u5E94"]),
            el("div", { class: "stat__v num" }, [fmtOrDash(rhythm.moneyEffect, 1, "%")])
          ])
        ]),
        el("div", { class: "grid grid--2", style: { marginBottom: "12px" } }, [
          bucket("\u6DA8\u5E45\u524D\u5217", list.items.filter((q) => q.pct > 0).slice(0, 12), "up"),
          bucket("\u8DCC\u5E45\u524D\u5217", losers.items.filter((q) => q.pct < 0).slice(0, 12), "down")
        ]),
        el("div", { class: "grid grid--2" }, [industryTable.card, conceptTable.card])
      );
      paintAll();
    } catch (e) {
      body.replaceChildren(el("div", { class: "empty" }, [`\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u7EDF\u8BA1"]),
      el("span", { class: "page__sub" }, ["\u5168\u5E02\u573A\u6DA8\u8DCC\u5206\u5E03\u4E0E\u677F\u5757\u5F3A\u5F31\u7EDF\u8BA1"]),
      el("div", { class: "page__tools" }, [
        el("button", { class: "btn btn--sm", onclick: () => void load() }, ["\u5237\u65B0"])
      ])
    ]),
    body
  );
  await load();
  return startPolling(() => void load(), 9e4, "stats");
}
var BOARD_COLUMNS2, BOARD_LIMIT;
var init_stats = __esm({
  "src/pages/stats.ts"() {
    "use strict";
    init_api();
    init_store();
    init_polling();
    init_tableSort();
    init_sortableTable();
    init_table();
    BOARD_COLUMNS2 = [
      { key: "name", label: "\u677F\u5757", dir: "asc" },
      { key: "pct", label: "\u6DA8\u8DCC\u5E45", dir: "desc" },
      { key: "amount", label: "\u6210\u4EA4\u989D", dir: "desc" },
      { key: "upCount", label: "\u6DA8/\u8DCC", dir: "desc" },
      { key: "leaderName", label: "\u9886\u6DA8\u80A1", dir: "asc" }
    ];
    BOARD_LIMIT = 15;
  }
});

// src/pages/me.ts
var me_exports = {};
__export(me_exports, {
  render: () => render21
});
async function render21(host, _params) {
  let cycle = "monthly";
  let tiers = store.get().tiers;
  let codeSent = false;
  let testAccounts = [];
  const head = el("div", { class: "page__head" }, [
    el("h2", { class: "page__title" }, ["\u6211\u7684"]),
    el("span", { class: "page__sub" }, ["\u8D26\u6237\u3001\u4F1A\u5458\u65B9\u6848\u4E0E\u504F\u597D\u8BBE\u7F6E"])
  ]);
  const body = el("div", { class: "col" });
  const phoneInput = el("input", {
    class: "input",
    placeholder: "\u8BF7\u8F93\u5165\u624B\u673A\u53F7",
    maxlength: "11",
    style: { width: "160px" }
  });
  const codeInput = el("input", {
    class: "input",
    placeholder: "\u9A8C\u8BC1\u7801",
    maxlength: "6",
    style: { width: "110px" }
  });
  const codeBtn = el("button", {
    class: "btn btn--sm",
    onclick: () => {
      const phone = phoneInput.value.trim();
      if (!/^1\d{10}$/.test(phone)) {
        toast("\u8BF7\u8F93\u5165\u6B63\u786E\u7684\u624B\u673A\u53F7", "warn");
        return;
      }
      codeBtn.textContent = "\u53D1\u9001\u4E2D\u2026";
      void api.requestLoginCode(phone).then((res) => {
        codeSent = res.ok;
        toast(res.message || "\u9A8C\u8BC1\u7801\u5DF2\u53D1\u9001", "ok");
        codeBtn.textContent = "\u91CD\u65B0\u53D1\u9001";
      }).catch((e) => {
        toast(`\u9A8C\u8BC1\u7801\u53D1\u9001\u5931\u8D25\uFF1A${e.message}`, "warn");
        codeBtn.textContent = "\u83B7\u53D6\u9A8C\u8BC1\u7801";
      });
    }
  }, ["\u83B7\u53D6\u9A8C\u8BC1\u7801"]);
  const loginBtn = el("button", {
    class: "btn btn--primary",
    onclick: () => {
      const phone = phoneInput.value.trim();
      const code = codeInput.value.trim();
      if (!/^1\d{10}$/.test(phone)) {
        toast("\u8BF7\u8F93\u5165\u6B63\u786E\u7684\u624B\u673A\u53F7", "warn");
        return;
      }
      if (!code) {
        toast("\u8BF7\u8F93\u5165\u9A8C\u8BC1\u7801", "warn");
        return;
      }
      loginBtn.textContent = "\u767B\u5F55\u4E2D\u2026";
      void api.login(phone, code).then((account) => {
        store.set({ account });
        const t = store.get().tiers.find((x) => x.id === account.user?.tier) ?? store.get().tier;
        store.set({ tier: t });
        toast("\u767B\u5F55\u6210\u529F", "ok");
        render24();
      }).catch((e) => {
        toast(`\u767B\u5F55\u5931\u8D25\uFF1A${e.message}`, "warn");
      }).finally(() => {
        loginBtn.textContent = "\u767B\u5F55";
      });
    }
  }, ["\u767B\u5F55"]);
  function loginCard() {
    return el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u767B\u5F55\u8D26\u53F7"]),
      el("div", { class: "row" }, [phoneInput, codeBtn, codeInput, loginBtn]),
      el("div", { class: "page__sub", style: { marginTop: "8px" } }, [
        "\u6F14\u793A\u73AF\u5883\uFF1A\u77ED\u4FE1\u9A8C\u8BC1\u7801\u56FA\u5B9A\u4E3A ",
        el("b", {}, ["8888"]),
        codeSent ? "\uFF08\u5DF2\u53D1\u9001\uFF09" : ""
      ]),
      el("div", { class: "tag tag--lock", style: { marginTop: "6px" } }, ["\u6F14\u793A\u73AF\u5883\u56FA\u5B9A\u9A8C\u8BC1\u7801 8888\uFF0C\u8BF7\u52FF\u586B\u5199\u771F\u5B9E\u624B\u673A\u53F7"])
    ]);
  }
  function accountCard(user) {
    const tier = store.get().tier;
    const expires = user.expiresAt ? new Date(user.expiresAt).toLocaleDateString("zh-CN") : "\u2014";
    const syncedAt = store.get().account.syncedAt;
    return el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u8D26\u53F7\u4FE1\u606F"]),
      el("div", { class: "grid grid--4" }, [
        stat("\u6635\u79F0", user.nickname || "\u2014"),
        stat("\u624B\u673A\u53F7", user.phone),
        stat("\u5F53\u524D\u6863\u4F4D", tier?.name ?? "\u514D\u8D39"),
        stat("\u5230\u671F\u65F6\u95F4", expires)
      ]),
      el("div", { class: "row", style: { marginTop: "10px" } }, [
        el("span", { class: "page__sub" }, ["\u4E91\u540C\u6B65\u72B6\u6001"]),
        el("span", { class: "tag" }, [
          syncedAt ? `\u5DF2\u540C\u6B65 \xB7 ${new Date(syncedAt).toLocaleString("zh-CN")}` : "\u5C1A\u672A\u540C\u6B65"
        ]),
        el("span", { style: { flex: "1" } }),
        el("button", {
          class: "btn btn--sm",
          onclick: () => {
            void store.pushCloud().then(() => {
              toast("\u5DF2\u63A8\u9001\u81EA\u9009\u3001\u7B14\u8BB0\u4E0E\u63D0\u9192\u5230\u4E91\u7AEF", "ok");
              render24();
            });
          }
        }, ["\u7ACB\u5373\u540C\u6B65"]),
        el("button", {
          class: "btn btn--sm btn--danger",
          onclick: () => {
            void store.logout().then(() => {
              toast("\u5DF2\u9000\u51FA\u767B\u5F55", "info");
              render24();
            });
          }
        }, ["\u9000\u51FA\u767B\u5F55"])
      ])
    ]);
  }
  function stat(k, v) {
    return el("div", { class: "stat" }, [
      el("div", { class: "stat__k" }, [k]),
      el("div", { class: "stat__v num" }, [v])
    ]);
  }
  function entitlementCard() {
    const tier = store.get().tier;
    const rows = quotaRows();
    const paid = tier && tier.id !== "free";
    return el("div", { class: "card" }, [
      el("div", { class: "card__title" }, [
        "\u5F53\u524D\u6863\u4F4D\u6743\u76CA",
        el("span", { class: "sp" }, [tier?.name ?? "\u514D\u8D39"]),
        paid ? el("span", { class: "tag" }, [tier.tag]) : null
      ]),
      el("div", { class: "page__sub", style: { marginBottom: "8px" } }, [
        paid ? "\u4E0B\u5217\u989D\u5EA6\u5DF2\u6309\u4F60\u7684\u6863\u4F4D\u751F\u6548\uFF0C\u8D85\u51FA\u90E8\u5206\u4F1A\u88AB\u62E6\u4F4F\u5E76\u63D0\u793A\u5347\u7EA7\u3002" : "\u514D\u8D39\u6863\u53EF\u6D4F\u89C8\u884C\u60C5\u4E0E\u57FA\u7840\u56FE\u8868\uFF1B\u4E0B\u5217\u989D\u5EA6\u662F\u514D\u8D39\u6863\u7684\u4E0A\u9650\u3002"
      ]),
      el(
        "div",
        { class: "col", style: { gap: "4px" } },
        rows.map(
          (r) => el("div", { class: "row", style: { justifyContent: "space-between" } }, [
            el("span", { class: "page__sub" }, [
              r.label,
              r.note ? el("span", { class: "page__sub" }, [`\uFF08${r.note}\uFF09`]) : null
            ]),
            el("span", { class: "num" }, [
              // 额度为 0 表示「这一档不含这个功能」，写成「0 / 0 已用满」是误导
              r.limit === 0 ? "\u4E0D\u542B\u6B64\u529F\u80FD" : r.used === null ? `\u4E0A\u9650 ${r.limit}` : r.used >= r.limit ? `${r.used} / ${r.limit} \u5DF2\u7528\u6EE1` : `${r.used} / ${r.limit}`
            ])
          ])
        )
      ),
      el(
        "div",
        { class: "row", style: { flexWrap: "wrap", gap: "4px", marginTop: "10px" } },
        (tier?.quota.features ?? []).map((f) => el("span", { class: "tag" }, [featureLabel(f)]))
      ),
      // 指标清单也要中文名：Lite 是 14 项、Pro 及以上 20 项，差的正是缠论与多空隧道。
      el("div", { class: "page__sub", style: { marginTop: "10px" } }, [
        `\u53EF\u7528\u6307\u6807\uFF08${tier?.quota.indicators.length ?? 0} \u9879\uFF09`
      ]),
      el(
        "div",
        { class: "row", style: { flexWrap: "wrap", gap: "4px" } },
        (tier?.quota.indicators ?? []).map((id) => el("span", { class: "tag" }, [indicatorName(id)]))
      )
    ]);
  }
  async function quickLogin(phone) {
    try {
      const account = await api.login(phone, "8888");
      store.set({ account });
      const t = store.get().tiers.find((x) => x.id === account.user?.tier) ?? store.get().tier;
      store.set({ tier: t });
      toast(`\u5DF2\u767B\u5F55\u6D4B\u8BD5\u4F1A\u5458\uFF1A${account.user?.nickname ?? phone}`, "ok");
      render24();
    } catch (e) {
      toast(`\u6D4B\u8BD5\u767B\u5F55\u5931\u8D25\uFF1A${e.message}`, "warn");
    }
  }
  async function switchTier(tierId) {
    if (!store.get().account.token) {
      toast("\u8BF7\u5148\u767B\u5F55\uFF08\u6216\u70B9\u4E0A\u9762\u7684\u6D4B\u8BD5\u8D26\u53F7\u4E00\u952E\u767B\u5F55\uFF09\u518D\u5207\u6362\u6863\u4F4D", "warn");
      return;
    }
    try {
      await store.purchaseTier(tierId, "yearly");
      toast(`\u5DF2\u5207\u6362\u5230 ${tiers.find((t) => t.id === tierId)?.name ?? tierId}`, "ok");
      render24();
    } catch (e) {
      toast(`\u5207\u6362\u5931\u8D25\uFF1A${e.message}`, "warn");
    }
  }
  function testCard() {
    const user = store.get().account.user;
    const current = user?.tier ?? "free";
    const accountChips = testAccounts.map(
      (t) => el("span", {
        class: "chip" + (user?.phone === t.phone ? " is-on" : ""),
        title: `${t.label}\uFF08\u70B9\u51FB\u4E00\u952E\u767B\u5F55\uFF09`,
        onclick: () => void quickLogin(t.phone)
      }, [`${t.phone} \xB7 ${t.tierName}`])
    );
    const tierChips = tiers.map(
      (t) => el("span", {
        class: "chip" + (t.id === current ? " is-on" : ""),
        title: `\u5207\u6362\u5230 ${t.name}`,
        onclick: () => void switchTier(t.id)
      }, [t.name])
    );
    return el("div", { class: "card" }, [
      el("div", { class: "card__title" }, [
        "\u6D4B\u8BD5\u4F1A\u5458",
        el("span", { class: "sp" }, ["\u672C\u5730\u6F14\u793A \xB7 \u65E0\u9700\u652F\u4ED8"])
      ]),
      el("div", { class: "page__sub" }, [
        "\u70B9\u4E0B\u9762\u4EFB\u610F\u53F7\u7801\u5373\u53EF\u4E00\u952E\u767B\u5F55\u5E76\u76F4\u63A5\u83B7\u5F97\u5BF9\u5E94\u4F1A\u5458\u6863\u4F4D\uFF08\u9A8C\u8BC1\u7801\u81EA\u52A8\u586B 8888\uFF09\uFF0C\u7528\u4E8E\u8131\u673A\u6D4B\u8BD5\u4F1A\u5458\u95E8\u63A7\u4E0E\u914D\u989D\uFF1A"
      ]),
      el("div", { class: "row", style: { flexWrap: "wrap", gap: "4px", marginTop: "6px" } }, accountChips),
      el("div", { class: "row", style: { marginTop: "10px", flexWrap: "wrap", gap: "6px" } }, [
        el("span", { class: "page__sub" }, ["\u5F53\u524D\u8D26\u53F7\u5207\u6362\u6863\u4F4D"]),
        ...tierChips
      ]),
      el("div", { class: "tag tag--lock", style: { marginTop: "8px" } }, [
        "\u4EC5\u672C\u5730\u6A21\u62DF\u72B6\u6001\uFF0C\u4E0D\u63A5\u5165\u771F\u5B9E\u652F\u4ED8\uFF1B\u4F1A\u5458\u6863\u4F4D\u4E0E\u4E91\u7AEF\u6570\u636E\u5DF2\u843D\u76D8\uFF0C\u670D\u52A1\u91CD\u542F\u540E\u4ECD\u53EF\u590D\u7528"
      ])
    ]);
  }
  const segCycle = el("div", { class: "seg" });
  function syncCycleSeg() {
    segCycle.replaceChildren();
    for (const c of CYCLES) {
      segCycle.append(
        el("button", {
          class: cycle === c.id ? "is-on" : "",
          onclick: () => {
            cycle = c.id;
            syncCycleSeg();
            renderPlans();
          }
        }, [c.name + (c.discount ? ` ${c.discount}` : "")])
      );
    }
  }
  const planHost = el("div", { class: "grid grid--4" });
  function planQuotaRows(t) {
    const q = t.quota;
    return [
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["K \u7EBF\u6839\u6570"]),
        el("span", { class: "num" }, [String(q.klineBars)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u5E03\u5C40\u6570"]),
        el("span", { class: "num" }, [String(q.layouts)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u56FE\u8868\u7A97\u53E3\u6570"]),
        el("span", { class: "num" }, [String(q.chartWindows)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u6BCF\u56FE\u6307\u6807\u6570"]),
        el("span", { class: "num" }, [String(q.indicatorsPerChart)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["Agent \u6B21\u6570 / \u6708"]),
        el("span", { class: "num" }, [String(q.agentChats)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u8B66\u62A5\u6761\u4EF6 / \u54C1\u79CD"]),
        el("span", { class: "num" }, [String(q.alertsPerSymbol)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u8B66\u62A5\u54C1\u79CD\u6570"]),
        el("span", { class: "num" }, [String(q.alertSymbols)])
      ]),
      el("div", { class: "row", style: { justifyContent: "space-between" } }, [
        el("span", { class: "page__sub" }, ["\u7B5B\u9009\u6761\u4EF6\u6570"]),
        el("span", { class: "num" }, [String(q.screenerConditions)])
      ])
    ];
  }
  function indicatorName(id) {
    return INDICATORS.find((i) => i.id === id)?.name ?? id;
  }
  function renderPlans() {
    const paid = tiers.filter((t) => t.id !== "free");
    if (!paid.length) {
      planHost.replaceChildren(el("div", { class: "empty" }, ["\u4F1A\u5458\u65B9\u6848\u52A0\u8F7D\u4E2D\u2026"]));
      return;
    }
    const currentTier = store.get().account.user?.tier ?? "free";
    planHost.replaceChildren(
      ...paid.map((t) => {
        const price = t.price[cycle];
        const isCurrent = t.id === currentTier;
        const discount = CYCLES.find((c) => c.id === cycle)?.discount;
        return el("div", { class: "card" }, [
          el("div", { class: "card__title" }, [
            t.name,
            el("span", { class: "sp" }, [t.tag])
          ]),
          el("div", { class: "row", style: { alignItems: "baseline", gap: "6px" } }, [
            el("span", { class: "stat__v num" }, [`\xA5${price.toFixed(2)}`]),
            discount ? el("span", { class: "tag tag--lock" }, [discount]) : el("span", { class: "tag" }, ["\u6807\u51C6\u4EF7"]),
            isCurrent ? el("span", { class: "tag" }, ["\u5F53\u524D\u6863\u4F4D"]) : null
          ]),
          cycle === "monthly" && t.price.intro > 0 ? el("div", { class: "row", style: { alignItems: "baseline", gap: "6px", marginTop: "2px" } }, [
            el("span", { class: "tag tag--lock" }, ["\u9650\u65F6\u6D3B\u52A8 \xB7 2 \u6298"]),
            el("span", { class: "num", style: { color: "var(--up)" } }, [`\u9996\u6708 \xA5${t.price.intro.toFixed(2)}`])
          ]) : null,
          el("div", { class: "col", style: { marginTop: "8px", gap: "2px" } }, planQuotaRows(t)),
          // 可用指标 / 可用功能：必须列全并且用中文名。
          // 之前这里只截前 10 个原始 id（home / quotes / kline …），
          // 数量还和上面的「功能清单 23 项」对不上 —— 用户没法比档位。
          el("div", { class: "page__sub", style: { marginTop: "8px" } }, [
            `\u53EF\u7528\u6307\u6807\uFF08${t.quota.indicators.length} \u9879\uFF09`
          ]),
          el(
            "div",
            { class: "row", style: { flexWrap: "wrap", gap: "4px" } },
            t.quota.indicators.map((id) => el("span", { class: "tag" }, [indicatorName(id)]))
          ),
          el("div", { class: "page__sub", style: { marginTop: "8px" } }, [
            `\u53EF\u7528\u529F\u80FD\uFF08${t.quota.features.length} \u9879\uFF09`
          ]),
          el(
            "div",
            { class: "row", style: { flexWrap: "wrap", gap: "4px" } },
            t.quota.features.map((f) => el("span", { class: "tag" }, [featureLabel(f)]))
          ),
          el("div", { style: { marginTop: "10px" } }, [
            el("button", {
              class: "btn btn--primary btn--sm",
              disabled: isCurrent,
              onclick: () => void subscribe2(t.id)
            }, [isCurrent ? "\u5DF2\u8BA2\u9605" : "\u8BA2\u9605"])
          ])
        ]);
      })
    );
  }
  async function subscribe2(tierId) {
    if (!store.get().account.token) {
      toast("\u8BF7\u5148\u767B\u5F55\u540E\u518D\u8BA2\u9605\u4F1A\u5458", "warn");
      return;
    }
    try {
      await store.purchaseTier(tierId, cycle);
      toast("\u8BA2\u9605\u6210\u529F", "ok");
      render24();
    } catch (e) {
      toast(`\u8BA2\u9605\u5931\u8D25\uFF1A${e.message}`, "warn");
    }
  }
  async function restore() {
    if (!store.get().account.token) {
      toast("\u8BF7\u5148\u767B\u5F55\u540E\u518D\u6062\u590D\u8D2D\u4E70", "warn");
      return;
    }
    try {
      const res = await api.restorePurchase();
      const user = res.user;
      if (user) {
        store.set({ account: { ...store.get().account, user } });
        const t = store.get().tiers.find((x) => x.id === user.tier) ?? store.get().tier;
        store.set({ tier: t });
      }
      toast("\u5DF2\u6062\u590D\u8D2D\u4E70\u8BB0\u5F55", "ok");
      render24();
    } catch (e) {
      toast(`\u6062\u590D\u8D2D\u4E70\u5931\u8D25\uFF1A${e.message}`, "warn");
    }
  }
  function settingsCard() {
    const settings = store.get().settings;
    const themeSeg = el("div", { class: "seg" });
    for (const t of [{ id: "dark", n: "\u6DF1\u8272" }, { id: "light", n: "\u6D45\u8272" }]) {
      themeSeg.append(
        el("button", {
          class: settings.theme === t.id ? "is-on" : "",
          onclick: () => {
            store.set({ settings: { ...store.get().settings, theme: t.id } });
            applyTheme(t.id);
            render24();
          }
        }, [t.n])
      );
    }
    const styleSel = el("select", { class: "select", "aria-label": "K \u7EBF\u6837\u5F0F" }, CANDLE_STYLES.map(
      (s) => el("option", { value: s.v, selected: s.v === settings.candleStyle }, [s.n])
    ));
    styleSel.addEventListener("change", () => {
      store.set({
        settings: {
          ...store.get().settings,
          candleStyle: styleSel.value
        }
      });
      toast("\u9ED8\u8BA4 K \u7EBF\u6837\u5F0F\u5DF2\u66F4\u65B0", "ok");
    });
    const indicatorRow = el(
      "div",
      { class: "row", style: { flexWrap: "wrap", gap: "4px" } },
      INDICATORS.map((ind) => {
        const on = settings.defaultIndicators.includes(ind.id);
        const unlocked = store.hasIndicator(ind.id);
        return el("span", {
          class: "chip" + (on ? " is-on" : "") + (unlocked ? "" : " tag--lock"),
          title: unlocked ? ind.name : `${ind.name}\uFF08\u5F53\u524D\u6863\u4F4D\u4E0D\u53EF\u7528\uFF09`,
          onclick: () => {
            if (!unlocked) {
              toast(`\u300C${ind.name}\u300D\u9700\u8981\u66F4\u9AD8\u6863\u4F4D\u4F1A\u5458`, "warn");
              return;
            }
            const cur = store.get().settings.defaultIndicators;
            const next = on ? cur.filter((x) => x !== ind.id) : [...cur, ind.id];
            store.set({ settings: { ...store.get().settings, defaultIndicators: next } });
            render24();
          }
        }, [ind.name]);
      })
    );
    return el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u8BBE\u7F6E"]),
      el("div", { class: "grid grid--2" }, [
        el("div", { class: "col" }, [
          el("div", { class: "row" }, [el("span", { class: "page__sub" }, ["\u4E3B\u9898"]), themeSeg]),
          el("div", { class: "row" }, [el("span", { class: "page__sub" }, ["\u9ED8\u8BA4 K \u7EBF\u6837\u5F0F"]), styleSel])
        ]),
        el("div", { class: "col" }, [
          el("div", { class: "page__sub" }, ["\u9ED8\u8BA4\u6307\u6807\uFF08\u70B9\u51FB\u5207\u6362\uFF09"]),
          indicatorRow
        ])
      ])
    ]);
  }
  function render24() {
    const user = store.get().account.user;
    const children = [];
    if (!user) {
      children.push(loginCard());
    } else {
      children.push(accountCard(user));
    }
    children.push(entitlementCard());
    children.push(testCard());
    children.push(
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, [
          "\u4F1A\u5458\u65B9\u6848",
          el("span", { class: "sp" }, ["Lite / Pro / Pro+ / Ultra"])
        ]),
        el("div", { class: "row", style: { marginBottom: "10px" } }, [
          el("span", { class: "page__sub" }, ["\u8BA1\u8D39\u5468\u671F"]),
          segCycle,
          el("span", { style: { flex: "1" } }),
          el("button", {
            class: "btn btn--sm",
            onclick: () => void restore()
          }, ["\u6062\u590D\u8D2D\u4E70"])
        ]),
        planHost
      ]),
      settingsCard()
    );
    body.replaceChildren(...children);
  }
  host.append(head, body);
  syncCycleSeg();
  renderPlans();
  try {
    tiers = await api.getTiers();
  } catch {
    tiers = store.get().tiers;
  }
  store.set({ tiers });
  try {
    testAccounts = await api.getTestAccounts();
  } catch {
    testAccounts = [];
  }
  render24();
  return () => void 0;
}
var CYCLES, CANDLE_STYLES;
var init_me = __esm({
  "src/pages/me.ts"() {
    "use strict";
    init_api();
    init_store();
    init_registry();
    init_quota();
    init_features();
    CYCLES = [
      { id: "monthly", name: "\u6309\u6708", discount: "" },
      { id: "quarterly", name: "\u6309\u5B63", discount: "9 \u6298" },
      { id: "yearly", name: "\u6309\u5E74", discount: "8 \u6298" }
    ];
    CANDLE_STYLES = [
      { v: "hollow", n: "\u7A7A\u5FC3\u8721\u70DB" },
      { v: "ohlc", n: "\u7F8E\u56FD\u7EBF" },
      { v: "area", n: "\u9762\u79EF\u56FE" },
      { v: "hidden", n: "\u9690\u85CF K \u7EBF" }
    ];
  }
});

// src/chart/intraday.ts
function defaultsFor(theme) {
  const T = themeOf(theme);
  return {
    rise: T.up,
    fall: T.down,
    grid: T.grid,
    text: T.textSub,
    avg: theme === "light" ? "#B45309" : "#E3A63C",
    base: T.crosshair
  };
}
function hhmm(ts) {
  const d = new Date(ts + 8 * 36e5);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
function intradayAvg(bars2) {
  let cumAmt = 0;
  let cumVol = 0;
  return bars2.map((b) => {
    const vol = Number(b.volume);
    const amt = Number(b.amount);
    if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(amt) || amt <= 0) return null;
    cumVol += vol * 100;
    cumAmt += amt;
    return cumVol > 0 ? cumAmt / cumVol : null;
  });
}
function intradayBounds(bars2, base) {
  let hi = base;
  let lo = base;
  for (const b of bars2) {
    for (const p of [b.open, b.high, b.low, b.close]) {
      if (!Number.isFinite(p) || p <= 0) continue;
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
  }
  if (!(hi > lo)) {
    hi = base * 1.01;
    lo = base * 0.99;
  }
  return { hi, lo };
}
function drawIntraday(canvas, bars2, style) {
  const usable = bars2.filter((b) => Number.isFinite(b.close) && b.close > 0);
  if (!usable.length) return false;
  const prevClose = Number(style.prevClose);
  const base = Number.isFinite(prevClose) && prevClose > 0 ? prevClose : usable[0].close;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const theme = style.theme ?? store.get().settings.theme;
  const s = { ...defaultsFor(theme), ...style };
  const plotW = w - PAD_L - PAD_R;
  const plotH = h - PAD_T - PAD_B;
  const priceH = plotH * (1 - VOLUME_AREA_RATIO);
  const volH = plotH - priceH;
  const { hi, lo } = intradayBounds(usable, base);
  const yOf = (p) => PAD_T + (hi - p) / (hi - lo) * priceH;
  const baseY = yOf(base);
  ctx.strokeStyle = s.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(PAD_T + priceH / 4 * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(PAD_L, y);
    ctx.lineTo(PAD_L + plotW, y);
    ctx.stroke();
  }
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = s.base;
  ctx.beginPath();
  ctx.moveTo(PAD_L, Math.round(baseY) + 0.5);
  ctx.lineTo(PAD_L + plotW, Math.round(baseY) + 0.5);
  ctx.stroke();
  ctx.restore();
  const n = usable.length;
  const xOf = (i) => PAD_L + (n === 1 ? plotW / 2 : plotW * i / (n - 1));
  let volMax = 0;
  for (const b of usable) volMax = Math.max(volMax, Number(b.volume) || 0);
  if (volMax > 0) {
    const bw = Math.max(1, plotW / n - 1);
    for (let i = 0; i < n; i++) {
      const b = usable[i];
      const v = Number(b.volume) || 0;
      if (!(v > 0)) continue;
      const bh = v / volMax * volH;
      ctx.fillStyle = b.close >= b.open ? s.rise : s.fall;
      ctx.globalAlpha = 0.32;
      ctx.fillRect(xOf(i) - bw / 2, PAD_T + priceH + volH - bh, bw, bh);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = s.text;
    ctx.font = '9px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("\u6210\u4EA4\u91CF", PAD_L + 2, PAD_T + priceH + 2);
  }
  const last = usable[n - 1].close;
  const up = last >= base;
  ctx.strokeStyle = up ? s.rise : s.fall;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  usable.forEach((b, i) => {
    const x = xOf(i);
    const y = yOf(b.close);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  const avgs = intradayAvg(usable);
  if (avgs.some((v) => v !== null)) {
    ctx.strokeStyle = s.avg;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < usable.length; i++) {
      const v = avgs[i];
      if (v === null) continue;
      const x = xOf(i);
      const y = yOf(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const hover = style.hoverIndex;
  if (hover !== null && hover !== void 0 && hover >= 0 && hover < n) {
    const hx = xOf(hover);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = s.base;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(hx) + 0.5, PAD_T);
    ctx.lineTo(Math.round(hx) + 0.5, PAD_T + plotH);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = up ? s.rise : s.fall;
    ctx.beginPath();
    ctx.arc(hx, yOf(usable[hover].close), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = s.text;
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const topPct = (hi - base) / base * 100;
  const bottomPct = (lo - base) / base * 100;
  ctx.fillText(`${topPct >= 0 ? "+" : ""}${topPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + 4);
  ctx.fillText("0.00%", PAD_L + plotW + 6, Math.min(PAD_T + priceH - 4, Math.max(PAD_T + 4, baseY)));
  ctx.fillText(`${bottomPct >= 0 ? "+" : ""}${bottomPct.toFixed(2)}%`, PAD_L + plotW + 6, PAD_T + priceH - 4);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const marks = [0, Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.5), Math.floor((n - 1) * 0.75), n - 1];
  for (const idx of marks) {
    const b = usable[idx];
    if (!b) continue;
    ctx.fillText(hhmm(b.t), xOf(idx), PAD_T + plotH + 4);
  }
  return true;
}
function attachIntradayHover(canvas, bars2, style, tooltip) {
  const usable = bars2.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const avgs = intradayAvg(usable);
  const onMove = (e) => {
    try {
      if (!usable.length) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = rect.width - PAD_L - PAD_R;
      const ratio = plotW > 0 ? (x - PAD_L) / plotW : 0;
      const idx = Math.max(0, Math.min(usable.length - 1, Math.round(ratio * (usable.length - 1))));
      drawIntraday(canvas, bars2, { ...style, hoverIndex: idx });
      const b = usable[idx];
      const avg = avgs[idx];
      tooltip.textContent = `${hhmm(b.t)}\u3000\u4EF7\u683C ${b.close.toFixed(2)}
\u5747\u4EF7 ${avg === null ? "\u2014" : avg.toFixed(2)}\u3000\u6210\u4EA4\u91CF ${Number(b.volume || 0).toLocaleString("zh-CN")} \u624B`;
      tooltip.style.display = "block";
      tooltip.style.left = `${Math.max(0, Math.min(x + TOOLTIP_OFFSET_X, rect.width - TOOLTIP_RESERVE_W))}px`;
      tooltip.style.top = `${Math.max(0, e.clientY - rect.top - TOOLTIP_OFFSET_Y)}px`;
    } catch (err) {
      console.error("[intraday] \u60AC\u6D6E\u8BFB\u6570\u5F02\u5E38", err);
    }
  };
  const onLeave = () => {
    try {
      tooltip.style.display = "none";
      drawIntraday(canvas, bars2, { ...style, hoverIndex: null });
    } catch (err) {
      console.error("[intraday] \u6E05\u9664\u60AC\u6D6E\u8BFB\u6570\u5F02\u5E38", err);
    }
  };
  canvas.addEventListener("mousemove", onMove);
  canvas.addEventListener("mouseleave", onLeave);
  return () => {
    canvas.removeEventListener("mousemove", onMove);
    canvas.removeEventListener("mouseleave", onLeave);
  };
}
var VOLUME_AREA_RATIO, TOOLTIP_OFFSET_X, TOOLTIP_OFFSET_Y, TOOLTIP_RESERVE_W, PAD_L, PAD_R, PAD_T, PAD_B;
var init_intraday = __esm({
  "src/chart/intraday.ts"() {
    "use strict";
    init_store();
    init_theme();
    VOLUME_AREA_RATIO = 0.26;
    TOOLTIP_OFFSET_X = 10;
    TOOLTIP_OFFSET_Y = 36;
    TOOLTIP_RESERVE_W = 180;
    PAD_L = 6;
    PAD_R = 54;
    PAD_T = 10;
    PAD_B = 18;
  }
});

// src/pages/f10.ts
function table(headers, rows, sort) {
  const host = el("div");
  const paint = (state = { ...DEFAULT_SORT }) => {
    const order = sort ? sortRows(sort.values.map((_, i) => i), state, (i, key) => sort.values[i][Number(key)] ?? null) : rows.map((_, i) => i);
    host.replaceChildren(
      el("div", { class: "tbl-wrap" }, [
        el("table", { class: "tbl tbl--mini" }, [
          sort ? sortableThead(sort.columns, state, (next) => paint(next)) : el("thead", {}, [el("tr", {}, headers.map((h) => el("th", {}, [h])))]),
          el("tbody", {}, order.map((i) => el("tr", {}, rows[i].map(
            (c) => el("td", {}, [typeof c === "string" ? c : c])
          ))))
        ])
      ])
    );
  };
  paint();
  return host;
}
function empty(text) {
  return el("div", { class: "empty" }, [text]);
}
function overviewBody(f) {
  const rows = [];
  const kv4 = (k, v) => {
    rows.push(el("div", { class: "stock__kv" }, [
      el("span", { class: "stock__k" }, [k]),
      el("span", { class: "stock__v num" }, [v])
    ]));
  };
  kv4("\u6240\u5C5E\u884C\u4E1A", f.industry || "\u2014");
  kv4("\u4E0A\u5E02\u65E5\u671F", f.listDate || "\u2014");
  kv4("\u603B\u80A1\u672C", fmtAmount(f.totalShares));
  kv4("\u6D41\u901A\u80A1\u672C", fmtAmount(f.floatShares));
  kv4("\u5458\u5DE5\u4EBA\u6570", f.employees === null ? "\u2014" : String(f.employees));
  kv4("\u5B98\u7F51", f.website || "\u2014");
  kv4("\u4E3B\u8425\u753B\u50CF", f.portrait?.text ? f.portrait.text.slice(0, 40) + "\u2026" : "\u2014");
  return el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, rows),
    f.mainBusiness ? el("div", { class: "stock__desc" }, [el("b", {}, ["\u4E3B\u8425\u4E1A\u52A1"]), el("span", {}, [f.mainBusiness])]) : null,
    f.portrait?.text ? el("div", { class: "stock__desc" }, [el("b", {}, ["\u4E3B\u8425\u753B\u50CF"]), el("span", {}, [f.portrait.text])]) : null
  ]);
}
function segmentBody(f) {
  if (!f.segments.length) return empty("\u4E0A\u6E38\u672A\u63D0\u4F9B\u4E1A\u52A1\u6784\u6210\u6570\u636E");
  const headers = ["\u7EF4\u5EA6", "\u540D\u79F0", "\u6536\u5165", "\u5360\u6BD4", "\u6BDB\u5229\u7387", "\u540C\u6BD4"];
  return table(
    headers,
    f.segments.map((s) => [
      s.typeLabel || s.type || "\u2014",
      s.name,
      fmtAmount(s.revenue),
      `${fmtNum(s.revenueRatio)}%`,
      s.grossMargin === null || s.grossMargin === void 0 ? "\u2014" : `${fmtNum(s.grossMargin)}%`,
      s.yoy === null || s.yoy === void 0 ? "\u2014" : `${s.yoy >= 0 ? "+" : ""}${fmtNum(s.yoy)}%`
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      values: f.segments.map((s) => [s.typeLabel || s.type || "", s.name, s.revenue, s.revenueRatio, s.grossMargin, s.yoy])
    }
  );
}
function holderBody(f) {
  if (!f.holders.length) return empty("\u4E0A\u6E38\u672A\u63D0\u4F9B\u80A1\u4E1C\u6570\u636E");
  const headers = ["\u7C7B\u578B", "\u80A1\u4E1C\u540D\u79F0", "\u6301\u80A1\u6570", "\u6301\u80A1\u6BD4\u4F8B", "\u8F83\u4E0A\u671F"];
  return table(
    headers,
    f.holders.map((h) => [
      h.kind,
      h.name,
      fmtAmount(h.shares),
      `${fmtNum(h.ratio)}%`,
      h.change === null || h.change === void 0 ? "\u2014" : `${h.change >= 0 ? "+" : ""}${fmtNum(h.change)}%`
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      values: f.holders.map((h) => [h.kind, h.name, h.shares, h.ratio, h.change])
    }
  );
}
function capitalBody(f, news) {
  const events = news.filter((n) => CAPITAL_KEYWORDS.some((k) => n.title.includes(k)));
  const head = [
    el("div", { class: "stock__desc" }, [
      el("b", {}, ["\u8BF4\u660E"]),
      el("span", {}, ["\u4E0A\u6E38\u672A\u63D0\u4F9B\u7ED3\u6784\u5316\u7684\u8D44\u672C\u8FD0\u4F5C\u4E8B\u4EF6\u5E93\uFF0C\u8FD9\u91CC\u6309\u516C\u544A/\u8D44\u8BAF\u6807\u9898\u4E2D\u7684\u5E76\u8D2D\u3001\u589E\u53D1\u3001\u56DE\u8D2D\u7B49\u5173\u952E\u8BCD\u7B5B\u9009\u3002"])
    ])
  ];
  if (!events.length) {
    head.push(empty("\u672A\u68C0\u7D22\u5230\u76F8\u5173\u8D44\u672C\u8FD0\u4F5C\u4E8B\u4EF6"));
    return el("div", { class: "col" }, head);
  }
  head.push(el("div", { class: "col" }, events.slice(0, 20).map(
    (n) => el("div", { class: "stock__news" }, [
      el("div", { class: "stock__newst" }, [n.title]),
      el("div", { class: "page__sub" }, [
        `${n.source || "\u2014"} \xB7 ${new Date(n.publishedAt).toLocaleDateString("zh-CN")}`
      ])
    ])
  )));
  return el("div", { class: "col" }, head);
}
function financialBody(f) {
  if (!f.periods.length) return empty("\u4E0A\u6E38\u672A\u63D0\u4F9B\u8D22\u62A5\u6570\u636E");
  const headers = ["\u62A5\u544A\u671F", "\u8425\u4E1A\u6536\u5165", "\u540C\u6BD4", "\u51C0\u5229\u6DA6", "\u540C\u6BD4", "\u6BDB\u5229\u7387", "\u51C0\u5229\u7387", "ROE", "\u8D1F\u503A\u7387"];
  return table(
    headers,
    f.periods.map((p) => [
      p.period,
      fmtAmount(p.revenue),
      p.revenueYoy === null ? "\u2014" : `${p.revenueYoy >= 0 ? "+" : ""}${fmtNum(p.revenueYoy)}%`,
      fmtAmount(p.netProfit),
      p.netProfitYoy === null ? "\u2014" : `${p.netProfitYoy >= 0 ? "+" : ""}${fmtNum(p.netProfitYoy)}%`,
      p.grossMargin === null ? "\u2014" : `${fmtNum(p.grossMargin)}%`,
      p.netMargin === null ? "\u2014" : `${fmtNum(p.netMargin)}%`,
      p.roe === null ? "\u2014" : `${fmtNum(p.roe)}%`,
      p.debtRatio === null ? "\u2014" : `${fmtNum(p.debtRatio)}%`
    ]),
    {
      columns: idxCols(headers, [0]),
      values: f.periods.map((p) => [
        p.period,
        p.revenue,
        p.revenueYoy,
        p.netProfit,
        p.netProfitYoy,
        p.grossMargin,
        p.netMargin,
        p.roe,
        p.debtRatio
      ])
    }
  );
}
function peersBody(f) {
  if (!f.peers.length) return empty("\u4E0A\u6E38\u672A\u63D0\u4F9B\u540C\u884C\u5BF9\u6BD4\u6570\u636E");
  const headers = ["\u540D\u79F0", "\u4EE3\u7801", "\u5E02\u76C8\u7387", "\u5E02\u51C0\u7387", "\u6DA8\u8DCC\u5E45", "\u603B\u5E02\u503C"];
  return table(
    headers,
    f.peers.map((p) => [
      p.name,
      p.code,
      // 负市盈率 = 亏损，直接给数字没法比较，也容易被当成「低估值」
      p.pe === null || p.pe === void 0 ? "\u2014" : p.pe < 0 ? "\u4E8F\u635F" : fmtNum(p.pe),
      fmtOrDash(p.pb),
      `${p.pct >= 0 ? "+" : ""}${fmtNum(p.pct)}%`,
      fmtAmount(p.marketCap)
    ]),
    {
      columns: idxCols(headers, [0, 1]),
      // 负 PE 是亏损，排序时应排末尾（不能当「低估值」排最前），故传 null
      values: f.peers.map((p) => [p.name, p.code, p.pe !== null && p.pe < 0 ? null : p.pe, p.pb, p.pct, p.marketCap])
    }
  );
}
function forcesBody(f) {
  return el("div", { class: "col" }, FORCES.map((d) => {
    const v = f.fiveForces?.[d.key] ?? 0;
    return el("div", { class: "stock__force" }, [
      el("div", { class: "row" }, [
        el("b", {}, [d.name]),
        el("span", { style: { flex: "1" } }),
        el("span", { class: "page__sub num" }, [`${Math.round(v)} / 100`])
      ]),
      el("div", { class: "stock__bar" }, [
        el("div", { class: "stock__barfill", style: { width: `${Math.max(0, Math.min(100, v))}%` } })
      ]),
      el("div", { class: "page__sub" }, [d.desc])
    ]);
  }));
}
function trendBody(f) {
  if (!f.periods.length) return empty("\u4E0A\u6E38\u672A\u63D0\u4F9B\u8D22\u62A5\u6570\u636E");
  const canvas = el("canvas", { style: { width: "100%", height: "150px", display: "block" } });
  const box = el("div", { class: "canvasbox" }, [
    canvas,
    el("div", { class: "canvasbox__empty" }, ["\u6682\u65E0\u8DB3\u591F\u62A5\u544A\u671F\u6570\u636E"])
  ]);
  const ps = [...f.periods].reverse();
  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, rect.width || 320);
    const h = 150;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const values = ps.map((p) => p.revenue ?? 0);
    const profits = ps.map((p) => p.netProfit ?? 0);
    const max = Math.max(1, ...values.map(Math.abs), ...profits.map(Math.abs));
    const bw = Math.max(3, (w - 24) / ps.length - 4);
    const y = (v) => h - 20 - Math.abs(v) / max * (h - 40);
    const zero = y(0);
    const T = themeOf(store.get().settings.theme);
    ctx.strokeStyle = T.axis;
    ctx.beginPath();
    ctx.moveTo(0, zero);
    ctx.lineTo(w, zero);
    ctx.stroke();
    ps.forEach((p, i) => {
      const x = 12 + i * ((w - 24) / ps.length);
      ctx.fillStyle = T.primary;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x, y(p.revenue ?? 0), bw, Math.abs(zero - y(p.revenue ?? 0)));
      ctx.globalAlpha = 1;
      ctx.fillStyle = (p.netProfit ?? 0) >= 0 ? T.up : T.down;
      ctx.fillRect(x + bw + 1, y(p.netProfit ?? 0), bw, Math.abs(zero - y(p.netProfit ?? 0)));
    });
    ctx.fillStyle = T.textSub;
    ctx.font = "10px sans-serif";
    ctx.fillText("\u84DD=\u8425\u6536  \u7EA2/\u7EFF=\u51C0\u5229", 10, 12);
    if (ps.length) {
      ctx.fillText(ps[0].period, 12, h - 4);
      const last = ps[ps.length - 1].period;
      ctx.fillText(last, w - 10 - ctx.measureText(last).width, h - 4);
    }
    box.querySelector(".canvasbox__empty")?.classList.add("is-hidden");
  };
  requestAnimationFrame(draw);
  return el("div", { class: "col" }, [box]);
}
function announcementBody(news) {
  if (!news.length) return empty("\u6682\u65E0\u5173\u8054\u516C\u544A");
  return el("div", { class: "col" }, news.slice(0, 30).map(
    (n) => el("div", { class: "stock__news" }, [
      el("div", { class: "stock__newst" }, [n.title]),
      el("div", { class: "page__sub" }, [
        `${n.source || "\u2014"} \xB7 ${new Date(n.publishedAt).toLocaleDateString("zh-CN")}`
      ])
    ])
  ));
}
function buildF10Card(input) {
  let tab = "overview";
  const body = el("div", { class: "col" });
  const tabs = el("div", { class: "seg seg--wrap" });
  const paint = () => {
    if (!input.fundamentals) {
      body.replaceChildren(empty(input.error ? `\u57FA\u672C\u9762\u6682\u4E0D\u53EF\u7528\uFF1A${input.error}` : "\u57FA\u672C\u9762\u6682\u4E0D\u53EF\u7528"));
      return;
    }
    const f = input.fundamentals;
    switch (tab) {
      case "overview":
        body.replaceChildren(overviewBody(f));
        break;
      case "segment":
        body.replaceChildren(segmentBody(f));
        break;
      case "holder":
        body.replaceChildren(holderBody(f));
        break;
      case "capital":
        body.replaceChildren(capitalBody(f, input.news));
        break;
      case "financial":
        body.replaceChildren(financialBody(f));
        break;
      case "peers":
        body.replaceChildren(peersBody(f));
        break;
      case "forces":
        body.replaceChildren(forcesBody(f));
        break;
      case "trend":
        body.replaceChildren(trendBody(f));
        break;
      case "announcement":
        body.replaceChildren(announcementBody(input.news));
        break;
    }
  };
  for (const t of TABS) {
    const btn = el("button", {
      class: t.id === tab ? "is-on" : "",
      onclick: () => {
        tab = t.id;
        tabs.querySelectorAll("button").forEach((b) => b.classList.remove("is-on"));
        btn.classList.add("is-on");
        paint();
      }
    }, [t.name]);
    tabs.append(btn);
  }
  paint();
  return el("div", { class: "card card--f10" }, [
    el("div", { class: "card__title" }, ["F10"]),
    tabs,
    body
  ]);
}
var idxCols, TABS, CAPITAL_KEYWORDS, FORCES;
var init_f10 = __esm({
  "src/pages/f10.ts"() {
    "use strict";
    init_store();
    init_tableSort();
    init_sortableTable();
    init_table();
    init_theme();
    idxCols = (labels, textIdx = [0]) => labels.map((label, i) => ({ key: String(i), label, dir: textIdx.includes(i) ? "asc" : "desc" }));
    TABS = [
      { id: "overview", name: "\u6982\u89C8" },
      { id: "segment", name: "\u4E1A\u52A1\u6784\u6210" },
      { id: "holder", name: "\u80A1\u4E1C\u4E0E\u6CBB\u7406" },
      { id: "capital", name: "\u8D44\u672C\u8FD0\u4F5C" },
      { id: "financial", name: "\u8D22\u52A1\u4F53\u68C0" },
      { id: "peers", name: "\u540C\u884C\u5BF9\u6BD4" },
      { id: "forces", name: "\u4E94\u529B\u8BC4\u5206" },
      { id: "trend", name: "\u5386\u53F2\u8D8B\u52BF" },
      { id: "announcement", name: "\u516C\u544A\u4E8B\u4EF6" }
    ];
    CAPITAL_KEYWORDS = ["\u91CD\u7EC4", "\u6536\u8D2D", "\u5E76\u8D2D", "\u589E\u53D1", "\u5B9A\u589E", "\u56DE\u8D2D", "\u51CF\u6301", "\u589E\u6301", "\u4E2D\u6807", "\u6295\u8D44", "\u80A1\u6743", "\u5206\u62C6", "\u8981\u7EA6"];
    FORCES = [
      { key: "supplier", name: "\u4F9B\u5E94\u5546\u8BAE\u4EF7\u80FD\u529B", desc: "\u4E0A\u6E38\u662F\u5426\u5BB9\u6613\u538B\u4EF7" },
      { key: "buyer", name: "\u8D2D\u4E70\u8005\u8BAE\u4EF7\u80FD\u529B", desc: "\u4E0B\u6E38\u662F\u5426\u5BB9\u6613\u538B\u4EF7" },
      { key: "rival", name: "\u540C\u4E1A\u7ADE\u4E89\u7A0B\u5EA6", desc: "\u884C\u4E1A\u5185\u5377\u5F97\u6709\u591A\u72E0" },
      { key: "substitute", name: "\u66FF\u4EE3\u54C1\u5A01\u80C1", desc: "\u662F\u5426\u5BB9\u6613\u88AB\u65B0\u4EA7\u54C1\u66FF\u4EE3" },
      { key: "entrant", name: "\u65B0\u8FDB\u5165\u8005\u5A01\u80C1", desc: "\u662F\u5426\u5BB9\u6613\u88AB\u65B0\u73A9\u5BB6\u62A2\u4EFD\u989D" }
    ];
  }
});

// src/ui/svgchart.ts
function svg(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
function validPairs(values) {
  return values.map((v, i) => ({ i, v })).filter((x) => x.v !== null && x.v !== void 0 && Number.isFinite(x.v));
}
function frame() {
  return {
    x: (i, total) => PAD + i / Math.max(total - 1, 1) * (W - 2 * PAD),
    // span 由调用方的 `max - min || 1` 保证 ≥1，无需重复兜底
    y: (v, min, span) => H - PAD - (v - min) / span * (H - 2 * PAD)
  };
}
function barChart(labels, series) {
  const root2 = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: String(H), preserveAspectRatio: "none" });
  const all = series.flatMap((s) => validPairs(s.values).map((x) => x.v));
  if (!all.length || !labels.length) return root2;
  const min = Math.min(0, ...all);
  const max = Math.max(0, ...all);
  const span = max - min || 1;
  const g = frame();
  const zero = g.y(0, min, span);
  const groupW = (W - 2 * PAD) / labels.length;
  const barW = Math.max(2, (groupW - 4) / Math.max(series.length, 1));
  root2.append(svg("line", { x1: String(PAD), y1: String(zero), x2: String(W - PAD), y2: String(zero), stroke: "var(--outline)", "stroke-width": "1" }));
  series.forEach((s, si) => {
    validPairs(s.values).forEach(({ i, v }) => {
      const y = g.y(v, min, span);
      const x = PAD + i * groupW + 2 + si * barW;
      root2.append(svg("rect", {
        x: x.toFixed(1),
        y: Math.min(y, zero).toFixed(1),
        width: (barW - 1).toFixed(1),
        height: Math.max(Math.abs(zero - y), 0.5).toFixed(1),
        fill: s.color,
        opacity: "0.85",
        rx: "1"
      }));
    });
  });
  return root2;
}
function lineChart(labels, series) {
  const root2 = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: String(H), preserveAspectRatio: "none" });
  if (!labels.length) return root2;
  const g = frame();
  series.forEach((s) => {
    const pairs = validPairs(s.values);
    if (pairs.length < 2) return;
    const vals = pairs.map((x) => x.v);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pts = pairs.map(({ i, v }) => `${g.x(i, labels.length).toFixed(1)},${g.y(v, min, span).toFixed(1)}`).join(" ");
    root2.append(svg("polyline", { points: pts, fill: "none", stroke: s.color, "stroke-width": "1.6" }));
  });
  return root2;
}
function radarChart(items) {
  const root2 = svg("svg", {
    viewBox: `0 0 ${RADAR_SIZE} ${RADAR_SIZE}`,
    width: String(RADAR_SIZE),
    height: String(RADAR_SIZE)
  });
  if (items.length < 3) return root2;
  const cx = RADAR_SIZE / 2;
  const cy = RADAR_SIZE / 2;
  const angle = (i) => Math.PI * 2 * i / items.length - Math.PI / 2;
  const pt = (i, r) => [
    cx + Math.cos(angle(i)) * r,
    cy + Math.sin(angle(i)) * r
  ];
  for (const ratio of [0.33, 0.66, 1]) {
    const pts = items.map((_, i) => pt(i, RADAR_R * ratio).map((n) => n.toFixed(1)).join(",")).join(" ");
    root2.append(svg("polygon", { points: pts, fill: "none", stroke: "var(--outline)", "stroke-width": "1" }));
  }
  items.forEach((_, i) => {
    const [x, y] = pt(i, RADAR_R);
    root2.append(svg("line", { x1: String(cx), y1: String(cy), x2: x.toFixed(1), y2: y.toFixed(1), stroke: "var(--outline)" }));
  });
  const dataPts = items.map((it, i) => {
    const v = Math.max(0, Math.min(100, Number(it.value) || 0));
    return pt(i, v / 100 * RADAR_R).map((n) => n.toFixed(1)).join(",");
  }).join(" ");
  root2.append(svg("polygon", {
    points: dataPts,
    fill: "var(--accent)",
    "fill-opacity": "0.25",
    stroke: "var(--accent)",
    "stroke-width": "1.6"
  }));
  items.forEach((it, i) => {
    const [x, y] = pt(i, RADAR_R + 10);
    const text = svg("text", {
      x: x.toFixed(1),
      y: (y + 3).toFixed(1),
      "text-anchor": "middle",
      fill: "var(--text-3)",
      "font-size": "10"
    });
    text.textContent = it.label;
    root2.append(text);
  });
  return root2;
}
function chartLegend(series) {
  const wrap = document.createElement("div");
  wrap.className = "row";
  wrap.style.cssText = "gap:12px;flex-wrap:wrap;justify-content:center";
  for (const s of series) {
    const item = document.createElement("span");
    item.className = "page__sub";
    const dot = document.createElement("span");
    dot.style.cssText = `display:inline-block;width:8px;height:8px;border-radius:50%;background:${s.color};margin-right:4px`;
    item.append(dot, document.createTextNode(s.name));
    wrap.append(item);
  }
  return wrap;
}
var W, H, PAD, RADAR_SIZE, RADAR_R;
var init_svgchart = __esm({
  "src/ui/svgchart.ts"() {
    "use strict";
    W = 260;
    H = 92;
    PAD = 6;
    RADAR_SIZE = 132;
    RADAR_R = 48;
  }
});

// src/pages/dtFinance.ts
function cell(v, kind) {
  if (v === null || v === void 0 || !Number.isFinite(v)) return "\u2014";
  if (kind === "pct") return fmtNum(v, 2) + "%";
  if (kind === "money") return fmtOrDash(v, 2);
  return fmtNum(v, 2);
}
function table2(headers, rows) {
  const columns = headers.map((label, i) => ({
    key: String(i),
    label,
    dir: i === 0 ? "asc" : "desc"
  }));
  const host = el("div");
  const paint = (state = { key: "0", dir: "asc" }) => {
    const order = sortRows(rows.map((_, i) => i), state, (i, key) => {
      const v = rows[i][Number(key)];
      return v === null || v === void 0 || v === "" ? null : v;
    });
    host.replaceChildren(
      el("div", { class: "tbl-wrap" }, [
        el("table", { class: "tbl tbl--mini" }, [
          sortableThead(columns, state, (next) => paint(next)),
          el("tbody", {}, order.map((i) => el("tr", {}, rows[i].map(
            (c) => el("td", { class: typeof c === "number" ? "num" : "" }, [c === null || c === void 0 ? "\u2014" : String(c)])
          ))))
        ])
      ])
    );
  };
  paint();
  return host;
}
function kvList(items) {
  return el("div", { class: "col" }, items.map(
    ([k, v]) => el("div", { class: "row", style: { justifyContent: "space-between", gap: "12px", padding: "2px 0" } }, [
      el("span", { class: "page__sub" }, [k]),
      el("span", { class: "num" }, [v])
    ])
  ));
}
function shortPeriod(p) {
  return /^\d{8}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4, 6)}-${p.slice(6)}` : p;
}
function indicatorsBody(t) {
  if (!t?.rows?.length) return el("div", { class: "empty" }, ["\u8D22\u52A1\u6307\u6807\u6682\u65E0\u6570\u636E"]);
  const head = ["\u6307\u6807", ...t.periods.map(shortPeriod)];
  const rows = t.rows.map((r) => [
    r.label,
    ...t.periods.map((_, i) => cell(r.values?.[i], r.kind))
  ]);
  return el("div", { class: "col" }, [
    el("div", { class: "page__sub" }, [`\u62A5\u8868\u671F ${t.periods.length} \u671F \xB7 \u6765\u6E90 ${t.source || "local_panel"}`]),
    table2(head, rows)
  ]);
}
function diagnoseBody(d) {
  if (!d) return el("div", { class: "empty" }, ["\u8D22\u52A1\u8BCA\u65AD\u6682\u65E0\u6570\u636E"]);
  const dims = Object.entries(d.dims ?? {}).map(([k, v]) => [DIM_NAMES[k] || k, cell(v, "pct")]);
  const detail = Object.entries(d.detail ?? {}).map(([k, v]) => {
    const names = {
      roe_ttm: "ROE(TTM)",
      roe_period: "ROE(\u62A5\u544A\u671F)",
      gp_margin: "\u6BDB\u5229\u7387",
      np_margin: "\u51C0\u5229\u7387",
      rev_yoy: "\u8425\u6536\u540C\u6BD4",
      np_yoy: "\u51C0\u5229\u540C\u6BD4",
      debt_ratio: "\u8D44\u4EA7\u8D1F\u503A\u7387",
      current_ratio: "\u6D41\u52A8\u6BD4\u7387",
      ocf_to_np: "\u7ECF\u8425\u73B0\u91D1\u6D41/\u51C0\u5229",
      asset_turnover: "\u603B\u8D44\u4EA7\u5468\u8F6C\u7387"
    };
    return [names[k] || k, cell(v)];
  });
  const dimItems = Object.entries(d.dims ?? {}).map(([k, v]) => ({ label: DIM_NAMES[k] || k, value: v }));
  return el("div", { class: "col" }, [
    el("div", { class: "row", style: { alignItems: "baseline", gap: "12px" } }, [
      el("span", { class: "stat__v" }, [cell(d.score)]),
      el("span", { class: "page__sub" }, [`/ 100 \u7EFC\u5408\u8BC4\u5206 \xB7 ${d.period}`])
    ]),
    el("div", { class: "row", style: { justifyContent: "center" } }, [radarChart(dimItems)]),
    el("div", { class: "grid grid--2" }, [kvList(dims), kvList(detail)])
  ]);
}
function trendBody2(card2) {
  const t = card2?.trend;
  const periods = t?.periods ?? [];
  if (!periods.length) return el("div", { class: "empty" }, ["\u6210\u957F\u8D8B\u52BF\u6682\u65E0\u6570\u636E"]);
  const rows = [];
  const series = [
    { key: "rev_ttm_yi", label: "\u8425\u6536TTM(\u4EBF)" },
    { key: "np_ttm_yi", label: "\u51C0\u5229TTM(\u4EBF)" },
    { key: "roe_ttm", label: "ROE(TTM)%" },
    { key: "gp_margin", label: "\u6BDB\u5229\u7387%", kind: "pct" },
    { key: "np_margin", label: "\u51C0\u5229\u7387%", kind: "pct" },
    { key: "rev_yoy", label: "\u8425\u6536\u540C\u6BD4%", kind: "pct" },
    { key: "np_yoy", label: "\u51C0\u5229\u540C\u6BD4%", kind: "pct" },
    { key: "eps", label: "\u6BCF\u80A1\u6536\u76CA" }
  ];
  const raw = t ?? {};
  for (const s of series) {
    const vals = raw[s.key];
    if (Array.isArray(vals)) rows.push([s.label, ...periods.map((_, i) => cell(vals[i], s.kind))]);
  }
  const rev = raw.rev_ttm_yi || [];
  const np = raw.np_ttm_yi || [];
  const roe = raw.roe_ttm || raw.roe || [];
  const gp = raw.gp_margin || [];
  const npMargin = raw.np_margin || [];
  return el("div", { class: "col" }, [
    barChart(periods, [
      { name: "\u8425\u6536TTM(\u4EBF)", color: "var(--accent)", values: rev },
      { name: "\u51C0\u5229TTM(\u4EBF)", color: "#f59e0b", values: np }
    ]),
    lineChart(periods, [
      { name: "ROE", color: "#34d399", values: roe },
      { name: "\u6BDB\u5229\u7387", color: "#60a5fa", values: gp },
      { name: "\u51C0\u5229\u7387", color: "#f472b6", values: npMargin }
    ]),
    chartLegend([
      { name: "\u8425\u6536TTM", color: "var(--accent)" },
      { name: "\u51C0\u5229TTM", color: "#f59e0b" },
      { name: "ROE", color: "#34d399" },
      { name: "\u6BDB\u5229\u7387", color: "#60a5fa" },
      { name: "\u51C0\u5229\u7387", color: "#f472b6" }
    ]),
    table2(["\u6307\u6807", ...periods.map(shortPeriod)], rows)
  ]);
}
function valuationBody(card2) {
  if (!card2) return el("div", { class: "empty" }, ["\u4F30\u503C\u6570\u636E\u6682\u65E0"]);
  const v = card2.valuation ?? {};
  const latest = card2.latest ?? {};
  return el("div", { class: "grid grid--2" }, [
    kvList([
      ["\u73B0\u4EF7", cell(v.price)],
      ["PE(TTM)", cell(v.pe_ttm)],
      ["PB", cell(v.pb)],
      ["PS(TTM)", cell(v.ps_ttm)],
      ["\u6BCF\u80A1\u8425\u6536", cell(v.rev_per_share)],
      ["\u6BCF\u80A1\u6536\u76CATTM", cell(v.eps_ttm)]
    ]),
    kvList([
      ["\u603B\u8D44\u4EA7(\u4EBF)", cell(latest.total_assets_yi)],
      ["\u51C0\u8D44\u4EA7(\u4EBF)", cell(latest.total_equity_yi)],
      ["\u5F52\u6BCD\u51C0\u5229(\u4EBF)", cell(latest.np_parent_yi)],
      ["\u8425\u6536TTM(\u4EBF)", cell(latest.rev_ttm_yi)],
      ["\u51C0\u5229TTM(\u4EBF)", cell(latest.np_ttm_yi)],
      ["\u80A1\u4E1C\u6237\u6570", cell(latest.holders)]
    ])
  ]);
}
function dupontBody(d) {
  if (!d?.periods?.length) return el("div", { class: "empty" }, ["\u675C\u90A6\u5206\u6790\u6682\u65E0\u6570\u636E"]);
  const rows = [
    ["ROE%", ...d.periods.map((_, i) => cell(d.roe?.[i], "pct"))],
    ["\u9500\u552E\u51C0\u5229\u7387%", ...d.periods.map((_, i) => cell(d.npm?.[i], "pct"))],
    ["\u603B\u8D44\u4EA7\u5468\u8F6C\u7387", ...d.periods.map((_, i) => cell(d.turnover?.[i]))],
    ["\u6743\u76CA\u4E58\u6570", ...d.periods.map((_, i) => cell(d.equity_mult?.[i]))]
  ];
  return el("div", { class: "col" }, [
    el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [d.driver_desc || d.driver || ""]),
    lineChart(d.periods, [
      { name: "ROE", color: "var(--accent)", values: d.roe ?? [] },
      { name: "\u9500\u552E\u51C0\u5229\u7387", color: "#f59e0b", values: d.npm ?? [] }
    ]),
    chartLegend([{ name: "ROE", color: "var(--accent)" }, { name: "\u9500\u552E\u51C0\u5229\u7387", color: "#f59e0b" }]),
    table2(["\u6307\u6807", ...d.periods.map(shortPeriod)], rows)
  ]);
}
function rowsBody(data) {
  if (!data?.rows?.length) return el("div", { class: "empty" }, ["\u6682\u65E0\u6570\u636E"]);
  const rev = data.rows.find((r) => r.key === "rev_q")?.values ?? [];
  const np = data.rows.find((r) => r.key === "np_q")?.values ?? [];
  const periods = data.periods ?? [];
  return el("div", { class: "col" }, [
    barChart(periods, [
      { name: "\u8425\u4E1A\u603B\u6536\u5165(\u4EBF)", color: "var(--accent)", values: rev },
      { name: "\u5F52\u6BCD\u51C0\u5229(\u4EBF)", color: "#f59e0b", values: np }
    ]),
    chartLegend([{ name: "\u8425\u4E1A\u603B\u6536\u5165", color: "var(--accent)" }, { name: "\u5F52\u6BCD\u51C0\u5229", color: "#f59e0b" }]),
    ...data.note ? [el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [data.note])] : [],
    table2(
      ["\u6307\u6807", ...periods.map(shortPeriod)],
      data.rows.map((r) => [r.label, ...periods.map((_, i) => cell(r.values?.[i], r.kind))])
    )
  ]);
}
function changesBody(t) {
  if (!t?.rows?.length || t.periods.length < 2) return el("div", { class: "empty" }, ["\u81F3\u5C11\u4E24\u671F\u6570\u636E\u624D\u80FD\u8BA1\u7B97\u53D8\u52A8"]);
  const rows = t.rows.map((r) => {
    const last = r.values?.[r.values.length - 1];
    const prev = r.values?.[r.values.length - 2];
    if (last == null || prev == null || !Number.isFinite(last) || !Number.isFinite(prev) || prev === 0) return null;
    const pct2 = (last - prev) / Math.abs(prev) * 100;
    return { label: r.label, pct: pct2, magnitude: Math.abs(pct2) };
  }).filter((x) => x !== null).sort((a, b) => b.magnitude - a.magnitude).slice(0, 12);
  if (!rows.length) return el("div", { class: "empty" }, ["\u65E0\u53EF\u8BA1\u7B97\u7684\u6709\u6548\u53D8\u52A8"]);
  return el("div", { class: "col" }, [
    el("div", { class: "page__sub" }, [`${shortPeriod(t.periods[t.periods.length - 2])} \u2192 ${shortPeriod(t.periods[t.periods.length - 1])} \u73AF\u6BD4\u53D8\u52A8`]),
    table2(["\u6307\u6807", "\u73AF\u6BD4"], rows.map((r) => [r.label, (r.pct >= 0 ? "+" : "") + cell(r.pct, "pct")]))
  ]);
}
function balanceBody(d) {
  if (!d?.periods?.length) return el("div", { class: "empty" }, ["\u8D44\u4EA7\u8D1F\u503A\u6682\u65E0\u6570\u636E"]);
  const ratioItems = Object.entries(d.ratios ?? {}).map(([k, v]) => {
    const names = {
      current_assets_pct: "\u6D41\u52A8\u8D44\u4EA7\u5360\u6BD4",
      current_liab_pct: "\u6D41\u52A8\u8D1F\u503A\u5360\u6BD4",
      debt_ratio: "\u8D44\u4EA7\u8D1F\u503A\u7387",
      current_ratio: "\u6D41\u52A8\u6BD4\u7387",
      quick_ratio: "\u901F\u52A8\u6BD4\u7387"
    };
    return [names[k] || k, cell(v, k.endsWith("_pct") || k === "debt_ratio" ? "pct" : "")];
  });
  const pick = (key) => (d.rows ?? []).find((r) => r.key === key)?.values ?? [];
  return el("div", { class: "col" }, [
    barChart(d.periods, [
      { name: "\u603B\u8D44\u4EA7", color: "var(--accent)", values: pick("ta") },
      { name: "\u603B\u8D1F\u503A", color: "#f87171", values: pick("tl") },
      { name: "\u51C0\u8D44\u4EA7", color: "#34d399", values: pick("te") }
    ]),
    chartLegend([
      { name: "\u603B\u8D44\u4EA7", color: "var(--accent)" },
      { name: "\u603B\u8D1F\u503A", color: "#f87171" },
      { name: "\u51C0\u8D44\u4EA7", color: "#34d399" }
    ]),
    kvList(ratioItems),
    table2(
      ["\u79D1\u76EE", ...d.periods.map(shortPeriod)],
      (d.rows ?? []).map((r) => [r.label, ...d.periods.map((_, i) => cell(r.values?.[i], r.kind))])
    )
  ]);
}
function cashflowBody(d) {
  if (!d?.periods?.length) return el("div", { class: "empty" }, ["\u73B0\u91D1\u6D41\u6682\u65E0\u6570\u636E"]);
  const q = d.quality ?? {};
  const items = [
    ["\u7ECF\u8425\u73B0\u91D1\u6D41/\u51C0\u5229", cell(q.ocf_to_np)],
    ["\u9500\u552E\u73B0\u91D1\u6BD4\u7387", cell(q.cash_recovery, "pct")],
    ["\u9500\u552E\u6536\u73B0/\u8425\u6536", cell(q.sales_cash_to_rev, "pct")],
    ["\u6BCF\u80A1\u73B0\u91D1\u6D41", cell(q.cf_per_share)],
    ["\u7ECF\u8425\u73B0\u91D1\u6D41TTM(\u4EBF)", cell(q.ocf_ttm_yi)]
  ];
  const pick = (key) => (d.rows ?? []).find((r) => r.key === key)?.values ?? [];
  return el("div", { class: "col" }, [
    barChart(d.periods, [
      { name: "\u7ECF\u8425\u73B0\u91D1\u6D41", color: "var(--accent)", values: pick("ocf_q") },
      { name: "\u8D44\u672C\u5F00\u652F", color: "#f87171", values: pick("capex_q") },
      { name: "\u81EA\u7531\u73B0\u91D1\u6D41", color: "#34d399", values: pick("fcf_q") }
    ]),
    chartLegend([
      { name: "\u7ECF\u8425\u73B0\u91D1\u6D41", color: "var(--accent)" },
      { name: "\u8D44\u672C\u5F00\u652F", color: "#f87171" },
      { name: "\u81EA\u7531\u73B0\u91D1\u6D41", color: "#34d399" }
    ]),
    kvList(items),
    ...d.note ? [el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [d.note])] : [],
    table2(
      ["\u6307\u6807", ...d.periods.map(shortPeriod)],
      (d.rows ?? []).map((r) => [r.label, ...d.periods.map((_, i) => cell(r.values?.[i], r.kind))])
    )
  ]);
}
function volumeBody(d) {
  const latest = d?.latest;
  if (!d?.periods?.length) return el("div", { class: "empty" }, ["\u672C\u5730\u91CF\u4EF7\u6682\u65E0\u6570\u636E"]);
  const items = [
    ["\u5468\u671F", shortPeriod(String(latest?.period ?? ""))],
    ["\u6536\u76D8", cell(latest?.close)],
    ["\u6DA8\u8DCC\u5E45", cell(latest?.chg_pct, "pct")],
    ["\u653E\u91CF\u500D\u6570", cell(latest?.vol_ratio)],
    ["\u6210\u4EA4\u989D(\u4EBF)", cell(latest?.amount_yi)],
    ["\u91CF\u80FD\u8D8B\u52BF", cell(latest?.vol_trend_pct, "pct")],
    ["\u91CF\u4EF7\u914D\u5408", String(latest?.pattern ?? "\u2014")]
  ];
  return el("div", { class: "col" }, [
    /** 周度成交额柱图（亿元） */
    barChart(d.periods, [
      { name: "\u6210\u4EA4\u989D(\u4EBF)", color: "var(--accent)", values: d.amount_yi ?? [] }
    ]),
    /** 收盘价折线（独立归一化，仅看趋势） */
    lineChart(d.periods, [
      { name: "\u6536\u76D8\u4EF7", color: "#f59e0b", values: d.close ?? [] }
    ]),
    chartLegend([{ name: "\u6210\u4EA4\u989D", color: "var(--accent)" }, { name: "\u6536\u76D8\u4EF7(\u8D8B\u52BF)", color: "#f59e0b" }]),
    kvList(items),
    ...d.tip ? [el("div", { class: "page__sub", style: { whiteSpace: "normal" } }, [d.tip])] : []
  ]);
}
function buildDtFinanceCard(data, error) {
  let tab = "indicators";
  const body = el("div", { class: "col" });
  const tabs = el("div", { class: "seg seg--wrap" });
  const paint = () => {
    if (!data || data.error) {
      body.replaceChildren(el("div", { class: "empty" }, [
        `\u8D22\u52A1\u9762\u677F\u6682\u4E0D\u53EF\u7528\uFF1A${data?.error || error || "\u6570\u636E\u672A\u5C31\u7EEA"}`
      ]));
      return;
    }
    switch (tab) {
      case "indicators":
        body.replaceChildren(indicatorsBody(data.table));
        break;
      case "diagnose":
        body.replaceChildren(diagnoseBody(data.diag));
        break;
      case "trend":
        body.replaceChildren(trendBody2(data.card));
        break;
      case "valuation":
        body.replaceChildren(valuationBody(data.card));
        break;
      case "dupont":
        body.replaceChildren(dupontBody(data.dupont));
        break;
      case "quarterly":
        body.replaceChildren(rowsBody(data.quarterly));
        break;
      case "changes":
        body.replaceChildren(changesBody(data.table));
        break;
      case "cashflow":
        body.replaceChildren(cashflowBody(data.cashflow));
        break;
      case "balance":
        body.replaceChildren(balanceBody(data.balance));
        break;
      case "volume":
        body.replaceChildren(volumeBody(data.volume));
        break;
    }
  };
  for (const t of TABS2) {
    const btn = el("button", {
      class: t.id === tab ? "is-on" : "",
      title: `${t.name}\uFF08\u6765\u81EA\u672C\u5730\u8D22\u52A1\u9762\u677F\uFF09`,
      onclick: () => {
        tab = t.id;
        tabs.querySelectorAll("button").forEach((b) => b.classList.remove("is-on"));
        btn.classList.add("is-on");
        paint();
      }
    }, [t.name]);
    tabs.append(btn);
  }
  paint();
  return el("div", { class: "card card--f10" }, [
    el("div", { class: "card__title" }, [
      "\u8D22\u52A1\u9762\u677F",
      el("span", { class: "sp" }, [data?.source === "local_panel" ? "\u672C\u5730\u9762\u677F" : "\u2014"])
    ]),
    tabs,
    body
  ]);
}
var TABS2, DIM_NAMES;
var init_dtFinance = __esm({
  "src/pages/dtFinance.ts"() {
    "use strict";
    init_store();
    init_tableSort();
    init_sortableTable();
    init_svgchart();
    init_table();
    TABS2 = [
      { id: "indicators", name: "\u8D22\u52A1\u6307\u6807" },
      { id: "diagnose", name: "\u8D22\u52A1\u8BCA\u65AD" },
      { id: "trend", name: "\u6210\u957F\u8D8B\u52BF" },
      { id: "valuation", name: "\u4F30\u503C\u5206\u6790" },
      { id: "dupont", name: "\u675C\u90A6\u5206\u6790" },
      { id: "quarterly", name: "\u5355\u5B63\u5EA6" },
      { id: "changes", name: "\u53D8\u52A8\u8BF4\u660E" },
      { id: "cashflow", name: "\u73B0\u91D1\u6D41" },
      { id: "balance", name: "\u8D44\u4EA7\u8D1F\u503A" },
      { id: "volume", name: "\u672C\u5730\u91CF\u4EF7" }
    ];
    DIM_NAMES = {
      profit: "\u76C8\u5229",
      growth: "\u6210\u957F",
      solvency: "\u507F\u503A",
      cash: "\u73B0\u91D1\u6D41",
      oper: "\u8FD0\u8425"
    };
  }
});

// src/pages/dtExtra.ts
var dtExtra_exports = {};
__export(dtExtra_exports, {
  buildLhbCard: () => buildLhbCard,
  buildNorthCard: () => buildNorthCard,
  buildShareholdersCard: () => buildShareholdersCard,
  openAnnouncement: () => openAnnouncement
});
function sparkline(values, color) {
  const wrap = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  wrap.setAttribute("viewBox", `0 0 ${CHART_W} ${CHART_H}`);
  wrap.setAttribute("width", "100%");
  wrap.setAttribute("height", String(CHART_H));
  wrap.setAttribute("preserveAspectRatio", "none");
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return wrap;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = max - min || 1;
  const y = (v) => CHART_PAD + (1 - (v - min) / span) * (CHART_H - 2 * CHART_PAD);
  const x = (i) => CHART_PAD + i / Math.max(values.length - 1, 1) * (CHART_W - 2 * CHART_PAD);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  area.setAttribute("points", `${CHART_PAD},${CHART_H - CHART_PAD} ${pts} ${CHART_W - CHART_PAD},${CHART_H - CHART_PAD}`);
  area.setAttribute("fill", color);
  area.setAttribute("opacity", "0.16");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("points", pts);
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", "1.6");
  wrap.append(area, line);
  return wrap;
}
function kv(label, value, cls = "") {
  return el("div", { class: "stock__kv" }, [
    el("span", { class: "stock__k" }, [label]),
    el("span", { class: `stock__v num ${cls}` }, [value])
  ]);
}
function table3(headers, rows, sort) {
  const host = el("div");
  const paint = (state = { ...DEFAULT_SORT }) => {
    const order = sort ? sortRows(sort.values.map((_, i) => i), state, (i, key) => {
      const v = sort.values[i][Number(key)];
      return v === null || v === void 0 || v === "" ? null : v;
    }) : rows.map((_, i) => i);
    host.replaceChildren(
      el("div", { class: "tbl-wrap" }, [
        el("table", { class: "tbl tbl--mini" }, [
          sort ? sortableThead(sort.columns, state, (next) => paint(next)) : el("thead", {}, [el("tr", {}, headers.map((h) => el("th", {}, [h])))]),
          el("tbody", {}, order.map((i) => el("tr", {}, rows[i].map(
            (c) => el("td", {}, [c === null || c === void 0 || c === "" ? "\u2014" : String(c)])
          ))))
        ])
      ])
    );
  };
  paint();
  return host;
}
function cardShell(title, badge, body) {
  return el("div", { class: "card" }, [
    el("div", { class: "card__title" }, [title, el("span", { class: "sp" }, [badge])]),
    body
  ]);
}
function buildShareholdersCard(data, error) {
  if (!data || data.error || error) {
    return cardShell("\u80A1\u4E1C\u6237\u6570", "\u2014", el("div", { class: "empty" }, [
      `\u80A1\u4E1C\u6237\u6570\u6682\u4E0D\u53EF\u7528\uFF1A${data?.error || error || "\u6570\u636E\u672A\u5C31\u7EEA"}`
    ]));
  }
  const trend = data.trend ?? [];
  if (!trend.length) return cardShell("\u80A1\u4E1C\u6237\u6570", "\u2014", el("div", { class: "empty" }, ["\u80A1\u4E1C\u6237\u6570\u6682\u65E0\u6570\u636E"]));
  const newest = trend[0];
  const changeCls = newest.change_pct == null ? "" : pctClass(-newest.change_pct);
  const body = el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv("\u6700\u65B0\u6237\u6570", fmtNum(newest.holders ?? data.total ?? 0, 0)),
      kv("\u8F83\u4E0A\u671F", newest.change_pct == null ? "\u2014" : `${fmtNum(newest.change_pct)}%`, changeCls),
      kv("\u6237\u5747\u6301\u80A1", fmtNum(data.avg_holding ?? 0, 0))
    ]),
    sparkline([...trend].reverse().map((r) => r.holders), "var(--accent)"),
    el("div", { class: "page__sub" }, [`${trend[trend.length - 1].date} \u2192 ${newest.date}`])
  ]);
  return cardShell("\u80A1\u4E1C\u6237\u6570", `${trend.length} \u671F`, body);
}
function buildLhbCard(data, error) {
  const rows = data?.rows ?? [];
  if (!data || data.error || error || !rows.length) {
    return cardShell("\u9F99\u864E\u699C", "\u2014", el("div", { class: "empty" }, [
      data?.error || error ? `\u9F99\u864E\u699C\u6682\u4E0D\u53EF\u7528\uFF1A${data?.error || error}` : "\u8FD1\u671F\u65E0\u4E0A\u699C\u8BB0\u5F55"
    ]));
  }
  const headers = ["\u65E5\u671F", "\u6210\u4EA4\u989D", "\u4E0A\u699C\u539F\u56E0", "\u6DA8\u8DCC"];
  const tableRows = rows.map((r) => [
    r.date,
    fmtAmount(r.amount),
    r.explain || "\u2014",
    r.change_pct == null ? "\u2014" : `${fmtNum(r.change_pct)}%`
  ]);
  const sortValues = rows.map((r) => [r.date, r.amount, r.explain || "", r.change_pct]);
  return cardShell("\u9F99\u864E\u699C", `${rows.length} \u6B21`, table3(headers, tableRows, {
    columns: [
      { key: "0", label: headers[0], dir: "desc" },
      { key: "1", label: headers[1], dir: "desc" },
      { key: "2", label: headers[2], dir: "asc" },
      { key: "3", label: headers[3], dir: "desc" }
    ],
    values: sortValues
  }));
}
function buildNorthCard(data, error) {
  if (!data || data.error || error) {
    return cardShell("\u5317\u5411\u8D44\u91D1", "\u2014", el("div", { class: "empty" }, [
      `\u5317\u5411\u8D44\u91D1\u6682\u4E0D\u53EF\u7528\uFF1A${data?.error || error || "\u6570\u636E\u672A\u5C31\u7EEA"}`
    ]));
  }
  const rows = data.rows ?? [];
  if (!rows.length && !data.latest_date) {
    return cardShell("\u5317\u5411\u8D44\u91D1", "\u2014", el("div", { class: "empty" }, ["\u8BE5\u80A1\u65E0\u5317\u5411\u6301\u80A1\u6570\u636E"]));
  }
  const ratio = data.ratio ?? null;
  const body = el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv("\u6700\u65B0\u65E5\u671F", data.latest_date || "\u2014"),
      kv("\u6301\u80A1", data.holdings == null ? "\u2014" : `${fmtNum(data.holdings)} \u4E07\u80A1`),
      kv("\u6301\u80A1\u5E02\u503C", fmtAmount(data.hold_value ?? null)),
      kv("\u5360\u6BD4", ratio == null ? "\u2014" : `${fmtNum(ratio)}%`, ratio == null ? "" : pctClass(ratio))
    ]),
    ...rows.length >= 2 ? [sparkline([...rows].reverse().map((r) => r.holdings), "#34d399")] : []
  ]);
  return cardShell("\u5317\u5411\u8D44\u91D1", data.latest_date || "\u2014", body);
}
async function openAnnouncement(artCode) {
  if (!artCode) return;
  const mask = el("div", {
    class: "modal-mask",
    style: { position: "fixed", inset: "0", zIndex: "9999", background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center" }
  });
  const title = el("div", { class: "card__title" }, ["\u516C\u544A\u6B63\u6587"]);
  const content = el("div", {
    class: "page__sub",
    style: { whiteSpace: "pre-wrap", maxHeight: `${ANN_BODY_MAX_H}px`, overflow: "auto", lineHeight: "1.7" }
  }, ["\u52A0\u8F7D\u4E2D\u2026"]);
  const closeBtn = el("button", { class: "btn btn--sm" }, ["\u5173\u95ED"]);
  const pdfLink = el("a", { class: "btn btn--sm", target: "_blank", rel: "noopener", style: { display: "none" } }, ["\u6253\u5F00 PDF"]);
  const close2 = () => {
    mask.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => {
    if (e.key === "Escape") close2();
  };
  closeBtn.addEventListener("click", close2);
  mask.addEventListener("click", (e) => {
    if (e.target === mask) close2();
  });
  document.addEventListener("keydown", onKey);
  mask.append(el("div", { class: "card", style: { width: "min(720px, 92vw)", maxHeight: "86vh", overflow: "auto" } }, [
    title,
    content,
    el("div", { class: "row", style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" } }, [pdfLink, closeBtn])
  ]));
  document.body.append(mask);
  try {
    const d = await api.getDtAnnouncement(artCode);
    if (d.error) {
      content.textContent = `\u516C\u544A\u6B63\u6587\u83B7\u53D6\u5931\u8D25\uFF1A${d.error}`;
      return;
    }
    title.textContent = `${d.date ? d.date + "  " : ""}${d.title || "\u516C\u544A"}`;
    content.textContent = d.content || "\uFF08\u65E0\u6B63\u6587\u5185\u5BB9\uFF09";
    if (d.pdf_url) {
      pdfLink.href = d.pdf_url;
      pdfLink.style.display = "";
    }
  } catch (e) {
    content.textContent = `\u516C\u544A\u6B63\u6587\u83B7\u53D6\u5931\u8D25\uFF1A${e.message}`;
  }
}
var CHART_W, CHART_H, CHART_PAD, ANN_BODY_MAX_H;
var init_dtExtra = __esm({
  "src/pages/dtExtra.ts"() {
    "use strict";
    init_store();
    init_tableSort();
    init_sortableTable();
    init_table();
    init_api();
    CHART_W = 220;
    CHART_H = 52;
    CHART_PAD = 4;
    ANN_BODY_MAX_H = 420;
  }
});

// src/pages/dtMarket.ts
function kv2(label, value, cls = "") {
  return el("div", { class: "stock__kv" }, [
    el("span", { class: "stock__k" }, [label]),
    el("span", { class: `stock__v num ${cls}` }, [value])
  ]);
}
function card(title, badge, body) {
  return el("div", { class: "card" }, [
    el("div", { class: "card__title" }, [title, el("span", { class: "sp" }, [badge])]),
    body
  ]);
}
function pct(v) {
  return v == null || !Number.isFinite(v) ? "\u2014" : `${fmtNum(v)}%`;
}
function buildStatsCard(d, price) {
  const s = d.stats;
  if (!s) return card("\u533A\u95F4\u6DA8\u8DCC", "\u2014", el("div", { class: "empty" }, ["\u533A\u95F4\u7EDF\u8BA1\u6682\u65E0\u6570\u636E"]));
  const hi = s.hi_1y;
  const lo = s.lo_1y;
  const hasRange = hi != null && lo != null && hi > lo && price != null && Number.isFinite(price);
  const fromHigh = hasRange ? (price - hi) / hi * 100 : null;
  return card("\u533A\u95F4\u6DA8\u8DCC", `${s.pct_60d == null ? "\u2014" : pct(s.pct_60d)} / 60\u65E5`, el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv2("\u8FD1 60 \u65E5", pct(s.pct_60d), s.pct_60d == null ? "" : pctClass(s.pct_60d)),
      kv2("\u8FD1 360 \u65E5", pct(s.pct_360d), s.pct_360d == null ? "" : pctClass(s.pct_360d)),
      kv2("\u5E74\u521D\u81F3\u4ECA", pct(s.pct_ytd), s.pct_ytd == null ? "" : pctClass(s.pct_ytd)),
      kv2("\u4E00\u5E74\u6700\u9AD8", hi == null ? "\u2014" : fmtNum(hi, 2)),
      kv2("\u4E00\u5E74\u6700\u4F4E", lo == null ? "\u2014" : fmtNum(lo, 2)),
      ...fromHigh != null ? [kv2("\u8DDD\u4E00\u5E74\u9AD8\u70B9", pct(fromHigh), pctClass(fromHigh))] : []
    ]),
    el("div", { class: "page__sub" }, ["\u6DA8\u8DCC\u5E45\u53E3\u5F84\uFF1A\u533A\u95F4\u9996\u672B\u6536\u76D8\u4EF7\uFF1B\u4E00\u5E74\u9AD8\u4F4E\u4E3A\u65E5 K \u6781\u503C"])
  ]));
}
function buildForecastCard(d) {
  const f = d.forecast;
  if (!f || f.org_num == null) {
    return card("\u76C8\u5229\u9884\u6D4B", "\u2014", el("div", { class: "empty" }, ["\u76C8\u5229\u9884\u6D4B\u6682\u65E0\u6570\u636E"]));
  }
  const epsRows = (f.eps_years ?? []).map((e) => el("div", { class: "row", style: { justifyContent: "space-between", padding: "2px 0" } }, [
    el("span", { class: "page__sub" }, [`${e.year} ${e.mark}`]),
    el("span", { class: "num" }, [e.eps == null ? "\u2014" : fmtNum(e.eps, 2)])
  ]));
  return card("\u76C8\u5229\u9884\u6D4B", `${f.org_num} \u5BB6\u673A\u6784`, el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv2("\u8986\u76D6\u673A\u6784", String(f.org_num)),
      kv2("\u4E70\u5165", f.buy_num == null ? "\u2014" : `${f.buy_num} \u5BB6`),
      kv2("\u589E\u6301", f.add_num == null ? "\u2014" : `${f.add_num} \u5BB6`)
    ]),
    ...epsRows.length ? [el("div", { class: "col" }, epsRows)] : [el("div", { class: "empty" }, ["\u65E0 EPS \u9884\u6D4B"])],
    el("div", { class: "page__sub" }, ["A=\u5DF2\u62AB\u9732\u5B9E\u9645\u503C\uFF0CE=\u673A\u6784\u9884\u6D4B\uFF1B\u5355\u4F4D\uFF1A\u5143/\u80A1"])
  ]));
}
function buildSentimentCard(d) {
  const s = d.sentiment;
  if (!s || s.bull_pct == null) {
    return card("\u4E3B\u529B\u591A\u7A7A", "\u2014", el("div", { class: "empty" }, ["\u591A\u7A7A\u7EDF\u8BA1\u6682\u65E0\u6570\u636E"]));
  }
  const bull = s.bull_pct;
  const bear = s.bear_pct ?? 100 - bull;
  const bar = el("div", { style: { display: "flex", height: "10px", borderRadius: "5px", overflow: "hidden", margin: "8px 0" } }, [
    el("div", { style: { width: `${Math.max(0, Math.min(100, bull))}%`, background: "var(--up)" } }),
    el("div", { style: { width: `${Math.max(0, Math.min(100, bear))}%`, background: "var(--down)" } })
  ]);
  return card("\u4E3B\u529B\u591A\u7A7A", `${s.days ?? "\u2014"} \u65E5`, el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv2("\u591A\u65B9(\u9633\u7EBF)", pct(bull), pctClass(bull)),
      kv2("\u7A7A\u65B9(\u9634\u7EBF)", pct(bear), pctClass(-bear))
    ]),
    bar,
    el("div", { class: "page__sub" }, ["\u53E3\u5F84\uFF1A\u6700\u8FD1 N \u6839\u65E5 K \u9633\u7EBF\u5360\u6BD4\uFF0C\u975E\u65B0\u95FB\u8206\u60C5"])
  ]));
}
function buildMarginCard(d) {
  const m = Array.isArray(d.margin) ? d.margin[0] : null;
  if (!m || !m.date) return card("\u878D\u8D44\u878D\u5238", "\u2014", el("div", { class: "empty" }, ["\u4E24\u878D\u6570\u636E\u6682\u65E0"]));
  return card("\u878D\u8D44\u878D\u5238", m.date, el("div", { class: "col" }, [
    el("div", { class: "stock__kvgrid" }, [
      kv2("\u878D\u8D44\u4F59\u989D", fmtAmount(m.rzye ?? null)),
      kv2("\u878D\u5238\u4F59\u989D", fmtAmount(m.rqye ?? null)),
      kv2("\u4E24\u878D\u5408\u8BA1", fmtAmount(m.rzrqye ?? null)),
      kv2("\u878D\u8D44\u4F59\u989D\u5360\u6BD4", m.rzyezb == null ? "\u2014" : pct(m.rzyezb * 100))
    ]),
    el("div", { class: "page__sub" }, ["\u6700\u65B0\u4E00\u671F\u4EA4\u6613\u6240\u62AB\u9732\u503C\uFF1B\u5355\u4F4D\u7531\u91D1\u989D\u683C\u5F0F\u5316\u81EA\u52A8\u6362\u7B97"])
  ]));
}
function buildDay5FundCard(d) {
  const rows = d.day5_funds ?? [];
  if (!rows.length) return card("\u8FD15\u65E5\u4E3B\u529B", "\u2014", el("div", { class: "empty" }, ["\u8FD1 5 \u65E5\u4E3B\u529B\u8D44\u91D1\u6682\u65E0\u6570\u636E"]));
  const labels = rows.map((r) => (r.date ?? "").slice(4) || "\u2014");
  const vals = rows.map((r) => r.main_net ?? null);
  return card("\u8FD15\u65E5\u4E3B\u529B", `${rows.length} \u65E5`, el("div", { class: "col" }, [
    barChart(labels, [{ name: "\u4E3B\u529B\u51C0\u6D41\u5165", color: "var(--accent)", values: vals }]),
    chartLegend([{ name: "\u4E3B\u529B\u51C0\u6D41\u5165", color: "var(--accent)" }]),
    el("div", { class: "stock__kvgrid" }, rows.map((r) => kv2(
      r.date ?? "\u2014",
      r.main_net == null ? "\u2014" : fmtAmount(r.main_net * 1e4),
      r.main_net == null ? "" : pctClass(r.main_net)
    )))
  ]));
}
function buildDtMarketCards(full, price) {
  const d = full ?? {};
  return [
    buildStatsCard(d, price),
    buildForecastCard(d),
    buildSentimentCard(d),
    buildMarginCard(d),
    buildDay5FundCard(d)
  ];
}
var init_dtMarket = __esm({
  "src/pages/dtMarket.ts"() {
    "use strict";
    init_store();
    init_svgchart();
    init_table();
  }
});

// src/chart/tradeChart.ts
function svg2(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
function root() {
  return svg2("svg", { viewBox: `0 0 ${W2} ${H2}`, width: "100%", height: "100%", preserveAspectRatio: "none" });
}
function normT(t) {
  const s = String(t ?? "").replace(":", "");
  return s.length >= 4 ? `${s.slice(0, 2)}:${s.slice(2, 4)}` : s;
}
function guide(y) {
  return svg2("line", { x1: String(PAD_X), y1: String(y), x2: String(W2 - PAD_X), y2: String(y), stroke: "var(--outline)", opacity: "0.5" });
}
function polyline(vals, min, span, color, dash = "") {
  const pts = vals.map((v, i) => {
    if (v == null || !Number.isFinite(v)) return "";
    const x = PAD_X + i / Math.max(vals.length - 1, 1) * (W2 - 2 * PAD_X);
    const y = PAD_Y + (1 - (v - min) / (span || 1)) * (H2 - 2 * PAD_Y);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).filter(Boolean).join(" ");
  return svg2("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": "1.4", ...dash ? { "stroke-dasharray": dash } : {} });
}
function bars(vals, min, span, colorFn) {
  const g = svg2("g");
  const bw = (W2 - 2 * PAD_X) / Math.max(vals.length, 1);
  const zero = PAD_Y + (1 - (0 - min) / span) * (H2 - 2 * PAD_Y);
  vals.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const y = PAD_Y + (1 - (v - min) / span) * (H2 - 2 * PAD_Y);
    g.append(svg2("rect", {
      x: (PAD_X + i * bw).toFixed(1),
      y: Math.min(y, zero).toFixed(1),
      width: Math.max(1, bw - 1).toFixed(1),
      height: Math.max(0.5, Math.abs(zero - y)).toFixed(1),
      fill: colorFn(v, i),
      opacity: "0.85"
    }));
  });
  return g;
}
function range(vals) {
  const valid = vals.filter(Number.isFinite);
  if (!valid.length) return { min: 0, span: 1 };
  const min = Math.min(0, ...valid);
  const max = Math.max(0, ...valid);
  return { min, span: max - min || 1 };
}
function emptyText(s, text) {
  const t = svg2("text", { x: String(W2 / 2), y: String(H2 / 2), fill: "var(--text-3)", "text-anchor": "middle", "font-size": "10" });
  t.textContent = text;
  s.append(t);
  return s;
}
function renderMinuteChart(minute, preClose) {
  const s = root();
  if (minute.length < 2) return emptyText(s, "\u6682\u65E0\u5206\u65F6\u6570\u636E");
  const prices = minute.map((m) => m.price);
  const avgs = minute.map((m) => m.avg);
  const all = [...prices, ...avgs];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.1 || lo * 5e-3;
  const min = lo - pad;
  const span = hi - lo + 2 * pad;
  const base = preClose || prices[0];
  const maxAbs = Math.max(0.01, ...prices.map((p) => Math.abs((p - base) / base * 100)));
  const pctVals = prices.map((p) => (p - base) / base * 100);
  s.append(guide(PAD_Y + (1 - (base - min) / span) * (H2 - 2 * PAD_Y)));
  s.append(polyline(pctVals, -maxAbs * 1.2, maxAbs * 2.4, "#388bfd", "3 2"));
  s.append(polyline(avgs, min, span, "#ffd700", "5 3"));
  s.append(polyline(prices, min, span, "#f0f6fc"));
  return s;
}
function delta(vals) {
  return vals.map((v, i) => i === 0 ? v : v - vals[i - 1]);
}
function renderSubchart(id, d, day5) {
  const s = root();
  const m = d.minute ?? [];
  const f = d.fund ?? [];
  const q = d.quote ?? {};
  switch (id) {
    case "volfs": {
      if (!m.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = m.map((x) => x.vol);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (_, i) => m[i].price >= (m[i - 1]?.price ?? m[i].price) ? "#f85149" : "#3fb950"));
      break;
    }
    case "mainflow": {
      if (!f.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = f.map((x) => x.main / 1e8);
      const r = range(vals);
      s.append(guide(H2 / 2), polyline(vals, r.min, r.span, "#a371f7"));
      break;
    }
    case "game": {
      if (!f.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const main = delta(f.map((x) => x.main)).map((v) => v / 1e4);
      const small = delta(f.map((x) => x.small)).map((v) => v / 1e4);
      const r = range([...main, ...small]);
      const sorted = [...main].map(Math.abs).sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)] || 0;
      s.append(guide(H2 / 2));
      s.append(bars(main, r.min, r.span, (v) => med > 0 && Math.abs(v) > med * 3 ? "#ff8c00" : "#a371f7"));
      s.append(polyline(small, r.min, r.span, "#ffd700"));
      break;
    }
    case "smallnet":
    case "bignet":
    case "superbig":
    case "middlenet": {
      if (!f.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const key = { smallnet: "small", bignet: "big", superbig: "super_big", middlenet: "mid" }[id];
      const vals = delta(f.map((x) => Number(x[key]))).map((v) => v / 1e4);
      const r = range(vals);
      const color = id === "smallnet" ? "#ffd700" : id === "bignet" ? "#f85149" : id === "superbig" ? "#a371f7" : "#58a6ff";
      s.append(guide(H2 / 2), polyline(vals, r.min, r.span, color));
      break;
    }
    case "power": {
      if (!f.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = delta(f.map((x) => x.main - x.small)).map((v) => v / 1e4);
      const r = range(vals);
      s.append(guide(H2 / 2), polyline(vals, r.min, r.span, "#3fb950"));
      break;
    }
    case "turnover": {
      if (!m.length || !q.turnover_pct) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = m.map((_, i) => q.turnover_pct / 240 * (i + 1));
      const r = range(vals);
      s.append(polyline(vals, r.min, r.span, "#58a6ff"));
      break;
    }
    case "outerbuy": {
      if (!q.outer || !q.inner) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const diff = q.outer - q.inner;
      const label = svg2("text", { x: String(W2 / 2), y: String(H2 / 2), fill: "#58a6ff", "text-anchor": "middle", "font-size": "11" });
      label.textContent = `\u5916\u76D8\u2212\u5185\u76D8 ${diff > 0 ? "+" : ""}${diff.toFixed(0)}\uFF08\u65E5\u7EA7\u5FEB\u7167\uFF09`;
      s.append(guide(H2 / 2), label);
      break;
    }
    case "amtdiff": {
      if (!m.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = m.map((x) => x.amount / 1e4);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (_, i) => m[i].price >= (m[i - 1]?.price ?? m[i].price) ? "#f85149" : "#3fb950"));
      break;
    }
    case "mainratio": {
      if (!f.length || !m.length) return emptyText(s, "\u6682\u65E0\u6570\u636E");
      const vals = f.map((x, i) => m[i]?.amount ? x.main / m[i].amount * 100 : 0);
      const r = range(vals);
      s.append(guide(H2 / 2), polyline(vals, r.min, r.span, "#a371f7"));
      break;
    }
    case "day5": {
      if (!day5?.length) return emptyText(s, "\u8FD15\u65E5\u4E3B\u529B\u6682\u65E0\u6570\u636E");
      const vals = day5.map((x) => x.main_net / 1e4);
      const r = range(vals);
      s.append(bars(vals, r.min, r.span, (v) => v >= 0 ? "#f85149" : "#3fb950"));
      break;
    }
  }
  return s;
}
function renderHistMinuteChart(minute) {
  const s = svg2("svg", { viewBox: `0 0 ${W2} ${HIST_H}`, width: "100%", height: "100%", preserveAspectRatio: "none" });
  if (minute.length < 2) return emptyText(s, "\u6682\u65E0\u5386\u53F2\u5206\u65F6\u6570\u636E");
  const priceH = HIST_H * (1 - HIST_VOL_RATIO);
  const volY = priceH + PAD_Y;
  const volH = HIST_H - priceH - 2 * PAD_Y;
  const prices = minute.map((m) => m.price);
  const avgs = minute.map((m) => m.avg);
  const lo = Math.min(...prices, ...avgs);
  const hi = Math.max(...prices, ...avgs);
  const pad = (hi - lo) * 0.1 || lo * 5e-3 || 0.01;
  const min = lo - pad;
  const span = hi - lo + 2 * pad;
  const plot = (vals, color, dash = "") => {
    const pts = vals.map((v, i) => {
      if (v == null || !Number.isFinite(v)) return "";
      const x = PAD_X + i / Math.max(vals.length - 1, 1) * (W2 - 2 * PAD_X);
      const y = PAD_Y + (1 - (v - min) / span) * (priceH - 2 * PAD_Y);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).filter(Boolean).join(" ");
    return svg2("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": "1.4", ...dash ? { "stroke-dasharray": dash } : {} });
  };
  s.append(plot(avgs, "#ffd700", "5 3"));
  s.append(plot(prices, "#f0f6fc"));
  const vols = minute.map((m) => Number(m.vol) || 0);
  const vmax = Math.max(1, ...vols);
  const bw = (W2 - 2 * PAD_X) / vols.length;
  const volG = svg2("g");
  vols.forEach((v, i) => {
    const h = v / vmax * volH;
    volG.append(svg2("rect", {
      x: (PAD_X + i * bw).toFixed(1),
      y: (volY + volH - h).toFixed(1),
      width: Math.max(1, bw - 1).toFixed(1),
      height: Math.max(0.5, h).toFixed(1),
      fill: "#8b949e",
      opacity: "0.6"
    }));
  });
  s.append(volG);
  return s;
}
var W2, H2, PAD_X, PAD_Y, SUB_TYPES, HIST_H, HIST_VOL_RATIO;
var init_tradeChart = __esm({
  "src/chart/tradeChart.ts"() {
    "use strict";
    W2 = 480;
    H2 = 120;
    PAD_X = 6;
    PAD_Y = 8;
    SUB_TYPES = [
      { id: "volfs", name: "VOLFS \u6210\u4EA4\u91CF" },
      { id: "mainflow", name: "\u4E3B\u529B\u8FFD\u8E2A" },
      { id: "game", name: "\u8D44\u91D1\u535A\u5F08" },
      { id: "smallnet", name: "\u6563\u6237\u51C0\u989D" },
      { id: "bignet", name: "\u5927\u5355\u51C0\u989D" },
      { id: "superbig", name: "\u8D85\u5927\u5355\u51C0\u989D" },
      { id: "middlenet", name: "\u4E2D\u5355\u51C0\u989D" },
      { id: "power", name: "\u4E70\u5356\u529B\u9053" },
      { id: "turnover", name: "\u6362\u624B\u7387" },
      { id: "outerbuy", name: "\u5916\u76D8\u5185\u76D8\u5DEE" },
      { id: "amtdiff", name: "\u6210\u4EA4\u989D\u5DEE\u5206" },
      { id: "mainratio", name: "\u4E3B\u529B\u5360\u6BD4" },
      { id: "day5", name: "\u8FD15\u65E5\u4E3B\u529B" }
    ];
    HIST_H = 220;
    HIST_VOL_RATIO = 0.28;
  }
});

// src/core/tradeDeskData.ts
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function diffClamp(vals) {
  return vals.map((v, i) => i === 0 ? v : Math.max(0, v - vals[i - 1]));
}
function fundDeltas(fund) {
  const keys = ["main", "super_big", "big", "mid", "small"];
  let rawPrev = null;
  return fund.map((x, i) => {
    const row = { t: x.t, main: 0, super_big: 0, big: 0, mid: 0, small: 0 };
    const raw = {};
    for (const k of keys) {
      raw[k] = Number(x[k]) || 0;
      row[k] = i > 0 && rawPrev ? (raw[k] - rawPrev[k]) / YUAN_PER_WAN : 0;
    }
    rawPrev = raw;
    return row;
  });
}
function buildDeskCsv(d, code, dateISO) {
  const lines = [];
  const m = d.minute ?? [];
  if (m.length) {
    lines.push("=== \u5206\u65F6 ===");
    lines.push("\u65F6\u95F4,\u4EF7\u683C,\u5747\u4EF7,\u91CF(\u624B),\u989D(\u4E07\u5143)");
    const vols = diffClamp(m.map((x) => Number(x.vol) || 0));
    const amts = diffClamp(m.map((x) => Number(x.amount) || 0));
    m.forEach((x, i) => {
      lines.push([
        csvCell(x.t),
        csvCell(x.price),
        csvCell(x.avg),
        csvCell(vols[i]),
        csvCell((amts[i] / YUAN_PER_WAN).toFixed(1))
      ].join(","));
    });
  }
  const f = d.fund ?? [];
  if (f.length) {
    if (lines.length) lines.push("");
    lines.push("=== \u8D44\u91D1\u6D41\uFF08\u5143\uFF09 ===");
    lines.push("\u65F6\u95F4,\u4E3B\u529B,\u8D85\u5927\u5355,\u5927\u5355,\u4E2D\u5355,\u5C0F\u5355");
    f.forEach((x) => lines.push([
      csvCell(x.t),
      csvCell(x.main),
      csvCell(x.super_big),
      csvCell(x.big),
      csvCell(x.mid),
      csvCell(x.small)
    ].join(",")));
  }
  if (!lines.length) return "";
  return `\uFEFF${code}_${dateISO}
${lines.join("\n")}
`;
}
function klineToBars(rows) {
  let prevClose = 0;
  return rows.map((r) => {
    const open = Number(r.open) || 0;
    const close2 = Number(r.close) || 0;
    const base = prevClose || open;
    const pct2 = base ? (close2 - base) / base * 100 : 0;
    const t = Date.parse(String(r.date).replace(" ", "T"));
    const bar = {
      t: Number.isFinite(t) ? t : 0,
      open,
      high: Number(r.high) || 0,
      low: Number(r.low) || 0,
      close: close2,
      volume: Number(r.vol) || 0,
      amount: Number(r.amount) || 0,
      pct: pct2,
      turnover: 0
    };
    prevClose = close2;
    return bar;
  });
}
function clampMenuPos(x, y, vw, vh) {
  return {
    left: Math.max(VIEWPORT_PAD, Math.min(x, vw - CTX_MENU_W - VIEWPORT_PAD)),
    top: Math.max(VIEWPORT_PAD, Math.min(y, vh - CTX_MENU_H - VIEWPORT_PAD))
  };
}
var YUAN_PER_WAN, CTX_MENU_W, CTX_MENU_H, VIEWPORT_PAD;
var init_tradeDeskData = __esm({
  "src/core/tradeDeskData.ts"() {
    "use strict";
    YUAN_PER_WAN = 1e4;
    CTX_MENU_W = 170;
    CTX_MENU_H = 210;
    VIEWPORT_PAD = 8;
  }
});

// src/pages/tradeDeskTools.ts
function modal(title, body, width = "min(720px, 94vw)") {
  const mask = el("div", { class: "modal-mask" });
  const panel = el("div", { class: "card", style: { width, maxHeight: "86vh", overflow: "auto" } }, [
    el("div", { class: "row", style: { justifyContent: "space-between", alignItems: "center" } }, [
      el("h3", { class: "card__title" }, [title]),
      el("button", { class: "btn btn--sm", "aria-label": "\u5173\u95ED", onclick: () => mask.remove() }, ["\u2715"])
    ]),
    body
  ]);
  mask.append(panel);
  mask.addEventListener("click", (e) => {
    if (e.target === mask) mask.remove();
  });
  const onKey = (e) => {
    if (!mask.isConnected) {
      document.removeEventListener("keydown", onKey);
      return;
    }
    if (e.key !== "Escape") return;
    mask.remove();
    document.removeEventListener("keydown", onKey);
  };
  document.addEventListener("keydown", onKey);
  document.body.append(mask);
  return mask;
}
function showFundFlow(d, code) {
  const f = d.fund ?? [];
  if (!f.length) {
    modal("\u5206\u949F\u8D44\u91D1\u6D41\u660E\u7EC6", el("div", { class: "empty" }, [FUND_EMPTY]), "min(420px, 92vw)");
    return;
  }
  const rows = fundDeltas(f);
  const body = el("div", { class: "col" }, [
    el("div", { class: "page__sub" }, [`${code.toUpperCase()} \xB7 ${f.length} \u5206\u949F \xB7 \u4E07\u5143\uFF08\u7EA2\u8FDB\u7EFF\u51FA\uFF09`]),
    el("table", { class: "wl-table" }, [
      el("thead", {}, [el("tr", {}, [
        "\u65F6\u95F4",
        "\u4E3B\u529B\u51C0\u989D",
        "\u8D85\u5927\u5355",
        "\u5927\u5355",
        "\u4E2D\u5355",
        "\u5C0F\u5355"
      ].map((h) => el("th", {}, [h])))]),
      el("tbody", {}, rows.map((r) => el("tr", {}, [
        el("td", {}, [normT(r.t)]),
        ...[r.main, r.super_big, r.big, r.mid, r.small].map((v) => el("td", { class: v >= 0 ? "is-up" : "is-down" }, [`${v >= 0 ? "+" : ""}${v.toFixed(0)}`]))
      ])))
    ])
  ]);
  modal("\u5206\u949F\u8D44\u91D1\u6D41\u660E\u7EC6", body);
}
function exportDeskCsv(d, code) {
  try {
    const csv = buildDeskCsv(d, code, (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
    if (!csv) {
      modal("\u5BFC\u51FA CSV", el("div", { class: "empty" }, ["\u6682\u65E0\u6570\u636E\u53EF\u5BFC\u51FA"]), "min(420px, 92vw)");
      return;
    }
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: `${code}_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1e3);
  } catch (e) {
    modal("\u5BFC\u51FA CSV", el("div", { class: "empty" }, [`\u5BFC\u51FA\u5931\u8D25\uFF1A${e.message}`]), "min(420px, 92vw)");
  }
}
function showHistMinute(secid, code, bar) {
  if (!bar) {
    modal("\u5386\u53F2\u5206\u65F6", el("div", { class: "empty" }, ["\u8BF7\u5148\u5355\u51FB\u4E00\u6839 K \u7EBF\u9009\u4E2D\u65E5\u671F\uFF08\u6216\u53CC\u51FB\u76F4\u63A5\u67E5\u770B\uFF09"]), "min(420px, 92vw)");
    return;
  }
  const d = new Date(bar.t);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const dateCompact = date.replace(/-/g, "");
  const chartHost = el("div", { class: "td-hist-chart" });
  const msg = el("div", { class: "page__sub" }, ["\u52A0\u8F7D\u4E2D\u2026"]);
  const mask = modal(`${code.toUpperCase()} \xB7 ${date} \u5386\u53F2\u5206\u65F6`, el("div", { class: "col" }, [chartHost, msg]));
  void (async () => {
    try {
      const raw = await api.getDtMinute(secid, dateCompact);
      const env = raw;
      const list = Array.isArray(raw) ? raw : env?.data ?? [];
      if (!list.length) {
        msg.textContent = HIST_EMPTY;
        chartHost.replaceChildren(renderHistMinuteChart([]));
        return;
      }
      const src = env?.meta?.source;
      const srcNote = src === "tdx" ? " \xB7 \u672C\u5730\u901A\u8FBE\u4FE1" : src ? ` \xB7 \u6765\u6E90 ${src}` : "";
      msg.textContent = `${date} \xB7 ${list.length} \u70B9${srcNote}`;
      chartHost.replaceChildren(renderHistMinuteChart(list));
    } catch (e) {
      msg.textContent = `\u62C9\u53D6\u5931\u8D25\uFF1A${e.message}`;
      chartHost.replaceChildren(renderHistMinuteChart([]));
    }
  })();
}
function installContextMenu(root2, items) {
  const menu = el("div", { class: "td-ctx-menu hidden" });
  const byId = /* @__PURE__ */ new Map();
  for (const it of items) {
    const node = el("div", {
      class: "td-ctx-item",
      onclick: () => {
        hide();
        it.onClick();
      }
    }, [it.label]);
    byId.set(it.id, node);
    menu.append(node);
  }
  document.body.append(menu);
  function hide() {
    menu.classList.add("hidden");
  }
  const onContext = (e) => {
    if (!root2.contains(e.target)) {
      hide();
      return;
    }
    e.preventDefault();
    const inKline = !!e.target.closest(".td-kline-view");
    for (const it of items) {
      const node = byId.get(it.id);
      if (node) node.style.display = it.klineOnly && !inKline ? "none" : "";
    }
    const pos = clampMenuPos(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    menu.style.left = `${pos.left}px`;
    menu.style.top = `${pos.top}px`;
    menu.classList.remove("hidden");
  };
  const onClick = (e) => {
    if (!menu.contains(e.target)) hide();
  };
  document.addEventListener("contextmenu", onContext);
  document.addEventListener("click", onClick);
  return () => {
    document.removeEventListener("contextmenu", onContext);
    document.removeEventListener("click", onClick);
    menu.remove();
  };
}
var HIST_EMPTY, FUND_EMPTY;
var init_tradeDeskTools = __esm({
  "src/pages/tradeDeskTools.ts"() {
    "use strict";
    init_store();
    init_api();
    init_tradeChart();
    init_tradeDeskData();
    HIST_EMPTY = "\u8BE5\u4EA4\u6613\u65E5\u6682\u65E0\u5206\u65F6\u6570\u636E\uFF08\u514D\u8D39\u6E90\u901A\u5E38\u4EC5\u4FDD\u7559\u6700\u8FD1\u7EA6 30 \u5929\uFF09";
    FUND_EMPTY = "\u6682\u65E0\u8D44\u91D1\u6D41\u6570\u636E";
  }
});

// src/pages/tradeDeskKline.ts
function loadKlineSubs() {
  try {
    const raw = localStorage.getItem(KLINE_SUB_KEY);
    if (!raw) return [...KLINE_SUB_DEFAULT];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [...KLINE_SUB_DEFAULT];
    const valid = arr.filter((id) => KLINE_SUB_OPTIONS.includes(id));
    return valid.length ? valid : [...KLINE_SUB_DEFAULT];
  } catch {
    return [...KLINE_SUB_DEFAULT];
  }
}
function saveKlineSubs(ids) {
  try {
    localStorage.setItem(KLINE_SUB_KEY, JSON.stringify(ids));
  } catch {
  }
}
function createKlineView(secid, code, onBack) {
  let period = "day";
  let klineSubs = loadKlineSubs();
  let bars2 = [];
  let selected = null;
  let disposed = false;
  const chartHost = el("div", { class: "td-kline-chart" });
  const title = el("span", {}, ["K\u7EBF\u56FE"]);
  const periodBtns = PERIODS.map((p) => el("button", {
    class: `kperiod${p.v === period ? " active" : ""}`,
    "data-p": p.v,
    onclick: () => {
      period = p.v;
      periodBtns.forEach((b) => b.classList.toggle("active", b.dataset.p === period));
      void load();
    }
  }, [p.n]));
  const toolbar = el("div", { class: "td-kline-bar" }, [
    title,
    el("div", { class: "muted gap" }, [
      ...periodBtns,
      el("button", { class: "btn btn--sm", onclick: onBack }, ["\u8FD4\u56DE\u5206\u65F6"])
    ])
  ]);
  const node = el("div", { class: "td-kline-view" }, [
    toolbar,
    chartHost,
    el("div", { class: "page__sub" }, ["\u53CC\u51FB K\u7EBF\u6216\u6309 Enter \u67E5\u770B\u5F53\u65E5\u5386\u53F2\u5206\u65F6 \xB7 \u2190/\u2192 \u5E73\u79FB \xB7 \u53F3\u952E\u914D\u7F6E\u526F\u56FE"])
  ]);
  let chart = null;
  function applySpec() {
    if (!chart || !bars2.length) return;
    const ids = [MA_ID, ...klineSubs].filter((id) => INDICATORS.some((i) => i.id === id));
    try {
      chart.setSpec(buildChartSpec(bars2, ids, store.get().settings.candleStyle, {
        theme: store.get().settings.theme,
        // 交易台内指标不受会员档位限制（与深度分析一致，全部可用）
        allowed: () => true
      }));
    } catch (e) {
      console.error("[tradeDeskKline] \u6307\u6807\u88C5\u914D\u5931\u8D25", e);
    }
  }
  function paint() {
    if (!chart) return;
    chart.setData(bars2);
    applySpec();
  }
  async function load() {
    if (disposed) return;
    title.textContent = `K\u7EBF\u56FE \xB7 ${PERIODS.find((p) => p.v === period)?.n ?? period}`;
    chartHost.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D K \u7EBF\u2026"]));
    try {
      const rows = await api.getDtKline(secid, period, KLINE_LIMIT);
      if (disposed) return;
      bars2 = klineToBars(rows ?? []);
      chart?.destroy();
      chart = null;
      chartHost.replaceChildren();
      chart = createChart(chartHost, {
        style: store.get().settings.candleStyle,
        showVolume: true,
        theme: store.get().settings.theme
      });
      const klineCanvas = chartHost.querySelector("canvas");
      if (klineCanvas) klineCanvas.dataset.testid = "td-kline-canvas";
      chart.on((e) => {
        if (e.type === "click" && e.data?.bar) selected = e.data.bar;
        if (e.type === "dblclick" && e.data?.bar) showHistMinute(secid, code, e.data.bar);
      });
      paint();
      if (!bars2.length) chartHost.replaceChildren(el("div", { class: "empty" }, ["\u8BE5\u5468\u671F\u6682\u65E0 K \u7EBF\u6570\u636E"]));
    } catch (e) {
      chartHost.replaceChildren(el("div", { class: "empty" }, [`K \u7EBF\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
      console.error("[tradeDeskKline] K\u7EBF\u52A0\u8F7D\u5931\u8D25", e);
    }
  }
  function pan(dir) {
    if (!chart || !bars2.length) return;
    const { i0, i1 } = chart.getRange();
    const span = Math.max(1, i1 - i0);
    const step = Math.max(1, Math.round(span * PAN_STEP_RATIO));
    chart.setRange(i0 - step * dir, i1 - step * dir);
  }
  const onKey = (e) => {
    if (node.offsetParent === null) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Enter") {
      e.preventDefault();
      showHistMinute(secid, code, selected ?? bars2[bars2.length - 1] ?? null);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      pan(e.key === "ArrowLeft" ? 1 : -1);
    }
  };
  document.addEventListener("keydown", onKey);
  function openKlineSubConfig() {
    const selects = klineSubs.map((id, idx) => {
      const sel = el("select", { class: "select", "aria-label": `K\u7EBF\u526F\u56FE ${idx + 1} \u7C7B\u578B` });
      for (const opt of KLINE_SUB_OPTIONS) {
        sel.append(el("option", { value: opt, selected: opt === id }, [opt.toUpperCase()]));
      }
      return sel;
    });
    const countSel = el("select", { class: "select", "aria-label": "K\u7EBF\u526F\u56FE\u6570\u91CF" });
    for (let i = 0; i <= KLINE_SUB_OPTIONS.length; i++) {
      countSel.append(el("option", { value: String(i), selected: i === klineSubs.length }, [`${i} \u4E2A\u526F\u56FE`]));
    }
    const apply = () => {
      klineSubs = selects.slice(0, Number(countSel.value)).map((s) => s.value);
      saveKlineSubs(klineSubs);
      applySpec();
      mask.remove();
    };
    const mask = el("div", { class: "modal-mask" }, [
      el("div", { class: "card", style: { width: "min(400px, 92vw)" } }, [
        el("h3", { class: "card__title" }, ["K\u7EBF\u526F\u56FE\u914D\u7F6E"]),
        el("div", { class: "col" }, [countSel, ...selects]),
        el("div", { class: "row", style: { justifyContent: "flex-end", gap: "8px" } }, [
          el("button", { class: "btn btn--sm", onclick: () => mask.remove() }, ["\u53D6\u6D88"]),
          el("button", { class: "btn btn--sm", onclick: apply }, ["\u5E94\u7528"])
        ])
      ])
    ]);
    mask.addEventListener("click", (ev) => {
      if (ev.target === mask) mask.remove();
    });
    document.body.append(mask);
  }
  function configSubs() {
    openKlineSubConfig();
  }
  void load();
  return {
    node,
    destroy: () => {
      disposed = true;
      document.removeEventListener("keydown", onKey);
      chart?.destroy();
      chart = null;
    },
    configSubs
  };
}
var PERIODS, KLINE_SUB_KEY, KLINE_SUB_DEFAULT, KLINE_SUB_OPTIONS, MA_ID, PAN_STEP_RATIO, KLINE_LIMIT;
var init_tradeDeskKline = __esm({
  "src/pages/tradeDeskKline.ts"() {
    "use strict";
    init_store();
    init_api();
    init_chart();
    init_plan();
    init_registry();
    init_tradeDeskData();
    init_tradeDeskTools();
    PERIODS = [
      { v: "day", n: "\u65E5K" },
      { v: "week", n: "\u5468K" },
      { v: "month", n: "\u6708K" },
      { v: "m60", n: "60\u5206" },
      { v: "m30", n: "30\u5206" },
      { v: "m15", n: "15\u5206" },
      { v: "m5", n: "5\u5206" }
    ];
    KLINE_SUB_KEY = "klineSubConfig";
    KLINE_SUB_DEFAULT = ["macd", "kdj", "boll"];
    KLINE_SUB_OPTIONS = ["macd", "kdj", "boll", "rsi"];
    MA_ID = "ma";
    PAN_STEP_RATIO = 0.05;
    KLINE_LIMIT = 260;
  }
});

// src/pages/tradeDesk.ts
var tradeDesk_exports = {};
__export(tradeDesk_exports, {
  formatOrderLevels: () => formatOrderLevels,
  renderTradeDesk: () => renderTradeDesk
});
function loadSubs() {
  try {
    const raw = localStorage.getItem(SUB_CONFIG_KEY);
    if (!raw) return [...DEFAULT_SUBS];
    const arr = JSON.parse(raw);
    const valid = arr.filter((id) => SUB_TYPES.some((s) => s.id === id));
    return valid.length ? valid.slice(0, 5) : [...DEFAULT_SUBS];
  } catch {
    return [...DEFAULT_SUBS];
  }
}
function saveSubs(ids) {
  try {
    localStorage.setItem(SUB_CONFIG_KEY, JSON.stringify(ids));
  } catch {
  }
}
function yi(v) {
  if (v == null || !Number.isFinite(v)) return "\u2014";
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(v / 1e8).toFixed(2)}\u4EBF`;
  if (abs >= 1e4) return `${(v / 1e4).toFixed(2)}\u4E07`;
  return v.toFixed(2);
}
function sgnPct(v) {
  if (v == null || !Number.isFinite(v)) return "\u2014";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}
function kv3(label, value, cls = "") {
  return el("div", { class: "td-kv" }, [
    el("span", { class: "td-k" }, [label]),
    el("span", { class: `td-v ${cls}` }, [value])
  ]);
}
function section(title, body) {
  return el("div", { class: "td-sec" }, [
    el("div", { class: "td-sec-h" }, [title]),
    body
  ]);
}
function formatOrderLevels(ob) {
  const askLevels = (ob?.asks ?? []).slice(0, 5);
  const bidLevels = (ob?.bids ?? []).slice(0, 5);
  const fmt = (x) => validLevel(x) ? `${x.price.toFixed(2)} / ${Math.round(x.vol)}` : "\u2014";
  return [
    ...Array.from({ length: 5 }, (_, i) => fmt(askLevels[4 - i])),
    ...Array.from({ length: 5 }, (_, i) => fmt(bidLevels[i]))
  ];
}
function renderOrderBook(q) {
  if (!q) return el("div", { class: "empty" }, ["\u76D8\u53E3\u6570\u636E\u6682\u65E0"]);
  const levels = formatOrderLevels(q.order_book);
  const askRows = levels.slice(0, 5).map((text, i) => kv3(`\u5356${5 - i}`, text, "is-down"));
  const bidRows = levels.slice(5).map((text, i) => kv3(`\u4E70${i + 1}`, text, "is-up"));
  const shares = q.total_mv && q.price ? q.total_mv / q.price : 0;
  const floatShares = q.float_mv && q.price ? q.float_mv / q.price : 0;
  const stats2 = el("div", { class: "td-kvgrid" }, [
    kv3("\u73B0\u4EF7", fmtOrDash(q.price, 2), pctClass(q.change ?? 0)),
    kv3("\u4ECA\u5F00", fmtOrDash(q.open, 2)),
    kv3("\u6DA8\u8DCC", q.change == null ? "\u2014" : `${q.change >= 0 ? "+" : ""}${q.change.toFixed(2)}`, pctClass(q.change ?? 0)),
    kv3("\u6700\u9AD8", fmtOrDash(q.high, 2)),
    kv3("\u6DA8\u5E45", sgnPct(q.change_pct), pctClass(q.change_pct ?? 0)),
    kv3("\u6700\u4F4E", fmtOrDash(q.low, 2)),
    kv3("\u603B\u624B", yi(q.volume)),
    kv3("\u91CF\u6BD4", fmtOrDash(q.volume_ratio, 2)),
    kv3("\u5916\u76D8", yi(q.outer)),
    kv3("\u5185\u76D8", yi(q.inner)),
    kv3("\u6362\u624B", q.turnover_pct == null ? "\u2014" : `${q.turnover_pct.toFixed(2)}%`),
    kv3("\u80A1\u672C", yi(shares)),
    kv3("\u51C0\u8D44", q.pb && q.price ? (q.price / q.pb).toFixed(2) : "\u2014"),
    kv3("\u6D41\u901A", yi(floatShares)),
    kv3("\u6536\u76CA", q.pe_dyn && q.price ? (q.price / q.pe_dyn).toFixed(2) : "\u2014"),
    kv3("PE(\u52A8)", fmtOrDash(q.pe_dyn, 2))
  ]);
  return el("div", { class: "col" }, [
    el("div", { class: "td-price" }, [
      el("span", { class: "num" }, [fmtOrDash(q.price, 2)]),
      el("span", { class: `num ${pctClass(q.change ?? 0)}` }, [
        `${q.change == null ? "" : q.change >= 0 ? "+" : ""}${fmtOrDash(q.change, 2)}  ${sgnPct(q.change_pct)}`
      ])
    ]),
    el("div", { class: "td-kvgrid" }, askRows),
    el("div", { class: "td-mid" }, [q.name || q.code || ""]),
    el("div", { class: "td-kvgrid" }, bidRows),
    stats2
  ]);
}
function renderMinuteDetail(minute) {
  const rowsHost = el("div", { class: "td-detail-list" });
  const rows = [];
  let active = -1;
  minute.slice(0, DETAIL_LIMIT).forEach((m, i) => {
    const prev = i > 0 ? minute[i - 1] : null;
    const vol = Number.isFinite(m.vol) ? Math.max(0, m.vol) : null;
    const amt = Number.isFinite(m.amount) ? Math.max(0, m.amount) : null;
    const price = Number.isFinite(m.price) ? m.price : null;
    const prevPrice = prev && Number.isFinite(prev.price) ? prev.price : null;
    const diff = price !== null && prevPrice !== null ? price - prevPrice : null;
    const arrow = diff === null ? "" : diff > 0 ? "\u2191" : diff < 0 ? "\u2193" : " ";
    const row = el("div", {
      class: "td-detail-row",
      onclick: () => setActive(i)
    }, [
      el("span", { class: "num" }, [normT(m.t)]),
      el("span", { class: `num ${pctClass(diff)}` }, [`${fmtOrDash(price, 2)}${arrow}`]),
      el("span", { class: "num" }, [vol === null ? "\u2014" : fmtNum(vol, 0)]),
      el("span", { class: "num" }, [amt === null ? "\u2014" : fmtNum(amt / 1e4, 1)])
    ]);
    rows.push(row);
    rowsHost.append(row);
  });
  function setActive(i) {
    if (!rows.length) return;
    active = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach((r, j) => r.classList.toggle("is-active", j === active));
    rows[active].scrollIntoView({ block: "nearest" });
  }
  const node = el("div", { class: "col" }, [
    el("div", { class: "td-detail-head" }, ["\u65F6\u95F4", "\u4EF7\u683C", "\u91CF(\u624B)", "\u989D(\u4E07)"]),
    rowsHost
  ]);
  return { node, setActive };
}
function renderMarket(d) {
  const q = d.quote ?? {};
  const s = d.stats ?? {};
  const f = d.finance ?? {};
  const c = d.company ?? {};
  const fc = d.forecast ?? {};
  const mg = d.margin?.[0];
  return el("div", { class: "col" }, [
    section("\u884C\u60C5\uFF08\u65E5K\uFF09", el("div", { class: "col" }, [
      kv3("60\u65E5", sgnPct(s.pct_60d), pctClass(s.pct_60d ?? 0)),
      kv3("360\u65E5", sgnPct(s.pct_360d), pctClass(s.pct_360d ?? 0)),
      kv3("\u4ECA\u5E74", sgnPct(s.pct_ytd), pctClass(s.pct_ytd ?? 0)),
      kv3("\u4E00\u5E74\u9AD8", fmtOrDash(s.hi_1y, 2)),
      kv3("\u4E00\u5E74\u4F4E", fmtOrDash(s.lo_1y, 2))
    ])),
    section("\u4F30\u503C/\u5E02\u503C", el("div", { class: "col" }, [
      kv3("\u603B\u5E02\u503C", yi(q.total_mv)),
      kv3("\u6D41\u901A\u5E02\u503C", yi(q.float_mv)),
      kv3("PE(\u52A8)", fmtOrDash(q.pe_dyn, 2)),
      kv3("PB", fmtOrDash(q.pb, 2)),
      kv3("\u91CF\u6BD4", fmtOrDash(q.volume_ratio, 2)),
      kv3("\u6362\u624B", q.turnover_pct == null ? "\u2014" : `${q.turnover_pct.toFixed(2)}%`)
    ])),
    section("\u8D22\u52A1\uFF08\u62A5\u544A\u671F\uFF09", el("div", { class: "col" }, [
      // 直接传原始值：Number(null)===0 会把「上游没给」伪装成真实 0 元/0%
      kv3("\u8425\u6536", yi(f.revenue)),
      kv3("\u8425\u6536\u540C\u6BD4", sgnPct(f.yoy_revenue)),
      kv3("\u51C0\u5229", yi(f.net_profit)),
      kv3("\u51C0\u5229\u540C\u6BD4", sgnPct(f.yoy_profit)),
      kv3("EPS", fmtOrDash(f.eps, 2)),
      kv3("ROE", sgnPct(f.roe))
    ])),
    section("\u5E74\u5EA6\u51C0\u5229(\u4EBF)", el("div", { class: "col" }, (d.profit_trend ?? []).map((p) => kv3(String(p.year), `${yi(p.net_profit)} / ${sgnPct(p.yoy)}`, pctClass(p.yoy ?? 0))))),
    section("\u4E3B\u529B\u591A\u7A7A", el("div", { class: "col" }, [
      kv3("\u591A\u65B9", sgnPct(d.sentiment?.bull_pct), pctClass(d.sentiment?.bull_pct ?? 0)),
      kv3("\u7A7A\u65B9", sgnPct(d.sentiment?.bear_pct), pctClass(-(d.sentiment?.bear_pct ?? 0))),
      kv3("\u7EDF\u8BA1\u5929\u6570", String(d.sentiment?.days ?? "\u2014"))
    ])),
    section(`\u878D\u8D44\u878D\u5238${mg?.date ? ` (${mg.date})` : ""}`, el("div", { class: "col" }, [
      kv3("\u878D\u8D44\u4F59\u989D", yi(mg?.rzye)),
      kv3("\u878D\u5238\u4F59\u989D", yi(mg?.rqye)),
      kv3("\u4E24\u878D\u5408\u8BA1", yi(mg?.rzrqye)),
      kv3("\u878D\u8D44\u5360\u6BD4", mg?.rzyezb == null ? "\u2014" : `${(mg.rzyezb * 100).toFixed(2)}%`)
    ])),
    section("\u80A1\u4E1C\u6237\u6570", el("div", { class: "col" }, (d.holders ?? []).slice(0, 3).map((h) => kv3(h.date.slice(5), `${h.total.toLocaleString()} / ${sgnPct(h.change_pct)}`, pctClass(h.change_pct ?? 0))))),
    section("\u9F99\u864E\u699C", el("div", { class: "col" }, (d.lhb ?? []).slice(0, 2).map((h) => kv3(h.date.slice(5), `${yi(h.amount)} / ${sgnPct(h.change_pct)}`, pctClass(h.change_pct ?? 0))))),
    section(`\u5317\u5411\u8D44\u91D1${d.north?.latest_date ? ` (${d.north.latest_date})` : ""}`, el("div", { class: "col" }, [
      kv3("\u6301\u80A1(\u4E07\u80A1)", fmtOrDash(d.north?.holdings, 2)),
      kv3("\u6301\u80A1\u5E02\u503C", yi(d.north?.hold_value)),
      kv3("\u6301\u80A1\u5360\u6BD4", d.north?.ratio == null ? "\u2014" : `${d.north.ratio.toFixed(2)}%`),
      kv3("\u53D8\u5316\u7387", sgnPct(d.north?.change_pct))
    ])),
    section("\u516C\u53F8", el("div", { class: "col" }, [
      kv3("\u540D\u79F0", c.org_name || "\u2014"),
      kv3("\u884C\u4E1A", c.industry || "\u2014"),
      kv3("\u5E02\u573A", c.market || "\u2014")
    ])),
    section("\u76C8\u5229\u9884\u6D4B", el("div", { class: "col" }, [
      kv3("\u673A\u6784\u6570", String(fc.org_num ?? "\u2014")),
      kv3("\u4E70\u5165", String(fc.buy_num ?? "\u2014")),
      kv3("\u589E\u6301", String(fc.add_num ?? "\u2014")),
      ...(fc.eps_years ?? []).map((e) => kv3(`${e.year} ${e.mark}`, fmtOrDash(e.eps, 2)))
    ])),
    section(`\u6700\u65B0\u516C\u544A (${(d.announcements ?? []).length})`, el("div", { class: "col" }, (d.announcements ?? []).slice(0, 10).map((a) => el("div", {
      class: "td-ann",
      title: a.title,
      onclick: () => {
        void openAnnouncementById(a.code);
      }
    }, [el("span", { class: "page__sub" }, [a.date.slice(5)]), el("span", {}, [a.title])]))))
  ]);
}
async function openAnnouncementById(code) {
  if (!code) return;
  try {
    const { openAnnouncement: openAnnouncement2 } = await Promise.resolve().then(() => (init_dtExtra(), dtExtra_exports));
    await openAnnouncement2(code);
  } catch {
  }
}
async function renderTradeDesk(host, secid, onSwitchKline) {
  let data = null;
  let subs2 = loadSubs();
  let activeMinute = -1;
  let disposed = false;
  let view = "minute";
  let kline = null;
  let removeCtx = null;
  let code = String(secid);
  const leftTop = el("div", { class: "td-chart" });
  const leftSubs = el("div", { class: "col" });
  const minuteView = el("div", { class: "td-minute-view col" }, [leftTop, leftSubs]);
  const klineHost = el("div", { class: "td-kline-host" });
  const midHost = el("div", { class: "col" });
  const rightHost = el("div", { class: "td-right" });
  const status = el("span", { class: "page__sub" }, ["\u52A0\u8F7D\u4E2D\u2026"]);
  const subConfigBtn = el("button", {
    class: "btn btn--sm",
    title: "\u914D\u7F6E\u526F\u56FE\uFF08\u6700\u591A 5 \u4E2A\uFF09",
    // 按当前视图分发，避免 K线视图同时打开分钟与 K线两个配置弹窗
    onclick: () => {
      if (view === "kline") kline?.configSubs();
      else openSubConfig();
    }
  }, ["\u2699 \u526F\u56FE"]);
  const refreshBtn = el("button", {
    class: "btn btn--sm",
    title: "\u7ACB\u5373\u5237\u65B0\u884C\u60C5",
    onclick: () => {
      void load(true);
    }
  }, ["\u21BB \u5237\u65B0"]);
  const root2 = el("div", { class: "td-desk" }, [
    el("div", { class: "td-toolbar" }, [
      el("div", { class: "row" }, [status]),
      el("div", { class: "row gap" }, [subConfigBtn, refreshBtn])
    ]),
    el("div", { class: "td-cols" }, [
      el("div", { class: "td-left" }, [minuteView, klineHost]),
      el("div", { class: "td-mid" }, [midHost]),
      rightHost
    ])
  ]);
  klineHost.style.display = "none";
  host.append(root2);
  function openSubConfig() {
    const selects = subs2.map((id, idx) => {
      const sel = el("select", { class: "select", "aria-label": `\u526F\u56FE ${idx + 1} \u7C7B\u578B` });
      for (const t of SUB_TYPES) {
        sel.append(el("option", { value: t.id, selected: t.id === id }, [t.name]));
      }
      return sel;
    });
    const countSel = el("select", { class: "select", "aria-label": "\u526F\u56FE\u6570\u91CF" });
    for (let i = 1; i <= 5; i++) countSel.append(el("option", { value: String(i), selected: i === subs2.length }, [`${i} \u4E2A\u526F\u56FE`]));
    const apply = () => {
      subs2 = selects.slice(0, Number(countSel.value)).map((s) => s.value);
      saveSubs(subs2);
      paintSubs();
      modal2.remove();
    };
    const modal2 = el("div", { class: "modal-mask" }, [
      el("div", { class: "card", style: { width: "min(420px, 92vw)" } }, [
        el("h3", { class: "card__title" }, ["\u5206\u949F\u526F\u56FE\u914D\u7F6E"]),
        el("div", { class: "col" }, [countSel, ...selects]),
        el("div", { class: "row", style: { justifyContent: "flex-end", gap: "8px" } }, [
          el("button", { class: "btn btn--sm", onclick: () => modal2.remove() }, ["\u53D6\u6D88"]),
          el("button", { class: "btn btn--sm", onclick: apply }, ["\u5E94\u7528"])
        ])
      ])
    ]);
    document.body.append(modal2);
  }
  function paintSubs() {
    const safe = data ?? { code: secid };
    leftSubs.replaceChildren(...subs2.map((id) => {
      const name = SUB_TYPES.find((t) => t.id === id)?.name ?? id;
      return el("div", { class: "td-sub" }, [
        el("div", { class: "td-sub-h" }, [name]),
        // day5 副图需要近 5 日主力数据；不传会导致该副图永远「暂无数据」
        renderSubchart(id, safe, safe.day_fund_5d)
      ]);
    }));
  }
  function paint() {
    if (!data) return;
    const q = data.quote ?? {};
    code = q.code || code;
    status.textContent = `${q.name || ""} \xB7 \u6570\u636E\u6E90 ${q.source || "\u2014"} \xB7 ${(/* @__PURE__ */ new Date()).toLocaleTimeString("zh-CN")}`;
    leftTop.replaceChildren(renderMinuteChart(data.minute ?? [], q.pre_close || q.price || 0));
    paintSubs();
    midHost.replaceChildren(renderOrderBook(q));
    const detail = renderMinuteDetail(data.minute ?? []);
    midHost.append(detail.node);
    if (activeMinute >= 0) detail.setActive(activeMinute);
    root2._setActive = (i) => {
      activeMinute = i;
      detail.setActive(i);
    };
    rightHost.replaceChildren(renderMarket(data));
  }
  async function load(retry = false) {
    if (disposed) return;
    try {
      data = await api.getDtQuoteDetail(secid);
      paint();
    } catch (e) {
      if (retry && !disposed) {
        status.textContent = "\u884C\u60C5\u52A0\u8F7D\u8F83\u6162\uFF0C\u6B63\u5728\u91CD\u8BD5\u2026";
        await new Promise((r) => window.setTimeout(r, 800));
        if (!disposed) await load(false);
        return;
      }
      status.textContent = `\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`;
    }
  }
  function switchView(next) {
    if (view === next) return;
    view = next;
    minuteView.style.display = next === "minute" ? "" : "none";
    klineHost.style.display = next === "kline" ? "" : "none";
    subConfigBtn.textContent = next === "kline" ? "\u2699 K\u7EBF\u526F\u56FE" : "\u2699 \u526F\u56FE";
    if (next === "kline" && !kline) {
      kline = createKlineView(secid, code, () => switchView("minute"));
      klineHost.append(kline.node);
    }
  }
  const onDblClickKline = () => switchView("kline");
  const onKey = (e) => {
    if (view !== "minute") return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    e.preventDefault();
    const setter = root2._setActive;
    setter?.((data?.minute?.length ?? 0) > 0 ? Math.max(0, Math.min(
      (data?.minute?.length ?? 1) - 1,
      (activeMinute < 0 ? -1 : activeMinute) + (e.key === "ArrowDown" ? 1 : -1)
    )) : 0);
    if (activeMinute < 0) activeMinute = 0;
  };
  document.addEventListener("keydown", onKey);
  leftTop.addEventListener("dblclick", onDblClickKline);
  removeCtx = installContextMenu(root2, [
    {
      id: "cfgSub",
      label: "\u2699 \u526F\u56FE\u914D\u7F6E",
      onClick: () => {
        if (view === "kline") kline?.configSubs();
        else openSubConfig();
      }
    },
    { id: "cfgKlineSub", label: "\u{1F4CA} K\u7EBF\u526F\u56FE\u914D\u7F6E", klineOnly: true, onClick: () => kline?.configSubs() },
    { id: "fundFlow", label: "\u{1F4A7} \u8D44\u91D1\u6D41\u660E\u7EC6", onClick: () => {
      if (data) showFundFlow(data, code);
    } },
    { id: "exportCsv", label: "\u{1F4E5} \u5BFC\u51FA CSV", onClick: () => {
      if (data) exportDeskCsv(data, code);
    } },
    { id: "refresh", label: "\u{1F504} \u7ACB\u5373\u5237\u65B0", onClick: () => {
      void load(true);
    } }
  ]);
  await load(true);
  const timer = window.setInterval(() => {
    if (view === "minute") void load();
  }, REFRESH_MS);
  return () => {
    disposed = true;
    window.clearInterval(timer);
    document.removeEventListener("keydown", onKey);
    leftTop.removeEventListener("dblclick", onDblClickKline);
    removeCtx?.();
    kline?.destroy();
    kline = null;
  };
}
var DEFAULT_SUBS, SUB_CONFIG_KEY, REFRESH_MS, DETAIL_LIMIT, validLevel;
var init_tradeDesk = __esm({
  "src/pages/tradeDesk.ts"() {
    "use strict";
    init_store();
    init_api();
    init_tradeChart();
    init_table();
    init_tradeDeskKline();
    init_tradeDeskTools();
    DEFAULT_SUBS = ["volfs", "mainflow", "game"];
    SUB_CONFIG_KEY = "tanghulu.tradeDesk.subs";
    REFRESH_MS = 3e4;
    DETAIL_LIMIT = 240;
    validLevel = (x) => !!x && Number.isFinite(x.price) && x.price > 0 && Number.isFinite(x.vol) && x.vol >= 0;
  }
});

// src/pages/stock.ts
var stock_exports = {};
__export(stock_exports, {
  openStock: () => openStock,
  render: () => render22
});
function cnDayStr2(t) {
  const d = new Date(t + 8 * 36e5);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
async function render22(host, params) {
  let secid = params.secid ? String(params.secid) : "";
  let klt = 101;
  let fqt = 1;
  let style = "hollow";
  let indicatorIds = [...DEFAULT_INDICATORS];
  let chart = null;
  let bars2 = [];
  let quote = null;
  const headHost = el("div", { class: "stock__head" });
  const toolbar = el("div", { class: "row" });
  const chartHost = el("div", { class: "stock__chart" });
  const readout = el("div", { class: "stock__readout" });
  const sideHost = el("div", { class: "stock__side scroll-x" });
  const deskHost = el("div", { class: "stock__desk" });
  const crumbs = Array.isArray(params.crumbs) ? params.crumbs : [];
  const crumbNode = renderCrumbs(crumbs);
  const body = el("div", { class: "stock__body" }, [
    el("div", { class: "stock__main" }, [chartHost, readout]),
    sideHost
  ]);
  const root2 = el("div", { class: "stock" }, [
    ...crumbNode ? [crumbNode] : [],
    headHost,
    el("div", { class: "stock__tabs" }, [
      el("button", { class: "btn btn--sm is-on", "data-view": "kline" }, ["K\u7EBF\u8BE6\u60C5"]),
      el("button", { class: "btn btn--sm", "data-view": "desk" }, ["\u5206\u65F6\u4EA4\u6613\u53F0"])
    ]),
    toolbar,
    body,
    deskHost
  ]);
  host.append(root2);
  const kltSel = el("select", { class: "select", "aria-label": "K \u7EBF\u5468\u671F" }, KLT_OPTIONS3.map(
    (k) => el("option", { value: String(k.v), selected: k.v === klt }, [k.n])
  ));
  const fqtSel = el("select", { class: "select", "aria-label": "\u590D\u6743\u65B9\u5F0F" }, FQT_OPTIONS.map(
    (f) => el("option", { value: String(f.v), selected: f.v === fqt }, [f.n])
  ));
  const styleSel = el("select", { class: "select", "aria-label": "K \u7EBF\u6837\u5F0F" }, STYLE_OPTIONS.map(
    (s) => el("option", { value: s.v, selected: s.v === style }, [s.n])
  ));
  const indicatorPicker = multiSelect({
    options: INDICATORS.map((ind) => {
      const unlocked = store.hasIndicator(ind.id);
      return {
        value: ind.id,
        label: unlocked ? ind.name : `${ind.name} \u{1F512}`,
        disabled: !unlocked,
        title: unlocked ? ind.name : `${ind.name}\uFF08\u5F53\u524D\u6863\u4F4D\u4E0D\u53EF\u7528\uFF0C\u5347\u7EA7\u4F1A\u5458\u89E3\u9501\uFF09`
      };
    }),
    selected: indicatorIds,
    placeholder: "\u9009\u62E9\u6307\u6807",
    width: 210,
    onChange: (values) => {
      const limit = indicatorLimit();
      let ids = values;
      if (limit > 0 && ids.length > limit) {
        ids = ids.slice(0, limit);
        indicatorPicker.setSelected(ids);
        toast(`\u5F53\u524D\u6863\u4F4D\u6BCF\u5F20\u56FE\u6700\u591A ${limit} \u4E2A\u6307\u6807\uFF0C\u5DF2\u4FDD\u7559\u524D ${limit} \u4E2A\uFF1B\u5347\u7EA7\u4F1A\u5458\u53EF\u53E0\u52A0\u66F4\u591A`, "warn");
      }
      indicatorIds = ids;
      indicatorPicker.setTitle(`\u5DF2\u9009 ${ids.length} \u4E2A \xB7 \u4E0A\u9650 ${limit}`);
      applySpec();
    }
  });
  indicatorPicker.setTitle(`\u5DF2\u9009 ${indicatorIds.length} \u4E2A \xB7 \u4E0A\u9650 ${indicatorLimit()}`);
  kltSel.addEventListener("change", () => {
    klt = Number(kltSel.value);
    void loadKline();
  });
  fqtSel.addEventListener("change", () => {
    fqt = Number(fqtSel.value);
    void loadKline();
  });
  styleSel.addEventListener("change", () => {
    style = styleSel.value;
    applySpec();
  });
  toolbar.append(
    el("span", { class: "page__sub" }, ["\u5468\u671F"]),
    kltSel,
    el("span", { class: "page__sub" }, ["\u590D\u6743"]),
    fqtSel,
    el("span", { class: "page__sub" }, ["\u6837\u5F0F"]),
    styleSel,
    el("span", { class: "page__sub" }, ["\u6307\u6807"]),
    indicatorPicker.root,
    el("button", {
      class: "btn btn--sm",
      title: "\u811A\u672C\u6307\u6807\uFF1A\u7528 TScript \u5199\u81EA\u5B9A\u4E49\u6307\u6807\u5E76\u753B\u5230\u56FE\u4E0A",
      onclick: () => openScriptPanel(() => applySpec())
    }, ["\u811A\u672C\u6307\u6807"]),
    el("span", { style: { flex: "1" } }),
    el("button", { class: "btn btn--sm", onclick: () => void loadAll() }, ["\u5237\u65B0"])
  );
  function renderHead() {
    if (!quote) {
      headHost.replaceChildren(el("div", { class: "page__sub" }, ["\u52A0\u8F7D\u884C\u60C5\u2026"]));
      return;
    }
    const cls = pctClass(quote.pct);
    const watched = store.isWatched(quote.secid);
    headHost.replaceChildren(
      el("div", { class: "row" }, [
        el("b", { class: "stock__name" }, [quote.name || "\u2014"]),
        el("span", { class: "page__sub num" }, [displayCode(quote.secid)]),
        el("span", { class: `stock__price num ${cls}` }, [fmtNum(quote.price)]),
        el("span", { class: `num ${cls}` }, [
          `${quote.change >= 0 ? "+" : ""}${fmtNum(quote.change)}`
        ]),
        el("span", { class: `num ${cls}` }, [
          `${quote.pct >= 0 ? "+" : ""}${fmtNum(quote.pct)}%`
        ]),
        // 盘前（未开盘）最新价其实是昨收，必须标出来，不能让人误读成实时价
        quote.stale ? el("span", { class: "tbl__stale", title: "\u5F53\u524D\u5C1A\u672A\u5F00\u76D8\uFF0C\u663E\u793A\u7684\u662F\u4E0A\u4E00\u4EA4\u6613\u65E5\u6536\u76D8\u4EF7" }, ["\u6628\u6536"]) : null,
        el("span", { style: { flex: "1" } }),
        el("button", {
          class: "btn btn--sm",
          onclick: () => {
            store.toggleWatch(quote.secid);
            renderHead();
            toast(watched ? "\u5DF2\u79FB\u51FA\u81EA\u9009" : "\u5DF2\u52A0\u5165\u81EA\u9009", watched ? "info" : "ok");
          }
        }, [watched ? "\u2605 \u79FB\u51FA\u81EA\u9009" : "\u2606 \u52A0\u5165\u81EA\u9009"])
      ])
    );
  }
  function applySpec() {
    if (!chart || !bars2.length) return;
    chart.setSpec(buildChartSpec(bars2, indicatorIds, style, { scripts: store.enabledScripts() }));
  }
  async function loadKline() {
    if (!secid) return;
    chartHost.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D K \u7EBF\u2026"]));
    let series;
    try {
      series = await api.getKline(secid, klt, fqt, clampKlineLimit(1500));
    } catch (e) {
      chartHost.replaceChildren(el("div", { class: "empty" }, [`K \u7EBF\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
      return;
    }
    if (!series.bars.length) {
      chartHost.replaceChildren(el("div", { class: "empty" }, ["\u6682\u65E0 K \u7EBF\u6570\u636E"]));
      return;
    }
    bars2 = series.bars;
    if (series.prevCloseUnknown && quote?.prevClose && bars2.length) {
      const first = bars2[0];
      bars2 = [{ ...first, pct: (first.close - quote.prevClose) / quote.prevClose * 100 }, ...bars2.slice(1)];
    }
    chartHost.replaceChildren();
    chart?.destroy();
    chart = createChart(chartHost, { style, showVolume: true, theme: store.get().settings.theme });
    chart.setData(bars2);
    applySpec();
    chart.on((e) => {
      if (e.type === "dblclick" && e.data?.bar) {
        openDayDetail(e.data.bar);
        return;
      }
      if (e.type !== "crosshair" || !e.data?.bar) return;
      const b = e.data.bar;
      readout.textContent = [
        new Date(b.t).toLocaleDateString("zh-CN"),
        `\u5F00 ${fmtNum(b.open)}`,
        `\u9AD8 ${fmtNum(b.high)}`,
        `\u4F4E ${fmtNum(b.low)}`,
        `\u6536 ${fmtNum(b.close)}`,
        `\u6DA8\u8DCC ${b.pct >= 0 ? "+" : ""}${fmtNum(b.pct)}%`,
        `\u91CF ${fmtAmount(b.volume)}`
      ].join("\u3000");
    });
    if (series.source) {
      const name = series.source === "sina" ? "\u65B0\u6D6A" : series.source === "tencent" ? "\u817E\u8BAF" : series.source === "tdx" ? "\u901A\u8FBE\u4FE1" : series.source;
      const adj = series.adjust === "none" ? "\u4E0D\u590D\u6743" : series.adjust === "qfq" ? "\u524D\u590D\u6743" : series.adjust === "hfq" ? "\u540E\u590D\u6743" : "";
      chartHost.append(el("div", {
        class: "tbl__src",
        title: "\u5F53\u524D\u4F7F\u7528\u516C\u5F00\u5907\u7528\u901A\u9053\u53D6\u6570\uFF0C\u53E3\u5F84\u4E0E\u4E3B\u901A\u9053\u53EF\u80FD\u4E0D\u540C"
      }, [`\u964D\u7EA7\u6570\u636E\u6E90 ${name}${adj ? ` \xB7 ${adj}` : ""}`]));
    }
  }
  function openDayDetail(bar) {
    const idx = bars2.findIndex((b) => b.t === bar.t);
    const prev = idx > 0 ? bars2[idx - 1] : void 0;
    const prevClose = prev?.close ?? bar.open;
    const change = prevClose > 0 ? Number((bar.close - prevClose).toFixed(2)) : 0;
    const pct2 = prevClose > 0 ? Number(((bar.close - prevClose) / prevClose * 100).toFixed(2)) : bar.pct;
    const amplitude = prevClose > 0 ? Number(((bar.high - bar.low) / prevClose * 100).toFixed(2)) : null;
    const dayCn = cnDayStr2(bar.t);
    const canvas = el("canvas", { class: "daydetail__chart" });
    const tip = el("div", {
      class: "card",
      style: {
        position: "absolute",
        display: "none",
        pointerEvents: "none",
        zIndex: "5",
        padding: "4px 6px",
        fontSize: "11px",
        lineHeight: "1.5",
        whiteSpace: "pre-line"
      }
    });
    const chartBox = el("div", { class: "daydetail__chartbox" }, [canvas, tip]);
    const note = el("div", { class: "page__sub" }, ["\u52A0\u8F7D\u5F53\u65E5\u5206\u65F6\u2026"]);
    const modal2 = el("div", { class: "modal" });
    let intradayCleanup = null;
    const closeModal = () => {
      intradayCleanup?.();
      intradayCleanup = null;
      modal2.remove();
    };
    const panel = el("div", { class: "modal__panel daydetail" }, [
      el("h3", { class: "modal__title" }, [`\u65E5K\u8BE6\u60C5 \xB7 ${dayCn} ${quote?.name ?? ""}`]),
      el("div", { class: "stock__kvgrid" }, [
        kv4("\u5F00\u76D8", fmtNum(bar.open)),
        kv4("\u6700\u9AD8", fmtNum(bar.high)),
        kv4("\u6700\u4F4E", fmtNum(bar.low)),
        kv4("\u6536\u76D8", fmtNum(bar.close)),
        kv4("\u6DA8\u8DCC\u989D", `${change >= 0 ? "+" : ""}${fmtNum(change)}`, pctClass(change)),
        kv4("\u6DA8\u8DCC\u5E45", `${pct2 >= 0 ? "+" : ""}${fmtNum(pct2)}%`, pctClass(pct2)),
        kv4("\u632F\u5E45", amplitude === null ? "\u2014" : `${fmtNum(amplitude)}%`),
        kv4("\u6210\u4EA4\u91CF", fmtAmount(bar.volume)),
        kv4("\u6210\u4EA4\u989D", fmtAmount(bar.amount)),
        kv4("\u6362\u624B\u7387", bar.turnover > 0 ? `${fmtNum(bar.turnover)}%` : "\u2014")
      ]),
      chartBox,
      note,
      el("div", { style: { marginTop: "12px", textAlign: "right" } }, [
        el("button", { class: "btn btn--sm", onclick: closeModal }, ["\u5173\u95ED"])
      ])
    ]);
    modal2.append(panel);
    modal2.addEventListener("click", (e) => {
      if (e.target === modal2) closeModal();
    });
    document.body.append(modal2);
    if (!secid) return;
    void (async () => {
      try {
        const series = await api.getIntraday(secid, dayCn, fqt);
        const mins = series.bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
        if (!mins.length) {
          note.textContent = "\u8BE5\u65E5\u5206\u65F6\u6570\u636E\u4E0D\u53EF\u7528\uFF1A\u672C\u5730\u901A\u8FBE\u4FE1\u5206\u949F\u7EBF\u4EC5\u8986\u76D6\u6709\u9650\u5386\u53F2\u533A\u95F4\uFF0C\u5728\u7EBF\u6E90\u53EA\u63D0\u4F9B\u6700\u8FD1\u6570\u4E2A\u4EA4\u6613\u65E5\uFF1B\u8FD9\u6BB5\u65E5\u671F\u65E0\u4EFB\u4F55\u6570\u636E\u6E90\u6709\u5206\u949F\u7EBF\u3002\u4E0A\u65B9\u65E5K\u6570\u636E\u4E0D\u53D7\u5F71\u54CD\u3002";
          return;
        }
        const lastClose = mins[mins.length - 1].close;
        const diff = bar.close > 0 ? Math.abs(lastClose - bar.close) / bar.close : 1;
        if (diff > 5e-3) {
          note.textContent = `\u8BE5\u65E5\u5206\u65F6\u4E0E\u65E5K\u590D\u6743\u53E3\u5F84\u4E0D\u4E00\u81F4\uFF08\u6536\u76D8\u4EF7\u5DEE ${(diff * 100).toFixed(2)}%\uFF09\uFF0C\u6682\u4E0D\u5C55\u793A\u5206\u65F6\u56FE`;
          return;
        }
        const ok = drawIntraday(canvas, mins, { prevClose });
        if (!ok) {
          note.textContent = "\u8BE5\u65E5\u5206\u65F6\u6570\u636E\u4E0D\u53EF\u7528";
          return;
        }
        intradayCleanup = attachIntradayHover(canvas, mins, { prevClose }, tip);
        const src = series.source ? series.source === "sina" ? "\u65B0\u6D6A" : series.source === "tencent" ? "\u817E\u8BAF" : series.source === "tdx" ? "\u901A\u8FBE\u4FE1" : series.source : "\u4E1C\u8D22\u4E3B\u901A\u9053";
        note.textContent = `\u5F53\u65E5\u5206\u65F6\uFF08${src} \xB7 ${mins.length} \u6839 5 \u5206\u949F\u7EBF \xB7 \u6628\u6536 ${fmtNum(prevClose)}\uFF09\u3000\u4EF7\u683C\u7EBF / \u5747\u4EF7\u7EBF / \u6210\u4EA4\u91CF\u67F1\uFF0C\u60AC\u505C\u67E5\u770B\u660E\u7EC6`;
      } catch (e) {
        note.textContent = `\u5206\u65F6\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`;
      }
    })();
  }
  function kv4(label, value, cls = "") {
    return el("div", { class: "stock__kv" }, [
      el("span", { class: "stock__k" }, [label]),
      el("span", { class: `stock__v num ${cls}` }, [value])
    ]);
  }
  function ratioTitle(cf) {
    switch (cf.ratioSource) {
      case "derived":
        return "\u4E0A\u6E38\u672A\u63D0\u4F9B\u300C\u4E3B\u529B\u51C0\u5360\u6BD4\u300D\uFF0C\u6B64\u503C\u4E3A\u672C\u5730\u515C\u5E95\u7B97\u5F0F\uFF08\u4E3B\u529B\u51C0\u989D \xF7 \u5404\u5355\u7C7B\u51C0\u989D\u7EDD\u5BF9\u503C\u4E4B\u548C\uFF09\uFF0C\u4E0E\u6210\u4EA4\u989D\u53E3\u5F84\u4E0D\u540C";
      case "equivalent":
        return "\u4E3B\u529B\u51C0\u989D \xF7 \u5F53\u65E5\u6210\u4EA4\u989D\uFF08\u4E0E\u4E0A\u6E38 f57 \u540C\u53E3\u5F84\uFF0C\u7531\u672C\u5730\u8BA1\u7B97\uFF09";
      case "unknown":
        return "\u7F3A\u5C11\u5F53\u65E5\u6210\u4EA4\u989D\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u300C\u4E3B\u529B\u51C0\u5360\u6BD4\u300D";
      default:
        return "\u4E3B\u529B\u51C0\u989D \xF7 \u5F53\u65E5\u6210\u4EA4\u989D\uFF08\u4E0A\u6E38\u539F\u503C\u53E3\u5F84\uFF09";
    }
  }
  function flowNotes(cf) {
    const out = [];
    if (cf.degraded) {
      const label = cf.source === "sina" ? "\u65B0\u6D6A\u8D44\u91D1\u6D41" : cf.source || "\u5907\u7528\u901A\u9053";
      out.push(el("div", { class: "page__sub" }, [
        `\u964D\u7EA7\u6570\u636E\u6E90 ${label}\uFF08\u4E3B\u901A\u9053 push2his \u6682\u4E0D\u53EF\u7528\uFF09`
      ]));
    }
    if (cf.ratioSource === "derived") {
      out.push(el("div", { class: "page__sub" }, [
        "\u4E3B\u529B\u51C0\u5360\u6BD4\u4E3A\u672C\u5730\u515C\u5E95\u7B97\u5F0F\uFF08\u4E0A\u6E38\u672A\u63D0\u4F9B\u8BE5\u53E3\u5F84\uFF09\uFF0C\u4E0E\u300C\u4E3B\u529B\u51C0\u989D \xF7 \u6210\u4EA4\u989D\u300D\u4E0D\u53EF\u76F4\u63A5\u6BD4\u8F83"
      ]));
    } else if (cf.ratioSource === "equivalent") {
      out.push(el("div", { class: "page__sub" }, [
        "\u4E3B\u529B\u51C0\u5360\u6BD4 = \u4E3B\u529B\u51C0\u989D \xF7 \u5F53\u65E5\u6210\u4EA4\u989D\uFF08\u4E0E\u4E1C\u8D22 f57 \u540C\u53E3\u5F84\uFF09"
      ]));
    } else if (cf.mainRatio === null) {
      out.push(el("div", { class: "page__sub" }, ["\u7F3A\u5C11\u5F53\u65E5\u6210\u4EA4\u989D\uFF0C\u4E3B\u529B\u51C0\u5360\u6BD4\u65E0\u6CD5\u8BA1\u7B97"]));
    }
    return out;
  }
  async function loadSide() {
    sideHost.replaceChildren(el("div", { class: "empty" }, ["\u52A0\u8F7D\u57FA\u672C\u9762\u2026"]));
    const cards = [];
    if (quote) {
      cards.push(el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u884C\u60C5\u5FEB\u7167"]),
        el("div", { class: "stock__kvgrid" }, [
          kv4("\u6700\u65B0\u4EF7", fmtNum(quote.price), pctClass(quote.pct)),
          kv4("\u6DA8\u8DCC\u989D", `${quote.change >= 0 ? "+" : ""}${fmtNum(quote.change)}`, pctClass(quote.pct)),
          kv4("\u6DA8\u8DCC\u5E45", `${quote.pct >= 0 ? "+" : ""}${fmtNum(quote.pct)}%`, pctClass(quote.pct)),
          kv4("\u6628\u6536", fmtNum(quote.prevClose)),
          kv4("\u4ECA\u5F00", fmtNum(quote.open)),
          kv4("\u6700\u9AD8", fmtNum(quote.high)),
          kv4("\u6700\u4F4E", fmtNum(quote.low)),
          kv4("\u632F\u5E45", `${fmtNum((quote.high - quote.low) / Math.max(quote.prevClose, 1e-4) * 100)}%`),
          kv4("\u6210\u4EA4\u91CF", fmtAmount(quote.volume)),
          kv4("\u6210\u4EA4\u989D", fmtAmount(quote.amount)),
          kv4("\u6362\u624B\u7387", `${fmtOrDash(quote.turnover)}%`),
          kv4("\u91CF\u6BD4", fmtOrDash(quote.volumeRatio)),
          kv4("\u5E02\u76C8\u7387", quote.pe ? fmtNum(quote.pe) : "\u2014"),
          kv4("\u5E02\u51C0\u7387", quote.pb ? fmtNum(quote.pb) : "\u2014"),
          kv4("\u603B\u5E02\u503C", fmtAmount(quote.marketCap)),
          kv4("\u6D41\u901A\u5E02\u503C", fmtAmount(quote.floatCap))
        ])
      ]));
    }
    const financePromise = api.getDtFinanceFull(secid, quote?.price ?? 0).then((data) => ({ data })).catch((e) => ({ data: null, error: e.message }));
    const holdersPromise = api.getDtShareholders(secid).then((data) => ({ data })).catch((e) => ({ data: null, error: e.message }));
    const lhbPromise = api.getDtLhb(secid, 5).then((data) => ({ data })).catch((e) => ({ data: null, error: e.message }));
    const northPromise = api.getDtNorth(secid, 5).then((data) => ({ data })).catch((e) => ({ data: null, error: e.message }));
    const marketPromise = api.getDtFull(secid).catch(() => null);
    let f10 = null;
    let f10Err = "";
    try {
      f10 = await api.getFundamentals(secid);
    } catch (e) {
      f10Err = e.message;
    }
    let newsList = [];
    try {
      newsList = await api.getNews(secid, 20);
    } catch {
      newsList = [];
    }
    try {
      const cf = await api.getCapitalFlow(secid);
      const mainCls = cf.main === null ? "" : pctClass(cf.main);
      cards.push(el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u8D44\u91D1\u6D41\u5411"]),
        el("div", { class: "stock__kvgrid" }, [
          kv4("\u4E3B\u529B\u51C0\u6D41\u5165", fmtAmount(cf.main), mainCls),
          el("div", { class: "stock__kv" }, [
            el("span", { class: "stock__k", title: ratioTitle(cf) }, ["\u4E3B\u529B\u51C0\u5360\u6BD4"]),
            el("span", { class: "stock__v num" }, [
              cf.mainRatio === null ? "\u2014" : `${fmtNum(cf.mainRatio)}%`
            ])
          ]),
          kv4("\u8D85\u5927\u5355", fmtAmount(cf.superLarge)),
          kv4("\u5927\u5355", fmtAmount(cf.large)),
          kv4("\u4E2D\u5355", fmtAmount(cf.medium)),
          kv4("\u5C0F\u5355", fmtAmount(cf.small))
        ]),
        ...flowNotes(cf)
      ]));
    } catch {
      cards.push(el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u8D44\u91D1\u6D41\u5411"]),
        el("div", { class: "page__sub" }, ["\u8D44\u91D1\u6D41\u5411\u6570\u636E\u6682\u4E0D\u53EF\u7528"])
      ]));
    }
    const finance = await financePromise;
    cards.push(buildDtFinanceCard(finance.data, finance.error));
    const holders = await holdersPromise;
    cards.push(buildShareholdersCard(holders.data, holders.error));
    const lhb = await lhbPromise;
    cards.push(buildLhbCard(lhb.data, lhb.error));
    const north = await northPromise;
    cards.push(buildNorthCard(north.data, north.error));
    const market = await marketPromise;
    cards.push(...buildDtMarketCards(market, quote?.price ?? void 0));
    cards.push(buildF10Card({ fundamentals: f10, news: newsList, error: f10Err }));
    cards.push(el("div", { class: "card" }, [
      el("div", { class: "card__title" }, [`\u76F8\u5173\u8D44\u8BAF\uFF08${newsList.length}\uFF09`]),
      newsList.length ? el("div", { class: "col" }, newsList.slice(0, 8).map((n) => {
        const annId = n.source === "\u516C\u53F8\u516C\u544A" && n.id ? n.id : "";
        return el("div", {
          class: "stock__news",
          title: annId ? "\u70B9\u51FB\u67E5\u770B\u516C\u544A\u6B63\u6587" : "",
          style: annId ? { cursor: "pointer" } : {},
          onclick: annId ? () => void openAnnouncement(annId) : void 0
        }, [
          el("div", { class: "stock__newst" }, [n.title]),
          el("div", { class: "page__sub" }, [
            `${n.source || "\u2014"} \xB7 ${new Date(n.publishedAt).toLocaleDateString("zh-CN")}`
          ])
        ]);
      })) : el("div", { class: "page__sub" }, ["\u6682\u65E0\u5173\u8054\u8D44\u8BAF"])
    ]));
    sideHost.replaceChildren(...cards);
  }
  function renderPicker() {
    headHost.replaceChildren(el("div", { class: "row" }, [
      el("b", {}, ["\u4E2A\u80A1\u8BE6\u60C5"]),
      el("span", { class: "page__sub" }, ["\u641C\u7D22\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3\u6253\u5F00\u4EFB\u610F\u6807\u7684"])
    ]));
    const result = el("div", { class: "picker__result" });
    const input = el("input", {
      class: "input",
      placeholder: "\u8F93\u5165\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3\uFF0C\u4F8B\u5982 600519 \u6216 \u8305\u53F0",
      oninput: (e) => {
        const q = e.target.value.trim();
        if (!q) {
          result.replaceChildren();
          return;
        }
        void api.searchSymbols(q, 20).then((list) => {
          result.replaceChildren(...list.map((s) => el("div", {
            class: "picker__row",
            onclick: () => {
              secid = s.secid;
              void loadAll();
            }
          }, [
            el("span", {}, [s.name]),
            el("span", { class: "page__sub num" }, [displayCode(s.secid)])
          ])));
        }).catch(() => result.replaceChildren(el("div", { class: "page__sub" }, ["\u641C\u7D22\u5931\u8D25"])));
      }
    });
    chartHost.replaceChildren(el("div", { class: "stock__picker" }, [input, result]));
    sideHost.replaceChildren();
    readout.textContent = "";
  }
  async function loadAll() {
    if (!secid) {
      renderPicker();
      return;
    }
    headHost.replaceChildren(el("div", { class: "page__sub" }, ["\u52A0\u8F7D\u4E2D\u2026"]));
    try {
      quote = await api.getQuote(secid);
    } catch (e) {
      quote = null;
      headHost.replaceChildren(el("div", { class: "page__sub" }, [`\u884C\u60C5\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
    renderHead();
    await loadKline();
    await loadSide();
  }
  let view = "kline";
  let deskCleanup = null;
  async function switchView(next) {
    if (view === next) return;
    view = next;
    root2.querySelectorAll(".stock__tabs button").forEach((b) => b.classList.toggle("is-on", b.dataset.view === next));
    body.style.display = next === "kline" ? "" : "none";
    deskHost.style.display = next === "desk" ? "" : "none";
    toolbar.style.display = next === "kline" ? "" : "none";
    if (next === "desk") {
      if (!secid) return;
      const { renderTradeDesk: renderTradeDesk2 } = await Promise.resolve().then(() => (init_tradeDesk(), tradeDesk_exports));
      deskCleanup = await renderTradeDesk2(deskHost, secid, () => {
        void switchView("kline");
      });
    } else {
      deskCleanup?.();
      deskCleanup = null;
      deskHost.replaceChildren();
      chart?.resize();
    }
  }
  root2.querySelectorAll(".stock__tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      void switchView(btn.dataset.view);
    });
  });
  deskHost.style.display = "none";
  const onResize = () => chart?.resize();
  window.addEventListener("resize", onResize);
  await loadAll();
  return () => {
    window.removeEventListener("resize", onResize);
    indicatorPicker.destroy();
    deskCleanup?.();
    chart?.destroy();
    chart = null;
  };
}
var KLT_OPTIONS3, FQT_OPTIONS, STYLE_OPTIONS, DEFAULT_INDICATORS;
var init_stock = __esm({
  "src/pages/stock.ts"() {
    "use strict";
    init_api();
    init_store();
    init_secid();
    init_quota();
    init_nav();
    init_crumbs();
    init_chart();
    init_intraday();
    init_plan();
    init_registry();
    init_multiselect();
    init_scriptPanel();
    init_f10();
    init_dtFinance();
    init_dtExtra();
    init_dtMarket();
    init_table();
    KLT_OPTIONS3 = [
      { v: 5, n: "5\u5206" },
      { v: 15, n: "15\u5206" },
      { v: 30, n: "30\u5206" },
      { v: 60, n: "60\u5206" },
      { v: 101, n: "\u65E5" },
      { v: 102, n: "\u5468" },
      { v: 103, n: "\u6708" }
    ];
    FQT_OPTIONS = [
      { v: 1, n: "\u524D\u590D\u6743" },
      { v: 0, n: "\u4E0D\u590D\u6743" },
      { v: 2, n: "\u540E\u590D\u6743" }
    ];
    STYLE_OPTIONS = [
      { v: "hollow", n: "\u7A7A\u5FC3\u8721\u70DB" },
      { v: "ohlc", n: "\u7F8E\u56FD\u7EBF" },
      { v: "area", n: "\u9762\u79EF\u56FE" },
      { v: "hidden", n: "\u9690\u85CFK\u7EBF" }
    ];
    DEFAULT_INDICATORS = ["ma", "vol", "macd"];
  }
});

// src/chart/drawing.ts
function newDrawingId() {
  return `d${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
function serializeDrawings(list) {
  return JSON.stringify((list || []).map((d) => ({ ...d })));
}
function parseDrawings(s) {
  if (!s) return [];
  let raw;
  try {
    raw = JSON.parse(s);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item;
    const d = {
      id: typeof o.id === "string" && o.id ? o.id : newDrawingId(),
      type: typeof o.type === "string" ? o.type : "line",
      x: num2(o.x),
      y: num2(o.y)
    };
    if (o.x2 != null) d.x2 = num2(o.x2);
    if (o.y2 != null) d.y2 = num2(o.y2);
    if (typeof o.color === "string") d.color = o.color;
    if (o.width != null) d.width = num2(o.width);
    if (typeof o.text === "string") d.text = o.text;
    if (o.rotation != null) d.rotation = num2(o.rotation);
    if (Array.isArray(o.points)) {
      const pts = [];
      for (const p of o.points) {
        if (Array.isArray(p) && p.length >= 2) {
          pts.push([num2(p[0]), num2(p[1])]);
        }
      }
      d.points = pts;
    }
    out.push(d);
  }
  return out;
}
function num2(v) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function drawingBounds(d) {
  let minX = d.x;
  let minY = d.y;
  let maxX = d.x;
  let maxY = d.y;
  const eat = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  if (d.points) for (const p of d.points) eat(p[0], p[1]);
  if (d.x2 != null) eat(d.x2, d.y2 != null ? d.y2 : d.y);
  if (d.y2 != null && d.x2 == null) eat(d.x, d.y2);
  return {
    x: minX,
    y: minY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2
  };
}
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function hitTestDrawing(d, x, y, tol = 6) {
  const b = drawingBounds(d);
  switch (d.type) {
    case "pencil": {
      const pts = d.points || [];
      if (pts.length === 0) return false;
      if (pts.length === 1) {
        return Math.hypot(x - pts[0][0], y - pts[0][1]) <= tol;
      }
      for (let i = 1; i < pts.length; i++) {
        if (distToSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= tol) {
          return true;
        }
      }
      return false;
    }
    case "line":
    case "arrow":
    case "projection": {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      return distToSeg(x, y, d.x, d.y, x2, y2) <= tol;
    }
    case "rect":
      return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    case "ellipse": {
      const rx = Math.max(1, b.w / 2);
      const ry = Math.max(1, b.h / 2);
      const nx = (x - b.cx) / (rx + tol);
      const ny = (y - b.cy) / (ry + tol);
      return nx * nx + ny * ny <= 1;
    }
    case "text":
    case "emoji": {
      const w = (d.text || "").length * 9;
      return x >= d.x - tol && x <= d.x + w + tol && y >= d.y - tol && y <= d.y + 16 + tol;
    }
    default:
      return false;
  }
}
function buildDrawing(tool, x, y, x2, y2, opts = {}) {
  const d = {
    id: opts.id ?? newDrawingId(),
    type: tool,
    x,
    y,
    x2,
    y2,
    color: opts.color ?? DEFAULT_COLOR,
    width: opts.width ?? DEFAULT_WIDTH
  };
  if (tool === "pencil") {
    d.points = (opts.points ?? [
      [x, y],
      [x2, y2]
    ]).map((p) => [p[0], p[1]]);
  }
  if (tool === "text") d.text = opts.text ?? "\u6587\u5B57";
  if (tool === "emoji") d.text = opts.text ?? "\u{1F642}";
  return d;
}
function applyGrab(d, mode, p = {}) {
  const out = { ...d };
  const dx = p.dx ?? 0;
  const dy = p.dy ?? 0;
  if (mode === "move") {
    out.x = d.x + dx;
    out.y = d.y + dy;
    if (d.x2 != null) out.x2 = d.x2 + dx;
    if (d.y2 != null) out.y2 = d.y2 + dy;
    if (d.points) {
      out.points = d.points.map((pt) => [pt[0] + dx, pt[1] + dy]);
    }
    return out;
  }
  if (mode === "rotate") {
    out.rotation = p.angle ?? (d.rotation ?? 0);
    return out;
  }
  const b = drawingBounds(d);
  const anchor = p.anchor ?? [b.x, b.y];
  const handle = p.handle ?? [b.x + b.w, b.y + b.h];
  const dirX = Math.sign(handle[0] - anchor[0]) || 1;
  const dirY = Math.sign(handle[1] - anchor[1]) || 1;
  const nx = anchor[0] + dirX * Math.abs(handle[0] + dx - anchor[0]);
  const ny = anchor[1] + dirY * Math.abs(handle[1] + dy - anchor[1]);
  const left = Math.min(anchor[0], nx);
  const right = Math.max(anchor[0], nx);
  const top = Math.min(anchor[1], ny);
  const bottom = Math.max(anchor[1], ny);
  const sx = b.w > 0 ? (right - left) / b.w : 1;
  const sy = b.h > 0 ? (bottom - top) / b.h : 1;
  const mx = (px) => left + (px - b.x) * sx;
  const my = (py) => top + (py - b.y) * sy;
  out.x = mx(d.x);
  out.y = my(d.y);
  if (d.x2 != null) out.x2 = mx(d.x2);
  if (d.y2 != null) out.y2 = my(d.y2);
  if (d.points) {
    out.points = d.points.map((pt) => [mx(pt[0]), my(pt[1])]);
  }
  return out;
}
function drawDrawing(ctx, d, theme) {
  const color = d.color || theme.primary;
  const b = drawingBounds(d);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = d.width ?? DEFAULT_WIDTH;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (d.rotation) {
    ctx.translate(b.cx, b.cy);
    ctx.rotate(d.rotation);
    ctx.translate(-b.cx, -b.cy);
  }
  switch (d.type) {
    case "pencil": {
      const pts = d.points || [];
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], Math.max(1, ctx.lineWidth / 2), 0, Math.PI * 2);
        ctx.fill();
      } else if (pts.length > 1) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
      }
      break;
    }
    case "line":
    case "arrow": {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (d.type === "arrow") {
        const ang = Math.atan2(y2 - d.y, x2 - d.x);
        const len = 12 + (d.width ?? DEFAULT_WIDTH) * 2;
        const spread = 0.42;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - len * Math.cos(ang - spread),
          y2 - len * Math.sin(ang - spread)
        );
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - len * Math.cos(ang + spread),
          y2 - len * Math.sin(ang + spread)
        );
        ctx.stroke();
      }
      break;
    }
    case "projection": {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(d.x, d.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "rect": {
      const x = Math.min(d.x, d.x2 ?? d.x);
      const y = Math.min(d.y, d.y2 ?? d.y);
      const w = Math.abs((d.x2 ?? d.x) - d.x);
      const h = Math.abs((d.y2 ?? d.y) - d.y);
      ctx.strokeRect(x, y, w, h);
      break;
    }
    case "ellipse": {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      const cx = (d.x + x2) / 2;
      const cy = (d.y + y2) / 2;
      const rx = Math.max(0.5, Math.abs(x2 - d.x) / 2);
      const ry = Math.max(0.5, Math.abs(y2 - d.y) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "text":
    case "emoji": {
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = `${Math.max(12, (d.width ?? DEFAULT_WIDTH) * 9)}px ${d.type === "emoji" ? '"Segoe UI Emoji","Apple Color Emoji",sans-serif' : theme.fontFamily}`;
      ctx.fillText(d.text || "", d.x, d.y);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}
function createDrawingLayer(canvas, getGeom) {
  const parent = canvas.parentElement;
  const overlay = document.createElement("canvas");
  overlay.style.position = "absolute";
  overlay.style.left = "0px";
  overlay.style.top = "0px";
  overlay.style.pointerEvents = "none";
  overlay.style.touchAction = "none";
  overlay.style.userSelect = "none";
  if (parent) parent.appendChild(overlay);
  const octxRaw = overlay.getContext("2d");
  if (!octxRaw) throw new Error("[chart] \u65E0\u6CD5\u521B\u5EFA\u7ED8\u56FE\u5C42 Canvas 2D \u4E0A\u4E0B\u6587");
  const octx = octxRaw;
  let tool = "none";
  let theme = DARK_THEME;
  let defColor = DEFAULT_COLOR;
  let defWidth = DEFAULT_WIDTH;
  let drawings = [];
  const undoStack = [];
  let draft = null;
  let onChange = null;
  function notify() {
    try {
      onChange?.();
    } catch {
    }
  }
  let drawing = false;
  let startX = 0;
  let startY = 0;
  let selected = null;
  let grabMode = "move";
  let grabAnchor = [0, 0];
  let grabHandle = [0, 0];
  let grabCenter = [0, 0];
  let grabStartAngle = 0;
  let grabStartRotation = 0;
  let grabSnapshot = "";
  let raf = 0;
  let dirty = true;
  function syncSize() {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    overlay.style.left = `${canvas.offsetLeft}px`;
    overlay.style.top = `${canvas.offsetTop}px`;
    overlay.style.width = `${w}px`;
    overlay.style.height = `${h}px`;
    overlay.width = canvas.width || Math.round(w * dprOf());
    overlay.height = canvas.height || Math.round(h * dprOf());
    schedule();
  }
  function dprOf() {
    const w = canvas.clientWidth || 1;
    return canvas.width ? canvas.width / w : 1;
  }
  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => syncSize());
    ro.observe(canvas);
  }
  syncSize();
  function schedule() {
    dirty = true;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  }
  function paint() {
    if (!dirty) return;
    dirty = false;
    const dpr = dprOf();
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, overlay.width / dpr, overlay.height / dpr);
    for (const d of drawings) drawDrawing(octx, d, theme);
    if (draft) drawDrawing(octx, draft, theme);
    if (tool === "grab" && selected) drawHandles(octx, selected, theme);
  }
  function drawHandles(ctx, d, th) {
    const corners = handlePoints(d);
    ctx.save();
    ctx.fillStyle = th.primary;
    ctx.strokeStyle = th.canvasBg;
    ctx.lineWidth = 1;
    for (const c of corners.slice(0, 4)) {
      ctx.beginPath();
      ctx.rect(c[0] - 3.5, c[1] - 3.5, 7, 7);
      ctx.fill();
      ctx.stroke();
    }
    const rot = corners[4];
    ctx.beginPath();
    ctx.arc(rot[0], rot[1], 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(corners[1][0], corners[1][1]);
    ctx.lineTo(rot[0], rot[1]);
    ctx.stroke();
    ctx.restore();
  }
  function handlePoints(d) {
    const b = drawingBounds(d);
    const c = [b.cx, b.cy];
    const pts = [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
      [b.cx, b.y - 18]
    ];
    const rot = d.rotation ?? 0;
    if (!rot) return pts;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    return pts.map(([px, py]) => {
      const dx = px - c[0];
      const dy = py - c[1];
      return [c[0] + dx * cos - dy * sin, c[1] + dx * sin + dy * cos];
    });
  }
  function pushUndo() {
    undoStack.push(serializeDrawings(drawings));
    if (undoStack.length > 100) undoStack.shift();
  }
  function local(e) {
    const rect = overlay.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function onPointerDown(e) {
    if (tool === "none") return;
    const p = local(e);
    startX = p.x;
    startY = p.y;
    if (tool === "erase") {
      const hit = hitAt(p.x, p.y);
      if (hit) {
        pushUndo();
        drawings = drawings.filter((d) => d.id !== hit.id);
        selected = null;
        schedule();
        notify();
      }
      return;
    }
    if (tool === "grab") {
      const hit = hitAt(p.x, p.y);
      if (!hit) {
        selected = null;
        schedule();
        return;
      }
      selected = hit;
      grabSnapshot = serializeDrawings(drawings);
      const b = drawingBounds(hit);
      grabCenter = [b.cx, b.cy];
      const hp = handlePoints(hit);
      const localCorners = [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x + b.w, b.y + b.h],
        [b.x, b.y + b.h]
      ];
      let mode = "move";
      let anchor = [b.x, b.y];
      let handle = [b.x + b.w, b.y + b.h];
      for (let i = 0; i < 4; i++) {
        if (Math.hypot(p.x - hp[i][0], p.y - hp[i][1]) <= 7) {
          mode = "scale";
          handle = localCorners[i];
          anchor = localCorners[(i + 2) % 4];
          break;
        }
      }
      if (mode === "move") {
        const rot = hp[4];
        if (Math.hypot(p.x - rot[0], p.y - rot[1]) <= 8) {
          mode = "rotate";
        }
      }
      grabMode = mode;
      grabAnchor = anchor;
      grabHandle = handle;
      grabStartAngle = Math.atan2(p.y - grabCenter[1], p.x - grabCenter[0]);
      grabStartRotation = hit.rotation ?? 0;
      drawing = true;
      schedule();
      return;
    }
    drawing = true;
    draft = buildDrawing(tool, p.x, p.y, p.x, p.y, {
      color: defColor,
      width: defWidth
    });
    if (tool === "pencil") draft.points = [[p.x, p.y]];
    schedule();
  }
  function onPointerMove(e) {
    if (tool === "none" || !drawing) return;
    const p = local(e);
    if (tool === "grab" && selected) {
      const dx = p.x - startX;
      const dy = p.y - startY;
      let next;
      if (grabMode === "rotate") {
        const cur = Math.atan2(p.y - grabCenter[1], p.x - grabCenter[0]);
        next = applyGrab(selected, "rotate", {
          angle: grabStartRotation + (cur - grabStartAngle)
        });
      } else if (grabMode === "scale") {
        next = applyGrab(selected, "scale", {
          dx,
          dy,
          anchor: grabAnchor,
          handle: grabHandle
        });
      } else {
        next = applyGrab(selected, "move", { dx, dy });
      }
      drawings = drawings.map((d) => d.id === selected?.id ? next : d);
      selected = next;
      schedule();
      return;
    }
    if (!draft) return;
    if (draft.type === "pencil") {
      const pts = draft.points || [];
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last[0], p.y - last[1]) > 1.5) {
        draft.points = [...pts, [p.x, p.y]];
      }
    } else if (draft.type === "projection") {
      const geom = getGeom();
      const right = geom ? geom.x + geom.w : p.x;
      draft.x = startX;
      draft.y = startY;
      draft.x2 = Math.max(startX, right);
      draft.y2 = startY;
    } else {
      draft.x2 = p.x;
      draft.y2 = p.y;
    }
    schedule();
  }
  function onPointerUp(e) {
    if (tool === "none") return;
    if (tool === "grab") {
      if (drawing && selected) {
        if (serializeDrawings(drawings) !== grabSnapshot) {
          undoStack.push(grabSnapshot);
          notify();
        }
      }
      drawing = false;
      schedule();
      return;
    }
    if (!draft) {
      drawing = false;
      return;
    }
    const p = local(e);
    if (draft.type === "pencil") {
      const pts = draft.points || [];
      if (pts.length < 2) {
        draft = null;
        drawing = false;
        schedule();
        return;
      }
    } else {
      draft.x2 = p.x;
      draft.y2 = p.y;
    }
    if (draft.type === "text" || draft.type === "emoji") {
      const t = promptText(draft.type);
      if (t) draft.text = t;
    }
    pushUndo();
    drawings = [...drawings, draft];
    draft = null;
    drawing = false;
    schedule();
    notify();
  }
  function promptText(kind) {
    const fallback = kind === "emoji" ? "\u{1F642}" : "\u6587\u5B57";
    try {
      if (typeof window !== "undefined" && typeof window.prompt === "function") {
        const v = window.prompt(kind === "emoji" ? "\u8F93\u5165\u8868\u60C5" : "\u8F93\u5165\u6587\u5B57", fallback);
        return v ?? "";
      }
    } catch {
    }
    return fallback;
  }
  function hitAt(x, y) {
    for (let i = drawings.length - 1; i >= 0; i--) {
      if (hitTestDrawing(drawings[i], x, y)) return drawings[i];
    }
    return null;
  }
  overlay.addEventListener("pointerdown", onPointerDown);
  overlay.addEventListener("pointermove", onPointerMove);
  overlay.addEventListener("pointerup", onPointerUp);
  overlay.addEventListener("pointercancel", onPointerUp);
  return {
    setTool(t) {
      tool = t;
      overlay.style.pointerEvents = t === "none" ? "none" : "auto";
      if (t !== "grab") selected = null;
      drawing = false;
      draft = null;
      schedule();
    },
    getTool() {
      return tool;
    },
    add(d) {
      pushUndo();
      drawings = [...drawings, d];
      schedule();
      notify();
    },
    remove(id) {
      if (!drawings.some((d) => d.id === id)) return;
      pushUndo();
      drawings = drawings.filter((d) => d.id !== id);
      schedule();
      notify();
    },
    clear() {
      if (!drawings.length) return;
      pushUndo();
      drawings = [];
      schedule();
      notify();
    },
    undo() {
      const s = undoStack.pop();
      if (s == null) return;
      drawings = parseDrawings(s);
      schedule();
      notify();
    },
    list() {
      return drawings.map((d) => ({ ...d }));
    },
    serialize() {
      return serializeDrawings(drawings);
    },
    deserialize(s) {
      drawings = parseDrawings(s);
      schedule();
      notify();
    },
    hitTest(x, y) {
      return hitAt(x, y);
    },
    destroy() {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      overlay.removeEventListener("pointerdown", onPointerDown);
      overlay.removeEventListener("pointermove", onPointerMove);
      overlay.removeEventListener("pointerup", onPointerUp);
      overlay.removeEventListener("pointercancel", onPointerUp);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      drawings = [];
      undoStack.length = 0;
    },
    setTheme(t) {
      theme = t === "light" ? LIGHT_THEME : DARK_THEME;
      schedule();
    },
    setDefaults(patch) {
      if (patch.color) defColor = patch.color;
      if (typeof patch.width === "number") defWidth = patch.width;
    },
    setOnChange(cb) {
      onChange = cb;
    }
  };
}
var DEFAULT_COLOR, DEFAULT_WIDTH;
var init_drawing = __esm({
  "src/chart/drawing.ts"() {
    "use strict";
    init_theme();
    DEFAULT_COLOR = "#5F92FF";
    DEFAULT_WIDTH = 1.5;
  }
});

// src/pages/drawing.ts
var drawing_exports = {};
__export(drawing_exports, {
  render: () => render23
});
async function render23(host, _params) {
  const settings = store.get().settings;
  let tool = "none";
  let chart = null;
  let layer = null;
  let secid = DEFAULT_SECID;
  let secName = DEFAULT_NAME;
  const toolRow = el("div", { class: "row", style: { flexWrap: "wrap", gap: "6px" } });
  function syncTools() {
    toolRow.replaceChildren(
      ...TOOLS.map(
        (t) => el("span", {
          class: "chip" + (tool === t.id ? " is-on" : ""),
          title: t.desc,
          onclick: () => {
            tool = t.id;
            layer?.setTool(tool);
            syncTools();
          }
        }, [t.name])
      )
    );
  }
  const countLabel = el("span", { class: "page__sub" }, ["\u5171 0 \u4E2A\u56FE\u5F62"]);
  const symbolLabel = el("span", { class: "tag" }, [`${DEFAULT_NAME} ${displayCode(DEFAULT_SECID)}`]);
  const symbolResult = el("div", { class: "picker__result" });
  const symbolInput = el("input", {
    class: "input",
    placeholder: "\u641C\u7D22\u4EE3\u7801 / \u540D\u79F0 / \u62FC\u97F3\uFF0C\u5207\u6362\u7ED8\u56FE\u6807\u7684",
    style: { width: "260px" },
    oninput: (e) => {
      const q = e.target.value.trim();
      if (!q) {
        symbolResult.replaceChildren();
        return;
      }
      void api.searchSymbols(q, 12).then((list) => {
        symbolResult.replaceChildren(...list.map((s) => el("div", {
          class: "picker__row",
          onclick: () => {
            secid = s.secid;
            secName = s.name;
            symbolLabel.textContent = `${s.name} ${displayCode(s.secid)}`;
            symbolResult.replaceChildren();
            e.target.value = "";
            void loadChart();
          }
        }, [
          el("span", {}, [s.name]),
          el("span", { class: "page__sub num" }, [displayCode(s.secid)])
        ])));
      }).catch(() => symbolResult.replaceChildren(el("div", { class: "page__sub" }, ["\u641C\u7D22\u5931\u8D25"])));
    }
  });
  function refreshCount() {
    const n = layer?.list().length ?? 0;
    countLabel.textContent = `\u5171 ${n} \u4E2A\u56FE\u5F62`;
  }
  const chartHost = el("div", { class: "chart-host" });
  const canvasWrap = el("div", {
    style: { position: "relative", height: "520px", border: "1px solid var(--border)", borderRadius: "var(--r-md)", overflow: "hidden" }
  }, [chartHost]);
  const descCard = el("div", { class: "card" }, [
    el("div", { class: "card__title" }, ["\u5DE5\u5177\u8BF4\u660E"]),
    el("div", { class: "col" }, TOOLS.map(
      (t) => el("div", { class: "row", style: { justifyContent: "space-between", padding: "3px 0" } }, [
        el("span", {}, [t.name]),
        el("span", { class: "page__sub" }, [t.desc])
      ])
    )),
    el("div", { class: "page__sub", style: { marginTop: "8px" } }, [
      "\u63D0\u793A\uFF1A\u56FE\u5F62\u7ED8\u5236\u5728\u56FE\u8868\u753B\u5E03\u4E4B\u4E0A\uFF0C\u5207\u6362\u5230\u300C\u6D4F\u89C8\u300D\u5373\u53EF\u6062\u590D\u56FE\u8868\u7684\u5341\u5B57\u5149\u6807\uFF1B",
      "\u7F29\u653E\u4E0E\u5E73\u79FB\u56FE\u8868\u540E\u56FE\u5F62\u4F1A\u8DDF\u968F\u4EF7\u683C\u5750\u6807\u4E00\u8D77\u53D8\u5316\u3002"
    ])
  ]);
  host.append(
    el("div", { class: "page__head" }, [
      el("h2", { class: "page__title" }, ["\u7ED8\u56FE\u5DE5\u5177"]),
      el("span", { class: "page__sub" }, ["\u5728 K \u7EBF\u56FE\u4E0A\u6807\u6CE8\u8D8B\u52BF\u3001\u4E70\u5356\u70B9\u4E0E\u5173\u952E\u533A\u57DF"]),
      el("div", { class: "page__tools" }, [
        el("button", {
          class: "btn btn--sm",
          onclick: () => {
            layer?.undo();
            refreshCount();
            toast("\u5DF2\u64A4\u9500\u4E0A\u4E00\u6B65", "info");
          }
        }, ["\u64A4\u9500"]),
        el("button", {
          class: "btn btn--sm btn--danger",
          onclick: () => {
            layer?.clear();
            refreshCount();
            toast("\u5DF2\u6E05\u7A7A\u753B\u5E03", "info");
          }
        }, ["\u6E05\u7A7A"])
      ])
    ]),
    el("div", { class: "grid grid--2" }, [
      descCard,
      el("div", { class: "card" }, [
        el("div", { class: "card__title" }, ["\u7ED8\u56FE\u5DE5\u5177"]),
        toolRow,
        el("div", { class: "row", style: { marginTop: "10px" } }, [countLabel]),
        el("div", { class: "row", style: { marginTop: "10px", alignItems: "center" } }, [
          symbolInput,
          symbolLabel
        ]),
        symbolResult,
        el("div", { class: "page__sub", style: { marginTop: "8px" } }, [
          `\u5F53\u524D\u6807\u7684\uFF1A${secName}\uFF08${displayCode(secid)}\uFF09\u65E5\u7EBF\u3002\u9009\u4E2D\u4EFB\u4E00\u5DE5\u5177\u540E\u5728\u4E0A\u65B9\u56FE\u8868\u4E2D\u76F4\u63A5\u7ED8\u5236\u3002`
        ])
      ])
    ]),
    el("div", { style: { height: "12px" } }),
    el("div", { class: "card" }, [
      el("div", { class: "card__title" }, ["\u753B\u5E03"]),
      canvasWrap
    ])
  );
  syncTools();
  async function loadChart() {
    try {
      const series = await api.getKline(secid, 101, 1, 300);
      if (!series.bars.length) {
        canvasWrap.replaceChildren(el("div", { class: "empty" }, ["\u6682\u65E0 K \u7EBF\u6570\u636E"]));
        return;
      }
      layer?.destroy();
      chart?.destroy();
      chartHost.replaceChildren();
      chart = createChart(chartHost, {
        style: settings.candleStyle,
        showVolume: true,
        theme: settings.theme
      });
      chart.setData(series.bars);
      chart.setSpec({
        bars: series.bars,
        overlays: [],
        subPanes: [],
        style: settings.candleStyle,
        showVolume: true,
        showGrid: true,
        theme: settings.theme
      });
      const canvas = chartHost.querySelector("canvas");
      if (canvas) {
        canvas.dataset.testid = "drawing-kline-canvas";
        layer = createDrawingLayer(canvas, () => chart?.getGeom() ?? null);
        const overlay = chartHost.querySelector("canvas:last-of-type");
        if (overlay && overlay !== canvas) overlay.dataset.testid = "drawing-overlay-canvas";
        layer.setTool(tool);
        layer.setTheme(settings.theme);
        layer.setOnChange(refreshCount);
        refreshCount();
      }
    } catch (e) {
      canvasWrap.replaceChildren(el("div", { class: "empty" }, [`K \u7EBF\u52A0\u8F7D\u5931\u8D25\uFF1A${e.message}`]));
    }
  }
  await loadChart();
  return () => {
    layer?.destroy();
    chart?.destroy();
  };
}
var DEFAULT_SECID, DEFAULT_NAME, TOOLS;
var init_drawing2 = __esm({
  "src/pages/drawing.ts"() {
    "use strict";
    init_api();
    init_store();
    init_secid();
    init_chart();
    init_drawing();
    DEFAULT_SECID = "1.600519";
    DEFAULT_NAME = "\u8D35\u5DDE\u8305\u53F0";
    TOOLS = [
      { id: "none", name: "\u6D4F\u89C8", desc: "\u5173\u95ED\u7ED8\u56FE\u5C42\uFF0C\u56FE\u8868\u6062\u590D\u5341\u5B57\u5149\u6807\u4E0E\u7F29\u653E\u5E73\u79FB" },
      { id: "pencil", name: "\u94C5\u7B14", desc: "\u6309\u4F4F\u62D6\u52A8\u81EA\u7531\u7ED8\u5236\u6298\u7EBF" },
      { id: "line", name: "\u76F4\u7EBF", desc: "\u6309\u4E0B\u8D77\u70B9\u3001\u62D6\u5230\u7EC8\u70B9\u753B\u6C34\u5E73\u6216\u5782\u76F4\u7EBF" },
      { id: "arrow", name: "\u7BAD\u5934", desc: "\u6309\u4E0B\u8D77\u70B9\u3001\u62D6\u5230\u7EC8\u70B9\u753B\u5E26\u7BAD\u5934\u7EBF\u6BB5" },
      { id: "rect", name: "\u77E9\u5F62", desc: "\u62D6\u52A8\u6846\u9009\u77E9\u5F62\u533A\u57DF\uFF08\u6807\u8BB0\u6574\u7406\u533A\uFF09" },
      { id: "ellipse", name: "\u692D\u5706", desc: "\u62D6\u52A8\u753B\u692D\u5706\uFF08\u5708\u51FA\u5173\u952E\u5F62\u6001\uFF09" },
      { id: "text", name: "\u6587\u5B57", desc: "\u70B9\u51FB\u4F4D\u7F6E\u540E\u8F93\u5165\u6587\u5B57\u6807\u6CE8" },
      { id: "erase", name: "\u64E6\u9664", desc: "\u70B9\u51FB\u56FE\u5F62\u5C06\u5176\u5220\u9664" },
      { id: "grab", name: "\u6293\u53D6", desc: "\u9009\u4E2D\u56FE\u5F62\u540E\u62D6\u52A8\u79FB\u52A8\uFF0C\u62D6\u89D2\u70B9\u7F29\u653E\uFF0C\u62D6\u9876\u90E8\u624B\u67C4\u65CB\u8F6C" }
    ];
  }
});

// src/core/selftest.ts
init_secid();
init_store();
init_tierDefaults();
init_features();
init_registry();
init_rrgTerms();
init_rrg();
init_nav();

// src/pages/registry.ts
var PAGES = [
  // 个股详情主入口：2026-12-02 全量替换为深度分析（内容远比自带页全面）。
  // 与原 stock 页同档门控（Pro+），避免全量替换后绕过 stockDetail 权限。
  { id: "deepthink", name: "\u6DF1\u5EA6\u5206\u6790", feature: "stockDetail", load: () => Promise.resolve().then(() => (init_deepthink(), deepthink_exports)) },
  { id: "home", name: "\u9996\u9875", load: () => Promise.resolve().then(() => (init_home(), home_exports)) },
  { id: "layout", name: "\u5E03\u5C40", flush: true, load: () => Promise.resolve().then(() => (init_layoutPage(), layoutPage_exports)) },
  { id: "quotes", name: "\u884C\u60C5", load: () => Promise.resolve().then(() => (init_quotes(), quotes_exports)) },
  { id: "screener", name: "\u7B5B\u9009\u5668", feature: "screener", load: () => Promise.resolve().then(() => (init_screener(), screener_exports)) },
  { id: "watchlist", name: "\u81EA\u9009", load: () => Promise.resolve().then(() => (init_watchlist(), watchlist_exports)) },
  { id: "alerts", name: "\u8B66\u62A5", load: () => Promise.resolve().then(() => (init_alerts2(), alerts_exports)) },
  { id: "heatmap", name: "\u70ED\u529B\u56FE", flush: true, load: () => Promise.resolve().then(() => (init_heatmapPage(), heatmapPage_exports)) },
  { id: "rrg", name: "\u76F8\u5BF9\u8F6E\u52A8", feature: "rrg", flush: true, load: () => Promise.resolve().then(() => (init_rrgPage(), rrgPage_exports)) },
  {
    id: "rrgAnalytics",
    name: "\u8F6E\u52A8\u5206\u6790",
    feature: "rrg",
    flush: true,
    load: () => Promise.resolve().then(() => (init_rrgAnalyticsPage(), rrgAnalyticsPage_exports))
  },
  { id: "capital", name: "\u8D44\u91D1\u76D1\u63A7", feature: "capital", load: () => Promise.resolve().then(() => (init_capital(), capital_exports)) },
  {
    id: "capitalFlow",
    name: "\u8D44\u91D1\u6D41\u5411\u5206\u6790",
    feature: "capital",
    flush: true,
    load: () => Promise.resolve().then(() => (init_capitalFlowPage(), capitalFlowPage_exports))
  },
  { id: "rhythm", name: "\u8282\u594F", load: () => Promise.resolve().then(() => (init_rhythm(), rhythm_exports)) },
  { id: "dragon", name: "\u9F99\u864E\u699C", load: () => Promise.resolve().then(() => (init_dragon(), dragon_exports)) },
  { id: "notes", name: "\u7B14\u8BB0", load: () => Promise.resolve().then(() => (init_notes(), notes_exports)) },
  { id: "news", name: "\u8D44\u8BAF", load: () => Promise.resolve().then(() => (init_news(), news_exports)) },
  { id: "research", name: "\u6295\u7814", load: () => Promise.resolve().then(() => (init_research(), research_exports)) },
  { id: "style", name: "\u5E02\u573A\u98CE\u683C", feature: "style", load: () => Promise.resolve().then(() => (init_style2(), style_exports)) },
  { id: "backtest", name: "\u56DE\u6D4B", feature: "backtest", load: () => Promise.resolve().then(() => (init_backtest(), backtest_exports)) },
  { id: "stats", name: "\u7EDF\u8BA1", load: () => Promise.resolve().then(() => (init_stats(), stats_exports)) },
  { id: "me", name: "\u6211\u7684", load: () => Promise.resolve().then(() => (init_me(), me_exports)) },
  // 个股详情：不在左轨（从任意列表点进去），但必须是正式页面而不是占位。
  // Pro 及以上开放（2026-12-01 需求）：所有入口都汇聚到 openStock → 这里统一门控，
  // 无权限时 shell 渲染锁页，各调用方（搜索/行情/自选/热力图/布局）无需各自判断。
  {
    id: "stock",
    name: "\u4E2A\u80A1\u8BE6\u60C5",
    feature: "stockDetail",
    hiddenInRail: true,
    flush: true,
    load: () => Promise.resolve().then(() => (init_stock(), stock_exports))
  },
  // 绘图工具：原先是硬编码的左轨入口（绕过门控），现改为 registry 统一管理，
  // Pro 及以上可见可用，低档位显示锁标。
  {
    id: "drawing",
    name: "\u7ED8\u56FE\u5DE5\u5177",
    feature: "drawing",
    dockBottom: true,
    load: () => Promise.resolve().then(() => (init_drawing2(), drawing_exports))
  }
];

// src/core/selftest.ts
init_alerts();
init_quota();
init_screenerRule();
init_tscript();
init_tierGate();
init_api();
init_polling();
init_quoteStream();

// server/screenerRule.mjs
var SCREENER_FIELD_MIN2 = {
  price: 0,
  pct: null,
  turnover: null,
  volumeRatio: null,
  pe: 0,
  pb: 0,
  amount: 0,
  marketCap: 0
};
function screenerHit(item, c) {
  const v = c.key === "amount" ? item.amount : item[c.key];
  if (v === null || v === void 0 || !Number.isFinite(v)) return false;
  const min = SCREENER_FIELD_MIN2[c.key];
  if (min !== null && !(Number(v) > min)) return false;
  switch (c.op) {
    case ">":
      return v > c.value;
    case "<":
      return v < c.value;
    case ">=":
      return v >= c.value;
    case "<=":
      return v <= c.value;
    case "=":
      return Math.abs(v - c.value) < 1e-9;
    default:
      return false;
  }
}

// server/tiers.mjs
var BASE_INDICATORS = ["ma", "ema", "macd", "boll", "atr", "rsi", "kdj", "vol"];
var ADVANCED = ["supertrend", "smartmoney", "vp_range", "pd_range", "ad_range", "vp_single"];
var CHAN = ["chan_merge", "chan_fenxing", "chan_bi", "chan_duanduan", "chan_zhongshu"];
var TUNNEL = ["tunnel"];
var PRO_PAGE_FEATURES = ["stockDetail", "drawing"];
var TIERS = [
  {
    id: "free",
    name: "\u514D\u8D39",
    tag: "\u6D4F\u89C8\u884C\u60C5\u4E0E\u57FA\u7840\u56FE\u8868",
    price: { monthly: 0, quarterly: 0, yearly: 0, intro: 0 },
    quota: {
      klineBars: 2e3,
      layouts: 1,
      chartWindows: 1,
      indicatorsPerChart: 3,
      agentChats: 0,
      alertsPerSymbol: 0,
      alertSymbols: 0,
      screenerConditions: 0,
      indicators: [...BASE_INDICATORS, ...ADVANCED],
      features: ["home", "quotes", "kline", "dragon", "watchlist"]
    }
  },
  {
    id: "lite",
    name: "Lite",
    tag: "\u65E5\u5E38\u770B\u76D8\u4E0E\u57FA\u7840\u5206\u6790",
    price: { monthly: 69, quarterly: 186, yearly: 666, intro: 13.8 },
    quota: {
      klineBars: 1e4,
      layouts: 2,
      chartWindows: 4,
      indicatorsPerChart: 5,
      agentChats: 50,
      alertsPerSymbol: 20,
      alertSymbols: 5,
      screenerConditions: 10,
      indicators: [...BASE_INDICATORS, ...ADVANCED],
      features: [
        "home",
        "quotes",
        "kline",
        "dragon",
        "watchlist",
        "replay",
        "supertrend",
        "smartmoney",
        "distribution",
        "f10",
        "research",
        "industry",
        "leaderboard",
        "search",
        "screener"
      ]
    }
  },
  {
    id: "pro",
    name: "Pro",
    tag: "\u8FDB\u9636\u6307\u6807\u4E0E\u7B56\u7565\u9A8C\u8BC1",
    price: { monthly: 199, quarterly: 537.3, yearly: 1910.4, intro: 39.8 },
    quota: {
      klineBars: 2e4,
      layouts: 4,
      chartWindows: 50,
      indicatorsPerChart: 10,
      agentChats: 100,
      alertsPerSymbol: 50,
      alertSymbols: 20,
      screenerConditions: 20,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        "home",
        "quotes",
        "kline",
        "dragon",
        "watchlist",
        "replay",
        "supertrend",
        "smartmoney",
        "distribution",
        "f10",
        "research",
        "industry",
        "leaderboard",
        "search",
        "screener",
        "chan",
        "tunnel",
        "dynamicColumns",
        "backtest",
        "ai",
        ...PRO_PAGE_FEATURES
      ]
    }
  },
  {
    id: "pro_plus",
    name: "Pro+",
    tag: "\u591A\u5C4F\u4E0E\u8F6E\u52A8\uFF0C\u770B\u6E05\u5168\u5E02\u573A",
    price: { monthly: 299, quarterly: 807.3, yearly: 2870.4, intro: 59.8 },
    quota: {
      klineBars: 3e4,
      layouts: 8,
      chartWindows: 100,
      indicatorsPerChart: 20,
      agentChats: 200,
      alertsPerSymbol: 100,
      alertSymbols: 50,
      screenerConditions: 50,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        "home",
        "quotes",
        "kline",
        "dragon",
        "watchlist",
        "replay",
        "supertrend",
        "smartmoney",
        "distribution",
        "f10",
        "research",
        "industry",
        "leaderboard",
        "search",
        "screener",
        "chan",
        "tunnel",
        "dynamicColumns",
        "rrg",
        "capital",
        "style",
        "backtest",
        "ai",
        ...PRO_PAGE_FEATURES
      ]
    }
  },
  {
    id: "ultra",
    name: "Ultra",
    tag: "\u66F4\u9AD8\u989D\u5EA6\uFF0C\u6EE1\u8DB3\u6DF1\u5EA6\u5206\u6790\u6240\u9700",
    price: { monthly: 699, quarterly: 1887.3, yearly: 6710.4, intro: 139.8 },
    quota: {
      klineBars: 1e5,
      layouts: 16,
      chartWindows: 300,
      indicatorsPerChart: 50,
      agentChats: 500,
      alertsPerSymbol: 200,
      alertSymbols: 100,
      screenerConditions: 100,
      indicators: [...BASE_INDICATORS, ...ADVANCED, ...CHAN, ...TUNNEL],
      features: [
        "home",
        "quotes",
        "kline",
        "dragon",
        "watchlist",
        "replay",
        "supertrend",
        "smartmoney",
        "distribution",
        "f10",
        "research",
        "industry",
        "leaderboard",
        "search",
        "screener",
        "chan",
        "tunnel",
        "dynamicColumns",
        "rrg",
        "capital",
        "style",
        "backtest",
        "ai",
        ...PRO_PAGE_FEATURES
      ]
    }
  }
];
var freeTier = TIERS[0];

// src/core/selftest.ts
async function runCoreSelfTest() {
  const details = [];
  let failed = 0;
  const check = (name, ok, extra = "") => {
    if (ok) details.push(`PASS ${name}`);
    else {
      failed++;
      details.push(`FAIL ${name}${extra ? ` \u2014 ${extra}` : ""}`);
    }
  };
  check("displayCode(1.000001) = SH000001", displayCode("1.000001") === "SH000001", displayCode("1.000001"));
  check("displayCode(0.000001) = SZ000001", displayCode("0.000001") === "SZ000001", displayCode("0.000001"));
  check("displayCode(0.399001) = SZ399001", displayCode("0.399001") === "SZ399001", displayCode("0.399001"));
  check("displayCode(0.399006) = SZ399006", displayCode("0.399006") === "SZ399006", displayCode("0.399006"));
  check("displayCode(1.000300) = SH000300", displayCode("1.000300") === "SH000300", displayCode("1.000300"));
  check("displayCode(1.600519) = SH600519", displayCode("1.600519") === "SH600519", displayCode("1.600519"));
  check("displayCode(90.BK0475) \u4E0D\u91CD\u590D\u524D\u7F00", displayCode("90.BK0475") === "BK0475", displayCode("90.BK0475"));
  check("codeOf(1.600519) = 600519", codeOf("1.600519") === "600519", codeOf("1.600519"));
  check("marketOf(0.399001) = 0", marketOf("0.399001") === "0", String(marketOf("0.399001")));
  check("marketName(1.000001) = \u4E0A\u4EA4\u6240", marketName("1.000001") === "\u4E0A\u4EA4\u6240", marketName("1.000001"));
  check(
    "\u4E0A\u8BC1\u6307\u6570\u4E0E\u5E73\u5B89\u94F6\u884C\u5C55\u793A\u4EE3\u7801\u4E0D\u649E\u53F7",
    displayCode("1.000001") !== displayCode("0.000001"),
    `${displayCode("1.000001")} vs ${displayCode("0.000001")}`
  );
  for (const s of ["1.000001", "0.399001", "0.399006", "1.000300", "1.600519"]) {
    check(`\u5C55\u793A\u4EE3\u7801\u4E0D\u542B\u5185\u90E8\u5206\u9694\u7B26\uFF08${s}\uFF09`, !displayCode(s).includes("."), displayCode(s));
  }
  const sf = freeTier.quota;
  check("\u524D\u7AEF\u514D\u8D39\u6863 klineBars \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.klineBars === sf.klineBars, `${FREE_QUOTA.klineBars} vs ${sf.klineBars}`);
  check("\u524D\u7AEF\u514D\u8D39\u6863 layouts \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.layouts === sf.layouts, `${FREE_QUOTA.layouts} vs ${sf.layouts}`);
  check("\u524D\u7AEF\u514D\u8D39\u6863 chartWindows \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.chartWindows === sf.chartWindows, `${FREE_QUOTA.chartWindows} vs ${sf.chartWindows}`);
  check(
    "\u524D\u7AEF\u514D\u8D39\u6863 indicatorsPerChart \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4",
    FREE_QUOTA.indicatorsPerChart === sf.indicatorsPerChart,
    `${FREE_QUOTA.indicatorsPerChart} vs ${sf.indicatorsPerChart}`
  );
  check("\u524D\u7AEF\u514D\u8D39\u6863 agentChats \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.agentChats === sf.agentChats);
  check("\u524D\u7AEF\u514D\u8D39\u6863 alertsPerSymbol \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.alertsPerSymbol === sf.alertsPerSymbol);
  check("\u524D\u7AEF\u514D\u8D39\u6863 alertSymbols \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.alertSymbols === sf.alertSymbols);
  check("\u524D\u7AEF\u514D\u8D39\u6863 screenerConditions \u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4", FREE_QUOTA.screenerConditions === sf.screenerConditions);
  check(
    "\u524D\u7AEF\u514D\u8D39\u6863\u6307\u6807\u96C6\u5408\u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4",
    JSON.stringify([...FREE_INDICATORS].sort()) === JSON.stringify([...sf.indicators].sort()),
    `\u524D\u7AEF ${FREE_INDICATORS.length} \u9879 / \u670D\u52A1\u7AEF ${sf.indicators.length} \u9879`
  );
  check(
    "\u524D\u7AEF\u514D\u8D39\u6863\u529F\u80FD\u96C6\u5408\u4E0E\u670D\u52A1\u7AEF\u4E00\u81F4",
    JSON.stringify([...FREE_FEATURES].sort()) === JSON.stringify([...sf.features].sort()),
    `\u524D\u7AEF ${FREE_FEATURES.join(",")} / \u670D\u52A1\u7AEF ${sf.features.join(",")}`
  );
  const registryIds = new Set(INDICATORS.map((i) => i.id));
  check("\u6307\u6807\u6CE8\u518C\u8868\u975E\u7A7A", registryIds.size > 0, String(registryIds.size));
  for (const t of TIERS) {
    const unknown = t.quota.indicators.filter((id) => !registryIds.has(id));
    check(`${t.id} \u7684\u6307\u6807\u90FD\u5728\u6CE8\u518C\u8868\u91CC`, unknown.length === 0, `\u672A\u77E5\uFF1A${unknown.join(",")}`);
  }
  for (const id of registryIds) {
    const reachable = TIERS.some((t) => t.quota.indicators.includes(id));
    check(`\u6307\u6807 ${id} \u81F3\u5C11\u88AB\u4E00\u6863\u89E3\u9501`, reachable);
  }
  const chanLike = [...registryIds].filter((id) => id.startsWith("chan_") || id === "tunnel");
  const lite = TIERS.find((t) => t.id === "lite");
  const pro = TIERS.find((t) => t.id === "pro");
  check("Lite \u4E0D\u542B\u7F20\u8BBA\u4E0E\u591A\u7A7A\u96A7\u9053", !chanLike.some((id) => lite.quota.indicators.includes(id)));
  check("Pro \u542B\u5168\u90E8\u7F20\u8BBA\u4E0E\u591A\u7A7A\u96A7\u9053", chanLike.every((id) => pro.quota.indicators.includes(id)));
  const allTierIndicators = new Set(TIERS.flatMap((t) => t.quota.indicators));
  const orphan = [...registryIds].filter((id) => !allTierIndicators.has(id));
  check("\u6CA1\u6709\u6E38\u79BB\u4E8E\u6863\u4F4D\u4E4B\u5916\u7684\u6307\u6807", orphan.length === 0, `\u6E38\u79BB\uFF1A${orphan.join(",")}`);
  const allTierFeatures = [...new Set(TIERS.flatMap((t) => t.quota.features))];
  check("\u6863\u4F4D\u529F\u80FD id \u96C6\u5408\u975E\u7A7A", allTierFeatures.length > 0, `${allTierFeatures.length} \u4E2A`);
  const unlabeled = allTierFeatures.filter((f) => featureLabel(f) === f);
  check(
    "\u6240\u6709\u6863\u4F4D\u529F\u80FD\u90FD\u6709\u4E2D\u6587\u540D\uFF08\u754C\u9762\u4E0A\u4E0D\u51FA\u73B0\u539F\u59CB id\uFF09",
    unlabeled.length === 0,
    unlabeled.length ? `\u7F3A\u4E2D\u6587\u540D\uFF1A${unlabeled.join(",")}` : `\u5DF2\u8986\u76D6 ${allTierFeatures.length} \u4E2A\u529F\u80FD`
  );
  check(
    "\u4E2D\u6587\u540D\u4E0D\u4E0E\u539F\u59CB id \u76F8\u540C\uFF08\u6620\u5C04\u786E\u5B9E\u751F\u6548\uFF09",
    featureLabel("rrg") === "\u76F8\u5BF9\u8F6E\u52A8" && featureLabel("dynamicColumns") === "\u52A8\u6001\u5217",
    `${featureLabel("rrg")} / ${featureLabel("dynamicColumns")}`
  );
  const quadKeys = ["leading", "improving", "weakening", "lagging"];
  check(
    "\u56DB\u8C61\u9650\u672F\u8BED\u9F50\u5168\uFF08\u9886\u5148/\u6539\u5584/\u8870\u9000/\u6EDE\u540E\uFF09",
    quadKeys.every((k) => !!QUAD_MEANING[k]?.name && !!QUAD_MEANING[k]?.rule && !!QUAD_MEANING[k]?.brief),
    quadKeys.map((k) => QUAD_MEANING[k]?.name ?? k).join("/")
  );
  const cases = [
    { r: 101, m: 101, quad: "leading" },
    { r: 99, m: 101, quad: "improving" },
    { r: 101, m: 99, quad: "weakening" },
    { r: 99, m: 99, quad: "lagging" },
    { r: 100, m: 100, quad: "leading" }
  ];
  const mismatched = cases.filter((c) => rrgQuadrant(c.r, c.m) !== c.quad);
  check(
    "\u8C61\u9650\u672F\u8BED\u7684\u5224\u5B9A\u53E3\u5F84\u4E0E\u5F15\u64CE rrgQuadrant \u5B8C\u5168\u4E00\u81F4",
    mismatched.length === 0,
    mismatched.length ? mismatched.map((c) => `${c.r}/${c.m}\u2192${rrgQuadrant(c.r, c.m)}\u2260${c.quad}`).join(",") : `${cases.length} \u7EC4\u53D6\u503C`
  );
  check(
    "RS-Ratio / RS-Momentum \u90FD\u6709\u4E2D\u6587\u540D\u4E0E\u89E3\u91CA",
    RS_RATIO_CN.length > 0 && RS_MOMENTUM_CN.length > 0 && RS_RATIO_HINT.includes(RS_RATIO_CN) && RS_MOMENTUM_HINT.includes(RS_MOMENTUM_CN),
    `${RS_RATIO_CN} / ${RS_MOMENTUM_CN}`
  );
  check("\u672F\u8BED\u8868\u8986\u76D6 6 \u6761\u8BF4\u660E\uFF082 \u4E2A\u6307\u6807 + 4 \u4E2A\u8C61\u9650\uFF09", termRows().length === 6, `${termRows().length} \u6761`);
  const registryPages = PAGES;
  check("\u4E2A\u80A1\u8BE6\u60C5\u9875\u5DF2\u6CE8\u518C\u5230\u9875\u9762\u8868", registryPages.some((p) => p.id === "stock"), "\u7F3A\u5C11 stock \u9875\u9762");
  const stockDef = registryPages.find((p) => p.id === "stock");
  check("\u4E2A\u80A1\u8BE6\u60C5\u9875\u4E0D\u5728\u5DE6\u8F68\u663E\u793A\uFF08\u4ECE\u5217\u8868\u70B9\u8FDB\u53BB\uFF09", stockDef?.hiddenInRail === true);
  check("\u4E2A\u80A1\u8BE6\u60C5\u9875\u6574\u9875\u94FA\u6EE1\uFF08\u56FE\u8868\u9AD8\u5EA6\u53D7\u63A7\uFF09", stockDef?.flush === true);
  let navTarget = "";
  let navParams = {};
  globalThis.window = {
    __thl: { shell: { go: (id, p) => {
      navTarget = id;
      navParams = p ?? {};
    } } }
  };
  await openStock("1.600519");
  check("openStock \u56FA\u5B9A\u8DF3\u539F\u751F\u4E2A\u80A1\u8BE6\u60C5\u9875", navTarget === "stock", `\u5B9E\u9645\u8DF3\u5230 ${navTarget || "\uFF08\u65E0\uFF09"}`);
  check(
    "openStock \u5FC5\u987B\u5E26\u4E0A secid\uFF08\u5426\u5219\u8BE6\u60C5\u9875\u4E0D\u77E5\u9053\u770B\u54EA\u53EA\u7968\uFF09",
    String(navParams.secid ?? "") === "1.600519",
    `secid=${String(navParams.secid ?? "")}`
  );
  await openStock("0.002197", [
    { label: "\u6295\u7814", pageId: "research", params: { tab: "graph" } },
    { label: "\u98DF\u54C1\u996E\u6599", pageId: "research", params: { tab: "panorama", industry: "\u98DF\u54C1\u996E\u6599" } },
    { label: "\u8D35\u5DDE\u8305\u53F0" }
  ]);
  const gotCrumbs = navParams.crumbs;
  check(
    "openStock \u900F\u4F20\u6811\u5F62\u8FD4\u56DE\u8DEF\u5F84",
    Array.isArray(gotCrumbs) && gotCrumbs.length === 3,
    `crumbs=${JSON.stringify(gotCrumbs)}`
  );
  check("\u8FD4\u56DE\u8DEF\u5F84\u9996\u7EA7\u5E26\u76EE\u6807\u9875\u4E0E\u53C2\u6570", gotCrumbs?.[0]?.pageId === "research" && gotCrumbs?.[0]?.params?.tab === "graph", JSON.stringify(gotCrumbs?.[0]));
  check("\u8FD4\u56DE\u8DEF\u5F84\u672B\u7EA7\u4E3A\u5F53\u524D\u4E2A\u80A1\uFF08\u65E0 pageId\uFF0C\u4E0D\u53EF\u70B9\uFF09", !gotCrumbs?.[2]?.pageId && gotCrumbs?.[2]?.label === "\u8D35\u5DDE\u8305\u53F0", JSON.stringify(gotCrumbs?.[2]));
  await openStock("1.600519");
  check(
    "openStock \u4E0D\u4F20 crumbs \u65F6\u4FDD\u6301\u65E7\u884C\u4E3A\uFF08\u4E0D\u6C61\u67D3 params\uFF09",
    navParams.crumbs === void 0 && String(navParams.secid) === "1.600519",
    JSON.stringify(navParams)
  );
  delete globalThis.window;
  check(
    "\u5168\u5C40\u72B6\u6001\u5E26 activeParams\uFF08\u9875\u9762\u53C2\u6570\u53EF\u6301\u4E45\u5316\uFF09",
    "activeParams" in store.get() && typeof store.get().activeParams === "object",
    JSON.stringify(store.get().activeParams)
  );
  {
    const rule = parseExpression("close > 60");
    check(
      "\u8B66\u62A5\uFF1A\u8868\u8FBE\u5F0F\u53EF\u89E3\u6790\uFF08close > 60\uFF09",
      !!rule && rule.field === "close" && rule.op === ">" && rule.value === 60,
      JSON.stringify(rule)
    );
    check(
      "\u8B66\u62A5\uFF1A\u975E\u6CD5\u8868\u8FBE\u5F0F\u5224\u4E3A\u4E0D\u53EF\u89E3\u6790",
      parseExpression("close > ") === null && parseExpression("") === null,
      "\u7A7A\u8868\u8FBE\u5F0F\u4E0D\u89E3\u6790"
    );
    const bars2 = [
      { t: 1, open: 10, high: 11, low: 9, close: 10, volume: 100, amount: 1e3, pct: 0, turnover: 0 },
      { t: 2, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 3, open: 11, high: 12, low: 10.5, close: 11.5, volume: 120, amount: 1300, pct: 15, turnover: 0 }
    ];
    const ctx = buildAlertContext(bars2);
    check(
      "\u8B66\u62A5\uFF1A\u5360\u4F4D\u884C\uFF08\u6536\u76D8\u4EF7 0\uFF09\u4E0D\u53C2\u4E0E\u5224\u5B9A\u4E0A\u4E0B\u6587",
      !!ctx && ctx.close === 11.5 && ctx.ma5 === null,
      ctx ? `close=${ctx.close} ma5=${String(ctx.ma5)}` : "\u65E0\u4E0A\u4E0B\u6587"
    );
    check(
      "\u8B66\u62A5\uFF1A\u6761\u4EF6\u6210\u7ACB / \u4E0D\u6210\u7ACB\u5224\u5B9A\u6B63\u786E",
      ctx !== null && evaluateExpression("close > 11", ctx) === true && evaluateExpression("close > 12", ctx) === false && evaluateExpression("pct >= 15", ctx) === true,
      "close>11 \u771F / close>12 \u5047 / pct>=15 \u771F"
    );
    check(
      "\u8B66\u62A5\uFF1A\u6570\u636E\u4E0D\u8DB3\u65F6\u8FD4\u56DE null\uFF08\u5B81\u53EF\u4E0D\u89E6\u53D1\u4E5F\u4E0D\u8BEF\u62A5\uFF09",
      ctx !== null && evaluateExpression("ma20 > 1", ctx) === null,
      "ma20 \u6570\u636E\u4E0D\u8DB3 \u2192 null"
    );
    check("\u8B66\u62A5\u9875\u5DF2\u6CE8\u518C\u5230\u9875\u9762\u8868", registryPages.some((p) => p.id === "alerts"), "\u7F3A\u5C11 alerts \u9875\u9762");
    check(
      "\u8B66\u62A5\uFF1A\u6761\u4EF6\u6709\u4E2D\u6587\u53EF\u8BFB\u63CF\u8FF0",
      describeExpression("close > 60").includes("\u6700\u65B0\u4EF7"),
      describeExpression("close > 60")
    );
    const alertRows = quotaRows().filter((r) => r.key === "alertsPerSymbol" || r.key === "alertSymbols");
    check(
      "\u8B66\u62A5\u989D\u5EA6\u53E3\u5F84\u4E0D\u518D\u5199\u6B7B\u300C\u5C1A\u672A\u5F00\u653E\u3001\u6052\u4E3A 0\u300D",
      alertRows.length === 2 && alertRows.every((r) => !String(r.note ?? "").includes("\u5C1A\u672A\u5F00\u653E")),
      alertRows.map((r) => `${r.label}: ${r.used ?? 0}/${r.limit}`).join("\uFF0C")
    );
    check(
      "\u8B66\u62A5\uFF1A\u6BCF\u4E2A\u5B57\u6BB5\u4E0E\u6BD4\u8F83\u7B26\u90FD\u6709\u4E2D\u6587\u540D\uFF08\u754C\u9762\u4E0D\u88F8\u9732\u82F1\u6587\u952E\uFF09",
      ALERT_FIELDS.length > 0 && ALERT_OPS.length > 0 && ALERT_FIELDS.every((f) => !!f.name && !f.name.includes(f.key)) && ALERT_OPS.every((o) => !!o.name && !o.name.includes(o.key)) && ALERT_FIELDS.every((f) => describeExpression(`${f.key} > 1`).includes(f.name)),
      `${ALERT_FIELDS.length} \u4E2A\u5B57\u6BB5 / ${ALERT_OPS.length} \u4E2A\u6BD4\u8F83\u7B26`
    );
  }
  {
    check(
      "\u7B5B\u9009\uFF1A\u524D\u540E\u7AEF\u300C\u5B57\u6BB5\u6709\u6548\u503C\u4E0B\u9650\u300D\u53E3\u5F84\u4E00\u81F4",
      JSON.stringify(SCREENER_FIELD_MIN) === JSON.stringify(SCREENER_FIELD_MIN2),
      Object.entries(SCREENER_FIELD_MIN).map(([k, v]) => `${k}:${v === null ? "\u65E0\u4E0B\u9650" : `>${v}`}`).join(" ")
    );
    const base = {
      secid: "0.000001",
      code: "000001",
      name: "\u6D4B\u8BD5",
      price: 10,
      change: 0,
      pct: 0,
      open: 10,
      high: 10,
      low: 10,
      prevClose: 10,
      stale: false,
      volume: 100,
      amount: 1e3,
      turnover: 0,
      volumeRatio: null,
      marketCap: 0,
      floatCap: 0,
      pe: 0,
      pb: 0,
      totalShares: 0,
      floatShares: 0
    };
    check(
      "\u7B5B\u9009\uFF1A\u5E02\u76C8\u7387 / \u5E02\u51C0\u7387 \u2264 0\uFF08\u4E8F\u635F\u6216\u53E3\u5F84\u7F3A\u5931\uFF09\u4E0D\u53C2\u4E0E\u6BD4\u8F83",
      matchQuote(base, { field: "pe", op: "<", value: 30 }) === false && matchQuote({ ...base, pe: -5 }, { field: "pe", op: "<", value: 30 }) === false,
      "pe=0 \u4E0E pe=-5 \u5747\u4E0D\u547D\u4E2D\u300C\u5E02\u76C8\u7387 < 30\u300D"
    );
    check(
      "\u7B5B\u9009\uFF1Anull \u5B57\u6BB5\u4E0D\u53C2\u4E0E\u6BD4\u8F83",
      matchQuote(base, { field: "volumeRatio", op: ">", value: 0 }) === false,
      "volumeRatio=null \u4E0D\u547D\u4E2D"
    );
    check(
      "\u7B5B\u9009\uFF1A\u6DA8\u8DCC\u5E45\u7684 0 \u662F\u6709\u6548\u6570\u636E\uFF08\u5E73\u76D8\uFF09",
      matchQuote(base, { field: "pct", op: "<", value: 1 }) === true,
      "pct=0 \u547D\u4E2D\u300C\u6DA8\u8DCC\u5E45 < 1\u300D"
    );
    check(
      "\u7B5B\u9009\uFF1A\u6362\u624B\u7387 0 \u662F\u6709\u6548\u6570\u636E\uFF08\u5F53\u65E5\u6CA1\u6362\u624B\uFF09",
      matchQuote(base, { field: "turnover", op: "<", value: 1 }) === true,
      "turnover=0 \u547D\u4E2D\u300C\u6362\u624B\u7387 < 1\u300D"
    );
    check(
      "\u7B5B\u9009\uFF1A\u6B63\u5E38\u503C\u6309\u6BD4\u8F83\u7B26\u5224\u5B9A",
      matchQuote({ ...base, pe: 12, pct: -2 }, { field: "pe", op: "<", value: 30 }) === true && matchQuote({ ...base, pe: 12 }, { field: "pe", op: ">", value: 30 }) === false && matchQuote({ ...base, pct: -2 }, { field: "pct", op: "<", value: -1 }) === true,
      "pe=12 \u547D\u4E2D <30\uFF1Bpct=-2 \u547D\u4E2D <-1"
    );
    check(
      "\u7B5B\u9009\uFF1A\u670D\u52A1\u7AEF\u5224\u5B9A\u51FD\u6570\u4E0E\u524D\u7AEF\u5224\u5B9A\u51FD\u6570\u5BF9\u540C\u4E00\u884C\u7ED9\u51FA\u76F8\u540C\u7ED3\u679C",
      (() => {
        const rows = [
          { ...base, pe: 12, pct: 0, turnover: 2, amount: 5e8 },
          { ...base, pe: 0, pct: -3, turnover: 0, amount: 0 },
          { ...base, pe: -8, pct: 3, turnover: 5, amount: 1e8 },
          { ...base, pe: 80, pct: 3, turnover: 5, amount: 1e8 }
        ];
        const conds = [
          { field: "pe", key: "pe", op: "<", value: 30 },
          { field: "turnover", key: "turnover", op: ">", value: 1 },
          { field: "amount", key: "amount", op: ">", value: 1e8 }
        ];
        return rows.every(
          (r) => conds.every((c) => matchQuote(r, c) === screenerHit(r, c))
        );
      })(),
      "4 \u884C \xD7 3 \u6761\u4EF6\u9010\u4E00\u6BD4\u5BF9"
    );
  }
  {
    const bars2 = Array.from({ length: 10 }, (_, i) => ({
      t: 17e11 + i * 864e5,
      open: i + 1,
      high: i + 2,
      low: i,
      close: i + 1,
      volume: 100 + i,
      amount: (100 + i) * 10,
      pct: 0,
      turnover: 0
    }));
    const ma = evalTscript("MA3: MA(CLOSE,3);", bars2);
    check(
      "TScript\uFF1AMA(CLOSE,3) \u7A97\u53E3\u672A\u6EE1\u4E3A null\u3001\u7A97\u53E3\u6EE1\u4E3A\u7B49\u6743\u5747\u503C",
      ma.errors.length === 0 && ma.outputs.length === 1 && ma.outputs[0].values[0] === null && ma.outputs[0].values[1] === null && Math.abs(ma.outputs[0].values[2] - 2) < 1e-9 && Math.abs(ma.outputs[0].values[9] - 9) < 1e-9,
      `values=${JSON.stringify(ma.outputs[0]?.values)}`
    );
    const ref = evalTscript("R: REF(CLOSE,1);", bars2);
    check(
      "TScript\uFF1AREF(CLOSE,1) \u524D\u79FB\u4E00\u6839\u3001\u9996\u6839\u4E3A null",
      ref.errors.length === 0 && ref.outputs[0].values[0] === null && ref.outputs[0].values[1] === 1 && ref.outputs[0].values[9] === 9,
      `values=${JSON.stringify(ref.outputs[0]?.values)}`
    );
    check(
      "TScript\uFF1A\u6BD4\u8F83\u8FD0\u7B97\u8FD4\u56DE 0/1\uFF0C\u903B\u8F91\u8FD0\u7B97\u53EF\u7528",
      (() => {
        const r = evalTscript("A: CLOSE>5;\nB: AND(CLOSE>5,CLOSE<9);\nC: OR(CLOSE>8,CLOSE<2);", bars2);
        return r.errors.length === 0 && r.outputs[0].values[4] === 0 && r.outputs[0].values[5] === 1 && r.outputs[1].values[5] === 1 && r.outputs[1].values[9] === 0 && r.outputs[2].values[9] === 1;
      })(),
      "\u6BD4\u8F83\u4E0E AND/OR \u8BED\u4E49\u6B63\u786E"
    );
    check(
      "TScript\uFF1AHHV / LLV / STD \u7A97\u53E3\u7EDF\u8BA1",
      (() => {
        const r = evalTscript("H: HHV(HIGH,3);\nL: LLV(LOW,3);\nS: STD(CLOSE,3);", bars2);
        return r.errors.length === 0 && r.outputs[0].values[2] === 4 && r.outputs[1].values[2] === 0 && Math.abs(r.outputs[2].values[2] - Math.sqrt(2 / 3)) < 1e-9;
      })(),
      "HHV=4 / LLV=0 / STD=\u603B\u4F53\u6807\u51C6\u5DEE"
    );
    check(
      "TScript\uFF1ACROSS \u8F93\u51FA\u4E0A\u7A7F\u4FE1\u53F7",
      (() => {
        const r = evalTscript("X: CROSS(CLOSE,5);", bars2);
        return r.errors.length === 0 && r.outputs[0].values[4] === 0 && r.outputs[0].values[5] === 1 && r.outputs[0].values[6] === 0;
      })(),
      "\u7B2C 6 \u6839\uFF08\u6536\u76D8 6 > 5\uFF09\u4E0A\u7A7F\u4E3A 1"
    );
    check(
      "TScript\uFF1A\u9664\u96F6\u8FD4\u56DE null \u800C\u4E0D\u662F Infinity",
      (() => {
        const r = evalTscript("Z: CLOSE/0;", bars2);
        return r.errors.length === 0 && r.outputs[0].values[0] === null;
      })(),
      "CLOSE/0 \u2192 null"
    );
    check(
      "TScript\uFF1A\u672A\u77E5\u51FD\u6570\u62A5\u9519\u4F46\u4E0D\u5F71\u54CD\u5176\u5B83\u8BED\u53E5",
      (() => {
        const r = evalTscript("OK: MA(CLOSE,2);\nBAD: NOSUCHFN(CLOSE);", bars2);
        return r.errors.length === 1 && r.errors[0].line === 2 && r.outputs.length === 2 && r.outputs[0].values[1] === 1.5;
      })(),
      "\u7B2C 2 \u884C\u672A\u77E5\u51FD\u6570 \u2192 1 \u6761\u9519\u8BEF\uFF0C\u7B2C 1 \u884C\u4ECD\u7B97\u51FA MA=1.5"
    );
    check(
      "TScript\uFF1A\u4E2D\u6587\u8F93\u51FA\u540D\u4E0E @pane: sub \u6307\u4EE4",
      (() => {
        const r = evalTscript("\u4E3B\u56FE: MA(CLOSE,3);\n// @pane: sub\n\u526F\u56FE: MA(CLOSE,2);", bars2);
        return r.errors.length === 0 && r.outputs.length === 2 && r.outputs[0].name === "\u4E3B\u56FE" && r.outputs[0].pane === "main" && r.outputs[1].name === "\u526F\u56FE" && r.outputs[1].pane === "sub";
      })(),
      "\u4E2D\u6587\u540D\u4E0E\u526F\u56FE\u6307\u4EE4\u751F\u6548\uFF08\u6307\u4EE4\u5BF9\u4E4B\u540E\u7684\u8BED\u53E5\u751F\u6548\uFF09"
    );
    check(
      "TScript\uFF1A\u6BCF\u6761 @pane \u6307\u4EE4\u5F00\u4E00\u4E2A\u65B0\u5757\uFF080/1 \u4FE1\u53F7\u7EBF\u80FD\u62FF\u5230\u72EC\u7ACB\u526F\u56FE\u4E0E\u72EC\u7ACB\u5750\u6807\u8F74\uFF09",
      (() => {
        const r = evalTscript(
          "A: MA(CLOSE,3);\n// @pane: sub\nB: MA(CLOSE,2);\n// @pane: sub\nC: CROSS(A,B);",
          bars2
        );
        return r.errors.length === 0 && r.outputs.length === 3 && r.outputs[0].group === 0 && r.outputs[1].group === 1 && r.outputs[2].group === 2 && r.outputs[2].pane === "sub";
      })(),
      "\u4E09\u6761\u8BED\u53E5\u5206\u5C5E 3 \u4E2A\u6307\u4EE4\u5757\uFF0C\u540E\u4E24\u6761\u90FD\u5728\u526F\u56FE\u4F46\u5404\u81EA\u6210\u7A97"
    );
    check(
      "TScript\uFF1AAgent \u751F\u6210\u7684 MA/MACD/KDJ \u4EE3\u7801\u5168\u90E8\u53EF\u6C42\u503C\u4E14\u65E0\u9519\u8BEF",
      (() => {
        const code = [
          "MA5: MA(CLOSE,5);",
          "MA20: MA(CLOSE,20);",
          "DIF: EMA(CLOSE,12)-EMA(CLOSE,26);",
          "DEA: EMA(DIF,9);",
          "MACD: (DIF-DEA)*2;",
          "RSV: (CLOSE-LLV(LOW,9))/(HHV(HIGH,9)-LLV(LOW,9))*100;",
          "K: SMA(RSV,3,1);",
          "D: SMA(K,3,1);",
          "J: 3*K-2*D;",
          "RSI6: SMA(MAX(CLOSE-LC,0),6,1)/SMA(ABS(CLOSE-LC),6,1)*100;",
          "MID: MA(CLOSE,20);",
          "UPPER: MID+2*STD(CLOSE,20);",
          "LOWER: MID-2*STD(CLOSE,20);",
          "TR: MAX(MAX(HIGH-LOW,ABS(HIGH-REF(CLOSE,1))),ABS(REF(CLOSE,1)-LOW));",
          "ATR: MA(TR,14);",
          "CROSS_UP: CROSS(DIF,DEA);",
          "VOL_MA5: MA(VOL,5);",
          "VOL_RATIO: VOL/MA(VOL,5);",
          "HH20: HHV(HIGH,20);",
          "BREAKOUT: CROSS(CLOSE,REF(HHV(HIGH,20),1));"
        ].join("\n");
        const r = evalTscript(code, bars2);
        return r.errors.length === 0 && r.outputs.length === 20;
      })(),
      "Agent \u751F\u6210\u7684 20 \u6761\u8BED\u53E5\u5168\u90E8\u65E0\u9519"
    );
  }
  {
    const stockDef2 = PAGES.find((p) => p.id === "stock");
    const drawingDef = PAGES.find((p) => p.id === "drawing");
    check("\u4E2A\u80A1\u8BE6\u60C5\u95E8\u63A7 feature=stockDetail", stockDef2?.feature === "stockDetail", String(stockDef2?.feature));
    check("\u7ED8\u56FE\u5DE5\u5177\u95E8\u63A7 feature=drawing", drawingDef?.feature === "drawing", String(drawingDef?.feature));
    check(
      "\u7ED8\u56FE\u5DE5\u5177\u5728\u5DE6\u8F68\u7F6E\u5E95\u663E\u793A\u4E14\u4E0D\u9690\u85CF\uFF08\u7EDF\u4E00\u95E8\u63A7\u5165\u53E3\uFF09",
      drawingDef?.dockBottom === true && drawingDef.hiddenInRail !== true,
      `dockBottom=${String(drawingDef?.dockBottom)} hiddenInRail=${String(drawingDef?.hiddenInRail)}`
    );
    check(
      "stockDetail \u6700\u4F4E\u53EF\u7528\u6863\u4F4D\u662F Pro\uFF08\u514D\u8D39/Lite \u4E0D\u542B\uFF09",
      tierNameForFeature("stockDetail", TIERS) === "Pro",
      String(tierNameForFeature("stockDetail", TIERS))
    );
    check(
      "drawing \u6700\u4F4E\u53EF\u7528\u6863\u4F4D\u662F Pro",
      tierNameForFeature("drawing", TIERS) === "Pro",
      String(tierNameForFeature("drawing", TIERS))
    );
    check(
      "\u514D\u8D39\u6863\u4E0D\u542B stockDetail / drawing",
      !freeTier.quota.features.includes("stockDetail") && !freeTier.quota.features.includes("drawing")
    );
    for (const p of PAGES) {
      if (!p.feature) continue;
      check(
        `\u9875\u9762 ${p.id} \u7684 feature \u80FD\u63A8\u5BFC\u51FA\u6863\u4F4D`,
        tierNameForFeature(p.feature, TIERS) !== null,
        String(p.feature)
      );
    }
    const ids = PAGES.map((p) => p.id);
    check("\u9875\u9762 id \u65E0\u91CD\u590D", new Set(ids).size === ids.length, ids.join(","));
  }
  {
    const origFetch = globalThis.fetch;
    const origNow = Date.now;
    let failNext = false;
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (failNext) throw new TypeError("simulated network down");
      return new Response(JSON.stringify([{ secid: "1.600519", name: "\u8D35\u5DDE\u8305\u53F0" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    };
    let clockOffset = 0;
    Date.now = () => origNow.call(Date) + clockOffset;
    try {
      invalidateCache();
      const first = await getQuotes(["1.600519"]);
      check("API \u7F13\u5B58\uFF1A\u9996\u6B21\u8BF7\u6C42\u771F\u5B9E\u53D1\u8D77", calls.length === 1, String(calls.length));
      check("API \u7F13\u5B58\uFF1A\u8FD4\u56DE\u6570\u636E\u53EF\u7528", Array.isArray(first) && first[0]?.secid === "1.600519");
      await getQuotes(["1.600519"]);
      check("API \u7F13\u5B58\uFF1ATTL \u5185\u547D\u4E2D\u4E0D\u53D1\u7B2C\u4E8C\u6B21\u8BF7\u6C42", calls.length === 1, String(calls.length));
      clockOffset = 1e4;
      failNext = true;
      const degraded = await getQuotes(["1.600519"]);
      check(
        "API \u7F13\u5B58\uFF1A\u8FC7\u671F\u540E\u4E0A\u6E38\u5931\u8D25\u56DE\u843D\u65E7\u7F13\u5B58\uFF08\u4E0D\u629B\u9519\uFF09",
        Array.isArray(degraded) && degraded[0]?.secid === "1.600519",
        JSON.stringify(degraded)?.slice(0, 60)
      );
      invalidateCache("quotes");
      let threw = null;
      try {
        await getQuotes(["1.600519"]);
      } catch (e) {
        threw = e;
      }
      check(
        "API \u7F13\u5B58\uFF1A\u65E0\u65E7\u7F13\u5B58\u65F6\u4E0A\u6E38\u5931\u8D25\u5982\u5B9E\u629B ApiError",
        threw instanceof ApiError,
        threw instanceof Error ? threw.message : String(threw)
      );
    } finally {
      globalThis.fetch = origFetch;
      Date.now = origNow;
    }
  }
  {
    const origWindow = globalThis.window;
    const origDoc = globalThis.document;
    const origErr = console.error;
    const handlers = /* @__PURE__ */ new Map();
    let nextTimerId = 1;
    globalThis.window = {
      setInterval: (fn) => {
        const id = nextTimerId++;
        handlers.set(id, fn);
        return id;
      },
      clearInterval: (id) => {
        handlers.delete(id);
      }
    };
    globalThis.document = {
      hidden: false,
      addEventListener: () => {
      },
      removeEventListener: () => {
      }
    };
    console.error = () => {
    };
    try {
      let calls = 0;
      const stop2 = startPolling(() => {
        calls += 1;
        return void 0;
      }, 6e4, "selftest");
      const timerId = nextTimerId - 1;
      const nextTick = () => new Promise((r) => setTimeout(r, 0));
      handlers.get(timerId)?.();
      await nextTick();
      handlers.get(timerId)?.();
      await nextTick();
      check("\u8F6E\u8BE2\uFF1A\u6BCF\u8F6E\u89E6\u53D1\u90FD\u6267\u884C\u56DE\u8C03", calls === 2, String(calls));
      let afterError = 0;
      const stopErr = startPolling(() => {
        afterError += 1;
        if (afterError <= 2) throw new Error("simulated tick failure");
        return void 0;
      }, 6e4, "selftest-err");
      const errTimerId = nextTimerId - 1;
      for (let i = 0; i < 4; i++) {
        handlers.get(errTimerId)?.();
        await nextTick();
      }
      check("\u8F6E\u8BE2\uFF1A\u56DE\u8C03\u629B\u9519\u4E0D\u4E2D\u65AD\u540E\u7EED\u8F6E\u8BE2", afterError === 4, String(afterError));
      stopErr();
      let failCalls = 0;
      const stopFail = startPolling(() => {
        failCalls += 1;
        throw new Error("always failing");
      }, 6e4, "selftest-fail");
      const failTimerId = nextTimerId - 1;
      for (let i = 0; i < 6; i++) {
        handlers.get(failTimerId)?.();
        await nextTick();
      }
      check("\u8F6E\u8BE2\uFF1A\u8FDE\u7EED 5 \u8F6E\u5931\u8D25\u81EA\u52A8\u7194\u65AD\u505C\u8868", failCalls === 5, String(failCalls));
      stopFail();
      let slowCalls = 0;
      const slowGate = { release: null };
      const stopSlow = startPolling(() => {
        slowCalls += 1;
        return new Promise((resolve) => {
          slowGate.release = resolve;
        });
      }, 6e4, "selftest-slow");
      const slowTimerId = nextTimerId - 1;
      handlers.get(slowTimerId)?.();
      handlers.get(slowTimerId)?.();
      check("\u8F6E\u8BE2\uFF1A\u4E0A\u4E00\u8F6E\u672A\u5B8C\u6210\u65F6\u8DF3\u8FC7\u672C\u8F6E\uFF08\u9632\u91CD\u5165\uFF09", slowCalls === 1, String(slowCalls));
      slowGate.release?.();
      await new Promise((r) => setTimeout(r, 0));
      handlers.get(slowTimerId)?.();
      check("\u8F6E\u8BE2\uFF1A\u4E0A\u4E00\u8F6E\u5B8C\u6210\u540E\u6062\u590D\u6267\u884C", slowCalls === 2, String(slowCalls));
      stopSlow();
      stop2();
      const callsAtStop = calls;
      handlers.get(timerId)?.();
      check("\u8F6E\u8BE2\uFF1Astop \u540E\u4E0D\u518D\u6267\u884C", calls === callsAtStop, `${callsAtStop} \u2192 ${calls}`);
    } finally {
      console.error = origErr;
      globalThis.window = origWindow;
      globalThis.document = origDoc;
    }
  }
  {
    const origES = globalThis.EventSource;
    const origHidden = false;
    class FakeES {
      static last = null;
      url;
      closed = false;
      onopen = null;
      onerror = null;
      handlers = /* @__PURE__ */ new Map();
      constructor(url) {
        this.url = url;
        FakeES.last = this;
      }
      addEventListener(type, fn) {
        const list = this.handlers.get(type) ?? [];
        list.push(fn);
        this.handlers.set(type, list);
      }
      close() {
        this.closed = true;
      }
      fire(type, data) {
        for (const fn of this.handlers.get(type) ?? []) fn({ data });
      }
    }
    globalThis.EventSource = FakeES;
    globalThis.document = {
      hidden: origHidden,
      addEventListener: () => {
      }
    };
    try {
      const gotA = [];
      const gotB = [];
      const stopA = subscribeQuotes(["1.600519"], (qs2) => gotA.push(...qs2.map((q) => q.secid)));
      const stopB = subscribeQuotes(["0.300750"], (qs2) => gotB.push(...qs2.map((q) => q.secid)));
      const es1 = FakeES.last;
      check(
        "quoteStream\uFF1A\u591A\u8BA2\u9605\u5408\u5E76\u4E3A\u5E76\u96C6\u8FDE\u63A5",
        es1.url.includes("1.600519") && es1.url.includes("0.300750"),
        es1.url
      );
      es1.onopen?.();
      es1.fire("quotes", JSON.stringify({
        quotes: [
          { secid: "1.600519", price: 1 },
          { secid: "0.300750", price: 2 }
        ]
      }));
      check("quoteStream\uFF1A\u8BA2\u9605 A \u53EA\u6536\u5230\u81EA\u5DF1\u7684\u6807\u7684", gotA.join() === "1.600519", gotA.join());
      check("quoteStream\uFF1A\u8BA2\u9605 B \u53EA\u6536\u5230\u81EA\u5DF1\u7684\u6807\u7684", gotB.join() === "0.300750", gotB.join());
      stopA();
      check(
        "quoteStream\uFF1A\u6CE8\u9500\u540E\u8FDE\u63A5\u6536\u655B\u4E3A\u5269\u4F59\u8BA2\u9605",
        !FakeES.last.closed && FakeES.last.url.includes("0.300750") && !FakeES.last.url.includes("1.600519"),
        FakeES.last.url
      );
      stopB();
      check("quoteStream\uFF1A\u5168\u90E8\u6CE8\u9500\u540E\u5173\u95ED\u8FDE\u63A5", FakeES.last.closed);
      let fellBack = false;
      const stopC = subscribeQuotes(["1.600519"], () => {
      }, () => {
        fellBack = true;
      });
      const es2 = FakeES.last;
      for (let i = 0; i < 3; i++) es2.onerror?.();
      check("quoteStream\uFF1A\u8FDE\u7EED\u5931\u8D25\u81EA\u52A8\u56DE\u9000\u8F6E\u8BE2", fellBack);
      check("quoteStream\uFF1A\u56DE\u9000\u540E\u8FDE\u63A5\u5173\u95ED", es2.closed);
      stopC();
    } finally {
      globalThis.EventSource = origES;
    }
  }
  return { ok: failed === 0, details, failed };
}
export {
  runCoreSelfTest
};
