/**
 * 缠论 · 中枢
 * ------------------------------------------------------------------
 * 定义：连续三个重叠的次级别走势区间构成中枢，
 *      zg = min(各区间高点)，zd = max(各区间低点)，且必须 zd < zg。
 * 本模块以**笔**为次级别走势单位来划分中枢。
 *
 * 无未来函数（关键设计）：
 *  - 中枢**成立时刻**即被确认：ZG/ZD 由形成中枢的那几笔一次性算出，
 *    此后**永不修改**（延伸与终结都不会回改区间）；
 *  - confirmedAt = 成立确认时刻（形成中枢的那一笔被确认的那根 K 线）；
 *  - endedAt = 终结时刻（出现第三类买卖点的那根 K 线）；仍在延伸中为 null；
 *  - 中枢在延伸期间 endIndex 会随新的重叠笔增长——这是中枢本身在生长，
 *    不是对已成立中枢的回改。
 *
 * 两个版本的差异（关键取舍）：
 * ------------------------------------------------------------------
 * 经典版 classic：
 *  - 从当前笔序号开始划分中枢，区间取前三笔的重叠部分；
 *  - 回到中枢则无限延伸；出现第三类买卖点时终结。
 *
 * 智能版 smart：
 *  - 等第 4 笔被确认后，把区间收敛为「成立区间 ∩ 第 4 笔区间」；
 *    第 4 笔的确认时刻是确定的过去，因此收敛结果同样不会回改。
 *  - 代价：中枢比经典版晚一笔成立（需要第 4 笔确认）。
 * ------------------------------------------------------------------
 */

import type { Bar } from '../core/types';
import type { Bi } from './bi';

export interface Zhongshu {
  /** 起始原始 K 线索引 */
  startIndex: number;
  /** 结束原始 K 线索引（延伸中会随新的重叠笔增长） */
  endIndex: number;
  /** 中枢下沿（ZD） */
  zd: number;
  /** 中枢上沿（ZG） */
  zg: number;
  /** 中枢级别，1 为最低级别 */
  level: number;
  version: 'classic' | 'smart';
  /** 成立确认时刻：形成中枢的那一笔被确认的那根 K 线（原始索引），固定不变 */
  confirmedAt: number;
  /** 终结时刻：出现第三类买卖点的那根 K 线；仍在延伸中为 null */
  endedAt: number | null;
}

interface Range { low: number; high: number }

const rangeOf = (b: Bi): Range => ({ low: Math.min(b.startPrice, b.endPrice), high: Math.max(b.startPrice, b.endPrice) });

/** 走势区间是否与中枢 [zd, zg] 有重叠 */
const overlap = (r: Range, zd: number, zg: number): boolean => r.low <= zg && r.high >= zd;

interface Candidate {
  /** 起始笔下标 */
  s: number;
  /** 结束笔下标 */
  endBi: number;
  zd: number;
  zg: number;
  /** 下一中枢的起始笔下标 */
  nextStart: number;
  /** 中枢是否已终结（出现第三类买卖点） */
  ended: boolean;
  /** 离开中枢的那一笔（终结时有效），否则为 null */
  exitBi: number | null;
  /** 包含的笔数 */
  len: number;
}

/**
 * 计算某个起点上的中枢候选
 *
 * 区间 zg/zd **只在成立时由前三笔算出，之后不再修改**——
 * 延伸期只推进 endBi（中枢在生长），不触碰区间，避免回改。
 */
function evaluate(bis: Bi[], s: number): Candidate | null {
  if (s + 2 >= bis.length) return null;
  const zg = Math.min(rangeOf(bis[s]).high, rangeOf(bis[s + 1]).high, rangeOf(bis[s + 2]).high);
  const zd = Math.max(rangeOf(bis[s]).low, rangeOf(bis[s + 1]).low, rangeOf(bis[s + 2]).low);
  if (zd >= zg) return null;

  let endBi = s + 2;
  let j = s + 3;
  let ended = false;
  let exitBi: number | null = null;

  while (j < bis.length) {
    const r = rangeOf(bis[j]);
    if (overlap(r, zd, zg)) {
      // 回到中枢 → 延伸（区间不变，仅右边界推进）
      endBi = j;
      j += 1;
      continue;
    }
    // 离开中枢：若下一笔重回中枢，则中枢继续延伸（回到中枢就无限延伸）
    if (j + 1 < bis.length) {
      const r2 = rangeOf(bis[j + 1]);
      if (overlap(r2, zd, zg)) {
        endBi = j + 1;
        j += 2;
        continue;
      }
    }
    // 离开中枢且未返回 → 中枢终结（第三类买卖点）
    ended = true;
    exitBi = j;
    break;
  }
  return { s, endBi, zd, zg, nextStart: j, ended, exitBi, len: endBi - s + 1 };
}

/**
 * 构建中枢
 * @param bis 已确认的笔序列
 * @param bars 原始 K 线（保留参数以便后续扩展）
 * @param version classic=经典版 / smart=智能版
 */
export function buildZhongshus(bis: Bi[], bars: Bar[], version: 'classic' | 'smart' = 'classic'): Zhongshu[] {
  const out: Zhongshu[] = [];
  void bars;
  if (bis.length < 3) return out;

  const smart = version === 'smart';

  let i = 0;
  while (i + 2 < bis.length) {
    // 候选中枢：区间在成立时由前三笔确定，之后不再修改
    const best = evaluate(bis, i);
    if (!best) {
      i += 1;
      continue;
    }

    let zd = best.zd;
    let zg = best.zg;
    let confirmedAt: number;

    if (smart) {
      // 智能版：等第 4 笔被确认后，把区间收敛为「成立区间 ∩ 第 4 笔区间」。
      // 第 4 笔的确认时刻是确定的过去，因此收敛结果同样不会回改。
      if (i + 3 >= bis.length) break; // 第 4 笔尚未确认 → 该中枢尚未成立
      const r4 = rangeOf(bis[i + 3]);
      const nzg = Math.min(zg, r4.high);
      const nzd = Math.max(zd, r4.low);
      if (nzd < nzg) {
        zg = nzg;
        zd = nzd;
      }
      confirmedAt = bis[i + 3].confirmedAt;
    } else {
      confirmedAt = bis[best.s + 2].confirmedAt;
    }

    // 级别：与上一个中枢区间重叠 → 视为更高级别中枢
    let level = 1;
    const prev = out[out.length - 1];
    if (prev && zd <= prev.zg && zg >= prev.zd) level = prev.level + 1;

    out.push({
      startIndex: bis[best.s].startIndex,
      endIndex: bis[best.endBi].endIndex,
      zd,
      zg,
      level,
      version: smart ? 'smart' : 'classic',
      // 成立确认时刻：形成中枢的那一笔被确认的那根 K 线（固定，不随后续行情变化）
      confirmedAt,
      // 终结时刻：离开中枢的那一笔被确认时；仍在延伸中为 null
      endedAt: best.ended && best.exitBi != null && best.exitBi < bis.length
        ? bis[best.exitBi].confirmedAt
        : null,
    });

    // 下一个中枢从「离开中枢的那一笔」之后开始
    const next = best.ended ? best.nextStart : bis.length;
    i = next > best.endBi + 1 ? next : best.endBi + 1;
    if (i + 2 >= bis.length) break;
  }
  return out;
}
