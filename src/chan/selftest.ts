/**
 * 缠论引擎 · 自测
 * ------------------------------------------------------------------
 * 使用合成 K 线（不依赖网络），覆盖：
 *  1. 包含合并：根数、方向、合并区间；
 *  2. 分型：顶底识别与交替约束；
 *  3. 笔：间隔、方向、价格一致性；
 *  4. **无未来函数**：截断到第 i 根再跑，已确认的笔/线段与完整序列前 i 根完全一致；
 *  5. 中枢：经典版与智能版均能给出中枢（或明确的数据不足结论）；
 *  6. 买卖点与多空隧道的结构合法性。
 */

import type { Bar } from '../core/types';
import type { MergedBar } from './merge';
import { mergeBars } from './merge';
import { findFenxing } from './fenxing';
import type { Bi } from './bi';
import { buildBis } from './bi';
import type { Zhongshu } from './zhongshu';
import { findTradePoints } from './tradepoint';
import { runChan } from './index';

/* ------------------------------------------------------------------ */
/* 合成数据                                                            */
/* ------------------------------------------------------------------ */

export function makeBar(t: number, open: number, high: number, low: number, close: number, volume = 1000): Bar {
  return { t, open, high, low, close, volume, amount: close * volume, pct: 0, turnover: 0 };
}

/** 合成锯齿走势：正弦波 + 缓慢上行漂移，可产生分型、笔、线段与中枢（各波段幅度不同，便于形成特征序列分型） */
export function synthBars(n: number, period = 12, amp = 3, drift = 0.03): Bar[] {
  const out: Bar[] = [];
  const t0 = Date.UTC(2024, 0, 1);
  for (let i = 0; i < n; i++) {
    const leg = Math.floor(i / period);
    const wave = Math.sin(((i % period) / period) * Math.PI * 2);
    const legAmp = amp * (1 + 0.28 * Math.sin(leg * 1.7));
    const mid = 100 + wave * legAmp + i * drift;
    const open = mid - wave * 0.35;
    const close = mid + wave * 0.25;
    const high = Math.max(open, close) + 0.3;
    const low = Math.min(open, close) - 0.3;
    out.push(makeBar(t0 + i * 86400000, open, high, low, close, 100000 + (i % 7) * 1000));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 断言工具                                                            */
/* ------------------------------------------------------------------ */

const EPS = 1e-6;

function sameBi(a: ReturnType<typeof buildBis>[number], b: ReturnType<typeof buildBis>[number]): boolean {
  return (
    a.startIndex === b.startIndex &&
    a.endIndex === b.endIndex &&
    Math.abs(a.startPrice - b.startPrice) < EPS &&
    Math.abs(a.endPrice - b.endPrice) < EPS &&
    a.type === b.type &&
    a.confirmedAt === b.confirmedAt
  );
}

export function runChanSelfTest(): { ok: boolean; details: string[] } {
  const details: string[] = [];
  let ok = true;
  const assert = (cond: boolean, msg: string): void => {
    details.push(`${cond ? 'PASS' : 'FAIL'} · ${msg}`);
    if (!cond) ok = false;
  };

  /* ---------------- 1. 包含合并 ---------------- */
  const mergeBarsInput: Bar[] = [
    makeBar(1, 9, 10, 8, 9),   // bar0
    makeBar(2, 9.5, 10, 9, 9.8), // bar1 包含 bar0 → 向上合并
    makeBar(3, 10.5, 12, 11, 11.5), // bar2 不含 → 固化
    makeBar(4, 11.5, 13, 12, 12.5), // bar3 不含 → 固化
  ];
  const merged = mergeBars(mergeBarsInput);
  assert(merged.length === 2, `包含合并：合并后根数为 2（实际 ${merged.length}，末尾未固化 K 不输出）`);
  assert(Math.abs(merged[0].high - 10) < EPS && Math.abs(merged[0].low - 9) < EPS,
    `包含合并：向上取高高得 [9,10]（实际 [${merged[0]?.low},${merged[0]?.high}]）`);
  assert(merged[0].dir === 'up', `包含合并：合并方向为 up（实际 ${merged[0]?.dir}）`);
  assert(merged[0].startIndex === 0 && merged[0].endIndex === 1,
    `包含合并：保留原始索引区间 [0,1]（实际 [${merged[0]?.startIndex},${merged[0]?.endIndex}]）`);
  assert(merged[1].startIndex === 2 && merged[1].endIndex === 2,
    `包含合并：第二根合并 K 对应原始索引 2（实际 ${merged[1]?.startIndex}）`);

  // 向下合并（低低）
  const downMerge = mergeBars([
    makeBar(1, 9, 10, 8, 9),
    makeBar(2, 8.5, 10, 7, 7.5), // 包含 bar0 → 向下合并
    makeBar(3, 7, 8, 6, 7.5),
  ]);
  assert(downMerge.length === 1 && Math.abs(downMerge[0].high - 10) < EPS && Math.abs(downMerge[0].low - 7) < EPS,
    `包含合并：向下取低低得 [7,10]（实际 [${downMerge[0]?.low},${downMerge[0]?.high}]）`);

  /* ---------------- 2. 分型 ---------------- */
  const fakeMerged: MergedBar[] = [
    { index: 0, high: 10, low: 8, time: 1, dir: 'up', emitIndex: 101 },
    { index: 1, high: 12, low: 10, time: 2, dir: 'up', emitIndex: 102 },
    { index: 2, high: 14, low: 12, time: 3, dir: 'up', emitIndex: 103 },
    { index: 3, high: 13, low: 11, time: 4, dir: 'down', emitIndex: 104 },
    { index: 4, high: 11, low: 9, time: 5, dir: 'down', emitIndex: 105 },
    { index: 5, high: 9, low: 8, time: 6, dir: 'down', emitIndex: 106 },
    { index: 6, high: 8, low: 6, time: 7, dir: 'down', emitIndex: 107 },
    { index: 7, high: 10, low: 8, time: 8, dir: 'up', emitIndex: 108 },
    { index: 8, high: 12, low: 10, time: 9, dir: 'up', emitIndex: 109 },
  ];
  const fxs = findFenxing(fakeMerged);
  assert(fxs.length === 2, `分型：识别出顶底各 1 个（实际 ${fxs.length}）`);
  assert(fxs[0]?.type === 'top' && Math.abs((fxs[0]?.price ?? 0) - 14) < EPS,
    `分型：顶分型价格 14（实际 ${fxs[0]?.type}/${fxs[0]?.price}）`);
  assert(fxs[1]?.type === 'bottom' && Math.abs((fxs[1]?.price ?? 0) - 6) < EPS,
    `分型：底分型价格 6（实际 ${fxs[1]?.type}/${fxs[1]?.price}）`);
  assert(fxs[0]?.confirmedAt === 105, `分型：确认时刻取 merged[i+2] 的固化位置（实际 ${fxs[0]?.confirmedAt}）`);

  // 间隔不足的反向分型必须被忽略
  const tooClose = findFenxing(fakeMerged.slice(0, 8));
  assert(tooClose.length === 1, `分型：间隔不足的反向分型被忽略（实际保留 ${tooClose.length} 个）`);

  /* ---------------- 3. 笔 / 线段 / 中枢 ---------------- */
  const bars = synthBars(240);
  const full = runChan(bars);

  assert(full.bis.length >= 2, `笔：合成数据上识别出 ${full.bis.length} 笔`);
  let biShapeOk = true;
  for (let i = 0; i < full.bis.length; i++) {
    const b = full.bis[i];
    if (b.startIndex >= b.endIndex) biShapeOk = false;
    if (b.type === 'up' && !(b.endPrice > b.startPrice)) biShapeOk = false;
    if (b.type === 'down' && !(b.endPrice < b.startPrice)) biShapeOk = false;
    if (i > 0) {
      const prev = full.bis[i - 1];
      if (prev.type === b.type) biShapeOk = false;
      // 相邻两笔共享转折分型：后一笔起点 = 前一笔终点
      if (b.startIndex !== prev.endIndex) biShapeOk = false;
      if (Math.abs(b.startPrice - prev.endPrice) > EPS) biShapeOk = false;
    }
  }
  assert(biShapeOk, '笔：方向交替、起止价格与端点索引自洽');

  assert(full.duanduans.length >= 1, `线段：合成数据上识别出 ${full.duanduans.length} 段`);
  assert(full.zhongshus.length >= 1, `中枢（经典版）：产出 ${full.zhongshus.length} 个中枢`);
  const smart = runChan(bars, { zhongshuVersion: 'smart' });
  assert(smart.zhongshus.length >= 1, `中枢（智能版）：产出 ${smart.zhongshus.length} 个中枢`);
  const classicWidth = full.zhongshus.length ? full.zhongshus[0].zg - full.zhongshus[0].zd : Infinity;
  const smartWidth = smart.zhongshus.length ? smart.zhongshus[0].zg - smart.zhongshus[0].zd : Infinity;
  assert(smartWidth <= classicWidth + EPS,
    `中枢：智能版区间不宽于经典版（智能 ${smartWidth.toFixed(4)} vs 经典 ${classicWidth.toFixed(4)}）`);

  let zsShapeOk = true;
  for (const z of full.zhongshus) {
    if (!(z.zd < z.zg)) zsShapeOk = false;
    if (z.startIndex > z.endIndex) zsShapeOk = false;
    if (z.version !== 'classic') zsShapeOk = false;
  }
  assert(zsShapeOk, '中枢：满足 zd < zg 且区间索引有序（经典版）');
  let zsShapeOk2 = true;
  for (const z of smart.zhongshus) {
    if (!(z.zd < z.zg)) zsShapeOk2 = false;
    if (z.version !== 'smart') zsShapeOk2 = false;
  }
  assert(zsShapeOk2, '中枢：满足 zd < zg 且版本标记正确（智能版）');

  assert(full.tradePoints.every(p => p.index >= 0 && p.index < bars.length), '买卖点：索引均落在 K 线范围内');
  assert(full.tradePoints.every(p => ['B1', 'B2', 'B3', 'S1', 'S2', 'S3'].includes(p.type)), '买卖点：类型取值合法');
  assert(!!full.tunnel && full.tunnel.upper.length === bars.length
    && full.tunnel.lower.length === bars.length && full.tunnel.direction.length === bars.length,
    '多空隧道：上下轨与方向序列与 K 线等长');

  // 买卖点：手工构造场景（构造中枢与笔，验证 B3 / B1+B2 的判定）
  const zsForTp: Zhongshu = { startIndex: 0, endIndex: 30, zd: 104, zg: 108, level: 1, version: 'classic', confirmedAt: 32, endedAt: 32 };
  const upExitBis: Bi[] = [
    { startIndex: 0, endIndex: 10, startPrice: 100, endPrice: 110, type: 'up', confirmedAt: 12 },
    { startIndex: 10, endIndex: 20, startPrice: 110, endPrice: 104, type: 'down', confirmedAt: 22 },
    { startIndex: 20, endIndex: 30, startPrice: 104, endPrice: 108, type: 'up', confirmedAt: 32 },
    { startIndex: 30, endIndex: 40, startPrice: 108, endPrice: 105, type: 'down', confirmedAt: 42 },
    { startIndex: 40, endIndex: 50, startPrice: 105, endPrice: 120, type: 'up', confirmedAt: 52 },
    { startIndex: 50, endIndex: 60, startPrice: 120, endPrice: 115, type: 'down', confirmedAt: 62 },
  ];
  const b3Points = findTradePoints([zsForTp], upExitBis, [], []);
  assert(b3Points.some(p => p.type === 'B3' && p.index === 60 && Math.abs(p.price - 115) < EPS),
    `买卖点：向上离开中枢后回调不破 ZG → 产生 B3（实际 ${JSON.stringify(b3Points.map(p => p.type))}）`);

  const downExitBis: Bi[] = [
    { startIndex: 0, endIndex: 10, startPrice: 100, endPrice: 110, type: 'up', confirmedAt: 12 },
    { startIndex: 10, endIndex: 20, startPrice: 110, endPrice: 104, type: 'down', confirmedAt: 22 },
    { startIndex: 20, endIndex: 30, startPrice: 104, endPrice: 108, type: 'up', confirmedAt: 32 },
    { startIndex: 30, endIndex: 40, startPrice: 108, endPrice: 103.5, type: 'down', confirmedAt: 42 },
    { startIndex: 40, endIndex: 50, startPrice: 103.5, endPrice: 106, type: 'up', confirmedAt: 52 },
    { startIndex: 50, endIndex: 60, startPrice: 106, endPrice: 104.2, type: 'down', confirmedAt: 62 },
  ];
  const b12Points = findTradePoints([zsForTp], downExitBis, [], []);
  assert(b12Points.some(p => p.type === 'B1' && p.index === 40), '买卖点：下跌离开中枢且力度衰减 → 产生 B1');
  assert(b12Points.some(p => p.type === 'B2' && p.index === 60), '买卖点：B1 后回调不创新低 → 产生 B2');

  /* ---------------- 4. 无未来函数（关键） ---------------- */
  let biMismatch = 0;
  let ddMismatch = 0;
  let firstBad = '';
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1));
    const expectBis = full.bis.filter((b) => b.confirmedAt <= i);
    const expectDd = full.duanduans.filter((d) => d.confirmedAt <= i);
    if (prefix.bis.length !== expectBis.length || !prefix.bis.every((b, k) => sameBi(b, expectBis[k]))) {
      biMismatch++;
      if (!firstBad) firstBad = `笔在截断点 ${i} 不一致：截断 ${prefix.bis.length} 笔 vs 完整 ${expectBis.length} 笔`;
    }
    const ddSame = prefix.duanduans.length === expectDd.length && prefix.duanduans.every((d, k) =>
      d.startIndex === expectDd[k].startIndex && d.endIndex === expectDd[k].endIndex &&
      d.up === expectDd[k].up && d.confirmedAt === expectDd[k].confirmedAt);
    if (!ddSame) {
      ddMismatch++;
      if (!firstBad) firstBad = `线段在截断点 ${i} 不一致：截断 ${prefix.duanduans.length} 段 vs 完整 ${expectDd.length} 段`;
    }
  }
  assert(biMismatch === 0, `无未来函数一致性通过：已确认的笔在 ${bars.length - 30} 个截断点上与完整序列完全一致${firstBad ? '｜' + firstBad : ''}`);
  assert(ddMismatch === 0, `无未来函数一致性通过：已确认的线段在 ${bars.length - 30} 个截断点上与完整序列完全一致${firstBad ? '｜' + firstBad : ''}`);

  /* 中枢（经典版）同样不得回改：已成立的中枢区间与身份在任意截断点上保持不变 */
  let zsMismatch = 0;
  let zsFirstBad = '';
  const zsIdentity = (z: Zhongshu): string =>
    `${z.startIndex}|${z.zd.toFixed(6)}|${z.zg.toFixed(6)}|${z.level}|${z.version}|${z.confirmedAt}`;
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1));
    if (prefix.zhongshus.length > full.zhongshus.length) {
      zsMismatch++;
      if (!zsFirstBad) {
        zsFirstBad = `截断点 ${i} 的中枢数(${prefix.zhongshus.length})超过完整序列(${full.zhongshus.length})`;
      }
      continue;
    }
    for (let k = 0; k < prefix.zhongshus.length; k++) {
      const p = prefix.zhongshus[k];
      const f = full.zhongshus[k];
      if (zsIdentity(p) !== zsIdentity(f)) {
        zsMismatch++;
        if (!zsFirstBad) zsFirstBad = `中枢 #${k} 在截断点 ${i} 的区间/身份发生变化`;
        break;
      }
      // 已终结的中枢：右边界与终结时刻必须完全一致
      if (p.endedAt != null && (p.endedAt !== f.endedAt || p.endIndex !== f.endIndex)) {
        zsMismatch++;
        if (!zsFirstBad) zsFirstBad = `已终结中枢 #${k} 在截断点 ${i} 的右边界/终结时刻发生变化`;
        break;
      }
    }
  }
  assert(zsMismatch === 0,
    `无未来函数一致性通过：已成立的中枢在 ${bars.length - 30} 个截断点上区间与身份均不变${zsFirstBad ? '｜' + zsFirstBad : ''}`);

  /* 智能版中枢同样不得回改 */
  let zsSmartMismatch = 0;
  let zsSmartFirstBad = '';
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1), { zhongshuVersion: 'smart' });
    if (prefix.zhongshus.length > smart.zhongshus.length) {
      zsSmartMismatch++;
      if (!zsSmartFirstBad) {
        zsSmartFirstBad = `截断点 ${i} 的智能中枢数超过完整序列`;
      }
      continue;
    }
    for (let k = 0; k < prefix.zhongshus.length; k++) {
      if (zsIdentity(prefix.zhongshus[k]) !== zsIdentity(smart.zhongshus[k])) {
        zsSmartMismatch++;
        if (!zsSmartFirstBad) zsSmartFirstBad = `智能中枢 #${k} 在截断点 ${i} 的区间/身份发生变化`;
        break;
      }
    }
  }
  assert(zsSmartMismatch === 0,
    `无未来函数一致性通过：智能版中枢在 ${bars.length - 30} 个截断点上区间与身份均不变${zsSmartFirstBad ? '｜' + zsSmartFirstBad : ''}`);

  /* ---------------- 5. 数据不足时的健壮性 ---------------- */
  const tiny = runChan(bars.slice(0, 5));
  assert(Array.isArray(tiny.merged) && Array.isArray(tiny.bis) && Array.isArray(tiny.zhongshus),
    '数据不足：5 根 K 线也能安全返回（不抛异常）');
  const empty = runChan([]);
  assert(empty.bis.length === 0 && empty.merged.length === 0, '数据不足：空数组安全返回');

  return { ok, details };
}
