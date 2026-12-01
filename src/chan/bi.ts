/**
 * 缠论 · 笔
 * ------------------------------------------------------------------
 * 规则：
 *  - 笔连接相邻的**有效顶底分型**（顶底交替）；
 *  - 新分型与前分型至少间隔 4 根合并 K 线（i - prev.i >= 4）；
 *  - 中间不得出现破坏性极值（上涨笔途中不能出现比终点更高的价、比比起点更低的价；下跌笔反之）；
 *  - 同向延续取更极端者替换（在分型层处理，见 fenxing.ts），已确认的笔不会被回改。
 *
 * 无未来函数（关键设计）：
 *  - 笔 (A → B) 只有在 B 之后的**下一个分型位置被占位**时才最终成立：
 *    在此之前 B 仍有可能被「更极端的同向分型」替换，一旦锁定则永不改变。
 *  - 因此 buildBis 只输出**已确认的笔**（confirmedAt = 锁定时刻的原始 K 线索引）。
 *  - 任意截断长度下，已确认的笔数组与完整计算的对应部分完全一致。
 */

import type { Bar } from '../core/types';
import type { Fenxing } from './fenxing';
import { mergeBars } from './merge';

export interface Bi {
  /** 起点对应的原始 K 线索引 */
  startIndex: number;
  /** 终点对应的原始 K 线索引 */
  endIndex: number;
  /** 起点价格 */
  startPrice: number;
  /** 终点价格 */
  endPrice: number;
  type: 'up' | 'down';
  /** 该笔被确认（锁定）的原始 K 线索引 */
  confirmedAt: number;
}

/**
 * 由分型构建笔
 * @param fenxing 有效分型序列（顶底交替）
 * @param bars 原始 K 线（用于破坏性极值校验）
 */
export function buildBis(fenxing: Fenxing[], bars: Bar[]): Bi[] {
  const out: Bi[] = [];
  if (fenxing.length < 2) return out;

  // 破坏性极值校验需要合并 K 序列（分型序号即合并序列序号）
  const merged = mergeBars(bars);

  const rawOf = (fx: Fenxing): number => fx.rawIndex ?? fx.index;
  const priceOf = (fx: Fenxing): number => fx.price;

  /** 中间是否存在破坏性极值 */
  const extremeOk = (a: Fenxing, b: Fenxing): boolean => {
    for (let k = a.index + 1; k < b.index; k++) {
      const m = merged[k];
      if (!m) continue;
      if (b.type === 'top') {
        // 上涨笔：终点为顶、起点为底
        if (m.high > priceOf(b)) return false;
        if (m.low < priceOf(a)) return false;
      } else {
        // 下跌笔：终点为底、起点为顶
        if (m.low < priceOf(b)) return false;
        if (m.high > priceOf(a)) return false;
      }
    }
    return true;
  };

  let i = 0;
  // 循环条件保证 fenxing[i+2] 存在，即「下一笔的锁定分型」已经占位：
  // 此时 fenxing[i+1] 已被锁定（不会再被更极端的同向分型替换），
  // 因此下面的间隔 / 极值判定是最终结论，不会因后续行情而回改。
  while (i + 2 < fenxing.length) {
    const a = fenxing[i];
    const b = fenxing[i + 1];
    const lock = fenxing[i + 2];

    // 间隔约束：至少 4 根合并 K 线
    if (b.index - a.index < 4) { i += 1; continue; }
    // 破坏性极值约束
    if (!extremeOk(a, b)) { i += 1; continue; }

    const type: 'up' | 'down' = b.type === 'top' ? 'up' : 'down';
    out.push({
      startIndex: rawOf(a),
      endIndex: rawOf(b),
      startPrice: priceOf(a),
      endPrice: priceOf(b),
      type,
      // 确认时刻 = 锁定该笔的分型位置被占位的时刻
      confirmedAt: lock.firstSeenAt ?? lock.confirmedAt,
    });
    // 相邻两笔共享转折分型：下一笔从 b 开始
    i += 1;
  }
  return out;
}
