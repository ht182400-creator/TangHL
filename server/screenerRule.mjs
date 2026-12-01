/**
 * 糖葫芦 Web 版 · 筛选判定口径（服务端）
 * ------------------------------------------------------------------
 * 与前端 src/core/screenerRule.ts 是同一套口径，两边一致性由
 * src/core/selftest.ts 断言锁死。
 *
 * 关键口径：**每个字段的「有效值下限」不同**：
 *   - 最新价 / 成交额 / 总市值 / 市盈率 / 市净率：必须 > 0；
 *     市盈率、市净率 ≤ 0 表示亏损或口径缺失，
 *     否则「市盈率 < 30」会把几百只亏损股选进来；
 *   - 涨跌幅 / 换手率 / 量比：任意有限值都算真实数据；
 *   - null / undefined / 非有限数一律不命中。
 */

/** 各字段的有效值下限（严格大于该值才算有数据），null = 没有下限 */
export const SCREENER_FIELD_MIN = {
  price: 0,
  pct: null,
  turnover: null,
  volumeRatio: null,
  pe: 0,
  pb: 0,
  amount: 0,
  marketCap: 0,
};

/**
 * 单条条件是否命中。
 * @param item 行情行（上游 / 降级通道返回的结构）
 * @param c    条件（key / op / value）
 */
export function screenerHit(item, c) {
  const v = c.key === 'amount' ? item.amount : item[c.key];
  if (v === null || v === undefined || !Number.isFinite(v)) return false;
  const min = SCREENER_FIELD_MIN[c.key];
  if (min !== null && !(Number(v) > min)) return false;
  switch (c.op) {
    case '>': return v > c.value;
    case '<': return v < c.value;
    case '>=': return v >= c.value;
    case '<=': return v <= c.value;
    case '=': return Math.abs(v - c.value) < 1e-9;
    default: return false;
  }
}
