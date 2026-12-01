/**
 * 糖葫芦 Web 版 · 原生 Agent
 * ------------------------------------------------------------------
 * 「原生 Agent 可直接调用软件功能」：本模块把自然语言意图映射到软件内的
 * 真实数据能力（行情 / K 线 / 指标 / 资金 / 龙虎榜 / 板块 / 财报 / 检索 / 回测 /
 * 写指标），返回可直接渲染的中文答复与调用过的工具列表。
 */

import * as up from './upstream.mjs';
import { detectStrategy } from './backtest.mjs';
import { screenerHit } from './screenerRule.mjs';

const fmtPct = (v) => `${v >= 0 ? '+' : ''}${Number(v ?? 0).toFixed(2)}%`;
const fmtMoney = (v) => {
  const n = Number(v ?? 0);
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)} 万亿`;
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(2)} 万`;
  return n.toFixed(0);
};

/* ------------------------------------------------------------------ */
/* 意图识别                                                              */
/* ------------------------------------------------------------------ */

const INTENTS = [
  { id: 'quote', kw: ['行情', '股价', '多少钱', '报价', '现价', '收盘', '涨了', '跌了'] },
  { id: 'rank', kw: ['涨幅榜', '涨幅最大', '涨得最多', '排行', '榜单', '涨幅前十', '领涨'] },
  { id: 'limitup', kw: ['涨停', '跌停', '打板', '连板', '炸板'] },
  { id: 'kline', kw: ['k线', '均线', 'macd', '布林', 'boll', 'rsi', 'kdj', '缠论', '笔', '线段', '中枢', '成交量分布', '指标', '超级趋势'] },
  { id: 'capital', kw: ['资金', '主力', '净流入', '净流出', '大单'] },
  { id: 'dragon', kw: ['龙虎榜', '游资', '席位', '上榜'] },
  { id: 'board', kw: ['板块', '行业', '概念', '热力图', '轮动'] },
  { id: 'fundamental', kw: ['财报', '业绩', '营收', '净利润', 'roe', '股东', 'f10', '主营'] },
  { id: 'research', kw: ['研报', '检索', '搜索', '资讯', '新闻', '公告', '资料'] },
  { id: 'screener', kw: ['筛选', '选股', '条件', '选出', '找出'] },
  { id: 'tscript', kw: ['写指标', '写策略', '自定义指标', '生成代码', 'tscript', '公式'] },
  { id: 'backtest', kw: ['回测', '收益率', '胜率', '净值', '策略测试'] },
  { id: 'help', kw: ['帮助', '能做什么', '怎么用', '功能'] },
];

/** 生成类动词：出现这些字，说明用户要「产出」一段东西 */
const WRITE_RE = /(写|生成|编|定制|产出|来个|来一个|搞个|搞一个|出[一1]?个|给我)/;
/** 脚本类名词：指标 / 公式 / 脚本 */
const SCRIPT_RE = /(指标|公式|脚本)/;

export function detectIntent(text) {
  const t = String(text || '');

  /*
   * 「写指标」类请求必须优先于关键词打分。
   * 「帮我写一个 MACD 金叉指标」里含 'macd'(4) + '指标'(2)，会被 kline 抢走，
   * 结果用户要的是脚本代码，返回的却是「请指明要分析的标的」。
   */
  if (/回测|收益率|胜率|净值|策略测试/.test(t)) return 'backtest';
  if (WRITE_RE.test(t) && SCRIPT_RE.test(t)) {
    // 「写个选股公式」本质是筛选条件，不是 TScript
    if (/选股/.test(t) && !/指标|脚本/.test(t)) return 'screener';
    return 'tscript';
  }

  let best = { id: 'help', score: 0 };
  // 关键词匹配统一小写并去掉空格：
  // 「贵州茅台的 K 线和 MACD」里 'k线' 带空格、'macd' 是大写，
  // 直接 includes 全部落空 → 判成 help。
  const norm = t.replace(/\s+/g, '').toLowerCase();
  for (const it of INTENTS) {
    let score = 0;
    for (const k of it.kw) if (norm.includes(k.toLowerCase())) score += k.length;
    if (score > best.score) best = { id: it.id, score };
  }
  return best.id;
}

/* ------------------------------------------------------------------ */
/* 标的抽取                                                              */
/* ------------------------------------------------------------------ */

const CODE_RE = /\b(\d{6})\b/g;

/** 全市场列表缓存（10 分钟），用于中文名称反查 */
let symbolCache = { at: 0, items: [] };
async function allSymbols() {
  if (Date.now() - symbolCache.at < 600_000 && symbolCache.items.length) return symbolCache.items;
  try {
    const res = await up.fetchList({ board: 'all', sort: 'amount', size: 3000 });
    symbolCache = { at: Date.now(), items: res.items };
    return res.items;
  } catch {
    return symbolCache.items;
  }
}

async function resolveSecurities(text) {
  const codes = [...String(text).matchAll(CODE_RE)].map((m) => m[1]);
  const out = [];
  for (const code of codes) {
    const market = code.startsWith('6') || code.startsWith('9') || code.startsWith('5') ? '1' : '0';
    try {
      const quote = await up.fetchQuote(`${market}.${code}`);
      out.push(quote);
    } catch {
      /* ignore */
    }
  }
  if (out.length) return out;

  // 中文名称反查：取文本中出现过的、最长的股票名
  const items = await allSymbols();
  const hits = [];
  for (const it of items) {
    if (it.name && it.name.length >= 2 && String(text).includes(it.name)) hits.push(it);
  }
  hits.sort((a, b) => b.name.length - a.name.length);
  return hits.slice(0, 3);
}

/* ------------------------------------------------------------------ */
/* 各意图处理器                                                          */
/* ------------------------------------------------------------------ */

async function handleQuote(text, sec) {
  const q = sec[0];
  if (!q) return '没有识别到要查询的标的。可以直接说「查 600519」或「贵州茅台现在多少钱」。';
  return [
    `**${q.name}（${q.code}）**`,
    `最新价 ${q.price}，涨跌 ${Number(q.change).toFixed(2)}（${fmtPct(q.pct)}）`,
    `今开 ${q.open} / 最高 ${q.high} / 最低 ${q.low} / 昨收 ${q.prevClose}`,
    `成交额 ${fmtMoney(q.amount)}，换手率 ${q.turnover}%，量比 ${q.volumeRatio}`,
    q.pe ? `市盈率(TTM) ${q.pe}，市净率 ${q.pb}` : '',
    '数据来源：公开行情接口，仅供参考，不构成投资建议。',
  ].filter(Boolean).join('\n');
}

async function handleRank() {
  const res = await up.fetchList({ board: 'all', sort: 'pct', size: 10 });
  const rows = res.items.map(
    (it, i) => `${i + 1}. ${it.name}(${it.code}) ${fmtPct(it.pct)}  成交额 ${fmtMoney(it.amount)}`,
  );
  return [`**全市场涨幅榜（前 10）**`, ...rows].join('\n');
}

async function handleLimitUp() {
  const pools = await up.fetchLimitPools();
  const up5 = pools.limitUp.slice(0, 8).map((r) => `${r.name}(${r.code}) ${fmtPct(r.pct)} ${r.consecutive}连板 ${r.industry}`);
  const down5 = pools.limitDown.slice(0, 5).map((r) => `${r.name}(${r.code}) ${fmtPct(r.pct)}`);
  return [
    `**${pools.date} 涨停 ${pools.limitUp.length} 家 / 跌停 ${pools.limitDown.length} 家 / 炸板 ${pools.broken.length} 家**`,
    '',
    '涨停（按连板）：',
    ...(up5.length ? up5 : ['—']),
    '',
    '跌停：',
    ...(down5.length ? down5 : ['—']),
  ].join('\n');
}

async function handleKline(text, sec) {
  const q = sec[0];
  if (!q) return '请指明要分析的标的，例如「贵州茅台的 K 线和 MACD」。';
  const series = await up.fetchKline({ secid: q.secid, klt: 101, fqt: 1, limit: 250 });
  const bars = series.bars;
  const closes = bars.map((b) => b.close);
  const ma = (n) => {
    const out = [];
    for (let i = n - 1; i < closes.length; i++) {
      let s = 0;
      for (let k = i - n + 1; k <= i; k++) s += closes[k];
      out.push(Number((s / n).toFixed(3)));
    }
    return out;
  };
  const ma5 = ma(5);
  const ma20 = ma(20);
  const last = bars[bars.length - 1];
  const ma5v = ma5[ma5.length - 1];
  const ma20v = ma20[ma20.length - 1];
  const hi = Math.max(...bars.slice(-60).map((b) => b.high));
  const lo = Math.min(...bars.slice(-60).map((b) => b.low));
  const trend = ma5v > ma20v ? '多头排列' : '空头排列';
  const pos = ((last.close - lo) / Math.max(1e-9, hi - lo)) * 100;
  return [
    `**${series.name}（${series.code}）日线结构**`,
    `最新收盘 ${last.close}（${fmtPct(last.pct)}），成交量 ${fmtMoney(last.volume)} 手`,
    `MA5 ${ma5v} / MA20 ${ma20v} → ${trend}`,
    `近 60 日区间 ${lo} ~ ${hi}，当前位于区间 ${pos.toFixed(1)}% 分位`,
    `近 250 根 K 线，最高 ${Math.max(...closes)}，最低 ${Math.min(...closes)}`,
    '',
    '提示：在「布局」页把该标的拖入窗格，可叠加缠论、多空隧道、成交量分布等高级指标。',
  ].join('\n');
}

async function handleCapital(text, sec) {
  const q = sec[0];
  if (!q) return '请指明标的，例如「贵州茅台今天主力资金」。';
  const flow = await up.fetchCapitalFlow(q.secid);
  const sign = (v) => (v >= 0 ? '净流入' : '净流出');
  return [
    `**${flow.name} 资金流向（最新交易日）**`,
    `主力净额 ${fmtMoney(flow.main)}（${sign(flow.main)}），主力净占比 ${flow.mainRatio}%`,
    `超大单 ${fmtMoney(flow.superLarge)}｜大单 ${fmtMoney(flow.large)}｜中单 ${fmtMoney(flow.medium)}｜小单 ${fmtMoney(flow.small)}`,
    `近 ${flow.points.length} 个交易日主力净额区间：${fmtMoney(Math.min(...flow.points.map((p) => p.main)))} ~ ${fmtMoney(Math.max(...flow.points.map((p) => p.main)))}`,
  ].join('\n');
}

async function handleDragon() {
  const rows = await up.fetchDragonTiger();
  const top = rows.slice(0, 8).map(
    (r) => `${r.name}(${r.code}) 净买入 ${fmtMoney(r.netAmount)}｜${r.reason || '—'}｜换手 ${r.turnover}%`,
  );
  return [`**龙虎榜（净买入额前 8）**`, ...(top.length ? top : ['暂无数据'])].join('\n');
}

async function handleBoard() {
  const [industry, concept] = await Promise.all([
    up.fetchBoards('industry').catch(() => []),
    up.fetchBoards('concept').catch(() => []),
  ]);
  const fmt = (b) => `${b.name} ${fmtPct(b.pct)} 领涨 ${b.leaderName}(${fmtPct(b.leaderPct)})`;
  return [
    '**行业板块涨幅前 10**',
    ...industry.slice(0, 10).map(fmt),
    '',
    '**概念板块涨幅前 10**',
    ...concept.slice(0, 10).map(fmt),
  ].join('\n');
}

async function handleFundamental(text, sec) {
  const q = sec[0];
  if (!q) return '请指明标的，例如「贵州茅台的财报」。';
  const f = await up.fetchFundamentals(q.secid);
  const latest = f.periods[0];
  const seg = f.segments.slice(0, 3).map((s) => `${s.name} 占比 ${s.revenueRatio}%（毛利率 ${s.grossMargin}%）`);
  return [
    `**${f.name}（${f.code}）F10 概览**`,
    `所属行业：${f.industry || '—'}`,
    latest
      ? `最新报告期 ${latest.period}：营收 ${fmtMoney(latest.revenue)}（同比 ${latest.revenueYoy ?? '—'}%）｜净利 ${fmtMoney(latest.netProfit)}（同比 ${latest.netProfitYoy ?? '—'}%）｜毛利率 ${latest.grossMargin ?? '—'}%｜ROE ${latest.roe ?? '—'}%`
      : '暂无财报数据',
    '',
    '主营业务构成：',
    ...(seg.length ? seg : ['—']),
    '',
    `前十大流通股东：${f.holders.slice(0, 3).map((h) => `${h.name}(${h.ratio}%)`).join('、') || '—'}`,
  ].join('\n');
}

async function handleResearch(text) {
  const kw = String(text)
    .replace(/^(帮我|请|查找|搜索|检索|关于|一下)/g, '')
    .replace(/(研报|资讯|新闻|资料|相关的信息|相关内容)/g, '')
    .trim();
  const docs = await up.searchResearch(kw || 'A股', 8);
  if (!docs.length) return '没有检索到相关内容，换个关键词试试。';
  const rows = docs.map(
    (d) => `- ${d.title}\n  ${d.source} · ${new Date(d.publishedAt).toLocaleDateString('zh-CN')}\n  ${d.snippet}`,
  );
  return [`**关于「${kw}」的检索结果**`, ...rows].join('\n');
}

/* ------------------------------------------------------------------ */
/* 筛选条件                                                              */
/* ------------------------------------------------------------------ */

/**
 * 各字段的默认筛选阈值。
 * 「帮我生成筛选条件」这类请求里用户往往只说了字段、没给阈值，
 * 这里给每个字段配一个 A 股上常用的起始阈值，
 * 并说明**为什么是这个数**（避免给出没有依据的条件）。
 */
const SCREENER_DEFAULTS = [
  { key: 'pe', name: '市盈率', op: '<', value: 30, unit: '', why: '估值不高于 30 倍，过滤高估值股' },
  { key: 'pb', name: '市净率', op: '<', value: 3, unit: '', why: '净资产溢价不高于 3 倍' },
  { key: 'turnover', name: '换手率', op: '>', value: 1, unit: '%', why: '日换手率高于 1%，保证交易活跃度' },
  { key: 'amount', name: '成交额', op: '>', value: 1e8, unit: '元', why: '成交额高于 1 亿元，规避流动性不足' },
  { key: 'volumeRatio', name: '量比', op: '>', value: 1, unit: '', why: '量比大于 1，当日放量' },
  { key: 'marketCap', name: '总市值', op: '>', value: 5e9, unit: '元', why: '总市值高于 50 亿元' },
  { key: 'pct', name: '涨跌幅', op: '>', value: 0, unit: '%', why: '当日上涨' },
  { key: 'price', name: '最新价', op: '>', value: 3, unit: '元', why: '股价高于 3 元' },
];

/** 默认组合：估值 + 活跃度 + 流动性 */
const SCREENER_PRESET_KEYS = ['pe', 'pb', 'turnover', 'amount'];

/**
 * 取「用户诉求」段落。
 * 筛选器页把可用字段清单也一起发给 Agent，如果对全文做字段匹配，
 * 会把清单里的每个字段都当成用户点名的字段 —— 必须只看诉求段。
 */
export function extractRequest(text) {
  const m = /【\s*用户诉求\s*】\s*([\s\S]*?)(?=【|$)/.exec(String(text ?? ''));
  return m ? m[1] : String(text ?? '');
}

/**
 * 从诉求里挑出要用的字段：
 *  - 诉求点名了某个字段（例如「市盈率」「成交额」）→ 用该字段的默认阈值；
 *  - 什么都没点名 → 用默认组合（估值 + 活跃度 + 流动性）。
 */
export function pickScreenerFilters(text) {
  const req = extractRequest(text);
  const mentioned = SCREENER_DEFAULTS.filter((d) => req.includes(d.name));
  const picked = mentioned.length ? mentioned : SCREENER_DEFAULTS.filter((d) => SCREENER_PRESET_KEYS.includes(d.key));
  return picked.map((d) => ({
    key: d.key,
    op: d.op,
    value: d.value,
    label: `${d.name} ${d.op} ${fmtThreshold(d.value, d.unit)}`,
    why: d.why,
  }));
}

/** 阈值展示：金额按亿/万展示，避免界面上出现 100000000 这种原始数字 */
function fmtThreshold(value, unit) {
  if (unit !== '元') return `${value}${unit}`;
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${(value / 1e8).toFixed(2)} 亿元`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(2)} 万元`;
  return `${value} 元`;
}

/**
 * 字段值为 0 时是否算「有数据」与命中判定，统一放在 server/screenerRule.mjs，
 * 与前端 src/core/screenerRule.ts 同口径（一致性由 src/core/selftest.ts 断言）。
 */
async function handleScreener(text) {
  const conds = [];
  const pe = text.match(/市盈率\s*(?:低于|小于|<)\s*(\d+)/);
  const pb = text.match(/市净率\s*(?:低于|小于|<)\s*(\d+)/);
  const pct = text.match(/涨幅\s*(?:大于|高于|>)\s*(\d+(?:\.\d+)?)%/);
  const amount = text.match(/成交额\s*(?:大于|高于|>)\s*(\d+(?:\.\d+)?)\s*(亿|万)/);
  if (pe) conds.push({ key: 'pe', op: '<', value: Number(pe[1]), label: `市盈率 < ${pe[1]}` });
  if (pb) conds.push({ key: 'pb', op: '<', value: Number(pb[1]), label: `市净率 < ${pb[1]}` });
  if (pct) conds.push({ key: 'pct', op: '>', value: Number(pct[1]), label: `涨幅 > ${pct[1]}%` });
  if (amount) {
    const v = Number(amount[1]) * (amount[2] === '亿' ? 1e8 : 1e4);
    conds.push({ key: 'amount', op: '>', value: v, label: `成交额 > ${amount[1]}${amount[2]}` });
  }

  // 解析不出具体阈值，但用户明确是要「生成 / 推荐」条件 → 给出有依据的默认条件
  const wantsSuggestion = /生成|推荐|建议|给.{0,4}条件|条件建议|帮我选|帮我筛|筛出|挑出|选出|筛选条件/.test(text);
  if (!conds.length && wantsSuggestion) {
    const suggested = pickScreenerFilters(text);
    const res = await up.fetchList({ board: 'all', sort: 'amount', size: 3000 });
    const hit = res.items.filter((it) => suggested.every((c) => screenerHit(it, c)));
    const rows = hit.slice(0, 10).map(
      (it) => `${it.name}(${it.code}) 价 ${it.price} ${fmtPct(it.pct)} PE ${it.pe} PB ${it.pb}`,
    );
    const reply = [
      `**已生成 ${suggested.length} 条筛选条件**：`,
      ...suggested.map((c) => `- ${c.label} —— ${c.why}`),
      '',
      `命中 ${hit.length} 只（样本 ${res.items.length} 只），前 10：`,
      ...(rows.length ? rows : ['—']),
    ].join('\n');
    return {
      reply,
      filters: suggested.map((c) => ({ key: c.key, op: c.op, value: c.value, label: c.label })),
    };
  }

  if (!conds.length) {
    return {
      reply: '没能解析出筛选条件。可以这样说：「筛选市盈率低于 20 且市净率小于 3 的股票」，或直接到「筛选器」页可视化配置条件。',
      filters: [],
    };
  }
  const res = await up.fetchList({ board: 'all', sort: 'amount', size: 3000 });
  const hit = res.items.filter((it) => conds.every((c) => screenerHit(it, c)));
  const rows = hit.slice(0, 10).map(
    (it) => `${it.name}(${it.code}) 价 ${it.price} ${fmtPct(it.pct)} PE ${it.pe} PB ${it.pb}`,
  );
  return {
    reply: [
      `**筛选条件**：${conds.map((c) => c.label).join(' 且 ')}`,
      `命中 ${hit.length} 只，前 10：`,
      ...(rows.length ? rows : ['—']),
    ].join('\n'),
    filters: conds.map((c) => ({ key: c.key, op: c.op, value: c.value, label: c.label })),
  };
}

async function handleTscript(text) {
  const { code, explanation } = await generateTscript(text, 'indicator');
  return [`**已生成指标代码（TScript）**`, '```tscript', code, '```', '', explanation].join('\n');
}

async function handleBacktest(text) {
  const sec = await resolveSecurities(text);
  const q = sec[0];
  if (!q) return '请指明要回测的标的，例如「回测 600519 的均线金叉策略」。';
  const strategy = detectStrategy(text);
  return [
    `**${q.name} 回测预案**`,
    `策略：${strategy.name}`,
    '默认参数：初始资金 500,000，手续费 0.025%，滑点 0，T+1。',
    '',
    '到「回测」页可调整参数、查看净值曲线与逐笔交易明细。',
  ].join('\n');
}

async function handleHelp() {
  return [
    '**我可以调用糖葫芦的这些功能**：',
    '- 行情：查个股现价、涨跌幅、成交额（「查 600519」）',
    '- 榜单：涨幅榜、涨停池、连板高度、龙虎榜',
    '- 图表：日线结构、均线排列、MACD、区间位置',
    '- 资金：主力净流入、超大单结构',
    '- 板块：行业/概念涨跌幅、领涨股',
    '- 财报：营收净利同比、毛利率、ROE、主营构成、股东',
    '- 检索：行业与概念相关的研报、资讯',
    '- 筛选：按市盈率、市净率、涨幅、成交额组合筛选',
    '- 写指标：自然语言生成 TScript 指标/策略代码',
    '- 回测：生成回测方案并在回测页运行',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* 主入口                                                                */
/* ------------------------------------------------------------------ */

export async function agentReply(messages = [], context = {}) {
  const list = Array.from(messages).filter((m) => m && m.content);
  const last = list[list.length - 1];
  const text = String(last?.content ?? '');
  const intent = detectIntent(text);
  const tools = [];
  /** 结构化产物：目前只有筛选条件能落地成界面上的条件行 */
  let filters = [];

  let reply = '';
  try {
    const sec = ['quote', 'kline', 'capital', 'fundamental'].includes(intent)
      ? await resolveSecurities(text)
      : [];
    if (sec.length) tools.push('resolve_symbol');

    switch (intent) {
      case 'quote': reply = await handleQuote(text, sec); tools.push('get_quote'); break;
      case 'rank': reply = await handleRank(); tools.push('get_list'); break;
      case 'limitup': reply = await handleLimitUp(); tools.push('get_limit_pool'); break;
      case 'kline': reply = await handleKline(text, sec); tools.push('get_kline', 'compute_ma'); break;
      case 'capital': reply = await handleCapital(text, sec); tools.push('get_capital_flow'); break;
      case 'dragon': reply = await handleDragon(); tools.push('get_dragon_tiger'); break;
      case 'board': reply = await handleBoard(); tools.push('get_boards'); break;
      case 'fundamental': reply = await handleFundamental(text, sec); tools.push('get_fundamentals'); break;
      case 'research': reply = await handleResearch(text); tools.push('research_search'); break;
      case 'screener': {
        const r = await handleScreener(text);
        reply = r.reply;
        filters = r.filters;
        tools.push('get_list', 'filter');
        break;
      }
      case 'tscript': reply = await handleTscript(text); tools.push('generate_tscript'); break;
      case 'backtest': reply = await handleBacktest(text); tools.push('plan_backtest'); break;
      default: reply = await handleHelp(); tools.push('help'); break;
    }
  } catch (e) {
    reply = `调用数据接口失败：${e?.message || e}。请稍后重试，或换一个标的。`;
  }

  return { reply, tools, intent, filters };
}

/* ------------------------------------------------------------------ */
/* 自然语言 → TScript                                                    */
/* ------------------------------------------------------------------ */

const MA_PRESET = {
  5: 'MA5', 10: 'MA10', 20: 'MA20', 30: 'MA30', 60: 'MA60',
};

export async function generateTscript(prompt = '', kind = 'indicator') {
  const text = String(prompt).toLowerCase();
  const lines = [];
  const notes = [];

  /**
   * 追加一段语句。
   *
   * `pane` 决定画到主图还是副图 —— 与前端解释器（src/core/tscript.ts）的
   * `// @pane: sub` 指令对应。指令是**块语义**（对之后的语句生效），
   * 所以切换画布时要显式补一条 `// @pane: main` 复位。
   */
  let currentPane = 'main';
  /**
   * 已定义的输出名。
   * 解释器遇到未定义变量会直接抛错、把该语句变成空序列 ——
   * 生成器必须保证任何被引用的名字都真的定义过。
   */
  const defined = new Set();
  /**
   * @param pane  目标画布
   * @param block 语句块
   * @param newBlock 强制开一个新块（同一画布也要新开一个副图）
   */
  const push = (pane, block, newBlock = false) => {
    if (newBlock || pane !== currentPane) {
      lines.push(`// @pane: ${pane}`);
      currentPane = pane;
    }
    for (const l of block) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(l);
      if (m) defined.add(m[1]);
    }
    lines.push(...block);
  };

  // 均线周期：既支持「MA20 / ma(20)」，也支持「20日均线 / 5日和10日均线」
  const periods = [
    ...[...text.matchAll(/(?:ma|均线)\s*\(\s*(\d+)|(?:ma|均线)\s*(\d+)/g)].map((m) => Number(m[1] ?? m[2])),
    ...[...text.matchAll(/(\d+)\s*日?\s*(?:ma|均线)/g)].map((m) => Number(m[1])),
  ];
  const unique = [...new Set(periods)].filter((n) => n > 0 && n <= 250).sort((a, b) => a - b);
  // 「均线金叉」这类没写周期的，落到默认快慢线
  const maPeriods = unique.length ? unique : /均线/.test(text) ? [5, 20] : [];

  if (maPeriods.length) {
    push('main', maPeriods.map((n) => `${MA_PRESET[n] ?? `MA${n}`}: MA(CLOSE,${n});`));
    notes.push(`已生成 ${maPeriods.length} 条均线：${maPeriods.join(' / ')}。`);
  }

  if (/macd/.test(text)) {
    push('sub', ['DIF: EMA(CLOSE,12)-EMA(CLOSE,26);', 'DEA: EMA(DIF,9);', 'MACD: (DIF-DEA)*2;']);
    notes.push('已生成 MACD(12,26,9)，含 DIF / DEA / 柱状线。');
  }

  if (/kdj/.test(text)) {
    push('sub', [
      'RSV: (CLOSE-LLV(LOW,9))/(HHV(HIGH,9)-LLV(LOW,9))*100;',
      'K: SMA(RSV,3,1);',
      'D: SMA(K,3,1);',
      'J: 3*K-2*D;',
    ]);
    notes.push('已生成 KDJ(9,3,3)。');
  }

  if (/rsi/.test(text)) {
    push('sub', ['RSI6: SMA(MAX(CLOSE-LC,0),6,1)/SMA(ABS(CLOSE-LC),6,1)*100;']);
    notes.push('已生成 RSI 指标。');
  }

  if (/boll|布林/.test(text)) {
    const n = text.match(/boll\s*\(\s*(\d+)/)?.[1] ?? '20';
    const k = text.match(/boll\s*\([^)]*,\s*(\d+(?:\.\d+)?)/)?.[1] ?? '2';
    push('main', [`MID: MA(CLOSE,${n});`, `UPPER: MID+${k}*STD(CLOSE,${n});`, `LOWER: MID-${k}*STD(CLOSE,${n});`]);
    notes.push(`已生成 BOLL(${n},${k})。`);
  }

  if (/atr|真实波幅/.test(text)) {
    push('sub', [
      'TR: MAX(MAX(HIGH-LOW,ABS(HIGH-REF(CLOSE,1))),ABS(REF(CLOSE,1)-LOW));',
      'ATR: MA(TR,14);',
    ]);
    notes.push('已生成 ATR(14)。');
  }

  if (/金叉|死叉|交叉/.test(text)) {
    /*
     * ⚠️ 这里绝不能引用没定义过的名字。
     * 「均线金叉」原本固定写 CROSS(DIF,DEA)，但 DIF/DEA 只有 MACD 分支才会定义；
     * 不带 MACD 时解释器报「未知变量」，金叉线整条为空，图上什么都看不到，
     * 说明里却写着「已生成金叉/死叉信号」——名不副实。
     */
    const maNames = maPeriods.map((n) => MA_PRESET[n] ?? `MA${n}`);
    const deps = [];
    const signal = [];
    if (maNames.length >= 2) {
      // 均线金叉：快线上穿慢线
      signal.push(`CROSS_UP: CROSS(${maNames[0]},${maNames[1]});`);
      signal.push(`CROSS_DOWN: CROSS(${maNames[1]},${maNames[0]});`);
      notes.push(`已生成 ${maNames[0]} / ${maNames[1]} 均线金叉/死叉信号。`);
    } else if (maNames.length === 1) {
      // 只给了一条均线：按「价格上穿/下穿该均线」处理
      signal.push(`CROSS_UP: CROSS(CLOSE,${maNames[0]});`);
      signal.push(`CROSS_DOWN: CROSS(${maNames[0]},CLOSE);`);
      notes.push(`已生成价格上穿/下穿 ${maNames[0]} 的信号。`);
    } else {
      if (!defined.has('DIF')) deps.push('DIF: EMA(CLOSE,12)-EMA(CLOSE,26);');
      if (!defined.has('DEA')) deps.push('DEA: EMA(DIF,9);');
      signal.push('CROSS_UP: CROSS(DIF,DEA);');
      signal.push('CROSS_DOWN: CROSS(DEA,DIF);');
      notes.push('已生成 MACD 金叉/死叉信号（DIF 上穿 DEA）。');
    }
    if (deps.length) push('sub', deps);
    /*
     * 信号单独开一个副图块。
     * 0/1 的信号线和 MACD 的 ±50 共用一根坐标轴时会被压成一条贴底线，
     * 用户根本看不到「金叉」到底在哪 —— 独立成窗才有自己的 0~1 轴。
     */
    push('sub', signal, true);
  }

  if (/量能|成交量/.test(text)) {
    push('sub', ['VOL_MA5: MA(VOL,5);', 'VOL_RATIO: VOL/MA(VOL,5);']);
    notes.push('已生成量能对比线。');
  }

  if (/突破/.test(text)) {
    const n = text.match(/(\d+)\s*日/)?.[1] ?? '20';
    push('sub', [`HH${n}: HHV(HIGH,${n});`, `BREAKOUT: CROSS(CLOSE,REF(HHV(HIGH,${n}),1));`]);
    notes.push(`已生成 ${n} 日新高突破信号。`);
  }

  if (!lines.length) {
    push('main', ['MA5: MA(CLOSE,5);', 'MA10: MA(CLOSE,10);', 'MA20: MA(CLOSE,20);']);
    push('sub', ['DIF: EMA(CLOSE,12)-EMA(CLOSE,26);', 'DEA: EMA(DIF,9);', 'MACD: (DIF-DEA)*2;']);
    notes.push('未识别到明确指标关键词，已给出常用默认组合（均线 + MACD），可继续描述你的想法。');
  }

  const header =
    kind === 'strategy'
      ? '// 策略脚本：在指标脚本基础上追加买卖条件即可\n'
      : '// 指标脚本（TScript）\n';
  const code = header + lines.join('\n');
  // ⚠️ 用法说明必须与产品实际能力一致。
  //    现在前端有真正的 TScript 解释器：Agent 对话里点「保存为脚本指标并上图」，
  //    或在「布局」页 / 个股详情页点「脚本指标」手动粘贴，都能画到 K 线上。
  const usage =
    kind === 'strategy'
      ? '用法：把本脚本粘进「回测」页的「策略脚本」框，点「开始回测」即可。回测引擎会按脚本里写的均线周期识别参数，并在结果区回显实际运行的快慢线。'
      : '用法：直接点下面的「保存为脚本指标并上图」，脚本会存进脚本库并立刻画到所有 K 线图上；也可以到「布局」页或个股详情页点「脚本指标」手动粘贴。';
  const explanation = [notes.join(' '), usage].join('\n');

  return { code, explanation };
}
