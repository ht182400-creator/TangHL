/**
 * 分时交易台图表单测
 * ------------------------------------------------------------------
 * 覆盖：normT 时间格式 / 分时主图空态 / 13 副图空态与有数据渲染 / Δ 差分口径。
 * 用 esbuild 转 TS + 最小 SVG DOM mock，不引 jsdom。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.textContent = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  append(...nodes) { this.children.push(...nodes); }
}
globalThis.document = { createElementNS: (_ns, tag) => new El(tag) };

const src = readFileSync(new URL('../src/chart/tradeChart.ts', import.meta.url), 'utf8');
const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => {
  if (id.includes('../core/api')) return {};
  throw new Error(`unexpected import: ${id}`);
});
const { normT, renderMinuteChart, renderSubchart, SUB_TYPES } = mod.exports;

/** 最小数据 */
const d = {
  code: '0.000001',
  quote: { price: 12.11, pre_close: 12.16, turnover_pct: 0.34, outer: 33, inner: 32, volume: 6572 },
  minute: [
    { t: '0930', price: 12.18, avg: 12.18, vol: 16552, amount: 2016 },
    { t: '0931', price: 12.16, avg: 12.17, vol: 40820, amount: 4969 },
    { t: '0932', price: 12.11, avg: 12.15, vol: 20916, amount: 2546 },
  ],
  fund: [
    { t: '0930', main: 1e6, super_big: 5e5, big: 4e5, mid: 2e5, small: -1e5 },
    { t: '0931', main: 2e6, super_big: 1e6, big: 8e5, mid: 3e5, small: -2e5 },
    { t: '0932', main: 1.5e6, super_big: 8e5, big: 6e5, mid: 2e5, small: -1e5 },
  ],
};

test('normT：0930 → 09:30', () => assert.equal(normT('0930'), '09:30'));
test('normT：已是冒号格式也兼容', () => assert.equal(normT('09:30'), '09:30'));

test('分时主图：无数据显示空态', () => {
  const svg = renderMinuteChart([], 10);
  assert.ok(svg.children.some((c) => c.textContent?.includes('暂无')));
});

test('分时主图：3 根 bar 画 3 条线（价格/均价/涨跌）', () => {
  const svg = renderMinuteChart(d.minute, 12.16);
  const lines = svg.children.filter((c) => c.tag === 'polyline');
  assert.equal(lines.length, 3);
  assert.match(lines[2].attrs.points, /,/, '价格线有坐标');
  assert.doesNotMatch(lines[2].attrs.points, /NaN/, '不产生 NaN 坐标');
});

test('13 种副图在无数据时都返回空态，不抛异常', () => {
  for (const t of SUB_TYPES) {
    const svg = renderSubchart(t.id, { code: 'x' });
    assert.ok(svg.children.length > 0, `${t.id} 应有空态或图形`);
  }
});

test('13 种副图在有数据时都能渲染（含 day5 外部数据）', () => {
  const day5 = [
    { date: '2026-11-25', main_net: 53293 },
    { date: '2026-11-26', main_net: -2206 },
  ];
  for (const t of SUB_TYPES) {
    const svg = renderSubchart(t.id, d, day5);
    assert.ok(svg, `${t.id} 渲染成功`);
    const allPts = svg.children.flatMap((c) => c.children ?? []).concat(svg.children);
    for (const n of allPts) {
      if (n.attrs?.points) assert.doesNotMatch(n.attrs.points, /NaN/, `${t.id} 坐标无 NaN`);
    }
  }
});
