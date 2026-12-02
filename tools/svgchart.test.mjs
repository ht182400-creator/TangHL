/**
 * SVG 图表模块单元测试
 * ------------------------------------------------------------------
 * 覆盖：空数据 / 单点 / 负值序列 / 雷达值边界 / 图例 / 越界截断。
 * 用 esbuild 把 TS 源码转成 CJS 字符串后在 Node 中加载（项目已自带 esbuild），
 * 配合最小 DOM mock，避免引入 jsdom 依赖。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/** 最小 DOM mock */
class El {
  constructor() { this.attrs = {}; this.children = []; this.style = { cssText: '' }; this.textContent = ''; this.className = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  append(...nodes) { this.children.push(...nodes); }
}
globalThis.document = {
  createElementNS: () => new El(),
  createElement: () => new El(),
  createTextNode: (t) => ({ text: t }),
};

/** 编译 TS → CJS 并加载导出 */
const src = readFileSync(new URL('../src/ui/svgchart.ts', import.meta.url), 'utf8');
const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, () => { throw new Error('no deps'); });
const { barChart, lineChart, radarChart, chartLegend } = mod.exports;

test('barChart 空数据返回空 svg，不抛异常', () => {
  const svg = barChart([], [{ name: 'A', color: '#fff', values: [1, 2] }]);
  assert.equal(svg.children.length, 0);
});

test('barChart 负值序列生成零轴 + 2 根柱', () => {
  const svg = barChart(['a', 'b'], [{ name: 'A', color: '#fff', values: [-3, 5] }]);
  assert.equal(svg.children.length, 3);
  assert.ok(svg.children.some((c) => c.attrs.height));
});

test('barChart 忽略 null / NaN，不生成柱体', () => {
  const svg = barChart(['a', 'b'], [{ name: 'A', color: '#fff', values: [null, NaN] }]);
  assert.equal(svg.children.length, 0, '无任何有效数值时返回空 svg');
});

test('lineChart 单点序列不画线（至少两个有效点）', () => {
  const svg = lineChart(['a', 'b'], [{ name: 'A', color: '#fff', values: [1, null] }]);
  assert.equal(svg.children.length, 0);
});

test('lineChart 两有效点生成折线', () => {
  const svg = lineChart(['a', 'b'], [{ name: 'A', color: '#fff', values: [1, 3] }]);
  assert.equal(svg.children.length, 1);
  assert.match(svg.children[0].attrs.points, /,/);
});

test('radarChart 少于 3 维返回空 svg', () => {
  assert.equal(radarChart([{ label: 'A', value: 50 }, { label: 'B', value: 60 }]).children.length, 0);
});

test('radarChart 五维生成网格 + 轴线 + 数据多边形 + 标签', () => {
  const svg = radarChart([
    { label: '盈利', value: 100 }, { label: '成长', value: 43.7 }, { label: '偿债', value: 90.5 },
    { label: '现金流', value: 100 }, { label: '运营', value: 25.9 },
  ]);
  assert.equal(svg.children.length, 3 + 5 + 1 + 5, '3 圈网格 + 5 轴线 + 1 数据 + 5 标签');
  assert.ok(svg.children.some((c) => c.textContent === '盈利'));
});

test('radarChart 越界值截断到 0~100，不产生 NaN 坐标', () => {
  const svg = radarChart([
    { label: 'A', value: 999 }, { label: 'B', value: -50 }, { label: 'C', value: null },
  ]);
  const poly = svg.children.find((c) => c.attrs.fill === 'var(--accent)');
  assert.ok(poly);
  assert.doesNotMatch(poly.attrs.points, /NaN/);
});

test('chartLegend 生成图例节点', () => {
  const node = chartLegend([{ name: '营收', color: '#fff' }, { name: '净利', color: '#f59e0b' }]);
  assert.equal(node.children.length, 2);
});
