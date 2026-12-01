/**
 * 本地通达信数据源测试（node:test）
 * ------------------------------------------------------------------
 * 覆盖：.day / .lc1 二进制解析、周月与分钟聚合、区间过滤、limit、
 * 无效记录剔除、文件缺失/空文件、非法周期、板块代码拒绝、新鲜度守卫与代码扫描。
 * 全部使用临时目录构造二进制夹具，不依赖本机真实通达信数据。
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SOURCE_CHAINS, TDX_DAY_RECORD_BYTES, TDX_MIN_RECORD_BYTES } from '../server/config.mjs';

let tmpRoot = '';
let tdx;

/** 写 .day 夹具：日期、开高低收(×100)、成交额、量(手) */
function writeDay(symbol, rows) {
  const dir = path.join(tmpRoot, symbol.slice(0, 2), 'lday');
  fs.mkdirSync(dir, { recursive: true });
  const buf = Buffer.alloc(rows.length * TDX_DAY_RECORD_BYTES);
  rows.forEach((r, i) => {
    const o = i * TDX_DAY_RECORD_BYTES;
    buf.writeInt32LE(r.date, o);
    buf.writeInt32LE(Math.round(r.open * 100), o + 4);
    buf.writeInt32LE(Math.round(r.high * 100), o + 8);
    buf.writeInt32LE(Math.round(r.low * 100), o + 12);
    buf.writeInt32LE(Math.round(r.close * 100), o + 16);
    buf.writeFloatLE(r.amount ?? 0, o + 20);
    // 夹具的 r.vol 以「手」表示；.day 文件实测写「股」，故 ×100 写入
    buf.writeInt32LE(Math.round((r.vol ?? 0) * 100), o + 24);
    buf.writeInt32LE(0, o + 28);
  });
  fs.writeFileSync(path.join(dir, `${symbol}.day`), buf);
}

/** 写 .lc1 夹具：dateCode(uint16)、timeCode(uint16)、OHLC/额(float)、量(uint32) */
function writeMinute(symbol, rows) {
  const dir = path.join(tmpRoot, symbol.slice(0, 2), 'minline');
  fs.mkdirSync(dir, { recursive: true });
  const buf = Buffer.alloc(rows.length * TDX_MIN_RECORD_BYTES);
  rows.forEach((r, i) => {
    const o = i * TDX_MIN_RECORD_BYTES;
    const [y, mo, da] = r.date.split('-').map(Number);
    const [hh, mm] = r.time.split(':').map(Number);
    buf.writeUInt16LE((y - 2004) * 2048 + mo * 100 + da, o);
    buf.writeUInt16LE(hh * 60 + mm, o + 2);
    buf.writeFloatLE(r.open, o + 4);
    buf.writeFloatLE(r.high, o + 8);
    buf.writeFloatLE(r.low, o + 12);
    buf.writeFloatLE(r.close, o + 16);
    buf.writeFloatLE(r.amount ?? 0, o + 20);
    buf.writeUInt32LE(r.vol ?? 0, o + 24);
    buf.writeUInt32LE(0, o + 28);
  });
  fs.writeFileSync(path.join(dir, `${symbol}.lc1`), buf);
}

/** 构造连续 N 个交易日的日线（跳过周末） */
function dayRows(n, start = 20261102) {
  const out = [];
  let ymd = start;
  while (out.length < n) {
    const ds = String(ymd);
    const y = Number(ds.slice(0, 4));
    const mo = Number(ds.slice(4, 6));
    const da = Number(ds.slice(6, 8));
    const dow = new Date(Date.UTC(y, mo - 1, da)).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const base = 10 + out.length;
      const lots = 1000 + out.length;
      out.push({ date: ymd, open: base, high: base + 1, low: base - 1, close: base + 0.5, vol: lots, amount: (base + 0.5) * lots * 100 });
    }
    const d = new Date(Date.UTC(y, mo - 1, da + 1));
    ymd = Number(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

before(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thl-tdx-'));
  process.env.TDX_ROOT = tmpRoot;
  tdx = await import('../server/tdx.mjs');
});

after(() => {
  if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  delete process.env.TDX_ROOT;
});

test('数据源优先级：K 线本地优先，报价东财/腾讯/新浪 + 本地兜底', () => {
  assert.deepEqual(SOURCE_CHAINS.kline, ['tdx', 'tencent', 'sina', 'eastmoney']);
  assert.deepEqual(SOURCE_CHAINS.quote, ['eastmoney', 'tencent', 'sina', 'tdx']);
});

test('readTdxDay 解析价格缩放并剔除无效记录', () => {
  const rows = dayRows(3);
  rows.push({ date: 20261106, open: 0, high: 0, low: 0, close: 0, vol: 9, amount: 0 });
  writeDay('sh600519', rows);
  const got = tdx.readTdxDay('sh600519');
  assert.equal(got.length, 3);
  assert.equal(got[0].date, '2026-11-02');
  assert.equal(got[0].close, 10.5);
  assert.equal(got[0].vol, 1000);
  assert.equal(got[0].amount, 1050000);
});

test('fetchTdxKline 日线：limit 截断、prevClose、来源与复权口径', () => {
  writeDay('sz000858', dayRows(10));
  const s = tdx.fetchTdxKline({ secid: '0.000858', klt: 101, fqt: 1, limit: 3 });
  assert.equal(s.source, 'tdx');
  assert.equal(s.adjust, 'none');
  assert.equal(s.bars.length, 3);
  assert.equal(s.bars[0].close, 17.5);
  // 与东财主通道 fetchKline 的口径一致：prevClose 取倒数第二根收盘价
  assert.equal(s.prevClose, 18.5);
  assert.match(s.note, /未复权/);
  assert.ok(s.bars.every((b) => b.t > 0 && b.turnover === 0));
});

test('fetchTdxKline 周/月聚合：首开末收、高低极值、量额累加', () => {
  const rows = dayRows(10);
  writeDay('sh601318', rows);
  const week = tdx.fetchTdxKline({ secid: '1.601318', klt: 102, fqt: 0, limit: 0 });
  assert.equal(week.bars.length, 2);
  assert.equal(week.bars[0].open, rows[0].open);
  assert.equal(week.bars[0].close, rows[4].close);
  assert.equal(week.bars[0].high, Math.max(...rows.slice(0, 5).map((r) => r.high)));
  assert.equal(week.bars[0].volume, rows.slice(0, 5).reduce((a, r) => a + r.vol, 0));

  const month = tdx.fetchTdxKline({ secid: '1.601318', klt: 103, fqt: 0, limit: 0 });
  assert.equal(month.bars.length, 1);
  assert.equal(month.bars[0].close, rows[9].close);
});

test('fetchTdxKline 分钟线：m1/m5 聚合与成交量 股→手', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) {
    rows.push({ date: '2026-11-02', time: `09:${String(30 + i).padStart(2, '0')}`, open: 10 + i * 0.01, high: 10.1 + i * 0.01, low: 9.9 + i * 0.01, close: 10 + i * 0.01, vol: 100, amount: 1000 + i });
  }
  writeMinute('sz300750', rows);
  const m1 = tdx.fetchTdxKline({ secid: '0.300750', klt: 1, fqt: 0, limit: 0 });
  assert.equal(m1.bars.length, 12);
  // 100 股 → 1 手
  assert.equal(m1.bars[0].volume, 1);
  const m5 = tdx.fetchTdxKline({ secid: '0.300750', klt: 5, fqt: 0, limit: 0 });
  assert.equal(m5.bars.length, 3);
  assert.equal(m5.bars[0].high, Number(Math.max(...rows.slice(0, 5).map((r) => r.high)).toFixed(2)));
  assert.notEqual(m5.bars[0].t, m5.bars[1].t);
});

test('fetchTdxKline 区间过滤：只返回指定日期，不以最近数据冒充', () => {
  const rows = dayRows(10);
  writeDay('sh600036', rows);
  const s = tdx.fetchTdxKline({ secid: '1.600036', klt: 101, fqt: 0, limit: 240, beg: '20261104', end: '20261104' });
  assert.equal(s.bars.length, 1);
  assert.equal(s.bars[0].t, Date.parse('2026-11-04T00:00:00+08:00'));
});

test('fetchTdxKline 异常：缺失文件 / 空文件 / 非法周期 / 板块代码', () => {
  assert.throws(() => tdx.fetchTdxKline({ secid: '1.999999', klt: 101 }), /文件不可读/);
  const dir = path.join(tmpRoot, 'sh', 'lday');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sh000001.day'), Buffer.alloc(0));
  assert.throws(() => tdx.fetchTdxKline({ secid: '1.000001', klt: 101 }), /文件为空/);
  writeDay('sh600000', dayRows(2));
  assert.throws(() => tdx.fetchTdxKline({ secid: '1.600000', klt: 104 }), /不支持周期/);
  assert.throws(() => tdx.fetchTdxKline({ secid: '90.BK0475', klt: 101 }), /不支持板块/);
});

test('fetchTdxQuote 日线兜底：昨收标记 stale 与快照日期', () => {
  writeDay('sh601398', dayRows(4));
  const q = tdx.fetchTdxQuote('1.601398');
  assert.equal(q.source, 'tdx');
  assert.equal(q.stale, true);
  assert.equal(q.price, 13.5);
  assert.equal(q.prevClose, q.price);
  assert.equal(q.quoteDate, '2026-11-05');
  assert.match(q.note, /离线报价/);
});

test('fetchTdxQuote 分钟线更新时：末根快照并标注非实时 tick', () => {
  writeDay('sh600030', dayRows(3));
  writeMinute('sh600030', [
    { date: '2026-11-05', time: '14:55', open: 12, high: 12.5, low: 11.9, close: 12.3, vol: 200, amount: 246000 },
  ]);
  const q = tdx.fetchTdxQuote('1.600030');
  assert.equal(q.stale, false);
  assert.equal(q.price, 12.3);
  assert.equal(q.prevClose, 12.5);
  assert.equal(q.change, -0.2);
  assert.match(q.note, /非实时 tick/);
});

test('fetchTdxQuote 异常：日线文件缺失时抛出可降级错误', () => {
  assert.throws(() => tdx.fetchTdxQuote('1.999998'), /文件不可读/);
});

test('listTdxCodes 扫描本地 lday 目录', () => {
  const codes = tdx.listTdxCodes();
  assert.ok(codes.some((c) => c.secid === '1.600519'));
  assert.ok(codes.some((c) => c.secid === '0.000858'));
  assert.ok(codes.every((c) => /^\d{6}$/.test(c.code)));
});

test('分钟线新鲜度守卫：落后日线时最近请求降级，历史区间仍可用', () => {
  writeMinute('sh600016', [
    { date: '2026-08-14', time: '09:30', open: 10, high: 10.1, low: 9.9, close: 10, vol: 100, amount: 1000 },
  ]);
  writeDay('sh600016', dayRows(3));
  assert.throws(() => tdx.fetchTdxKline({ secid: '1.600016', klt: 5, fqt: 0, limit: 10 }), /落后日线/);
  const hist = tdx.fetchTdxKline({ secid: '1.600016', klt: 5, fqt: 0, limit: 10, beg: '20260814', end: '20260814' });
  assert.equal(hist.bars.length, 1);
});
