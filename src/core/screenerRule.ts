/**
 * 糖葫芦 Web 版 · 筛选判定口径（前端）
 * ------------------------------------------------------------------
 * 「某字段 > 30」这类条件，命中与否的判定只有一处实现。
 *
 * 关键口径：**每个字段的「有效值下限」不同**，0 不总是有效值：
 *   - 最新价 / 成交额 / 总市值：必须 > 0，0 不是有效值（无成交、无市值口径）；
 *   - 市盈率 / 市净率：必须 > 0，≤ 0 表示亏损或口径缺失，
 *     否则「市盈率 < 30」会把几百只亏损股选进来 —— 这不是「低估值」；
 *   - 涨跌幅 / 换手率 / 量比：任意有限值都算真实数据
 *     （涨跌幅 0 = 平盘，换手率 0 = 当日没换手）；
 *   - null / undefined / 非有限数一律不命中，绝不用 0 冒充。
 *
 * 服务端 Agent 用的是同一套口径（server/screenerRule.mjs），
 * 两边的一致性由 src/core/selftest.ts 断言锁死 ——
 * 否则同一个条件在「筛选器」页和「Agent 生成」里会给出不同的命中数。
 */

import type { Quote } from './types';

/** 可筛选字段 */
export type ScreenerFieldKey =
  | 'price' | 'pct' | 'turnover' | 'volumeRatio'
  | 'pe' | 'pb' | 'amount' | 'marketCap';

/**
 * 各字段的有效值下限（严格大于该值才算有数据）。
 * null = 没有下限（任意有限值都算真实数据）。
 */
export const SCREENER_FIELD_MIN: Record<ScreenerFieldKey, number | null> = {
  price: 0,
  pct: null,
  turnover: null,
  volumeRatio: null,
  pe: 0,
  pb: 0,
  amount: 0,
  marketCap: 0,
};

/** 一条筛选条件 */
export interface ScreenerCondition {
  field: ScreenerFieldKey;
  op: string;
  value: number;
}

/**
 * 单条条件是否命中。
 * @param q   行情行
 * @param c   条件（字段 / 比较符 / 阈值）
 */
export function matchQuote(q: Quote, c: ScreenerCondition): boolean {
  const raw = q[c.field] as number | null | undefined;
  // 字段缺失时直接判定为不命中，不能把 null 当 0 参与比较
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return false;
  const min = SCREENER_FIELD_MIN[c.field];
  if (min !== null && !(Number(raw) > min)) return false;
  const v = Number(raw);
  switch (c.op) {
    case '>': return v > c.value;
    case '<': return v < c.value;
    case '>=': return v >= c.value;
    case '<=': return v <= c.value;
    case '=': return Math.abs(v - c.value) < 1e-9;
    default: return false;
  }
}
