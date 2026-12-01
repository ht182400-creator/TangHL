/**
 * DeepThinkCompStock 单端口代理测试（node:test）
 * ------------------------------------------------------------------
 * 覆盖：路径重写（HTML 属性 / JS 模板字符串 / CSS url）、
 * 不该重写的相对路径与业务字符串、边界情况（空输入）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

const { rewritePaths, injectThemeSync } = await import('../server/dt-proxy.mjs');

test('重写 HTML 属性中的根绝对路径', () => {
  const html = '<link href="/static/css/style.css"><script src="/static/js/app.js"></script>';
  const got = rewritePaths(html);
  assert.ok(got.includes('/dt/static/css/style.css'));
  assert.ok(got.includes('/dt/static/js/app.js'));
  assert.ok(!got.includes('src="/static/'));
});

test('重写 JS 模板字符串中的 /api 与 /report', () => {
  const js = 'fetchJSON(`${API}/api/pool?cls=all`); window.open(\'/report/latest\');';
  const got = rewritePaths(js);
  assert.ok(got.includes('${API}/dt/api/pool'));
  assert.ok(got.includes("'/dt/report/latest'"));
  assert.ok(!got.includes('${API}/api/'));
});

test('重写 CSS url() 中的 /static', () => {
  const css = 'body{background:url(/static/bg.png)}';
  assert.ok(rewritePaths(css).includes('url(/dt/static/bg.png)'));
});

test('不重复加前缀，也不误伤相对路径 / 普通文本', () => {
  assert.equal(rewritePaths('/dt/api/foo'), '/dt/api/foo');
  assert.equal(rewritePaths('./static/a.js'), './static/a.js');
  assert.equal(rewritePaths('API_BASE = "/api2/v1"'), 'API_BASE = "/api2/v1"');
  assert.equal(rewritePaths(''), '');
});

test('主题同步注入：完整 HTML 在 </body> 前注入且只注入一次', () => {
  const html = '<html><body><div>持仓</div></body></html>';
  const got = injectThemeSync(html);
  assert.ok(got.includes('id="dt-host-theme"'));
  assert.ok(got.includes('id="dt-host-sync"'));
  assert.ok(got.endsWith('</body></html>'), '注入片段必须在 </body> 之前');
  assert.equal(got.split('id="dt-host-sync"').length - 1, 1, '只注入一次');
});

test('主题同步注入：非完整文档原样返回', () => {
  assert.equal(injectThemeSync('<div>片段</div>'), '<div>片段</div>');
  assert.equal(injectThemeSync(''), '');
  // 注入内容里不引入需要重写的根绝对路径（避免被 rewritePaths 二次改写破坏脚本）
  const got = injectThemeSync('<html><body></body></html>');
  assert.ok(!got.match(/(?<!dt)\/static\//), '注入片段不含未加前缀的 /static/');
});
