/**
 * 缠论 · 分型
 * ------------------------------------------------------------------
 * 分型定义（在合并 K 序列上）：
 *  - 顶分型：h[i] > h[i-1] && h[i] > h[i-2] && h[i] >= h[i+1] && h[i] >= h[i+2]
 *  - 底分型：l[i] < l[i-1] && l[i] < l[i-2] && l[i] <= l[i+1] && l[i] <= l[i+2]
 *
 * 有效性规则：
 *  1. 顶底必须交替（top / bottom / top ...）；
 *  2. 同向分型连续出现时取**更极端者替换**（顶取更高、底取更低）；
 *     替换只作用于序列末尾（尚未被后续反向分型锁定的那一个），
 *     因此已锁定的分型不会被后续行情回改 —— 这是无未来函数的基础。
 *
 * 确认时刻（confirmedAt）：
 *  - 分型中心 i 需要用到合并 K 的 i+2，故该分型在 merged[i+2] 被**固化**的那一刻才成立，
 *    confirmedAt 即 merged[i+2] 的固化位置（原始 K 线索引）。
 *  - firstSeenAt：分型在序列中「占位」的时刻。替换发生时占位不变，
 *    笔的确认时刻以占位时刻为准，保证任意截断下已确认笔完全一致。
 */

import type { MergedBar } from './merge';

export interface Fenxing {
  /** 在合并 K 序列中的序号 */
  index: number;
  /** 分型价格（顶取 high、底取 low） */
  price: number;
  type: 'top' | 'bottom';
  /** 该分型成立的原始 K 线索引 */
  confirmedAt: number;
  /** 分型极值所在的原始 K 线索引 */
  rawIndex?: number;
  /** 该分型在序列中占位的原始 K 线索引（被替换时保持不变） */
  firstSeenAt?: number;
}

/**
 * 顶底分型识别
 * @param merged 已固化的合并 K 序列
 */
export function findFenxing(merged: MergedBar[]): Fenxing[] {
  const out: Fenxing[] = [];
  /** 每个分型在序列中占位的时刻 */
  const seen: number[] = [];

  for (let i = 2; i + 2 < merged.length; i++) {
    const isTop =
      merged[i].high > merged[i - 1].high &&
      merged[i].high > merged[i - 2].high &&
      merged[i].high >= merged[i + 1].high &&
      merged[i].high >= merged[i + 2].high;
    const isBottom =
      merged[i].low < merged[i - 1].low &&
      merged[i].low < merged[i - 2].low &&
      merged[i].low <= merged[i + 1].low &&
      merged[i].low <= merged[i + 2].low;

    if (!isTop && !isBottom) continue;

    let type: 'top' | 'bottom';
    if (isTop && isBottom) {
      // 外包 K 线同时满足顶底条件：按合并方向判定，方向未知时与前一分型取反（保证交替）
      if (merged[i].dir === 'up') type = 'top';
      else if (merged[i].dir === 'down') type = 'bottom';
      else type = out.length && out[out.length - 1].type === 'top' ? 'bottom' : 'top';
    } else {
      type = isTop ? 'top' : 'bottom';
    }

    const rawIndex =
      type === 'top'
        ? merged[i].highIndex ?? merged[i].startIndex ?? i
        : merged[i].lowIndex ?? merged[i].startIndex ?? i;
    const price = type === 'top' ? merged[i].high : merged[i].low;
    const confirmedAt = merged[i + 2].emitIndex ?? merged[i + 2].startIndex ?? i;

    const fx: Fenxing = { index: i, price, type, confirmedAt, rawIndex };

    if (out.length === 0) {
      out.push(fx);
      seen.push(confirmedAt);
      continue;
    }

    const prev = out[out.length - 1];
    if (fx.type === prev.type) {
      // 同向分型：取更极端者替换（仅当与前一个反向分型的间隔仍满足时）
      const anchor = out.length >= 2 ? out[out.length - 2] : null;
      const gapOk = anchor ? fx.index - anchor.index >= 4 : true;
      const moreExtreme = fx.type === 'top' ? fx.price > prev.price : fx.price < prev.price;
      if (moreExtreme && gapOk) {
        // 替换：占位时刻保持不变（firstSeenAt 继承），confirmedAt 为本次分型的成立时刻
        fx.firstSeenAt = seen[out.length - 1];
        out[out.length - 1] = fx;
      }
      // 否则保留原分型（忽略本次同向分型）
    } else {
      // 反向分型：需满足间隔约束（至少 4 根合并 K）
      if (fx.index - prev.index >= 4) {
        out.push(fx);
        seen.push(confirmedAt);
      }
      // 间隔不足则忽略，等待更远的反向分型
    }
  }

  // 补齐 firstSeenAt（未被替换过的分型，占位时刻 = 成立时刻）
  for (let k = 0; k < out.length; k++) {
    if (out[k].firstSeenAt === undefined) out[k].firstSeenAt = seen[k];
  }
  return out;
}
