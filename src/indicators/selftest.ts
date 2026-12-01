/**
 * 指标库 · 自测
 * ------------------------------------------------------------------
 * 使用合成 K 线（不依赖网络），逐项核对数值与手算结果：
 *  MA / EMA / MACD / BOLL / ATR / RSI / KDJ / VOL / SuperTrend / 聪明钱
 *  以及四类分布指标与 registry 的错误处理、数据不足处理。
 */

import type { Bar } from '../core/types';
import {
  atrOf, bollOf, closesOf, ema, kdjOf, macdOf, rsiOf, sma, trueRange, wilderSmooth,
} from './basic';
import { smartMoney, superTrend } from './advanced';
import { adRange, pdRange, vpRange, vpSingle } from './distribution';
import { computeAll, computeIndicator, DEFAULT_PARAMS, INDICATORS, indicatorSpec } from './registry';

const EPS = 1e-6;

/** 构造合成 K 线 */
function makeBars(specs: number[][]): Bar[] {
  return specs.map((s, i) => ({
    t: 1700000000000 + i * 86400000,
    open: s[0], high: s[1], low: s[2], close: s[3],
    volume: s[4] ?? 1000, amount: 0, pct: 0, turnover: 0,
  }));
}

export function runIndicatorSelfTest(): { ok: boolean; details: string[] } {
  const details: string[] = [];
  let ok = true;
  const assert = (cond: boolean, msg: string): void => {
    details.push(`${cond ? 'PASS' : 'FAIL'} · ${msg}`);
    if (!cond) ok = false;
  };
  const near = (a: number | null | undefined, b: number, eps = EPS): boolean =>
    a !== null && a !== undefined && Math.abs(a - b) < eps;

  /* ---------------- MA ---------------- */
  const ma3 = sma([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
  assert(ma3[0] === null && ma3[1] === null, 'MA：前 n-1 个为 null');
  assert(near(ma3[2], 2), `MA：MA3 第 3 个为 (1+2+3)/3 = 2（实际 ${ma3[2]}）`);
  assert(near(ma3[3], 3), `MA：MA3 第 4 个为 3（实际 ${ma3[3]}）`);
  assert(near(ma3[4], 4), `MA：MA3 第 5 个为 4（实际 ${ma3[4]}）`);

  /* ---------------- EMA ---------------- */
  const ema3 = ema([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
  assert(near(ema3[0], 1), `EMA：首值等于首值（实际 ${ema3[0]}）`);
  assert(near(ema3[1], 1.5), `EMA：alpha=2/(n+1)，第 2 个 = 0.5*2+0.5*1 = 1.5（实际 ${ema3[1]}）`);
  assert(near(ema3[2], 2.25), `EMA：第 3 个 = 0.5*3+0.5*1.5 = 2.25（实际 ${ema3[2]}）`);
  assert(near(ema3[3], 3.125), `EMA：第 4 个 = 0.5*4+0.5*2.25 = 3.125（实际 ${ema3[3]}）`);

  /* ---------------- MACD ---------------- */
  // 手算：close = [1,2,3]，参数 (2,3,2)
  const m = macdOf([1, 2, 3], 2, 3, 2);
  assert(near(m.dif[0], 0) && near(m.dea[0], 0) && near(m.hist[0], 0), 'MACD：第 1 根 DIF/DEA/HIST 均为 0');
  assert(near(m.dif[1], 1 / 6), `MACD：DIF[1] = EMA2-EMA3 = 5/3-3/2 = 1/6（实际 ${m.dif[1]}）`);
  assert(near(m.dea[1], 1 / 9), `MACD：DEA[1] = SMA2(DIF) = 1/9（实际 ${m.dea[1]}）`);
  assert(near(m.hist[1], 1 / 9), `MACD：HIST[1] = 2*(1/6-1/9) = 1/9（实际 ${m.hist[1]}）`);
  assert(near(m.dif[2], 11 / 36), `MACD：DIF[2] = 23/9-9/4 = 11/36（实际 ${m.dif[2]}）`);
  assert(near(m.dea[2], 13 / 54), `MACD：DEA[2] = 13/54（实际 ${m.dea[2]}）`);
  assert(near(m.hist[2], 7 / 54), `MACD：HIST[2] = 2*(11/36-13/54) = 7/54（实际 ${m.hist[2]}）`);

  /* ---------------- BOLL ---------------- */
  const src20 = Array.from({ length: 20 }, (_, i) => i + 1);
  const boll = bollOf(src20, 20, 2);
  const sd = Math.sqrt(665 / 20); // 总体标准差
  assert(near(boll.mid[19], 10.5), `BOLL：中轨 = MA20 = 10.5（实际 ${boll.mid[19]}）`);
  assert(near(boll.upper[19], 10.5 + 2 * sd, 1e-9), `BOLL：上轨 = 中轨 + 2*总体标准差（实际 ${boll.upper[19]}）`);
  assert(near(boll.lower[19], 10.5 - 2 * sd, 1e-9), `BOLL：下轨 = 中轨 - 2*总体标准差（实际 ${boll.lower[19]}）`);
  assert(boll.mid[18] === null, 'BOLL：不足周期处为 null');

  /* ---------------- ATR ---------------- */
  const atrBars = makeBars([
    [9, 10, 8, 9],
    [11.5, 12, 11, 11.5],
    [12.5, 13, 12, 12.5],
    [10.5, 12, 10, 10.5],
  ]);
  const tr = trueRange(atrBars);
  assert(near(tr[0], 2), `ATR：TR[0] = H-L = 2（实际 ${tr[0]}）`);
  assert(near(tr[1], 3), `ATR：TR[1] = max(1, |12-9|, |11-9|) = 3（实际 ${tr[1]}）`);
  assert(near(tr[2], 1.5), `ATR：TR[2] = 1.5（实际 ${tr[2]}）`);
  assert(near(tr[3], 2.5), `ATR：TR[3] = 2.5（实际 ${tr[3]}）`);
  const atr = atrOf(atrBars, 3);
  assert(atr[1] === null, 'ATR：不足周期处为 null');
  assert(near(atr[2], 6.5 / 3), `ATR：ATR[2] = (2+3+1.5)/3 = 2.1667（实际 ${atr[2]}）`);
  assert(near(atr[3], (6.5 / 3 * 2 + 2.5) / 3), `ATR：ATR[3] = Wilder 平滑 = 2.2778（实际 ${atr[3]}）`);
  const ws = wilderSmooth([1, 2, 3], 3);
  assert(near(ws[2], 2), `Wilder：首个值 = 前 n 个均值（实际 ${ws[2]}）`);

  /* ---------------- RSI ---------------- */
  const rsi = rsiOf([1, 2, 3, 4, 5, 4, 3, 2, 1], 3);
  assert(rsi[2] === null, 'RSI：不足周期处为 null');
  assert(near(rsi[3], 100), `RSI：RSI[3] = 100（连续上涨，实际 ${rsi[3]}）`);
  assert(near(rsi[5], 200 / 3, 1e-6), `RSI：RSI[5] = 66.6667（实际 ${rsi[5]}）`);
  assert(near(rsi[6], 400 / 9, 1e-6), `RSI：RSI[6] = 44.4444（实际 ${rsi[6]}）`);
  assert(near(rsi[7], 800 / 27, 1e-6), `RSI：RSI[7] = 29.6296（实际 ${rsi[7]}）`);
  assert(near(rsi[8], 1600 / 81, 1e-6), `RSI：RSI[8] = 19.7531（实际 ${rsi[8]}）`);

  /* ---------------- KDJ ---------------- */
  const kdjBars = makeBars(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1.5, i + 0.5, i + 1]));
  const kdj = kdjOf(kdjBars, 9, 3, 3);
  assert(kdj.k[7] === null, 'KDJ：不足周期处为 null');
  // 手算：第 9 根 RSV = (9-0.5)/(9.5-0.5)*100 = 94.4444；K = (2*50+RSV)/3；D = (2*50+K)/3；J = 3K-2D
  const rsv = (9 - 0.5) / (9.5 - 0.5) * 100;
  const kExp = (2 * 50 + rsv) / 3;
  const dExp = (2 * 50 + kExp) / 3;
  assert(near(kdj.k[8], kExp, 1e-6), `KDJ：K = (2*50+RSV)/3 = ${kExp.toFixed(4)}（实际 ${kdj.k[8]}）`);
  assert(near(kdj.d[8], dExp, 1e-6), `KDJ：D = (2*50+K)/3 = ${dExp.toFixed(4)}（实际 ${kdj.d[8]}）`);
  assert(near(kdj.j[8], 3 * kExp - 2 * dExp, 1e-6), `KDJ：J = 3K-2D（实际 ${kdj.j[8]}）`);

  /* ---------------- VOL ---------------- */
  const volBars = makeBars([
    [1, 1, 1, 1, 100],
    [1, 1, 1, 1, 200],
    [1, 1, 1, 1, 300],
    [1, 1, 1, 1, 400],
    [1, 1, 1, 1, 500],
    [1, 1, 1, 1, 600],
  ]);
  const volRes = computeIndicator('vol', volBars, { fast: 5, slow: 10 });
  assert(near(volRes.values[0][4], 500), 'VOL：第 1 行为成交量');
  assert(near(volRes.values[1][4], 300), `VOL：MA5 = (100+200+300+400+500)/5 = 300（实际 ${volRes.values[1][4]}）`);
  assert(volRes.values[2][5] === null, 'VOL：MA10 不足周期处为 null');

  /* ---------------- SuperTrend ---------------- */
  const trendBars: Bar[] = [];
  for (let i = 0; i < 40; i++) {
    const base = 100 + i * 0.5;
    trendBars.push({
      t: 1700000000000 + i * 86400000,
      open: base, high: base + 0.4, low: base - 0.4, close: base + 0.2,
      volume: 1000, amount: 0, pct: 0, turnover: 0,
    });
  }
  const st = superTrend(trendBars, 10, 3);
  assert(st.upper[8] === null, 'SuperTrend：不足 ATR 周期处为 null');
  const stVals = st.direction.filter((d): d is number => d !== null);
  assert(stVals.every((d) => d === 1 || d === -1), 'SuperTrend：方向取值仅为 ±1');
  assert(stVals.length > 0 && stVals[stVals.length - 1] === 1, 'SuperTrend：单边上涨中方向为多头');
  assert(
    st.upper.every((u, i) => u === null || st.lower[i] === null || (u as number) >= (st.lower[i] as number)),
    'SuperTrend：上轨恒不小于下轨',
  );

  /* ---------------- 聪明钱 ---------------- */
  const smBars: Bar[] = [];
  for (let i = 0; i < 30; i++) {
    const up = i % 2 === 0;
    smBars.push({
      t: 1700000000000 + i * 86400000,
      open: 100, high: up ? 103 : 101, low: up ? 99 : 97, close: up ? 102 : 98,
      volume: 1000 + i * 100, amount: 0, pct: 0, turnover: 0,
    });
  }
  const sm = smartMoney(smBars, 5);
  assert(sm.direction[0] === 1 && sm.direction[1] === -1, '聪明钱：方向按 K 线涨跌给出 ±1');
  const flowSum = sm.flow.reduce((a, c) => a + c, 0);
  assert(near(sm.cumulative[sm.cumulative.length - 1], flowSum, 1e-9), '聪明钱：累计值 = 单根净流入之和');
  assert(sm.flow[0] > 0 && sm.flow[1] < 0, '聪明钱：上涨日净流入为正、下跌日为负');

  /* ---------------- 分布类 ---------------- */
  const distBars = makeBars([
    [10, 11, 9, 10, 1000],
    [11, 13, 10, 12, 2000],
    [12, 12, 11, 11, 1500],
  ]);
  const vpS = vpSingle(distBars, 20);
  const sumVp = vpS.reduce((acc, row) => acc + row.reduce((a, c) => a + c, 0), 0);
  const totalVol = distBars.reduce((a, b) => a + b.volume, 0);
  assert(near(sumVp, totalVol, 1e-6), `成交量分布（单根K）：各桶之和等于总成交量（${sumVp} vs ${totalVol}）`);
  assert(vpS.length === 20 && vpS[0].length === distBars.length, '成交量分布（单根K）：20 行且与 K 线等长');

  const vpR = vpRange(distBars, 24);
  assert(near(vpR.histogram.reduce((a, c) => a + c, 0), totalVol, 1e-6), '成交量分布（区间）：直方图之和等于总成交量');
  assert(vpR.poc >= vpR.bucketLow && vpR.poc <= vpR.bucketHigh, '成交量分布（区间）：POC 落在区间价格范围内');
  assert(vpR.avgAmplitude > 0 && vpR.maxAmplitude >= vpR.avgAmplitude, '成交量分布（区间）：平均/最大振幅合法');

  const pdR = pdRange(distBars, 24);
  assert(pdR.histogram.reduce((a, c) => a + c, 0) === distBars.length, '价格分布：直方图计数之和等于 K 线根数');
  const adR = adRange(distBars, 24);
  assert(adR.histogram.reduce((a, c) => a + c, 0) === distBars.length, '振幅分布：直方图计数之和等于 K 线根数');

  /* ---------------- registry ---------------- */
  assert(INDICATORS.length === 20, `指标目录：收录 ${INDICATORS.length} 个指标（应为 20）`);
  assert(INDICATORS.every((s) => !!s.name && !!s.pane && !!s.draw), '指标目录：每项均含名称/窗格/绘制方式');
  assert(indicatorSpec('ma').id === 'ma', '指标目录：indicatorSpec 可按 id 取回');
  assert(Object.keys(DEFAULT_PARAMS).length === 20, '指标目录：DEFAULT_PARAMS 覆盖全部指标');

  let threw = false;
  try {
    computeIndicator('not_exist' as unknown as Parameters<typeof computeIndicator>[0], distBars);
  } catch (e) {
    threw = (e as Error).message.includes('未知指标');
  }
  assert(threw, '统一入口：未知指标抛出明确错误');

  const shortRes = computeIndicator('rsi', distBars.slice(0, 3));
  assert(shortRes.values.length === 1 && shortRes.values[0].every((v) => v === null), '统一入口：数据不足返回 null 填充而非崩溃');
  const shortBoll = computeIndicator('boll', distBars.slice(0, 3));
  assert(shortBoll.values[0].every((v) => v === null), '统一入口：BOLL 数据不足返回 null 填充');

  const all = computeAll(['ma', 'macd', 'vol'], distBars);
  assert(all.length === 3 && all[0].id === 'ma' && all[1].id === 'macd' && all[2].id === 'vol', '统一入口：computeAll 批量返回结果');
  assert(all.every((r) => r.values.every((row) => row.length === distBars.length)), '统一入口：结果行与 K 线等长');

  // 缠论系指标（依赖 src/chan 引擎）
  const chanBars: Bar[] = [];
  for (let i = 0; i < 120; i++) {
    const wave = Math.sin(((i % 12) / 12) * Math.PI * 2);
    const mid = 100 + wave * 3 + i * 0.02;
    chanBars.push({
      t: 1700000000000 + i * 86400000,
      open: mid - wave * 0.3, high: mid + 0.3, low: mid - wave * 0.3 - 0.1, close: mid + wave * 0.2,
      volume: 100000, amount: 0, pct: 0, turnover: 0,
    });
  }
  const chanRes = computeIndicator('chan_bi', chanBars);
  assert(chanRes.values.length === 2 && chanRes.values[0].length === chanBars.length, '缠论指标：chan_bi 返回两条与 K 线等长的线');
  assert(Array.isArray((chanRes.meta as { bis?: unknown[] }).bis), '缠论指标：meta 中带笔的起止索引');
  const tunnelRes = computeIndicator('tunnel', chanBars);
  assert(tunnelRes.values.length === 3 && tunnelRes.values[0].length === chanBars.length, '多空隧道指标：返回上下轨与方向');

  return { ok, details };
}
