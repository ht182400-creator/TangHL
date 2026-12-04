/**
 * 覆盖率守护测试（纯函数模块）
 * ------------------------------------------------------------------
 * 背景：原 tools/*.test.mjs 用 esbuild transformSync + new Function 加载 TS，
 * V8 coverage 完全追踪不到，导致「92 项全绿」却只有 60% 行覆盖的假象。
 * 本文件改为 esbuild bundle 成临时 .mjs 后动态 import —— 可被 V8 追踪。
 *
 * 覆盖模块（缺陷高发、可独立测试的纯函数层）：
 * - src/core/tableSort.ts       排序
 * - src/pages/table.ts          格式化（fmtPct/fmtNum/fmtOrDash/fmtAmount/pctClass）
 * - src/core/tradeDeskData.ts   资金差分/CSV/K线转换/菜单边界
 * - src/chart/tradeChart.ts     13 副图
 * - src/ui/svgchart.ts          雷达/柱/线
 *
 * 运行：node --experimental-test-coverage --test-coverage-include='.cov-*.mjs' \
 *            --test-coverage-branches=95 --test-coverage-lines=95 --test-coverage-functions=95 \
 *            --test tools/coverage.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 最小 DOM mock：让 SVG 渲染函数可在 Node 下执行并序列化为 outerHTML */
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.textContent = ''; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  append(...nodes) { this.children.push(...nodes); }
  appendChild(node) { this.children.push(node); return node; }
  get outerHTML() {
    const a = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
    return `<${this.tag}${a}>${this.textContent}${this.children.map((c) => c.outerHTML ?? c).join('')}</${this.tag}>`;
  }
}
globalThis.document = {
  createElementNS: (_ns, tag) => new El(tag),
  createElement: (tag) => new El(tag),
  createTextNode: (text) => ({ textContent: String(text), outerHTML: String(text) }),
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, '.cov');
mkdirSync(tmp, { recursive: true });

/** bundle TS 入口为可被 V8 追踪的 .mjs */
function bundle(entry, outName) {
  const r = buildSync({
    entryPoints: [join(root, entry)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    write: false,
    logLevel: 'silent',
  });
  const path = join(tmp, outName);
  writeFileSync(path, r.outputFiles[0].text);
  return import(`${pathToFileURL(path).href}?t=${Date.now()}`);
}

const sort = await bundle('src/core/tableSort.ts', 'sort.mjs');
const fmt = await bundle('src/core/format.ts', 'fmt.mjs');
const data = await bundle('src/core/tradeDeskData.ts', 'data.mjs');
const chart = await bundle('src/chart/tradeChart.ts', 'chart.mjs');
const svg = await bundle('src/ui/svgchart.ts', 'svg.mjs');

/* ============ tableSort：全分支 ============ */

test('sortValue：字符串/数值/缺失/null行三分支', () => {
  const row = { name: 'A', pct: 1, price: 2, amount: 3 };
  assert.equal(sort.sortValue(row, 'name'), 'A');
  assert.equal(sort.sortValue(row, 'pct'), 1);
  assert.equal(sort.sortValue(row, 'price'), 2);
  assert.equal(sort.sortValue(row, 'amount'), 3);
  assert.equal(sort.sortValue({ pct: NaN, price: null, amount: undefined }, 'price'), null);
  assert.equal(sort.sortValue({ p: NaN }, 'p'), null, 'NaN 走 Number.isFinite 的 false 分支');
  assert.equal(sort.sortValue({ p: Infinity }, 'p'), null, 'Infinity 同上');
  assert.equal(sort.sortValue({ name: null }, 'name'), null, '非字符串/非有限数 → null');
  assert.equal(sort.sortValue(null, 'x'), null);
  assert.equal(sort.sortValue(undefined, 'x'), null);
});

test('sortMembers：升降序/字符串/数值/缺失/空值全部位', () => {
  const rows = [
    { name: '重庆', pct: 1, price: 10, amount: 100 },
    { name: '平安', pct: -2, price: 20, amount: 200 },
    { name: '招商', pct: 3, price: 30, amount: 300 },
  ];
  assert.deepEqual(sort.sortMembers(rows, { key: 'name', dir: 'asc' }).map((r) => r.name), ['重庆', '平安', '招商']);
  assert.deepEqual(sort.sortMembers(rows, { key: 'name', dir: 'desc' }).map((r) => r.name), ['招商', '平安', '重庆']);
  assert.deepEqual(sort.sortMembers(rows, { key: 'pct', dir: 'asc' }).map((r) => r.pct), [-2, 1, 3]);
  assert.deepEqual(sort.sortMembers(rows, { key: 'amount', dir: 'desc' }).map((r) => r.amount), [300, 200, 100]);
  const withNull = [{ name: 'A', pct: null }, { name: 'B', pct: 5 }, { name: 'C', pct: 1 }];
  assert.deepEqual(sort.sortMembers(withNull, { key: 'pct', dir: 'desc' }).map((r) => r.name), ['B', 'C', 'A']);
  assert.deepEqual(sort.sortMembers(withNull, { key: 'pct', dir: 'asc' }).map((r) => r.name), ['C', 'B', 'A']);
  assert.deepEqual(sort.sortMembers([{ name: 'A', pct: 1 }, { name: 'B', pct: 1 }], { key: 'pct', dir: 'asc' }).map((r) => r.name), ['A', 'B']);
  assert.deepEqual(sort.sortMembers([], { key: 'pct', dir: 'asc' }), []);
});

test('nextSort / sortIndicator / DEFAULT_SORT 全分支', () => {
  assert.deepEqual(sort.DEFAULT_SORT, { key: 'pct', dir: 'desc' });
  assert.deepEqual(sort.nextSort({ key: 'pct', dir: 'desc' }, 'pct'), { key: 'pct', dir: 'asc' });
  assert.deepEqual(sort.nextSort({ key: 'pct', dir: 'asc' }, 'pct'), { key: 'pct', dir: 'desc' });
  // 第三参 defaultDir 由列定义决定：文本列传 asc，数值列传 desc
  assert.deepEqual(sort.nextSort({ key: 'pct', dir: 'desc' }, 'name', 'asc'), { key: 'name', dir: 'asc' });
  assert.deepEqual(sort.nextSort({ key: 'name', dir: 'asc' }, 'price'), { key: 'price', dir: 'desc' });
  assert.equal(sort.sortIndicator({ key: 'pct', dir: 'desc' }, 'pct'), ' ↓');
  assert.equal(sort.sortIndicator({ key: 'pct', dir: 'asc' }, 'pct'), ' ↑');
  assert.equal(sort.sortIndicator({ key: 'pct', dir: 'asc' }, 'name'), '');
});

test('sortRows：自定义 valueOf 与空 key', () => {
  const rows = [{ v: 3 }, { v: 1 }, { v: 2 }];
  assert.deepEqual(sort.sortRows(rows, { key: 'v', dir: 'asc' }).map((r) => r.v), [1, 2, 3]);
  assert.deepEqual(sort.sortRows(rows, { key: '', dir: 'desc' }).map((r) => r.v), [3, 1, 2]);
  // 自定义取值：取反后升序 = 原值降序
  assert.deepEqual(sort.sortRows(rows, { key: 'v', dir: 'asc' }, (r, k) => -(r[k] ?? 0)).map((r) => r.v), [3, 2, 1]);
  // 双方都缺失 → 0；仅一方缺失 → 排在末尾（升降序都不翻到头部）
  const bothNull = [{ v: null }, { v: null }];
  assert.deepEqual(sort.sortRows(bothNull, { key: 'v', dir: 'asc' }).map((r) => r.v), [null, null]);
  assert.deepEqual(sort.sortRows([{ v: null }, { v: 5 }], { key: 'v', dir: 'desc' }).map((r) => r.v), [5, null]);
  assert.deepEqual(sort.sortRows([{ v: 5 }, { v: null }], { key: 'v', dir: 'asc' }).map((r) => r.v), [5, null]);
});

/* ============ table 格式化：全分支 ============ */

test('fmtPct / fmtNum / fmtOrDash / pctClass：有效/零/缺失/NaN', () => {
  assert.equal(fmt.fmtPct(1.234), '+1.23%');
  assert.equal(fmt.fmtPct(-1.234), '-1.23%');
  assert.equal(fmt.fmtPct(0), '+0.00%');
  for (const v of [null, undefined, NaN]) {
    assert.equal(fmt.fmtPct(v), '—', `fmtPct(${v})`);
    assert.equal(fmt.fmtNum(v), '—', `fmtNum(${v})`);
    assert.equal(fmt.fmtOrDash(v), '—', `fmtOrDash(${v})`);
  }
  assert.equal(fmt.fmtNum(1.234), '1.23');
  assert.equal(fmt.fmtNum(1.234, 0), '1');
  assert.equal(fmt.fmtNum(0), '0.00', '0 是合法值不能被 || 吞掉');
  assert.equal(fmt.fmtOrDash(1.234, 2, '%'), '1.23%');
  assert.equal(fmt.pctClass(1), 'up');
  assert.equal(fmt.pctClass(-1), 'down');
  assert.equal(fmt.pctClass(0), 'flat');
  assert.equal(fmt.pctClass(null), 'flat');
});

test('fmtAmount：万亿/亿/万/元/缺失五个分支', () => {
  assert.equal(fmt.fmtAmount(1.2e12), '1.20万亿');
  assert.equal(fmt.fmtAmount(2.5e8), '2.50亿');
  assert.equal(fmt.fmtAmount(3.5e4), '3.50万');
  assert.equal(fmt.fmtAmount(123), '123');
  assert.equal(fmt.fmtAmount(-2.5e8), '-2.50亿');
  assert.equal(fmt.fmtAmount(null), '—');
  assert.equal(fmt.fmtAmount(undefined), '—');
  assert.equal(fmt.fmtAmount(NaN), '—');
});

/* ============ tradeDeskData：全分支 ============ */

test('fundDeltas：首行0/负值/空数组/单条/全字段', () => {
  assert.deepEqual(data.fundDeltas([]), []);
  assert.deepEqual(data.fundDeltas([{ t: '0930', main: 100 }]), [
    { t: '0930', main: 0, super_big: 0, big: 0, mid: 0, small: 0 },
  ]);
  // NaN/null 输入走 Number(x) || 0 兜底分支
  assert.deepEqual(data.fundDeltas([
    { t: 'a', main: NaN, super_big: null, big: undefined, mid: 'x', small: 1 },
    { t: 'b', main: 1e4, super_big: 1e4, big: 1e4, mid: 1e4, small: 2e4 },
  ]).map((r) => r.main), [0, 1]);
  const rows = data.fundDeltas([
    { t: '0930', main: 1e6, super_big: 5e5, big: 4e5, mid: 2e5, small: -1e5 },
    { t: '0931', main: 2e6, super_big: 8e5, big: 8e5, mid: 3e5, small: -3e5 },
    { t: '0932', main: 1.5e6, super_big: 8e5, big: 6e5, mid: 2e5, small: -1e5 },
  ]);
  assert.equal(rows[0].main, 0, '首行强制 0');
  assert.equal(rows[1].main, 100, '差分后转万元：(2e6-1e6)/1e4');
  assert.equal(rows[2].main, -50, '负值保留');
  assert.equal(rows[1].super_big, 30);
  assert.deepEqual(Object.keys(rows[0]), ['t', 'main', 'super_big', 'big', 'mid', 'small']);
});

test('csvCell / buildDeskCsv：全转义分支与空数据', () => {
  assert.equal(data.csvCell('abc'), 'abc');
  assert.equal(data.csvCell('a,b'), '"a,b"');
  assert.equal(data.csvCell('a"b'), '"a""b"');
  assert.equal(data.csvCell('a\nb'), '"a\nb"');
  assert.equal(data.csvCell(null), '');
  assert.equal(data.csvCell(undefined), '');
  assert.equal(data.buildDeskCsv({}, 'sh000001', '2026-12-03'), '');
  const csv = data.buildDeskCsv({
    minute: [{ t: '0930', price: 10, avg: 10, vol: 100, amount: 1e6 }],
    fund: [{ t: '0930', main: 1e4, super_big: 2e3, big: 3e3, mid: 4e3, small: 5e3 }],
  }, 'sh000001', '2026-12-03');
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.startsWith('\ufeffsh000001_2026-12-03\n'));
  assert.ok(csv.includes('=== 分时 ==='));
  assert.ok(csv.includes('=== 资金流（元） ==='));
  // 仅分时空资金流时不写第二段
  const onlyMinute = data.buildDeskCsv({
    minute: [{ t: '0930', price: 10, avg: 10, vol: 100, amount: 1e6 }],
  }, 'sh000001', '2026-12-03');
  assert.ok(!onlyMinute.includes('资金流'));
  // 分钟/资金字段缺失走 Number(x)||0 兜底
  const withMissing = data.buildDeskCsv({
    minute: [{ t: null, price: NaN, avg: null, vol: NaN, amount: null }],
    fund: [{ t: null, main: NaN, super_big: null, big: undefined, mid: 0, small: 0 }],
  }, 'x', '2026-01-01');
  assert.ok(withMissing.includes('=== 分时 ==='));
  assert.ok(withMissing.includes('=== 资金流（元） ==='));
});

test('clampMenuPos / klineToBars / diffClamp / yuanToYi', () => {
  // 签名 (x, y, viewportW, viewportH)，返回 {left, top}，留 8px 边距
  assert.deepEqual(data.clampMenuPos(10, 10, 900, 700), { left: 10, top: 10 });
  const right = data.clampMenuPos(9999, 9999, 900, 700);
  assert.ok(right.left > 0 && right.left < 900 && right.top > 0 && right.top < 700);
  assert.deepEqual(data.clampMenuPos(500, 400, 900, 700), { left: 500, top: 400 });
  const bars = data.klineToBars([{ date: '2026-12-01', open: 1, close: 2, high: 3, low: 0.5, volume: 100, amount: 1000 }]);
  assert.equal(bars.length, 1);
  assert.equal(bars[0].close, 2);
  assert.deepEqual(data.diffClamp([10, 13, 10]), [10, 3, 0]);
  assert.equal(data.yuanToYi(2e8), 2);
  assert.ok(data.klineToBars([{ date: '2026-12-01 09:30', open: 1, close: 2, high: 3, low: 0.5, vol: 100 }]).length === 1);
  // open/close 为 NaN 走 Number(x)||0 分支，首根 pct=0
  const bad = data.klineToBars([{ date: 'bad', open: NaN, close: null, high: 0, low: 0, vol: 0 }]);
  assert.equal(bad[0].pct, 0);
});

/* ============ tradeChart / svgchart：副图全类型 ============ */

test('SUB_TYPES 13 个副图全部可渲染（空态 + 有数据 + 无 NaN）', () => {
  const d = {
    code: '0.000001',
    quote: { price: 10, pre_close: 9.5, volume: 1000, amount: 1e6 },
    minute: [
      { t: '0930', price: 10, avg: 10, vol: 100, amount: 1e5 },
      { t: '0931', price: 10.5, avg: 10.2, vol: 200, amount: 2e5 },
      { t: '0932', price: 9.8, avg: 10.1, vol: 150, amount: 1.5e5 },
    ],
    fund: [
      { t: '0930', main: 100, super_big: 50, big: 30, mid: 20, small: -10 },
      { t: '0931', main: 200, super_big: 60, big: 40, mid: 30, small: -20 },
      { t: '0932', main: 150, super_big: 55, big: 35, mid: 25, small: -15 },
    ],
    day_fund_5d: [
      { date: '11-27', main_net: 1e4 }, { date: '11-28', main_net: -2e4 },
      { date: '12-01', main_net: 3e4 }, { date: '12-02', main_net: 4e4 }, { date: '12-03', main_net: -1e4 },
    ],
  };
  const empty = { code: 'x' };
  assert.equal(chart.SUB_TYPES.length, 13);
  for (const t of chart.SUB_TYPES) {
    const a = chart.renderSubchart(t.id, empty);
    const b = chart.renderSubchart(t.id, d, d.day_fund_5d);
    assert.ok(a && b, `${t.id} 渲染`);
    assert.doesNotMatch(b.outerHTML || '', /NaN/, `${t.id} 无 NaN`);
  }
  // 4 位补冒号；不足 4 位（如 9:30 → 去冒号后 930）原样返回
  assert.equal(chart.normT('0930'), '09:30');
  assert.equal(chart.normT('9:30'), '930');
  assert.equal(chart.normT(''), '');
  assert.equal(chart.normT(null), '');
});

test('renderMinuteChart：空态/正常/异常价/全平价/preClose缺失', () => {
  const a = chart.renderMinuteChart([], 10);
  assert.ok(a);
  const b = chart.renderMinuteChart([
    { t: '0930', price: 10, avg: 10, vol: 100, amount: 1e5 },
    { t: '0931', price: 11, avg: 10.5, vol: 200, amount: 2e5 },
  ], 9.5);
  assert.ok(b);
  assert.doesNotMatch(b.outerHTML || '', /NaN/);
  // 单条走早退；preClose=0 走 `preClose || prices[0]` 兜底（需 ≥2 条才过早退）
  assert.ok(chart.renderMinuteChart([{ t: '0930', price: 10, avg: 10, vol: 1, amount: 1 }], 0));
  const noPre = chart.renderMinuteChart([
    { t: '0930', price: 10, avg: 10, vol: 1, amount: 1 },
    { t: '0931', price: 10, avg: 10, vol: 1, amount: 1 },
  ], 0);
  assert.ok(noPre);
  // 全平价且价格为 0：hi-lo=0 且 lo=0 → pad 走 `lo*0.005 || 0.01` 最终兜底，span=0 触发 polyline 的 span||1
  const flatZero = chart.renderMinuteChart([
    { t: '0930', price: 0, avg: 0, vol: 0, amount: 0 },
    { t: '0931', price: 0, avg: 0, vol: 0, amount: 0 },
  ], 0);
  assert.ok(flatZero);
  // 价格含 NaN：polyline 的 null 断点分支
  const withNaN = chart.renderMinuteChart([
    { t: '0930', price: NaN, avg: NaN, vol: 1, amount: 1 },
    { t: '0931', price: 10, avg: 10, vol: 1, amount: 1 },
  ], 9);
  assert.ok(withNaN);
});

test('renderSubchart 特殊分支：换手率/外盘内盘差/day5 有数据', () => {
  const d = {
    code: 'x',
    quote: { turnover_pct: 3.5, outer: 1000, inner: 600, price: 10 },
    minute: [{ t: '0930', price: 10, avg: 10, vol: 1, amount: 1 }],
    day_fund_5d: [{ date: 'a', main_net: 1e4 }, { date: 'b', main_net: -2e4 }],
  };
  for (const id of ['turn', 'turnover', 'outerbuy', 'day5']) {
    if (!chart.SUB_TYPES.some((t) => t.id === id)) continue;
    const svgNode = chart.renderSubchart(id, d, d.day_fund_5d);
    assert.ok(svgNode);
    assert.doesNotMatch(svgNode.outerHTML || '', /NaN/);
  }
});

test('副图防御分支：全零/单点/空资金/极值与阈值', () => {
  // range() 空数组 → {min:0,span:1}；span=0 时 bars 用 ||1 防除零
  const flat = {
    code: 'x',
    quote: { price: 10, pre_close: 10, turnover_pct: 0, outer: 0, inner: 0 },
    minute: [
      { t: '0930', price: 10, avg: 10, vol: 0, amount: 0 },
      { t: '0931', price: 10, avg: 10, vol: 0, amount: 0 },
    ],
    fund: [],
    stats: {},
  };
  for (const t of chart.SUB_TYPES) {
    const node = chart.renderSubchart(t.id, flat, []);
    assert.ok(node, `${t.id} 全零数据不抛错`);
    assert.doesNotMatch(node.outerHTML, /NaN/);
  }
  // 异动阈值分支：价格剧烈波动触发中位数×3 与颜色分支
  const spike = {
    code: 'x',
    quote: { price: 10, pre_close: 10 },
    minute: [
      { t: '0930', price: 10, avg: 10, vol: 1, amount: 1 },
      { t: '0931', price: 50, avg: 10, vol: 100, amount: 100 },
      { t: '0932', price: 10, avg: 10, vol: 1, amount: 1 },
      { t: '0933', price: -5, avg: 10, vol: 1, amount: 1 },
    ],
    fund: [
      { t: '0930', main: 0, super_big: 0, big: 0, mid: 0, small: 0 },
      { t: '0931', main: -100, super_big: 50, big: 50, mid: 50, small: 50 },
    ],
    day_fund_5d: [{ date: 'a', main_net: 0 }, { date: 'b', main_net: 0 }],
  };
  for (const t of chart.SUB_TYPES) {
    const node = chart.renderSubchart(t.id, spike, spike.day_fund_5d);
    assert.doesNotMatch(node.outerHTML, /NaN/);
  }
  // 单条 minute/fund 触发 Math.max(...,1) 防除零与早退分支
  const single = {
    code: 'x',
    quote: { price: 10, pre_close: 10, outer: 1, inner: 1, turnover_pct: 1 },
    minute: [{ t: '0930', price: 10, avg: 10, vol: 0, amount: 0 }],
    fund: [{ t: '0930', main: 0, super_big: 0, big: 0, mid: 0, small: 0 }],
    day_fund_5d: [{ date: 'a', main_net: 0 }],
  };
  for (const t of chart.SUB_TYPES) {
    const node = chart.renderSubchart(t.id, single, single.day_fund_5d);
    assert.doesNotMatch(node.outerHTML, /NaN/);
  }
  // 异动阈值触发：main 有一个值远超中位数 3 倍 → bars 的 #ff8c00 分支
  const outlier = {
    code: 'x',
    minute: [{ t: 'a', price: 1, avg: 1, vol: 1, amount: 1 }],
    // delta 首行强制 0；让中位数 >0 需多数行有增量，再造一个 20 倍离群值
    fund: [
      { t: '0', main: 100, small: 0, big: 0, mid: 0, super_big: 0 },
      { t: '1', main: 200, small: 0, big: 0, mid: 0, super_big: 0 },
      { t: '2', main: 300, small: 0, big: 0, mid: 0, super_big: 0 },
      { t: '3', main: 2300, small: 0, big: 0, mid: 0, super_big: 0 },
      { t: '4', main: 2400, small: 0, big: 0, mid: 0, super_big: 0 },
    ],
  };
  const gameNode = chart.renderSubchart('game', outlier);
  assert.ok(gameNode);
  assert.doesNotMatch(gameNode.outerHTML, /NaN/);
  // 全缺失字段的副图数据
  const allNull = {
    code: 'x',
    quote: { price: null, pre_close: null, outer: null, inner: null, turnover_pct: null },
    minute: [{ t: '', price: null, avg: null, vol: null, amount: null }],
    fund: [{ t: '', main: null, super_big: null, big: null, mid: null, small: null }],
    stats: {},
  };
  for (const t of chart.SUB_TYPES) {
    assert.ok(chart.renderSubchart(t.id, allNull, []));
  }
});

test('renderHistMinuteChart：1条空态/多条双轴/缺值', () => {
  const one = chart.renderHistMinuteChart([{ t: '0930', price: 10, avg: 10, vol: 100 }]);
  assert.ok(one);
  const many = chart.renderHistMinuteChart([
    { t: '0930', price: 10, avg: 10, vol: 100 },
    { t: '0931', price: 11, avg: 10.5, vol: 200 },
    { t: '0932', price: null, avg: 10.7, vol: 0 },
  ]);
  assert.ok(many);
  assert.doesNotMatch(many.outerHTML || '', /NaN/);
  const flat = chart.renderHistMinuteChart([
    { t: '0930', price: 10, avg: 10, vol: 0 },
    { t: '0931', price: 10, avg: 10, vol: 0 },
  ]);
  assert.ok(flat);
  // 全 0 价格：hi-lo=0 且 lo=0 → pad 最终走 ||0.01
  const zero = chart.renderHistMinuteChart([
    { t: '0930', price: 0, avg: 0, vol: 0 },
    { t: '0931', price: 0, avg: 0, vol: 0 },
  ]);
  assert.ok(zero);
});

test('svgchart：bar/line/radar/legend 空态与正常态', () => {
  const series = [{ name: 'S', color: '#f00', values: [1, -2, null] }];
  assert.ok(svg.barChart([], []));
  assert.ok(svg.barChart(['A', 'B', 'C'], series));
  assert.ok(svg.lineChart([], []));
  assert.ok(svg.lineChart(['A', 'B', 'C'], series));
  assert.ok(svg.radarChart([]));
  assert.ok(svg.radarChart([{ label: 'A', value: 1 }, { label: 'B', value: null }]));
  const full = svg.radarChart([
    { label: '盈利', value: 85 }, { label: '成长', value: 60 }, { label: '估值', value: 120 },
    { label: '动量', value: 40 }, { label: '质量', value: -10 }, { label: '规模', value: null },
  ]);
  assert.ok(full);
  assert.doesNotMatch(full.outerHTML || '', /NaN/, '超范围值被 clamp 到 0-100');
  assert.ok(svg.chartLegend([]));
  assert.ok(svg.chartLegend([{ name: 'A', color: '#f00' }]));
  // 单点、全相等、单条空 series、长度不等的 series
  assert.ok(svg.barChart(['A'], [{ name: 'S', color: '#0f0', values: [1] }]));
  assert.ok(svg.lineChart(['A', 'B'], [{ name: 'S', color: '#0f0', values: [5, 5] }]));
  assert.ok(svg.barChart(['A', 'B'], [{ name: 'empty', color: '#0f0', values: [] }]));
  assert.ok(svg.lineChart(['A', 'B'], [
    { name: 'short', color: '#0f0', values: [1] },
    { name: 'long', color: '#00f', values: [1, 2, 3] },
  ]));
  assert.ok(svg.radarChart([{ label: 'only', value: 0 }]));
  // 全 0 序列：min=max=0，span=0 触发 `|| 1` 防除零分支
  assert.ok(svg.barChart(['A', 'B'], [{ name: 'zero', color: '#000', values: [0, 0] }]));
  assert.ok(svg.lineChart(['A', 'B'], [{ name: 'zero', color: '#000', values: [0, 0] }]));
});
