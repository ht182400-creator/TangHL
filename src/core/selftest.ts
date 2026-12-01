/**
 * 糖葫芦 Web 版 · 核心层自检（secid / 会员配额 / 指标注册表）
 * ------------------------------------------------------------------
 * 覆盖三件容易出错、而且错了**界面上看不出来**的事：
 *
 * 1. **secid → 展示代码**：内部标识 `1.000001` 不能直接显示给用户；
 *    且 `1.000001`（上证指数）与 `0.000001`（平安银行）6 位代码撞号，
 *    所以展示代码必须带市场前缀。
 * 2. **前端免费档口径 == 服务端 freeTier**：两端各写一份必然漂移，
 *    而漂移的表现是「首屏把功能全锁上」或「免费档多出付费指标」。
 * 3. **档位指标集合 ⊆ 指标注册表**：注册表加指标时忘了加进档位，
 *    用户就会看到「有名字但用不了」的死指标。
 * 4. **档位功能 id 都有中文名**：权益面板不能把 `rrg` / `dynamicColumns`
 *    这种内部 id 直接甩给用户。
 */

import { codeOf, displayCode, marketName, marketOf } from './secid';
import { store } from './store';
import { FREE_FEATURES, FREE_INDICATORS, FREE_QUOTA } from './tierDefaults';
import { featureLabel } from './features';
import { INDICATORS } from '../indicators/registry';
import {
  QUAD_MEANING,
  RS_MOMENTUM_CN,
  RS_MOMENTUM_HINT,
  RS_RATIO_CN,
  RS_RATIO_HINT,
  termRows,
  type QuadKey,
} from './rrgTerms';
import { rrgQuadrant } from '../market/rrg';
import { openStock } from './nav';
import { PAGES } from '../pages/registry';
import {
  ALERT_FIELDS,
  ALERT_OPS,
  buildAlertContext,
  describeExpression as describeAlertExpression,
  evaluateExpression as evaluateAlertExpression,
  parseExpression as parseAlertExpression,
} from './alerts';
import { quotaRows } from './quota';
import { matchQuote, SCREENER_FIELD_MIN } from './screenerRule';
import { evalTscript } from './tscript';
import {
  SCREENER_FIELD_MIN as SERVER_SCREENER_FIELD_MIN,
  screenerHit as serverScreenerHit,
} from '../../server/screenerRule.mjs';
import type { Bar, Quote } from './types';
// 服务端档位定义：esbuild 打包时会被一并内联，
// 这样「前端口径 == 服务端口径」可以真正断言，而不是靠人肉核对。
import { TIERS as SERVER_TIERS, freeTier as SERVER_FREE } from '../../server/tiers.mjs';

export interface SelfTestResult {
  ok: boolean;
  details: string[];
  failed: number;
}

export function runCoreSelfTest(): SelfTestResult {
  const details: string[] = [];
  let failed = 0;

  const check = (name: string, ok: boolean, extra = '') => {
    if (ok) details.push(`PASS ${name}`);
    else {
      failed++;
      details.push(`FAIL ${name}${extra ? ` — ${extra}` : ''}`);
    }
  };

  /* ------------------------- 1. secid 展示 ------------------------- */
  check('displayCode(1.000001) = SH000001', displayCode('1.000001') === 'SH000001', displayCode('1.000001'));
  check('displayCode(0.000001) = SZ000001', displayCode('0.000001') === 'SZ000001', displayCode('0.000001'));
  check('displayCode(0.399001) = SZ399001', displayCode('0.399001') === 'SZ399001', displayCode('0.399001'));
  check('displayCode(0.399006) = SZ399006', displayCode('0.399006') === 'SZ399006', displayCode('0.399006'));
  check('displayCode(1.000300) = SH000300', displayCode('1.000300') === 'SH000300', displayCode('1.000300'));
  check('displayCode(1.600519) = SH600519', displayCode('1.600519') === 'SH600519', displayCode('1.600519'));
  check('displayCode(90.BK0475) 不重复前缀', displayCode('90.BK0475') === 'BK0475', displayCode('90.BK0475'));
  check('codeOf(1.600519) = 600519', codeOf('1.600519') === '600519', codeOf('1.600519'));
  check('marketOf(0.399001) = 0', marketOf('0.399001') === '0', String(marketOf('0.399001')));
  check('marketName(1.000001) = 上交所', marketName('1.000001') === '上交所', marketName('1.000001'));

  // 指数与个股撞号：展示代码必须能区分
  check('上证指数与平安银行展示代码不撞号',
    displayCode('1.000001') !== displayCode('0.000001'),
    `${displayCode('1.000001')} vs ${displayCode('0.000001')}`);

  // 界面上不允许出现「市场.代码」这种内部格式
  for (const s of ['1.000001', '0.399001', '0.399006', '1.000300', '1.600519']) {
    check(`展示代码不含内部分隔符（${s}）`, !displayCode(s).includes('.'), displayCode(s));
  }

  /* ------------------- 2. 前端免费档 == 服务端 ------------------- */
  const sf = SERVER_FREE.quota;
  check('前端免费档 klineBars 与服务端一致', FREE_QUOTA.klineBars === sf.klineBars, `${FREE_QUOTA.klineBars} vs ${sf.klineBars}`);
  check('前端免费档 layouts 与服务端一致', FREE_QUOTA.layouts === sf.layouts, `${FREE_QUOTA.layouts} vs ${sf.layouts}`);
  check('前端免费档 chartWindows 与服务端一致', FREE_QUOTA.chartWindows === sf.chartWindows, `${FREE_QUOTA.chartWindows} vs ${sf.chartWindows}`);
  check('前端免费档 indicatorsPerChart 与服务端一致',
    FREE_QUOTA.indicatorsPerChart === sf.indicatorsPerChart, `${FREE_QUOTA.indicatorsPerChart} vs ${sf.indicatorsPerChart}`);
  check('前端免费档 agentChats 与服务端一致', FREE_QUOTA.agentChats === sf.agentChats);
  check('前端免费档 alertsPerSymbol 与服务端一致', FREE_QUOTA.alertsPerSymbol === sf.alertsPerSymbol);
  check('前端免费档 alertSymbols 与服务端一致', FREE_QUOTA.alertSymbols === sf.alertSymbols);
  check('前端免费档 screenerConditions 与服务端一致', FREE_QUOTA.screenerConditions === sf.screenerConditions);
  check('前端免费档指标集合与服务端一致',
    JSON.stringify([...FREE_INDICATORS].sort()) === JSON.stringify([...sf.indicators].sort()),
    `前端 ${FREE_INDICATORS.length} 项 / 服务端 ${sf.indicators.length} 项`);
  check('前端免费档功能集合与服务端一致',
    JSON.stringify([...FREE_FEATURES].sort()) === JSON.stringify([...sf.features].sort()),
    `前端 ${FREE_FEATURES.join(',')} / 服务端 ${sf.features.join(',')}`);

  /* ---------------------- 3. 档位 × 指标注册表 ---------------------- */
  const registryIds = new Set(INDICATORS.map((i) => i.id));
  check('指标注册表非空', registryIds.size > 0, String(registryIds.size));
  for (const t of SERVER_TIERS) {
    const unknown = t.quota.indicators.filter((id) => !registryIds.has(id));
    check(`${t.id} 的指标都在注册表里`, unknown.length === 0, `未知：${unknown.join(',')}`);
  }

  // 每个注册表指标都至少能被某一档解锁，否则是死指标
  for (const id of registryIds) {
    const reachable = SERVER_TIERS.some((t) => t.quota.indicators.includes(id));
    check(`指标 ${id} 至少被一档解锁`, reachable);
  }

  // 缠论系与多空隧道必须 Pro 及以上才有
  const chanLike = [...registryIds].filter((id) => id.startsWith('chan_') || id === 'tunnel');
  const lite = SERVER_TIERS.find((t) => t.id === 'lite')!;
  const pro = SERVER_TIERS.find((t) => t.id === 'pro')!;
  check('Lite 不含缠论与多空隧道', !chanLike.some((id) => lite.quota.indicators.includes(id)));
  check('Pro 含全部缠论与多空隧道', chanLike.every((id) => pro.quota.indicators.includes(id)));

  // 注册表里不能出现档位系统完全不知道的指标（加了指标忘了进档位表）
  const allTierIndicators = new Set(SERVER_TIERS.flatMap((t) => t.quota.indicators));
  const orphan = [...registryIds].filter((id) => !allTierIndicators.has(id));
  check('没有游离于档位之外的指标', orphan.length === 0, `游离：${orphan.join(',')}`);

  /* ---------------------- 4. 功能 id 的中文名 ---------------------- */
  /*
   * 权益表里的 features 是内部 id（rrg / dynamicColumns / screener …）。
   * 直接显示在权益面板上，用户看到的是一串英文缩写 ——
   * 既暴露内部实现，又读不出「这一档能干什么」。
   */
  const allTierFeatures = [...new Set(SERVER_TIERS.flatMap((t) => t.quota.features as string[]))] as string[];
  check('档位功能 id 集合非空', allTierFeatures.length > 0, `${allTierFeatures.length} 个`);
  const unlabeled = allTierFeatures.filter((f) => featureLabel(f) === f);
  check(
    '所有档位功能都有中文名（界面上不出现原始 id）',
    unlabeled.length === 0,
    unlabeled.length ? `缺中文名：${unlabeled.join(',')}` : `已覆盖 ${allTierFeatures.length} 个功能`,
  );
  check(
    '中文名不与原始 id 相同（映射确实生效）',
    featureLabel('rrg') === '相对轮动' && featureLabel('dynamicColumns') === '动态列',
    `${featureLabel('rrg')} / ${featureLabel('dynamicColumns')}`,
  );

  /* ---------------------- 5. 相对轮动术语表 ---------------------- */
  /*
   * 用户反馈：「Rs 开头的是什么意思？象限 领先、滞后是何含义？」
   * 术语表是给人看的，因此它的**判定口径必须和引擎完全一致** ——
   * 文案写「RS-Ratio ≥ 100 且 RS-Momentum ≥ 100」而引擎算的是别的组合，
   * 用户按文案理解会得出错误结论，比没有说明更糟。
   */
  const quadKeys: QuadKey[] = ['leading', 'improving', 'weakening', 'lagging'];
  check(
    '四象限术语齐全（领先/改善/衰退/滞后）',
    quadKeys.every((k) => !!QUAD_MEANING[k]?.name && !!QUAD_MEANING[k]?.rule && !!QUAD_MEANING[k]?.brief),
    quadKeys.map((k) => QUAD_MEANING[k]?.name ?? k).join('/'),
  );
  // 引擎判定 ↔ 文案口径必须一一对应
  const cases: { r: number; m: number; quad: QuadKey }[] = [
    { r: 101, m: 101, quad: 'leading' },
    { r: 99, m: 101, quad: 'improving' },
    { r: 101, m: 99, quad: 'weakening' },
    { r: 99, m: 99, quad: 'lagging' },
    { r: 100, m: 100, quad: 'leading' },
  ];
  const mismatched = cases.filter((c) => rrgQuadrant(c.r, c.m) !== c.quad);
  check(
    '象限术语的判定口径与引擎 rrgQuadrant 完全一致',
    mismatched.length === 0,
    mismatched.length ? mismatched.map((c) => `${c.r}/${c.m}→${rrgQuadrant(c.r, c.m)}≠${c.quad}`).join(',') : `${cases.length} 组取值`,
  );
  check(
    'RS-Ratio / RS-Momentum 都有中文名与解释',
    RS_RATIO_CN.length > 0 && RS_MOMENTUM_CN.length > 0 &&
      RS_RATIO_HINT.includes(RS_RATIO_CN) && RS_MOMENTUM_HINT.includes(RS_MOMENTUM_CN),
    `${RS_RATIO_CN} / ${RS_MOMENTUM_CN}`,
  );
  check('术语表覆盖 6 条说明（2 个指标 + 4 个象限）', termRows().length === 6, `${termRows().length} 条`);

  /* ---------------------- 6. 个股详情入口 ---------------------- */
  /*
   * 「看不了个股 K 线详情」的根因是**没有入口**。
   * 这里断言：openStock 必须导航到已注册的 'stock' 页面，
   * 否则点个股又是死路一条。
   */
  const registryPages = PAGES;
  check('个股详情页已注册到页面表', registryPages.some((p) => p.id === 'stock'), '缺少 stock 页面');
  const stockDef = registryPages.find((p) => p.id === 'stock');
  check('个股详情页不在左轨显示（从列表点进去）', stockDef?.hiddenInRail === true);
  // 铺满（flush）才能让图表拿到确定高度：
  // 否则页面会被内容撑到几千像素高，图表只露出顶部一小条。
  check('个股详情页整页铺满（图表高度受控）', stockDef?.flush === true);
  let navTarget = '';
  let navParams: Record<string, unknown> = {};
  (globalThis as unknown as { window?: unknown }).window = {
    __thl: { shell: { go: (id: string, p?: Record<string, unknown>) => { navTarget = id; navParams = p ?? {}; } } },
  };
  openStock('1.600519');
  check('openStock 导航到个股详情页', navTarget === 'stock', `实际跳到 ${navTarget || '（无）'}`);
  check(
    'openStock 必须带上 secid（否则详情页不知道看哪只票）',
    String(navParams.secid ?? '') === '1.600519',
    `secid=${String(navParams.secid ?? '')}`,
  );
  delete (globalThis as unknown as { window?: unknown }).window;

  /* ---------------------- 7. 页面参数持久化 ---------------------- */
  /*
   * 个股详情页的 secid 必须随页面一起持久化：
   * 只存 activePage 的话，刷新后恢复的还是「个股详情」标签页，
   * 但参数没了 → 页面退化成搜索入口，看不到刚才那只票。
   */
  check(
    '全局状态带 activeParams（页面参数可持久化）',
    'activeParams' in store.get() && typeof store.get().activeParams === 'object',
    JSON.stringify(store.get().activeParams),
  );

  /* ---------------------- 8. 警报功能 ---------------------- */
  /*
   * 官网权益表四档都有「警报条件 / 警报品种」额度。
   * 之前 Web 版只有数据结构、没有界面与判定，额度恒为 0 —— 名义功能。
   * 这里锁死：表达式可判定、占位行不影响判定、页面已注册、额度口径不再写死 0。
   */
  {
    const rule = parseAlertExpression('close > 60');
    check(
      '警报：表达式可解析（close > 60）',
      !!rule && rule.field === 'close' && rule.op === '>' && rule.value === 60,
      JSON.stringify(rule),
    );
    check(
      '警报：非法表达式判为不可解析',
      parseAlertExpression('close > ') === null && parseAlertExpression('') === null,
      '空表达式不解析',
    );

    const bars: Bar[] = [
      { t: 1, open: 10, high: 11, low: 9, close: 10, volume: 100, amount: 1000, pct: 0, turnover: 0 },
      { t: 2, open: 0, high: 0, low: 0, close: 0, volume: 0, amount: 0, pct: 0, turnover: 0 },
      { t: 3, open: 11, high: 12, low: 10.5, close: 11.5, volume: 120, amount: 1300, pct: 15, turnover: 0 },
    ];
    const ctx = buildAlertContext(bars);
    check(
      '警报：占位行（收盘价 0）不参与判定上下文',
      !!ctx && ctx.close === 11.5 && ctx.ma5 === null,
      ctx ? `close=${ctx.close} ma5=${String(ctx.ma5)}` : '无上下文',
    );
    check(
      '警报：条件成立 / 不成立判定正确',
      ctx !== null &&
        evaluateAlertExpression('close > 11', ctx) === true &&
        evaluateAlertExpression('close > 12', ctx) === false &&
        evaluateAlertExpression('pct >= 15', ctx) === true,
      'close>11 真 / close>12 假 / pct>=15 真',
    );
    check(
      '警报：数据不足时返回 null（宁可不触发也不误报）',
      ctx !== null && evaluateAlertExpression('ma20 > 1', ctx) === null,
      'ma20 数据不足 → null',
    );

    check('警报页已注册到页面表', registryPages.some((p) => p.id === 'alerts'), '缺少 alerts 页面');
    check(
      '警报：条件有中文可读描述',
      describeAlertExpression('close > 60').includes('最新价'),
      describeAlertExpression('close > 60'),
    );
    const alertRows = quotaRows().filter((r) => r.key === 'alertsPerSymbol' || r.key === 'alertSymbols');
    check(
      '警报额度口径不再写死「尚未开放、恒为 0」',
      alertRows.length === 2 && alertRows.every((r) => !String(r.note ?? '').includes('尚未开放')),
      alertRows.map((r) => `${r.label}: ${r.used ?? 0}/${r.limit}`).join('，'),
    );
    check(
      '警报：每个字段与比较符都有中文名（界面不裸露英文键）',
      ALERT_FIELDS.length > 0 &&
        ALERT_OPS.length > 0 &&
        ALERT_FIELDS.every((f) => !!f.name && !f.name.includes(f.key)) &&
        ALERT_OPS.every((o) => !!o.name && !o.name.includes(o.key)) &&
        ALERT_FIELDS.every((f) => describeAlertExpression(`${f.key} > 1`).includes(f.name)),
      `${ALERT_FIELDS.length} 个字段 / ${ALERT_OPS.length} 个比较符`,
    );
  }

  /* ---------------------- 9. 筛选判定口径 ---------------------- */
  /*
   * 回归用例：同一组条件（市盈率 < 30 等）在「筛选器」页命中 760 只，
   * 在 Agent 侧命中 497 只 —— 因为前端把「0 值」当数据参与比较，
   * 服务端把 0 值当缺失。根因是两处各写一份判定，口径漂移。
   * 现在两边共用一套规则（src/core/screenerRule.ts ↔ server/screenerRule.mjs），
   * 并在这里断言两端一致 + 行为正确。
   */
  {
    check(
      '筛选：前后端「字段有效值下限」口径一致',
      JSON.stringify(SCREENER_FIELD_MIN) === JSON.stringify(SERVER_SCREENER_FIELD_MIN),
      Object.entries(SCREENER_FIELD_MIN)
        .map(([k, v]) => `${k}:${v === null ? '无下限' : `>${v}`}`)
        .join(' '),
    );

    const base = {
      secid: '0.000001', code: '000001', name: '测试', price: 10, change: 0, pct: 0,
      open: 10, high: 10, low: 10, prevClose: 10, stale: false, volume: 100, amount: 1000,
      turnover: 0, volumeRatio: null, marketCap: 0, floatCap: 0, pe: 0, pb: 0,
      totalShares: 0, floatShares: 0,
    } as unknown as Quote;

    check(
      '筛选：市盈率 / 市净率 ≤ 0（亏损或口径缺失）不参与比较',
      matchQuote(base, { field: 'pe', op: '<', value: 30 }) === false
        && matchQuote({ ...base, pe: -5 } as unknown as Quote, { field: 'pe', op: '<', value: 30 }) === false,
      'pe=0 与 pe=-5 均不命中「市盈率 < 30」',
    );
    check(
      '筛选：null 字段不参与比较',
      matchQuote(base, { field: 'volumeRatio', op: '>', value: 0 }) === false,
      'volumeRatio=null 不命中',
    );
    check(
      '筛选：涨跌幅的 0 是有效数据（平盘）',
      matchQuote(base, { field: 'pct', op: '<', value: 1 }) === true,
      'pct=0 命中「涨跌幅 < 1」',
    );
    check(
      '筛选：换手率 0 是有效数据（当日没换手）',
      matchQuote(base, { field: 'turnover', op: '<', value: 1 }) === true,
      'turnover=0 命中「换手率 < 1」',
    );
    check(
      '筛选：正常值按比较符判定',
      matchQuote({ ...base, pe: 12, pct: -2 } as unknown as Quote, { field: 'pe', op: '<', value: 30 }) === true
        && matchQuote({ ...base, pe: 12 } as unknown as Quote, { field: 'pe', op: '>', value: 30 }) === false
        && matchQuote({ ...base, pct: -2 } as unknown as Quote, { field: 'pct', op: '<', value: -1 }) === true,
      'pe=12 命中 <30；pct=-2 命中 <-1',
    );
    check(
      '筛选：服务端判定函数与前端判定函数对同一行给出相同结果',
      (() => {
        const rows = [
          { ...base, pe: 12, pct: 0, turnover: 2, amount: 5e8 },
          { ...base, pe: 0, pct: -3, turnover: 0, amount: 0 },
          { ...base, pe: -8, pct: 3, turnover: 5, amount: 1e8 },
          { ...base, pe: 80, pct: 3, turnover: 5, amount: 1e8 },
        ];
        const conds = [
          { field: 'pe' as const, key: 'pe', op: '<', value: 30 },
          { field: 'turnover' as const, key: 'turnover', op: '>', value: 1 },
          { field: 'amount' as const, key: 'amount', op: '>', value: 1e8 },
        ];
        return rows.every((r) =>
          conds.every((c) => matchQuote(r as unknown as Quote, c) === serverScreenerHit(r, c)),
        );
      })(),
      '4 行 × 3 条件逐一比对',
    );
  }

  /* ---------------------------- TScript 解释器 ---------------------------- */
  {
    const bars: Bar[] = Array.from({ length: 10 }, (_, i) => ({
      t: 1700000000000 + i * 86400000,
      open: i + 1,
      high: i + 2,
      low: i,
      close: i + 1,
      volume: 100 + i,
      amount: (100 + i) * 10,
      pct: 0,
      turnover: 0,
    }));

    const ma = evalTscript('MA3: MA(CLOSE,3);', bars);
    check(
      'TScript：MA(CLOSE,3) 窗口未满为 null、窗口满为等权均值',
      ma.errors.length === 0
        && ma.outputs.length === 1
        && ma.outputs[0].values[0] === null
        && ma.outputs[0].values[1] === null
        && Math.abs((ma.outputs[0].values[2] as number) - 2) < 1e-9
        && Math.abs((ma.outputs[0].values[9] as number) - 9) < 1e-9,
      `values=${JSON.stringify(ma.outputs[0]?.values)}`,
    );

    const ref = evalTscript('R: REF(CLOSE,1);', bars);
    check(
      'TScript：REF(CLOSE,1) 前移一根、首根为 null',
      ref.errors.length === 0
        && ref.outputs[0].values[0] === null
        && ref.outputs[0].values[1] === 1
        && ref.outputs[0].values[9] === 9,
      `values=${JSON.stringify(ref.outputs[0]?.values)}`,
    );

    check(
      'TScript：比较运算返回 0/1，逻辑运算可用',
      (() => {
        const r = evalTscript('A: CLOSE>5;\nB: AND(CLOSE>5,CLOSE<9);\nC: OR(CLOSE>8,CLOSE<2);', bars);
        return r.errors.length === 0
          && r.outputs[0].values[4] === 0
          && r.outputs[0].values[5] === 1
          && r.outputs[1].values[5] === 1
          && r.outputs[1].values[9] === 0
          && r.outputs[2].values[9] === 1;
      })(),
      '比较与 AND/OR 语义正确',
    );

    check(
      'TScript：HHV / LLV / STD 窗口统计',
      (() => {
        const r = evalTscript('H: HHV(HIGH,3);\nL: LLV(LOW,3);\nS: STD(CLOSE,3);', bars);
        return r.errors.length === 0
          && r.outputs[0].values[2] === 4
          && r.outputs[1].values[2] === 0
          && Math.abs((r.outputs[2].values[2] as number) - Math.sqrt(2 / 3)) < 1e-9;
      })(),
      'HHV=4 / LLV=0 / STD=总体标准差',
    );

    check(
      'TScript：CROSS 输出上穿信号',
      (() => {
        const r = evalTscript('X: CROSS(CLOSE,5);', bars);
        return r.errors.length === 0
          && r.outputs[0].values[4] === 0
          && r.outputs[0].values[5] === 1
          && r.outputs[0].values[6] === 0;
      })(),
      '第 6 根（收盘 6 > 5）上穿为 1',
    );

    check(
      'TScript：除零返回 null 而不是 Infinity',
      (() => {
        const r = evalTscript('Z: CLOSE/0;', bars);
        return r.errors.length === 0 && r.outputs[0].values[0] === null;
      })(),
      'CLOSE/0 → null',
    );

    check(
      'TScript：未知函数报错但不影响其它语句',
      (() => {
        const r = evalTscript('OK: MA(CLOSE,2);\nBAD: NOSUCHFN(CLOSE);', bars);
        return r.errors.length === 1
          && r.errors[0].line === 2
          && r.outputs.length === 2
          && r.outputs[0].values[1] === 1.5;
      })(),
      '第 2 行未知函数 → 1 条错误，第 1 行仍算出 MA=1.5',
    );

    check(
      'TScript：中文输出名与 @pane: sub 指令',
      (() => {
        const r = evalTscript('主图: MA(CLOSE,3);\n// @pane: sub\n副图: MA(CLOSE,2);', bars);
        return r.errors.length === 0
          && r.outputs.length === 2
          && r.outputs[0].name === '主图'
          && r.outputs[0].pane === 'main'
          && r.outputs[1].name === '副图'
          && r.outputs[1].pane === 'sub';
      })(),
      '中文名与副图指令生效（指令对之后的语句生效）',
    );

    check(
      'TScript：每条 @pane 指令开一个新块（0/1 信号线能拿到独立副图与独立坐标轴）',
      (() => {
        const r = evalTscript(
          'A: MA(CLOSE,3);\n// @pane: sub\nB: MA(CLOSE,2);\n// @pane: sub\nC: CROSS(A,B);',
          bars,
        );
        return r.errors.length === 0
          && r.outputs.length === 3
          && r.outputs[0].group === 0
          && r.outputs[1].group === 1
          && r.outputs[2].group === 2
          && r.outputs[2].pane === 'sub';
      })(),
      '三条语句分属 3 个指令块，后两条都在副图但各自成窗',
    );

    check(
      'TScript：Agent 生成的 MA/MACD/KDJ 代码全部可求值且无错误',
      (() => {
        const code = [
          'MA5: MA(CLOSE,5);',
          'MA20: MA(CLOSE,20);',
          'DIF: EMA(CLOSE,12)-EMA(CLOSE,26);',
          'DEA: EMA(DIF,9);',
          'MACD: (DIF-DEA)*2;',
          'RSV: (CLOSE-LLV(LOW,9))/(HHV(HIGH,9)-LLV(LOW,9))*100;',
          'K: SMA(RSV,3,1);',
          'D: SMA(K,3,1);',
          'J: 3*K-2*D;',
          'RSI6: SMA(MAX(CLOSE-LC,0),6,1)/SMA(ABS(CLOSE-LC),6,1)*100;',
          'MID: MA(CLOSE,20);',
          'UPPER: MID+2*STD(CLOSE,20);',
          'LOWER: MID-2*STD(CLOSE,20);',
          'TR: MAX(MAX(HIGH-LOW,ABS(HIGH-REF(CLOSE,1))),ABS(REF(CLOSE,1)-LOW));',
          'ATR: MA(TR,14);',
          'CROSS_UP: CROSS(DIF,DEA);',
          'VOL_MA5: MA(VOL,5);',
          'VOL_RATIO: VOL/MA(VOL,5);',
          'HH20: HHV(HIGH,20);',
          'BREAKOUT: CROSS(CLOSE,REF(HHV(HIGH,20),1));',
        ].join('\n');
        const r = evalTscript(code, bars);
        return r.errors.length === 0 && r.outputs.length === 20;
      })(),
      'Agent 生成的 20 条语句全部无错',
    );
  }

  return { ok: failed === 0, details, failed };
}
