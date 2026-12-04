/**
 * 图表 API 直接调用测试（Node）。
 * ------------------------------------------------------------------
 * 目的：把 src/chart 的导出函数纳入功能点矩阵，而不是只靠浏览器"画布非空"间接判断。
 * 方式：esbuild 把 10 个图表模块 bundle 成可被 V8 追踪的 .mjs，配合最小 canvas/DOM mock。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 完整 canvas 2D stub：覆盖图表模块用到的全部成员 */
function makeCtx() {
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', globalAlpha: 1,
    textAlign: 'left', textBaseline: 'top', lineCap: 'butt', lineJoin: 'miter',
    canvas: { width: 800, height: 600 },
    setTransform() {}, resetTransform() {}, save() {}, restore() {},
    translate() {}, scale() {}, rotate() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {},
    rect() {}, clip() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    fill() {}, stroke() {}, fillText() {}, strokeText() {},
    measureText: (t) => ({ width: String(t).length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    setLineDash() {}, getLineDash: () => [], drawImage() {},
  };
}

const ctx = makeCtx();

/** 事件监听器容器，便于在测试中主动派发事件 */
function makeEl() {
  const listeners = new Map();
  return {
    listeners,
    style: {}, width: 600, height: 250,
    clientWidth: 600, clientHeight: 250,
    offsetLeft: 0, offsetTop: 0,
    parentElement: { appendChild() {}, removeChild() {} },
    textContent: '',
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 250, right: 600, bottom: 250 }),
    appendChild() {}, removeChild() {}, setAttribute() {}, append() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) ?? [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    fire(type, ev = {}) {
      for (const fn of listeners.get(type) ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
    },
  };
}

globalThis.document = {
  createElement: () => makeEl(),
  createElementNS: () => makeEl(),
  createTextNode: (t) => ({ textContent: String(t) }),
};
globalThis.window = {
  devicePixelRatio: 1,
  matchMedia: () => ({ matches: true }),
  addEventListener() {}, removeEventListener() {},
};
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.getComputedStyle = () => ({ position: 'relative' });

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, '.cov');
mkdirSync(tmp, { recursive: true });
const entry = join(tmp, 'chart-entry.ts');
const modules = ['theme', 'scales', 'candles', 'drawing', 'intraday', 'tradeChart', 'plan', 'chart', 'stage', 'selftest'];
writeFileSync(entry, modules.map((m) => `export * as ${m} from '../src/chart/${m}.ts';`).join('\n'));

const built = buildSync({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  write: false,
  logLevel: 'silent',
});
const out = join(tmp, 'chart-api.mjs');
writeFileSync(out, built.outputFiles[0].text);
const api = await import(`${pathToFileURL(out).href}?t=${Date.now()}`);

const bar = (over = {}) => ({
  t: 1, open: 10, high: 12, low: 9.5, close: 11,
  volume: 1000, amount: 11000, pct: 0, turnover: 1.2, ...over,
});
const bars = [bar(), bar({ t: 2, open: 11, high: 13, low: 10.5, close: 12 })];
const spec = { bars, overlays: [], subPanes: [], style: 'hollow', showVolume: true, showGrid: true, theme: 'dark' };
const minute = [
  { t: '0930', price: 10, avg: 10, vol: 100, amount: 100000 },
  { t: '0931', price: 10.5, avg: 10.2, vol: 120, amount: 126000 },
];
const d = {
  code: '600519', minute,
  fund: [
    { t: '0930', main: 1e6, super_big: 2e5, big: 3e5, mid: 4e5, small: 1e5 },
    { t: '0931', main: 2e6, super_big: 4e5, big: 5e5, mid: 6e5, small: 5e4 },
  ],
  quote: { turnover_pct: 2, outer: 5000, inner: 4000 },
};

test('themeOf / withAlpha 返回合法主题与 rgba', () => {
  assert.ok(api.theme.themeOf('dark').grid);
  assert.equal(api.theme.withAlpha('#ff0000', 0.5), 'rgba(255,0,0,0.5)');
});

test('clamp / isValidBar / priceRange / makeGeom / makeGeomFrom', () => {
  assert.equal(api.scales.clamp(5, 0, 3), 3);
  assert.equal(api.scales.isValidBar(bars[0]), true);
  assert.equal(api.scales.isValidBar(null), false);
  assert.ok(api.scales.priceRange(bars, 0, 2).lo > 0);
  const geom = api.scales.makeGeom({ x: 0, y: 0, w: 400, h: 200 }, bars, 0, 2);
  assert.ok(geom.xOf(0) >= 0);
  assert.ok(api.scales.makeGeomFrom({ x: 0, y: 0, w: 400, h: 200 }, bars, 0, 2, 9, 13));
});

test('bodyWidth / drawCandles / drawAreaChart / drawVolume 均可执行', () => {
  assert.ok(api.candles.bodyWidth(10) > 0);
  const geom = api.scales.makeGeom({ x: 0, y: 0, w: 400, h: 200 }, bars, 0, 2);
  const theme = api.theme.themeOf('dark');
  api.candles.drawCandles(ctx, geom, 'hollow', theme);
  api.candles.drawCandles(ctx, geom, 'ohlc', theme);
  api.candles.drawAreaChart(ctx, geom, theme);
  api.candles.drawVolume(ctx, api.scales.makeGeomFrom({ x: 0, y: 0, w: 400, h: 100 }, bars, 0, 2, 0, 2000), theme);
});

test('drawing 十项工具函数可执行', () => {
  const dr = { id: 'd1', type: 'line', x: 0, y: 0, x2: 10, y2: 10 };
  const theme = api.theme.themeOf('dark');
  assert.ok(api.drawing.newDrawingId());
  assert.equal(api.drawing.parseDrawings(api.drawing.serializeDrawings([dr])).length, 1);
  assert.ok(api.drawing.drawingBounds(dr).w > 0);
  assert.equal(api.drawing.distToSeg(0, 0, 0, 0, 10, 10), 0);
  assert.equal(api.drawing.hitTestDrawing(dr, 5, 5), true);
  assert.ok(api.drawing.buildDrawing('line', 0, 0, 10, 10));
  assert.ok(api.drawing.applyGrab(dr, 'move', { dx: 1, dy: 2 }));
  api.drawing.drawDrawing(ctx, dr, theme);
  const layer = api.drawing.createDrawingLayer(makeEl(), () => null);
  assert.ok(layer);
  layer.destroy?.();
});

test('intraday 四项函数可执行', () => {
  assert.ok(api.intraday.intradayAvg(bars).length === 2);
  assert.ok(api.intraday.intradayBounds(bars, 10).hi >= 10);
  assert.equal(api.intraday.drawIntraday(makeEl(), bars, { prevClose: 10, theme: 'dark' }), true);
  const off = api.intraday.attachIntradayHover(makeEl(), bars, { prevClose: 10, theme: 'dark' }, makeEl());
  off();
});

test('tradeChart 三个 SVG 渲染函数可执行', () => {
  assert.ok(api.tradeChart.renderMinuteChart(minute, 10));
  assert.ok(api.tradeChart.renderSubchart('volfs', d));
  assert.ok(api.tradeChart.renderSubchart('day5', d, [{ date: '2024-01-02', main_net: 1e4 }]));
  assert.ok(api.tradeChart.renderHistMinuteChart(minute));
});

test('plan 三项：planSeries / drawChanOverlay / buildChartSpec', () => {
  assert.equal(api.plan.planSeries('macd', { id: 'macd', values: [[1], [2], [3]] }, undefined, 'dark').length, 3);
  api.plan.drawChanOverlay(ctx,
    { xOf: (i) => i * 10, yOf: (p) => p },
    { px: (e) => e, ln: (e) => e },
    { bis: [], duanduans: [], zhongshus: [], tradePoints: [] }, 'dark');
  const builtSpec = api.plan.buildChartSpec(bars, [], 'hollow', { theme: 'dark', allowed: () => false });
  assert.equal(builtSpec.bars.length, 2);
});

test('chart.computeLayout 与 createChart 全链路', () => {
  const layout = api.chart.computeLayout(800, 600, spec);
  assert.ok(layout.main.w > 0);
  const handle = api.chart.createChart(makeEl(), { style: 'hollow', showVolume: false, theme: 'dark' });
  handle.setData(bars);
  handle.setSpec({ overlays: [], subPanes: [] });
  assert.ok(handle.getGeom());
  handle.destroy();
});

test('stage.createStage 与八类指针事件派发', () => {
  const container = makeEl();
  const stage = api.stage.createStage(container, { interactive: true, animated: false });
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'wheel', 'click', 'dblclick', 'contextmenu']) {
    container.fire(type, { clientX: 10, clientY: 10, pointerId: 1, deltaY: 10, button: 0 });
  }
  stage.destroy();
});

test('runChartSelfTest 返回 ok', () => {
  const result = api.selftest.runChartSelfTest();
  assert.equal(result.ok, true, result.details.join('; '));
});
