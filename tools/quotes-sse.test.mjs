/**
 * 行情 SSE 聚合推送的单元测试。
 * ------------------------------------------------------------------
 * 覆盖设计契约（server/quotes-sse.mjs）：
 *   1. 订阅聚合：多客户端按 secid 并集拉上游，且各客户端只收到自己的订阅集；
 *   2. 首连快照：连接时立即下发最近一次已知数据；
 *   3. 按需启停：最后一个客户端断开后停止上游轮询；
 *   4. 上游失败静默：不炸连接、下一轮再试；
 *   5. 防重入：上一轮未完成时跳过本轮；
 *   6. 心跳：SSE 注释行按心跳间隔下发。
 *
 * 测试设计技术：等价类（有订阅/无订阅）+ 状态转换（连接→推送→断开）+
 * 错误推测（上游异常/客户端提前断开）。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuotesStream } from '../server/quotes-sse.mjs';

/** 可手动触发定时器的假 timer 总线（挂到全局 setInterval/clearInterval） */
function fakeTimers() {
  const tasks = new Map();
  let seq = 0;
  const origSet = globalThis.setInterval;
  const origClear = globalThis.clearInterval;
  const api = {
    setInterval(fn, ms) {
      const id = ++seq;
      tasks.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      tasks.delete(id);
    },
    async fireAll() {
      const snapshot = [...tasks.values()];
      for (const t of snapshot) await t.fn();
    },
    size: () => tasks.size,
    install() {
      globalThis.setInterval = api.setInterval;
      globalThis.clearInterval = api.clearInterval;
    },
    restore() {
      globalThis.setInterval = origSet;
      globalThis.clearInterval = origClear;
    },
  };
  return api;
}

/** 假 SSE 客户端（收集写出的帧，可模拟断开） */
function fakeRes() {
  const frames = [];
  const listeners = {};
  return {
    frames,
    closed: false,
    write(chunk) {
      frames.push(chunk);
      return true;
    },
    on(event, fn) {
      listeners[event] = fn;
    },
    get writableEnded() {
      return this.closed;
    },
    emitClose() {
      this.closed = true;
      listeners.close?.();
    },
    /** 解析出 (event, data) 对 */
    events() {
      return frames
        .filter((f) => f.startsWith('event:'))
        .map((f) => {
          const [evLine, dataLine] = f.trim().split('\n');
          return { event: evLine.slice(7), data: JSON.parse(dataLine.slice(6)) };
        });
    },
  };
}

const QUOTES = {
  '1.600519': { secid: '1.600519', price: 1481, pct: 1.2 },
  '0.300750': { secid: '0.300750', price: 220, pct: -0.5 },
  '1.000001': { secid: '1.000001', price: 3653, pct: 0.3 },
};

test('聚合推送：并集拉上游、按订阅集过滤下发', async () => {
  const timers = fakeTimers();
  timers.install();
  const pulls = [];
  const stream = createQuotesStream({
    fetchQuotes: async (secids) => {
      pulls.push([...secids]);
      return secids.map((s) => QUOTES[s]).filter(Boolean);
    },
    intervalMs: 5_000,
    heartbeatMs: 60_000,
  });

  const a = fakeRes();
  const b = fakeRes();
  stream.addClient(a, ['1.600519']);
  stream.addClient(b, ['0.300750', '1.000001']);

  // 触发一轮拉取：上游收到的是并集
  await timers.fireAll();
  assert.deepEqual(pulls[0].sort(), ['0.300750', '1.000001', '1.600519']);

  // 客户端只收到自己订阅的数据
  const aData = a.events().at(-1);
  const bData = b.events().at(-1);
  assert.equal(aData.event, 'quotes');
  assert.deepEqual(aData.data.quotes.map((q) => q.secid), ['1.600519']);
  assert.deepEqual(bData.data.quotes.map((q) => q.secid).sort(), ['0.300750', '1.000001']);

  assert.equal(stream.clientCount(), 2);
  stream.dispose();
  timers.restore();
});

test('首连快照：连接时立即下发最近一次已知数据', async () => {
  const timers = fakeTimers();
  timers.install();
  const stream = createQuotesStream({
    fetchQuotes: async () => Object.values(QUOTES),
    intervalMs: 5_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  await timers.fireAll(); // 产生 lastQuotes
  a.frames.length = 0; // 清空，只看首连快照

  const b = fakeRes();
  stream.addClient(b, ['1.600519']);
  const bData = b.events();
  assert.equal(bData.length, 1);
  assert.deepEqual(bData[0].data.quotes.map((q) => q.secid), ['1.600519']);
  stream.dispose();
  timers.restore();
});

test('按需启停：最后一个客户端断开后停止轮询与心跳', async () => {
  const timers = fakeTimers();
  timers.install();
  const stream = createQuotesStream({
    fetchQuotes: async () => Object.values(QUOTES),
    intervalMs: 5_000,
    heartbeatMs: 15_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  assert.equal(timers.size(), 2, '应有拉取 + 心跳两个定时器');

  a.emitClose();
  assert.equal(stream.clientCount(), 0);
  assert.equal(timers.size(), 0, '无订阅者时必须停表，绝不空转上游');
  stream.dispose();
  timers.restore();
});

test('上游失败静默：不炸连接，下一轮自动再试', async () => {
  const timers = fakeTimers();
  timers.install();
  let fail = true;
  const stream = createQuotesStream({
    fetchQuotes: async () => {
      if (fail) throw new Error('upstream down');
      return Object.values(QUOTES);
    },
    intervalMs: 5_000,
    heartbeatMs: 60_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  await timers.fireAll(); // 失败轮：不写数据帧
  assert.equal(a.events().length, 0);

  fail = false;
  await timers.fireAll(); // 恢复轮：正常推送
  assert.equal(a.events().length, 1);
  stream.dispose();
  timers.restore();
});

test('防重入：上一轮未完成时跳过本轮', async () => {
  const timers = fakeTimers();
  timers.install();
  let resolvePull;
  let pullCount = 0;
  const stream = createQuotesStream({
    fetchQuotes: (secids) => {
      pullCount += 1;
      return new Promise((resolve) => {
        resolvePull = () => resolve(secids.map((s) => QUOTES[s]).filter(Boolean));
      });
    },
    intervalMs: 5_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  const p1 = timers.fireAll(); // 第一轮挂起
  await timers.fireAll(); // 第二轮应被防重入跳过
  assert.equal(pullCount, 1, String(pullCount));
  resolvePull?.();
  await p1;
  stream.dispose();
  timers.restore();
});

test('心跳：按间隔下发 SSE 注释行', async () => {
  const timers = fakeTimers();
  timers.install();
  const stream = createQuotesStream({
    fetchQuotes: async () => Object.values(QUOTES),
    intervalMs: 5_000,
    heartbeatMs: 15_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  a.frames.length = 0;
  await timers.fireAll(); // 心跳帧以「: hb」注释行形式写出
  assert.ok(a.frames.some((f) => f.startsWith(': hb')), a.frames.join(''));
  stream.dispose();
  timers.restore();
});

test('无效订阅清理：客户端关闭后不再收到推送', async () => {
  const timers = fakeTimers();
  timers.install();
  const stream = createQuotesStream({
    fetchQuotes: async () => Object.values(QUOTES),
    intervalMs: 5_000,
    heartbeatMs: 60_000,
  });

  const a = fakeRes();
  stream.addClient(a, ['1.600519']);
  a.closed = true; // 模拟半关闭：close 事件尚未触发前 writableEnded 已为 true
  await timers.fireAll();
  assert.equal(a.events().length, 0, 'writableEnded 的客户端不写帧');
  stream.dispose();
  timers.restore();
});
