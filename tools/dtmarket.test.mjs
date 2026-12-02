/**
 * 市场综合面板字段映射单测
 * ------------------------------------------------------------------
 * 覆盖审计发现的字段口径陷阱：margin 是数组（不是对象）、
 * day5_funds 用 main_net（不是 main）、距一年高点用现价计算。
 * 用 esbuild 转 TS + 最小 DOM mock，不引 jsdom。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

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

/** 把 svgchart 的导出也 mock 掉，只测 dtMarket 的字段映射 */
const src = readFileSync(new URL('../src/pages/dtMarket.ts', import.meta.url), 'utf8');
const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => {
  if (id.includes('store')) {
    return {
      el: (tag, attrs = {}, children = []) => ({
        tag, attrs,
        children: children.map((c) => (typeof c === 'string' ? { textContent: c } : c)),
        textContent: '',
      }),
    };
  }
  if (id.includes('svgchart')) return { barChart: () => ({ tag: 'svg' }), chartLegend: () => ({ tag: 'legend' }) };
  if (id.includes('table')) return { fmtAmount: (v) => (v == null ? '—' : String(v)), fmtNum: (v) => String(v), pctClass: () => '' };
  throw new Error(`unexpected import: ${id}`);
});
const { buildStatsCard, buildMarginCard, buildDay5FundCard, buildDtMarketCards } = mod.exports;

/** 递归收集所有 textContent（mock 的 el 不渲染子树，这里看 props） */
function flatten(node) {
  const out = [];
  const walk = (n) => {
    if (n == null) return;
    if (n.textContent) out.push(n.textContent);
    if (n.children) n.children.forEach(walk);
  };
  walk(node);
  return out.join(' | ');
}

test('margin 是数组时取首元素，不显示「暂无」', () => {
  const card = buildMarginCard({
    margin: [{ date: '2026-12-01', rzye: 14451232459, rqye: 336867097, rzrqye: 14788099556, rzyezb: 0.7805 }],
  });
  assert.doesNotMatch(flatten(card), /暂无/);
  assert.match(flatten(card), /2026-12-01/);
});

test('margin 为空数组时显示友好空态', () => {
  assert.match(flatten(buildMarginCard({ margin: [] })), /暂无/);
});

test('day5_funds 用 main_net 字段，不用 main', () => {
  const card = buildDay5FundCard({
    day5_funds: [
      { date: '2026-11-25', main_net: 53293.77 },
      { date: '2026-11-26', main_net: -2206.16 },
    ],
  });
  const txt = flatten(card);
  assert.doesNotMatch(txt, /暂无/);
  assert.match(txt, /2026-11-25/);
  assert.doesNotMatch(txt, /— \| —/, '不应全为空值');
});

test('stats 距一年高点用现价计算（不是恒为 0）', () => {
  const card = buildStatsCard(
    { stats: { pct_60d: 13.97, hi_1y: 1568, lo_1y: 1151.01 } },
    1481.78,
  );
  const txt = flatten(card);
  assert.match(txt, /距一年高点/);
  assert.doesNotMatch(txt, /距一年高点 \| 0/, '不能恒为 0');
});

test('buildDtMarketCards 无数据时每张卡各自降级，不抛异常', () => {
  const cards = buildDtMarketCards(null);
  assert.equal(cards.length, 5);
  cards.forEach((c) => assert.ok(c));
});
