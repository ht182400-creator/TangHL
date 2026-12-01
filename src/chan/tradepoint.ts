/**
 * 缠论 · 买卖点
 * ------------------------------------------------------------------
 * 基于中枢与笔段判定 1 / 2 / 3 类买卖点：
 *  - 第一类买点 B1：向下走势的背驰点（跌破中枢下沿 ZD 且力度小于前一向上笔的力度）
 *  - 第一类卖点 S1：向上走势的背驰点（突破中枢上沿 ZG 且力度小于前一向下笔的力度）
 *  - 第二类买点 B2：B1 之后的次级别回调不创新低 → 在回调低点
 *  - 第二类卖点 S2：S1 之后的次级别反弹不创新高 → 在反弹高点
 *  - 第三类买点 B3：向上离开中枢后，次级别回调不跌破 ZG → 在回调低点
 *  - 第三类卖点 S3：向下离开中枢后，次级别反弹不升破 ZD → 在反弹高点
 *
 * 背驰判定：此处不依赖 MACD，而以「离开中枢那一笔的幅度」与
 * 「进入中枢前同向一笔的幅度」比较，力度衰减超过阈值即视为背驰。
 */

import type { Bar } from '../core/types';
import type { Bi } from './bi';
import type { Duanduan } from './duanduan';
import type { Zhongshu } from './zhongshu';

export interface TradePoint {
  /** 买卖点所在原始 K 线索引 */
  index: number;
  type: 'B1' | 'B2' | 'B3' | 'S1' | 'S2' | 'S3';
  /** 买卖点价格 */
  price: number;
  /** 确认时刻（原始 K 线索引） */
  confirmedAt: number;
}

/** 背驰判定阈值：离开笔力度 / 前一同向笔力度 小于该值即视为背驰 */
const DIVERGENCE_RATIO = 0.9;

export function findTradePoints(
  zhongshus: Zhongshu[],
  bis: Bi[],
  duanduans: Duanduan[],
  bars: Bar[],
): TradePoint[] {
  const out: TradePoint[] = [];
  void duanduans;
  void bars;
  if (!zhongshus.length || !bis.length) return out;

  for (const zs of zhongshus) {
    // 定位中枢覆盖的笔区间
    let firstBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex >= zs.startIndex) { firstBi = i; break; }
    }
    let lastBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex <= zs.endIndex) lastBi = i;
    }
    if (firstBi < 0 || lastBi < firstBi) continue;

    // 离开中枢的那一笔
    let exitIdx = -1;
    let exitUp = false;
    for (let i = lastBi + 1; i < bis.length; i++) {
      const b = bis[i];
      if (b.type === 'up' && b.endPrice > zs.zg) { exitIdx = i; exitUp = true; break; }
      if (b.type === 'down' && b.endPrice < zs.zd) { exitIdx = i; exitUp = false; break; }
    }
    if (exitIdx < 0) continue;

    const exit = bis[exitIdx];
    const exitAmp = Math.abs(exit.endPrice - exit.startPrice);

    // 背驰比较对象：中枢区间内最后一笔同向笔（即「进入中枢」的那一笔）
    let prevSame: Bi | null = null;
    for (let i = Math.min(lastBi, bis.length - 1); i >= 0; i--) {
      if (bis[i].type === exit.type) { prevSame = bis[i]; break; }
    }
    const prevAmp = prevSame ? Math.abs(prevSame.endPrice - prevSame.startPrice) : 0;
    const divergence = prevAmp > 0 && exitAmp < prevAmp * DIVERGENCE_RATIO;

    if (exitUp) {
      // ===== 向上离开中枢 =====
      let s1Price: number | null = null;
      if (divergence) {
        s1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: 'S1', price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const pull = bis[exitIdx + 1];   // 次级别回调
      if (pull) {
        if (pull.endPrice > zs.zg) {
          // 回调不跌破 ZG → 第三类买点
          out.push({ index: pull.endIndex, type: 'B3', price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
        const rebound = bis[exitIdx + 2]; // 次级别反弹
        if (rebound && s1Price !== null && rebound.endPrice < s1Price) {
          // 反弹不创新高 → 第二类卖点
          out.push({ index: rebound.endIndex, type: 'S2', price: rebound.endPrice, confirmedAt: rebound.confirmedAt });
        }
      }
    } else {
      // ===== 向下离开中枢 =====
      let b1Price: number | null = null;
      if (divergence) {
        b1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: 'B1', price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const rally = bis[exitIdx + 1];  // 次级别反弹
      if (rally) {
        if (rally.endPrice < zs.zd) {
          // 反弹不升破 ZD → 第三类卖点
          out.push({ index: rally.endIndex, type: 'S3', price: rally.endPrice, confirmedAt: rally.confirmedAt });
        }
        const pull = bis[exitIdx + 2]; // 次级别回调
        if (pull && b1Price !== null && pull.endPrice > b1Price) {
          // 回调不创新低 → 第二类买点
          out.push({ index: pull.endIndex, type: 'B2', price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
      }
    }
  }

  // 按时间排序（同一下标上多个点时保持 B1→B2→B3、S1→S2→S3 的稳定顺序）
  const order: Record<TradePoint['type'], number> = { B1: 0, B2: 1, B3: 2, S1: 0, S2: 1, S3: 2 };
  out.sort((a, b) => (a.index - b.index) || (order[a.type] - order[b.type]));
  return out;
}
