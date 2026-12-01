// src/layout/arrangements.ts
var LAYOUT_CONST = {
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
var ALL_ARRANGEMENT_COUNTS = [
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
var DEFAULT_ARRANGEMENT = {
  count: 5,
  label: "\u9ED8\u8BA4\u5E03\u5C401",
  rows: [2, 3],
  bigLeft: false
};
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

// src/layout/tree.ts
function countPanes(root) {
  if (root.k === "pane") return 1;
  return countPanes(root.first) + countPanes(root.second);
}
var idSeq = 0;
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
var EPS = 1e-6;
function stretchToFillGaps(slots, tol = LAYOUT_CONST.STRETCH_TOL) {
  return slots.map((s, i) => {
    const others = slots.filter((_, j) => j !== i);
    const xs = [];
    const ys = [];
    for (const o of others) {
      xs.push(o.x, o.x + o.w);
      ys.push(o.y, o.y + o.h);
    }
    let { x, y, w, h } = s;
    if (w >= 1e-4) {
      let best = x;
      let bestD = Infinity;
      for (const c of xs) {
        const d = Math.abs(c - x);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= tol) x = best;
      let bestR = x + w;
      let bestRD = Infinity;
      for (const c of xs) {
        const d = Math.abs(c - (x + w));
        if (d < bestRD) {
          bestRD = d;
          bestR = c;
        }
      }
      if (bestRD <= tol) {
        const nw = bestR - x;
        if (nw >= 1e-4) w = nw;
      }
    }
    if (h >= 1e-4) {
      let best = y;
      let bestD = Infinity;
      for (const c of ys) {
        const d = Math.abs(c - y);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= tol) y = best;
      let bestB = y + h;
      let bestBD = Infinity;
      for (const c of ys) {
        const d = Math.abs(c - (y + h));
        if (d < bestBD) {
          bestBD = d;
          bestB = c;
        }
      }
      if (bestBD <= tol) {
        const nh = bestB - y;
        if (nh >= 1e-4) h = nh;
      }
    }
    return { ...s, x, y, w, h };
  });
}
function findOverlap(slots, tol) {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > tol && oy > tol) return [a, b];
    }
  }
  return null;
}
function candidateLines(slots, axis) {
  const set = /* @__PURE__ */ new Set();
  for (const s of slots) {
    if (axis === "x") {
      set.add(s.x);
      set.add(s.x + s.w);
    } else {
      set.add(s.y);
      set.add(s.y + s.h);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}
var MAX_SLICE_ATTEMPTS = 4e3;
function sliceSlots(slots, e, c, n, s, budget) {
  if (budget.left-- <= 0) return { ok: false, reason: "tooComplex" };
  if (slots.length === 1) {
    const only = slots[0];
    if (Math.abs(only.x - e) > EPS || Math.abs(only.x + only.w - c) > EPS || Math.abs(only.y - n) > EPS || Math.abs(only.y + only.h - s) > EPS) {
      return { ok: false, reason: "notSliceable" };
    }
    return { ok: true, node: makePane(only.componentKey, only.args ?? null) };
  }
  for (const line of candidateLines(slots, "x")) {
    if (line <= e + LAYOUT_CONST.EDGE_HIT || line >= c - LAYOUT_CONST.EDGE_HIT) continue;
    const near = slots.filter((sl) => sl.x + sl.w <= line + EPS);
    const far = slots.filter((sl) => sl.x >= line - EPS);
    if (!near.length || !far.length) continue;
    if (near.length + far.length !== slots.length) continue;
    const leftEdge = Math.max(...near.map((sl) => sl.x + sl.w));
    const rightEdge = Math.min(...far.map((sl) => sl.x));
    if (rightEdge < leftEdge - EPS) continue;
    if (!fitsRegion(near, e, leftEdge, n, s)) continue;
    if (!fitsRegion(far, rightEdge, c, n, s)) continue;
    const realGap = Math.max(0, rightEdge - leftEdge);
    const basis = Math.max(EPS, c - e - realGap);
    const ratio = clampRatio((leftEdge - e) / basis);
    const a = sliceSlots(near, e, leftEdge, n, s, budget);
    if (!a.ok) continue;
    const b = sliceSlots(far, rightEdge, c, n, s, budget);
    if (!b.ok) continue;
    return { ok: true, node: makeSplit("horizontal", a.node, b.node, ratio) };
  }
  for (const line of candidateLines(slots, "y")) {
    if (line <= n + LAYOUT_CONST.EDGE_HIT || line >= s - LAYOUT_CONST.EDGE_HIT) continue;
    const near = slots.filter((sl) => sl.y + sl.h <= line + EPS);
    const far = slots.filter((sl) => sl.y >= line - EPS);
    if (!near.length || !far.length) continue;
    if (near.length + far.length !== slots.length) continue;
    const topEdge = Math.max(...near.map((sl) => sl.y + sl.h));
    const bottomEdge = Math.min(...far.map((sl) => sl.y));
    if (bottomEdge < topEdge - EPS) continue;
    if (!fitsRegion(near, e, c, n, topEdge)) continue;
    if (!fitsRegion(far, e, c, bottomEdge, s)) continue;
    const realGap = Math.max(0, bottomEdge - topEdge);
    const basis = Math.max(EPS, s - n - realGap);
    const ratio = clampRatio((topEdge - n) / basis);
    const a = sliceSlots(near, e, c, n, topEdge, budget);
    if (!a.ok) continue;
    const b = sliceSlots(far, e, c, bottomEdge, s, budget);
    if (!b.ok) continue;
    return { ok: true, node: makeSplit("vertical", a.node, b.node, ratio) };
  }
  return { ok: false, reason: "notSliceable" };
}
function fitsRegion(group, e, c, n, s) {
  if (!group.length) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const sl of group) {
    if (sl.x < minX) minX = sl.x;
    if (sl.x + sl.w > maxX) maxX = sl.x + sl.w;
    if (sl.y < minY) minY = sl.y;
    if (sl.y + sl.h > maxY) maxY = sl.y + sl.h;
  }
  return Math.abs(minX - e) <= EPS && Math.abs(maxX - c) <= EPS && Math.abs(minY - n) <= EPS && Math.abs(maxY - s) <= EPS;
}
function compileSlots(slots) {
  if (!slots.length) return { ok: false, reason: "empty" };
  const stretched = stretchToFillGaps(slots, LAYOUT_CONST.STRETCH_TOL);
  const overlap = findOverlap(stretched, LAYOUT_CONST.EDGE_HIT);
  if (overlap) return { ok: false, reason: "overlapping" };
  const e = Math.min(...stretched.map((s2) => s2.x));
  const c = Math.max(...stretched.map((s2) => s2.x + s2.w));
  const n = Math.min(...stretched.map((s2) => s2.y));
  const s = Math.max(...stretched.map((s2) => s2.y + s2.h));
  const res = sliceSlots(stretched, e, c, n, s, { left: MAX_SLICE_ATTEMPTS });
  if (!res.ok) return { ok: false, reason: res.reason };
  return { ok: true, node: res.node };
}
function decompile(tree) {
  const { panes } = rectsOf(tree, 0, 0, 1, 1, 0);
  return panes.map((p) => ({
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    componentKey: p.node.componentKey,
    args: p.node.args ?? null
  }));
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

// src/core/api.ts
var BASE = "/api";
var authToken = null;
var ApiError = class extends Error {
  constructor(message, status, path) {
    super(message);
    this.status = status;
    this.path = path;
    this.name = "ApiError";
  }
};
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
function getUserData(key) {
  return request(`/user-data/${encodeURIComponent(key)}`);
}
function putUserData(key, value) {
  return request(`/user-data/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify(value) });
}

// src/layout/templates.ts
var LAYOUT_STORAGE_KEY = "tanghulu.layouts.v1";
var memory = /* @__PURE__ */ new Map();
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
var templateSeq = 0;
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

// src/layout/defaultSymbols.ts
var DEFAULT_PANE_SYMBOLS = [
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
function defaultSymbolAt(index) {
  const n = DEFAULT_PANE_SYMBOLS.length;
  const i = (index % n + n) % n;
  return DEFAULT_PANE_SYMBOLS[i];
}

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
var MARKET_ABBR = {
  "1": "SH",
  "0": "SZ",
  "90": "BK",
  "100": "SH",
  "47": "BJ",
  "115": "BJ"
};
function displayCode(secid) {
  const m = marketOf(secid);
  const c = codeOf(secid);
  const abbr = MARKET_ABBR[m] ?? m;
  if (!abbr) return c;
  if (c.startsWith(abbr)) return c;
  return `${abbr}${c}`;
}

// src/core/features.ts
var FEATURE_LABELS = {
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
function featureLabel(id) {
  return FEATURE_LABELS[id] ?? id;
}

// src/market/rrg.ts
var RRG_TRAIL_DAYS = 5;

// src/market/rrgMini.ts
var MINI_RRG_TRAIL_DAYS = 20;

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

// src/layout/selftest.ts
var BOX_W = 1e3;
var BOX_H = 600;
function makeMk(prefix = "p") {
  return (i) => ({
    k: "pane",
    componentKey: `${prefix}${i}`,
    args: null,
    id: `${prefix}-${i}`
  });
}
function readingOrder(list) {
  return [...list].sort((a, b) => Math.abs(a.y - b.y) > 1e-6 ? a.y - b.y : a.x - b.x);
}
function area(w, h) {
  return w * h;
}
function rectsOverlap(a, b, tol = 1e-6) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > tol && oy > tol;
}
function runLayoutSelfTest() {
  const details = [];
  let ok = true;
  const pass = (msg) => {
    details.push(`PASS \xB7 ${msg}`);
  };
  const fail = (msg) => {
    details.push(`FAIL \xB7 ${msg}`);
    ok = false;
  };
  const check = (cond, msg) => {
    if (cond) pass(msg);
    else fail(msg);
    return cond;
  };
  const all = allArrangements(LAYOUT_CONST.MAX_WINDOWS);
  check(all.length === 39, `\u6392\u6CD5\u603B\u6570 39\uFF08\u5B9E\u9645 ${all.length}\uFF09`);
  const dist = ALL_ARRANGEMENT_COUNTS.map((expected, i) => {
    const n = i + 1;
    const got = arrangementsForCount(n, LAYOUT_CONST.MAX_WINDOWS).length;
    return got === expected ? null : `n=${n} \u671F\u671B ${expected} \u5B9E\u9645 ${got}`;
  }).filter((x) => x !== null);
  check(
    dist.length === 0,
    dist.length ? `\u5404\u683C\u6570\u6392\u6CD5\u5206\u5E03\u4E0D\u7B26\uFF1A${dist.join("\uFF1B")}` : "\u5404\u683C\u6570\u6392\u6CD5\u5206\u5E03\u4E0E\u539F\u7248\u4E00\u81F4\uFF081\u21921,2\u21922,\u2026,16\u21922\uFF09"
  );
  const six = arrangementsForCount(6, LAYOUT_CONST.MAX_WINDOWS);
  const dup = six.filter((a) => a.label === "2\xD73");
  const keys = new Set(six.map((a, i) => arrangementKey(a, i)));
  check(
    dup.length === 2 && keys.size === six.length,
    `label \u649E\u8F66\u53EF\u7528\u590D\u5408\u952E\u533A\u5206\uFF082\xD73 \u51FA\u73B0 ${dup.length} \u6B21\uFF0C\u590D\u5408\u952E ${keys.size} \u4E2A\uFF09`
  );
  let cellBad = 0;
  let areaBad = 0;
  for (const arr of all) {
    const cells = cellsOf(arr);
    if (cells.length !== arr.count) cellBad++;
    const sum = cells.reduce((acc, c) => acc + area(c.w, c.h), 0);
    if (Math.abs(sum - 1) > 1e-9) areaBad++;
  }
  check(cellBad === 0, `\u6BCF\u79CD\u6392\u6CD5\u7684\u5355\u5143\u683C\u6570\u91CF === count\uFF08\u5F02\u5E38 ${cellBad} \u79CD\uFF09`);
  check(areaBad === 0, `\u6BCF\u79CD\u6392\u6CD5\u7684\u5355\u5143\u683C\u9762\u79EF\u548C \u2248 1\uFF08\u5F02\u5E38 ${areaBad} \u79CD\uFF09`);
  let paneBad = 0;
  let overlapBad = 0;
  for (const arr of all) {
    const tree = buildTree(arr, makeMk());
    const { panes } = rectsOf(tree, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    if (panes.length !== arr.count) paneBad++;
    for (let i = 0; i < panes.length; i++) {
      for (let j = i + 1; j < panes.length; j++) {
        if (rectsOverlap(panes[i], panes[j])) overlapBad++;
      }
    }
  }
  check(paneBad === 0, `buildTree \u2192 rectsOf \u7684\u7A97\u683C\u6570 === count\uFF08\u5F02\u5E38 ${paneBad} \u79CD\uFF09`);
  check(overlapBad === 0, `rectsOf \u4EA7\u51FA\u7684\u7A97\u683C\u4E92\u4E0D\u91CD\u53E0\uFF08\u91CD\u53E0 ${overlapBad} \u5904\uFF09`);
  let rtFail = 0;
  let rtNotSliceable = 0;
  const rtDetails = [];
  for (const arr of all) {
    const tree = buildTree(arr, makeMk());
    const { panes } = rectsOf(tree, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    const slots = panes.map((p) => ({
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      componentKey: p.node.componentKey,
      args: p.node.args ?? null
    }));
    const res = compileSlots(slots);
    if (!res.ok) {
      rtNotSliceable++;
      rtDetails.push(`${arr.label}:${res.reason}`);
      continue;
    }
    const back = rectsOf(res.node, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    if (back.panes.length !== arr.count) {
      rtFail++;
      rtDetails.push(`${arr.label}:\u7A97\u683C\u6570\u4E0D\u7B26`);
      continue;
    }
    const byKey = new Map(back.panes.map((p) => [p.node.componentKey, p]));
    let matched = true;
    for (const p of panes) {
      const q = byKey.get(p.node.componentKey);
      if (!q) {
        matched = false;
        break;
      }
      const tol = 1e-6 + 1e-9 * Math.max(1, area(p.w, p.h));
      if (Math.abs(area(p.w, p.h) - area(q.w, q.h)) > tol || Math.abs(p.x - q.x) > 1e-6 || Math.abs(p.y - q.y) > 1e-6) {
        matched = false;
        break;
      }
    }
    if (!matched) {
      rtFail++;
      rtDetails.push(`${arr.label}:\u51E0\u4F55\u4E0D\u4E00\u81F4`);
      continue;
    }
    const srcOrder = readingOrder(panes).map((p) => p.node.componentKey).join(",");
    const dstOrder = readingOrder(back.panes).map((p) => p.node.componentKey).join(",");
    if (srcOrder !== dstOrder) {
      rtFail++;
      rtDetails.push(`${arr.label}:pane \u987A\u5E8F\u4E0D\u4E00\u81F4`);
    }
  }
  check(
    rtFail === 0 && rtNotSliceable === 0,
    rtFail === 0 && rtNotSliceable === 0 ? "compileSlots \u80FD\u628A rectsOf \u7684\u69FD\u4F4D\u8FD8\u539F\u4E3A\u7B49\u4EF7\u6811\uFF08\u9762\u79EF\u4E0E pane \u987A\u5E8F\u4E00\u81F4\uFF09" : `compileSlots \u8FD8\u539F\u5931\u8D25 ${rtFail} \u79CD / \u4E0D\u53EF\u5207\u7247 ${rtNotSliceable} \u79CD\uFF1A${rtDetails.slice(0, 6).join("\uFF1B")}`
  );
  const decomp = decompile(buildTree(DEFAULT_ARRANGEMENT, makeMk()));
  const decompArea = decomp.reduce((acc, s) => acc + area(s.w, s.h), 0);
  check(
    decomp.length === DEFAULT_ARRANGEMENT.count && Math.abs(decompArea - 1) < 1e-9,
    `decompile \u8F93\u51FA\u5F52\u4E00\u5316\u69FD\u4F4D\uFF08${decomp.length} \u4E2A\uFF0C\u9762\u79EF\u548C ${decompArea.toFixed(6)}\uFF09`
  );
  const tree0 = buildTree(DEFAULT_ARRANGEMENT, makeMk());
  const firstSplit = rectsOf(tree0, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W).splits[0];
  const updated = updateRatio(tree0, firstSplit.node.id, 0.9);
  const after = rectsOf(updated, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W).splits[0];
  check(
    after.node.ratio === 0.9 && tree0 !== updated,
    "updateRatio \u4E0D\u53EF\u53D8\u66F4\u65B0\u5E76\u88C1\u526A\u6BD4\u4F8B"
  );
  const store = templateStore();
  const tplTree = buildTree(DEFAULT_ARRANGEMENT, makeMk());
  let tplId = "";
  try {
    const saved = store.save("\u81EA\u6D4B\u5E03\u5C40", tplTree);
    tplId = saved.id;
    const got = store.get(saved.id);
    check(
      !!got && got.name === "\u81EA\u6D4B\u5E03\u5C40" && got.tree.k === "split" && got.id === saved.id,
      "\u6A21\u677F\u4FDD\u5B58\u540E\u53EF\u8BFB\u53D6\uFF08name / tree / id \u4E00\u81F4\uFF09"
    );
    check(
      store.list().some((t) => t.id === saved.id),
      "\u6A21\u677F\u5217\u8868\u5305\u542B\u65B0\u6A21\u677F"
    );
    store.rename(saved.id, "\u81EA\u6D4B\u5E03\u5C40-\u6539\u540D");
    check(
      store.get(saved.id)?.name === "\u81EA\u6D4B\u5E03\u5C40-\u6539\u540D",
      "\u6A21\u677F\u6539\u540D\u751F\u6548"
    );
    store.remove(saved.id);
    check(store.get(saved.id) === void 0, "\u6A21\u677F\u5220\u9664\u751F\u6548");
  } finally {
    if (tplId) store.remove(tplId);
  }
  const symPool = DEFAULT_PANE_SYMBOLS.map((s) => s.secid);
  check(symPool.length > 0, `\u9ED8\u8BA4\u6807\u7684\u6C60\u975E\u7A7A\uFF08${symPool.length} \u4E2A\uFF09`);
  check(
    new Set(symPool).size === symPool.length,
    `\u9ED8\u8BA4\u6807\u7684\u6C60\u65E0\u91CD\u590D secid\uFF08${symPool.length} \u2192 ${new Set(symPool).size}\uFF09`
  );
  check(
    new Set(DEFAULT_PANE_SYMBOLS.map((s) => s.name)).size === DEFAULT_PANE_SYMBOLS.length,
    "\u9ED8\u8BA4\u6807\u7684\u6C60\u65E0\u91CD\u590D\u540D\u79F0"
  );
  check(
    DEFAULT_PANE_SYMBOLS.every((s) => !!s.name && !!s.secid),
    "\u9ED8\u8BA4\u6807\u7684\u90FD\u6709\u540D\u79F0\u4E0E secid"
  );
  check(
    DEFAULT_PANE_SYMBOLS.every((s) => !displayCode(s.secid).includes(".")),
    "\u9ED8\u8BA4\u6807\u7684\u5C55\u793A\u4EE3\u7801\u4E0D\u6CC4\u9732\u5185\u90E8\u5206\u9694\u7B26"
  );
  check(defaultSymbolAt(0).secid === symPool[0], "defaultSymbolAt(0) \u53D6\u6C60\u9996");
  check(symPool.includes(defaultSymbolAt(999).secid), "defaultSymbolAt \u8D8A\u754C\u56DE\u7ED5\u5230\u6C60\u5185");
  check(symPool.includes(defaultSymbolAt(-1).secid), "defaultSymbolAt \u8D1F\u6570\u56DE\u7ED5\u5230\u6C60\u5185");
  const buildWithSymbols = (count) => {
    const arr = arrangementsForCount(count, LAYOUT_CONST.MAX_WINDOWS)[0];
    let klineSeq = 0;
    return buildTree(arr, (i) => {
      const key = ["kline", "kline", "listChart", "heatmap", "rrg"][i] ?? "kline";
      if (key !== "kline") return makePane(key, null);
      const sym = defaultSymbolAt(klineSeq++);
      return makePane(key, { secid: sym.secid, name: sym.name });
    });
  };
  const collectPanes = (root) => root.k === "pane" ? [root] : [...collectPanes(root.first), ...collectPanes(root.second)];
  for (const count of [4, 8, 16]) {
    const tree = buildWithSymbols(count);
    const klines = collectPanes(tree).filter((p) => p.componentKey === "kline");
    const secids = klines.map((p) => String(p.args?.secid ?? ""));
    check(
      secids.every((s) => !!s) && new Set(secids).size === secids.length,
      `${count} \u683C\u5E03\u5C40\u7684 K \u7EBF\u7A97\u683C\u6807\u7684\u4E92\u4E0D\u76F8\u540C\uFF08${klines.length} \u4E2A\u7A97\u683C / ${new Set(secids).size} \u4E2A\u6807\u7684\uFF09`
    );
    check(
      klines.every((p) => !!String(p.args?.name ?? "")),
      `${count} \u683C\u5E03\u5C40\u6BCF\u4E2A K \u7EBF\u7A97\u683C\u90FD\u6709\u540D\u79F0\uFF08\u6807\u9898\u53EF\u663E\u793A\uFF09`
    );
    check(countPanes(tree) === count, `${count} \u683C\u5E03\u5C40\u7A97\u683C\u603B\u6570\u6B63\u786E`);
  }
  const rects16 = rectsOf(buildWithSymbols(16), 0, 0, 1200, 800, LAYOUT_CONST.SPLIT_W).panes;
  const oob = rects16.filter(
    (r) => r.x < -0.01 || r.y < -0.01 || r.x + r.w > 1200.01 || r.y + r.h > 800.01
  );
  check(oob.length === 0, `16 \u683C\u5E03\u5C40\u7684\u7A97\u683C\u77E9\u5F62\u4E0D\u8D8A\u754C\uFF08\u5F02\u5E38 ${oob.length} \u4E2A\uFF09`);
  const pro = TIERS.find((t) => t.id === "pro");
  const proPlus = TIERS.find((t) => t.id === "pro_plus");
  const ultra = TIERS.find((t) => t.id === "ultra");
  check(!pro.quota.features.includes("rrg"), "Pro \u6863\u4E0D\u542B rrg\uFF08\u9501\u5B9A\u6587\u6848\u4E0D\u80FD\u5199 Pro\uFF09");
  check(proPlus.quota.features.includes("rrg"), "Pro+ \u6863\u542B rrg");
  check(ultra.quota.features.includes("rrg"), "Ultra \u6863\u542B rrg");
  const firstWithRrg = TIERS.find((t) => t.quota.features.includes("rrg"));
  check(
    firstWithRrg?.id === "pro_plus",
    `rrg \u7684\u6700\u4F4E\u53EF\u7528\u6863\u4F4D\u662F Pro+\uFF08\u5B9E\u9645 ${firstWithRrg?.name ?? "\u65E0"}\uFF09`
  );
  check(firstWithRrg?.name !== "Pro", "rrg \u9501\u5B9A\u6587\u6848\u4E0D\u4F1A\u88AB\u5199\u6210 Pro");
  check(featureLabel("rrg") === "\u76F8\u5BF9\u8F6E\u52A8", "rrg \u6709\u4E2D\u6587\u540D\uFF08\u754C\u9762\u4E0D\u663E\u793A\u5185\u90E8 id\uFF09");
  const allFeatures = [...new Set(TIERS.flatMap((t) => t.quota.features))];
  const noTier = allFeatures.filter((f) => !TIERS.some((t) => t.quota.features.includes(f)));
  check(noTier.length === 0, `\u6240\u6709 feature \u90FD\u80FD\u63A8\u5BFC\u51FA\u6700\u4F4E\u6863\u4F4D\uFF08\u5F02\u5E38\uFF1A${noTier.join(",")}\uFF09`);
  check(RRG_TRAIL_DAYS === 5, `\u5B98\u7F51\u9ED8\u8BA4\u5C3E\u8FF9\u5929\u6570 = 5\uFF08\u5B9E\u9645 ${RRG_TRAIL_DAYS}\uFF09`);
  check(
    Number.isFinite(MINI_RRG_TRAIL_DAYS) && MINI_RRG_TRAIL_DAYS > 0 && MINI_RRG_TRAIL_DAYS <= 30 && Number.isInteger(MINI_RRG_TRAIL_DAYS),
    `\u8FF7\u4F60 RRG \u9ED8\u8BA4\u5C3E\u8FF9 ${MINI_RRG_TRAIL_DAYS} \u5929\uFF08\u5FC5\u987B\u662F 1~30 \u7684\u6574\u6570\uFF0C\u4E0D\u80FD\u9000\u5316\u6210\u300C\u5168\u90E8\u300D\uFF09`
  );
  return { ok, details };
}
export {
  runLayoutSelfTest
};
