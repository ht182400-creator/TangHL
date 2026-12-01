/**
 * 绘图工具层
 * ------------------------------------------------------------------
 * 工具：铅笔、直线、箭头、矩形、椭圆、文字、表情、投影线、擦除、抓取（移动/缩放/旋转）。
 *
 * 实现方式：在图表画布之上再叠一层透明画布（overlay），只有当工具被激活时
 * 才开启 pointer-events，避免与图表的十字光标 / 拖拽平移互相干扰。
 *
 * 数据模型 Drawing 为纯 JSON 可序列化结构，配合 serialize / deserialize
 * 即可持久化到 localStorage 或后端。
 */

import type { ChartGeom } from './scales';
import { DARK_THEME, LIGHT_THEME, type ChartTheme } from './theme';

/* ============================ 类型 ============================ */

/** 绘图工具 */
export type DrawingTool =
  | 'none'
  | 'pencil'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'emoji'
  | 'projection'
  | 'erase'
  | 'grab';

/** 绘图对象（可序列化） */
export interface Drawing {
  id: string;
  type: string;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  color?: string;
  width?: number;
  text?: string;
  points?: [number, number][];
  /** 旋转弧度（围绕自身包围盒中心） */
  rotation?: number;
}

/** 绘图层接口 */
export interface DrawingLayer {
  setTool(t: DrawingTool): void;
  getTool(): DrawingTool;
  add(d: Drawing): void;
  remove(id: string): void;
  clear(): void;
  undo(): void;
  list(): Drawing[];
  serialize(): string;
  deserialize(s: string): void;
  hitTest(x: number, y: number): Drawing | null;
  destroy(): void;
  /** 额外：设置主题（跟随图表深/浅色） */
  setTheme(t: 'dark' | 'light'): void;
  /** 额外：设置新绘制对象的默认颜色与线宽 */
  setDefaults(patch: { color?: string; width?: number }): void;
  /** 额外：图形集合变化时回调（新增/删除/撤销/清空/反序列化），供外部刷新计数 */
  setOnChange(cb: (() => void) | null): void;
}

/* ============================ 纯函数 ============================ */

const DEFAULT_COLOR = '#5F92FF';
const DEFAULT_WIDTH = 1.5;

/** 生成绘图 id */
export function newDrawingId(): string {
  return `d${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 序列化绘图列表 */
export function serializeDrawings(list: Drawing[]): string {
  return JSON.stringify((list || []).map((d) => ({ ...d })));
}

/** 反序列化绘图列表（容错，非法数据返回空数组） */
export function parseDrawings(s: string): Drawing[] {
  if (!s) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(s);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: Drawing[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const d: Drawing = {
      id: typeof o.id === 'string' && o.id ? o.id : newDrawingId(),
      type: typeof o.type === 'string' ? o.type : 'line',
      x: num(o.x),
      y: num(o.y),
    };
    if (o.x2 != null) d.x2 = num(o.x2);
    if (o.y2 != null) d.y2 = num(o.y2);
    if (typeof o.color === 'string') d.color = o.color;
    if (o.width != null) d.width = num(o.width);
    if (typeof o.text === 'string') d.text = o.text;
    if (o.rotation != null) d.rotation = num(o.rotation);
    if (Array.isArray(o.points)) {
      const pts: [number, number][] = [];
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

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 绘图包围盒（局部坐标） */
export function drawingBounds(d: Drawing): {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
} {
  let minX = d.x;
  let minY = d.y;
  let maxX = d.x;
  let maxY = d.y;

  const eat = (x: number, y: number): void => {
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
    cy: (minY + maxY) / 2,
  };
}

/** 点到线段的距离 */
export function distToSeg(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * 命中测试（纯函数）：判断点 (x, y) 是否落在图形上。
 */
export function hitTestDrawing(
  d: Drawing,
  x: number,
  y: number,
  tol = 6,
): boolean {
  const b = drawingBounds(d);
  switch (d.type) {
    case 'pencil': {
      const pts = d.points || [];
      if (pts.length === 0) return false;
      if (pts.length === 1) {
        return Math.hypot(x - pts[0][0], y - pts[0][1]) <= tol;
      }
      for (let i = 1; i < pts.length; i++) {
        if (
          distToSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <=
          tol
        ) {
          return true;
        }
      }
      return false;
    }
    case 'line':
    case 'arrow':
    case 'projection': {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      return distToSeg(x, y, d.x, d.y, x2, y2) <= tol;
    }
    case 'rect':
      return (
        x >= b.x - tol &&
        x <= b.x + b.w + tol &&
        y >= b.y - tol &&
        y <= b.y + b.h + tol
      );
    case 'ellipse': {
      const rx = Math.max(1, b.w / 2);
      const ry = Math.max(1, b.h / 2);
      const nx = (x - b.cx) / (rx + tol);
      const ny = (y - b.cy) / (ry + tol);
      return nx * nx + ny * ny <= 1;
    }
    case 'text':
    case 'emoji': {
      const w = (d.text || '').length * 9;
      return (
        x >= d.x - tol && x <= d.x + w + tol && y >= d.y - tol && y <= d.y + 16 + tol
      );
    }
    default:
      return false;
  }
}

/** 构造绘图对象的选项 */
export interface BuildDrawingOptions {
  id?: string;
  color?: string;
  width?: number;
  text?: string;
  points?: [number, number][];
}

/**
 * 根据工具生成绘图模型（纯函数）。
 */
export function buildDrawing(
  tool: DrawingTool,
  x: number,
  y: number,
  x2: number,
  y2: number,
  opts: BuildDrawingOptions = {},
): Drawing {
  const d: Drawing = {
    id: opts.id ?? newDrawingId(),
    type: tool,
    x,
    y,
    x2,
    y2,
    color: opts.color ?? DEFAULT_COLOR,
    width: opts.width ?? DEFAULT_WIDTH,
  };
  if (tool === 'pencil') {
    d.points = (opts.points ?? [
      [x, y],
      [x2, y2],
    ]).map((p) => [p[0], p[1]] as [number, number]);
  }
  if (tool === 'text') d.text = opts.text ?? '文字';
  if (tool === 'emoji') d.text = opts.text ?? '🙂';
  return d;
}

/** 抓取模式 */
export type GrabMode = 'move' | 'scale' | 'rotate';

/** 抓取参数 */
export interface GrabParams {
  dx?: number;
  dy?: number;
  /** 缩放时的固定角 */
  anchor?: [number, number];
  /** 缩放时被拖动的角 */
  handle?: [number, number];
  /** 旋转中心 */
  center?: [number, number];
  /** 旋转后的绝对角度（弧度） */
  angle?: number;
}

/**
 * 抓取操作（纯函数）：移动 / 缩放 / 旋转。
 */
export function applyGrab(
  d: Drawing,
  mode: GrabMode,
  p: GrabParams = {},
): Drawing {
  const out: Drawing = { ...d };
  const dx = p.dx ?? 0;
  const dy = p.dy ?? 0;

  if (mode === 'move') {
    out.x = d.x + dx;
    out.y = d.y + dy;
    if (d.x2 != null) out.x2 = d.x2 + dx;
    if (d.y2 != null) out.y2 = d.y2 + dy;
    if (d.points) {
      out.points = d.points.map((pt) => [pt[0] + dx, pt[1] + dy] as [number, number]);
    }
    return out;
  }

  if (mode === 'rotate') {
    out.rotation = p.angle ?? (d.rotation ?? 0);
    return out;
  }

  // 缩放：以 anchor 为固定角，按拖动方向重建包围盒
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
  const mx = (px: number): number => left + (px - b.x) * sx;
  const my = (py: number): number => top + (py - b.y) * sy;

  out.x = mx(d.x);
  out.y = my(d.y);
  if (d.x2 != null) out.x2 = mx(d.x2);
  if (d.y2 != null) out.y2 = my(d.y2);
  if (d.points) {
    out.points = d.points.map((pt) => [mx(pt[0]), my(pt[1])] as [number, number]);
  }
  return out;
}

/* ============================ 绘制 ============================ */

/** 渲染单个绘图对象 */
export function drawDrawing(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  theme: ChartTheme,
): void {
  const color = d.color || theme.primary;
  const b = drawingBounds(d);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = d.width ?? DEFAULT_WIDTH;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (d.rotation) {
    ctx.translate(b.cx, b.cy);
    ctx.rotate(d.rotation);
    ctx.translate(-b.cx, -b.cy);
  }

  switch (d.type) {
    case 'pencil': {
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
    case 'line':
    case 'arrow': {
      const x2 = d.x2 ?? d.x;
      const y2 = d.y2 ?? d.y;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (d.type === 'arrow') {
        const ang = Math.atan2(y2 - d.y, x2 - d.x);
        const len = 12 + (d.width ?? DEFAULT_WIDTH) * 2;
        const spread = 0.42;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - len * Math.cos(ang - spread),
          y2 - len * Math.sin(ang - spread),
        );
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - len * Math.cos(ang + spread),
          y2 - len * Math.sin(ang + spread),
        );
        ctx.stroke();
      }
      break;
    }
    case 'projection': {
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
    case 'rect': {
      const x = Math.min(d.x, d.x2 ?? d.x);
      const y = Math.min(d.y, d.y2 ?? d.y);
      const w = Math.abs((d.x2 ?? d.x) - d.x);
      const h = Math.abs((d.y2 ?? d.y) - d.y);
      ctx.strokeRect(x, y, w, h);
      break;
    }
    case 'ellipse': {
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
    case 'text':
    case 'emoji': {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `${Math.max(12, (d.width ?? DEFAULT_WIDTH) * 9)}px ${
        d.type === 'emoji'
          ? '"Segoe UI Emoji","Apple Color Emoji",sans-serif'
          : theme.fontFamily
      }`;
      ctx.fillText(d.text || '', d.x, d.y);
      break;
    }
    default:
      break;
  }

  ctx.restore();
}

/* ============================ 图层 ============================ */

/**
 * 创建绘图层。
 * @param canvas  图表画布（绘图层会在其上方叠加一层透明画布）
 * @param getGeom 获取当前图表几何（投影线等需要用到主图右边界）
 */
export function createDrawingLayer(
  canvas: HTMLCanvasElement,
  getGeom: () => ChartGeom | null,
): DrawingLayer {
  const parent = canvas.parentElement;

  const overlay = document.createElement('canvas');
  overlay.style.position = 'absolute';
  overlay.style.left = '0px';
  overlay.style.top = '0px';
  overlay.style.pointerEvents = 'none';
  overlay.style.touchAction = 'none';
  overlay.style.userSelect = 'none';
  if (parent) parent.appendChild(overlay);

  const octxRaw = overlay.getContext('2d');
  if (!octxRaw) throw new Error('[chart] 无法创建绘图层 Canvas 2D 上下文');
  // 绑定为非空类型，供下方函数声明（提升后不保留窄化）安全使用
  const octx: CanvasRenderingContext2D = octxRaw;

  let tool: DrawingTool = 'none';
  let theme: ChartTheme = DARK_THEME;
  let defColor = DEFAULT_COLOR;
  let defWidth = DEFAULT_WIDTH;

  let drawings: Drawing[] = [];
  const undoStack: string[] = [];
  let draft: Drawing | null = null;
  /** 图形集合变化回调（外部据此刷新计数等 UI） */
  let onChange: (() => void) | null = null;

  /** 通知外部：图形集合已变化 */
  function notify(): void {
    try {
      onChange?.();
    } catch {
      /* 忽略外部回调异常 */
    }
  }

  let drawing = false; // 正在绘制
  let startX = 0;
  let startY = 0;
  let selected: Drawing | null = null;
  let grabMode: GrabMode = 'move';
  let grabAnchor: [number, number] = [0, 0];
  let grabHandle: [number, number] = [0, 0];
  let grabCenter: [number, number] = [0, 0];
  let grabStartAngle = 0;
  let grabStartRotation = 0;
  let grabSnapshot = '';

  /* ------------------------- 渲染调度 ------------------------- */

  // 注意：这两个变量必须在 syncSize() 首次调用**之前**声明——
  // syncSize() 会调用 schedule()，而 schedule() 依赖 dirty，
  // 若声明在后面会触发 TDZ（Cannot access before initialization）。
  let raf = 0;
  let dirty = true;

  /* ------------------------- 尺寸同步 ------------------------- */

  function syncSize(): void {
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

  function dprOf(): number {
    const w = canvas.clientWidth || 1;
    return canvas.width ? canvas.width / w : 1;
  }

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => syncSize());
    ro.observe(canvas);
  }
  syncSize();

  /* ------------------------- 渲染 ------------------------- */

  function schedule(): void {
    dirty = true;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  }

  function paint(): void {
    if (!dirty) return;
    dirty = false;
    const dpr = dprOf();
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, overlay.width / dpr, overlay.height / dpr);

    for (const d of drawings) drawDrawing(octx, d, theme);
    if (draft) drawDrawing(octx, draft, theme);
    if (tool === 'grab' && selected) drawHandles(octx, selected, theme);
  }

  /** 抓取手柄 */
  function drawHandles(
    ctx: CanvasRenderingContext2D,
    d: Drawing,
    th: ChartTheme,
  ): void {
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
    // 旋转手柄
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

  /** 计算抓取手柄位置（考虑旋转） */
  function handlePoints(d: Drawing): [number, number][] {
    const b = drawingBounds(d);
    const c: [number, number] = [b.cx, b.cy];
    const pts: [number, number][] = [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
      [b.cx, b.y - 18],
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

  /* ------------------------- 撤销栈 ------------------------- */

  function pushUndo(): void {
    undoStack.push(serializeDrawings(drawings));
    if (undoStack.length > 100) undoStack.shift();
  }

  /* ------------------------- 交互 ------------------------- */

  function local(e: PointerEvent): { x: number; y: number } {
    const rect = overlay.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onPointerDown(e: PointerEvent): void {
    if (tool === 'none') return;
    const p = local(e);
    startX = p.x;
    startY = p.y;

    if (tool === 'erase') {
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

    if (tool === 'grab') {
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
      // 局部（未旋转）角点：缩放运算始终在局部坐标下进行
      const localCorners: [number, number][] = [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x + b.w, b.y + b.h],
        [b.x, b.y + b.h],
      ];
      let mode: GrabMode = 'move';
      let anchor: [number, number] = [b.x, b.y];
      let handle: [number, number] = [b.x + b.w, b.y + b.h];

      for (let i = 0; i < 4; i++) {
        if (Math.hypot(p.x - hp[i][0], p.y - hp[i][1]) <= 7) {
          mode = 'scale';
          handle = localCorners[i];
          anchor = localCorners[(i + 2) % 4];
          break;
        }
      }
      if (mode === 'move') {
        const rot = hp[4];
        if (Math.hypot(p.x - rot[0], p.y - rot[1]) <= 8) {
          mode = 'rotate';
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

    // 其余工具：进入绘制态
    drawing = true;
    draft = buildDrawing(tool, p.x, p.y, p.x, p.y, {
      color: defColor,
      width: defWidth,
    });
    if (tool === 'pencil') draft.points = [[p.x, p.y]];
    schedule();
  }

  function onPointerMove(e: PointerEvent): void {
    if (tool === 'none' || !drawing) return;
    const p = local(e);

    if (tool === 'grab' && selected) {
      const dx = p.x - startX;
      const dy = p.y - startY;
      let next: Drawing;
      if (grabMode === 'rotate') {
        const cur = Math.atan2(p.y - grabCenter[1], p.x - grabCenter[0]);
        next = applyGrab(selected, 'rotate', {
          angle: grabStartRotation + (cur - grabStartAngle),
        });
      } else if (grabMode === 'scale') {
        next = applyGrab(selected, 'scale', {
          dx,
          dy,
          anchor: grabAnchor,
          handle: grabHandle,
        });
      } else {
        next = applyGrab(selected, 'move', { dx, dy });
      }
      drawings = drawings.map((d) => (d.id === selected?.id ? next : d));
      selected = next;
      schedule();
      return;
    }

    if (!draft) return;
    if (draft.type === 'pencil') {
      const pts = draft.points || [];
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last[0], p.y - last[1]) > 1.5) {
        draft.points = [...pts, [p.x, p.y]];
      }
    } else if (draft.type === 'projection') {
      // 投影线：水平延伸到主图右边界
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

  function onPointerUp(e: PointerEvent): void {
    if (tool === 'none') return;

    if (tool === 'grab') {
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
    if (draft.type === 'pencil') {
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

    if (draft.type === 'text' || draft.type === 'emoji') {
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

  /** 弹出输入框（浏览器原生 prompt） */
  function promptText(kind: string): string {
    const fallback = kind === 'emoji' ? '🙂' : '文字';
    try {
      if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
        const v = window.prompt(kind === 'emoji' ? '输入表情' : '输入文字', fallback);
        return v ?? '';
      }
    } catch {
      /* 忽略：部分环境禁用 prompt */
    }
    return fallback;
  }

  function hitAt(x: number, y: number): Drawing | null {
    for (let i = drawings.length - 1; i >= 0; i--) {
      if (hitTestDrawing(drawings[i], x, y)) return drawings[i];
    }
    return null;
  }

  overlay.addEventListener('pointerdown', onPointerDown);
  overlay.addEventListener('pointermove', onPointerMove);
  overlay.addEventListener('pointerup', onPointerUp);
  overlay.addEventListener('pointercancel', onPointerUp);

  /* ------------------------- 对外接口 ------------------------- */

  return {
    setTool(t: DrawingTool): void {
      tool = t;
      overlay.style.pointerEvents = t === 'none' ? 'none' : 'auto';
      if (t !== 'grab') selected = null;
      drawing = false;
      draft = null;
      schedule();
    },
    getTool(): DrawingTool {
      return tool;
    },
    add(d: Drawing): void {
      pushUndo();
      drawings = [...drawings, d];
      schedule();
      notify();
    },
    remove(id: string): void {
      if (!drawings.some((d) => d.id === id)) return;
      pushUndo();
      drawings = drawings.filter((d) => d.id !== id);
      schedule();
      notify();
    },
    clear(): void {
      if (!drawings.length) return;
      pushUndo();
      drawings = [];
      schedule();
      notify();
    },
    undo(): void {
      const s = undoStack.pop();
      if (s == null) return;
      drawings = parseDrawings(s);
      schedule();
      notify();
    },
    list(): Drawing[] {
      return drawings.map((d) => ({ ...d }));
    },
    serialize(): string {
      return serializeDrawings(drawings);
    },
    deserialize(s: string): void {
      drawings = parseDrawings(s);
      schedule();
      notify();
    },
    hitTest(x: number, y: number): Drawing | null {
      return hitAt(x, y);
    },
    destroy(): void {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      overlay.removeEventListener('pointerdown', onPointerDown);
      overlay.removeEventListener('pointermove', onPointerMove);
      overlay.removeEventListener('pointerup', onPointerUp);
      overlay.removeEventListener('pointercancel', onPointerUp);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      drawings = [];
      undoStack.length = 0;
    },
    setTheme(t: 'dark' | 'light'): void {
      theme = t === 'light' ? LIGHT_THEME : DARK_THEME;
      schedule();
    },
    setDefaults(patch: { color?: string; width?: number }): void {
      if (patch.color) defColor = patch.color;
      if (typeof patch.width === 'number') defWidth = patch.width;
    },
    setOnChange(cb: (() => void) | null): void {
      onChange = cb;
    },
  };
}
