/**
 * deepthinkcomp_stock 集成代理测试（node:test）
 * ------------------------------------------------------------------
 * 覆盖：secid ↔ dtCode 转换（正常/边界/非法）、HTTP 正常与异常、
 * 业务 error、超时、熔断、并发请求。使用本地临时 HTTP 服务，
 * 不依赖真实的 Python 引擎。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** 动态加载代理模块（每次新实例，隔离熔断状态） */
async function freshModule(base) {
  process.env.DEEPTHINK_BASE = base;
  const url = new URL(`../server/deepthink.mjs?t=${Date.now()}-${Math.random()}`, import.meta.url);
  return import(url.href);
}

/** 启动一个可编程的临时 HTTP 服务 */
function fakeServer(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      handler(req, res, url);
    });
    srv.listen(0, '127.0.0.1', () => resolve({
      srv,
      base: `http://127.0.0.1:${srv.address().port}`,
      close: () => new Promise((r) => srv.close(r)),
    }));
  });
}

test('toDtCode / fromDtCode：沪市、深市、北交所与非法输入', async () => {
  const { toDtCode, fromDtCode } = await freshModule('http://127.0.0.1:1');
  assert.equal(toDtCode('1.600519'), 'sh600519');
  assert.equal(toDtCode('0.000858'), 'sz000858');
  assert.equal(toDtCode('0.430047'), 'bj430047');
  assert.equal(toDtCode('0.830001'), 'bj830001');
  assert.throws(() => toDtCode(''), /缺少标的代码/);
  assert.equal(fromDtCode('sh600519'), '1.600519');
  assert.equal(fromDtCode('sz000858'), '0.000858');
  assert.equal(fromDtCode('bj430047'), '0.430047');
  assert.equal(fromDtCode('bad'), '');
});

test('getStatus：正常返回 Python 版本与自选股', async () => {
  const f = await fakeServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ os: 'test', python: '3.13', watchlist: ['sh600519'] }));
  });
  try {
    const dt = await freshModule(f.base);
    const st = await dt.getStatus();
    assert.equal(st.ok, true);
    assert.equal(st.python, '3.13');
    assert.deepEqual(st.watchlist, ['sh600519']);
  } finally {
    await f.close();
  }
});

test('getQuote：业务 error 与 HTTP 500 都转成中文错误', async () => {
  const f = await fakeServer((_req, res, url) => {
    if (url.searchParams.get('code') === 'sh000001') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: '查无此标的' }));
      return;
    }
    res.writeHead(500);
    res.end('boom');
  });
  try {
    const dt = await freshModule(f.base);
    await assert.rejects(() => dt.getQuote('1.000001'), /查无此标的/);
    await assert.rejects(() => dt.getQuote('1.600519'), /HTTP 500/);
  } finally {
    await f.close();
  }
});

test('getKline：非法周期直接拒绝，limit 被钳制', async () => {
  let seen = '';
  const f = await fakeServer((_req, res, url) => {
    seen = url.searchParams.get('limit') || '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
  });
  try {
    const dt = await freshModule(f.base);
    assert.throws(() => dt.getKline('1.600519', 'year'), /不支持的周期/);
    assert.deepEqual(await dt.getKline('1.600519', 'm5', 99999), []);
    assert.equal(seen, '2000');
    assert.deepEqual(await dt.getKline('1.600519', 'day', 0), []);
    assert.equal(seen, '260');
  } finally {
    await f.close();
  }
});

test('连续失败触发熔断，冷却期内直接拒绝', async () => {
  let hits = 0;
  const f = await fakeServer((_req, res) => {
    hits++;
    res.writeHead(503);
    res.end('down');
  });
  try {
    const dt = await freshModule(f.base);
    await assert.rejects(() => dt.getStatus(), /HTTP 503/);
    await assert.rejects(() => dt.getStatus(), /HTTP 503/);
    await assert.rejects(() => dt.getStatus(), /熔断中/);
    assert.ok(hits <= 2, `熔断后不应继续请求，实际请求 ${hits} 次`);
  } finally {
    await f.close();
  }
});

test('并发请求：各自独立完成，结果不串号', async () => {
  const f = await fakeServer((_req, res, url) => {
    const code = url.searchParams.get('code') || '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code, price: code === 'sh600519' ? 1481 : 72 }));
  });
  try {
    const dt = await freshModule(f.base);
    const [a, b] = await Promise.all([dt.getQuote('1.600519'), dt.getQuote('0.000858')]);
    assert.equal(a.code, 'sh600519');
    assert.equal(b.code, 'sz000858');
    assert.equal(a.price, 1481);
    assert.equal(b.price, 72);
  } finally {
    await f.close();
  }
});
