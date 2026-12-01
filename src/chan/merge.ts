/**
 * 缠论 · 包含处理（合并 K 线）
 * ------------------------------------------------------------------
 * 规则（缠中说禅标准）：
 *  - 相邻两根 K 线存在包含关系（前包后 或 后包前）时，合并为一根；
 *  - 向上处理取「高高」（high 取大、low 取大），向下处理取「低低」（high 取小、low 取小）；
 *  - 合并方向由该合并 K 与**前一根已固化合并 K** 的高低点关系确定；
 *    若为首根（无参照）或关系无法判定（'none'），用参与合并的两根原始 K 的关系兜底。
 *
 * 无未来函数（关键设计）：
 *  - 只有当后一根原始 K 与当前合并 K **不存在包含关系**时，当前合并 K 才被「固化」并输出；
 *  - 固化后其 high / low / dir 永不再变。
 *  因此：任意截断长度下 runChan 的输出序列恒为完整计算的**前缀**，
 *  后续新增的 K 线不会回改已固化的合并结果。
 *
 * 注意：末尾那根尚未固化（可能继续吸收后续 K 线）的合并 K **不输出**，
 * 以保证「合并序列 = 完整序列前缀」这一硬性质。
 */

import type { Bar } from '../core/types';

export interface MergedBar {
  /** 在合并序列中的序号（0 起） */
  index: number;
  /** 合并后最高价 */
  high: number;
  /** 合并后最低价 */
  low: number;
  /** 合并区间起始原始 K 线的时间戳 */
  time: number;
  /** 合并方向：相对前一根合并 K 的高低点关系 */
  dir: 'up' | 'down' | 'none';
  /** 原始 K 线区间起点（索引） */
  startIndex?: number;
  /** 原始 K 线区间终点（索引） */
  endIndex?: number;
  /** 最高价所在的原始 K 线索引 */
  highIndex?: number;
  /** 最低价所在的原始 K 线索引 */
  lowIndex?: number;
  /** 该合并 K 被固化时所处的原始 K 线索引（固化 = 之后永不再变） */
  emitIndex?: number;
}

/** 是否存在包含关系（双向） */
function hasContainment(a: { high: number; low: number }, b: { high: number; low: number }): boolean {
  const aContainsB = a.high >= b.high && a.low <= b.low;
  const bContainsA = b.high >= a.high && b.low <= a.low;
  return aContainsB || bContainsA;
}

/**
 * 包含处理：把原始 K 线合并成不含包含关系的合并 K 序列。
 * @param bars 原始 K 线
 * @returns 已固化的合并 K 序列（末根未固化 K 线不输出）
 */
export function mergeBars(bars: Bar[]): MergedBar[] {
  const out: MergedBar[] = [];
  let cur: MergedBar | null = null;

  const create = (i: number, b: Bar): MergedBar => {
    const prev = out.length ? out[out.length - 1] : null;
    let dir: MergedBar['dir'] = 'none';
    if (prev) {
      if (b.high > prev.high && b.low > prev.low) dir = 'up';
      else if (b.high < prev.high && b.low < prev.low) dir = 'down';
    }
    return {
      index: out.length,
      high: b.high,
      low: b.low,
      time: b.t,
      dir,
      startIndex: i,
      endIndex: i,
      highIndex: i,
      lowIndex: i,
    };
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!cur) {
      cur = create(i, b);
      continue;
    }
    if (hasContainment(cur, b)) {
      // 存在包含关系 → 合并进当前合并 K
      if (cur.dir === 'up') {
        // 向上处理：取高高
        if (b.high > cur.high) { cur.high = b.high; cur.highIndex = i; }
        if (b.low > cur.low) { cur.low = b.low; cur.lowIndex = i; }
      } else if (cur.dir === 'down') {
        // 向下处理：取低低
        if (b.high < cur.high) { cur.high = b.high; cur.highIndex = i; }
        if (b.low < cur.low) { cur.low = b.low; cur.lowIndex = i; }
      } else {
        // 方向未知（首根或关系无法判定）：用参与合并的两根原始 K 兜底
        let up: boolean;
        if (b.high > cur.high) up = true;
        else if (b.high < cur.high) up = false;
        else up = b.low > cur.low; // 高点相同则以低点方向判定
        if (up) {
          cur.dir = 'up';
          if (b.high > cur.high) { cur.high = b.high; cur.highIndex = i; }
          if (b.low > cur.low) { cur.low = b.low; cur.lowIndex = i; }
        } else {
          cur.dir = 'down';
          if (b.high < cur.high) { cur.high = b.high; cur.highIndex = i; }
          if (b.low < cur.low) { cur.low = b.low; cur.lowIndex = i; }
        }
      }
      cur.endIndex = i;
    } else {
      // 不存在包含关系 → 固化当前合并 K，并以当前原始 K 开启新的合并 K
      cur.emitIndex = i;
      out.push(cur);
      cur = create(i, b);
    }
  }
  // 末尾未固化的合并 K 不输出（可能继续吸收后续 K 线）
  return out;
}
