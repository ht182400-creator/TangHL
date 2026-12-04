/**
 * 投研页表格排序单测
 * ------------------------------------------------------------------
 * 覆盖：升降序切换、中文名 localeCompare、数值列排序、缺失值排末尾、
 * 同值稳定、空/单元素、非法列键防护。
 * 用 esbuild 转 TS，不引 DOM（排序工具是纯函数）。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/** 载入 TS 模块为 CJS */
function loadTs(relPath) {
  const src = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, () => ({}));
  return mod.exports;
}

const s = loadTs('../src/core/tableSort.ts');
const { DEFAULT_SORT, nextSort, sortIndicator, sortValue, sortMembers } = s;

/** 构造测试行；只填排序相关字段 */
function row(name, price, pct, amount) {
  return { name, code: name, secid: '0.000001', price, pct, amount };
}

/* ---------------- 状态切换 ---------------- */

test('nextSort：点同一列切换升降序，点新列取列定义的默认方向', () => {
  assert.deepEqual(nextSort({ key: 'pct', dir: 'desc' }, 'pct', 'desc'), { key: 'pct', dir: 'asc' });
  assert.deepEqual(nextSort({ key: 'pct', dir: 'asc' }, 'pct', 'desc'), { key: 'pct', dir: 'desc' });
  assert.deepEqual(nextSort({ key: 'pct', dir: 'desc' }, 'price', 'desc'), { key: 'price', dir: 'desc' });
  assert.deepEqual(nextSort({ key: 'price', dir: 'asc' }, 'name', 'asc'), { key: 'name', dir: 'asc' });
  assert.deepEqual(nextSort({ key: 'price', dir: 'asc' }, 'date', 'asc'), { key: 'date', dir: 'asc' }, '日期列默认升序');
});

test('sortIndicator：仅当前列显示箭头，方向随 dir 变化', () => {
  const state = { key: 'pct', dir: 'desc' };
  assert.equal(sortIndicator(state, 'pct'), ' ↓');
  assert.equal(sortIndicator(state, 'name'), '');
  assert.equal(sortIndicator({ key: 'name', dir: 'asc' }, 'name'), ' ↑');
});

/* ---------------- 取值与缺失值 ---------------- */

test('sortValue：名称按字符串，非有限数（null/NaN）返回 null', () => {
  assert.equal(sortValue(row('贵州茅台', 1700, 1.2, 1e9), 'name'), '贵州茅台');
  assert.equal(sortValue(row('x', NaN, 1, 2), 'price'), null);
  assert.equal(sortValue(row('x', 10, null, 2), 'pct'), null, 'null 不应被当成 0');
  assert.equal(sortValue(row('x', 10, undefined, 2), 'pct'), null);
  assert.equal(sortValue(row('x', 10, 3, 4), 'amount'), 4);
});

/* ---------------- 数值列排序 ---------------- */

test('sortMembers：涨跌幅降序（默认），正负混合', () => {
  const rows = [row('A', 10, 1.5, 100), row('B', 20, -2.3, 200), row('C', 30, 8.8, 300)];
  const out = sortMembers(rows, DEFAULT_SORT);
  assert.deepEqual(out.map((r) => r.name), ['C', 'A', 'B']);
  assert.deepEqual(rows.map((r) => r.name), ['A', 'B', 'C'], '不得修改入参');
});

test('sortMembers：升序与降序结果相反', () => {
  const rows = [row('A', 10, 1.5, 100), row('B', 20, 3.2, 200), row('C', 30, -1, 300)];
  assert.deepEqual(sortMembers(rows, { key: 'price', dir: 'asc' }).map((r) => r.name), ['A', 'B', 'C']);
  assert.deepEqual(sortMembers(rows, { key: 'price', dir: 'desc' }).map((r) => r.name), ['C', 'B', 'A']);
});

test('sortMembers：成交额按数值而非字符串（1e9 > 9e8）', () => {
  const rows = [row('小', 1, 0, 9e8), row('大', 1, 0, 1e9), row('中', 1, 0, 950000000)];
  assert.deepEqual(sortMembers(rows, { key: 'amount', dir: 'desc' }).map((r) => r.name), ['大', '中', '小']);
});

test('sortMembers：中文名按拼音序（localeCompare zh-CN）', () => {
  // 注意「重庆」读 chóngqìng，拼音序应在「平安」píng 之前；
  // 若按 Unicode 码点排序则顺序不同，此例专门锁定拼音口径。
  const rows = [row('招商银行', 1, 0, 1), row('重庆银行', 1, 0, 1), row('平安银行', 1, 0, 1)];
  const out = sortMembers(rows, { key: 'name', dir: 'asc' });
  assert.deepEqual(out.map((r) => r.name), ['重庆银行', '平安银行', '招商银行']);
});

/* ---------------- 边界与异常 ---------------- */

test('sortMembers：缺失值（null/NaN）恒排末尾，且不随升降序翻转到头部', () => {
  const rows = [
    row('有值A', 10, 3, 100),
    row('缺值', NaN, NaN, NaN),
    row('有值B', 20, -1, 200),
    row('空值', null, null, null),
  ];
  for (const dir of ['asc', 'desc']) {
    const out = sortMembers(rows, { key: 'pct', dir });
    assert.deepEqual(out.slice(0, 2).map((r) => r.name).sort(), ['有值A', '有值B'], `${dir}：有值行在前`);
    assert.deepEqual(out.slice(2).map((r) => r.name).sort(), ['空值', '缺值'], `${dir}：缺值行恒在末尾`);
  }
});

test('sortMembers：同值保持稳定（保持接口原始顺序）', () => {
  const rows = [row('甲', 10, 5, 100), row('乙', 20, 5, 200), row('丙', 30, 5, 300)];
  assert.deepEqual(sortMembers(rows, { key: 'pct', dir: 'desc' }).map((r) => r.name), ['甲', '乙', '丙']);
});

test('sortMembers：空数组与单元素', () => {
  assert.deepEqual(sortMembers([], DEFAULT_SORT), []);
  const one = [row('独苗', 10, 1, 100)];
  assert.deepEqual(sortMembers(one, DEFAULT_SORT), one);
});

test('sortMembers：全缺值数组不抛异常，保持原顺序', () => {
  const rows = [row('A', NaN, NaN, NaN), row('B', null, null, null)];
  assert.deepEqual(sortMembers(rows, { key: 'amount', dir: 'asc' }).map((r) => r.name), ['A', 'B']);
});

/* ---------------- 通用排序（其它页面复用） ---------------- */

test('sortRows：空 key 表示不排序，保持原始顺序', () => {
  const rows = [row('后', 1, 0, 1), row('前', 2, 9, 2), row('中', 3, 4, 3)];
  assert.deepEqual(s.sortRows(rows, { key: '', dir: 'desc' }).map((r) => r.name), ['后', '前', '中']);
});

test('sortRows：自定义 valueOf 取派生列（如振幅），缺失值排末尾', () => {
  const rows = [
    { id: 'A', high: 11, low: 10, prevClose: 10 },
    { id: 'B', high: 20, low: 10, prevClose: 10 },
    { id: 'C', high: NaN, low: NaN, prevClose: 10 },
  ];
  const amp = (r, key) => key === 'amplitude' ? ((r.high - r.low) / r.prevClose) * 100 : null;
  const out = s.sortRows(rows, { key: 'amplitude', dir: 'desc' }, amp);
  assert.deepEqual(out.map((r) => r.id), ['B', 'A', 'C']);
});

test('sortRows：用列索引字符串取数组值（F10/财务透视表口径）', () => {
  const rows = [['贵州茅台', 1700, 1.2], ['平安银行', 12, 0.8], ['重庆银行', 11, null]];
  const byIndex = (r, key) => r[Number(key)] ?? null;
  assert.deepEqual(s.sortRows(rows, { key: '1', dir: 'desc' }, byIndex).map((r) => r[0]), ['贵州茅台', '平安银行', '重庆银行']);
  assert.deepEqual(s.sortRows(rows, { key: '2', dir: 'asc' }, byIndex).map((r) => r[0]), ['平安银行', '贵州茅台', '重庆银行']);
});

test('sortRows：字符串数字按数值而非字典序（避免 "100" < "9"）', () => {
  const rows = [{ v: 9 }, { v: 100 }, { v: 20 }];
  assert.deepEqual(s.sortRows(rows, { key: 'v', dir: 'asc' }).map((r) => r.v), [9, 20, 100]);
});

test('sortValue：空字符串/布尔/对象按缺失处理，不参与排序', () => {
  assert.equal(s.sortValue({ v: '' }, 'v'), '');
  assert.equal(s.sortValue({ v: true }, 'v'), null);
  assert.equal(s.sortValue({ v: {} }, 'v'), null);
  assert.equal(s.sortValue(null, 'v'), null);
});
