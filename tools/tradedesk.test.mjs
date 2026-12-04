/**
 * 分时交易台第二批单测
 * ------------------------------------------------------------------
 * 覆盖：资金流累计差分（含首行 0/负值/单位）、CSV 口径与 BOM、
 * K线行→Bar 转换、右键菜单边界 clamp、历史分时图渲染（空态/双轴/无 NaN）。
 * 用 esbuild 转 TS + 最小 DOM mock，不引 jsdom。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/** 载入 TS 模块为 CJS（可注入 require 桩） */
function loadTs(relPath, stub = {}) {
  const src = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => {
    if (id in stub) return stub[id];
    throw new Error(`unexpected import: ${id}`);
  });
  return mod.exports;
}

class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.textContent = ''; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  append(...nodes) { this.children.push(...nodes); }
}
globalThis.document = { createElementNS: (_ns, tag) => new El(tag) };

const data = loadTs('../src/core/tradeDeskData.ts');
const chart = loadTs('../src/chart/tradeChart.ts', { '../core/api': {} });
const {
  csvCell, diffClamp, fundDeltas, buildDeskCsv, klineToBars, clampMenuPos, yuanToYi,
} = data;
const { renderHistMinuteChart } = chart;

/* ---------------- 资金流差分 ---------------- */

test('fundDeltas：首行 0，累计元→万元差分，负值保留', () => {
  const fund = [
    { t: '0930', main: 1e6, super_big: 5e5, big: 4e5, mid: 2e5, small: -1e5 },
    { t: '0931', main: 2e6, super_big: 8e5, big: 8e5, mid: 3e5, small: -3e5 },
    { t: '0932', main: 1.5e6, super_big: 8e5, big: 6e5, mid: 2e5, small: -1e5 },
  ];
  const rows = fundDeltas(fund);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].main, 0, '首行强制 0');
  assert.equal(rows[1].main, 100, '100万净额');
  assert.equal(rows[1].small, -20, '散户净流出 20 万');
  assert.equal(rows[2].main, -50, '主力回流 -50 万');
});

test('fundDeltas：空数组返回空', () => assert.deepEqual(fundDeltas([]), []));

/* ---------------- CSV ---------------- */

test('csvCell：含逗号/引号/换行时转义', () => {
  assert.equal(csvCell('abc'), 'abc');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell('a\nb'), '"a\nb"');
});

test('diffClamp：差分截零，首行原值', () => {
  assert.deepEqual(diffClamp([10, 15, 12, 20]), [10, 5, 0, 8]);
});

test('buildDeskCsv：含 BOM + 分时差分 + 资金流原始累计值', () => {
  const d = {
    code: 'sh000001',
    minute: [
      { t: '0930', price: 10, avg: 10, vol: 100, amount: 1e5 },
      { t: '0931', price: 10.1, avg: 10.05, vol: 150, amount: 2.5e5 },
    ],
    fund: [
      { t: '0930', main: 1e6, super_big: 5e5, big: 4e5, mid: 2e5, small: -1e5 },
      { t: '0931', main: 2e6, super_big: 8e5, big: 8e5, mid: 3e5, small: -3e5 },
    ],
  };
  const csv = buildDeskCsv(d, 'sh000001', '2026-12-03');
  assert.ok(csv.startsWith('\ufeff'), '带 BOM');
  assert.match(csv, /=== 分时 ===/);
  assert.match(csv, /时间,价格,均价,量\(手\),额\(万元\)/);
  assert.match(csv, /0930,10,10,100,10\.0/, '首行量额用原值，额 1e5/1e4=10.0');
  assert.match(csv, /0931,10\.1,10\.05,50,15\.0/, '次行量差分 50，额差分 1.5e5→15.0');
  assert.match(csv, /=== 资金流（元） ===/);
  assert.match(csv, /0931,2000000,800000/, '资金流导出原始累计元值，不差分');
});

test('buildDeskCsv：空数据返回空串', () => assert.equal(buildDeskCsv({ code: 'x' }, 'x', '2026-12-03'), ''));

/* ---------------- K线转换 ---------------- */

test('klineToBars：字段映射 + pct 用前一根收盘', () => {
  const rows = [
    { date: '2026-12-01', open: 10, close: 11, high: 12, low: 9, vol: 100, amount: 1e6 },
    { date: '2026-12-02', open: 11, close: 10, high: 11.5, low: 9.5, vol: 80, amount: 8e5 },
  ];
  const bars = klineToBars(rows);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].close, 11);
  assert.equal(bars[0].volume, 100);
  assert.equal(bars[1].pct, (10 - 11) / 11 * 100, '用前一根收盘算涨跌幅');
  assert.ok(bars[0].t > 0, '时间戳解析成功');
});

test('klineToBars：分钟 K 的 date 含时分也能解析', () => {
  const bars = klineToBars([{ date: '2026-12-01 10:30', open: 1, close: 1, high: 1, low: 1, vol: 1 }]);
  assert.ok(bars[0].t > 0);
  assert.equal(bars[0].amount, 0, '缺失 amount 回退 0');
});

/* ---------------- 右键菜单 clamp ---------------- */

test('clampMenuPos：右上角不溢出', () => {
  const p = clampMenuPos(1990, 1090, 1920, 1080);
  assert.equal(p.left, 1920 - 170 - 8);
  assert.equal(p.top, 1080 - 210 - 8);
});

test('clampMenuPos：左上角不小于边距', () => {
  const p = clampMenuPos(2, 3, 1920, 1080);
  assert.equal(p.left, 8);
  assert.equal(p.top, 8);
});

test('yuanToYi：元→亿', () => assert.equal(yuanToYi(1e8), 1));

/* ---------------- 历史分时图 ---------------- */

test('renderHistMinuteChart：空数据显示空态', () => {
  const svg = renderHistMinuteChart([]);
  assert.ok(svg.children.some((c) => c.textContent?.includes('暂无')));
});

test('renderHistMinuteChart：有数据显示价格/均价双线 + 成交量柱，无 NaN', () => {
  const minute = [
    { t: '0930', price: 10, avg: 10, vol: 100 },
    { t: '0931', price: 10.5, avg: 10.2, vol: 200 },
    { t: '0932', price: 9.8, avg: 10.1, vol: 50 },
  ];
  const svg = renderHistMinuteChart(minute);
  const lines = svg.children.filter((c) => c.tag === 'polyline');
  assert.equal(lines.length, 2, '价格线 + 均价虚线');
  assert.match(lines[0].attrs.points, /,/);
  assert.doesNotMatch(lines[0].attrs.points, /NaN/);
  const bars = svg.children.find((c) => c.tag === 'g');
  assert.equal(bars.children.length, 3, '3 根成交量柱');
  for (const b of bars.children) assert.doesNotMatch(b.attrs.height, /NaN/);
});

/* ---------------- 五档盘口空档位 ---------------- */

test('formatOrderLevels：涨停封板的 0 值卖盘显示「—」，不显示 0.00 / 0', () => {
  // 回归：涨停时上游用 price=0,vol=0 占位五档卖盘，
  // 直接渲染成「0.00 / 0」会被误读成真实报价；深度分析是过滤掉的。
  const desk = loadTs('../src/pages/tradeDesk.ts', {
    '../core/store': { el: () => ({}) },
    '../core/api': { api: {} },
    '../chart/tradeChart': { normT: () => '', renderMinuteChart: () => ({}), renderSubchart: () => ({}), SUB_TYPES: [] },
    './table': { fmtAmount: () => '', fmtNum: () => '', fmtOrDash: () => '', pctClass: () => '' },
    './tradeDeskKline': { createKlineView: () => ({}) },
    './tradeDeskTools': { exportDeskCsv: () => {}, installContextMenu: () => {}, showFundFlow: () => {} },
  });
  const ob = {
    asks: [
      { price: 25.07, vol: 0 }, { price: 25.08, vol: 0 }, { price: 0, vol: 0 },
      { price: 0, vol: 0 }, { price: 0, vol: 0 },
    ],
    bids: [
      { price: 25.06, vol: 590724 }, { price: 25.05, vol: 120 }, { price: 25.04, vol: 80 },
      { price: 25.03, vol: 50 }, { price: 25.02, vol: 30 },
    ],
  };
  const out = desk.formatOrderLevels(ob);
  assert.equal(out.length, 10, '固定 5 卖 + 5 买，避免高度跳动');
  // price>0 且 vol=0 是集合竞价/停牌的真实档位，不能当空档过滤
  assert.equal(out[0], '—', '卖5(asks[4]) price=0 显示 —');
  assert.equal(out[3], '25.08 / 0', '卖2(asks[1]) price>0 vol=0 是真实档位');
  assert.equal(out[4], '25.07 / 0', '卖1(asks[0]) price>0 vol=0 是真实档位');
  assert.equal(out[5], '25.06 / 590724', '买1 正常显示');
  assert.equal(out[9], '25.02 / 30');
  assert.deepEqual(desk.formatOrderLevels({
    asks: [{ price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }],
    bids: ob.bids,
  }).slice(0, 5), ['—', '—', '—', '—', '—'], 'price=0 五档全部显示 —');
});

test('formatOrderLevels：买盘封死（跌停）时买盘全 —，卖盘正常', () => {
  const desk = loadTs('../src/pages/tradeDesk.ts', {
    '../core/store': { el: () => ({}) },
    '../core/api': { api: {} },
    '../chart/tradeChart': { normT: () => '', renderMinuteChart: () => ({}), renderSubchart: () => ({}), SUB_TYPES: [] },
    './table': { fmtAmount: () => '', fmtNum: () => '', fmtOrDash: () => '', pctClass: () => '' },
    './tradeDeskKline': { createKlineView: () => ({}) },
    './tradeDeskTools': { exportDeskCsv: () => {}, installContextMenu: () => {}, showFundFlow: () => {} },
  });
  const out = desk.formatOrderLevels({
    asks: [
      { price: 10.01, vol: 500 }, { price: 10.02, vol: 400 }, { price: 10.03, vol: 300 },
      { price: 10.04, vol: 200 }, { price: 10.05, vol: 100 },
    ],
    bids: [{ price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }, { price: 0, vol: 0 }],
  });
  assert.deepEqual(out.slice(5), ['—', '—', '—', '—', '—']);
  assert.equal(out[0], '10.05 / 100', '卖5 是 asks[4] 即最低卖价，正常显示');
  assert.equal(out[4], '10.01 / 500', '卖1 是 asks[0] 即最高卖价，正常显示');
});

test('formatOrderLevels：空盘口 / NaN 全部降级为 —，不抛异常', () => {
  const desk = loadTs('../src/pages/tradeDesk.ts', {
    '../core/store': { el: () => ({}) },
    '../core/api': { api: {} },
    '../chart/tradeChart': { normT: () => '', renderMinuteChart: () => ({}), renderSubchart: () => ({}), SUB_TYPES: [] },
    './table': { fmtAmount: () => '', fmtNum: () => '', fmtOrDash: () => '', pctClass: () => '' },
    './tradeDeskKline': { createKlineView: () => ({}) },
    './tradeDeskTools': { exportDeskCsv: () => {}, installContextMenu: () => {}, showFundFlow: () => {} },
  });
  assert.deepEqual(desk.formatOrderLevels(), Array(10).fill('—'));
  assert.deepEqual(desk.formatOrderLevels({ asks: [], bids: [] }), Array(10).fill('—'));
  assert.deepEqual(
    desk.formatOrderLevels({ asks: [{ price: NaN, vol: 1 }, { price: 1, vol: NaN }], bids: [undefined] }),
    Array(10).fill('—'),
  );
});
