/**
 * 糖葫芦 Web 版 · 策略回测引擎
 * ------------------------------------------------------------------
 * 支持多种内置策略的逐日回放，含 T+1、手续费与滑点。
 */

/* ------------------------------------------------------------------ */
/* 指标工具                                                              */
/* ------------------------------------------------------------------ */

function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const alpha = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    prev = prev === null ? values[i] : alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = Math.max(diff, 0);
    const loss = Math.max(-diff, 0);
    if (i <= n) {
      avgGain += gain / n;
      avgLoss += loss / n;
      if (i === n) out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    } else {
      avgGain = (avgGain * (n - 1) + gain) / n;
      avgLoss = (avgLoss * (n - 1) + loss) / n;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}

function highest(values, n, end) {
  let m = -Infinity;
  for (let i = Math.max(0, end - n + 1); i <= end; i++) m = Math.max(m, values[i]);
  return m;
}

function lowest(values, n, end) {
  let m = Infinity;
  for (let i = Math.max(0, end - n + 1); i <= end; i++) m = Math.min(m, values[i]);
  return m;
}

/* ------------------------------------------------------------------ */
/* 策略识别                                                              */
/* ------------------------------------------------------------------ */

/**
 * 从脚本文本中抽取所有均线周期数。
 *
 * TScript 里均线有两种写法，两种都要认：
 *   1) 函数调用：`MA(CLOSE,20)` / `MA(20)` → 取括号内**最后一个**数字（周期）
 *   2) 变量命名：`MA20` / `MA60`            → 取名字里的数字
 *
 * ⚠️ 这里踩过一个很隐蔽的坑。旧实现用
 *   快线 `/ma\s*\(\s*(\d+)/`      —— 只认 `ma(20)`，不认 `ma(close,20)`
 *   慢线 `/ma\s*\([^)]*,\s*(\d+)/` —— 能从 `ma(close,20)` 里抓到 **20**
 * 来取周期。而 AI 生成的脚本几乎都写成 `MA(CLOSE,20)`，于是：
 *   · 快线匹配不上 → 静默退回默认 5
 *   · 慢线匹配到脚本里的**第一个**数字 → 20
 * 两者一撞，脚本「MA5 + MA20」被识别成 fast=5 / slow=20（碰巧对），
 * 但脚本「MA(CLOSE,5) + MA(CLOSE,20)」会被识别成 fast=5 / slow=5 ——
 * 快慢线重合，金叉条件恒不成立，回测**永远 0 笔成交且不报任何错**。
 */
export function extractMaPeriods(script = '') {
  const s = String(script).toLowerCase();
  const out = [];
  let m;
  // 写法 1：ma(close,20) / ma(20)
  const call = /\bma\s*\(([^)]*)\)/g;
  while ((m = call.exec(s))) {
    const nums = m[1].match(/\d+/g);
    if (nums?.length) out.push(Number(nums[nums.length - 1]));
  }
  // 写法 2：ma20 / ma60（变量名）
  const name = /\bma\s*(\d+)\b/g;
  while ((m = name.exec(s))) out.push(Number(m[1]));
  return [...new Set(out)].filter((n) => Number.isFinite(n) && n >= 2 && n <= 250).sort((a, b) => a - b);
}

/**
 * 从脚本文本中识别策略类型。
 * 支持关键词：ma_cross / macd / rsi / breakout / boll / kdj
 *
 * @returns 含 `paramsSource`（'script' 表示周期来自脚本 / 'default' 表示用了默认参数），
 *          上层据此告诉用户「到底跑的是哪套参数」，避免静默走偏。
 */
export function detectStrategy(script = '') {
  const s = String(script).toLowerCase();
  const num = (re, dflt) => {
    const m = s.match(re);
    return m ? Number(m[1]) : dflt;
  };
  if (/rsi/.test(s)) {
    return { type: 'rsi', buy: num(/rsi\s*<?\s*(\d+)/, 30), sell: num(/rsi\s*>\s*(\d+)/, 70), name: 'RSI 超卖买入', paramsSource: 'default' };
  }
  if (/kdj/.test(s)) {
    return { type: 'kdj', name: 'KDJ 超卖买入', paramsSource: 'default' };
  }
  if (/break|突破/.test(s)) {
    return { type: 'breakout', n: num(/(\d+)\s*日/, 20), m: num(/跌破\s*(\d+)/, 10), name: 'N 日新高突破', paramsSource: 'default' };
  }
  if (/macd/.test(s)) {
    return { type: 'macd', fast: num(/macd\s*\(\s*(\d+)/, 12), slow: num(/macd\s*\([^)]*,\s*(\d+)/, 26), name: 'MACD 金叉', paramsSource: 'default' };
  }
  if (/boll/.test(s)) {
    return { type: 'boll', n: num(/boll\s*\(\s*(\d+)/, 20), k: num(/boll\s*\([^)]*,\s*(\d+)/, 2), name: '布林带突破', paramsSource: 'default' };
  }
  if (/ma/.test(s)) {
    const periods = extractMaPeriods(script);
    let fast = 5;
    let slow = 20;
    let paramsSource = 'default';
    if (periods.length >= 2) {
      // 脚本给了两条均线：小的是快线，大的是慢线
      fast = periods[0];
      slow = periods[1];
      paramsSource = 'script';
    } else if (periods.length === 1 && periods[0] > 5) {
      // 只给了一条：把它当慢线，快线按 1/4 取（20 → 5/20，60 → 15/60）
      slow = periods[0];
      fast = Math.max(5, Math.round(slow / 4));
      paramsSource = 'script';
    }
    // 快慢线重合时金叉条件恒不成立，必须退回默认并如实标注
    if (fast >= slow) {
      fast = 5;
      slow = 20;
      paramsSource = 'default';
    }
    return { type: 'ma', fast, slow, name: `均线金叉 ${fast}/${slow}`, paramsSource };
  }
  return { type: 'buyhold', name: '买入持有', paramsSource: 'default' };
}

/* ------------------------------------------------------------------ */
/* 回测主流程                                                            */
/* ------------------------------------------------------------------ */

export function runBacktest(config) {
  const bars = Array.isArray(config.bars) ? config.bars : [];
  const {
    initialCapital = 100000,
    commission = 0.00025,
    slippage = 0,
    tPlusOne = true,
    script = '',
  } = config;

  const strategy = detectStrategy(script);
  const closes = bars.map((b) => b.close);
  const trades = [];
  const equity = [];
  /** 已平仓回合：{ buyPrice, sellPrice, shares, pnl } —— 胜率/盈亏比按此统计 */
  const rounds = [];

  const signals = computeSignals(strategy, bars, closes);

  /* ------------------------------------------------------------------ */
  /* 诊断信息                                                             */
  /* ------------------------------------------------------------------ */
  /* 「0 笔成交」有两种完全不同的原因，必须区分开，否则用户无从下手：     */
  /*   1) 策略根本没产生信号 → 换标的 / 换参数 / 换周期                    */
  /*   2) 有信号但资金买不起 1 手 → A 股买入最小单位 100 股              */
  /*      （例：茅台 1 手 ≈ 21.5 万，初始资金 10 万则永远开不了仓）        */
  const buySignals = signals.reduce((n, s) => n + (s === 'buy' ? 1 : 0), 0);
  const sellSignals = signals.reduce((n, s) => n + (s === 'sell' ? 1 : 0), 0);
  let firstBuyPrice = null;
  for (let i = 0; i < signals.length; i++) {
    if (signals[i] === 'buy') {
      firstBuyPrice = bars[i].close;
      break;
    }
  }
  /** 买入 1 手（100 股）所需最低资金 = 首个买入信号价 × 100 + 最低手续费 5 元 */
  const minLotCost = firstBuyPrice != null ? Math.ceil(firstBuyPrice * 100 + 5) : null;
  /** 建议初始资金：够买 1 手并留 25% 缓冲，取整到万元 */
  const suggestedCapital = minLotCost != null ? Math.ceil((minLotCost * 1.25) / 10000) * 10000 : null;

  let cash = initialCapital;
  let shares = 0;
  let buyDay = -1;
  /** 当前持仓的买入价与手续费 */
  let entryPrice = 0;
  let entryFee = 0;
  let lastValue = initialCapital;
  let peak = initialCapital;
  let maxDrawdown = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const sig = signals[i];

    // 卖出
    if (shares > 0 && sig === 'sell') {
      const sellable = !tPlusOne || i > buyDay;
      if (sellable) {
        const price = bar.close * (1 - slippage);
        const fee = Math.max(price * shares * commission, 5);
        cash += price * shares - fee;
        trades.push({
          date: bar.t,
          side: 'sell',
          price: Number(price.toFixed(3)),
          shares,
          amount: Number((price * shares).toFixed(2)),
          fee: Number(fee.toFixed(2)),
          reason: strategy.name,
        });
        if (entryPrice > 0 && shares > 0) {
          // 盈亏 = (卖价 - 买价) × 数量 - 两侧手续费
          const pnl = (price - entryPrice) * shares - fee - entryFee;
          rounds.push({ buyPrice: entryPrice, sellPrice: price, shares, pnl });
        }
        shares = 0;
        entryPrice = 0;
        entryFee = 0;
        buyDay = -1;
      }
    }

    // 买入
    if (shares === 0 && sig === 'buy') {
      const price = bar.close * (1 + slippage);
      const budget = cash * 0.95;
      const qty = Math.floor(budget / price / 100) * 100;
      if (qty > 0) {
        const fee = Math.max(price * qty * commission, 5);
        if (price * qty + fee <= cash) {
          cash -= price * qty + fee;
          shares = qty;
          buyDay = i;
          entryPrice = price;
          entryFee = fee;
          trades.push({
            date: bar.t,
            side: 'buy',
            price: Number(price.toFixed(3)),
            shares: qty,
            amount: Number((price * qty).toFixed(2)),
            fee: Number(fee.toFixed(2)),
            reason: strategy.name,
          });
        }
      }
    }

    const value = cash + shares * bar.close;
    equity.push({ t: bar.t, value: Number(value.toFixed(2)) });
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, (peak - value) / peak);
    lastValue = value;
  }

  const totalReturn = initialCapital ? (lastValue - initialCapital) / initialCapital : 0;
  const days = Math.max(1, bars.length);
  const years = days / 244;
  const annualReturn = years > 0 ? Math.pow(1 + totalReturn, 1 / years) - 1 : 0;

  const rets = [];
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1].value;
    if (prev > 0) rets.push(equity[i].value / prev - 1);
  }
  const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
  const variance = rets.length ? rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length : 0;
  const sharpe = variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(244) : 0;

  // 胜率 / 盈亏比：按「已平仓回合」统计（未平仓的持仓不计入）
  const closed = rounds.length;
  const wins = rounds.filter((r) => r.pnl > 0).length;
  const losses = closed - wins;
  const winAmt = rounds.reduce((sum, r) => sum + Math.max(0, r.pnl), 0);
  const loseAmt = rounds.reduce((sum, r) => sum + Math.max(0, -r.pnl), 0);

  return {
    trades,
    equity,
    diagnostics: {
      /** 命中的策略名 */
      strategy: strategy.name,
      strategyType: strategy.type,
      /** 快线周期（仅均线策略有值） */
      strategyFast: strategy.fast ?? null,
      /** 慢线周期（仅均线策略有值） */
      strategySlow: strategy.slow ?? null,
      /** 周期来源：script = 来自脚本，default = 脚本未明确给出，用了默认参数 */
      paramsSource: strategy.paramsSource || 'default',
      /** 买入 / 卖出信号数 */
      buySignals,
      sellSignals,
      /** 买入 1 手所需最低资金（无买入信号时为 null） */
      minLotCost,
      /** 建议初始资金（够买 1 手 + 25% 缓冲） */
      suggestedCapital,
      /** 资金是否够买 1 手 */
      capitalEnough: minLotCost == null ? null : initialCapital >= minLotCost,
    },
    stats: {
      totalReturn: Number((totalReturn * 100).toFixed(2)),
      annualReturn: Number((annualReturn * 100).toFixed(2)),
      maxDrawdown: Number((maxDrawdown * 100).toFixed(2)),
      winRate: closed ? Number(((wins / closed) * 100).toFixed(2)) : 0,
      profitFactor: loseAmt > 0 ? Number((winAmt / loseAmt).toFixed(2)) : winAmt > 0 ? 99.99 : 0,
      tradeCount: trades.length,
      closedCount: closed,
      winCount: wins,
      lossCount: losses,
      sharpe: Number(sharpe.toFixed(2)),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 信号生成                                                              */
/* ------------------------------------------------------------------ */

function computeSignals(strategy, bars, closes) {
  const n = bars.length;
  const out = new Array(n).fill(null);

  if (strategy.type === 'buyhold') {
    out[0] = 'buy';
    return out;
  }

  if (strategy.type === 'ma') {
    const fast = sma(closes, strategy.fast);
    const slow = sma(closes, strategy.slow);
    for (let i = 1; i < n; i++) {
      if (fast[i] == null || slow[i] == null || fast[i - 1] == null || slow[i - 1] == null) continue;
      if (fast[i - 1] <= slow[i - 1] && fast[i] > slow[i]) out[i] = 'buy';
      else if (fast[i - 1] >= slow[i - 1] && fast[i] < slow[i]) out[i] = 'sell';
    }
    return out;
  }

  if (strategy.type === 'macd') {
    const ef = ema(closes, strategy.fast);
    const es = ema(closes, strategy.slow);
    const dif = closes.map((_, i) => ef[i] - es[i]);
    const dea = ema(dif, 9);
    for (let i = 1; i < n; i++) {
      if (dif[i - 1] <= dea[i - 1] && dif[i] > dea[i]) out[i] = 'buy';
      else if (dif[i - 1] >= dea[i - 1] && dif[i] < dea[i]) out[i] = 'sell';
    }
    return out;
  }

  if (strategy.type === 'rsi') {
    const r = rsi(closes, 14);
    for (let i = 1; i < n; i++) {
      if (r[i] == null || r[i - 1] == null) continue;
      if (r[i - 1] >= strategy.buy && r[i] < strategy.buy) out[i] = 'buy';
      else if (r[i - 1] <= strategy.sell && r[i] > strategy.sell) out[i] = 'sell';
    }
    return out;
  }

  if (strategy.type === 'breakout') {
    for (let i = strategy.n; i < n; i++) {
      const hh = highest(closes, strategy.n, i - 1);
      const ll = lowest(closes, strategy.m, i - 1);
      if (closes[i] > hh) out[i] = 'buy';
      else if (closes[i] < ll) out[i] = 'sell';
    }
    return out;
  }

  if (strategy.type === 'boll') {
    const mid = sma(closes, strategy.n);
    for (let i = strategy.n; i < n; i++) {
      if (mid[i] == null) continue;
      const window = closes.slice(i - strategy.n + 1, i + 1);
      const mean = mid[i];
      const std = Math.sqrt(window.reduce((s, v) => s + (v - mean) ** 2, 0) / window.length);
      const upper = mean + strategy.k * std;
      const lower = mean - strategy.k * std;
      if (closes[i] > upper) out[i] = 'buy';
      else if (closes[i] < lower) out[i] = 'sell';
    }
    return out;
  }

  return out;
}
