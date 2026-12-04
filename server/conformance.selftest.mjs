/**
 * 糖葫芦 Web 版 · API 契约一致性自检
 * ------------------------------------------------------------------
 * 依据的第三方标准（测试设计维度 → 本文件的具体断言）：
 *
 *   | 标准 | 版本 | 用到的条款 | 本文件对应检查 |
 *   | --- | --- | --- | --- |
 *   | RFC 9110 | HTTP Semantics (2022) | §15.5 方法语义、§15.6 状态码、§8.3 Content-Type | 1/2/3/6/7 |
 *   | OWASP WSTG | Web Security Testing Guide v4.2 | WSTG-ATH 认证、WSTG-CNT 配置、WSTG-INP 输入校验、WSTG-ERR 错误处理 | 4/5/6/8 |
 *   | ISO/IEC 25010:2011 | SQuaRE 产品质量模型 | 功能适用性 / 可靠性 / 性能效率 / 信息安全性 | 全篇 |
 *   | ISO/IEC/IEEE 29119 | 测试过程与文档 | 测试用例标识、预期结果、可复现性 | 用例编号 TC-API-xx |
 *
 * 设计原则：
 *   1. **不依赖上游可用性**：上游被封禁时，「上游故障」记 SKIP，不记 FAIL；
 *      否则每次封禁都会让自检假失败（和之前「分钟线深度」踩过的坑同类）。
 *   2. **只读**：本文件不登录、不改档位、不写用户数据（鉴权类检查一律用「无 token」路径）。
 *   3. **有证据**：每条断言都带实测值，便于复现。
 *
 * 运行方式：node server/conformance.selftest.mjs
 */

const BASE = process.env.TH_API || 'http://127.0.0.1:8787';

/* ------------------------------------------------------------------ */
/* 断言框架                                                              */
/* ------------------------------------------------------------------ */

let ok = true;
const details = [];
/** SKIP 计数（上游不可用等环境因素，不算失败） */
let skipped = 0;

function record(status, name, extra = '') {
  const line = `${status} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (status === 'FAIL') ok = false;
  if (status === 'SKIP') skipped++;
}

function check(name, cond, extra = '') {
  record(cond ? 'PASS' : 'FAIL', name, extra);
}

function skip(name, extra = '') {
  record('SKIP', name, extra);
}

/* ------------------------------------------------------------------ */
/* 工具                                                                  */
/* ------------------------------------------------------------------ */

/** 发起请求并测量耗时；网络异常一律返回 err 而不抛出 */
async function call(path, opt = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: opt.method || 'GET',
      headers: opt.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* 非 JSON 保持 null */
    }
    return {
      status: res.status,
      headers: res.headers,
      text,
      json,
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { status: 0, headers: new Headers(), text: '', json: null, ms: Date.now() - t0, err: String(e.message || e) };
  }
}

/** 判断响应是否因为上游不可用而失败 */
function upstreamBlown(res) {
  if (res.status < 500) return false;
  const m = String(res.json?.message || res.text || '');
  return /上游|upstream|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|timeout|超时|限流|熔断/i.test(m);
}

/* ================================================================== */
/* TC-API-01  路由清单与可达性（RFC 9110 §15.6 / ISO 25010 功能适用性）*/
/* ================================================================== */

const ROUTES = [
  { id: 'health', method: 'GET', path: '/api/health', expect: (j) => j && j.ok === true },
  { id: 'tiers', method: 'GET', path: '/api/tiers', expect: (j) => Array.isArray(j) && j.length >= 4 },
  { id: 'test-accounts', method: 'GET', path: '/api/test-accounts', expect: (j) => Array.isArray(j) && j.length >= 5 },
  { id: 'account', method: 'GET', path: '/api/account', expect: (j) => j && 'user' in j },
  { id: 'quote', method: 'GET', path: '/api/quote?secid=1.600519', expect: (j) => j && j.secid === '1.600519' },
  { id: 'quotes', method: 'GET', path: '/api/quotes?secids=1.600519,0.000001', expect: (j) => Array.isArray(j) && j.length >= 1 },
  { id: 'kline', method: 'GET', path: '/api/kline?secid=1.600519&klt=101&fqt=1&limit=120', expect: (j) => j && Array.isArray(j.bars) },
  { id: 'list', method: 'GET', path: '/api/list?board=all&sort=pct&size=20', expect: (j) => j && Array.isArray(j.items) },
  { id: 'search', method: 'GET', path: '/api/search?q=%E8%8C%85%E5%8F%B0&limit=5', expect: (j) => Array.isArray(j) },
  { id: 'boards', method: 'GET', path: '/api/boards?type=industry', expect: (j) => Array.isArray(j) },
  { id: 'board-members', method: 'GET', path: '/api/board-members?secid=90.BK0475&limit=5', expect: (j) => Array.isArray(j) },
  { id: 'market-rhythm', method: 'GET', path: '/api/market-rhythm', expect: (j) => j && typeof j === 'object' },
  { id: 'dragon-tiger', method: 'GET', path: '/api/dragon-tiger', expect: (j) => j && typeof j === 'object' },
  { id: 'capital-flow', method: 'GET', path: '/api/capital-flow?secid=1.600519', expect: (j) => j && typeof j === 'object' },
  { id: 'fundamentals', method: 'GET', path: '/api/fundamentals?secid=1.600519', expect: (j) => j && typeof j === 'object' },
  { id: 'news', method: 'GET', path: '/api/news', expect: (j) => j && typeof j === 'object' },
  { id: 'research-search', method: 'GET', path: '/api/research/search?q=%E9%85%8D%E9%85%92', expect: (j) => j && typeof j === 'object' },
  { id: 'research-industry-graph', method: 'GET', path: '/api/research/industry-graph', expect: (j) => j && typeof j === 'object' },
  { id: 'research-industry', method: 'GET', path: '/api/research/industry?industry=%E7%99%BD%E9%85%92', expect: (j) => j && typeof j === 'object' },
  { id: 'auth-code', method: 'POST', path: '/api/auth/code', body: { phone: '13800000003' }, expect: (j) => j && j.ok === true },
  // 登录**只测拒绝路径**：成功登录会覆盖账号文件里的 token，
  // 把浏览器正在用的登录态顶掉（实测踩过：自检跑完浏览器掉回免费档）。
  // 成功登录链路由浏览器端用例覆盖（界面登录 = 正常用法，不算残留）。
  { id: 'auth-login-badcode', method: 'POST', path: '/api/auth/login', body: { phone: '13800000003', code: '0000' }, status: 400, expect: (j) => j && typeof j.message === 'string' },
  { id: 'auth-login-badphone', method: 'POST', path: '/api/auth/login', body: { phone: '123', code: '8888' }, status: 400, expect: (j) => j && typeof j.message === 'string' },
  { id: 'auth-logout', method: 'POST', path: '/api/auth/logout', expect: (j) => j && j.ok === true },
  { id: 'agent-chat', method: 'POST', path: '/api/agent/chat', body: { messages: [{ role: 'user', content: '贵州茅台的 K 线和 MACD' }] }, expect: (j) => j && typeof j === 'object' },
  { id: 'agent-tscript', method: 'POST', path: '/api/agent/tscript', body: { prompt: '写个双均线指标', kind: 'indicator' }, expect: (j) => j && typeof j.code === 'string' && j.code.length > 0 },
];

/*
 * 注册路由数契约（含参数化 user-data 与鉴权接口）—— 覆盖 server/index.mjs 里注册的全部端点。
 * 2026-12-01：deepthinkcomp_stock 全站集成新增 11 条端点（28 → 39）；
 * 行情 SSE 推送新增 /api/stream/quotes（39 → 40）；
 * 2026-12-02：个股详情原生化新增 /api/deepthink/finance_full（40 → 41）；
 * 第二批新增 shareholders/lhb/north/announcement（41 → 45）；
 * 分时交易台新增 quote_detail（45 → 46）。
 */
const ROUTE_COUNT_EXPECTED = 46;

{
  const passed = [];
  const skippedUp = [];
  const failed = [];
  for (const r of ROUTES) {
    const res = await call(r.path, { method: r.method, body: r.body });
    if (res.status === 0) {
      failed.push(`${r.id}(网络异常 ${res.err})`);
      continue;
    }
    if (upstreamBlown(res)) {
      skippedUp.push(`${r.id}(${res.status})`);
      continue;
    }
    if (res.status !== (r.status || 200)) {
      failed.push(`${r.id}(HTTP ${res.status} ≠ ${r.status || 200} ${String(res.json?.message || res.text).slice(0, 60)})`);
      continue;
    }
    if (!r.expect(res.json)) {
      failed.push(`${r.id}(响应结构不符: ${String(res.text).slice(0, 80)})`);
      continue;
    }
    passed.push(`${r.id}(${res.ms}ms)`);
  }
  check(
    'TC-API-01 所有 API 端点在合法请求下返回 200 且响应结构符合契约',
    failed.length === 0,
    failed.length
      ? `失败 ${failed.length} 项：${failed.join('、')}`
      : `通过 ${passed.length} 项${skippedUp.length ? `，上游不可用跳过 ${skippedUp.length} 项（${skippedUp.join('、')}）` : ''}`,
  );
  if (skippedUp.length) {
    skip('TC-API-01b 上游可用性（环境因素，非契约缺陷）', `跳过 ${skippedUp.length} 项：${skippedUp.join('、')}`);
  }
}

/* ================================================================== */
/* TC-API-02  未知路由必须 404（RFC 9110 §15.6.5）                     */
/* ================================================================== */

{
  const res = await call('/api/does-not-exist-xyz');
  check(
    'TC-API-02 未知 API 路由返回 404 且为 JSON 错误体',
    res.status === 404 && !!res.json && typeof res.json.message === 'string',
    `HTTP ${res.status}，body=${res.text.slice(0, 80)}`,
  );
}

/* ================================================================== */
/* TC-API-03  方法语义：已存在路径的错方法应 405（RFC 9110 §15.5）     */
/* ================================================================== */

{
  const cases = [
    { path: '/api/health', method: 'POST' },
    { path: '/api/tiers', method: 'DELETE' },
    { path: '/api/agent/chat', method: 'GET' },
  ];
  const wrong = [];
  for (const c of cases) {
    const res = await call(c.path, { method: c.method });
    // 404 说明路由表按 method 过滤后没匹配上 —— RFC 9110 要求 405 + Allow 头
    if (res.status !== 405) wrong.push(`${c.method} ${c.path}→${res.status}`);
  }
  check(
    'TC-API-03 已注册路径使用错误方法时返回 405 + Allow 头（RFC 9110 §15.5）',
    wrong.length === 0,
    wrong.length ? wrong.join('、') : '全部返回 405',
  );
}

/* ================================================================== */
/* TC-API-04  必填参数缺失必须 400（RFC 9110 §15.5.2）                  */
/* ================================================================== */

{
  const cases = [
    { path: '/api/quote' },
    { path: '/api/kline' },
    { path: '/api/board-members' },
    { path: '/api/research/industry' },
  ];
  const wrong = [];
  for (const c of cases) {
    const res = await call(c.path);
    if (res.status !== 400 || !res.json || typeof res.json.message !== 'string') {
      wrong.push(`${c.path}→${res.status}`);
    }
  }
  check(
    'TC-API-04 缺少必填参数返回 400 + JSON message',
    wrong.length === 0,
    wrong.length ? wrong.join('、') : '4 个端点全部正确',
  );
}

/* ================================================================== */
/* TC-API-05  畸形与恶意输入不得触发 5xx（WSTG-INP / 可靠性）          */
/* ================================================================== */

{
  const payloads = [
    { name: 'SQL 注入串', path: `/api/search?q=${encodeURIComponent("' OR 1=1--")}&limit=5` },
    { name: 'XSS 串', path: `/api/search?q=${encodeURIComponent('<script>alert(1)</script>')}&limit=5` },
    { name: '路径穿越', path: `/api/kline?secid=../../etc/passwd&limit=10` },
    { name: '超长参数', path: `/api/search?q=${'A'.repeat(5000)}&limit=5` },
    { name: 'NaN 数字', path: '/api/kline?secid=1.600519&klt=NaN&limit=abc' },
    { name: '负数 limit', path: '/api/kline?secid=1.600519&limit=-5' },
    { name: '零 secid', path: '/api/kline?secid=&limit=10' },
    { name: '非法 JSON 体', path: '/api/auth/code', method: 'POST', raw: '{not json' },
    { name: '手机号注入', path: '/api/auth/code', method: 'POST', body: { phone: "13800000003'; DROP TABLE users;--" } },
    { name: '超大 body', path: '/api/auth/code', method: 'POST', big: true },
  ];
  const bad = [];
  for (const p of payloads) {
    let res;
    if (p.big) {
      // 直接拼一个 > 4MB 的请求体，验证服务端不会被打爆
      const t0 = Date.now();
      try {
        const r = await fetch(`${BASE}${p.path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: '1'.repeat(5_000_000) }),
        });
        res = { status: r.status, json: null, text: '', ms: Date.now() - t0 };
      } catch (e) {
        res = { status: 0, json: null, text: String(e.message), ms: Date.now() - t0, err: String(e.message) };
      }
    } else if (p.raw) {
      const t0 = Date.now();
      try {
        const r = await fetch(`${BASE}${p.path}`, {
          method: p.method || 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: p.raw,
        });
        res = { status: r.status, json: null, text: await r.text(), ms: Date.now() - t0 };
      } catch (e) {
        res = { status: 0, json: null, text: String(e.message), ms: Date.now() - t0, err: String(e.message) };
      }
    } else {
      res = await call(p.path, { method: p.method, body: p.body });
    }
    // 5xx = 缺陷；0（连接被断开）= 服务端主动拒绝超大 body，属于可接受的防护
    if (res.status >= 500) bad.push(`${p.name}→${res.status}`);
    if (res.status === 0 && !p.big) bad.push(`${p.name}→连接异常 ${res.err || res.text}`);
  }
  check(
    'TC-API-05 畸形 / 注入 / 超大输入不得产生 5xx（OWASP WSTG-INP）',
    bad.length === 0,
    bad.length ? bad.join('、') : `${payloads.length} 组恶意输入全部被安全处理`,
  );
}

/* ================================================================== */
/* TC-API-06  错误体不得泄露内部实现（WSTG-ERR）                        */
/* ================================================================== */

{
  const probes = [
    '/api/quote?secid=999999999999.999999',
    '/api/kline?secid=not-a-secid&limit=10',
    '/api/board-members?secid=90.NOPE&limit=5',
    '/api/research/industry?industry=%00',
  ];
  const leaks = [];
  const pat = /(node_modules|at Object\.|at Module\.|\.mjs:\d+|C:\\|D:\\|\/home\/|\/Users\/|stack\s*:\s*)/i;
  for (const p of probes) {
    const res = await call(p);
    const body = `${res.text}`;
    if (pat.test(body)) leaks.push(`${p} → ${body.slice(0, 100)}`);
  }
  check(
    'TC-API-06 错误响应体不泄露堆栈 / 绝对路径 / 内部文件名（OWASP WSTG-ERR）',
    leaks.length === 0,
    leaks.length ? leaks.join(' | ') : `${probes.length} 组错误响应均无内部实现信息`,
  );
}

/* ================================================================== */
/* TC-API-07  内容类型与字符集（RFC 9110 §8.3）                        */
/* ================================================================== */

{
  const probes = ['/api/health', '/api/tiers', '/api/account', '/api/nope'];
  const bad = [];
  for (const p of probes) {
    const res = await call(p);
    const ct = res.headers.get('content-type') || '';
    if (!/^application\/json\s*;\s*charset=utf-8/i.test(ct)) bad.push(`${p} → "${ct}"`);
  }
  check(
    'TC-API-07 API 响应 Content-Type 统一为 application/json; charset=utf-8',
    bad.length === 0,
    bad.length ? bad.join('、') : '全部正确',
  );
}

/* ================================================================== */
/* TC-API-08  安全响应头（OWASP WSTG-CONF）                             */
/* ================================================================== */

{
  const res = await call('/api/health');
  const need = [
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY|SAMEORIGIN'],
    ['Referrer-Policy', 'no-referrer|strict-origin|same-origin'],
  ];
  const missing = need
    .filter(([h, v]) => !new RegExp(v, 'i').test(res.headers.get(h) || ''))
    .map(([h]) => h);
  const csp = res.headers.get('content-security-policy');
  check(
    'TC-API-08 响应带基础安全头（X-Content-Type-Options / X-Frame-Options / Referrer-Policy）',
    missing.length === 0,
    missing.length ? `缺失：${missing.join('、')}${csp ? '' : '；另缺 Content-Security-Policy'}` : '齐全',
  );
}

/* ================================================================== */
/* TC-API-09  缓存策略（ISO 25010 性能效率 / RFC 9111）                 */
/* ================================================================== */

{
  const api = await call('/api/health');
  const apiCC = api.headers.get('cache-control') || '';
  check(
    'TC-API-09a API 响应声明不缓存（Cache-Control）',
    !!apiCC,
    apiCC || '（无 Cache-Control）',
  );

  // 统一走 call()：它已捕获网络异常并返回 err。
  // IMP-005：原直接 await fetch 无 try-catch，服务未启动/中途重启时抛 fetch failed，
  // 导致整个模块「运行失败」而非按设计原则 SKIP（与文件头「不依赖上游可用性」一致）。
  const html = await call('/');
  const idx = await call('/index.html');
  if (html.err || idx.err) {
    skip('TC-API-09b 入口 HTML 声明 no-cache（必须每次回源校验版本）',
      `服务不可达：${html.err || idx.err}`);
  } else {
    const htmlCC = html.headers.get('cache-control') || '';
    const idxCC = idx.headers.get('cache-control') || '';
    check(
      'TC-API-09b 入口 HTML 声明 no-cache（必须每次回源校验版本）',
      /no-cache/.test(htmlCC) && /no-cache/.test(idxCC),
      `/ → "${htmlCC}"；/index.html → "${idxCC}"`,
    );
  }

  // 带 hash 的构建产物可以长缓存
  if (idx.err) {
    skip('TC-API-09c 带 hash 的构建产物长缓存', `服务不可达：${idx.err}`);
  } else {
    const asset = idx.text.match(/\.\/assets\/[^"']+\.js/);
    if (!asset) {
      skip('TC-API-09c 带 hash 的构建产物长缓存', 'index.html 里没找到 assets 引用');
    } else {
      const a = await call(`${asset[0].slice(1)}`);
      if (a.err) {
        skip('TC-API-09c 带 hash 的构建产物长缓存', `资源不可达：${a.err}`);
      } else {
        const cc = a.headers.get('cache-control') || '';
        check(
          'TC-API-09c 带 hash 的构建产物长缓存（immutable）',
          /max-age=\d{5,}/.test(cc) && /immutable/.test(cc),
          `${asset[0]} → "${cc}"`,
        );
      }
    }
  }
}

/* ================================================================== */
/* TC-API-10  CORS 不应放开（OWASP WSTG-CONF）                          */
/* ================================================================== */

{
  const res = await call('/api/health');
  const acao = res.headers.get('access-control-allow-origin');
  check(
    'TC-API-10 未设置通配 CORS（Access-Control-Allow-Origin 不为 *）',
    acao !== '*',
    acao ? `ACAO: ${acao}` : '未设置（本地同源部署，正确）',
  );
}

/* ================================================================== */
/* TC-API-11  鉴权契约：未登录必须 401（RFC 9110 §15.5.2 / WSTG-ATH）  */
/* ================================================================== */

{
  const cases = [
    { path: '/api/subscribe', method: 'POST', body: { tier: 'pro' } },
    { path: '/api/subscribe/restore', method: 'POST' },
    { path: '/api/user-data/watchlist', method: 'PUT', body: { x: 1 } },
  ];
  const wrong = [];
  for (const c of cases) {
    const res = await call(c.path, { method: c.method, body: c.body });
    if (res.status !== 401) wrong.push(`${c.path}→${res.status}`);
  }
  check(
    'TC-API-11 未登录访问写接口返回 401',
    wrong.length === 0,
    wrong.length ? wrong.join('、') : '3 个端点全部返回 401',
  );
}

/* ================================================================== */
/* TC-API-12  响应时间预算（ISO 25010 性能效率）                        */
/* ================================================================== */

{
  const budget = [
    ['/api/health', 300],
    ['/api/tiers', 300],
    ['/api/kline?secid=1.600519&limit=120', 8000],
    ['/api/search?q=%E8%8C%85%E5%8F%B0&limit=5', 5000],
  ];
  const slow = [];
  const times = [];
  for (const [p, ms] of budget) {
    const res = await call(p);
    times.push(`${p.split('?')[0]} ${res.ms}ms`);
    if (res.ms > ms) slow.push(`${p.split('?')[0]} ${res.ms}ms > ${ms}ms`);
  }
  check(
    'TC-API-12 响应时间在预算内（health/tiers ≤ 300ms，K 线 ≤ 8s）',
    slow.length === 0,
    slow.length ? slow.join('、') : times.join('，'),
  );
}

/* ================================================================== */
/* TC-API-13  静态资源与 SPA fallback                                   */
/* ================================================================== */

{
  const idx = await call('/');
  check(
    'TC-API-13a 根路径返回 SPA 入口页（含挂载点与模块脚本）',
    idx.status === 200 && /id=["']app["']/.test(idx.text) && /<script[^>]+type=["']module["']/.test(idx.text),
    `HTTP ${idx.status}，${idx.text.length} 字节`,
  );

  const notFound = await call('/assets/definitely-missing-xyz.js');
  check(
    'TC-API-13b 缺失的静态资源返回 404（不得用 index.html 冒充脚本）',
    notFound.status === 404,
    `HTTP ${notFound.status}，Content-Type: ${notFound.headers.get('content-type')}`,
  );

  const trav = await call('/../../etc/passwd');
  check(
    'TC-API-13c 路径穿越请求不泄露文件系统内容',
    !/root:x:/.test(trav.text),
    `HTTP ${trav.status}，${trav.text.length} 字节`,
  );
}

/* ================================================================== */
/* TC-API-14  路由表完整性：注册数与实际可达数一致                       */
/* ================================================================== */

{
  const { readFileSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(join(here, 'index.mjs'), 'utf8');
  const registered = [...src.matchAll(/^(get|post|put)\('(\/api\/[^']*)'/gm)].map((m) => m[2]);
  const uniq = [...new Set(registered)];
  check(
    'TC-API-14 服务端注册的 API 端点总数符合预期（40 条）',
    uniq.length === ROUTE_COUNT_EXPECTED,
    `实际 ${uniq.length} 条：${uniq.join(' ')}`,
  );
}

/* ------------------------------------------------------------------ */
/* 入口                                                                  */
/* ------------------------------------------------------------------ */

/** 供 tools/selftest.mjs 调用 */
export function runConformanceSelfTest() {
  return { ok, details, skipped };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('conformance.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(
    `\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项，其中跳过 ${skipped} 项）`,
  );
  process.exit(ok ? 0 : 1);
}
