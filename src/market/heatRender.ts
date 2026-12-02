/**
 * 糖葫芦 Web 版 · 热力图渲染器（全市场热力图页与布局页窗格共用）
 * ------------------------------------------------------------------
 * 之前有两套热力图实现：
 *   - `heatmapPage.ts`：有分组头、名称文字、悬浮提示、点击详情；
 *   - `layoutPage.ts` 的窗格：直接把 600 只个股平铺 `squarify`，
 *     **不分组、不写字、不响应鼠标**，所以在布局页里看到的热力图
 *     就是「一堆颜色方块」，用户完全看不出哪块是哪只票、也看不出涨跌强弱。
 *
 * 现在统一到这里，并补上「可分辨性」：
 *   1. **两级布局**（组头 treemap + 组内个股 treemap）—— 行业/概念分组可见；
 *   2. **面积 = 成交额，色深 = 涨跌幅**，并且块内写名称；
 *   3. **入场动画**：按成交额从大到小依次淡入+微缩放；
 *   4. **呼吸脉冲**：|涨跌幅| ≥ 5% 的极值块持续呼吸描边，一眼看出异动；
 *   5. **悬浮高亮 + 选中描边**：当前块加亮描边；
 *   6. 尊重 `prefers-reduced-motion`：系统要求减少动效时改为静态直出。
 *
 * 渲染分两层 canvas：
 *   - `base` —— 静态 treemap（只在数据/尺寸变化时重绘）；
 *   - `fx`   —— 动画层（呼吸、悬浮、选中），每帧只画少量元素，开销可控。
 */

import {
  HEAT_HEADER_H,
  layoutTreemap,
  pctToRgb,
  type HeatGroup,
  type HeatItem,
  type HeatLayout,
} from './heatmap';

/* ------------------------------------------------------------------ */
/* 常量                                                                  */
/* ------------------------------------------------------------------ */

/** 入场动画总时长（毫秒） */
const ENTER_MS = 620;
/** 入场错峰占比：块越小越晚出现 */
const STAGGER = 0.42;
/** 呼吸脉冲判定阈值（|涨跌幅| %） */
const PULSE_ABS_PCT = 5;
/** 参与呼吸脉冲的最大块数 */
const PULSE_MAX = 24;
/** 呼吸周期（毫秒） */
const PULSE_PERIOD = 1800;

const REDUCED_MOTION = typeof matchMedia === 'function'
  ? matchMedia('(prefers-reduced-motion: reduce)')
  : null;

/* ------------------------------------------------------------------ */
/* 类型                                                                  */
/* ------------------------------------------------------------------ */

export interface HeatRendererOptions {
  /** 紧凑模式：布局窗格内使用，字号更小 */
  compact?: boolean;
  /**
   * 组头涨跌幅来源。
   * 返回 null 时渲染器退回组内均值（`avgPct`）。
   */
  groupPct?: (groupName: string) => number | null;
  /** 悬浮回调（坐标为宿主元素内相对坐标） */
  onHover?: (item: HeatItem | null, x: number, y: number) => void;
  /** 点击回调 */
  onSelect?: (item: HeatItem | null) => void;
}

export interface HeatRenderer {
  /** 更新数据（重新布局并播放入场动画） */
  setData(groups: HeatGroup[], items: HeatItem[]): void;
  /** 容器尺寸变化后重绘 */
  resize(): void;
  /** 销毁（移除 canvas、停动画） */
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/* 实现                                                                  */
/* ------------------------------------------------------------------ */

export function createHeatRenderer(
  host: HTMLElement,
  opts: HeatRendererOptions = {},
): HeatRenderer {
  const compact = opts.compact ?? false;

  const base = document.createElement('canvas');
  const fx = document.createElement('canvas');
  for (const c of [base, fx]) {
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  }
  fx.style.pointerEvents = 'none';
  host.style.position = 'relative';
  host.append(base, fx);

  const bctx = base.getContext('2d');
  const fctx = fx.getContext('2d');
  if (!bctx || !fctx) throw new Error('热力图：2d 上下文创建失败');
  // 收口成非空类型：上面的守卫已经保证了，闭包里 TS 无法再窄化
  const B: CanvasRenderingContext2D = bctx;
  const F: CanvasRenderingContext2D = fctx;

  let groups: HeatGroup[] = [];
  let items: HeatItem[] = [];
  let layout: HeatLayout = { groups: [], rects: [] };
  let hot: HeatItem[] = [];

  let w = 0;
  let h = 0;
  let dpr = 1;

  let hover: HeatItem | null = null;
  let selected: HeatItem | null = null;

  let enterStart = 0;
  /** 上一次 base 层绘制的入场进度（1 = 已到最终态） */
  let lastProgress = 0;
  let raf = 0;
  let destroyed = false;

  /* ---------------------------- 尺寸 ---------------------------- */

  function measure(): boolean {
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

  /* -------------------------- 布局与派生 ------------------------- */

  function relayout(): void {
    layout = layoutTreemap(groups, { x: 0, y: 0, w, h });
    // 呼吸脉冲对象：只取极值块，且限制数量，避免每帧绘制过多元素
    hot = items
      .filter((it) => Math.abs(it.pct) >= PULSE_ABS_PCT)
      .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
      .slice(0, PULSE_MAX);
  }

  /* ---------------------------- 绘制 ---------------------------- */

  function font(size: number): string {
    return `${size}px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif`;
  }

  /** 组头（标题带） */
  function drawGroupHeaders(ctx: CanvasRenderingContext2D): void {
    ctx.textBaseline = 'middle';
    ctx.font = font(compact ? 10 : 11);
    for (const g of layout.groups) {
      if (g.w <= 0 || g.h <= 0) continue;
      const h = Math.min(HEAT_HEADER_H, g.h);
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fillRect(g.x, g.y, g.w, h);
      ctx.fillStyle = '#EEF1F5';
      const ext = opts.groupPct?.(g.group.name);
      const pct = ext === null || ext === undefined ? g.group.avgPct : ext;
      const label = g.w > 70
        ? `${g.group.name}  ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`
        : g.group.name;
      ctx.fillText(label, g.x + 4, g.y + h / 2, Math.max(10, g.w - 8));
    }
  }

  /**
   * 个股块。
   * @param progress 入场进度 0~1；1 表示全部就位
   */
  function drawCells(ctx: CanvasRenderingContext2D, progress: number): void {
    const n = layout.rects.length;
    if (!n) return;
    // 面积越大越早出现
    const order = layout.rects
      .map((r, i) => ({ r, i, area: r.w * r.h }))
      .sort((a, b) => b.area - a.area);
    const maxArea = order[0]?.area || 1;

    ctx.textBaseline = 'middle';
    ctx.font = font(compact ? 10 : 11);

    for (const { r, area } of order) {
      if (r.w <= 0 || r.h <= 0) continue;
      // 错峰：面积占比越小延迟越大
      const delay = (1 - area / maxArea) * STAGGER;
      const local = Math.min(1, Math.max(0, (progress - delay) / (1 - STAGGER)));
      const ease = 1 - Math.pow(1 - local, 3);
      if (ease <= 0) continue;

      const [cr, cg, cb] = pctToRgb(r.item.pct);
      ctx.globalAlpha = ease;
      // 轻微缩放：块从 92% 长到 100%，强化「依次点亮」的观感
      const sw = r.w * (0.92 + 0.08 * ease);
      const sh = r.h * (0.92 + 0.08 * ease);
      const sx = r.x + (r.w - sw) / 2;
      const sy = r.y + (r.h - sh) / 2;
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(sx, sy, sw, sh);

      const labelMin = compact ? 24 : 34;
      if (r.w > labelMin && r.h > (compact ? 11 : 14)) {
        // 块内两行显示（Finviz 风格）：名称 + 涨跌幅；高度不足时只显示名称
        const twoLine = r.h > (compact ? 24 : 34);
        const cy = twoLine ? r.y + r.h / 2 - 6 : r.y + r.h / 2;
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.fillText(r.item.name, r.x + 3, cy, r.w - 6);
        if (twoLine) {
          ctx.fillStyle = 'rgba(255,255,255,.75)';
          const pctText = `${r.item.pct >= 0 ? '+' : ''}${r.item.pct.toFixed(2)}%`;
          ctx.fillText(pctText, r.x + 3, r.y + r.h / 2 + 9, r.w - 6);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawBase(progress: number): void {
    B.setTransform(dpr, 0, 0, dpr, 0, 0);
    B.clearRect(0, 0, w, h);
    drawGroupHeaders(B);
    drawCells(B, progress);
  }

  /* --------------------------- 动画层 --------------------------- */

  function drawFx(now: number): void {
    F.setTransform(dpr, 0, 0, dpr, 0, 0);
    F.clearRect(0, 0, w, h);

    // 呼吸脉冲：极值块
    if (!REDUCED_MOTION?.matches) {
      const phase = (now % PULSE_PERIOD) / PULSE_PERIOD;
      for (let i = 0; i < hot.length; i++) {
        const r = layout.rects.find((x) => x.item === hot[i]);
        if (!r || r.w <= 0 || r.h <= 0) continue;
        // 每个块错开相位，形成「此起彼伏」而不是整齐闪
        const p = (phase + i / hot.length) % 1;
        const alpha = Math.sin(p * Math.PI) * 0.75;
        if (alpha <= 0.02) continue;
        const [cr, cg, cb] = pctToRgb(r.item.pct);
        F.strokeStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`;
        F.lineWidth = 2;
        F.strokeRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      }
    }

    // 悬浮高亮
    if (hover) {
      const r = layout.rects.find((x) => x.item === hover);
      if (r) {
        F.fillStyle = 'rgba(255,255,255,.16)';
        F.fillRect(r.x, r.y, r.w, r.h);
        F.strokeStyle = 'rgba(255,255,255,.92)';
        F.lineWidth = 1.5;
        F.strokeRect(r.x + 0.75, r.y + 0.75, Math.max(0, r.w - 1.5), Math.max(0, r.h - 1.5));
      }
    }

    // 选中描边
    if (selected) {
      const r = layout.rects.find((x) => x.item === selected);
      if (r) {
        F.strokeStyle = '#5F92FF';
        F.lineWidth = 2;
        F.strokeRect(r.x + 1, r.y + 1, Math.max(0, r.w - 2), Math.max(0, r.h - 2));
      }
    }
  }

  /* --------------------------- 动画循环 --------------------------- */

  function needAnimation(): boolean {
    if (REDUCED_MOTION?.matches) return false;
    if (hot.length) return true;
    const p = performance.now() - enterStart;
    return p < ENTER_MS;
  }

  function frame(now: number): void {
    if (destroyed) return;
    const p = Math.min(1, (now - enterStart) / ENTER_MS);
    if (p < 1) {
      drawBase(p);
      lastProgress = p;
    } else if (lastProgress < 1) {
      /*
       * 后台标签页冻结 rAF 的修复（热力图「黑屏只剩几个框」的根因）：
       * setData 时页面在后台 → drawBase(0) 全黑 → rAF 被浏览器冻结，
       * 入场动画停在当时进度；用户切回前台时 now - enterStart 早已超过
       * ENTER_MS，此分支原先直接跳过重绘 —— base 永远停留在低进度帧，
       * 只剩 FX 层的极值呼吸框可见。这里补一次最终态绘制。
       */
      drawBase(1);
      lastProgress = 1;
    }
    drawFx(now);
    if (needAnimation()) {
      raf = requestAnimationFrame(frame);
    } else {
      raf = 0;
    }
  }

  function startLoop(): void {
    if (raf) return;
    raf = requestAnimationFrame(frame);
  }

  /* --------------------------- 命中测试 --------------------------- */

  function hitTest(x: number, y: number): HeatItem | null {
    // 逆序遍历：后绘制的小块在上层
    for (let i = layout.rects.length - 1; i >= 0; i--) {
      const r = layout.rects[i];
      if (r.w <= 0 || r.h <= 0) continue;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.item;
    }
    return null;
  }

  /* ---------------------------- 事件 ---------------------------- */

  const onMove = (e: MouseEvent): void => {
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

  const onLeave = (): void => {
    hover = null;
    if (!raf) drawFx(performance.now());
    opts.onHover?.(null, 0, 0);
  };

  const onClick = (e: MouseEvent): void => {
    const rect = host.getBoundingClientRect();
    const it = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    selected = it;
    if (!raf) drawFx(performance.now());
    opts.onSelect?.(it);
  };

  base.addEventListener('mousemove', onMove);
  base.addEventListener('mouseleave', onLeave);
  base.addEventListener('click', onClick);

  /*
   * 页面切到后台时 rAF 冻结：入场动画未完成就直接跳到终态，
   * 从源头避免「后台加载 → 回前台黑屏」（与 frame 里的补绘双保险）。
   */
  const onVisChange = () => {
    if (destroyed || document.hidden) return;
    if (lastProgress < 1) {
      drawBase(1);
      lastProgress = 1;
    }
  };
  document.addEventListener('visibilitychange', onVisChange);

  /* ---------------------------- 尺寸 ---------------------------- */

  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
      if (destroyed) return;
      if (measure()) {
        relayout();
        enterStart = performance.now();
        // 尺寸变化会重画并重新播放入场动画，进度标记必须同步回退，
        // 否则 rAF 被冻结时 visibilitychange 会误以为已经画过终态。
        const final = REDUCED_MOTION?.matches ? 1 : 0;
        drawBase(final);
        lastProgress = final;
        startLoop();
      }
    })
    : null;
  ro?.observe(host);

  /* ---------------------------- 对外 ---------------------------- */

  return {
    setData(nextGroups: HeatGroup[], nextItems: HeatItem[]): void {
      groups = nextGroups;
      items = nextItems;
      measure();
      relayout();
      enterStart = performance.now();
      const final = REDUCED_MOTION?.matches ? 1 : 0;
      drawBase(final);
      lastProgress = final;
      if (REDUCED_MOTION?.matches) drawFx(performance.now());
      startLoop();
    },

    resize(): void {
      if (measure()) {
        relayout();
        drawBase(1);
        lastProgress = 1;
        drawFx(performance.now());
      }
    },

    destroy(): void {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisChange);
      base.removeEventListener('mousemove', onMove);
      base.removeEventListener('mouseleave', onLeave);
      base.removeEventListener('click', onClick);
      base.remove();
      fx.remove();
    },
  };
}
