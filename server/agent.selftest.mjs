/**
 * 糖葫芦 Web 版 · Agent 引擎自检
 * ------------------------------------------------------------------
 * 覆盖：
 *   1. 「用户诉求」段落抽取 —— 筛选器页会把「可用字段清单」一起发给 Agent，
 *      如果对全文做字段匹配，清单里的每个字段都会被当成用户点名的字段。
 *   2. 默认筛选条件的挑选规则 —— 点名某个字段就用该字段的默认阈值，
 *      没点名就用「估值 + 活跃度 + 流动性」组合。
 *   3. 生成的条件必须是**可执行**的（字段在白名单内、比较符合法、阈值有限）。
 *
 * 运行方式：node server/agent.selftest.mjs
 */

import { pickScreenerFilters, extractRequest, detectIntent, generateTscript } from './agent.mjs';

/* ============================ 工具 ============================ */

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  const line = `${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (!cond) ok = false;
}

/* 筛选器页实际发送的提示词（与 src/pages/screener.ts 保持一致） */
const SCREENER_PROMPT = `【用户诉求】生成一组全市场股票筛选条件
【可用字段】最新价、涨跌幅、换手率、量比、市盈率、市净率、成交额、总市值
【比较符】>、<、>=、<=、=
【已有条件】暂无
【要求】请给出每个条件的阈值，并说明为什么选这个阈值。`;

/** 筛选器页允许的字段与比较符 */
const ALLOWED_KEYS = ['price', 'pct', 'turnover', 'volumeRatio', 'pe', 'pb', 'amount', 'marketCap'];
const ALLOWED_OPS = ['>', '<', '>=', '<=', '='];

/* ============================ 1. 诉求段落抽取 ============================ */

{
  const req = extractRequest(SCREENER_PROMPT);
  check(
    'Agent：只取「用户诉求」段落，不把可用字段清单算进诉求',
    req.includes('生成一组全市场股票筛选条件') && !req.includes('市盈率'),
    `诉求 = ${JSON.stringify(req.trim())}`,
  );
  check(
    'Agent：没有标记段落的普通输入原样保留',
    extractRequest('帮我筛选市盈率低于 20 的股票').includes('市盈率低于 20'),
    extractRequest('帮我筛选市盈率低于 20 的股票'),
  );
}

/* ============================ 2. 默认条件挑选 ============================ */

{
  const preset = pickScreenerFilters(SCREENER_PROMPT);
  check(
    'Agent：筛选器页请求命中默认组合（估值 + 活跃度 + 流动性）',
    preset.length === 4 && preset.map((c) => c.key).join(',') === 'pe,pb,turnover,amount',
    preset.map((c) => c.label).join(' / '),
  );
  check(
    'Agent：可用字段清单里的 8 个字段没有被当成用户点名',
    !preset.some((c) => c.key === 'marketCap' || c.key === 'pct' || c.key === 'price'),
    preset.map((c) => c.key).join(','),
  );

  const named = pickScreenerFilters('帮我生成市盈率相关的筛选条件');
  check(
    'Agent：诉求点名字段时只给该字段',
    named.length === 1 && named[0].key === 'pe' && named[0].op === '<' && named[0].value === 30,
    named.map((c) => c.label).join(' / '),
  );

  const two = pickScreenerFilters('帮我生成市盈率和成交额的筛选条件');
  check(
    'Agent：诉求点名多个字段时逐个给条件',
    two.length === 2 && two.map((c) => c.key).join(',') === 'pe,amount',
    two.map((c) => c.label).join(' / '),
  );
}

/* ============================ 3. 生成的条件可执行 ============================ */

{
  const all = pickScreenerFilters(SCREENER_PROMPT);
  const bad = all.filter(
    (c) => !ALLOWED_KEYS.includes(c.key) || !ALLOWED_OPS.includes(c.op) || !Number.isFinite(c.value),
  );
  check(
    'Agent：生成的条件字段 / 比较符 / 阈值都合法（可直接落到筛选器）',
    all.length > 0 && bad.length === 0,
    bad.length ? bad.map((c) => JSON.stringify(c)).join(',') : `${all.length} 条全部合法`,
  );
  check(
    'Agent：每条条件都带“为什么是这个阈值”的说明',
    all.every((c) => typeof c.why === 'string' && c.why.length > 4),
    all.map((c) => c.why).join(' | '),
  );
}

/* ============================ 4. 意图路由：写指标类请求 ============================ */

{
  // 「帮我写一个 MACD 金叉指标」里含 macd + 指标，关键词打分会被 kline 抢走
  check(
    'Agent：「帮我写一个 MACD 金叉指标」判为写脚本（tscript），不是 K 线分析',
    detectIntent('帮我写一个 MACD 金叉指标') === 'tscript',
    detectIntent('帮我写一个 MACD 金叉指标'),
  );
  check(
    'Agent：「帮我写一个均线金叉指标脚本」判为写脚本',
    detectIntent('帮我写一个均线金叉指标脚本') === 'tscript',
    detectIntent('帮我写一个均线金叉指标脚本'),
  );
  check(
    'Agent：「写个布林指标公式」判为写脚本',
    detectIntent('写个布林指标公式') === 'tscript',
    detectIntent('写个布林指标公式'),
  );
  check(
    'Agent：「贵州茅台的 K 线和 MACD」仍判为 K 线分析',
    detectIntent('贵州茅台的 K 线和 MACD') === 'kline',
    detectIntent('贵州茅台的 K 线和 MACD'),
  );
  check(
    'Agent：「回测贵州茅台的均线金叉策略」判为回测（不被写脚本抢走）',
    detectIntent('回测贵州茅台的均线金叉策略') === 'backtest',
    detectIntent('回测贵州茅台的均线金叉策略'),
  );
  check(
    'Agent：「帮我写个选股公式」判为筛选条件，不是 TScript',
    detectIntent('帮我写个选股公式') === 'screener',
    detectIntent('帮我写个选股公式'),
  );
}

/* ============================ 5. 生成的脚本不得引用未定义变量 ============================ */

/** 解释器内置变量与函数（与 src/core/tscript.ts 保持一致） */
const BASE_NAMES = new Set([
  'CLOSE', 'OPEN', 'HIGH', 'LOW', 'VOL', 'VOLUME', 'AMOUNT', 'AMO', 'LC',
  'C', 'O', 'H', 'L', 'V',
  'MA', 'EMA', 'SMA', 'REF', 'HHV', 'LLV', 'STD', 'SUM', 'ABS', 'SQRT', 'LOG',
  'EXP', 'POW', 'MAX', 'MIN', 'ROUND', 'CONST', 'CROSS', 'IF', 'COUNT', 'EVERY',
  'EXIST', 'BARSLAST', 'AND', 'OR', 'NOT',
]);

/**
 * 抽出脚本里「被引用但没定义」的标识符。
 * 解释器遇到未知变量会报错并把该语句变成空序列 —— 生成器不能产出这种脚本。
 */
function undefinedRefs(code) {
  const defined = new Set();
  for (const line of String(code).split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(line);
    if (m) defined.add(m[1]);
  }
  const bad = new Set();
  for (const line of String(code).split('\n')) {
    const body = line.replace(/\/\/.*$/, '').replace(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/, '');
    if (!body.trim()) continue;
    for (const m of body.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
      const id = m[0];
      const up = id.toUpperCase();
      if (BASE_NAMES.has(up) || defined.has(id) || defined.has(up)) continue;
      bad.add(id);
    }
  }
  return [...bad];
}

{
  const prompts = [
    '帮我写一个均线金叉指标脚本',
    '帮我写一个 MACD 金叉指标',
    '写个布林指标公式',
    '帮我写个 RSI 指标',
    '帮我写个 KDJ 指标',
    '帮我写个量能指标',
    '帮我写个 20 日突破指标',
    '帮我写个 ATR 指标',
    '帮我写个指标',
  ];
  const broken = [];
  for (const p of prompts) {
    const { code } = await generateTscript(p, 'indicator');
    const bad = undefinedRefs(code);
    if (bad.length) broken.push(`${p} → ${bad.join(',')}`);
  }
  check(
    'Agent：生成的脚本不引用任何未定义变量（金叉线不会静默变空）',
    broken.length === 0,
    broken.length ? broken.join(' | ') : `${prompts.length} 条提示全部自洽`,
  );

  const ma = await generateTscript('帮我写一个均线金叉指标脚本', 'indicator');
  check(
    'Agent：「均线金叉」生成的是均线互穿，而不是没定义的 DIF/DEA',
    /CROSS\(MA5,MA20\)/.test(ma.code) && !/CROSS\(DIF,DEA\)/.test(ma.code),
    ma.code.split('\n').filter((l) => l.includes('CROSS')).join(' '),
  );

  const macd = await generateTscript('帮我写一个 MACD 金叉指标', 'indicator');
  check(
    'Agent：「MACD 金叉」生成 DIF/DEA 并被引用',
    /DIF:/.test(macd.code) && /DEA:/.test(macd.code) && /CROSS\(DIF,DEA\)/.test(macd.code),
    macd.code.split('\n').filter((l) => /DIF|DEA|CROSS/.test(l)).join(' '),
  );

  check(
    'Agent：生成的脚本带 @pane 指令（主图 / 副图分得开）',
    /@pane:/.test(ma.code),
    ma.code.split('\n').filter((l) => l.includes('@pane')).join(' '),
  );

  check(
    'Agent：金叉信号单独占一个 @pane 块（0/1 信号线有自己的坐标轴，不会被 MACD 压成贴底线）',
    (() => {
      const blocks = macd.code.split('// @pane: sub');
      // 第 0 段是表头；后面每段 = 一个副图块
      const signalBlock = blocks[blocks.length - 1];
      return blocks.length >= 3
        && /CROSS_UP/.test(signalBlock)
        && !/MACD:/.test(signalBlock);
    })(),
    macd.code.replace(/\n/g, ' | '),
  );
}

export function runAgentSelfTest() {
  return { ok, details, failed: details.filter((d) => d.includes('FAIL')).length };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('agent.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(`\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项）`);
  process.exit(ok ? 0 : 1);
}
