/**
 * Canvas 舞台
 * ------------------------------------------------------------------
 * 职责：
 *   1. DPR 处理：scale = min(2, devicePixelRatio || 1)，画布尺寸 = round(rect * scale)
 *   2. 每帧 ctx.setTransform(scale, 0, 0, scale, 0, 0)，坐标系统一为 CSS 像素
 *   3. ResizeObserver 监听容器尺寸变化并重绘
 *   4. requestAnimationFrame 驱动动画帧；prefers-reduced-motion 时不跑动画
 *   5. 交互事件（指针 / 滚轮）统一分发
 *   6. 像素对齐工具 pxAlign
 */

/** 舞台对外接口 */
export interface Stage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** CSS 像素宽 */
  w: number;
  /** CSS 像素高 */
  h: number;
  /** 渲染缩放倍率（= DPR，已夹到 2） */
  scale: number;
  /** 启动渲染循环 */
  start(): void;
  /** 停止渲染循环 */
  stop(): void;
  /** 彻底销毁（解绑事件、移除画布） */
  destroy(): void;
  /** 注册绘制回调，每帧调用一次 */
  onPaint(fn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): void;
  /** 请求重绘一帧 */
  invalidate(): void;
  /** 强制重新测量容器尺寸（devicePixelRatio 变化等场景） */
  resize(): void;
  /** 容器尺寸变化回调 */
  onResize(fn: (w: number, h: number) => void): void;
  /** 交互事件订阅，返回取消订阅函数 */
  onPointer(fn: (e: StagePointerEvent) => void): () => void;
}

/** 舞台分发的事件（坐标均为相对画布左上角的 CSS 像素） */
export interface StagePointerEvent {
  type:
    | 'pointerdown'
    | 'pointermove'
    | 'pointerup'
    | 'pointercancel'
    | 'pointerleave'
    | 'wheel'
    | 'click'
    | 'dblclick';
  x: number;
  y: number;
  button: number;
  deltaX: number;
  deltaY: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  pointerId: number;
  /** 原始 DOM 事件（需要 setPointerCapture 等原生能力时使用） */
  original: Event;
}

/**
 * 像素对齐工具。
 *   px  —— 元素对齐（实心矩形），四舍五入到设备像素栅格
 *   ln  —— 描边居中对齐，(e * t - 0.5) 取整后 +0.5，使 1px 描边落在像素中央
 *   hair—— 发丝线宽度（设备 1px 所需的 CSS 线宽）
 */
export const pxAlign = {
  px: (e: number, t: number): number =>
    t > 0 ? Math.round(e * t) / t : Math.round(e),
  ln: (e: number, t: number): number =>
    t > 0 ? (Math.round(e * t - 0.5) + 0.5) / t : e + 0.5,
  hair: (t: number): number => (t > 0 ? 1 / t : 1),
};

/** 是否开启了「减少动态效果」 */
function prefersReducedMotion(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * 创建 Canvas 舞台。
 * @param container 承载画布的容器（会被设为定位上下文）
 * @param opts.interactive 是否接管交互事件，默认 true
 * @param opts.animated      是否跑动画帧，默认 true（减少动态效果时自动降级为按需重绘）
 */
export function createStage(
  container: HTMLElement,
  opts?: { interactive?: boolean; animated?: boolean },
): Stage {
  const interactive = opts?.interactive !== false;
  const animated = opts?.animated !== false;

  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.position = 'absolute';
  canvas.style.left = '0px';
  canvas.style.top = '0px';
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.webkitUserSelect = 'none';

  // 容器需要是定位上下文，绝对定位的画布才能对齐
  try {
    const cs = getComputedStyle(container);
    if (!cs || cs.position === 'static') container.style.position = 'relative';
  } catch {
    container.style.position = 'relative';
  }
  container.appendChild(canvas);

  const ctxRaw = canvas.getContext('2d');
  if (!ctxRaw) throw new Error('[chart] 无法创建 Canvas 2D 上下文');
  // 绑定为非空类型，供下方函数声明（提升后不保留窄化）安全使用
  const ctx: CanvasRenderingContext2D = ctxRaw;

  let w = 0;
  let h = 0;
  let scale = 1;
  let raf = 0;
  let looping = false;
  /** 是否真的在跑 requestAnimationFrame 循环（减少动态效果时为 false，按需重绘） */
  let animating = false;
  let dirty = true;

  const painters: Array<(c: CanvasRenderingContext2D, w: number, h: number) => void> = [];
  const resizeCbs: Array<(w: number, h: number) => void> = [];
  const pointerCbs: Array<(e: StagePointerEvent) => void> = [];

  /** 测量容器尺寸并同步画布位图尺寸 */
  function measure(): boolean {
    const rect =
      typeof container.getBoundingClientRect === 'function'
        ? container.getBoundingClientRect()
        : ({ width: 0, height: 0 } as DOMRect);
    const nw = Math.max(1, rect.width || container.clientWidth || 1);
    const nh = Math.max(1, rect.height || container.clientHeight || 1);
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio
        ? Math.min(2, window.devicePixelRatio)
        : 1;

    if (nw === w && nh === h && dpr === scale) return false;
    w = nw;
    h = nh;
    scale = dpr;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    return true;
  }

  /** 画一帧 */
  function paint(): void {
    if (!dirty) return;
    dirty = false;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < painters.length; i++) {
      painters[i](ctx, w, h);
    }
  }

  function frame(): void {
    raf = requestAnimationFrame(frame);
    paint();
  }

  function invalidate(): void {
    dirty = true;
    // 没有动画循环时（例如开启了「减少动态效果」）立刻补一帧，
    // 否则数据更新后画面会停在初始空帧上。
    if (!animating) paint();
  }

  /** 事件坐标归一化（CSS 像素，相对画布左上角） */
  function local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function dispatch(e: StagePointerEvent): void {
    for (let i = 0; i < pointerCbs.length; i++) {
      pointerCbs[i](e);
    }
  }

  /* ----------------------------- 事件绑定 ----------------------------- */

  const onPointerDown = (ev: PointerEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'pointerdown',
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
      original: ev,
    });
  };

  const onPointerMove = (ev: PointerEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'pointermove',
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
      original: ev,
    });
  };

  const onPointerUp = (ev: PointerEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'pointerup',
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
      original: ev,
    });
  };

  const onPointerLeave = (ev: PointerEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'pointerleave',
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
      original: ev,
    });
  };

  const onWheel = (ev: WheelEvent): void => {
    // 阻止页面滚动（图表内滚轮用于缩放）
    if (ev.cancelable) ev.preventDefault();
    const p = local(ev);
    dispatch({
      type: 'wheel',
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
      original: ev,
    });
  };

  const onClick = (ev: MouseEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'click',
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
      original: ev,
    });
  };

  const onDblClick = (ev: MouseEvent): void => {
    const p = local(ev);
    dispatch({
      type: 'dblclick',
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
      original: ev,
    });
  };

  const onContextMenu = (ev: MouseEvent): void => {
    if (ev.cancelable) ev.preventDefault();
  };

  if (interactive) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('contextmenu', onContextMenu);
  }

  /* ----------------------------- 尺寸监听 ----------------------------- */

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      if (measure()) {
        dirty = true;
        for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
        invalidate();
      }
    });
    ro.observe(container);
  }

  const onWindowResize = (): void => {
    if (measure()) {
      dirty = true;
      for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
      invalidate();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWindowResize);
  }

  measure();
  dirty = true;

  const stage: Stage = {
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
    start(): void {
      if (looping) return;
      looping = true;
      dirty = true;
      if (animated && !prefersReducedMotion()) {
        animating = true;
        raf = requestAnimationFrame(frame);
      } else {
        // 减少动态效果 / 关闭动画：按需重绘（invalidate 会立刻补帧）
        animating = false;
        paint();
      }
    },
    stop(): void {
      looping = false;
      animating = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    destroy(): void {
      stage.stop();
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onWindowResize);
      }
      if (interactive) {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('click', onClick);
        canvas.removeEventListener('dblclick', onDblClick);
        canvas.removeEventListener('contextmenu', onContextMenu);
      }
      painters.length = 0;
      resizeCbs.length = 0;
      pointerCbs.length = 0;
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
    onPaint(fn): void {
      painters.push(fn);
      invalidate();
    },
    invalidate,
    resize(): void {
      if (measure()) {
        dirty = true;
        for (let i = 0; i < resizeCbs.length; i++) resizeCbs[i](w, h);
        invalidate();
      }
    },
    onResize(fn): void {
      resizeCbs.push(fn);
    },
    onPointer(fn): () => void {
      pointerCbs.push(fn);
      return () => {
        const idx = pointerCbs.indexOf(fn);
        if (idx >= 0) pointerCbs.splice(idx, 1);
      };
    },
  };

  return stage;
}
