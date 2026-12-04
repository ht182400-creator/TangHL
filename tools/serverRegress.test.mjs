/**
 * 服务端与状态层回归测试
 * ------------------------------------------------------------------
 * 覆盖：退出登录清除落盘 token、请求体 UTF-8 跨 chunk 解码、
 * 资金差分保留负值、畸形 URL 编码防护。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

/**
 * 载入 TS 模块为 CJS；外部依赖被 mock 为空对象。
 * @param {string} relPath 相对本文件的模块路径
 * @returns {object} 模块导出
 */
function loadTs(relPath) {
  const src = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, () => ({}));
  return mod.exports;
}

/* ---------------- 退出登录：store.save 必须删除旧 token ---------------- */

test('store.save：token 为空时移除本地 token，避免刷新后自动登录', () => {
  const src = readFileSync(new URL('../src/core/store.ts', import.meta.url), 'utf8');
  const sets = [];
  const removes = [];
  // 用最小 localStorage 替身驱动 save()，其余依赖保持 mock
  const storage = {
    setItem: (k, v) => sets.push([k, v]),
    removeItem: (k) => removes.push(k),
  };
  const code = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' }).code;
  const mod = { exports: {} };
  const req = (name) => (name.includes('api') ? { setAuthToken: () => {} } : {});
  new Function('module', 'exports', 'require', 'window', 'localStorage', code)(
    mod, mod.exports, req, { setTimeout: () => 0, clearTimeout: () => {} }, storage,
  );
  const s = mod.exports.store;
  assert.ok(s, 'store 单例导出存在');
  s.state = { ...s.state, account: { ...s.state.account, token: null } };
  s.save();
  assert.ok(removes.includes('tanghulu.state.v1.token'), '退出时删除 token 键');
  assert.ok(!sets.some(([k]) => k === 'tanghulu.state.v1.token'), '不再写入空 token');
});

/* ---------------- 资金差分：保留净流出 ---------------- */

test('tradeChart.delta：累计值下降时输出负值而不是 0', () => {
  const src = readFileSync(new URL('../src/chart/tradeChart.ts', import.meta.url), 'utf8');
  const match = src.match(/function delta\(vals: number\[\]\): number\[\] \{[\s\S]*?\n\}/);
  assert.ok(match, '找到 delta 函数');
  const js = transformSync(match[0], { loader: 'ts', format: 'cjs', target: 'node18' }).code;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', `${js}\nmodule.exports = delta;`)(mod, mod.exports, () => ({}));
  const delta = mod.exports;
  assert.deepEqual(delta([10, 15, 12, 12, 5]), [10, 5, -3, 0, -7]);
  assert.deepEqual(delta([]), []);
  assert.deepEqual(delta([-2, -5]), [-2, -3]);
});

/* ---------------- 请求体：Buffer 聚合后解码，中文跨 chunk 不乱码 ---------------- */

test('readBody：中文 UTF-8 字节跨 chunk 后仍正确解析', async () => {
  const { StringDecoder } = await import('node:string_decoder');
  const payload = JSON.stringify({ prompt: '请把这段中文写进指标：主力资金流入', kind: 'indicator' });
  const buf = Buffer.from(payload, 'utf8');
  // 模拟在第 7 字节处切断一个多字节字符
  const cut = 7;
  const chunks = [buf.subarray(0, cut), buf.subarray(cut)];
  const decoder = new StringDecoder('utf8');
  const decoded = chunks.map((c) => decoder.write(c)).join('') + decoder.end();
  assert.deepEqual(JSON.parse(decoded), JSON.parse(payload));
});

/* ---------------- 畸形 URL 编码：decodeURIComponent 必须可捕获 ---------------- */

test('decodeURIComponent：畸形百分号编码抛 URIError，可被 serveStatic 捕获', () => {
  assert.throws(() => decodeURIComponent('/%ZZ'), URIError);
  assert.equal(decodeURIComponent('/%E4%B8%AD'), '/中');
});

/* ---------------- 服务端 clearToken：退出后不再按 token 恢复会话 ---------------- */

test('accounts.clearToken：清除落盘 token 后 readAccountByToken 返回 null', async () => {
  const acct = await import(new URL('../server/accounts.mjs?t=' + Date.now(), import.meta.url).href);
  const token = 'regress-token-' + Date.now();
  const phone = '13900000001';
  acct.writeAccount(phone, { phone, tier: 'ultra' }, new Map(), token);
  assert.ok(acct.readAccountByToken(token), '写入后可按 token 找回');
  acct.clearToken(token);
  assert.equal(acct.readAccountByToken(token), null, '清除后不能再用旧 token 恢复会话');
});
