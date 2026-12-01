/**
 * SSE 代理回归测试（node:test）
 * ------------------------------------------------------------------
 * 专门防止「SSE 被 0ms 超时中断」的回归。
 * 通过 DT_PORT 指向一个假上游，走真实的 handleProxy，验证：
 *  - 流持续透传直到上游关闭
 *  - Content-Type 是 text/event-stream（不是 502 JSON）
 *  - 上游 3 个事件全部到达
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** 假上游：持续推送 3 个 SSE 事件后关闭 */
const upstream = http.createServer((req, res) => {
  if (req.url === '/api/sysinfo') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"python":"test"}');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
  let n = 0;
  const timer = setInterval(() => {
    n++;
    res.write(`event: progress\ndata: {"n":${n}}\n\n`);
    if (n >= 3) {
      clearInterval(timer);
      res.end();
    }
  }, 100);
});
await new Promise((r) => upstream.listen(0, '127.0.0.1', r));

/** 宿主页：把请求交给真实 handleProxy（先设置 DT_PORT 再导入，模块常量在加载时读取） */
process.env.DT_PORT = String(upstream.address().port);
process.env.DT_ROOT = process.cwd();
const { handleProxy, DT_PREFIX } = await import('../server/dt-proxy.mjs');
const proxy = http.createServer((req, res) => {
  void handleProxy(req, res, req.url || '/', new URL(req.url || '/', 'http://localhost'));
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));

test('SSE 流完整透传，不会在首个 chunk 前被 abort', async () => {
  const base = `http://127.0.0.1:${proxy.address().port}`;
  const r = await fetch(`${base}${DT_PREFIX}/api/analyze/events`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') || '', /text\/event-stream/);
  const text = await r.text();
  assert.equal((text.match(/event: progress/g) || []).length, 3);
  assert.ok(text.includes('"n":3'));
});

test('清理', async () => {
  await new Promise((r) => proxy.close(r));
  await new Promise((r) => upstream.close(r));
});
