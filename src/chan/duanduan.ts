/**
 * 缠论 · 线段
 * ------------------------------------------------------------------
 * 依缠中说禅（第七十一课《线段的划分》）由笔生成**特征序列**，再由特征序列分型划分线段：
 *  - 向上线段的特征序列由**向下笔**构成；向下线段由**向上笔**构成；
 *  - 特征序列出现顶分型（向上线段）/ 底分型（向下线段）时，该线段结束，
 *    线段终点 = 分型中心元素所对应的极值点；
 *  - 缺口处理：若分型的第一、第三元素之间存在缺口（向上线段为 high(e1) < low(e3)，
 *    向下线段为 low(e1) > high(e3)），则必须等特征序列随后出现**反向分型**
 *    才能确认线段结束 —— 与原版「按特征序列有无缺口分情况处理」一致。
 *
 * 无未来函数：
 *  - 线段一旦成立（所需的特征序列元素全部确认）即固定，不再回改；
 *  - confirmedAt = 参与确认的最后一笔的确认时刻（原始 K 线索引），
 *    即「这段线段是在哪根 K 线上当下确认的」。
 */

import type { Bar } from '../core/types';
import type { Bi } from './bi';

export interface Duanduan {
  /** 起点原始 K 线索引 */
  startIndex: number;
  /** 终点原始 K 线索引 */
  endIndex: number;
  /** 起点价格 */
  startPrice: number;
  /** 终点价格 */
  endPrice: number;
  /** 是否向上线段 */
  up: boolean;
  /** 确认时刻（原始 K 线索引） */
  confirmedAt: number;
}

const highOf = (b: Bi): number => Math.max(b.startPrice, b.endPrice);
const lowOf = (b: Bi): number => Math.min(b.startPrice, b.endPrice);

/**
 * 由笔构建线段
 * @param bis 已确认的笔序列
 * @param bars 原始 K 线（保留参数以便后续扩展，当前仅用于边界校验）
 */
export function buildDuanduans(bis: Bi[], bars: Bar[]): Duanduan[] {
  const out: Duanduan[] = [];
  void bars;
  if (bis.length < 3) return out;

  let biStart = 0;
  while (biStart < bis.length) {
    const up = bis[biStart].type === 'up';

    // 特征序列元素：与线段方向相反的笔
    const elems: number[] = [];
    for (let i = biStart + 1; i < bis.length; i++) {
      if ((bis[i].type === 'down') === up) elems.push(i);
    }

    // 寻找第一个特征序列分型
    let center = -1;
    for (let k = 1; k + 1 < elems.length; k++) {
      const e1 = elems[k - 1], e2 = elems[k], e3 = elems[k + 1];
      const isTop = highOf(bis[e2]) > highOf(bis[e1]) && highOf(bis[e2]) > highOf(bis[e3]);
      const isBottom = lowOf(bis[e2]) < lowOf(bis[e1]) && lowOf(bis[e2]) < lowOf(bis[e3]);
      if (up ? isTop : isBottom) { center = k; break; }
    }
    if (center < 0) break; // 特征序列尚未形成分型 → 线段未终结

    const e1 = elems[center - 1], e2 = elems[center], e3 = elems[center + 1];
    let confirmAt = Math.max(bis[e1].confirmedAt, bis[e2].confirmedAt, bis[e3].confirmedAt);

    // 缺口判断
    const gap = up ? highOf(bis[e1]) < lowOf(bis[e3]) : lowOf(bis[e1]) > highOf(bis[e3]);
    if (gap) {
      // 有缺口：需要特征序列随后出现反向分型才能确认
      let gapCenter = -1;
      for (let k = center + 1; k + 1 < elems.length; k++) {
        const f1 = elems[k - 1], f2 = elems[k], f3 = elems[k + 1];
        const isTop = highOf(bis[f2]) > highOf(bis[f1]) && highOf(bis[f2]) > highOf(bis[f3]);
        const isBottom = lowOf(bis[f2]) < lowOf(bis[f1]) && lowOf(bis[f2]) < lowOf(bis[f3]);
        if (up ? isBottom : isTop) { gapCenter = k; break; }
      }
      if (gapCenter < 0) break; // 缺口未被反向分型确认 → 线段尚未终结
      confirmAt = Math.max(confirmAt, bis[elems[gapCenter - 1]].confirmedAt, bis[elems[gapCenter]].confirmedAt, bis[elems[gapCenter + 1]].confirmedAt);
    }

    const start = bis[biStart];
    const end = up ? { index: bis[e2].startIndex, price: bis[e2].startPrice } : { index: bis[e2].endIndex, price: bis[e2].endPrice };

    out.push({
      startIndex: start.startIndex,
      endIndex: end.index,
      startPrice: start.startPrice,
      endPrice: end.price,
      up,
      confirmedAt: confirmAt,
    });

    // 下一段从中心元素那一笔开始（中心元素的起点即本段终点）
    biStart = e2;
    if (biStart >= bis.length) break;
  }
  return out;
}
