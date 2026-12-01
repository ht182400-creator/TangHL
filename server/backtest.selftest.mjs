/**
 * 糖葫芦 Web 版 · 后端回测引擎自检
 * ------------------------------------------------------------------
 * 覆盖：策略识别、信号生成、成交撮合（T+1 / 手续费 / 滑点）、
 * 净值曲线，以及**统计口径**（胜率 / 盈亏比 / 已平仓回合数）。
 *
 * 统计口径是最容易出错的地方：历史上曾把「每股卖价」与「总成本」直接比较，
 * 导致胜率恒为 0%。因此这里除了方向性断言外，还用**成交明细独立重算**的方式
 * 交叉校验，避免统计逻辑再次跑偏。
 *
 * 运行方式：node server/backtest.selftest.mjs
 */

import { runBacktest, detectStrategy, extractMaPeriods } from './backtest.mjs';

/* ============================ 工具 ============================ */

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  const line = `${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (!cond) ok = false;
}

/** 按阶段构造 K 线：phases = [[每日复利系数, 天数], ...] */
function build(phases) {
  const bars = [];
  let price = 100;
  let t = 1700000000000;
  for (const [ratio, days] of phases) {
    for (let k = 0; k < days; k++) {
      bars.push({
        t,
        open: price,
        high: price * 1.005,
        low: price * 0.995,
        close: price,
        volume: 1e6,
        amount: 1e8,
        pct: 0,
        turnover: 0,
      });
      t += 86400000;
      price *= ratio;
    }
  }
  return bars;
}

/** 依据成交明细独立重算每笔回合盈亏 */
function recomputeRounds(trades) {
  const buys = trades.filter((t) => t.side === 'buy');
  const sells = trades.filter((t) => t.side === 'sell');
  const out = [];
  for (let i = 0; i < sells.length; i++) {
    const buy = buys[i];
    if (!buy) break;
    out.push({
      pnl: (sells[i].price - buy.price) * sells[i].shares - sells[i].fee - buy.fee,
      win: (sells[i].price - buy.price) * sells[i].shares - sells[i].fee - buy.fee > 0,
    });
  }
  return out;
}

/* ============================ 用例 ============================ */

// 1) 双 V 形态：既有盈利回合也有亏损回合，胜率应在 0–100 之间
{
  const bars = build([
    [0.98, 40],
    [1.03, 10],
    [0.97, 30],
    [1.03, 40],
    [0.97, 20],
  ]);
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: false });
  const s = res.stats;

  check('回测产生成交', s.tradeCount > 0, `成交 ${s.tradeCount} 笔`);
  check(
    '已平仓回合数 = 卖出席位数',
    s.closedCount === res.trades.filter((t) => t.side === 'sell').length,
    `closed=${s.closedCount}`,
  );
  check(
    '盈利回合数 + 亏损回合数 = 已平仓回合数',
    s.winCount + s.lossCount === s.closedCount,
    `win=${s.winCount} loss=${s.lossCount} closed=${s.closedCount}`,
  );

  // 独立重算交叉校验
  const rounds = recomputeRounds(res.trades);
  const win = rounds.filter((r) => r.win).length;
  const winAmt = rounds.reduce((s2, r) => s2 + Math.max(0, r.pnl), 0);
  const loseAmt = rounds.reduce((s2, r) => s2 + Math.max(0, -r.pnl), 0);
  const expectRate = rounds.length ? Number(((win / rounds.length) * 100).toFixed(2)) : 0;
  const expectPf = loseAmt > 0 ? Number((winAmt / loseAmt).toFixed(2)) : winAmt > 0 ? 99.99 : 0;

  check(
    '胜率与成交明细独立重算一致',
    s.winRate === expectRate,
    `报告 ${s.winRate}% vs 重算 ${expectRate}%（${win}/${rounds.length}）`,
  );
  check(
    '盈亏比与成交明细独立重算一致',
    s.profitFactor === expectPf,
    `报告 ${s.profitFactor} vs 重算 ${expectPf}`,
  );
  check(
    '存在盈利回合时胜率大于 0',
    win === 0 || s.winRate > 0,
    `win=${win} 胜率=${s.winRate}%`,
  );
  check(
    '存在亏损回合时盈亏比有限（非 99.99 哨兵值）',
    loseAmt === 0 || s.profitFactor < 99.99,
    `盈亏比 ${s.profitFactor}`,
  );
  check(
    '净值曲线与 K 线等长',
    res.equity.length === bars.length,
    `${res.equity.length} / ${bars.length}`,
  );
  check(
    '总收益率与期末净值自洽',
    Math.abs(s.totalReturn - ((res.equity[res.equity.length - 1].value / 100000 - 1) * 100)) < 0.05,
    `总收益 ${s.totalReturn}%`,
  );
}

// 2) 急跌形态：应产生一笔亏损回合，胜率为 0
{
  const bars = build([
    [0.98, 40],
    [1.03, 12],
    [0.97, 40],
  ]);
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: false });
  const s = res.stats;
  check(
    '急跌形态产生亏损回合且胜率为 0',
    s.closedCount >= 1 && s.lossCount >= 1 && s.winRate === 0,
    `closed=${s.closedCount} loss=${s.lossCount} 胜率=${s.winRate}%`,
  );
}

// 3) 单边下跌：均线金叉不成立，不应产生任何成交
{
  const bars = build([[0.99, 120]]);
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: false });
  const s = res.stats;
  check(
    '单边下跌时不产生成交',
    s.tradeCount === 0 && s.totalReturn === 0,
    `成交 ${s.tradeCount} 笔，收益 ${s.totalReturn}%`,
  );
}

// 4) 零费用：盈亏比有限且胜率合理
{
  const bars = build([
    [0.98, 40],
    [1.03, 10],
    [0.97, 30],
    [1.03, 40],
    [0.97, 20],
  ]);
  const res = runBacktest({
    bars,
    initialCapital: 100000,
    script: 'ma(5) > ma(20)',
    tPlusOne: false,
    commission: 0,
    slippage: 0,
  });
  const s = res.stats;
  check(
    '零费用时统计量有限且自洽',
    Number.isFinite(s.profitFactor) && s.winRate >= 0 && s.winRate <= 100 && s.winCount + s.lossCount === s.closedCount,
    `胜率 ${s.winRate}%，盈亏比 ${s.profitFactor}，closed=${s.closedCount}`,
  );
}

// 5) T+1 开启：当日买入不可当日卖出
{
  const bars = build([[1.005, 60]]);
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: true });
  const buys = res.trades.filter((t) => t.side === 'buy');
  const sells = res.trades.filter((t) => t.side === 'sell');
  let sameDay = 0;
  for (const s of sells) {
    const b = buys.filter((x) => x.date <= s.date).pop();
    if (b && b.date === s.date) sameDay++;
  }
  check('T+1 下不存在同日买卖', sameDay === 0, `同日平仓 ${sameDay} 次`);
}

// 6) 空输入不崩
{
  const res = runBacktest({ bars: [], initialCapital: 100000, script: 'ma(5) > ma(20)' });
  check(
    '空 K 线安全返回',
    res.trades.length === 0 && res.stats.totalReturn === 0,
    `收益 ${res.stats.totalReturn}%`,
  );
}

// 7) 高价股 + 资金不足：有买入信号但开不了仓，诊断必须说清原因
//    （A 股买入最小单位 1 手 = 100 股；1 手贵过初始资金就永远无法建仓）
{
  const bars = [];
  let price = 3000;
  let t = 1700000000000;
  for (let i = 0; i < 200; i++) {
    price *= i < 40 ? 0.99 : 1.01; // 先跌后涨 → 构造 MA5 上穿 MA20
    bars.push({
      t,
      open: price,
      high: price * 1.005,
      low: price * 0.995,
      close: price,
      volume: 1e6,
      amount: 1e8,
      pct: 0,
      turnover: 0,
    });
    t += 86400000;
  }
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: false });
  const d = res.diagnostics;
  check(
    '资金不足时诊断给出 1 手所需资金',
    res.trades.length === 0 &&
      d.buySignals > 0 &&
      d.minLotCost > 100000 &&
      d.capitalEnough === false &&
      d.suggestedCapital > d.minLotCost,
    `买信号 ${d.buySignals}，1 手需 ${d.minLotCost}，建议 ${d.suggestedCapital}`,
  );
  const rich = runBacktest({
    bars,
    initialCapital: d.suggestedCapital,
    script: 'ma(5) > ma(20)',
    tPlusOne: false,
  });
  check(
    '按建议资金重跑后可正常成交',
    rich.trades.length > 0 && rich.diagnostics.capitalEnough === true,
    `成交 ${rich.trades.length} 笔`,
  );
}

// 8) 无信号时诊断不谎报「资金不足」
{
  const bars = build([[0.99, 120]]);
  const res = runBacktest({ bars, initialCapital: 100000, script: 'ma(5) > ma(20)', tPlusOne: false });
  const d = res.diagnostics;
  check(
    '无买入信号时 minLotCost 为 null',
    d.buySignals === 0 && d.minLotCost === null && d.capitalEnough === null,
    `买信号 ${d.buySignals}，minLotCost=${d.minLotCost}`,
  );
}

// 9) 策略参数识别：必须按脚本里的真实周期运行，不能静默退回默认值
//    （旧实现用 `/ma\s*\(\s*(\d+)/` 取快线，认不出 AI 惯用的 `MA(CLOSE,20)`；
//      慢线却能从 `ma(close,20)` 抓到 20 → 脚本含 MA5 与 MA20 时被识别成 5/5，
//      快慢线重合导致金叉恒不成立，回测永远 0 笔成交且不报错）
{
  const scriptAi = 'MA5: MA(CLOSE,5); MA20: MA(CLOSE,20); BUY: CROSS(MA5, MA20); SELL: CROSS(MA20, MA5);';
  const s1 = detectStrategy(scriptAi);
  check(
    '策略参数：AI 风格 MA(CLOSE,n) 能识别出 5/20',
    s1.type === 'ma' && s1.fast === 5 && s1.slow === 20,
    `fast=${s1.fast} slow=${s1.slow}`,
  );
  check(
    '策略参数：快慢线不得重合（重合会让金叉恒不成立）',
    s1.fast < s1.slow,
    `${s1.fast}/${s1.slow}`,
  );
  check(
    '策略参数：来源标记为 script',
    s1.paramsSource === 'script',
    s1.paramsSource,
  );

  const s2 = detectStrategy('MA20: MA(CLOSE,20); MA60: MA(CLOSE,60);');
  check(
    '策略参数：20/60 脚本识别为 20/60（而不是默认 5/20）',
    s2.fast === 20 && s2.slow === 60,
    `fast=${s2.fast} slow=${s2.slow}`,
  );

  const s3 = detectStrategy('ma(5) > ma(20)');
  check(
    '策略参数：手写 ma(5) > ma(20) 仍识别为 5/20',
    s3.fast === 5 && s3.slow === 20,
    `fast=${s3.fast} slow=${s3.slow}`,
  );

  const s4 = detectStrategy('MA60: MA(CLOSE,60);');
  check(
    '策略参数：单周期脚本按 1/4 配对快慢线',
    s4.slow === 60 && s4.fast < s4.slow,
    `fast=${s4.fast} slow=${s4.slow}`,
  );

  const s5 = detectStrategy('MA5: MA(CLOSE,5);');
  check(
    '策略参数：只有 MA5 时退回默认 5/20 并如实标注',
    s5.fast === 5 && s5.slow === 20 && s5.paramsSource === 'default',
    `fast=${s5.fast} slow=${s5.slow} 来源=${s5.paramsSource}`,
  );

  check(
    '策略参数：均线周期抽取能识别变量名形式 ma20 / ma60',
    JSON.stringify(extractMaPeriods('MA20: MA(CLOSE,20); MA60: MA(CLOSE,60);')) === '[20,60]',
    JSON.stringify(extractMaPeriods('MA20: MA(CLOSE,20); MA60: MA(CLOSE,60);')),
  );

  // 真实效果：参数识别错 → 信号数为 0（本次修复前的表现）
  const bars = build([
    [0.98, 40],
    [1.03, 12],
    [0.97, 40],
  ]);
  const resAi = runBacktest({
    bars,
    initialCapital: 100000,
    script: scriptAi,
    tPlusOne: false,
  });
  check(
    '策略参数：AI 风格脚本能正常产生买卖信号（旧实现为 0）',
    resAi.diagnostics.buySignals > 0 && resAi.trades.length > 0,
    `买信号 ${resAi.diagnostics.buySignals}，成交 ${resAi.trades.length} 笔`,
  );
  check(
    '策略参数：诊断回显实际运行的快慢线周期',
    resAi.diagnostics.strategyFast === 5 &&
      resAi.diagnostics.strategySlow === 20 &&
      resAi.diagnostics.paramsSource === 'script',
    `${resAi.diagnostics.strategyFast}/${resAi.diagnostics.strategySlow} 来源=${resAi.diagnostics.paramsSource}`,
  );
}

/* ============================ 入口 ============================ */

/** 供 tools/selftest.mjs 调用 */
export function runBacktestSelfTest() {
  return { ok, details };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('backtest.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(`\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项）`);
  process.exit(ok ? 0 : 1);
}