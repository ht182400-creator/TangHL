/**
 * 糖葫芦 Web 版 · 会员档位自检
 * ------------------------------------------------------------------
 * 把官网权益表（tanghuluai.com/#tiers）固化成断言。
 *
 * 为什么必须写自检：
 * 1. 权益表是**外部事实**，手抄一遍就可能抄错，而抄错了没人会发现；
 * 2. 「用户看不出档位区别」这件事的一个根因，就是权益表在代码里
 *    只是数字、没人对着官网核过，Pro+ 与 Ultra 的功能开关被抄成了不同值也发现不了；
 * 3. 价格里的 9 折 / 8 折 **不是对所有档位都严格成立** —— Lite 是 186.00 / 666.00，
 *    并不等于 69×3×0.9 = 186.3、69×12×0.8 = 662.4。写成公式断言会假失败，
 *    写死官网数值才是对的。
 *
 * 用法：node server/tiers.selftest.mjs
 */

import { TIERS, freeTier, tierOf, canUse, canUseIndicator, INDICATOR_IDS } from './tiers.mjs';
import { pathToFileURL } from 'node:url';

const details = [];
let failed = 0;

function check(name, ok, extra = '') {
  if (ok) {
    details.push(`PASS ${name}`);
  } else {
    failed++;
    details.push(`FAIL ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

/* ------------------------------------------------------------------ */
/* 1. 官网权益表（2026-11-15 抓取自 tanghuluai.com/#tiers）            */
/* ------------------------------------------------------------------ */

/** 官网权益表原始数值：额度 + 价格 */
const OFFICIAL = {
  lite: {
    quota: {
      klineBars: 10000, layouts: 2, chartWindows: 4, indicatorsPerChart: 5,
      agentChats: 50, alertsPerSymbol: 20, alertSymbols: 5, screenerConditions: 10,
    },
    price: { monthly: 69, quarterly: 186, yearly: 666, intro: 13.8 },
  },
  pro: {
    quota: {
      klineBars: 20000, layouts: 4, chartWindows: 50, indicatorsPerChart: 10,
      agentChats: 100, alertsPerSymbol: 50, alertSymbols: 20, screenerConditions: 20,
    },
    price: { monthly: 199, quarterly: 537.3, yearly: 1910.4, intro: 39.8 },
  },
  pro_plus: {
    quota: {
      klineBars: 30000, layouts: 8, chartWindows: 100, indicatorsPerChart: 20,
      agentChats: 200, alertsPerSymbol: 100, alertSymbols: 50, screenerConditions: 50,
    },
    price: { monthly: 299, quarterly: 807.3, yearly: 2870.4, intro: 59.8 },
  },
  ultra: {
    quota: {
      klineBars: 100000, layouts: 16, chartWindows: 300, indicatorsPerChart: 50,
      agentChats: 500, alertsPerSymbol: 200, alertSymbols: 100, screenerConditions: 100,
    },
    price: { monthly: 699, quarterly: 1887.3, yearly: 6710.4, intro: 139.8 },
  },
};

const QUOTA_KEYS = [
  'klineBars', 'layouts', 'chartWindows', 'indicatorsPerChart',
  'agentChats', 'alertsPerSymbol', 'alertSymbols', 'screenerConditions',
];

for (const [id, exp] of Object.entries(OFFICIAL)) {
  const t = tierOf(id);
  check(`档位 ${id} 存在`, t.id === id, `实际拿到 ${t.id}`);
  for (const k of QUOTA_KEYS) {
    check(`${id}.${k} = ${exp.quota[k]}`, t.quota[k] === exp.quota[k], `实际 ${t.quota[k]}`);
  }
  for (const [k, v] of Object.entries(exp.price)) {
    check(`${id}.price.${k} = ${v}`, Math.abs(t.price[k] - v) < 0.005, `实际 ${t.price[k]}`);
  }
}

/* ------------------------------------------------------------------ */
/* 2. 折扣关系                                                         */
/* ------------------------------------------------------------------ */

/** 首月 2 折：四档全部严格成立 */
for (const [id, exp] of Object.entries(OFFICIAL)) {
  const t = tierOf(id);
  check(`${id} 首月 = 月价 × 0.2`, Math.abs(t.price.intro - t.price.monthly * 0.2) < 0.005,
    `intro=${t.price.intro} monthly=${t.price.monthly}`);
}

/**
 * 季付 9 折 / 年付 8 折 —— **Lite 是例外**：
 * 官网给的是 186.00 / 666.00，不是 186.3 / 662.4（取整成了整数）。
 * 所以只对非 Lite 档位断言公式。
 */
for (const id of ['pro', 'pro_plus', 'ultra']) {
  const t = tierOf(id);
  check(`${id} 季付 = 月价 × 3 × 0.9`, Math.abs(t.price.quarterly - t.price.monthly * 3 * 0.9) < 0.005,
    `quarterly=${t.price.quarterly}`);
  check(`${id} 年付 = 月价 × 12 × 0.8`, Math.abs(t.price.yearly - t.price.monthly * 12 * 0.8) < 0.005,
    `yearly=${t.price.yearly}`);
}
{
  const lite = tierOf('lite');
  check('Lite 季付为官网取整值 186.00（≠ 月价×3×0.9）',
    lite.price.quarterly === 186 && Math.abs(lite.price.monthly * 3 * 0.9 - 186) > 0.1,
    `quarterly=${lite.price.quarterly}`);
  check('Lite 年付为官网取整值 666.00（≠ 月价×12×0.8）',
    lite.price.yearly === 666 && Math.abs(lite.price.monthly * 12 * 0.8 - 666) > 0.1,
    `yearly=${lite.price.yearly}`);
}

/* ------------------------------------------------------------------ */
/* 3. 档位单调性                                                       */
/* ------------------------------------------------------------------ */

/** 额度必须逐档递增（否则「升级」就毫无意义） */
const ORDER = ['free', 'lite', 'pro', 'pro_plus', 'ultra'];
for (let i = 1; i < ORDER.length; i++) {
  const lo = tierOf(ORDER[i - 1]);
  const hi = tierOf(ORDER[i]);
  for (const k of QUOTA_KEYS) {
    check(`${ORDER[i - 1]} → ${ORDER[i]} 的 ${k} 不减`,
      hi.quota[k] >= lo.quota[k], `${lo.quota[k]} → ${hi.quota[k]}`);
  }
  // 付费档位之间必须严格递增，否则用户没有升级动力
  if (ORDER[i - 1] !== 'free') {
    for (const k of QUOTA_KEYS) {
      check(`${ORDER[i - 1]} → ${ORDER[i]} 的 ${k} 严格递增`,
        hi.quota[k] > lo.quota[k], `${lo.quota[k]} → ${hi.quota[k]}`);
    }
  }
}

/** Ultra 的每项额度都必须严格高于 Pro+ */
{
  const pp = tierOf('pro_plus');
  const ul = tierOf('ultra');
  for (const k of QUOTA_KEYS) {
    check(`Ultra.${k} 严格大于 Pro+.${k}`, ul.quota[k] > pp.quota[k], `${pp.quota[k]} vs ${ul.quota[k]}`);
  }
}

/** 功能开关必须逐档只增不减 */
for (let i = 1; i < ORDER.length; i++) {
  const lo = new Set(tierOf(ORDER[i - 1]).quota.features);
  const hi = new Set(tierOf(ORDER[i]).quota.features);
  const missing = [...lo].filter((f) => !hi.has(f));
  check(`${ORDER[i - 1]} 的功能在 ${ORDER[i]} 中全部保留`, missing.length === 0, `丢失：${missing.join(',')}`);
}

/* ------------------------------------------------------------------ */
/* 4. 官网事实：Pro+ 与 Ultra 的功能开关完全相同                        */
/* ------------------------------------------------------------------ */

/**
 * 官网权益表里 Pro+ 与 Ultra 的**功能行完全一致**（相对轮动 / 资金监控 / 市场风格 /
 * 回测 / AI 全部为开），差别只有 8 项额度。
 * 这条断言是为了防止后来者「为了看起来有区别」而擅自给 Ultra 加功能 ——
 * 那会偏离官网权益表。
 */
{
  const pp = tierOf('pro_plus').quota.features.slice().sort();
  const ul = tierOf('ultra').quota.features.slice().sort();
  check('Ultra 与 Pro+ 的功能开关完全相同（与官网一致）',
    JSON.stringify(pp) === JSON.stringify(ul), `Pro+=${pp.join(',')} Ultra=${ul.join(',')}`);
}

/* ------------------------------------------------------------------ */
/* 5. 指标集合                                                         */
/* ------------------------------------------------------------------ */

for (const t of TIERS) {
  const unknown = t.quota.indicators.filter((id) => !INDICATOR_IDS.includes(id));
  check(`${t.id} 的指标 id 全部存在`, unknown.length === 0, `未知：${unknown.join(',')}`);
}

/** 缠论系与多空隧道必须是 Pro 及以上才有（免费 / Lite 不得拥有） */
{
  const chan = INDICATOR_IDS.filter((id) => id.startsWith('chan_') || id === 'tunnel');
  check('免费档不含缠论与多空隧道',
    !freeTier.quota.indicators.some((id) => chan.includes(id)));
  check('Lite 档不含缠论与多空隧道',
    !tierOf('lite').quota.indicators.some((id) => chan.includes(id)));
  check('Pro 档含全部缠论与多空隧道',
    chan.every((id) => tierOf('pro').quota.indicators.includes(id)));
}

/* ------------------------------------------------------------------ */
/* 6. 门控函数                                                         */
/* ------------------------------------------------------------------ */

check('canUse(free, rrg) = false', canUse('free', 'rrg') === false);
check('canUse(lite, rrg) = false', canUse('lite', 'rrg') === false);
check('canUse(pro_plus, rrg) = true', canUse('pro_plus', 'rrg') === true);
check('canUse(ultra, backtest) = true', canUse('ultra', 'backtest') === true);
check('canUseIndicator(lite, chan_bi) = false', canUseIndicator('lite', 'chan_bi') === false);
check('canUseIndicator(pro, chan_bi) = true', canUseIndicator('pro', 'chan_bi') === true);
check('未知档位回退到免费档', tierOf('nonexistent').id === 'free');

/* Pro 及以上专属页面（2026-12-01：个股详情 / 绘图工具对 Pro 及以上开放） */
check('canUse(free, stockDetail) = false', canUse('free', 'stockDetail') === false);
check('canUse(lite, stockDetail) = false', canUse('lite', 'stockDetail') === false);
check('canUse(pro, stockDetail) = true', canUse('pro', 'stockDetail') === true);
check('canUse(ultra, stockDetail) = true', canUse('ultra', 'stockDetail') === true);
check('canUse(free, drawing) = false', canUse('free', 'drawing') === false);
check('canUse(lite, drawing) = false', canUse('lite', 'drawing') === false);
check('canUse(pro, drawing) = true', canUse('pro', 'drawing') === true);
check('canUse(ultra, drawing) = true', canUse('ultra', 'drawing') === true);

/* ------------------------------------------------------------------ */

export function runTiersSelfTest() {
  return { ok: failed === 0, details, failed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runTiersSelfTest();
  for (const d of details) {
    if (/^FAIL/.test(d)) console.log(d);
  }
  console.log(`tiers: ok=${r.ok} checks=${details.length} failed=${r.failed}`);
  process.exit(r.ok ? 0 : 1);
}
