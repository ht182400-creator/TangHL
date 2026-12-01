/**
 * 糖葫芦 Web 版 · 市场分析聚合
 * ------------------------------------------------------------------
 * 市场节奏（赚钱效应）、行业全景、市场风格轮动。
 */

import * as up from './upstream.mjs';

const num = (v, d = 2) => {
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toFixed(d)) : 0;
};

/* ------------------------------------------------------------------ */
/* 市场节奏                                                              */
/* ------------------------------------------------------------------ */

export async function buildRhythm() {
  // 任一上游失败时，对应指标返回 null（前端显示「—」），
  // 不能用 0 冒充真实数值——0 会被误读成「今天没有涨停/没人上涨」。
  const [pools, boards, snapshot] = await Promise.all([
    up.fetchLimitPools().catch(() => null),
    up.fetchBoards('industry').catch(() => null),
    up.fetchMarketSnapshot().catch(() => null),
  ]);

  // 涨跌家数：优先用全市场快照（每只股票只计一次，口径最准）；
  // 没有快照时才退到板块成分汇总（一级+二级行业板块会让同一只股票被重复计数）。
  let advancers = null;
  let decliners = null;
  let unchanged = null;
  if (snapshot && snapshot.length) {
    advancers = 0;
    decliners = 0;
    unchanged = 0;
    for (const row of snapshot) {
      const pct = Number(row.f3);
      if (!Number.isFinite(pct)) continue;
      if (pct > 0) advancers += 1;
      else if (pct < 0) decliners += 1;
      else unchanged += 1;
    }
  } else if (boards && boards.length) {
    advancers = 0;
    decliners = 0;
    unchanged = 0;
    for (const b of boards) {
      advancers += b.upCount || 0;
      decliners += b.downCount || 0;
    }
  }
  const total = (advancers ?? 0) + (decliners ?? 0) || 1;

  // 个股涨跌幅映射（用于昨日涨停今日表现）
  const pctByCode = new Map();
  if (snapshot) {
    for (const row of snapshot) {
      const pct = Number(row.f3);
      if (Number.isFinite(pct)) pctByCode.set(String(row.f12), pct);
    }
  }

  let yesterdayLimitUpPct = null;
  if (pools && pools.limitUp.length && pctByCode.size) {
    const avg = pools.limitUp
      .slice(0, 60)
      .map((r) => pctByCode.get(r.code))
      .filter((v) => Number.isFinite(v));
    if (avg.length) yesterdayLimitUpPct = num(avg.reduce((a, b) => a + b, 0) / avg.length);
  }

  // 行业热度
  const byIndustry = new Map();
  for (const r of pools?.limitUp ?? []) {
    const key = r.industry || '其他';
    const cur = byIndustry.get(key) ?? { name: key, pct: 0, limitUp: 0 };
    cur.limitUp += 1;
    cur.pct += r.pct;
    byIndustry.set(key, cur);
  }
  const hotIndustries = [...byIndustry.values()]
    .map((x) => ({ ...x, pct: num(x.pct / x.limitUp) }))
    .sort((a, b) => b.limitUp - a.limitUp || b.pct - a.pct)
    .slice(0, 8);

  const limitUpRows = pools?.limitUp ?? [];
  const maxConsecutive = limitUpRows.length
    ? limitUpRows.reduce((m, r) => Math.max(m, r.consecutive || 0), 0)
    : null;

  const sealRate = limitUpRows.length + (pools?.broken.length ?? 0)
    ? num((limitUpRows.length / (limitUpRows.length + (pools?.broken.length ?? 0))) * 100)
    : null;

  const leaders = [...limitUpRows]
    .sort((a, b) => (b.consecutive - a.consecutive) || (b.sealAmount - a.sealAmount))
    .slice(0, 8)
    .map((r) => ({
      secid: r.secid,
      code: r.code,
      name: r.name,
      price: r.price,
      change: 0,
      pct: r.pct,
      open: 0,
      high: 0,
      low: 0,
      prevClose: 0,
      volume: 0,
      amount: r.amount,
      turnover: r.turnover,
      volumeRatio: 0,
      marketCap: r.marketCap,
      floatCap: r.floatCap,
      pe: 0,
      pb: 0,
      totalShares: 0,
      floatShares: 0,
      // 涨停池自带行业（热门行业就是按它聚合的），映射时漏掉会让界面上的
      // 「所属行业」列永远是「—」
      industry: r.industry,
      _consecutive: r.consecutive,
    }));

  return {
    limitUp: pools ? pools.limitUp.length : null,
    limitDown: pools ? pools.limitDown.length : null,
    brokenLimit: pools ? pools.broken.length : null,
    advancers,
    decliners,
    unchanged,
    moneyEffect: advancers === null ? null : num((advancers / total) * 100),
    yesterdayLimitUpPct,
    sealRate,
    maxConsecutive,
    limitUpLeaders: leaders,
    hotIndustries,
    updatedAt: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* 行业全景                                                              */
/* ------------------------------------------------------------------ */

const CHAIN_STAGES = [
  { stage: '上游', kw: ['材料', '化工', '矿产', '能源', '钢铁', '有色', '煤炭', '石油', '化学', '造纸'] },
  { stage: '中游', kw: ['设备', '制造', '电子', '汽车', '机械', '电气', '军工', '航空', '船舶', '仪器', '元件', '半导', '通信', '计算机', '软件', '电网', '电力设备'] },
  { stage: '下游', kw: ['食品', '饮料', '白酒', '医药', '生物', '零售', '商贸', '旅游', '酒店', '餐饮', '纺织', '服装', '家电', '家居', '农林', '牧渔', '传媒', '教育', '游戏', '互联网'] },
  { stage: '服务', kw: ['银行', '证券', '保险', '房地产', '建筑', '装饰', '工程', '物流', '运输', '公用', '环保', '社会服务'] },
];

function guessStage(industryName) {
  const n = String(industryName || '');
  for (const s of CHAIN_STAGES) {
    if (s.kw.some((k) => n.includes(k))) return s.stage;
  }
  return '其他';
}

export async function buildIndustryPanorama(industry) {
  const boards = await up.fetchBoards('industry').catch(() => []);
  const board = boards.find((b) => b.name === industry) ?? boards.find((b) => b.name.includes(industry));
  if (!board) {
    return {
      industry,
      members: [],
      chain: [],
      summary: `未找到行业「${industry}」，可在「投研」页的行业图谱中选择其它行业。`,
    };
  }

  const members = await up.fetchBoardMembers(board.secid, 60).catch(() => []);
  const chainMap = new Map();
  for (const m of members) {
    const ind = m.industry || board.name;
    const stage = guessStage(ind);
    const cur = chainMap.get(stage) ?? { stage, name: ind, pct: 0 };
    cur.pct += m.pct;
    chainMap.set(stage, cur);
  }
  const chain = [...chainMap.values()]
    .map((c) => ({ ...c, pct: num(c.pct) }))
    .sort((a, b) => CHAIN_STAGES.findIndex((s) => s.stage === a.stage) - CHAIN_STAGES.findIndex((s) => s.stage === b.stage));

  return {
    industry: board.name,
    members,
    chain,
    summary:
      `${board.name} 今日 ${num(board.pct)}%，${board.upCount} 家上涨 / ${board.downCount} 家下跌，` +
      `成交额 ${(board.amount / 1e8).toFixed(2)} 亿元，领涨股 ${board.leaderName}（${num(board.leaderPct)}%）。` +
      `成分股共 ${members.length} 只，分布于 ${chain.length} 个产业链环节。`,
  };
}

/* ------------------------------------------------------------------ */
/* 市场风格轮动                                                          */
/* ------------------------------------------------------------------ */
/*
 * 这里**不再**提供市场风格计算（原来的 buildStyle / rsFromBenchmark 已删除）。
 *
 * 原因：那份实现与前端引擎 `src/market/rrg.ts` 的 `computeRsFromPrices`
 * 用的是两套不同的公式（这里是「全样本比值均值」归一化，前端是「起点锚定 +
 * 去均值缩放」），同一份数据两个页面给出两个数；而且它拿的是上游全历史，
 * 归一化基准随历史长度漂移 —— 刷新一次曲线形状就变。
 *
 * 现在市场风格页统一走前端引擎（`src/market/style.ts` 的 `computeMarketStyle`），
 * 与「相对轮动」页共用同一套 RS 公式与同一份时间轴。
 */

