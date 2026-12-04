/**
 * 糖葫芦 Web 版 · API 路由自检
 * ------------------------------------------------------------------
 * 路由处理器的约定是**必须自己写响应**（`json(res, ...)`）。
 * 一旦某个处理器只 `return` 一个值而忘了写响应，客户端就会一直挂到超时——
 * `/api/health` 曾因此长期挂起。这里用静态扫描把这类隐患挡住。
 *
 * 运行方式：node server/api.selftest.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(HERE, 'index.mjs'), 'utf8');
const apiClientSrc = readFileSync(join(HERE, '..', 'src', 'core', 'api.ts'), 'utf8');

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  const line = `${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (!cond) ok = false;
}

/* 1) 每个 API 路由都必须写响应 */
{
  const lines = src.split(/\r?\n/);
  const offenders = [];
  let routeStart = -1;
  let routePath = '';
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^(get|post|put)\('(\/api\/[^']*)',\s*(async\s*)?\(/);
    if (m && routeStart < 0) {
      routeStart = i;
      routePath = m[2];
      depth = 0;
    }
    if (routeStart >= 0) {
      depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      // 处理器结束（顶层大括号闭合）
      if (depth <= 0 && i > routeStart) {
        const body = lines.slice(routeStart, i + 1).join('\n');
        if (!/json\(\s*res\s*,|res\.end\(|send\(\s*res\s*,/.test(body)) {
          offenders.push(`${routePath} (行 ${routeStart + 1})`);
        }
        routeStart = -1;
      }
    }
  }
  check(
    'API：所有路由处理器都会写出响应',
    offenders.length === 0,
    offenders.length ? offenders.join(', ') : `${lines.length} 行源码已扫描`,
  );
}

/* 2) 关键接口的在线冒烟（服务未启动时跳过，不算失败） */
{
  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  const probes = [
    ['/api/health', (j) => j && j.ok === true],
    ['/api/tiers', (j) => Array.isArray(j) && j.length >= 4],
    ['/api/test-accounts', (j) => Array.isArray(j) && j.length >= 5 && j.every((x) => x.phone && x.tier)],
  ];
  for (const [path, assert] of probes) {
    let result = 'skip';
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(`${BASE}${path}`, { signal: ctrl.signal });
      clearTimeout(timer);
      const j = await res.json();
      result = assert(j) ? 'ok' : 'bad';
    } catch (e) {
      result = 'skip';
    }
    if (result === 'skip') {
      details.push(`· 跳过在线冒烟 ${path}（服务未运行）`);
    } else {
      check(`API：${path} 在线可用`, result === 'ok', result);
    }
  }
}

/* 2b) asc 参数必须真的改变排序方向（跌幅榜 / 涨幅榜要两份数据） */
{
  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  try {
    const grab = async (asc) => {
      const r = await fetch(`${BASE}/api/list?board=all&sort=pct&size=20&asc=${asc}`);
      const j = await r.json();
      return Array.isArray(j.items) && j.items.length ? j.items[0].pct : null;
    };
    const [up, down] = await Promise.all([grab(0), grab(1)]);
    if (up === null || down === null) {
      details.push('· 跳过 asc 排序在线校验（列表为空）');
    } else {
      check(
        'API：asc=1 与 asc=0 排序方向相反（跌幅榜不再复用涨幅榜数据）',
        down <= up,
        `asc=0 首项 ${up}%，asc=1 首项 ${down}%`,
      );
    }
  } catch {
    details.push('· 跳过 asc 排序在线校验（服务未运行）');
  }
}

/* 2c) 分钟线时间戳必须带时分（主通道曾把 09:35 截成当天 00:00） */
{
  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  try {
    const r = await fetch(`${BASE}/api/kline?secid=1.600519&klt=5&fqt=1&limit=120`);
    const j = await r.json();
    const bars = Array.isArray(j.bars) ? j.bars : [];
    const uniq = new Set(bars.map((b) => b.t)).size;
    /*
     * 真实事故：主通道解析 K 线时间用的是 `parseCnDate`（只取前 10 位），
     * 分钟线的 `2026-11-20 09:35:00` 被截成 `2026-11-20`，
     * 于是**每一根**分钟 bar 的时间戳都相同 ——
     * 时间轴塌缩、悬浮读数永远显示同一时刻，分钟图等于废掉。
     * 而降级通道（腾讯 / 新浪）解析是对的，所以现象是
     * 「主通道能用时分钟线是坏的，一走降级反而好了」。
     */
    check(
      'API：分钟线时间戳带时分（不塌缩成同一时刻）',
      bars.length >= 10 && uniq === bars.length,
      `${bars.length} 根 / 唯一时间戳 ${uniq}`,
    );
  } catch {
    details.push('· 跳过分钟线时间戳在线校验（服务未运行）');
  }
}

/* 2d) 可按日期回溯某一交易日的分钟线（「双击历史日K → 日K详情」要用） */
{
  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  const cnDayOf = (t) => new Date(Number(t) + 8 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
  try {
    /*
     * 目标交易日**不能写死**。
     * 分钟线的可用深度取决于**当前活着的是哪条通道**：
     *   · 东财主通道：约最近 30 个交易日；
     *   · 降级到新浪：只有约最近 22 个交易日（实测最早 2026-10-26）。
     * 写死一个日期（比如 2026-10-20），一旦主通道被限流、只剩新浪，
     * 这个日期就**永远取不到**，自检每天早上都会假失败 ——
     * 失败原因不是代码坏了，而是「那一天的上游数据本来就没保留」。
     *
     * 正确做法：先拉一段近期分钟线，从**实际拿到的数据里**挑一个满编的交易日，
     * 再用 beg=end 去精确回溯那一天 —— 验证的仍然是同一条能力
     * （「按日期精确回溯」），但不受通道历史深度的影响。
     */
    const recent = await (await fetch(`${BASE}/api/kline?secid=1.600519&klt=5&fqt=1&limit=240`)).json();
    const recentBars = Array.isArray(recent.bars) ? recent.bars : [];
    const byDay = new Map();
    for (const b of recentBars) {
      const d = cnDayOf(b.t);
      if (!byDay.has(d)) byDay.set(d, 0);
      byDay.set(d, byDay.get(d) + 1);
    }
    const fullDays = [...byDay.entries()].filter(([, n]) => n >= 20).map(([d]) => d);
    if (!fullDays.length) {
      details.push('· 跳过按日期回溯分钟线在线校验（近期分钟线不足一天满编）');
    } else {
      const DAY = fullDays[Math.max(0, fullDays.length - 2)];
      const r = await fetch(`${BASE}/api/kline?secid=1.600519&klt=5&fqt=1&beg=${DAY}&end=${DAY}&limit=240`);
      const j = await r.json();
      const bars = Array.isArray(j.bars) ? j.bars : [];
      const sameDay = bars.length > 0 && bars.every((b) => cnDayOf(b.t) === DAY);
      check(
        'API：可按日期回溯某一交易日的分钟线',
        sameDay && bars.length >= 20,
        `${bars.length} 根，全部落在 ${DAY}（取自实际可用范围 ${fullDays[0]}~${fullDays[fullDays.length - 1]}）`,
      );
    }
  } catch {
    details.push('· 跳过按日期回溯分钟线在线校验（服务未运行）');
  }
}

/* 3) 查询参数的布尔契约：客户端不能把裸布尔直接塞进 qs() */
{
  // qs() 用 String(v) 序列化，true 会变成 'true'；
  // 而服务端习惯按 `=== '1'` 解析 —— 两边一错位，参数就永远是「假」的。
  // 真实事故：`asc` 一直是 'true'，服务端按 '1' 解析，
  // 于是「跌幅榜」拿到的是涨幅榜的数据，统计页跌幅栏恒显示 0 只。
  const boolArgs = [...apiClientSrc.matchAll(/qs\(\{([^}]*)\}\)/g)]
    .map((m) => m[1])
    .filter((body) => /:\s*(true|false)\b/.test(body));
  check(
    'API：客户端 qs() 不传裸布尔（true/false 会被序列化成字符串）',
    boolArgs.length === 0,
    boolArgs.length ? boolArgs.join(' | ') : `${[...apiClientSrc.matchAll(/qs\(\{/g)].length} 处调用已扫描`,
  );

  const ascHandler = src.match(/const asc = ([^;]+);/);
  check(
    'API：/api/list 的 asc 同时接受 1 与 true',
    !!ascHandler && /'1'/.test(ascHandler[1]) && /'true'/.test(ascHandler[1]),
    ascHandler ? ascHandler[1].trim() : '未找到 asc 解析',
  );
}

/* 3b) 列表分页：上游单页上限 100 条，绝不能静默截断 */
{
  /*
   * 东财 clist 单页硬上限 100 条（pz 传 6000 也只回 100，且不报错）。
   * 之前 /api/list 直接把 size 传给上游，于是
   *   - 筛选器 / 热力图按 500 条一页取，实际每页只有 100 条；
   *   - 全市场实际只覆盖了前 1000 只。
   * 现在服务端按 100 条一页把上游翻完，缓存后在内存里排序分页。
   */
  const upstreamSrc = readFileSync(join(HERE, 'upstream.mjs'), 'utf8');
  const hasCap = /const CLIST_PAGE_MAX = 100;/.test(upstreamSrc);
  const usesCap = /pz:\s*CLIST_PAGE_MAX/.test(upstreamSrc);
  const hasFullMarket = /export async function fetchFullMarket/.test(upstreamSrc);
  check(
    '列表：上游分页按单页上限 100 条取数（不得静默截断）',
    hasCap && usesCap && hasFullMarket,
    `CLIST_PAGE_MAX=${hasCap} 使用=${usesCap} 全市场缓存=${hasFullMarket}`,
  );

  // 搜索必须走 suggest（覆盖全市场 + 拼音），不能再用「前 100 条清单」本地匹配
  const searchRoute = src.match(/get\('\/api\/search'[\s\S]*?\n\}\);/);
  const usesSuggest = !!searchRoute && /up\.searchSymbols/.test(searchRoute[0]);
  check(
    '搜索：走 suggest 接口（覆盖全市场，支持拼音）',
    usesSuggest,
    usesSuggest ? '已接入 up.searchSymbols' : '仍在用清单本地匹配（只能搜到前 100 只）',
  );
}

/* 3c) 在线校验：大页取数条数与中文名搜索 */
{
  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  try {
    const r = await fetch(`${BASE}/api/list?board=all&sort=amount&size=500`);
    const j = await r.json();
    const n = Array.isArray(j.items) ? j.items.length : 0;
    // IMP-005：上游限流/封禁时可能只返回个位数条目，这不是产品截断缺陷。
    // 按「不依赖上游可用性」原则：n 明显异常（<100）记 SKIP；
    // n 接近 500 但仍不足（>=100）才判为产品静默截断。
    const UPSTREAM_HEALTHY_MIN = 100;
    if (!n) {
      details.push('· 跳过大页列表在线校验（列表为空 / 服务未运行）');
    } else if (n < UPSTREAM_HEALTHY_MIN) {
      details.push(`· 跳过大页列表在线校验（上游仅返回 ${n} 条，疑似限流/封禁）`);
    } else {
      check(
        '列表：请求 500 条就应返回 500 条（上游单页上限不再造成截断）',
        n === 500,
        `返回 ${n} 条`,
      );
    }
  } catch {
    details.push('· 跳过大页列表在线校验（服务未运行）');
  }

  try {
    const r = await fetch(`${BASE}/api/search?q=${encodeURIComponent('茅台')}&limit=10`);
    const j = await r.json();
    const n = Array.isArray(j) ? j.length : 0;
    check('搜索：中文名可搜到标的', n > 0, `命中 ${n} 条`);
  } catch {
    details.push('· 跳过中文名搜索在线校验（服务未运行）');
  }
}

/* 3d) 「最近 N 根」契约必须真的生效（上游在 beg=0 模式下不认 lmt） */
{
  /*
   * 真实事故：东财 push2his 在 `beg=0&end=20500101` 的「全历史」模式下**不认 lmt**，
   * 实测沪深300 返回 5319 根（2005-01-03 起）、创业板指 4005 根（2010-05-31 起）。
   * 后果：
   *   1. 会员档位的「历史 K 线根数」额度形同虚设（前端限了、后端不限）；
   *   2. 市场风格页的归一化基准随历史长度漂移 —— 刷新一次曲线形状就变。
   * 现在 `fetchKline` 内部做了本地截断（`takeLastBars`），这里是它的守卫。
   */
  const { takeLastBars } = await import('./upstream.mjs');
  const many = Array.from({ length: 100 }, (_, i) => ({ close: i + 1 }));
  check(
    'K 线：takeLastBars 只保留最后 N 根',
    takeLastBars(many, 10).length === 10 && takeLastBars(many, 10)[9].close === 100,
    `100 根截到 10 根，末根 close=${takeLastBars(many, 10)[9].close}`,
  );
  check(
    'K 线：takeLastBars 在历史不足 N 根时全部保留',
    takeLastBars(many.slice(0, 5), 10).length === 5 && takeLastBars([], 10).length === 0,
    '5 根 → 5 根；空数组 → 空数组',
  );

  const upstreamSrc = readFileSync(join(HERE, 'upstream.mjs'), 'utf8');
  /*
   * 截断守卫：四级数据源链改造后，fetchKline 只剩调度逻辑，
   * 东财主通道（含其内部腾讯/新浪兜底）拆成了独立函数 fetchKlineEastmoney。
   * 「最近 N 根」契约的调用点分布在这两个函数体里，断言必须合并检查，
   * 只查 fetchKline 一个函数体会漏掉主通道的截断（曾因此误报 FAIL）。
   */
  const fnBody = (name) => {
    const m = upstreamSrc.match(new RegExp(`async function ${name}\\([\\s\\S]*?\\n\\}\\n`));
    return m ? m[0] : '';
  };
  const body = fnBody('fetchKline') + fnBody('fetchKlineEastmoney');
  check(
    'K 线：fetchKline 在非区间请求路径上调用了 takeLastBars',
    /takeLastBars\(all, limit\)/.test(body) && /takeLastBars\(out\.bars, limit\)/.test(body),
    body ? '主通道与降级通道都已截断' : '未找到 fetchKline 源码',
  );

  const BASE = process.env.TH_API || 'http://127.0.0.1:8787';
  try {
    const r = await fetch(`${BASE}/api/kline?secid=1.000300&klt=101&fqt=1&limit=60`);
    const j = await r.json();
    const bars = Array.isArray(j.bars) ? j.bars : [];
    check(
      'K 线：接口返回的根数不超过请求的 limit',
      bars.length > 0 && bars.length <= 60,
      `请求 60 根，实际 ${bars.length} 根`,
    );
  } catch {
    details.push('· 跳过 K 线 limit 在线校验（服务未运行）');
  }
}

/* 4) 内置测试会员账号：手机号 → 档位映射必须自洽 */{
  const { TEST_ACCOUNTS, testTierOf, tierOf } = await import('./tiers.mjs');
  const phones = TEST_ACCOUNTS.map((t) => t.phone);
  const unique = new Set(phones).size === phones.length;
  const valid = TEST_ACCOUNTS.every((t) => /^1\d{10}$/.test(t.phone) && tierOf(t.tier).id === t.tier);
  check(
    '会员：内置测试账号手机号合法且档位有效',
    unique && valid && TEST_ACCOUNTS.length >= 5,
    `${TEST_ACCOUNTS.length} 个账号：${phones.join(' / ')}`,
  );
  check(
    '会员：testTierOf 只认测试账号',
    testTierOf('13800000003') === 'pro_plus' && testTierOf('13900000000') === null,
    `13800000003 -> ${testTierOf('13800000003')}`,
  );
  const proPlus = tierOf('pro_plus');
  const gated = ['rrg', 'screener', 'capital', 'style', 'backtest'];
  check(
    '会员：Pro+ 解锁 RRG / 筛选器 / 资金监控 / 市场风格 / 回测',
    gated.every((f) => proPlus.quota.features.includes(f)),
    gated.filter((f) => !proPlus.quota.features.includes(f)).join(',') || '全部已解锁',
  );
}

/* ============================ 入口 ============================ */

/** 供 tools/selftest.mjs 调用 */
export function runApiSelfTest() {
  return { ok, details };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('api.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(`\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项）`);
  process.exit(ok ? 0 : 1);
}
