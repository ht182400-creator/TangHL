// src/chart/scales.ts
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
function isValidBar(b) {
  if (!b) return false;
  const c = Number(b.close);
  return Number.isFinite(c) && c > 0;
}
function priceRange(bars, i0, i1) {
  let lo = Infinity;
  let hi = -Infinity;
  let n = 0;
  const start = Math.max(0, Math.floor(i0));
  const end = Math.min(bars.length - 1, Math.floor(i1));
  for (let i = start; i <= end; i++) {
    const b = bars[i];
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
function makeGeomFrom(rect, bars, i0, i1, lo, hi) {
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
    bars,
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
      return clamp(a + Math.floor((xx - x) / bw), a, b - 1);
    }
  };
}
function makeGeom(rect, bars, i0, i1) {
  const [a, b] = clampRange(bars.length, i0, i1);
  const { lo, hi } = priceRange(bars, a, b);
  return makeGeomFrom(rect, bars, a, b, lo, hi);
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
  const bars = geom.bars;
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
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
  const tick = Math.max(1, Math.floor(bodyWidth(geom.bw) / 2));
  ctx.fillStyle = color;
  ctx.fillRect(cx, yH, 1, Math.max(1, yL - yH));
  ctx.fillRect(cx - tick, Math.round(geom.yOf(b.open)), tick, 1);
  ctx.fillRect(cx, Math.round(geom.yOf(b.close)), tick, 1);
}
function drawAreaChart(ctx, geom, theme) {
  const bars = geom.bars;
  const pts = [];
  let last = null;
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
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
  const bars = geom.bars;
  const bodyW = bodyWidth(geom.bw);
  const base = geom.yOf(0);
  for (let i = geom.i0; i < geom.i1; i++) {
    const b = bars[i];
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

// src/chart/drawing.ts
var DEFAULT_COLOR = "#5F92FF";
var DEFAULT_WIDTH = 1.5;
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
      x: num(o.x),
      y: num(o.y)
    };
    if (o.x2 != null) d.x2 = num(o.x2);
    if (o.y2 != null) d.y2 = num(o.y2);
    if (typeof o.color === "string") d.color = o.color;
    if (o.width != null) d.width = num(o.width);
    if (typeof o.text === "string") d.text = o.text;
    if (o.rotation != null) d.rotation = num(o.rotation);
    if (Array.isArray(o.points)) {
      const pts = [];
      for (const p of o.points) {
        if (Array.isArray(p) && p.length >= 2) {
          pts.push([num(p[0]), num(p[1])]);
        }
      }
      d.points = pts;
    }
    out.push(d);
  }
  return out;
}
function num(v) {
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

// src/chart/stage.ts
var pxAlign = {
  px: (e, t) => t > 0 ? Math.round(e * t) / t : Math.round(e),
  ln: (e, t) => t > 0 ? (Math.round(e * t - 0.5) + 0.5) / t : e + 0.5,
  hair: (t) => t > 0 ? 1 / t : 1
};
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
  function frame() {
    raf = requestAnimationFrame(frame);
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
        raf = requestAnimationFrame(frame);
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

// src/chart/chart.ts
var AXIS_W = 56;
var AXIS_H = 18;
var SUB_TITLE_H = 14;
var DEFAULT_BARS = 120;
var MIN_BARS = 5;
var LONG_PRESS_MS = 500;
var MOVE_TOL = 3;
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
  const subs = [];
  spec.subPanes.forEach((p, i) => {
    const ph = Math.max(0, subHeights[i] ?? 0);
    if (ph <= 0) return;
    const th = ph >= 30 ? SUB_TITLE_H : Math.max(8, Math.floor(ph * 0.4));
    subs.push({
      spec: p,
      rect: { x: 0, y, w: contentW, h: Math.max(0, ph - th) },
      height: ph,
      titleH: th
    });
    y += ph;
  });
  return { main, vol, subs, contentH };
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
  let range = { i0: 0, i1: 0 };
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
    return makeGeom(layout.main, spec.bars, range.i0, range.i1);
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
    range = { i0: a, i1: b };
    stage.invalidate();
  }
  function render(ctx, w, h) {
    const theme = themeOf(spec.theme);
    const scale = stage.scale;
    const layout = computeLayout(w, h, spec);
    const geom = makeGeom(layout.main, spec.bars, range.i0, range.i1);
    const bars = spec.bars;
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
            const r = seriesRange(sub.spec.series, range.i0, range.i1);
            const sg = makeGeomFrom(sub.rect, bars, range.i0, range.i1, r.lo, r.hi);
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
      for (let i = range.i0; i < range.i1; i++) {
        const b = bars[i];
        if (b && Number.isFinite(b.volume) && b.volume > maxV) maxV = b.volume;
      }
      const vg = makeGeomFrom(
        layout.vol,
        bars,
        range.i0,
        range.i1,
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
      const r = seriesRange(slot.spec.series, range.i0, range.i1);
      const sg = makeGeomFrom(
        slot.rect,
        bars,
        range.i0,
        range.i1,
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
      const b = bars[i];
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
        for (let i = range.i1 - 1; i >= range.i0; i--) {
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
      const pct = Number.isFinite(b.pct) ? b.pct : 0;
      const txt = `\u5F00 ${b.open.toFixed(2)}  \u9AD8 ${b.high.toFixed(2)}  \u4F4E ${b.low.toFixed(2)}  \u6536 ${b.close.toFixed(2)}  \u91CF ${fmtVol(b.volume)}  ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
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
    const next = clamp(Math.round(newCount), MIN_BARS, Math.max(MIN_BARS, n));
    const rel = clamp((px - geom.x) / geom.w, 0, 1);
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
            count: range.i1 - range.i0
          };
          drag = null;
          return;
        }
        drag = { x: e.x, y: e.y, i0: range.i0, i1: range.i1, moved: false };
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
    if (!destroyed) render(ctx, w, h);
  });
  stage.onResize(() => {
    if (userAdjusted || destroyed) return;
    const n = spec.bars.length;
    if (!n) return;
    const count = defaultCount(n);
    range = { i0: Math.max(0, n - count), i1: n };
  });
  const handle = {
    setData(bars) {
      const prevLen = spec.bars.length;
      const prevCount = range.i1 - range.i0;
      const wasAtEnd = range.i1 >= prevLen;
      spec.bars = bars || [];
      const n = spec.bars.length;
      if (wasAtEnd) {
        const count = Math.max(1, prevCount || defaultCount(n));
        range = { i0: Math.max(0, n - count), i1: n };
      } else {
        range = { i0: Math.min(range.i0, n), i1: Math.min(range.i1, n) };
        if (range.i1 <= range.i0) range = { i0: Math.max(0, n - 1), i1: n };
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
      return { i0: range.i0, i1: range.i1 };
    },
    resetRange() {
      const n = spec.bars.length;
      const count = defaultCount(n);
      userAdjusted = false;
      range = { i0: Math.max(0, n - count), i1: n };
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

// src/core/api.ts
var BASE = "/api";
var authToken = null;
function setAuthToken(token) {
  authToken = token ? String(token) : null;
}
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
function qs(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === void 0 || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
var cache = /* @__PURE__ */ new Map();
var CACHE_TTL = 8e3;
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
function generateTscript(prompt, kind = "indicator") {
  return request("/agent/tscript", { method: "POST", body: JSON.stringify({ prompt, kind }) });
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
var api = {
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

// src/core/tierDefaults.ts
var FREE_INDICATORS = [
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
var FREE_FEATURES = ["home", "quotes", "kline", "dragon", "watchlist"];

// src/core/store.ts
var KEY = "tanghulu.state.v1";
var DEFAULT_QUOTE_COLUMNS = {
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
var defaultSettings = () => ({
  theme: "dark",
  candleStyle: "hollow",
  klt: 101,
  fqt: 1,
  showVolume: true,
  showGrid: true,
  defaultIndicators: ["ma"],
  agentUsage: { month: "", count: 0 }
});
var initialState = () => ({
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
var Store = class {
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
var store = new Store();

// src/chart/intraday.ts
function intradayAvg(bars) {
  let cumAmt = 0;
  let cumVol = 0;
  return bars.map((b) => {
    const vol = Number(b.volume);
    const amt = Number(b.amount);
    if (!Number.isFinite(vol) || vol <= 0 || !Number.isFinite(amt) || amt <= 0) return null;
    cumVol += vol * 100;
    cumAmt += amt;
    return cumVol > 0 ? cumAmt / cumVol : null;
  });
}
function intradayBounds(bars, base) {
  let hi = base;
  let lo = base;
  for (const b of bars) {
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

// src/chart/selftest.ts
function makeStubCtx() {
  const calls = { fillRect: 0, stroke: 0, fill: 0, fillText: 0 };
  const ctx = {
    calls,
    canvas: { width: 800, height: 600 },
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    font: "10px sans-serif",
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "top",
    lineCap: "butt",
    lineJoin: "miter",
    setTransform() {
    },
    resetTransform() {
    },
    save() {
    },
    restore() {
    },
    translate() {
    },
    scale() {
    },
    rotate() {
    },
    beginPath() {
    },
    closePath() {
    },
    moveTo() {
    },
    lineTo() {
    },
    quadraticCurveTo() {
    },
    bezierCurveTo() {
    },
    arc() {
    },
    ellipse() {
    },
    rect() {
    },
    clip() {
    },
    fillRect() {
      calls.fillRect++;
    },
    strokeRect() {
    },
    clearRect() {
    },
    fill() {
      calls.fill++;
    },
    stroke() {
      calls.stroke++;
    },
    fillText() {
      calls.fillText++;
    },
    strokeText() {
    },
    measureText(t) {
      return { width: String(t).length * 6 };
    },
    createLinearGradient() {
      return { addColorStop() {
      } };
    },
    setLineDash() {
    },
    getLineDash() {
      return [];
    },
    drawImage() {
    }
  };
  return ctx;
}
function makeBars(n) {
  const out = [];
  const base = Date.UTC(2024, 0, 2, 1, 30);
  let price = 10;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = open + (Math.sin(i / 3) * 0.6 + (i % 5 === 0 ? 0.35 : -0.12));
    const high = Math.max(open, close) + 0.22;
    const low = Math.min(open, close) - 0.19;
    out.push({
      t: base + i * 864e5,
      open,
      high,
      low,
      close,
      volume: 1e3 + i * 37,
      amount: (1e3 + i * 37) * close,
      pct: (close - open) / open * 100,
      turnover: 1.2
    });
    price = close;
  }
  return out;
}
function runChartSelfTest() {
  const details = [];
  let ok = true;
  const check = (name, cond, extra) => {
    if (cond) {
      details.push(`PASS  ${name}`);
    } else {
      ok = false;
      details.push(`FAIL  ${name}${extra ? ` \u2014 ${extra}` : ""}`);
    }
  };
  const bars = makeBars(60);
  {
    const sample = [
      { t: 1, open: 10, high: 12, low: 10, close: 11, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 2, open: 11, high: 13, low: 9.5, close: 12, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 3, open: 12, high: 11.5, low: 11, close: 11.2, volume: 1, amount: 1, pct: 0, turnover: 0 }
    ];
    const r = priceRange(sample, 0, 3);
    const rawLo = 9.5;
    const rawHi = 13;
    const pad = (rawHi - rawLo) * 0.06;
    check(
      "priceRange: lo = min(low) - padding",
      Math.abs(r.lo - (rawLo - pad)) < 1e-9,
      `\u671F\u671B ${rawLo - pad}\uFF0C\u5B9E\u9645 ${r.lo}`
    );
    check(
      "priceRange: hi = max(high) + padding",
      Math.abs(r.hi - (rawHi + pad)) < 1e-9,
      `\u671F\u671B ${rawHi + pad}\uFF0C\u5B9E\u9645 ${r.hi}`
    );
    const oob = priceRange(sample, -5, 99);
    check(
      "priceRange: \u8D8A\u754C\u533A\u95F4\u4ECD\u8FD4\u56DE\u5408\u6CD5\u503C",
      Number.isFinite(oob.lo) && Number.isFinite(oob.hi) && oob.hi > oob.lo,
      JSON.stringify(oob)
    );
    const empty = priceRange([], 0, 10);
    check(
      "priceRange: \u7A7A\u6570\u636E\u515C\u5E95",
      Number.isFinite(empty.lo) && Number.isFinite(empty.hi) && empty.hi > empty.lo,
      JSON.stringify(empty)
    );
  }
  {
    const withZeros = [
      { t: 1, open: 10, high: 12, low: 10, close: 11, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 2, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 3, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 4, open: 11, high: 13, low: 9.5, close: 12, volume: 1, amount: 1, pct: 0, turnover: 0 }
    ];
    const r = priceRange(withZeros, 0, 4);
    check(
      "priceRange: \u5360\u4F4D\u884C\uFF08\u6536\u76D8\u4EF7 0\uFF09\u4E0D\u5F97\u628A\u4EF7\u683C\u4E0B\u754C\u62C9\u5230 0",
      r.lo > 0,
      `lo=${r.lo.toFixed(4)} hi=${r.hi.toFixed(4)}`
    );
    check(
      "isValidBar: \u6536\u76D8\u4EF7\u975E\u6B63 / \u975E\u6709\u9650\u7684\u884C\u5224\u4E3A\u65E0\u6548",
      !isValidBar(withZeros[1]) && isValidBar(withZeros[0]) && !isValidBar(null),
      "\u96F6\u4EF7\u884C\u65E0\u6548\u3001\u6B63\u5E38\u884C\u6709\u6548"
    );
    const geomAll = makeGeom({ x: 0, y: 0, w: 400, h: 200 }, withZeros, 0, 4);
    const ctxAll = makeStubCtx();
    drawCandles(ctxAll, geomAll, "hollow", DARK_THEME);
    const ctxOnly = makeStubCtx();
    drawCandles(
      ctxOnly,
      makeGeom({ x: 0, y: 0, w: 400, h: 200 }, [withZeros[0], withZeros[3]], 0, 2),
      "hollow",
      DARK_THEME
    );
    check(
      "drawCandles: \u5360\u4F4D\u884C\u4E0D\u7ED8\u5236\uFF08\u53EA\u753B\u6709\u6548 K \u7EBF\uFF09",
      ctxAll.calls.fillRect === ctxOnly.calls.fillRect && ctxOnly.calls.fillRect > 0,
      `\u542B\u5360\u4F4D\u884C ${ctxAll.calls.fillRect} \u6B21 == \u4EC5\u6709\u6548\u884C ${ctxOnly.calls.fillRect} \u6B21`
    );
  }
  {
    const rect = { x: 10, y: 20, w: 600, h: 300 };
    const geom = makeGeom(rect, bars, 5, 45);
    check(
      "geom: bw = w / (i1 - i0)",
      Math.abs(geom.bw - 600 / 40) < 1e-9,
      `\u5B9E\u9645 ${geom.bw}`
    );
    let idxOk = true;
    for (let i = geom.i0; i < geom.i1; i++) {
      if (geom.idxOf(geom.xOf(i)) !== i) {
        idxOk = false;
        break;
      }
    }
    check("geom: idxOf(xOf(i)) === i", idxOk);
    let priceOk = true;
    for (const p of [9.5, 10.25, 11.75, 13]) {
      if (Math.abs(geom.priceOf(geom.yOf(p)) - p) > 1e-9) {
        priceOk = false;
        break;
      }
    }
    check("geom: priceOf(yOf(p)) === p", priceOk);
    let xOk = true;
    for (let i = geom.i0; i < geom.i1; i++) {
      const expect = rect.x + (i - geom.i0 + 0.5) * geom.bw;
      if (Math.abs(geom.xOf(i) - expect) > 1e-9) {
        xOk = false;
        break;
      }
    }
    check("geom: xOf(i) = x + (i - i0 + 0.5) * bw", xOk);
    check(
      "geom: idxOf \u8D8A\u754C\u5939\u7D27",
      geom.idxOf(-9999) === geom.i0 && geom.idxOf(999999) === geom.i1 - 1,
      `${geom.idxOf(-9999)} / ${geom.idxOf(999999)}`
    );
    const yTop = geom.yOf(geom.hi);
    const yBottom = geom.yOf(geom.lo);
    check(
      "geom: \u4EF7\u683C\u8D8A\u9AD8\u7EB5\u5750\u6807\u8D8A\u5C0F",
      yTop < yBottom && Math.abs(yTop - geom.y) < 1e-9,
      `${yTop} / ${yBottom}`
    );
  }
  {
    const cases = [
      [10, 7],
      [3, 2],
      [1, 1],
      [0.5, 1],
      [20, 14],
      [2, 1]
    ];
    let okw = true;
    for (const [bw, expect] of cases) {
      const got = bodyWidth(bw);
      const formula = Math.max(1, Math.floor(bw - Math.max(1, bw * 0.3)));
      if (got !== expect || got !== formula) {
        okw = false;
        details.push(`      bodyWidth(${bw}) = ${got}\uFF0C\u671F\u671B ${expect}`);
      }
    }
    check("candles: bodyW = max(1, floor(bw - max(1, bw*0.3)))", okw);
  }
  {
    const rect = { x: 0, y: 0, w: 800, h: 360 };
    const geom = makeGeom(rect, bars, 0, bars.length);
    const styles = ["hollow", "ohlc", "area", "hidden"];
    let renderOk = true;
    let hiddenCalls = 0;
    for (const st of styles) {
      const ctx = makeStubCtx();
      try {
        drawCandles(ctx, geom, st, DARK_THEME, { bg: DARK_THEME.canvasBg });
      } catch (err) {
        renderOk = false;
        details.push(`      \u6837\u5F0F ${st} \u629B\u5F02\u5E38\uFF1A${err.message}`);
      }
      if (st === "hidden") {
        hiddenCalls = ctx.calls.fillRect;
      }
      const vctx = makeStubCtx();
      try {
        drawVolume(vctx, geom, DARK_THEME);
      } catch (err) {
        renderOk = false;
        details.push(`      \u6210\u4EA4\u91CF\u7ED8\u5236\u629B\u5F02\u5E38\uFF1A${err.message}`);
      }
    }
    check("candles: \u56DB\u79CD\u6837\u5F0F\u6E32\u67D3\u5747\u4E0D\u629B\u5F02\u5E38", renderOk);
    check(
      "candles: hidden \u6837\u5F0F\u4E0D\u7ED8\u5236\u4EFB\u4F55\u8721\u70DB",
      hiddenCalls === 0,
      `fillRect \u6B21\u6570 = ${hiddenCalls}`
    );
    const upBar = {
      t: 1,
      open: 10,
      high: 12,
      low: 9.8,
      close: 11.5,
      volume: 100,
      amount: 100,
      pct: 15,
      turnover: 1
    };
    const downBar = {
      t: 2,
      open: 11.5,
      high: 11.6,
      low: 10,
      close: 10.2,
      volume: 100,
      amount: 100,
      pct: -11,
      turnover: 1
    };
    const single = makeGeom({ x: 0, y: 0, w: 200, h: 200 }, [upBar], 0, 1);
    const upCtx = makeStubCtx();
    drawCandles(upCtx, single, "hollow", DARK_THEME, { bg: DARK_THEME.canvasBg });
    const singleDown = makeGeom({ x: 0, y: 0, w: 200, h: 200 }, [downBar], 0, 1);
    const downCtx = makeStubCtx();
    drawCandles(downCtx, singleDown, "hollow", DARK_THEME, { bg: DARK_THEME.canvasBg });
    check(
      "candles: \u9633\u7EBF\u638F\u7A7A\u6BD4\u9634\u7EBF\u591A\u4E00\u6B21\u586B\u5145",
      upCtx.calls.fillRect === downCtx.calls.fillRect + 1,
      `\u9633\u7EBF ${upCtx.calls.fillRect} / \u9634\u7EBF ${downCtx.calls.fillRect}`
    );
  }
  {
    const line = buildDrawing("line", 10, 20, 30, 40);
    check(
      "drawing: buildDrawing \u751F\u6210\u6B63\u786E\u7684\u7C7B\u578B\u4E0E\u7AEF\u70B9",
      line.type === "line" && line.x === 10 && line.y === 20 && line.x2 === 30 && line.y2 === 40,
      JSON.stringify(line)
    );
    const pencil = buildDrawing("pencil", 1, 2, 3, 4);
    check(
      "drawing: \u94C5\u7B14\u751F\u6210 points \u5E8F\u5217",
      Array.isArray(pencil.points) && pencil.points.length === 2,
      JSON.stringify(pencil.points)
    );
    const text = buildDrawing("text", 0, 0, 0, 0);
    check("drawing: \u6587\u5B57\u5DE5\u5177\u5E26\u9ED8\u8BA4\u6587\u672C", typeof text.text === "string" && !!text.text);
    const list = [line, pencil, text];
    const round = parseDrawings(serializeDrawings(list));
    check(
      "drawing: \u5E8F\u5217\u5316\u5F80\u8FD4\u4E00\u81F4",
      round.length === 3 && round[0].type === "line" && round[0].x2 === 30 && round[1].points?.length === 2 && round[2].text === text.text,
      JSON.stringify(round)
    );
    check(
      "drawing: \u975E\u6CD5\u5E8F\u5217\u5316\u8F93\u5165\u4E0D\u629B\u5F02\u5E38",
      Array.isArray(parseDrawings("not-json")) && parseDrawings("not-json").length === 0
    );
    check("drawing: \u76F4\u7EBF\u547D\u4E2D\u6D4B\u8BD5", hitTestDrawing(line, 20, 30) === true);
    check("drawing: \u76F4\u7EBF\u672A\u547D\u4E2D", hitTestDrawing(line, 20, 20) === false);
    const rectD = buildDrawing("rect", 0, 0, 100, 50);
    check("drawing: \u77E9\u5F62\u547D\u4E2D\u6D4B\u8BD5", hitTestDrawing(rectD, 50, 25) === true);
    const b = drawingBounds(rectD);
    check(
      "drawing: \u5305\u56F4\u76D2\u8BA1\u7B97",
      b.x === 0 && b.y === 0 && b.w === 100 && b.h === 50,
      JSON.stringify(b)
    );
    const moved = applyGrab(line, "move", { dx: 5, dy: -3 });
    check(
      "drawing: \u6293\u53D6\u79FB\u52A8",
      moved.x === 15 && moved.y === 17 && moved.x2 === 35 && moved.y2 === 37,
      JSON.stringify(moved)
    );
    const scaled = applyGrab(rectD, "scale", {
      dx: 50,
      dy: 50,
      anchor: [0, 0],
      handle: [100, 50]
    });
    check(
      "drawing: \u6293\u53D6\u7F29\u653E",
      Math.abs((scaled.x2 ?? -1) - 150) < 1e-9 && Math.abs((scaled.y2 ?? -1) - 100) < 1e-9,
      JSON.stringify(scaled)
    );
    const rotated = applyGrab(line, "rotate", { angle: Math.PI / 4 });
    check(
      "drawing: \u6293\u53D6\u65CB\u8F6C\u5199\u5165 rotation",
      typeof rotated.rotation === "number" && Math.abs(rotated.rotation - Math.PI / 4) < 1e-9
    );
  }
  {
    const g = globalThis;
    const savedDoc = g.document;
    const savedWin = g.window;
    const savedRaf = g.requestAnimationFrame;
    const savedCancel = g.cancelAnimationFrame;
    const savedRO = g.ResizeObserver;
    const ctxStub = makeStubCtx();
    const container = {
      style: { position: "" },
      clientWidth: 600,
      clientHeight: 250,
      appendChild() {
      },
      removeChild() {
      },
      addEventListener() {
      },
      removeEventListener() {
      },
      getBoundingClientRect: () => ({
        width: 600,
        height: 250,
        left: 0,
        top: 0,
        right: 600,
        bottom: 250
      }),
      getContext: () => ctxStub
    };
    let rafCalls = 0;
    g.document = {
      createElement: () => ({
        style: {},
        width: 0,
        height: 0,
        getContext: () => ctxStub,
        addEventListener() {
        },
        removeEventListener() {
        }
      })
    };
    g.window = {
      devicePixelRatio: 2,
      // 开启「减少动态效果」：舞台不会启动 rAF 循环
      matchMedia: () => ({ matches: true }),
      addEventListener() {
      },
      removeEventListener() {
      }
    };
    g.requestAnimationFrame = () => {
      rafCalls++;
      return 0;
    };
    g.cancelAnimationFrame = () => {
    };
    g.ResizeObserver = class {
      observe() {
      }
      disconnect() {
      }
    };
    try {
      const stage = createStage(container, { animated: true });
      let paints = 0;
      stage.onPaint(() => {
        paints++;
      });
      const afterStart = paints;
      stage.invalidate();
      check(
        "stage: \u51CF\u5C11\u52A8\u6001\u6548\u679C\u65F6 invalidate \u5FC5\u987B\u7ACB\u5373\u8865\u5E27",
        paints > afterStart,
        `start \u540E ${afterStart} \u6B21\uFF0Cinvalidate \u540E ${paints} \u6B21`
      );
      check(
        "stage: \u51CF\u5C11\u52A8\u6001\u6548\u679C\u65F6\u4E0D\u542F\u52A8 rAF \u5FAA\u73AF",
        rafCalls === 0,
        `rAF \u8C03\u7528 ${rafCalls} \u6B21`
      );
      stage.destroy();
    } finally {
      g.document = savedDoc;
      g.window = savedWin;
      g.requestAnimationFrame = savedRaf;
      g.cancelAnimationFrame = savedCancel;
      g.ResizeObserver = savedRO;
    }
  }
  {
    const g = globalThis;
    const savedDoc = g.document;
    const savedWin = g.window;
    const savedRaf = g.requestAnimationFrame;
    const savedCancel = g.cancelAnimationFrame;
    const savedRO = g.ResizeObserver;
    const ctxStub = makeStubCtx();
    g.document = {
      createElement: () => ({
        style: {},
        width: 0,
        height: 0,
        getContext: () => ctxStub,
        addEventListener() {
        },
        removeEventListener() {
        }
      })
    };
    g.window = {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: true }),
      addEventListener() {
      },
      removeEventListener() {
      }
    };
    g.requestAnimationFrame = () => 0;
    g.cancelAnimationFrame = () => {
    };
    g.ResizeObserver = class {
      observe() {
      }
      disconnect() {
      }
    };
    try {
      const container = {
        style: { position: "" },
        clientWidth: 600,
        clientHeight: 250,
        appendChild() {
        },
        removeChild() {
        },
        addEventListener() {
        },
        removeEventListener() {
        },
        getBoundingClientRect: () => ({
          width: 600,
          height: 250,
          left: 0,
          top: 0,
          right: 600,
          bottom: 250
        }),
        getContext: () => ctxStub
      };
      const chart = createChart(container, {
        style: "hollow",
        showVolume: true,
        theme: "dark"
      });
      const before = ctxStub.calls.fill + ctxStub.calls.stroke;
      chart.setData(bars);
      chart.setSpec({
        bars,
        overlays: [],
        subPanes: [],
        style: "hollow",
        showVolume: true,
        showGrid: true,
        theme: "dark"
      });
      const after = ctxStub.calls.fill + ctxStub.calls.stroke;
      check(
        "chart: setData \u540E\u5FC5\u987B\u91CD\u7ED8\u51FA\u8721\u70DB\uFF08\u4E0D\u80FD\u505C\u5728\u7A7A\u5E27\uFF09",
        after > before,
        `\u7ED8\u5236\u8C03\u7528 ${before} \u2192 ${after}`
      );
      const range = chart.getRange();
      check(
        "chart: setData \u540E\u9ED8\u8BA4\u663E\u793A\u672B\u5C3E\u82E5\u5E72\u6839 K \u7EBF",
        range.i1 === bars.length && range.i1 - range.i0 > 1,
        JSON.stringify(range)
      );
      chart.destroy();
    } finally {
      g.document = savedDoc;
      g.window = savedWin;
      g.requestAnimationFrame = savedRaf;
      g.cancelAnimationFrame = savedCancel;
      g.ResizeObserver = savedRO;
    }
  }
  {
    const g = globalThis;
    const savedDoc = g.document;
    const savedWin = g.window;
    const savedRaf = g.requestAnimationFrame;
    const savedCancel = g.cancelAnimationFrame;
    const savedRO = g.ResizeObserver;
    const ctxStub = makeStubCtx();
    g.document = {
      createElement: () => ({
        style: {},
        width: 0,
        height: 0,
        clientWidth: 600,
        clientHeight: 250,
        offsetLeft: 0,
        offsetTop: 0,
        getContext: () => ctxStub,
        addEventListener() {
        },
        removeEventListener() {
        }
      })
    };
    g.window = {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: true }),
      addEventListener() {
      },
      removeEventListener() {
      }
    };
    let rafCalls = 0;
    g.requestAnimationFrame = () => {
      rafCalls++;
      return 0;
    };
    g.cancelAnimationFrame = () => {
    };
    g.ResizeObserver = class {
      observe() {
      }
      disconnect() {
      }
    };
    try {
      const canvasStub = {
        style: {},
        width: 600,
        height: 250,
        clientWidth: 600,
        clientHeight: 250,
        offsetLeft: 0,
        offsetTop: 0,
        parentElement: null,
        getContext: () => ctxStub,
        addEventListener() {
        },
        removeEventListener() {
        }
      };
      let err = null;
      let layer = null;
      try {
        layer = createDrawingLayer(canvasStub, () => null);
      } catch (e) {
        err = e;
      }
      check(
        "chart: createDrawingLayer \u4E0D\u5F97\u629B\u5F02\u5E38\uFF08TDZ \u56DE\u5F52\uFF09",
        err === null,
        err ? `\u5F02\u5E38\uFF1A${err.message}` : "\u521B\u5EFA\u6210\u529F"
      );
      check(
        "chart: \u7ED8\u56FE\u5C42\u521B\u5EFA\u540E\u5E94\u5DF2\u8C03\u5EA6\u4E00\u5E27",
        err === null && rafCalls > 0,
        `rAF \u8C03\u7528 ${rafCalls} \u6B21`
      );
      if (layer) {
        let changed = 0;
        layer.setOnChange(() => {
          changed++;
        });
        layer.add(buildDrawing("rect", 10, 10, 60, 40, { id: "selftest_rect" }));
        const afterAdd = changed;
        layer.undo();
        const afterUndo = changed;
        layer.add(buildDrawing("rect", 10, 10, 60, 40, { id: "selftest_rect_2" }));
        layer.clear();
        const afterClear = changed;
        check(
          "chart: \u7ED8\u56FE\u5C42 add/undo/clear \u5747\u5E94\u89E6\u53D1 onChange\uFF08\u8BA1\u6570\u56DE\u5F52\uFF09",
          afterAdd === 1 && afterUndo === 2 && afterClear === 4,
          `add=${afterAdd} undo=${afterUndo} clear=${afterClear}`
        );
        check(
          "chart: \u64A4\u9500\u540E\u56FE\u5F62\u6570\u5E94\u56DE\u843D\u5230 0",
          layer.list().length === 0,
          `\u5269\u4F59 ${layer.list().length} \u4E2A`
        );
      } else {
        check("chart: \u7ED8\u56FE\u5C42 add/undo/clear \u5747\u5E94\u89E6\u53D1 onChange\uFF08\u8BA1\u6570\u56DE\u5F52\uFF09", false, "\u7ED8\u56FE\u5C42\u672A\u521B\u5EFA");
      }
      layer?.destroy();
    } finally {
      g.document = savedDoc;
      g.window = savedWin;
      g.requestAnimationFrame = savedRaf;
      g.cancelAnimationFrame = savedCancel;
      g.ResizeObserver = savedRO;
    }
  }
  {
    const mk = (t, close, volume, amount) => ({
      t,
      open: close,
      high: close,
      low: close,
      close,
      volume,
      amount,
      pct: 0,
      turnover: 0
    });
    const t0 = Date.UTC(2026, 10, 20, 1, 35);
    const avgs = intradayAvg([
      mk(t0, 10, 100, 100 * 100 * 10),
      // 100 手 @ 10 元 → 均价 10
      mk(t0 + 3e5, 12, 100, 100 * 100 * 12),
      // 累计 200 手 / 220000 元 → 11
      mk(t0 + 6e5, 12, 0, 0)
      // 缺量缺额 → null
    ]);
    check(
      "chart: \u5747\u4EF7\u7EBF\u6309\u300C\u7D2F\u8BA1\u6210\u4EA4\u989D \xF7 \u7D2F\u8BA1\u6210\u4EA4\u80A1\u6570\u300D\u8BA1\u7B97",
      avgs[0] === 10 && avgs[1] === 11,
      `\u524D\u4E24\u6839 ${avgs[0]} / ${avgs[1]}`
    );
    check(
      "chart: \u7F3A\u6210\u4EA4\u989D/\u6210\u4EA4\u91CF\u65F6\u5747\u4EF7\u4E3A null \u800C\u4E0D\u662F 0",
      avgs[2] === null,
      `\u7B2C\u4E09\u6839 ${String(avgs[2])}`
    );
    check(
      "chart: \u6210\u4EA4\u91CF\u6309\u300C\u624B\u300D\u6362\u7B97\u6210\u80A1\uFF08\u5426\u5219\u5747\u4EF7\u5DEE 100 \u500D\uFF09",
      Math.abs(avgs[0] - 10) < 1e-9,
      `\u5747\u4EF7 ${avgs[0]}\uFF08\u4EF7\u683C 10\uFF09`
    );
  }
  {
    const t0 = Date.UTC(2026, 10, 20, 1, 35);
    const bars2 = [
      { t: t0, open: 10.5, high: 11.2, low: 9.8, close: 10.8, volume: 100, amount: 108e3, pct: 0, turnover: 0 },
      { t: t0 + 3e5, open: 10.8, high: 11.5, low: 10.6, close: 11.4, volume: 80, amount: 91200, pct: 0, turnover: 0 }
    ];
    const b = intradayBounds(bars2, 10.92);
    check(
      "chart: \u5206\u65F6\u8FB9\u754C\u53D6\u771F\u5B9E\u6700\u9AD8/\u6700\u4F4E\u5E76\u628A\u6628\u6536\u7EB3\u5165",
      Math.abs(b.hi - 11.5) < 1e-9 && Math.abs(b.lo - 9.8) < 1e-9,
      `hi=${b.hi.toFixed(2)} lo=${b.lo.toFixed(2)}`
    );
    const c = intradayBounds(
      [{ t: t0, open: 11, high: 11, low: 11, close: 11, volume: 1, amount: 11, pct: 0, turnover: 0 }],
      10.92
    );
    check(
      "chart: \u5206\u65F6\u8FB9\u754C\u6781\u503C\u76F8\u7B49\u65F6\u81EA\u52A8\u5C55\u5F00\uFF0C\u907F\u514D\u9664\u4EE5 0",
      c.hi > c.lo,
      `hi=${c.hi.toFixed(2)} lo=${c.lo.toFixed(2)}`
    );
  }
  {
    const mkSpec = (subCount, showVolume) => ({
      bars: [],
      overlays: [],
      subPanes: Array.from({ length: subCount }, (_, i) => ({
        title: `\u526F\u56FE${i}`,
        height: 80,
        series: []
      })),
      style: "hollow",
      showVolume,
      showGrid: true,
      theme: "dark"
    });
    const cases = [
      { w: 274, h: 147, subs: 1, vol: true },
      { w: 274, h: 147, subs: 3, vol: true },
      { w: 274, h: 147, subs: 4, vol: false },
      { w: 776, h: 813, subs: 4, vol: true },
      { w: 120, h: 60, subs: 2, vol: true }
    ];
    const overflows = [];
    for (const c of cases) {
      const L = computeLayout(c.w, c.h, mkSpec(c.subs, c.vol));
      const used = L.main.h + (L.vol ? L.vol.h : 0) + L.subs.reduce((s, x) => s + x.height, 0);
      if (used > L.contentH + 0.5) {
        overflows.push(`${c.w}\xD7${c.h} subs=${c.subs} \u2192 \u7528\u4E86 ${used.toFixed(1)} > ${L.contentH}`);
      }
      for (let i = 0; i < L.subs.length; i++) {
        const s = L.subs[i];
        if (s.rect.y + s.rect.h > L.contentH + 0.5) {
          overflows.push(`${c.w}\xD7${c.h} \u7B2C${i + 1}\u4E2A\u526F\u56FE\u7ED8\u56FE\u533A\u8D8A\u754C ${(s.rect.y + s.rect.h).toFixed(1)}`);
        }
      }
    }
    check(
      "chart: \u6307\u6807\u526F\u56FE\u4E0D\u5F97\u6324\u51FA\u753B\u5E03\uFF08\u5426\u5219\u65E5\u671F\u523B\u5EA6\u88AB\u76D6\u4F4F\uFF09",
      overflows.length === 0,
      overflows.length ? overflows.join(" | ") : `${cases.length} \u7EC4\u5C3A\u5BF8\u5168\u90E8\u88C5\u5F97\u4E0B`
    );
    const tight = computeLayout(274, 147, mkSpec(1, true));
    check(
      "chart: \u5C0F\u7A97\u683C\u88C5\u4E0D\u4E0B\u65F6\u4FDD\u4F4F\u4E3B\u56FE\uFF08\u226560px\uFF09\u3001\u4FDD\u4F4F\u6210\u4EA4\u91CF\u526F\u533A\uFF0C\u526F\u56FE\u6309\u6BD4\u4F8B\u7F29",
      tight.main.h >= 60 && tight.vol !== null && tight.vol.h >= 24 && tight.subs.length === 1 && tight.subs[0].height >= 20 && tight.subs[0].height < 80,
      `\u4E3B\u56FE ${tight.main.h}px / \u6210\u4EA4\u91CF ${tight.vol ? tight.vol.h : "\u65E0"}px / \u526F\u56FE ${tight.subs.map((s) => s.height).join("/")}px`
    );
    const many = computeLayout(274, 147, mkSpec(4, true));
    check(
      "chart: \u526F\u56FE\u592A\u591A\u65F6\u6210\u4EA4\u91CF\u526F\u533A\u8BA9\u4F4D\uFF08\u526F\u56FE\u662F\u7528\u6237\u663E\u5F0F\u8981\u7684\uFF09",
      many.vol === null && many.subs.length === 4 && many.subs.every((s) => s.height >= 8),
      `\u6210\u4EA4\u91CF ${many.vol ? many.vol.h : "\u5DF2\u8BA9\u4F4D"} / \u526F\u56FE ${many.subs.map((s) => s.height).join("/")}px`
    );
    const roomy = computeLayout(776, 813, mkSpec(2, true));
    check(
      "chart: \u5927\u753B\u5E03\u4E0A\u526F\u56FE\u4FDD\u6301\u539F\u9AD8\u5EA6\uFF08\u4E0D\u8BEF\u7F29\uFF09",
      roomy.subs.length === 2 && roomy.subs.every((s) => s.height === 80 && s.rect.h === 66),
      `\u526F\u56FE ${roomy.subs.map((s) => `${s.height}/${s.rect.h}`).join(" ")}px`
    );
  }
  return { ok, details };
}
export {
  runChartSelfTest
};
