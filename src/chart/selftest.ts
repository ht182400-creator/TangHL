/**
 * 图表引擎自检
 * ------------------------------------------------------------------
 * 全部断言基于纯函数，不依赖真实 DOM：
 *   · 价格区间计算（padding 规则）
 *   · idxOf / xOf / yOf / priceOf 互逆性
 *   · 蜡烛实体宽度 bodyW 计算
 *   · 四种 K 线样式在给定 bars 上不抛异常（用最小 stub 模拟 canvas 上下文）
 *   · 绘图模型序列生成 / 序列化往返 / 命中测试 / 抓取变换
 *
 * 可在 Node 下直接运行（编译到 CJS 后 node xxx.js 即可）。
 */

import type { Bar } from '../core/types';
import { makeGeom, priceRange, isValidBar } from './scales';
import { bodyWidth, drawCandles, drawVolume } from './candles';
import {
  applyGrab,
  buildDrawing,
  createDrawingLayer,
  drawingBounds,
  hitTestDrawing,
  parseDrawings,
  serializeDrawings,
  type Drawing,
} from './drawing';
import { DARK_THEME } from './theme';
import { createStage } from './stage';
import { createChart, computeLayout } from './chart';
import { intradayAvg, intradayBounds } from './intraday';

/* ============================ stub canvas ============================ */

interface StubCalls {
  fillRect: number;
  stroke: number;
  fill: number;
  fillText: number;
}

interface StubCtx extends CanvasRenderingContext2D {
  calls: StubCalls;
}

/** 最小可用的 Canvas 2D 上下文替身 */
function makeStubCtx(): StubCtx {
  const calls: StubCalls = { fillRect: 0, stroke: 0, fill: 0, fillText: 0 };
  const ctx = {
    calls,
    canvas: { width: 800, height: 600 },
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '10px sans-serif',
    globalAlpha: 1,
    textAlign: 'left',
    textBaseline: 'top',
    lineCap: 'butt',
    lineJoin: 'miter',
    setTransform() {},
    resetTransform() {},
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    ellipse() {},
    rect() {},
    clip() {},
    fillRect() {
      calls.fillRect++;
    },
    strokeRect() {},
    clearRect() {},
    fill() {
      calls.fill++;
    },
    stroke() {
      calls.stroke++;
    },
    fillText() {
      calls.fillText++;
    },
    strokeText() {},
    measureText(t: string) {
      return { width: String(t).length * 6 } as TextMetrics;
    },
    createLinearGradient() {
      return { addColorStop() {} } as unknown as CanvasGradient;
    },
    setLineDash() {},
    getLineDash() {
      return [] as number[];
    },
    drawImage() {},
  };
  return ctx as unknown as StubCtx;
}

/* ============================ 测试数据 ============================ */

function makeBars(n: number): Bar[] {
  const out: Bar[] = [];
  const base = Date.UTC(2024, 0, 2, 1, 30);
  let price = 10;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = open + (Math.sin(i / 3) * 0.6 + (i % 5 === 0 ? 0.35 : -0.12));
    const high = Math.max(open, close) + 0.22;
    const low = Math.min(open, close) - 0.19;
    out.push({
      t: base + i * 86400000,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 37,
      amount: (1000 + i * 37) * close,
      pct: ((close - open) / open) * 100,
      turnover: 1.2,
    });
    price = close;
  }
  return out;
}

/* ============================ 自检 ============================ */

/**
 * 执行图表引擎自检。
 * @returns ok 是否全部通过，details 为逐条结果说明
 */
export function runChartSelfTest(): { ok: boolean; details: string[] } {
  const details: string[] = [];
  let ok = true;

  const check = (name: string, cond: boolean, extra?: string): void => {
    if (cond) {
      details.push(`PASS  ${name}`);
    } else {
      ok = false;
      details.push(`FAIL  ${name}${extra ? ` — ${extra}` : ''}`);
    }
  };

  const bars = makeBars(60);

  /* ---------------------- 1. 价格区间 ---------------------- */
  {
    const sample: Bar[] = [
      { t: 1, open: 10, high: 12, low: 10, close: 11, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 2, open: 11, high: 13, low: 9.5, close: 12, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 3, open: 12, high: 11.5, low: 11, close: 11.2, volume: 1, amount: 1, pct: 0, turnover: 0 },
    ];
    const r = priceRange(sample, 0, 3);
    const rawLo = 9.5;
    const rawHi = 13;
    const pad = (rawHi - rawLo) * 0.06;
    check(
      'priceRange: lo = min(low) - padding',
      Math.abs(r.lo - (rawLo - pad)) < 1e-9,
      `期望 ${rawLo - pad}，实际 ${r.lo}`,
    );
    check(
      'priceRange: hi = max(high) + padding',
      Math.abs(r.hi - (rawHi + pad)) < 1e-9,
      `期望 ${rawHi + pad}，实际 ${r.hi}`,
    );

    // 越界区间不应崩溃
    const oob = priceRange(sample, -5, 99);
    check(
      'priceRange: 越界区间仍返回合法值',
      Number.isFinite(oob.lo) && Number.isFinite(oob.hi) && oob.hi > oob.lo,
      JSON.stringify(oob),
    );
    const empty = priceRange([], 0, 10);
    check(
      'priceRange: 空数据兜底',
      Number.isFinite(empty.lo) && Number.isFinite(empty.hi) && empty.hi > empty.lo,
      JSON.stringify(empty),
    );
  }

  /* ---------------------- 1b. 无效 K 线（占位行） ---------------------- */
  // 回归用例：上游偶尔返回 OHLC 全为 0 的占位行（停牌 / 字段缺失）。
  // 它们混进价格区间会把 lo 拉到 0，于是真实价格被压到图表顶部一小块，
  // 表现为「K 线只画在右上角 / 看不全」，而且没有任何报错。
  {
    const withZeros: Bar[] = [
      { t: 1, open: 10, high: 12, low: 10, close: 11, volume: 1, amount: 1, pct: 0, turnover: 0 },
      { t: 2, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 3, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 4, open: 11, high: 13, low: 9.5, close: 12, volume: 1, amount: 1, pct: 0, turnover: 0 },
    ];
    const r = priceRange(withZeros, 0, 4);
    check(
      'priceRange: 占位行（收盘价 0）不得把价格下界拉到 0',
      r.lo > 0,
      `lo=${r.lo.toFixed(4)} hi=${r.hi.toFixed(4)}`,
    );
    check(
      'isValidBar: 收盘价非正 / 非有限的行判为无效',
      !isValidBar(withZeros[1]) && isValidBar(withZeros[0]) && !isValidBar(null),
      '零价行无效、正常行有效',
    );

    // 画蜡烛时也要跳过无效行：否则会画出一条贴着价格轴底部的零线
    const geomAll = makeGeom({ x: 0, y: 0, w: 400, h: 200 }, withZeros, 0, 4);
    const ctxAll = makeStubCtx();
    drawCandles(ctxAll, geomAll, 'hollow', DARK_THEME);
    const ctxOnly = makeStubCtx();
    drawCandles(
      ctxOnly,
      makeGeom({ x: 0, y: 0, w: 400, h: 200 }, [withZeros[0], withZeros[3]], 0, 2),
      'hollow',
      DARK_THEME,
    );
    check(
      'drawCandles: 占位行不绘制（只画有效 K 线）',
      ctxAll.calls.fillRect === ctxOnly.calls.fillRect && ctxOnly.calls.fillRect > 0,
      `含占位行 ${ctxAll.calls.fillRect} 次 == 仅有效行 ${ctxOnly.calls.fillRect} 次`,
    );
  }

  /* ---------------------- 2. 几何互逆性 ---------------------- */
  {
    const rect = { x: 10, y: 20, w: 600, h: 300 };
    const geom = makeGeom(rect, bars, 5, 45);

    check(
      'geom: bw = w / (i1 - i0)',
      Math.abs(geom.bw - 600 / 40) < 1e-9,
      `实际 ${geom.bw}`,
    );

    let idxOk = true;
    for (let i = geom.i0; i < geom.i1; i++) {
      if (geom.idxOf(geom.xOf(i)) !== i) {
        idxOk = false;
        break;
      }
    }
    check('geom: idxOf(xOf(i)) === i', idxOk);

    let priceOk = true;
    for (const p of [9.5, 10.25, 11.75, 13]) {
      if (Math.abs(geom.priceOf(geom.yOf(p)) - p) > 1e-9) {
        priceOk = false;
        break;
      }
    }
    check('geom: priceOf(yOf(p)) === p', priceOk);

    let xOk = true;
    for (let i = geom.i0; i < geom.i1; i++) {
      const expect = rect.x + (i - geom.i0 + 0.5) * geom.bw;
      if (Math.abs(geom.xOf(i) - expect) > 1e-9) {
        xOk = false;
        break;
      }
    }
    check('geom: xOf(i) = x + (i - i0 + 0.5) * bw', xOk);

    // idxOf 必须夹紧在可见区间内
    check(
      'geom: idxOf 越界夹紧',
      geom.idxOf(-9999) === geom.i0 && geom.idxOf(999999) === geom.i1 - 1,
      `${geom.idxOf(-9999)} / ${geom.idxOf(999999)}`,
    );

    // yOf / priceOf 的单调性
    const yTop = geom.yOf(geom.hi);
    const yBottom = geom.yOf(geom.lo);
    check(
      'geom: 价格越高纵坐标越小',
      yTop < yBottom && Math.abs(yTop - geom.y) < 1e-9,
      `${yTop} / ${yBottom}`,
    );
  }

  /* ---------------------- 3. 蜡烛宽度 ---------------------- */
  {
    const cases: [number, number][] = [
      [10, 7],
      [3, 2],
      [1, 1],
      [0.5, 1],
      [20, 14],
      [2, 1],
    ];
    let okw = true;
    for (const [bw, expect] of cases) {
      const got = bodyWidth(bw);
      const formula = Math.max(1, Math.floor(bw - Math.max(1, bw * 0.3)));
      if (got !== expect || got !== formula) {
        okw = false;
        details.push(`      bodyWidth(${bw}) = ${got}，期望 ${expect}`);
      }
    }
    check('candles: bodyW = max(1, floor(bw - max(1, bw*0.3)))', okw);
  }

  /* ---------------------- 4. 四种样式渲染 ---------------------- */
  {
    const rect = { x: 0, y: 0, w: 800, h: 360 };
    const geom = makeGeom(rect, bars, 0, bars.length);
    const styles = ['hollow', 'ohlc', 'area', 'hidden'] as const;
    let renderOk = true;
    let hiddenCalls = 0;

    for (const st of styles) {
      const ctx = makeStubCtx();
      try {
        drawCandles(ctx, geom, st, DARK_THEME, { bg: DARK_THEME.canvasBg });
      } catch (err) {
        renderOk = false;
        details.push(`      样式 ${st} 抛异常：${(err as Error).message}`);
      }
      if (st === 'hidden') {
        hiddenCalls = ctx.calls.fillRect;
      }
      // 成交量副区同样不应抛异常（单独计数，不污染蜡烛的断言）
      const vctx = makeStubCtx();
      try {
        drawVolume(vctx, geom, DARK_THEME);
      } catch (err) {
        renderOk = false;
        details.push(`      成交量绘制抛异常：${(err as Error).message}`);
      }
    }
    check('candles: 四种样式渲染均不抛异常', renderOk);
    check(
      'candles: hidden 样式不绘制任何蜡烛',
      hiddenCalls === 0,
      `fillRect 次数 = ${hiddenCalls}`,
    );

    // 空心蜡烛：阳线应比阴线多一次「掏空」填充
    const upBar: Bar = {
      t: 1, open: 10, high: 12, low: 9.8, close: 11.5,
      volume: 100, amount: 100, pct: 15, turnover: 1,
    };
    const downBar: Bar = {
      t: 2, open: 11.5, high: 11.6, low: 10, close: 10.2,
      volume: 100, amount: 100, pct: -11, turnover: 1,
    };
    const single = makeGeom({ x: 0, y: 0, w: 200, h: 200 }, [upBar], 0, 1);
    const upCtx = makeStubCtx();
    drawCandles(upCtx, single, 'hollow', DARK_THEME, { bg: DARK_THEME.canvasBg });
    const singleDown = makeGeom({ x: 0, y: 0, w: 200, h: 200 }, [downBar], 0, 1);
    const downCtx = makeStubCtx();
    drawCandles(downCtx, singleDown, 'hollow', DARK_THEME, { bg: DARK_THEME.canvasBg });
    check(
      'candles: 阳线掏空比阴线多一次填充',
      upCtx.calls.fillRect === downCtx.calls.fillRect + 1,
      `阳线 ${upCtx.calls.fillRect} / 阴线 ${downCtx.calls.fillRect}`,
    );
  }

  /* ---------------------- 5. 绘图模型 ---------------------- */
  {
    const line = buildDrawing('line', 10, 20, 30, 40);
    check(
      'drawing: buildDrawing 生成正确的类型与端点',
      line.type === 'line' && line.x === 10 && line.y === 20 && line.x2 === 30 && line.y2 === 40,
      JSON.stringify(line),
    );

    const pencil = buildDrawing('pencil', 1, 2, 3, 4);
    check(
      'drawing: 铅笔生成 points 序列',
      Array.isArray(pencil.points) && pencil.points.length === 2,
      JSON.stringify(pencil.points),
    );

    const text = buildDrawing('text', 0, 0, 0, 0);
    check('drawing: 文字工具带默认文本', typeof text.text === 'string' && !!text.text);

    // 序列化 / 反序列化往返
    const list: Drawing[] = [line, pencil, text];
    const round = parseDrawings(serializeDrawings(list));
    check(
      'drawing: 序列化往返一致',
      round.length === 3 &&
        round[0].type === 'line' &&
        round[0].x2 === 30 &&
        round[1].points?.length === 2 &&
        round[2].text === text.text,
      JSON.stringify(round),
    );
    check(
      'drawing: 非法序列化输入不抛异常',
      Array.isArray(parseDrawings('not-json')) && parseDrawings('not-json').length === 0,
    );

    // 命中测试：直线从 (10,20) 到 (30,40)，中点 (20,30) 在线上
    check('drawing: 直线命中测试', hitTestDrawing(line, 20, 30) === true);
    check('drawing: 直线未命中', hitTestDrawing(line, 20, 20) === false);
    const rectD = buildDrawing('rect', 0, 0, 100, 50);
    check('drawing: 矩形命中测试', hitTestDrawing(rectD, 50, 25) === true);
    const b = drawingBounds(rectD);
    check(
      'drawing: 包围盒计算',
      b.x === 0 && b.y === 0 && b.w === 100 && b.h === 50,
      JSON.stringify(b),
    );

    // 抓取：移动 / 缩放 / 旋转
    const moved = applyGrab(line, 'move', { dx: 5, dy: -3 });
    check(
      'drawing: 抓取移动',
      moved.x === 15 && moved.y === 17 && moved.x2 === 35 && moved.y2 === 37,
      JSON.stringify(moved),
    );
    const scaled = applyGrab(rectD, 'scale', {
      dx: 50,
      dy: 50,
      anchor: [0, 0],
      handle: [100, 50],
    });
    check(
      'drawing: 抓取缩放',
      Math.abs((scaled.x2 ?? -1) - 150) < 1e-9 && Math.abs((scaled.y2 ?? -1) - 100) < 1e-9,
      JSON.stringify(scaled),
    );
    const rotated = applyGrab(line, 'rotate', { angle: Math.PI / 4 });
    check(
      'drawing: 抓取旋转写入 rotation',
      typeof rotated.rotation === 'number' && Math.abs(rotated.rotation - Math.PI / 4) < 1e-9,
    );
  }

  /* ---------------------- 6. 舞台重绘时机 ---------------------- */
  // 回归用例：开启「减少动态效果」时舞台不跑 rAF 循环，
  // 此时 invalidate() 必须立刻补一帧，否则数据到达后画面停在空帧上。
  {
    const g = globalThis as unknown as Record<string, unknown>;
    const savedDoc = g.document;
    const savedWin = g.window;
    const savedRaf = g.requestAnimationFrame;
    const savedCancel = g.cancelAnimationFrame;
    const savedRO = g.ResizeObserver;

    const ctxStub = makeStubCtx();
    const container = {
      style: { position: '' } as Record<string, string>,
      clientWidth: 600,
      clientHeight: 250,
      appendChild() {},
      removeChild() {},
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({
        width: 600,
        height: 250,
        left: 0,
        top: 0,
        right: 600,
        bottom: 250,
      }),
      getContext: () => ctxStub,
    };

    let rafCalls = 0;
    g.document = {
      createElement: () => ({
        style: {},
        width: 0,
        height: 0,
        getContext: () => ctxStub,
        addEventListener() {},
        removeEventListener() {},
      }),
    };
    g.window = {
      devicePixelRatio: 2,
      // 开启「减少动态效果」：舞台不会启动 rAF 循环
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
      removeEventListener() {},
    };
    g.requestAnimationFrame = () => {
      rafCalls++;
      return 0;
    };
    g.cancelAnimationFrame = () => {};
    g.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };

    try {
      const stage = createStage(container as unknown as HTMLElement, { animated: true });
      let paints = 0;
      stage.onPaint(() => {
        paints++;
      });
      const afterStart = paints;
      stage.invalidate();
      check(
        'stage: 减少动态效果时 invalidate 必须立即补帧',
        paints > afterStart,
        `start 后 ${afterStart} 次，invalidate 后 ${paints} 次`,
      );
      check(
        'stage: 减少动态效果时不启动 rAF 循环',
        rafCalls === 0,
        `rAF 调用 ${rafCalls} 次`,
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

  /* ---------------------- 7. 数据到达后必须画出蜡烛 ---------------------- */
  {
    const g = globalThis as unknown as Record<string, unknown>;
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
        addEventListener() {},
        removeEventListener() {},
      }),
    };
    g.window = {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
      removeEventListener() {},
    };
    g.requestAnimationFrame = () => 0;
    g.cancelAnimationFrame = () => {};
    g.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };

    try {
      const container = {
        style: { position: '' } as Record<string, string>,
        clientWidth: 600,
        clientHeight: 250,
        appendChild() {},
        removeChild() {},
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({
          width: 600,
          height: 250,
          left: 0,
          top: 0,
          right: 600,
          bottom: 250,
        }),
        getContext: () => ctxStub,
      };
      const chart = createChart(container as unknown as HTMLElement, {
        style: 'hollow',
        showVolume: true,
        theme: 'dark',
      });
      const before = ctxStub.calls.fill + ctxStub.calls.stroke;
      chart.setData(bars);
      chart.setSpec({
        bars,
        overlays: [],
        subPanes: [],
        style: 'hollow',
        showVolume: true,
        showGrid: true,
        theme: 'dark',
      });
      const after = ctxStub.calls.fill + ctxStub.calls.stroke;
      check(
        'chart: setData 后必须重绘出蜡烛（不能停在空帧）',
        after > before,
        `绘制调用 ${before} → ${after}`,
      );
      const range = chart.getRange();
      check(
        'chart: setData 后默认显示末尾若干根 K 线',
        range.i1 === bars.length && range.i1 - range.i0 > 1,
        JSON.stringify(range),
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

  /* ---------------------- 8. 绘图层创建不得触发 TDZ ---------------------- */
  // 回归用例：绘图层内部的 requestAnimationFrame 调度变量曾声明在
  // syncSize() 首次调用之后，导致 createDrawingLayer() 同步调用时
  // 抛出「Cannot access before initialization」，整个绘图页白屏。
  {
    const g = globalThis as unknown as Record<string, unknown>;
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
        addEventListener() {},
        removeEventListener() {},
      }),
    };
    g.window = {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
      removeEventListener() {},
    };
    let rafCalls = 0;
    g.requestAnimationFrame = () => {
      rafCalls++;
      return 0;
    };
    g.cancelAnimationFrame = () => {};
    g.ResizeObserver = class {
      observe() {}
      disconnect() {}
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
        addEventListener() {},
        removeEventListener() {},
      };
      let err: unknown = null;
      let layer: ReturnType<typeof createDrawingLayer> | null = null;
      try {
        layer = createDrawingLayer(canvasStub as unknown as HTMLCanvasElement, () => null);
      } catch (e) {
        err = e;
      }
      check(
        'chart: createDrawingLayer 不得抛异常（TDZ 回归）',
        err === null,
        err ? `异常：${(err as Error).message}` : '创建成功',
      );
      check(
        'chart: 绘图层创建后应已调度一帧',
        err === null && rafCalls > 0,
        `rAF 调用 ${rafCalls} 次`,
      );

      /* -------------- 9. 图形集合变化必须回调外部刷新计数 -------------- */
      // 回归用例：绘图页「共 N 个图形」计数曾恒为 0——
      // 绘图层完成绘制后没有通知页面层刷新计数。
      if (layer) {
        let changed = 0;
        layer.setOnChange(() => {
          changed++;
        });
        layer.add(buildDrawing('rect', 10, 10, 60, 40, { id: 'selftest_rect' }));
        const afterAdd = changed;
        layer.undo();
        const afterUndo = changed;
        layer.add(buildDrawing('rect', 10, 10, 60, 40, { id: 'selftest_rect_2' }));
        layer.clear();
        const afterClear = changed;
        check(
          'chart: 绘图层 add/undo/clear 均应触发 onChange（计数回归）',
          afterAdd === 1 && afterUndo === 2 && afterClear === 4,
          `add=${afterAdd} undo=${afterUndo} clear=${afterClear}`,
        );
        check(
          'chart: 撤销后图形数应回落到 0',
          layer.list().length === 0,
          `剩余 ${layer.list().length} 个`,
        );
      } else {
        check('chart: 绘图层 add/undo/clear 均应触发 onChange（计数回归）', false, '绘图层未创建');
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

  /* ---------------- 10. 当日分时均价线 ---------------- */
  {
    /*
     * 均价线 = 累计成交额 ÷ 累计成交股数。
     * 成交量单位是「手」→ 必须 ×100 才是股数，
     * 否则均价会差 100 倍（这正是「均价线跑到图外」的根因）。
     * 另外：缺成交额/成交量的根必须给 null，**不能用 0 冒充均价**
     * —— 0 会被读成「均价跌到 0 元」。
     */
    const mk = (t: number, close: number, volume: number, amount: number): Bar => ({
      t,
      open: close,
      high: close,
      low: close,
      close,
      volume,
      amount,
      pct: 0,
      turnover: 0,
    });
    const t0 = Date.UTC(2026, 10, 20, 1, 35);
    const avgs = intradayAvg([
      mk(t0, 10, 100, 100 * 100 * 10), // 100 手 @ 10 元 → 均价 10
      mk(t0 + 300000, 12, 100, 100 * 100 * 12), // 累计 200 手 / 220000 元 → 11
      mk(t0 + 600000, 12, 0, 0), // 缺量缺额 → null
    ]);
    check(
      'chart: 均价线按「累计成交额 ÷ 累计成交股数」计算',
      avgs[0] === 10 && avgs[1] === 11,
      `前两根 ${avgs[0]} / ${avgs[1]}`,
    );
    check(
      'chart: 缺成交额/成交量时均价为 null 而不是 0',
      avgs[2] === null,
      `第三根 ${String(avgs[2])}`,
    );

    // 成交量单位是「手」：100 手 = 10000 股，均价才等于价格
    check(
      'chart: 成交量按「手」换算成股（否则均价差 100 倍）',
      Math.abs((avgs[0] as number) - 10) < 1e-9,
      `均价 ${avgs[0]}（价格 10）`,
    );
  }

  /* ---------------- 10b. 分时纵轴取真实高低边界 ---------------- */
  {
    const t0 = Date.UTC(2026, 10, 20, 1, 35);
    const bars: Bar[] = [
      { t: t0, open: 10.5, high: 11.2, low: 9.8, close: 10.8, volume: 100, amount: 108000, pct: 0, turnover: 0 },
      { t: t0 + 300000, open: 10.8, high: 11.5, low: 10.6, close: 11.4, volume: 80, amount: 91200, pct: 0, turnover: 0 },
    ];
    const b = intradayBounds(bars, 10.92);
    check(
      'chart: 分时边界取真实最高/最低并把昨收纳入',
      Math.abs(b.hi - 11.5) < 1e-9 && Math.abs(b.lo - 9.8) < 1e-9,
      `hi=${b.hi.toFixed(2)} lo=${b.lo.toFixed(2)}`,
    );
    const c = intradayBounds(
      [{ t: t0, open: 11, high: 11, low: 11, close: 11, volume: 1, amount: 11, pct: 0, turnover: 0 }],
      10.92,
    );
    check(
      'chart: 分时边界极值相等时自动展开，避免除以 0',
      c.hi > c.lo,
      `hi=${c.hi.toFixed(2)} lo=${c.lo.toFixed(2)}`,
    );
  }

  /* ---------------- 11. 副图不得挤出画布（脚本副图 + 小窗格） ---------------- */
  {
    /*
     * 回归用例：布局页 16 格时每个窗格画布只有 ~147px 高。
     * 修之前 mainH 有 60px 下限，而 subTotal（80px × N）直接参与相减，
     * 于是「主图 60 + 成交量 36 + 副图 80」= 176px > contentH 129px，
     * 副图被画到画布外、底部日期刻度被盖住。
     */
    const mkSpec = (subCount: number, showVolume: boolean) => ({
      bars: [],
      overlays: [],
      subPanes: Array.from({ length: subCount }, (_, i) => ({
        title: `副图${i}`,
        height: 80,
        series: [],
      })),
      style: 'hollow' as const,
      showVolume,
      showGrid: true,
      theme: 'dark' as const,
    });

    const cases: { w: number; h: number; subs: number; vol: boolean }[] = [
      { w: 274, h: 147, subs: 1, vol: true },
      { w: 274, h: 147, subs: 3, vol: true },
      { w: 274, h: 147, subs: 4, vol: false },
      { w: 776, h: 813, subs: 4, vol: true },
      { w: 120, h: 60, subs: 2, vol: true },
    ];
    const overflows: string[] = [];
    for (const c of cases) {
      const L = computeLayout(c.w, c.h, mkSpec(c.subs, c.vol));
      const used =
        L.main.h + (L.vol ? L.vol.h : 0) + L.subs.reduce((s, x) => s + x.height, 0);
      if (used > L.contentH + 0.5) {
        overflows.push(`${c.w}×${c.h} subs=${c.subs} → 用了 ${used.toFixed(1)} > ${L.contentH}`);
      }
      // 绘图区不得盖到下一个窗格
      for (let i = 0; i < L.subs.length; i++) {
        const s = L.subs[i];
        if (s.rect.y + s.rect.h > L.contentH + 0.5) {
          overflows.push(`${c.w}×${c.h} 第${i + 1}个副图绘图区越界 ${(s.rect.y + s.rect.h).toFixed(1)}`);
        }
      }
    }
    check(
      'chart: 指标副图不得挤出画布（否则日期刻度被盖住）',
      overflows.length === 0,
      overflows.length ? overflows.join(' | ') : `${cases.length} 组尺寸全部装得下`,
    );

    const tight = computeLayout(274, 147, mkSpec(1, true));
    check(
      'chart: 小窗格装不下时保住主图（≥60px）、保住成交量副区，副图按比例缩',
      tight.main.h >= 60
        && tight.vol !== null
        && tight.vol.h >= 24
        && tight.subs.length === 1
        && tight.subs[0].height >= 20
        && tight.subs[0].height < 80,
      `主图 ${tight.main.h}px / 成交量 ${tight.vol ? tight.vol.h : '无'}px / 副图 ${tight.subs.map((s) => s.height).join('/')}px`,
    );

    const many = computeLayout(274, 147, mkSpec(4, true));
    check(
      'chart: 副图太多时成交量副区让位（副图是用户显式要的）',
      many.vol === null && many.subs.length === 4 && many.subs.every((s) => s.height >= 8),
      `成交量 ${many.vol ? many.vol.h : '已让位'} / 副图 ${many.subs.map((s) => s.height).join('/')}px`,
    );

    const roomy = computeLayout(776, 813, mkSpec(2, true));
    check(
      'chart: 大画布上副图保持原高度（不误缩）',
      roomy.subs.length === 2 && roomy.subs.every((s) => s.height === 80 && s.rect.h === 66),
      `副图 ${roomy.subs.map((s) => `${s.height}/${s.rect.h}`).join(' ')}px`,
    );
  }

  return { ok, details };
}
