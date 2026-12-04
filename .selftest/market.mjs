// src/market/rrg.ts
var RRG_QUAD_LABEL = {
  leading: "\u9886\u5148",
  improving: "\u6539\u5584",
  lagging: "\u6EDE\u540E",
  weakening: "\u8870\u9000"
};
var RRG_TRAIL_SEGMENTS = 8;
var RANK_DECAY = 5;
var RANK_AMP_WINDOW = 5;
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
function cumulativeGain(s, frame) {
  const pct = s.pct;
  if (!pct || !pct.length) return 0;
  let e = 1;
  const last = Math.min(frame, pct.length - 1);
  for (let p = 0; p <= last; p++) {
    const v = pct[p];
    if (!isFinite(v)) continue;
    e *= 1 + v / 100;
  }
  return (e - 1) * 100;
}
function amountWeighted(s, frame) {
  const pct = s.pct;
  const amt = s.amt;
  const last = pct ? Math.min(frame, pct.length - 1) : frame;
  const useAmt = !!amt && amt.length > 0;
  let num = 0;
  let den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame - p) / RANK_DECAY);
    const pv = pct && p < pct.length && isFinite(pct[p]) ? pct[p] : 0;
    if (useAmt) {
      const a = p < amt.length && isFinite(amt[p]) ? amt[p] : 0;
      num += pv * a * w;
      den += a * w;
    } else {
      num += pv * w;
      den += w;
    }
  }
  if (den > 0) return num / den;
  num = 0;
  den = 0;
  for (let p = 0; p <= last; p++) {
    const w = Math.pow(0.5, (frame - p) / RANK_DECAY);
    const pv = pct && p < pct.length && isFinite(pct[p]) ? pct[p] : 0;
    num += pv * w;
    den += w;
  }
  return den > 0 ? num / den : 0;
}
function avgAmplitude(s, frame) {
  const start = Math.max(0, frame - RANK_AMP_WINDOW + 1);
  const pick = (arr) => {
    if (!arr || !arr.length) return [];
    const out = [];
    for (let p = start; p <= frame; p++) {
      if (p < arr.length && isFinite(arr[p])) out.push(arr[p]);
    }
    return out;
  };
  let vals = pick(s.amplitude);
  if (!vals.length && s.pct) {
    vals = [];
    for (let p = start; p <= frame; p++) {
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
var RRG_PLAYBACK_TOTAL_MS = 16e3;
var RRG_MIN_FRAME_MS = 40;
var RRG_MAX_FRAME_MS = 3e3;
function rrgFrameStepMs(frames, speed) {
  const n = isFinite(frames) && frames > 1 ? frames : 1;
  const sp = speed > 0 ? speed : 1;
  return Math.round(clamp(RRG_PLAYBACK_TOTAL_MS / n / sp, RRG_MIN_FRAME_MS, RRG_MAX_FRAME_MS));
}
var RRG_TRAIL_DAYS = 5;
function rrgTailWindow(model, seriesIndex, frameIndex, days) {
  const trail = model.trails[seriesIndex];
  const frames = Math.max(1, model.frames);
  const d = Math.max(1, Math.min(frames, Math.floor(days ?? frames)));
  const lt = Math.max(0, Math.min(1, d / frames));
  const frame = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));
  const smooth = trail?.smooth ?? [];
  const raw = trail?.raw ?? [];
  const e = Math.max(0, smooth.length - 1);
  const head = Math.min(e, Math.max(0, frame * 9));
  const start = Math.floor(Math.max(0, Math.min(e, head - e * lt)));
  const rawE = Math.max(0, raw.length - 1);
  const cRaw = Math.min(rawE, Math.max(0, Math.min(raw.length, frame + 1) - 1));
  const tailLen = Math.max(1, Math.min(rawE, Math.round(rawE * lt)));
  const rawStart = Math.max(0, Math.min(rawE, cRaw - tailLen));
  return { smoothStart: start, smoothEnd: head, rawStart, rawEnd: cRaw };
}
function rrgTrailSegments(model, seriesIndex, frameIndex, days) {
  const trail = model.trails[seriesIndex];
  const out = [];
  if (!trail || !trail.smooth.length) return out;
  const frame = clamp(Math.floor(frameIndex), 0, Math.max(0, model.frames - 1));
  const win = rrgTailWindow(model, seriesIndex, frame, days);
  const smooth = trail.smooth;
  const head = win.smoothEnd;
  const start = win.smoothStart;
  const span = head - start;
  if (span <= 0) return out;
  const weight = model.perframe[frame] && model.perframe[frame][seriesIndex] ? model.perframe[frame][seriesIndex] : 1;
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
function rrgHeadRadius(weight) {
  const w = isFinite(weight) ? weight : 1;
  return clamp(clamp(w, 1, 16) * 0.8, 3, 16);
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

// src/market/heatmap.ts
var HEAT_HEADER_H = 18;
var HEAT_CELL_GAP = 1;
var HEAT_FLAT_RGB = [156, 163, 175];
var HEAT_UP_RGB = [242, 54, 69];
var HEAT_DOWN_RGB = [8, 153, 129];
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
function pctToRgb(pct) {
  if (!isFinite(pct)) return [HEAT_FLAT_RGB[0], HEAT_FLAT_RGB[1], HEAT_FLAT_RGB[2]];
  const i = Math.pow(Math.min(Math.abs(pct), 10) / 10, 0.7);
  const base = pct > 0 ? HEAT_UP_RGB : pct < 0 ? HEAT_DOWN_RGB : HEAT_FLAT_RGB;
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

// src/chart/theme.ts
var DARK_THEME = {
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
var LIGHT_THEME = {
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
function themeOf(name) {
  return name === "light" ? LIGHT_THEME : DARK_THEME;
}

// src/market/style.ts
var STYLE_COLORS = ["#5F92FF", "#FBBF24", "#A78BFA", "#22C55E", "#F97316"];
function styleColor(s, i, theme = "dark") {
  if (s.color) return s.color;
  const palette = themeOf(theme).series;
  return palette[i % palette.length];
}
function synthBar(t, close, prevClose) {
  return {
    t,
    open: prevClose,
    high: Math.max(prevClose, close),
    low: Math.min(prevClose, close),
    close,
    volume: 0,
    amount: 0,
    pct: prevClose > 0 ? (close / prevClose - 1) * 100 : 0,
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

// src/market/capitalFlow.ts
var STRENGTH_SCALE = 15;
var TEMP_BREADTH_WEIGHT = 60;
var TEMP_RATE_WEIGHT = 8;
var TEMP_RATE_CLAMP = 3;
var TEMP_RISK_ON = 70;
var TEMP_MIXED = 55;
var TEMP_QUIET = 40;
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
var WINDOW_D1 = 1;
var WINDOW_D5 = 5;
var WINDOW_D20 = 20;
function sumWindow(points, days) {
  const tail = points.filter((p) => Number.isFinite(p.main)).sort((a, b) => b.t - a.t).slice(0, days);
  if (!tail.length) return { days, sum: 0, sign: 0 };
  const sum = tail.reduce((a, p) => a + p.main, 0);
  return { days, sum, sign: sum > 0 ? 1 : sum < 0 ? -1 : 0 };
}
function flowAlignment(points) {
  const valid = points.filter((p) => Number.isFinite(p.main));
  const d1 = sumWindow(valid, WINDOW_D1);
  const d5 = sumWindow(valid, WINDOW_D5);
  const d20 = sumWindow(valid, WINDOW_D20);
  const enough = valid.length >= WINDOW_D20 && d1.sign !== 0 && d5.sign !== 0 && d20.sign !== 0;
  const aligned = enough && d1.sign === d5.sign && d5.sign === d20.sign;
  return { d1, d5, d20, aligned, direction: aligned ? d1.sign : 0 };
}

// src/market/rrgAnalytics.ts
var ANALYTICS_QUAD_ORDER = ["leading", "improving", "lagging", "weakening"];
var AXIS_BASE = 100;
var DEFAULT_RECENT_WINDOW = 5;
var DEFAULT_MATRIX_COLS = 60;
var MIN_MATRIX_COLS = 2;
function safeAxis(v) {
  return Number.isFinite(v) ? v : AXIS_BASE;
}
function rrgIntensity(r, m) {
  const rv = safeAxis(r) - AXIS_BASE;
  const mv = safeAxis(m) - AXIS_BASE;
  return Math.hypot(rv, mv);
}
function computeRrgStats(model, series, frame, recentWindow = DEFAULT_RECENT_WINDOW) {
  try {
    const win = Number.isFinite(recentWindow) && recentWindow > 0 ? Math.floor(recentWindow) : DEFAULT_RECENT_WINDOW;
    const maxFrame = Math.max(0, model.frames - 1);
    const f = Math.min(maxFrame, Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0)));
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

// src/market/selftest.ts
function mkBars(startPrice, growth, n, baseT = 17e11) {
  const bars = [];
  let price = startPrice;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = price * (1 + growth);
    bars.push({
      t: baseT + i * 864e5,
      open,
      high: Math.max(open, close) * 1.01,
      low: Math.min(open, close) * 0.99,
      close,
      volume: 1e5 + i * 1e3,
      amount: close * (1e5 + i * 1e3),
      pct: (close / open - 1) * 100,
      turnover: 1.2
    });
    price = close;
  }
  return bars;
}
function approx(a, b, eps = 1e-6) {
  return Math.abs(a - b) <= eps;
}
function rgbClose(a, b, eps = 2) {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps && Math.abs(a[2] - b[2]) <= eps;
}
function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}
function mkHeatItems() {
  const groups = [
    { key: "BK1", name: "\u534A\u5BFC\u4F53", n: 6 },
    { key: "BK2", name: "\u65B0\u80FD\u6E90", n: 5 },
    { key: "BK3", name: "\u94F6\u884C", n: 4 }
  ];
  const items = [];
  let k = 0;
  for (const g of groups) {
    for (let i = 0; i < g.n; i++) {
      k++;
      items.push({
        code: `C${k}`,
        name: `${g.name}${i + 1}`,
        value: 1e3 + k * 37 % 11 * 250,
        pct: (k % 7 - 3) * 1.1,
        group: g.key,
        groupName: g.name
      });
    }
  }
  return items;
}
function runMarketSelfTest() {
  const details = [];
  let ok = true;
  const check = (name, cond, msg) => {
    if (cond) details.push(`\u2713 ${name}\uFF1A${msg}`);
    else {
      ok = false;
      details.push(`\u2717 ${name}\uFF1A${msg}`);
    }
  };
  {
    const items = mkHeatItems();
    const rect = { x: 0, y: 0, w: 800, h: 600 };
    const rects = squarify(items, rect);
    let area = 0;
    for (const r of rects) area += r.w * r.h;
    const container = rect.w * rect.h;
    const err = Math.abs(area - container) / container;
    check("squarify \u9762\u79EF\u5B88\u6052", err < 0.01, `\u603B\u9762\u79EF ${area.toFixed(2)} / \u5BB9\u5668 ${container}\uFF0C\u76F8\u5BF9\u8BEF\u5DEE ${(err * 100).toFixed(4)}%`);
    check("squarify \u5355\u5143\u683C\u6570\u91CF", rects.length === items.length, `${rects.length} \u4E2A\u5355\u5143\u683C\uFF08\u8F93\u5165 ${items.length} \u4E2A\uFF09`);
    let maxOverlap = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const ov = overlapArea(rects[i], rects[j]);
        if (ov > maxOverlap) maxOverlap = ov;
      }
    }
    check("squarify \u65E0\u91CD\u53E0", maxOverlap < 1e-6, `\u6700\u5927\u91CD\u53E0\u9762\u79EF ${maxOverlap.toFixed(8)}`);
    let inside = true;
    for (const r of rects) {
      if (r.x < rect.x - 1e-6 || r.y < rect.y - 1e-6 || r.x + r.w > rect.x + rect.w + 1e-6 || r.y + r.h > rect.y + rect.h + 1e-6) {
        inside = false;
        break;
      }
    }
    check("squarify \u5168\u90E8\u843D\u5728\u5BB9\u5668\u5185", inside, "\u65E0\u8D8A\u754C\u5355\u5143\u683C");
    const degen = squarify(items, { x: 0, y: 0, w: 0, h: 0 });
    check(
      "squarify \u9000\u5316\u5BB9\u5668",
      degen.length === items.length && degen.every((d) => d.w === 0 && d.h === 0),
      "\u9000\u5316\u5BB9\u5668\u8FD4\u56DE\u96F6\u5C3A\u5BF8\u77E9\u5F62"
    );
    const portrait = { x: 10, y: 20, w: 300, h: 700 };
    const pRects = squarify(items, portrait);
    let pArea = 0;
    for (const r of pRects) pArea += r.w * r.h;
    const pErr = Math.abs(pArea - portrait.w * portrait.h) / (portrait.w * portrait.h);
    check("squarify \u7AD6\u5411\u5BB9\u5668\u9762\u79EF\u5B88\u6052", pErr < 0.01, `\u76F8\u5BF9\u8BEF\u5DEE ${(pErr * 100).toFixed(4)}%`);
    const one = squarify([items[0]], { x: 0, y: 0, w: 200, h: 100 });
    check(
      "squarify \u5355\u5355\u5143\u683C\u94FA\u6EE1\u5BB9\u5668",
      one.length === 1 && approx(one[0].w, 200, 1e-9) && approx(one[0].h, 100, 1e-9),
      `\u77E9\u5F62 ${one[0].w.toFixed(3)} \xD7 ${one[0].h.toFixed(3)}`
    );
  }
  {
    const flat = pctToRgb(0);
    check("pctToRgb(0) \u4E3A\u5E95\u8272", rgbClose(flat, [22, 22, 30]), `RGB(${flat.join(",")}) \u2248 \u5E95\u8272 (22,22,30)`);
    const up = pctToRgb(10);
    check("pctToRgb(10) \u4E3A\u9971\u548C\u7EA2", rgbClose(up, [242, 54, 69]), `RGB(${up.join(",")}) \u2248 (242,54,69)`);
    const down = pctToRgb(-10);
    check("pctToRgb(-10) \u4E3A\u9971\u548C\u7EFF", rgbClose(down, [8, 153, 129]), `RGB(${down.join(",")}) \u2248 (8,153,129)`);
    const nan = pctToRgb(NaN);
    check("pctToRgb(NaN) \u4E3A\u5E73\u76D8\u7070", rgbClose(nan, [156, 163, 175]), `RGB(${nan.join(",")}) = (156,163,175)`);
    const small = pctToRgb(0.5);
    check(
      "pctToRgb \u5C0F\u5E45\u4E0A\u6DA8\u504F\u6697",
      small[0] > 22 && small[0] < 242,
      `RGB(${small.join(",")}) \u4F4D\u4E8E\u5E95\u8272\u4E0E\u9971\u548C\u7EA2\u4E4B\u95F4`
    );
  }
  {
    const items = mkHeatItems();
    const groups = buildHeatGroups(items, "avg");
    check("buildHeatGroups \u5206\u7EC4\u6570\u91CF", groups.length === 3, `${groups.length} \u4E2A\u5206\u7EC4`);
    let weightOk = true;
    let avgOk = true;
    let sortedOk = true;
    for (const g of groups) {
      if (!approx(g.weight, g.total / g.items.length, 1e-9)) weightOk = false;
      const sumPct = g.items.reduce((s, it) => s + it.pct, 0);
      if (!approx(g.avgPct, sumPct / g.items.length, 1e-9)) avgOk = false;
    }
    for (let i = 1; i < groups.length; i++) {
      if (groups[i].weight > groups[i - 1].weight + 1e-9) sortedOk = false;
    }
    check("buildHeatGroups avg \u6743\u91CD = total/n", weightOk, "\u5404\u7EC4 weight \u4E0E total/n \u4E00\u81F4");
    check("buildHeatGroups \u7EC4\u5747\u6DA8\u8DCC\u5E45 = sumPct/n", avgOk, "\u5404\u7EC4 avgPct \u4E0E sumPct/n \u4E00\u81F4");
    check("buildHeatGroups \u6309 totalValue \u964D\u5E8F", sortedOk, "\u5206\u7EC4\u5DF2\u6309\u6743\u91CD\u964D\u5E8F\u6392\u5217");
    check(
      "applyGroupWeight \u6A21\u5F0F",
      approx(applyGroupWeight(100, 4, "raw"), 100) && approx(applyGroupWeight(100, 4, "avg"), 25) && approx(applyGroupWeight(100, 4, "sqrt"), 10) && approx(applyGroupWeight(100, 4, "logn"), Math.log(101)) && approx(applyGroupWeight(100, 4, "equal"), 1),
      "raw/avg/sqrt/logn/equal \u4E94\u79CD\u6A21\u5F0F\u53D6\u503C\u6B63\u786E"
    );
  }
  {
    const vals = [0.5, 1, 2, 3, 4, 5, 6, 8, 10, 304];
    check(
      "heatPercentile \u53D6 95% \u5206\u4F4D\u6570\uFF0C\u4E0D\u88AB\u6781\u7AEF\u503C\u62C9\u7206",
      approx(heatPercentile(vals, 0.95), 10) && approx(heatPercentile(vals, 0.5), 4),
      `p95=${heatPercentile(vals, 0.95)} p50=${heatPercentile(vals, 0.5)}`
    );
    check("heatPercentile \u7A7A\u6570\u7EC4\u8FD4\u56DE 0", heatPercentile([], 0.95) === 0, "\u7A7A\u6570\u7EC4 \u2192 0");
  }
  {
    const items = mkHeatItems();
    const groups = buildHeatGroups(items, "avg");
    const layout = layoutTreemap(groups, { x: 0, y: 0, w: 900, h: 700 });
    check("layoutTreemap \u7EC4\u5934\u6570\u91CF", layout.groups.length === groups.length, `${layout.groups.length} \u4E2A\u7EC4\u5934`);
    check("layoutTreemap \u5355\u5143\u683C\u6570\u91CF", layout.rects.length === items.length, `${layout.rects.length} \u4E2A\u5355\u5143\u683C`);
    let inside = true;
    for (const r of layout.rects) {
      if (r.x < -1e-6 || r.y < -1e-6 || r.x + r.w > 900 + 1e-6 || r.y + r.h > 700 + 1e-6) inside = false;
    }
    check("layoutTreemap \u5355\u5143\u683C\u672A\u8D8A\u754C", inside, "\u5168\u90E8\u5355\u5143\u683C\u843D\u5728\u753B\u5E03\u5185");
    const stops = heatLegendStops();
    check(
      "heatLegendStops 28 \u6BB5",
      stops.length === 28 && approx(stops[0], -3.4, 1e-9) && approx(stops[27], 3.4, 1e-9),
      `\u9996\u503C ${stops[0]} / \u672B\u503C ${stops[27]}`
    );
    const stats2 = heatStats(items);
    const upExpected = items.filter((i) => i.pct > 0).length;
    const downExpected = items.filter((i) => i.pct < 0).length;
    check(
      "heatStats \u6DA8\u8DCC\u5E73\u7EDF\u8BA1",
      stats2.total === items.length && stats2.up === upExpected && stats2.down === downExpected,
      `\u5171 ${stats2.total} / \u6DA8 ${stats2.up} / \u8DCC ${stats2.down} / \u5E73 ${stats2.flat}`
    );
  }
  {
    check(
      "rrgQuadrant \u9886\u5148",
      rrgQuadrant(110, 110) === "leading" && rrgQuadrant(100, 100) === "leading",
      "ratio>=100 \u4E14 mom>=100 \u2192 leading"
    );
    check(
      "rrgQuadrant \u8870\u9000",
      rrgQuadrant(110, 90) === "weakening" && rrgQuadrant(120, 99.9) === "weakening",
      "ratio>=100 \u4E14 mom<100 \u2192 weakening"
    );
    check(
      "rrgQuadrant \u6EDE\u540E",
      rrgQuadrant(90, 90) === "lagging" && rrgQuadrant(99.9, 0) === "lagging",
      "ratio<100 \u4E14 mom<100 \u2192 lagging"
    );
    check(
      "rrgQuadrant \u6539\u5584",
      rrgQuadrant(90, 110) === "improving" && rrgQuadrant(0, 100) === "improving",
      "ratio<100 \u4E14 mom>=100 \u2192 improving"
    );
    check(
      "RRG \u8C61\u9650\u6807\u7B7E\u4E0E\u914D\u8272",
      RRG_QUAD_LABEL.leading === "\u9886\u5148" && RRG_QUAD_LABEL.weakening === "\u8870\u9000" && RRG_QUAD_LABEL.lagging === "\u6EDE\u540E" && RRG_QUAD_LABEL.improving === "\u6539\u5584",
      "\u56DB\u4E2A\u8C61\u9650\u6807\u7B7E\u9F50\u5907"
    );
  }
  {
    const pts = [
      [0, 0],
      [10, 20],
      [30, 10],
      [40, 40],
      [60, 30]
    ];
    const smooth = catmullRom(pts);
    const same = (a, b) => approx(a[0], b[0], 1e-9) && approx(a[1], b[1], 1e-9);
    check(
      "catmullRom \u7AEF\u70B9\u4E0E\u8F93\u5165\u4E00\u81F4",
      smooth.length > 0 && same(smooth[0], pts[0]) && same(smooth[smooth.length - 1], pts[pts.length - 1]),
      `\u9996\u70B9 (${smooth[0][0].toFixed(6)},${smooth[0][1].toFixed(6)}) / \u672B\u70B9 (${smooth[smooth.length - 1][0].toFixed(6)},${smooth[smooth.length - 1][1].toFixed(6)})`
    );
    check(
      "catmullRom \u6BCF\u6BB5 9 \u70B9",
      smooth.length === (pts.length - 1) * 9,
      `${pts.length} \u4E2A\u8F93\u5165\u70B9 \u2192 ${smooth.length} \u4E2A\u5E73\u6ED1\u70B9\uFF08\u671F\u671B ${(pts.length - 1) * 9}\uFF09`
    );
    const single = catmullRom([[5, 7]]);
    check("catmullRom \u5355\u70B9", single.length === 1 && same(single[0], [5, 7]), "\u5355\u70B9\u8F93\u5165\u539F\u6837\u8FD4\u56DE");
  }
  {
    const mkSeries = (code, growth) => {
      const bars = mkBars(100, growth, 30);
      return {
        code,
        name: code,
        r: bars.map((_, i) => 100 + i * growth * 3),
        m: bars.map((_, i) => 100 + i * growth * 2),
        pct: bars.map((b) => b.pct),
        amt: bars.map((b) => b.amount),
        amplitude: bars.map((b) => (b.high - b.low) / b.close * 100)
      };
    };
    const series = [mkSeries("A", 0.02), mkSeries("B", 5e-3), mkSeries("C", -0.01)];
    const frames = 10;
    const perframe = rankFrames(series, frames, "composite");
    check(
      "rankFrames \u8F93\u51FA\u7EF4\u5EA6 [frames][series]",
      perframe.length === frames && perframe.every((row) => row.length === series.length),
      `${perframe.length} \u5E27 \xD7 ${perframe[0] ? perframe[0].length : 0} \u6807\u7684`
    );
    let rangeOk = true;
    for (const row of perframe) {
      for (const v of row) {
        if (!(v >= 1 && v <= 12)) rangeOk = false;
      }
    }
    check("rankFrames \u6743\u91CD\u843D\u5728 1..12", rangeOk, "\u6240\u6709\u9010\u5E27\u6743\u91CD\u5747\u4F4D\u4E8E [1,12]");
    const uniform = rankFrames(series, frames, "uniform");
    check(
      "rankFrames uniform \u6A21\u5F0F\u7B49\u6743",
      uniform.every((row) => row.every((v) => v === uniform[0][0])),
      `uniform \u6A21\u5F0F\u6743\u91CD\u6052\u4E3A ${uniform[0][0]}`
    );
  }
  {
    const mkSeries = (code, growth) => {
      const bars = mkBars(100, growth, 24);
      return {
        code,
        name: code,
        r: bars.map((_, i) => 100 + i * growth * 4),
        m: bars.map((_, i) => 100 + i * growth * 2),
        pct: bars.map((b) => b.pct),
        amt: bars.map((b) => b.amount),
        amplitude: bars.map((b) => (b.high - b.low) / b.close * 100)
      };
    };
    const series = [mkSeries("LEAD", 0.03), mkSeries("LAG", -0.02)];
    const model = computeRrg(series, "composite", 600, 400);
    check("computeRrg \u5E27\u6570", model.frames === 24, `${model.frames} \u5E27`);
    check("computeRrg \u8F68\u8FF9\u6570", model.trails.length === 2, `${model.trails.length} \u6761\u8F68\u8FF9`);
    check(
      "computeRrg \u9010\u5E27\u6743\u91CD\u7EF4\u5EA6",
      model.perframe.length === model.frames && model.perframe.every((r) => r.length === series.length),
      `${model.perframe.length} \xD7 ${model.perframe[0] ? model.perframe[0].length : 0}`
    );
    const lead = model.trails[0];
    const lastRaw = lead.raw[lead.raw.length - 1];
    const expectQuad = rrgQuadrant(series[0].r[series[0].r.length - 1], series[0].m[series[0].m.length - 1]);
    check(
      "computeRrg \u8C61\u9650\u4E0E\u5750\u6807\u4F4D\u7F6E\u4E00\u81F4",
      lead.quad === expectQuad && (expectQuad === "leading" ? lastRaw[0] > model.cx && lastRaw[1] < model.cy : true),
      `\u9886\u5148\u70B9\u5750\u6807 (${lastRaw[0].toFixed(1)},${lastRaw[1].toFixed(1)}) \u4F4D\u4E8E\u539F\u70B9 (${model.cx.toFixed(1)},${model.cy.toFixed(1)}) \u53F3\u4E0A`
    );
    check(
      "computeRrg \u5F52\u4E00\u5316\u534A\u5E45",
      model.g > 0 && model.o > 0,
      `g=${model.g.toFixed(4)} / o=${model.o.toFixed(4)}\uFF08\u5DF2\u542B 10% \u7559\u767D\uFF09`
    );
    check(
      "rrgFrameAt \u56DE\u653E\u5E27\u53F7",
      rrgFrameAt(model, 0) === 0 && rrgFrameAt(model, 1) === model.frames - 1 && rrgFrameAt(model, 0.5) === Math.round(0.5 * (model.frames - 1)),
      "m=0/0.5/1 \u5206\u522B\u5BF9\u5E94\u9996\u5E27 / \u4E2D\u5E27 / \u672B\u5E27"
    );
    check(
      "rrgFrameStepMs \u6B65\u8FDB\u516C\u5F0F",
      rrgFrameStepMs(0.5, 1) === 3e3 && rrgFrameStepMs(10, 1) === 1600 && rrgFrameStepMs(10, 2) === 800 && rrgFrameStepMs(1e3, 1) === 40,
      "\u6309 16000ms/frames/speed \u53CD\u63A8\uFF0Cclamp(40,3000)\uFF1B20\u5E271x=800ms\uFF08\u5DF2\u653E\u6162\u4E00\u500D\uFF09"
    );
    const segs = rrgTrailSegments(model, 0, model.frames - 1);
    check(
      "rrgTrailSegments \u5C3E\u8FF9\u5206\u6BB5",
      segs.length > 0 && segs.every((s) => s.alpha >= 0 && s.alpha <= 1 && s.width >= 0.5 && s.width <= 20) && segs.every((s, i) => i === 0 || s.alpha >= segs[i - 1].alpha),
      `${segs.length} \u6BB5\uFF0C\u900F\u660E\u5EA6 ${segs.map((s) => s.alpha.toFixed(3)).join("/")}`
    );
    check(
      "rrg \u6C14\u6CE1/\u5934\u90E8\u534A\u5F84\u8303\u56F4",
      approx(rrgBubbleRadius(12, 1), 12 * 0.55, 1e-9) && rrgBubbleRadius(1, 0) === 1.5 && rrgBubbleRadius(40, 1) === 12 && rrgHeadRadius(1) === 3 && approx(rrgHeadRadius(99), 16 * 0.8, 1e-9),
      "\u6C14\u6CE1\u534A\u5F84 clamp(w*(.35+.2H),1.5,12)\u3001\u5934\u90E8\u534A\u5F84 clamp(clamp(w,1,16)*.8,3,16)"
    );
    const lastFrame = model.frames - 1;
    const winShort = rrgTailWindow(model, 0, lastFrame, RRG_TRAIL_DAYS);
    const winAll = rrgTailWindow(model, 0, lastFrame, model.frames);
    const bubbleCount = winShort.rawEnd - winShort.rawStart;
    check(
      "rrgTailWindow \u6309\u5C3E\u8FF9\u5929\u6570\u88C1\u526A",
      bubbleCount >= 1 && bubbleCount <= RRG_TRAIL_DAYS + 1 && winShort.smoothStart > 0 && winShort.smoothEnd === Math.min(lastFrame * 9, model.trails[0].smooth.length - 1) && winAll.smoothStart === 0 && winAll.rawStart === 0,
      `${RRG_TRAIL_DAYS} \u5929\u7A97\u53E3\uFF1A\u6C14\u6CE1 ${bubbleCount} \u4E2A\u3001\u8F68\u8FF9\u8D77\u70B9 ${winShort.smoothStart}\uFF1B\u5168\u90E8\uFF1A\u8F68\u8FF9\u8D77\u70B9 ${winAll.smoothStart}`
    );
    const segsShort = rrgTrailSegments(model, 0, lastFrame, RRG_TRAIL_DAYS);
    const lastSeg = segsShort[segsShort.length - 1];
    check(
      "rrgTrailSegments \u88C1\u526A\u540E\u4E0D\u8D8A\u51FA\u7A97\u53E3",
      segsShort.length > 0 && segsShort.length <= 8 && segsShort.every((s) => s.points.length >= 1) && lastSeg.points[lastSeg.points.length - 1][0] === model.trails[0].smooth[winShort.smoothEnd][0] && lastSeg.points[lastSeg.points.length - 1][1] === model.trails[0].smooth[winShort.smoothEnd][1],
      `\u88C1\u526A\u540E ${segsShort.length} \u6BB5\uFF0C\u672B\u6BB5\u7EC8\u70B9 = \u7A97\u53E3\u7EC8\u70B9 (${winShort.smoothEnd})`
    );
    check(
      "rrgTrailSegments \u4E0D\u4F20 days \u65F6\u753B\u5B8C\u6574\u6761\u8F68\u8FF9",
      segs.length > 0 && segs[0].points[0][0] === model.trails[0].smooth[0][0],
      `\u9996\u6BB5\u8D77\u70B9 = \u8F68\u8FF9\u7B2C 0 \u70B9\uFF0C${segs.length} \u6BB5`
    );
    check(
      "rrgIntensity \u5F3A\u5EA6=\u5230(100,100)\u8DDD\u79BB",
      rrgIntensity(100, 100) === 0 && approx(rrgIntensity(110, 120), Math.hypot(10, 20), 1e-9),
      "\u57FA\u51C6\u70B9\u5F3A\u5EA6 0\uFF1B(110,120) \u5F3A\u5EA6 22.36"
    );
    const stats2 = computeRrgStats(model, series, lastFrame);
    const dwellSum = stats2[0].dwell.leading + stats2[0].dwell.improving + stats2[0].dwell.lagging + stats2[0].dwell.weakening;
    check(
      "computeRrgStats \u7EDF\u8BA1\u7EF4\u5EA6\u4E0E\u8C61\u9650\u505C\u7559",
      stats2.length === series.length && dwellSum === lastFrame + 1 && stats2[0].frame === lastFrame && stats2[0].weight >= 1 && stats2[0].weight <= 12,
      `${stats2.length} \u4E2A\u884C\u4E1A\uFF0C\u505C\u7559\u5408\u8BA1 ${dwellSum}/${lastFrame + 1} \u5E27\uFF0C\u6743\u91CD ${stats2[0].weight}`
    );
    check(
      "computeRrgStats \u8FB9\u754C\u5E27\u4E0D\u8D8A\u754C",
      computeRrgStats(model, series, -1)[0].frame === 0 && computeRrgStats(model, series, 99999)[0].frame === lastFrame && computeRrgStats(model, [], 0).length === 0,
      "frame=-1 \u2192 \u9996\u5E27\uFF1Bframe=99999 \u2192 \u672B\u5E27\uFF1B\u7A7A\u5E8F\u5217 \u2192 \u7A7A\u7ED3\u679C"
    );
    const matrix = buildQuadMatrix(series, lastFrame, 60, model.perframe);
    check(
      "buildQuadMatrix \u65F6\u95F4\u77E9\u9635\u7EF4\u5EA6\u4E0E\u5E27\u8986\u76D6",
      matrix.codes.length === series.length && matrix.cells.length === series.length && matrix.cells.every((row) => row.length === 60) && matrix.colFrames.length === 60 && matrix.colFrames[0][0] === 0 && matrix.colFrames[59][1] === lastFrame && matrix.cells.every((row) => row.every((c) => ANALYTICS_QUAD_ORDER.includes(c.quad))),
      `${matrix.cells.length} \u884C \xD7 60 \u5217\uFF0C\u5E27\u8303\u56F4 0..${matrix.colFrames[59][1]}`
    );
  }
  {
    const bench = mkBars(100, 0, 40);
    const strong = mkBars(100, 0.02, 40);
    const weak = mkBars(100, -0.01, 40);
    const rsStrong = computeRsFromPrices(strong, bench);
    const rsWeak = computeRsFromPrices(weak, bench);
    const lastStrong = rsStrong.r[rsStrong.r.length - 1];
    const lastWeak = rsWeak.r[rsWeak.r.length - 1];
    check(
      "computeRsFromPrices \u80A1\u7968\u5F3A\u4E8E\u57FA\u51C6 \u2192 RS > 100",
      isFinite(lastStrong) && lastStrong > 100,
      `\u5F3A\u4E8E\u57FA\u51C6\uFF1A\u672B\u503C RS-Ratio = ${lastStrong.toFixed(3)}\uFF08\u57FA\u51C6 100\uFF09`
    );
    check(
      "computeRsFromPrices \u80A1\u7968\u5F31\u4E8E\u57FA\u51C6 \u2192 RS < 100",
      isFinite(lastWeak) && lastWeak < 100,
      `\u5F31\u4E8E\u57FA\u51C6\uFF1A\u672B\u503C RS-Ratio = ${lastWeak.toFixed(3)}\uFF08\u57FA\u51C6 100\uFF09`
    );
    check(
      "computeRsFromPrices \u8F93\u51FA\u4E0E K \u7EBF\u5BF9\u9F50",
      rsStrong.r.length === strong.length && rsStrong.m.length === strong.length,
      `r/m \u5404 ${rsStrong.r.length} \u4E2A\u70B9\uFF0C\u4E0E\u8F93\u5165 K \u7EBF\u6839\u6570\u4E00\u81F4`
    );
    const lastMom = rsStrong.m[rsStrong.m.length - 1];
    check(
      "computeRsFromPrices \u52A8\u91CF\u57FA\u51C6\u4E3A 100",
      isFinite(lastMom) && lastMom > 100,
      `\u5F3A\u4E8E\u57FA\u51C6\uFF1A\u672B\u503C RS-Momentum = ${lastMom.toFixed(3)}\uFF08>100 \u8868\u793A\u76F8\u5BF9\u52A8\u91CF\u4E3A\u6B63\uFF09`
    );
  }
  {
    const mk = (base, rAmp2, mPeak) => {
      const r = [];
      const m = [];
      for (let i = 0; i < 40; i++) {
        r.push(100 + rAmp2 * Math.sin(i / 4));
        m.push(100 + (i === 20 ? mPeak : 2 * Math.cos(i / 3)));
      }
      return { code: `C${base}`, name: `\u6807\u7684${base}`, r, m };
    };
    const raw = [mk(1, 25, 350), mk(2, -18, 320), mk(3, 12, 300)];
    const snapshot = JSON.stringify(raw);
    const aligned = alignRrgAxes(raw);
    const allR = aligned.flatMap((s) => s.r);
    const allM = aligned.flatMap((s) => s.m);
    const rAmp = Math.max(...allR.map((v) => Math.abs(v - 100)));
    const mAmp = Math.max(...allM.map((v) => Math.abs(v - 100)));
    check(
      "alignRrgAxes \u4E24\u8F74\u534A\u5E45\u6536\u655B\u5230\u540C\u4E00\u91CF\u7EA7",
      rAmp > 0 && mAmp > 0 && Math.max(rAmp, mAmp) / Math.min(rAmp, mAmp) < 1.5,
      `RS \u534A\u5E45 ${rAmp.toFixed(2)} / M \u534A\u5E45 ${mAmp.toFixed(2)}\uFF08\u5BF9\u9F50\u524D\u7EA6 25 vs 350\uFF09`
    );
    check(
      "alignRrgAxes \u8F93\u51FA\u4EE5 100 \u4E3A\u4E2D\u5FC3\u4E14\u843D\u5728\u622A\u5C3E\u533A\u95F4\u5185",
      allR.every((v) => v >= 100 - 3 * 3 - 1e-9 && v <= 100 + 3 * 3 + 1e-9) && allM.every((v) => v >= 100 - 3 * 3 - 1e-9 && v <= 100 + 3 * 3 + 1e-9),
      `RS \u2208 [${Math.min(...allR).toFixed(2)}, ${Math.max(...allR).toFixed(2)}]\uFF0CM \u2208 [${Math.min(...allM).toFixed(2)}, ${Math.max(...allM).toFixed(2)}]`
    );
    check(
      "alignRrgAxes \u4E0D\u4FEE\u6539\u5165\u53C2",
      JSON.stringify(raw) === snapshot,
      "\u539F\u59CB\u5E8F\u5217\u4FDD\u6301\u4E0D\u53D8\uFF08\u8FD4\u56DE\u65B0\u5BF9\u8C61\uFF09"
    );
    check(
      "alignRrgAxes \u4FDD\u6301\u76F8\u5BF9\u5F3A\u5F31\u6392\u5E8F",
      (() => {
        const last = (list) => list.map((s) => s.r[s.r.length - 1]);
        const a = last(raw);
        const b = last(aligned);
        for (let i = 0; i < a.length; i++) {
          for (let j = i + 1; j < a.length; j++) {
            if (Math.sign(a[i] - a[j]) !== Math.sign(b[i] - b[j])) return false;
          }
        }
        return true;
      })(),
      "\u5BF9\u9F50\u662F\u7EBF\u6027\u53D8\u6362 + \u622A\u5C3E\uFF0C\u672B\u5E27 RS \u76F8\u5BF9\u6B21\u5E8F\u4E0D\u53D8"
    );
  }
  {
    const styles = [
      { code: "BIG", name: "\u5927\u76D8", bars: mkBars(100, 0.02, 30) },
      { code: "MID", name: "\u4E2D\u76D8", bars: mkBars(100, 0.01, 30) },
      { code: "SML", name: "\u5C0F\u76D8", bars: mkBars(100, -0.01, 30) }
    ];
    const bench = mkBars(100, 5e-3, 30);
    const ms = computeMarketStyle(styles, bench);
    check("computeMarketStyle \u98CE\u683C\u6570\u91CF", ms.styles.length === 3, `${ms.styles.length} \u4E2A\u98CE\u683C`);
    check(
      "computeMarketStyle RS \u5E8F\u5217\u957F\u5EA6",
      ms.styles.every((s) => s.rs.length === 30 && s.mom.length === 30),
      "\u6BCF\u4E2A\u98CE\u683C\u7684 rs/mom \u4E0E\u8F93\u5165 K \u7EBF\u7B49\u957F"
    );
    check(
      "computeMarketStyle \u8C61\u9650\u5408\u6CD5",
      ms.styles.every((s) => s.quad in RRG_QUAD_LABEL),
      `\u8C61\u9650\u5206\u5E03\uFF1A${ms.styles.map((s) => `${s.name}=${s.quad}`).join("\uFF0C")}`
    );
    check("computeMarketStyle \u57FA\u51C6\u66F2\u7EBF", ms.benchmark.length === 30, `\u7B49\u6743\u7EC4\u5408\u66F2\u7EBF ${ms.benchmark.length} \u4E2A\u70B9`);
    const big = ms.styles.find((s) => s.code === "BIG");
    const sml = ms.styles.find((s) => s.code === "SML");
    check(
      "computeMarketStyle \u5F3A\u5F31\u98CE\u683C RS \u65B9\u5411\u6B63\u786E",
      !!big && !!sml && big.rs[big.rs.length - 1] > 100 && sml.rs[sml.rs.length - 1] < 100,
      `\u5927\u76D8 RS=${big ? big.rs[big.rs.length - 1].toFixed(2) : "NA"} / \u5C0F\u76D8 RS=${sml ? sml.rs[sml.rs.length - 1].toFixed(2) : "NA"}`
    );
    const empty = computeMarketStyle([], bench);
    check("computeMarketStyle \u7A7A\u8F93\u5165", empty.styles.length === 0 && empty.benchmark.length === 0, "\u7A7A\u8F93\u5165\u8FD4\u56DE\u7A7A\u7ED3\u679C");
    check(
      "computeMarketStyle \u65F6\u95F4\u8F74\u4E0E RS \u9010\u70B9\u5BF9\u9F50",
      ms.styles.every(
        (s) => s.t.length === s.rs.length && s.t.length === s.mom.length && s.t.every((v, i) => i === 0 || v > s.t[i - 1])
      ),
      ms.styles.map((s) => `${s.name}: ${s.t.length} \u4E2A\u65F6\u95F4\u70B9`).join("\uFF0C")
    );
    check(
      "computeMarketStyle \u65F6\u95F4\u8F74\u53D6\u81EA\u5404\u81EA\u7684 K \u7EBF",
      ms.styles.every((s) => {
        const src = styles.find((x) => x.code === s.code);
        return !!src && s.t.length === src.bars.length && s.t[0] === src.bars[0].t && s.t[s.t.length - 1] === src.bars[src.bars.length - 1].t;
      }),
      "\u9996\u5C3E\u65F6\u95F4\u6233\u4E0E\u8F93\u5165 K \u7EBF\u4E00\u81F4"
    );
    const moms = ms.styles.flatMap((s) => s.mom).filter((v) => isFinite(v));
    check(
      "\u5E02\u573A\u98CE\u683C\uFF1A\u52A8\u91CF\u843D\u5728\u76F8\u5BF9\u8F6E\u52A8\u9875\u540C\u4E00\u5957\u8F74\uFF0891~109\uFF09",
      moms.length > 0 && moms.every((v) => v >= 91 && v <= 109),
      `\u52A8\u91CF\u533A\u95F4 ${Math.min(...moms).toFixed(2)} ~ ${Math.max(...moms).toFixed(2)}`
    );
    const five = [0, 1, 2, 3, 4].map((i) => styleColor({}, i));
    check(
      "\u5E02\u573A\u98CE\u683C\uFF1A\u4E94\u6761\u98CE\u683C\u7684\u56FE\u4F8B\u8272\u5757\u989C\u8272\u4E92\u4E0D\u76F8\u540C\uFF08\u4E0D\u662F\u5168\u84DD\uFF09",
      new Set(five).size === five.length,
      five.join(" ")
    );
    check(
      "\u5E02\u573A\u98CE\u683C\uFF1A\u8C03\u8272\u677F\u957F\u5EA6\u591F\u7528\u4E14\u6309\u987A\u5E8F\u8F6E\u8F6C",
      STYLE_COLORS.length >= 5 && styleColor({}, 5) === STYLE_COLORS[0] && styleColor({}, 1) === STYLE_COLORS[1],
      `${STYLE_COLORS.length} \u8272\uFF0C\u7B2C 6 \u6761\u56DE\u5230\u7B2C 1 \u8272`
    );
    check(
      "\u5E02\u573A\u98CE\u683C\uFF1A\u63A5\u53E3\u6307\u5B9A color \u65F6\u56FE\u4F8B\u4E0E\u66F2\u7EBF\u7528\u540C\u4E00\u4E2A\u989C\u8272",
      styleColor({ color: "#123456" }, 0) === "#123456" && styleColor({ color: "#123456" }, 3) === "#123456",
      "styleColor \u662F\u552F\u4E00\u53D6\u8272\u5165\u53E3 \u2192 \u4E24\u8FB9\u5FC5\u7136\u4E00\u81F4"
    );
  }
  {
    const mk = (code, pct, flow, amount = 1e10, up = 8, down = 2) => ({
      secid: `90.${code}`,
      code,
      name: code,
      type: "industry",
      pct,
      price: 0,
      change: 0,
      amount,
      upCount: up,
      downCount: down,
      leaderName: "",
      leaderPct: 0,
      mainNetInflow: flow
    });
    const boards = [
      mk("A", 2, 1e8),
      mk("B", -2, 1e8),
      mk("C", 2, -1e8),
      mk("D", -2, -1e8),
      mk("E", 1, null)
    ];
    const fm = computeFlowMetrics(boards);
    check(
      "computeFlowMetrics \u56DB\u8C61\u9650\u5206\u7C7B\u6B63\u786E",
      fm[0].quadrant === "strongIn" && fm[1].quadrant === "weakIn" && fm[2].quadrant === "strongOut" && fm[3].quadrant === "weakOut" && fm[4].quadrant === null,
      `${fm.slice(0, 4).map((m) => m.quadrant).join("/")}\uFF1B\u7F3A\u8D44\u91D1 \u2192 null`
    );
    check(
      "computeFlowMetrics \u51C0\u6D41\u5165\u7387\u4E0E\u5E7F\u5EA6",
      approx(fm[0].netRate ?? 0, 1, 1e-9) && approx(fm[0].breadth, 0.8, 1e-9) && fm[4].netRate === null,
      "1e8 / 1e10 = 1%\uFF1B\u5E7F\u5EA6 8/(8+2) = 0.8\uFF1B\u7F3A\u8D44\u91D1\u4E0D\u5192\u5145 0"
    );
    const hot = marketTemperature(computeFlowMetrics([
      mk("A", 2, 1e8),
      mk("B", 1, 2e8),
      mk("C", 3, 1e8)
    ]));
    const cold = marketTemperature(computeFlowMetrics([
      mk("X", 2, -1e8),
      mk("Y", 1, -2e8),
      mk("Z", -1, -1e8),
      mk("W", -2, -3e8)
    ]));
    const empty = marketTemperature([]);
    check(
      "marketTemperature \u51B7\u70ED\u4E24\u7AEF\u4E0E\u7A7A\u6570\u636E",
      hot.inflowCount === 3 && hot.label === "RISK ON" && cold.inflowCount === 0 && cold.label === "RISK OFF" && empty.label === "QUIET",
      `\u70ED ${hot.score}/${hot.label}\uFF1B\u51B7 ${cold.score}/${cold.label}\uFF1B\u7A7A ${empty.score}/${empty.label}`
    );
    const div = findDivergences(fm, 2);
    check(
      "findDivergences \u53EA\u53D6\u6709\u8D44\u91D1\u6570\u636E\u4E14\u6309\u80CC\u79BB\u5206\u964D\u5E8F",
      div.length === 2 && div.every((m) => m.netRate !== null) && div[0].divergence >= div[1].divergence,
      `\u524D 2 \u9879\u80CC\u79BB\u5206 ${div.map((m) => m.divergence.toFixed(2)).join("/")}\uFF0C\u7F3A\u8D44\u91D1\u7684 E \u88AB\u6392\u9664`
    );
    const mkPoints = (sig) => Array.from({ length: 20 }, (_, i) => ({ t: 17e11 + i * 864e5, main: sig * 1e3 }));
    const pos = flowAlignment(mkPoints(1));
    const neg = flowAlignment(mkPoints(-1));
    const mixed = flowAlignment([
      ...mkPoints(1).slice(0, 19),
      { t: 17e11 + 19 * 864e5, main: -1e3 }
    ]);
    const short = flowAlignment(mkPoints(1).slice(0, 10));
    check(
      "flowAlignment \u4E09\u5468\u671F\u540C\u5411\u5224\u5B9A",
      pos.aligned && pos.direction === 1 && neg.aligned && neg.direction === -1 && !mixed.aligned && mixed.direction === 0 && !short.aligned,
      `\u5168\u6B63=${pos.direction} \u5168\u8D1F=${neg.direction} \u672B\u65E5\u53CD\u8F6C=${mixed.direction} \u4EC510\u65E5=${short.direction}`
    );
    check(
      "flowAlignment \u7A97\u53E3\u5408\u8BA1\u4E0E\u7A7A\u5E8F\u5217",
      pos.d1.sum === 1e3 && pos.d5.sum === 5e3 && pos.d20.sum === 2e4 && !flowAlignment([]).aligned && flowAlignment([]).d20.sign === 0,
      `1/5/20 \u65E5\u5408\u8BA1 ${pos.d1.sum}/${pos.d5.sum}/${pos.d20.sum}\uFF1B\u7A7A\u5E8F\u5217\u4E0D\u8BEF\u5224\u4E3A\u6301\u7EED`
    );
  }
  return { ok, details };
}
export {
  runMarketSelfTest
};
