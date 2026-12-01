/**
 * 糖葫芦 Web 版 · F10 上游解析自检
 * ------------------------------------------------------------------
 * 覆盖两个真实缺陷（都是「界面看着有功能、实际永远空着」的类型）：
 *
 * 1. **业务构成永远是空的**
 *    东财主营构成接口的 REPORT_DATE 是 "2026-09-30 00:00:00"，
 *    原实现拿完整串去和 `slice(0,10)` 的结果比，
 *    `"2026-09-30" === "2026-09-30 00:00:00"` 恒为 false → 筛选结果为空。
 *
 * 2. **同行对比永远是空的**
 *    F10 行业字段给的是「白酒」，板块宇宙里的行业板块叫「白酒Ⅱ」，
 *    直接比字符串匹配不上 → 找不到板块 → 同行列表为空。
 *
 * 另外锁死两条口径：
 *   - 分部毛利率上游没给时必须是 null，不能用 0 冒充「毛利率 0%」；
 *   - 同比必须来自**去年同期**的同名分部收入，不是随便挑一期。
 *
 * 运行方式：node server/f10.selftest.mjs
 */

import { buildSegments, matchBoard, normalizeIndustryName } from './upstream.mjs';

/* ============================ 工具 ============================ */

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  const line = `${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (!cond) ok = false;
}

/** 造一条主营构成行 */
function row(period, type, name, income, ratio, extra = {}) {
  return {
    REPORT_DATE: `${period} 00:00:00`,
    MAINOP_TYPE: type,
    ITEM_NAME: name,
    MAIN_BUSINESS_INCOME: income,
    MBI_RATIO: ratio,
    GROSS_RPOFIT_RATIO: null,
    MAIN_BUSINESS_RPOFIT: null,
    ...extra,
  };
}

/* ============================ 1. 报告期比对 ============================ */

{
  const segs = buildSegments([
    row('2026-09-30', 2, '茅台酒', 112925452300, 0.862219),
    row('2026-09-30', 2, '系列酒', 17968542700, 0.137195),
    row('2026-09-30', 3, '国内', 129252586100, 0.986881),
    row('2026-06-30', 2, '茅台酒', 77724437925, 0.856909),
    row('2025-09-30', 2, '茅台酒', 110516214000, 0.86),
  ]);
  check(
    '业务构成：报告期带时分秒也能正确取到最新一期',
    segs.length === 3,
    `取到 ${segs.length} 条：${segs.map((s) => s.name).join('、')}`,
  );
  check(
    '业务构成：只取最新报告期，不混入往期',
    segs.length === 3 && segs.filter((s) => s.name === '茅台酒').length === 1,
    `共 ${segs.length} 条，同名分部不重复`,
  );
  check(
    '业务构成：占比按最新一期归一',
    Math.abs(segs.filter((s) => s.type === 'product').reduce((a, b) => a + b.revenueRatio, 0) - 100) < 0.5,
    `按产品占比合计 ${segs.filter((s) => s.type === 'product').reduce((a, b) => a + b.revenueRatio, 0).toFixed(2)}%`,
  );
}

/* ============================ 2. 同比 ============================ */

{
  const segs = buildSegments([
    row('2026-09-30', 2, '茅台酒', 110000000000, 0.9),
    row('2025-09-30', 2, '茅台酒', 100000000000, 0.9),
    row('2026-09-30', 2, '系列酒', 20000000000, 0.1),
    row('2025-09-30', 2, '系列酒', 40000000000, 0.1),
    row('2026-09-30', 3, '国内', 120000000000, 0.95),
  ]);
  const mao = segs.find((s) => s.name === '茅台酒');
  const series = segs.find((s) => s.name === '系列酒');
  const domestic = segs.find((s) => s.name === '国内');
  check('业务构成：同比取去年同期同名分部的收入', mao && Math.abs(mao.yoy - 10) < 0.01, `茅台酒 yoy=${mao?.yoy}%`);
  check('业务构成：下滑项同比为负', series && Math.abs(series.yoy + 50) < 0.01, `系列酒 yoy=${series?.yoy}%`);
  check('业务构成：没有去年同期数据时同比为 null（不编造）', domestic && domestic.yoy === null, `国内 yoy=${domestic?.yoy}`);
}

/* ============================ 3. 毛利率 ============================ */

{
  const segs = buildSegments([
    row('2026-06-30', 2, '有毛利率', 100000000, 0.5, { GROSS_RPOFIT_RATIO: 0.922793 }),
    row('2026-06-30', 2, '可推算', 200000000, 0.3, { MAIN_BUSINESS_RPOFIT: 100000000 }),
    row('2026-06-30', 2, '都没有', 300000000, 0.2),
  ]);
  const withGp = segs.find((s) => s.name === '有毛利率');
  const derived = segs.find((s) => s.name === '可推算');
  const none = segs.find((s) => s.name === '都没有');
  check('业务构成：上游直接给毛利率时按百分数展示', withGp && Math.abs(withGp.grossMargin - 92.2793) < 0.01, `有毛利率 = ${withGp?.grossMargin}%`);
  check('业务构成：上游不给时用「分部毛利 / 分部收入」推算', derived && Math.abs(derived.grossMargin - 50) < 0.01, `可推算 = ${derived?.grossMargin}%`);
  check('业务构成：两边都没有时毛利率为 null（不用 0 冒充）', none && none.grossMargin === null, `都没有 = ${none?.grossMargin}`);
}

/* ============================ 4. 行业板块匹配 ============================ */

{
  check('行业名归一：去掉罗马数字后缀', normalizeIndustryName('白酒Ⅱ') === '白酒', normalizeIndustryName('白酒Ⅱ'));
  check('行业名归一：去掉空白', normalizeIndustryName(' 银行 ' ) === '银行', normalizeIndustryName(' 银行 '));

  const boards = [
    { name: '食品饮料', secid: '90.BK0438' },
    { name: '白酒Ⅱ', secid: '90.BK0896' },
    { name: '银行', secid: '90.BK0475' },
  ];
  check('同行对比：F10 行业「白酒」能匹配到板块「白酒Ⅱ」', matchBoard(boards, '白酒')?.name === '白酒Ⅱ', matchBoard(boards, '白酒')?.name);
  check('同行对比：完全同名能匹配', matchBoard(boards, '银行')?.name === '银行', matchBoard(boards, '银行')?.name);
  check('同行对比：找不到时返回 null（不乱匹配）', matchBoard(boards, '不存在行业') === null, String(matchBoard(boards, '不存在行业')));
}

export function runF10SelfTest() {
  return { ok, details, failed: details.filter((d) => d.includes('FAIL')).length };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('f10.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(`\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项）`);
  process.exit(ok ? 0 : 1);
}
