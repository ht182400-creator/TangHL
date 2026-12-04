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

test('聚合接口慢响应也能成功（超时放宽，不被 8s 通用超时误杀）', async () => {
  // 回归：/api/quote 在 Python 侧串行聚合十余个数据源，偶发 2~8s；
  // 之前 Node 统一 8s 超时会把它 abort 成「This operation was aborted」。
  const f = await fakeServer((_req, res, url) => {
    if (url.pathname === '/api/quote') {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'sz301311', quote: { price: 18.48 }, errors: [] }));
      }, 300); // 模拟慢响应（远小于真实超时，测试保持快速）
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  try {
    const dt = await freshModule(f.base);
    const d = await dt.getQuoteDetail('0.301311');
    assert.equal(d.quote.price, 18.48);
    assert.deepEqual(d.errors, []);
  } finally {
    await f.close();
  }
});

test('熔断按路径隔离：一条接口熔断不影响其它接口', async () => {
  // 回归：全局单熔断时，/api/stock/full 某个字段失败会把 /api/quote 一起挡住，
  // 表现为 iframe（走 /dt/*）能显示个股详情、原生交易台却提示「熔断中」。
  const f = await fakeServer((_req, res, url) => {
    if (url.pathname === '/api/sysinfo') {
      res.writeHead(503);
      res.end('sysinfo down');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: '000001', ok: true }));
  });
  try {
    const dt = await freshModule(f.base);
    // sysinfo 连续两次失败 → 它自己的路径熔断
    await assert.rejects(() => dt.getStatus(), /HTTP 503/);
    await assert.rejects(() => dt.getStatus(), /HTTP 503/);
    await assert.rejects(() => dt.getStatus(), /熔断中/);
    // 另一路径必须仍然可用（这是本测试要锁定的核心行为）
    const quote = await dt.getQuote('1.000001');
    assert.equal(quote.code, '000001');
    assert.equal(quote.ok, true);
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
