/**
 * 缠论引擎 · 统一入口
 * ------------------------------------------------------------------
 * 流程：包含处理 → 分型 → 笔 → 线段 → 中枢 → 买卖点 → 多空隧道
 *
 * 无未来函数保证（全链路）：
 *  - 合并 K：固化后不再变化，输出恒为完整结果的前缀；
 *  - 分型：需 i+2 才成立，替换只作用于尚未锁定的末尾；
 *  - 笔：在下一个分型位置被占位后才锁定，只输出已确认的笔；
 *  - 线段：特征序列分型（含缺口处理）成立后才固定；
 *  ⇒ 对同一段 K 线，截断到第 i 根再跑 runChan，其已确认的笔/线段
 *    与跑完整序列时前 i 根对应的部分完全一致。
 */

import type { Bar } from '../core/types';
import { mergeBars } from './merge';
import type { MergedBar } from './merge';
import { findFenxing } from './fenxing';
import type { Fenxing } from './fenxing';
import { buildBis } from './bi';
import type { Bi } from './bi';
import { buildDuanduans } from './duanduan';
import type { Duanduan } from './duanduan';
import { buildZhongshus } from './zhongshu';
import type { Zhongshu } from './zhongshu';
import { findTradePoints } from './tradepoint';
import type { TradePoint } from './tradepoint';
import { computeTunnel } from './tunnel';

export { mergeBars } from './merge';
export type { MergedBar } from './merge';
export { findFenxing } from './fenxing';
export type { Fenxing } from './fenxing';
export { buildBis } from './bi';
export type { Bi } from './bi';
export { buildDuanduans } from './duanduan';
export type { Duanduan } from './duanduan';
export { buildZhongshus } from './zhongshu';
export type { Zhongshu } from './zhongshu';
export { findTradePoints } from './tradepoint';
export type { TradePoint } from './tradepoint';
export { computeTunnel } from './tunnel';

export interface ChanResult {
  /** 包含处理后的合并 K 序列 */
  merged: MergedBar[];
  /** 有效顶底分型 */
  fenxing: Fenxing[];
  /** 已确认的笔 */
  bis: Bi[];
  /** 已确认的线段 */
  duanduans: Duanduan[];
  /** 中枢 */
  zhongshus: Zhongshu[];
  /** 买卖点 */
  tradePoints: TradePoint[];
  /** 多空隧道 */
  tunnel?: { upper: (number | null)[]; lower: (number | null)[]; direction: (number | null)[] };
}

/**
 * 运行缠论引擎
 * @param bars 原始 K 线
 * @param opts.zhongshuVersion 中枢算法版本：classic（默认）/ smart
 */
export function runChan(
  bars: Bar[],
  opts?: { zhongshuVersion?: 'classic' | 'smart' },
): ChanResult {
  const merged = mergeBars(bars);
  const fenxing = findFenxing(merged);
  const bis = buildBis(fenxing, bars);
  const duanduans = buildDuanduans(bis, bars);
  const zhongshus = buildZhongshus(bis, bars, opts?.zhongshuVersion ?? 'classic');
  const tradePoints = findTradePoints(zhongshus, bis, duanduans, bars);
  const tunnel = computeTunnel(bars, bis);
  return { merged, fenxing, bis, duanduans, zhongshus, tradePoints, tunnel };
}
