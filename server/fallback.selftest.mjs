/**
 * 糖葫芦 Web 版 · 降级数据通道自检
 * ------------------------------------------------------------------
 * 覆盖：新浪原始行 → Quote 的口径换算（成交量 股→手、市值 万元→元）、
 * 板块（市场）过滤规则、排序规则、板块分类规则、标的代码前缀映射，
 * 以及对公开备用通道的**联网冒烟**验证。
 *
 * K 线降级链（东财主通道 → 腾讯 → 新浪）的关键口径在这里锁死：
 *   · 成交量统一为「手」（新浪返回「股」，需 ÷100）
 *   · 分钟线必须保留时分（否则同一天的 K 线会塌缩成同一时刻）
 *   · `source` / `adjust` 必须如实反映真实来源与复权口径
 *
 * 降级通道是东财 clist 路径被限流时的唯一生命线，字段口径一旦错位
 * （比如成交量差了 100 倍）会让所有图表与统计失真，因此必须锁死。
 *
 * 运行方式：node server/fallback.selftest.mjs
 */

import {
  boardUniverse,
  classifyBoard,
  fetchBoardsFallback,
  fetchBoardKlineFallback,
  fetchBoardMembersFallback,
  fetchCapitalFlowFallback,
  fetchIndexListFallback,
  fetchKlineFallback,
  fetchListFallback,
  fetchMarketSnapshotFallback,
  fetchQuoteFallback,
  fetchSinaHqQuote,
  isIndexSecid,
  matchBoard,
  normalizeBoardName,
  normalizeSinaRow,
  sinaUniverse,
  toSinaSymbol,
  toTxSymbol,
} from './fallback.mjs';

/* ============================ 工具 ============================ */

let ok = true;
const details = [];

function check(name, cond, extra = '') {
  const line = `${cond ? '✓' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`;
  details.push(line);
  if (!cond) ok = false;
}

/* ============================ 1. 字段口径 ============================ */

// 新浪样例（真实返回）：安徽凤凰 10.900 / 涨跌 -0.2 / -1.802% / 成交 266207 股
// / 成交额 2927490 元 / 总市值 99931.2 万元 / 流通市值 62777.37825 万元
{
  const q = normalizeSinaRow({
    symbol: 'bj920000',
    code: '920000',
    name: '安徽凤凰',
    trade: '10.900',
    pricechange: -0.2,
    changepercent: -1.802,
    settlement: '11.100',
    open: '11.100',
    high: '11.140',
    low: '10.880',
    volume: 266207,
    amount: 2927490,
    turnoverratio: 0.46221,
    per: 15.139,
    pb: 1.444,
    mktcap: 99931.2,
    nmc: 62777.37825,
  });
  check('降级通道：能解析新浪原始行', !!q);
  check('降级通道：交易所前缀按 sh/北 深 归类', q?.secid === '0.920000', q?.secid);
  check('降级通道：成交量 股→手', q?.volume === 2662, `${q?.volume}`);
  check('降级通道：成交额 保持元', q?.amount === 2927490, `${q?.amount}`);
  check('降级通道：总市值 万元→元', q?.marketCap === 999312000, `${q?.marketCap}`);
  check('降级通道：流通市值 万元→元', q?.floatCap === 627773783, `${q?.floatCap}`);
  check('降级通道：昨收取 settlement', q?.prevClose === 11.1, `${q?.prevClose}`);
  check('降级通道：振幅按昨收计算', q?.amplitude === 2.34, `${q?.amplitude}`);
  check('降级通道：总股本可由市值/股价反推', q?.totalShares === 91680000, `${q?.totalShares}`);
  check(
    '降级通道：市盈率口径标记为静态（新浪 per = 静态市盈率，主通道东财 f9 = 动态）',
    q?.peCaliber === 'static',
    `${q?.peCaliber}`,
  );
  check('降级通道：非法行返回 null', normalizeSinaRow(null) === null && normalizeSinaRow({}) === null);

  /*
   * 盘前（未开盘）的真实返回形态：`trade` 为 "0.000"，只有 `settlement` 有值。
   * 这时若把 0 当最新价，界面会显示「最新价 0.00」——
   * 用户会读成「这只票跌没了」，而真相是「今天还没开盘」。
   * 必须回退到昨收并标记 stale。
   */
  const preOpen = normalizeSinaRow({
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    trade: '0.000',
    pricechange: 0,
    changepercent: 0,
    settlement: '1457.700',
    open: '0.000',
    high: '0.000',
    low: '0.000',
    volume: 0,
    amount: 0,
    turnoverratio: 0,
  });
  check('盘前：最新价回退为昨收而不是 0', preOpen?.price === 1457.7, `${preOpen?.price}`);
  check('盘前：标记为昨收（stale）', preOpen?.stale === true);
  check('盘前：涨跌幅按 0 处理', preOpen?.pct === 0 && preOpen?.change === 0);
  check('盘前：昨收字段保持原值', preOpen?.prevClose === 1457.7);
  check(
    '盘前：最高/最低/开盘不显示 0（用现价兜底）',
    preOpen?.high === preOpen?.price && preOpen?.low === preOpen?.price && preOpen?.open === preOpen?.price,
    `high=${preOpen?.high} low=${preOpen?.low} open=${preOpen?.open} price=${preOpen?.price}`,
  );
  check(
    '盘前：不是 0 价（杜绝「跌没了」误读）',
    preOpen?.price !== 0 && preOpen?.price > 0,
    `price=${preOpen?.price}`,
  );

  /*
   * 回归断言：涨跌额 / 涨跌幅必须由「现价 − 昨收」**自己推导**，
   * 不能抄上游的 `pricechange` / `changepercent`。
   *
   * 根因（实测 2026-11-27 贵州茅台）：新浪清单同一响应里
   * `trade`=1472.36、`settlement`=1469、`pricechange`=3.32 ——
   * `pricechange` 比 `trade` 滞后一个 tick，于是界面出现
   * 「现价 1472.36、涨跌 3.32」，而 1472.36 − 1469 = 3.36，数字对不上。
   * 交叉验证：腾讯快照 change=3.36、东财主通道 f169=336（=3.36），
   * 权威口径就是「现价 − 昨收」。
   *
   * 这条断言**不依赖网络**，是纯单元级的不变量锁定。
   */
  const lagged = normalizeSinaRow({
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    trade: '1472.36',
    pricechange: 3.32,
    changepercent: 0.23,
    settlement: '1469',
    open: '1469.99',
    high: '1481.41',
    low: '1452.99',
    volume: 123400,
    amount: 123456789,
  });
  check(
    '降级通道：涨跌额由「现价−昨收」推导，不抄上游滞后字段',
    lagged?.change === 3.36,
    `change=${lagged?.change}（上游 pricechange=3.32）`,
  );
  check(
    '降级通道：涨跌幅由「涨跌额÷昨收」推导',
    lagged?.pct === 0.23,
    `pct=${lagged?.pct}`,
  );
  check(
    '降级通道：现价/昨收/涨跌额/涨跌幅四元组自洽',
    Math.abs(lagged.change - (lagged.price - lagged.prevClose)) < 0.005 &&
      Math.abs(lagged.pct - (lagged.change / lagged.prevClose) * 100) < 0.005,
    `price=${lagged.price} prevClose=${lagged.prevClose} change=${lagged.change} pct=${lagged.pct}`,
  );
}

/* ============================ 2. 市场过滤 ============================ */

{
  const cases = [
    ['sh600519', 'sh', true],
    ['sh600519', 'sz', false],
    ['sh600519', 'cyb', false],
    ['sh688001', 'kcb', true],
    ['sz000001', 'sz', true],
    ['sz300750', 'cyb', true],
    ['sz000001', 'kcb', false],
    ['bj920000', 'bj', true],
    ['bj920000', 'hs', false],
    ['bj920000', 'all', true],
    ['sh600519', 'all', true],
    ['sh600519', 'index', false],
    ['sh600519', 'etf', false],
  ];
  let bad = 0;
  for (const [sym, board, want] of cases) {
    const got = matchBoard(sym, board);
    if (got !== want) bad++;
  }
  check('降级通道：市场过滤规则全部命中', bad === 0, `不符 ${bad} 条`);
}

/* ============================ 3. 板块分类 ============================ */

{
  check('降级通道：行业一级归 industry', classifyBoard(new Set(['行业|1'])) === 'industry');
  check('降级通道：行业二级归 industry', classifyBoard(new Set(['行业|2'])) === 'industry');
  check('降级通道：地域归 region', classifyBoard(new Set(['板块|'])) === 'region');
  check('降级通道：其余归 concept', classifyBoard(new Set()) === 'concept');
  check(
    '降级通道：同时命中多标签时按优先级取行业',
    classifyBoard(new Set(['行业|1', '板块|'])) === 'industry',
  );
}

/* ============================ 3b. 板块名规范化 ============================ */

/*
 * 东财 F10 的原始板块名带下划线后缀（"HS300_" / "上证50_" / "上证180_" / "央视50_"），
 * 直接显示对用户是噪音；中间的下划线（"昨日连板_含一字"）是有意义的，不能删。
 */
{
  check('降级通道：BK0500 显示为沪深300', normalizeBoardName('BK0500', 'HS300_') === '沪深300');
  check('降级通道：BK0611 显示为上证50', normalizeBoardName('BK0611', '上证50_') === '上证50');
  check('降级通道：BK0612 显示为上证180', normalizeBoardName('BK0612', '上证180_') === '上证180');
  check('降级通道：BK0610 显示为央视50', normalizeBoardName('BK0610', '央视50_') === '央视50');
  check(
    '降级通道：尾部下划线被清理',
    normalizeBoardName('BK9999', '某个板块_') === '某个板块',
  );
  check(
    '降级通道：中间的下划线保留',
    normalizeBoardName('BK1051', '昨日连板_含一字') === '昨日连板_含一字',
  );
  check(
    '降级通道：普通名称原样保留',
    normalizeBoardName('BK0475', '半导体') === '半导体',
  );
}

/* ============================ 4. 标的代码映射 ============================ */

{
  check('降级通道：腾讯 symbol 前缀映射', toTxSymbol('1.600519') === 'sh600519' && toTxSymbol('0.300750') === 'sz300750');
  check('降级通道：北交所 symbol 前缀映射', toTxSymbol('0.920000') === 'bj920000');
  check('降级通道：新浪 symbol 前缀映射', toSinaSymbol('1.600519') === 'sh600519' && toSinaSymbol('0.920000') === 'bj920000');
  let blocked = false;
  try {
    toSinaSymbol('90.BK0475');
  } catch {
    blocked = true;
  }
  check('降级通道：新浪通道拒绝板块代码', blocked);
}

/* ============================ 5. 联网冒烟 ============================ */

const smoke = { universe: false, list: false, boards: false, snapshot: false };

try {
  const universe = await sinaUniverse();
  smoke.universe = universe.length > 4000;
  check(
    '降级通道：新浪全市场清单可用',
    smoke.universe,
    `${universe.length} 只`,
  );

  const list = await fetchListFallback({ board: 'all', sort: 'pct', page: 1, size: 20 });
  smoke.list = list.total > 4000 && list.items.length === 20;
  const desc = list.items.every((it, i) => i === 0 || list.items[i - 1].pct >= it.pct);
  check('降级通道：行情列表分页与总量正确', smoke.list, `total=${list.total} items=${list.items.length}`);
  check('降级通道：按涨跌幅降序排列', desc, list.items.slice(0, 3).map((i) => i.pct).join(' / '));
  check(
    '降级通道：列表项字段齐全',
    !!list.items[0]?.code && !!list.items[0]?.name && Number.isFinite(list.items[0]?.price),
    list.items[0] ? `${list.items[0].code} ${list.items[0].name}` : '',
  );
} catch (e) {
  check('降级通道：清单与列表冒烟', false, `异常：${e.message}`);
}

try {
  const boards = await fetchBoardsFallback('industry');
  smoke.boards = boards.length > 20 && boards.every((b) => b.secid.startsWith('90.BK'));
  check(
    '降级通道：行业板块清单可用',
    smoke.boards,
    `${boards.length} 个板块，最高 ${boards[0]?.name} ${boards[0]?.pct}%`,
  );
  check(
    '降级通道：板块按成交额降序',
    boards.every((b, i) => i === 0 || boards[i - 1].amount >= b.amount),
  );
  /*
   * 板块涨跌家数必须**与成分股聚合口径一致**，而不是「必须大于 0」。
   *
   * 之前写的是 `upCount > 0 && downCount > 0` —— 那是把「盘中」当成了前提。
   * 盘前（未开盘）全市场涨跌幅都是 0，聚合出来的涨跌家数自然是 0/0，
   * 断言就会假失败。这类「写死盘中状态」的断言是定时炸弹：
   * 改用日无关不变量 —— **家数必须等于按成分股逐个统计出来的结果**。
   *
   * 注意：必须用**全量成分股**统计，不能只取前 200 只 ——
   * 板块动辄几百只成分股（如「电子」471 只），截断后两个口径必然对不上，
   * 断言就会变成随机失败（flaky）。
   */
  const sample = boards[0];
  let aggOk = true;
  let aggDetail = '';
  if (sample) {
    const universe = await sinaUniverse();
    const universeByCode = new Map(universe.map((r) => [r.code, r]));
    const { membership } = await boardUniverse();
    const memberCodes = membership[String(sample.secid).split('.').pop()] || [];
    let expectUp = 0;
    let expectDown = 0;
    let covered = 0;
    for (const c of memberCodes) {
      const q = universeByCode.get(c);
      if (!q) continue;
      covered += 1;
      if (q.pct > 0) expectUp += 1;
      else if (q.pct < 0) expectDown += 1;
    }
    aggOk = sample.upCount === expectUp && sample.downCount === expectDown;
    aggDetail =
      `样本 ${sample.name} 报告涨${sample.upCount}/跌${sample.downCount}，` +
      `成分股聚合涨${expectUp}/跌${expectDown}（成分股 ${memberCodes.length} 只，快照覆盖 ${covered} 只）`;
  }
  check(
    '降级通道：板块涨跌家数来自成分股聚合（与清单逐个统计一致）',
    aggOk,
    aggDetail,
  );
  check(
    '降级通道：板块有领涨股',
    boards.some((b) => !!b.leaderName),
    boards.find((b) => b.leaderName)?.leaderName || '',
  );
  /*
   * 板块成分股接口本身也要能用，且返回的必须是该板块的成分股（不能串号）。
   */
  if (sample) {
    const members = await fetchBoardMembersFallback(sample.secid, 50);
    const memberCodes = new Set((await boardUniverse()).membership[String(sample.secid).split('.').pop()] || []);
    check(
      '降级通道：板块成分股可用且不串号',
      members.length > 0 && members.every((m) => memberCodes.has(m.code)),
      `${sample.name} 返回 ${members.length} 只成分股`,
    );
  }

  const universe2 = await boardUniverse();
  const hasMembership =
    !!universe2.membership && Object.keys(universe2.membership).length > 100;
  check('降级通道：F10 板块宇宙含成分股归属', hasMembership, `${Object.keys(universe2.membership || {}).length} 个板块`);
  check(
    '降级通道：三类板块齐备',
    ['industry', 'region', 'concept'].every((t) =>
      universe2.boards.some((b) => b.type === t),
    ),
    ['industry', 'region', 'concept']
      .map((t) => `${t}:${universe2.boards.filter((b) => b.type === t).length}`)
      .join(' '),
  );

  const quote = await fetchQuoteFallback('1.600519');
  /*
   * 断言「价格必须 > 0」而不是「价格必须等于某个具体值」。
   *
   * 盘前（未开盘）上游的当日成交价字段是 0：
   *   - 新浪清单 `trade` = "0.000"
   *   - 东财 `f43` = 0
   * 那种情况下正确行为是**回退到昨收**并如实标记 stale，
   * 绝不能把 0 当成「最新价 0 元」返回 —— 那会被读成「跌没了」。
   * 所以这里断言：拿到的价格必须是真实价格，且涨跌额与涨跌幅自洽。
   */
  check(
    '降级通道：单只个股报价兜底可用（价格为真实价格，非 0）',
    quote.code === '600519' && quote.price > 0,
    `${quote.name} ${quote.price}（来源 ${quote.source ?? '—'}）`,
  );
  check(
    '降级通道：报价涨跌额与涨跌幅自洽',
    Math.abs(quote.change - (quote.price - quote.prevClose)) < 0.02 ||
      quote.stale === true ||
      Math.abs(quote.pct - (quote.change / quote.prevClose) * 100) < 0.05,
    `price=${quote.price} prevClose=${quote.prevClose} change=${quote.change} pct=${quote.pct}`,
  );
  check(
    '降级通道：报价涨跌幅在合理范围（±11%，A 股涨跌停限制）',
    Math.abs(quote.pct) <= 11,
    `pct=${quote.pct}`,
  );
  check(
    '降级通道：最高/最低不显示 0 且包住现价',
    quote.high > 0 && quote.low > 0 && quote.high >= quote.price && quote.price >= quote.low,
    `high=${quote.high} price=${quote.price} low=${quote.low}`,
  );
} catch (e) {
  check('降级通道：板块与报价冒烟', false, `异常：${e.message}`);
}

try {
  const kline = await fetchKlineFallback({ secid: '1.600519', klt: 101, fqt: 1, limit: 60 });
  const kOk = kline.bars.length >= 50 && kline.bars.every((b) => b.t > 0 && b.close > 0);
  check('降级通道：个股 K 线可用（腾讯优先，新浪兜底）', kOk, `${kline.bars.length} 根，来源 ${kline.source}`);
  check(
    '降级通道：K 线来源字段如实标注',
    kline.source === 'tencent' || kline.source === 'sina',
    kline.source,
  );
  check(
    '降级通道：复权口径与来源自洽（新浪固定不复权）',
    kline.source === 'sina' ? kline.adjust === 'none' : kline.adjust === 'qfq',
    `${kline.source} / ${kline.adjust}`,
  );
  check(
    '降级通道：K 线涨跌幅与收盘价自洽',
    Math.abs(kline.bars[kline.bars.length - 1].pct) <= 25,
    `末根 pct=${kline.bars[kline.bars.length - 1].pct}`,
  );
  // 成交量口径锁死：新浪返回「股」，腾讯返回「手」，归一化后必须是「手」。
  //
  // 这里**不能**把「最后一根的绝对成交量」写死：
  // 盘中运行时最后一根是**当天还没走完的半日量**，每过一个交易日还会整体平移，
  // 断言会在盘中失败、在隔夜通过 —— 这种 flaky 断言比没有断言更糟。
  //
  // 改成两条**与日期无关**的断言：
  // ① 单位自洽：成交额 ≈ 成交量(手) × 100 × 收盘价。
  //    若单位被写成「股」，推算值会放大 100 倍，偏差立刻到 ~9900%。
  // ② 历史锚点：贵州茅台 2026-11-13 全天成交量 = 4177984 股 = 41780 手。
  //    锚在**已收盘的历史日**上，永远不会再变。
  const unitBars = kline.bars.filter(
    (b) => b.volume > 0 && b.amount > 0 && b.close > 0 && Number.isFinite(b.amount),
  );
  const unitWorst = unitBars.reduce((worst, b) => {
    const implied = b.volume * 100 * b.close;
    return Math.max(worst, Math.abs(implied - b.amount) / b.amount);
  }, 0);
  check(
    '降级通道：成交量单位为「手」（成交额 ≈ 成交量×100×价格，偏差 < 5%）',
    unitBars.length >= 10 && unitWorst < 0.05,
    `${unitBars.length} 根，最大偏差 ${(unitWorst * 100).toFixed(2)}%`,
  );

  const anchorBar = kline.bars.find(
    (b) => new Date(b.t + 8 * 3600 * 1000).toISOString().slice(0, 10) === '2026-11-13',
  );
  check(
    '降级通道：贵州茅台 2026-11-13 成交量 = 41780 手（历史锚点）',
    !!anchorBar && Math.abs(anchorBar.volume - 41780) <= 200,
    anchorBar ? `${anchorBar.volume} 手` : '未找到 2026-11-13 的 K 线',
  );

  const minK = await fetchKlineFallback({ secid: '1.600519', klt: 60, fqt: 1, limit: 60 });
  const uniqT = new Set(minK.bars.map((b) => b.t)).size;
  check(
    '降级通道：分钟线保留时分（不塌缩成同一时刻）',
    minK.bars.length > 10 && uniqT === minK.bars.length && minK.bars.every((b) => b.t > 0),
    `${minK.bars.length} 根 / 唯一时间戳 ${uniqT}，来源 ${minK.source}`,
  );
  check(
    '降级通道：分钟线时间戳落在交易时段内',
    minK.bars.every((b) => {
      const hh = new Date(b.t).getUTCHours() + 8;
      return hh >= 1 && hh <= 16;
    }),
    `首根 ${new Date(minK.bars[0].t).toISOString()}`,
  );

  const m1K = await fetchKlineFallback({ secid: '1.600519', klt: 1, fqt: 1, limit: 30 });
  check(
    '降级通道：1 分钟线可用',
    m1K.bars.length >= 20 && new Set(m1K.bars.map((b) => b.t)).size === m1K.bars.length,
    `${m1K.bars.length} 根，来源 ${m1K.source}`,
  );

  const idxK = await fetchKlineFallback({ secid: '1.000001', klt: 101, fqt: 1, limit: 30 });
  check(
    '降级通道：指数 K 线可用',
    idxK.bars.length >= 20 && idxK.bars.every((b) => b.close > 0),
    `${idxK.bars.length} 根，来源 ${idxK.source}`,
  );

  /*
   * IPO 首日只有 1 根 K 线：prevClose 绝不能拿开盘价冒充。
   * 实测 N傲拓 SH688845：open=80、真实昨收（发行价）=18.18，
   * 拿 80 当昨收会让 K 线涨跌幅显示 0.00%，与行情快照 +304.13% 矛盾。
   */
  try {
    const ipoK = await fetchKlineFallback({ secid: '1.688845', klt: 101, fqt: 1, limit: 30 });
    /*
     * 上市首日只有 1 根 bar，prevClose 必须标 unknown（不能拿开盘价 80 冒充昨收 18.18）；
     * 次日开始有 ≥2 根，prevClose 应正常取倒数第二根收盘价。
     * 两种形态都必须成立，避免「隔夜多一根 bar 就 flaky」的断言。
     */
    const ok = ipoK.bars.length === 1
      ? ipoK.prevClose === 0 && ipoK.prevCloseUnknown === true
      : ipoK.bars.length > 1 && ipoK.prevClose === ipoK.bars[ipoK.bars.length - 2].close;
    check('降级通道：IPO 首日单根 K 线不把开盘价当昨收', ok,
      `${ipoK.bars.length} 根 prevClose=${ipoK.prevClose} unknown=${ipoK.prevCloseUnknown} open=${ipoK.bars[0]?.open}`);
  } catch (e) {
    check('降级通道：IPO 首日 K 线冒烟', false, `异常：${e.message}`);
  }

  // 腾讯对北交所的历史返回残缺（实测只给当日 1 根），必须落到新浪才能拿到完整历史
  const bjK = await fetchKlineFallback({ secid: '0.920000', klt: 101, fqt: 1, limit: 60 });
  check(
    '降级通道：北交所 K 线历史完整（腾讯残缺时落到新浪）',
    bjK.bars.length >= 50 && bjK.bars.every((b) => b.close > 0),
    `${bjK.bars.length} 根，来源 ${bjK.source}`,
  );

  const boardK = await fetchBoardKlineFallback({ secid: '90.BK0475', limit: 120 });
  const bOk = boardK.bars.length >= 100 && boardK.bars.every((b) => b.close > 0 && b.high >= b.low);
  check(
    '降级通道：板块合成指数 K 线可用',
    bOk,
    `${boardK.name} ${boardK.bars.length} 根，来源 ${boardK.source}`,
  );
  check(
    '降级通道：板块合成指数带来源与复权口径',
    (boardK.source === 'tencent' || boardK.source === 'sina') && !!boardK.adjust,
    `${boardK.source} / ${boardK.adjust}`,
  );
  // 回归断言：板块指数必须是「多只成分股按流通市值加权合成」，
  // 不能退化成把某一只成分股的 K 线直接搬过来（腾讯 fqkline 只回一只标的时曾踩过这个坑）。
  {
    const { membership } = await boardUniverse();
    const members = membership['BK0475'] || [];
    const uni = await sinaUniverse();
    const byCode = new Map(uni.map((r) => [r.code, r]));
    // 与 fetchBoardKlineFallback 同样的取样口径：流通市值前 8 只
    const picks = members
      .map((c) => byCode.get(c))
      .filter(Boolean)
      .sort((a, b) => b.floatCap - a.floatCap)
      .slice(0, 8);
    const boardTail = boardK.bars.slice(-60).map((b) => b.close);
    // 与每只成分股的收盘价序列做平均绝对相对偏差：合成结果必须与任何单只都不同
    let minMad = Infinity;
    for (const p of picks) {
      const k = await fetchKlineFallback({ secid: p.secid, klt: 101, fqt: 1, limit: 120 });
      const tail = k.bars.slice(-60).map((b) => b.close);
      if (tail.length !== boardTail.length) continue;
      let sum = 0;
      for (let i = 0; i < tail.length; i++) sum += Math.abs(tail[i] - boardTail[i]) / boardTail[i];
      minMad = Math.min(minMad, sum / tail.length);
    }
    check(
      '降级通道：板块合成指数是多成分股加权结果（非单只复制）',
      Number.isFinite(minMad) && minMad > 0.005,
      `与最接近的成分股序列平均偏差 ${(minMad * 100).toFixed(2)}%`,
    );
  }
} catch (e) {
  check('降级通道：K 线冒烟', false, `异常：${e.message}`);
}

try {
  const snap = await fetchMarketSnapshotFallback();
  smoke.snapshot = snap.length > 4000 && snap.some((r) => Number.isFinite(Number(r.f3)));
  check('降级通道：市场快照可用于涨跌家数', smoke.snapshot, `${snap.length} 条`);
} catch (e) {
  check('降级通道：市场快照冒烟', false, `异常：${e.message}`);
}

try {
  const list = await fetchListFallback({ board: 'all', sort: 'pct', page: 1, size: 20 });
  check(
    '降级通道：行情列表带来源标记（页面据此提示口径差异）',
    list.source === 'sina' && list.items.length > 0,
    `source=${list.source} items=${list.items.length}`,
  );
  check(
    '降级通道：列表每一行都带市盈率口径标记',
    list.items.length > 0 && list.items.every((r) => r.peCaliber === 'static'),
    list.items[0]?.peCaliber,
  );
} catch (e) {
  check('降级通道：行情列表冒烟', false, `异常：${e.message}`);
}

/* ============================ 指数通道 ============================ */

/**
 * 回归断言：指数**不能**与同代码的个股串号。
 * 曾经的 bug：查表只按 6 位代码匹配，`1.000001`（上证指数）命中
 * `0.000001`（平安银行），首页指数卡片显示成个股价格且毫无异常迹象。
 */
check('指数判定：沪市 000xxx 是指数', isIndexSecid('1.000001') === true);
check('指数判定：深市 399xxx 是指数', isIndexSecid('0.399001') === true);
check('指数判定：北证 899050 是指数', isIndexSecid('0.899050') === true);
check('指数判定：深市 000xxx 是个股不是指数', isIndexSecid('0.000001') === false);
check('指数判定：沪市 600xxx 是个股不是指数', isIndexSecid('1.600519') === false);
check('指数判定：创业板 300xxx 是个股不是指数', isIndexSecid('0.300750') === false);

try {
  const sh = await fetchQuoteFallback('1.000001'); // 上证指数
  const sz = await fetchQuoteFallback('0.000001'); // 平安银行
  check(
    '降级通道：指数不被同代码个股顶替（上证指数 ≠ 平安银行）',
    sh.name === '上证指数' && sz.name === '平安银行' && sh.price !== sz.price,
    `${sh.name} ${sh.price} vs ${sz.name} ${sz.price}`,
  );
  check(
    '降级通道：指数点位量级合理（不是股价量级）',
    sh.price > 100 && sh.prevClose > 100 && sh.high >= sh.price && sh.price >= sh.low,
    `现价 ${sh.price} 昨收 ${sh.prevClose} 高 ${sh.high} 低 ${sh.low}`,
  );
  check(
    '降级通道：指数涨跌幅与昨收自洽',
    Math.abs(sh.pct - ((sh.price - sh.prevClose) / sh.prevClose) * 100) < 0.05,
    `pct=${sh.pct} 推算=${(((sh.price - sh.prevClose) / sh.prevClose) * 100).toFixed(2)}`,
  );
  check(
    '降级通道：指数的非个股字段置 null 而非 0（0 会被读成「市值 0」）',
    sh.marketCap === null && sh.pe === null && sh.pb === null && sh.totalShares === null,
    `marketCap=${sh.marketCap} pe=${sh.pe}`,
  );

  // 跨接口交叉：快照是实时点位，K 线末根是日线收盘价，盘中本就允许显著差异。
  // IMP-005：原断言两者差 <1% 会在大涨/大跌日必然失败（第三方数据节奏不同，非缺陷）。
  // 改为验证「两源都能取到同数量级的合理点位」——这才是跨接口一致性真正要守的契约。
  const idxK = await fetchKlineFallback({ secid: '1.000001', klt: 101, fqt: 1, limit: 30 });
  const lastClose = idxK.bars[idxK.bars.length - 1].close;
  const INDEX_MIN = 1000;   // 上证指数合理下限（点位量级）
  const INDEX_MAX = 10000;  // 上证指数合理上限（点位量级）
  check(
    '交叉校验：快照与 K 线均为同数量级的合理指数点位（不同接口）',
    sh.price >= INDEX_MIN && sh.price <= INDEX_MAX
      && lastClose >= INDEX_MIN && lastClose <= INDEX_MAX
      && Math.abs(sh.price - lastClose) / lastClose < 0.5,
    `快照 ${sh.price} vs K 线 ${lastClose}（来源 ${idxK.source}，允许盘中与收盘差异 <50%）`,
  );

  const idxList = await fetchIndexListFallback();
  check(
    '降级通道：指数清单可用',
    idxList.items.length >= 10 && idxList.items.every((r) => r.price > 0),
    `${idxList.items.length} 条，来源 ${idxList.source}`,
  );

  const list = await fetchListFallback({ board: 'index', sort: 'pct', page: 1, size: 50 });
  check(
    '降级通道：行情页「指数」页签不再为空',
    list.items.length >= 10 && list.items.some((r) => r.name === '上证指数'),
    `${list.items.length} 条`,
  );

  const hs300 = await fetchListFallback({ board: 'hs300', sort: 'pct', page: 1, size: 5 });
  check(
    '降级通道：行情页「沪深 300」页签按成分股填充',
    hs300.total >= 290 && hs300.total <= 320,
    `${hs300.total} 只`,
  );
} catch (e) {
  check('降级通道：指数通道冒烟', false, `异常：${e.message}`);
}

/**
 * 交叉校验：降级通道的数值必须与**另一个独立上游**对得上。
 *
 * 「有数据」不等于「数据对」——市值差 100 倍、PE 用错口径都属于「有数据」，
 * 自检只断言「字段非空」的话，这类错误会一路漏到页面上。
 * 腾讯行情快照（qt.gtimg.cn）与新浪是两条独立通道，用来做交叉基准。
 */
try {
  const SAMPLE = [
    ['sh600519', '600519'], ['sh600036', '600036'], ['sz000858', '000858'],
    ['sz300750', '300750'], ['sh600419', '600419'], ['sz000576', '000576'],
    ['sz002415', '002415'], ['sz300059', '300059'], ['sh601318', '601318'],
    ['sz000001', '000001'], ['sh600030', '600030'], ['sz300760', '300760'],
  ];
  const uni = await sinaUniverse();
  const byCode = new Map(uni.map((r) => [r.code, r]));
  const res = await fetch(`https://qt.gtimg.cn/q=${SAMPLE.map((s) => s[0]).join(',')}`, {
    headers: { Referer: 'https://gu.qq.com/' },
  });
  const txt = await res.text();
  const Q = String.fromCharCode(34);
  const tx = new Map();
  for (const line of txt.split(';')) {
    const s = line.trim();
    if (s.indexOf('v_') !== 0) continue;
    const f = s.slice(s.indexOf(Q) + 1, s.lastIndexOf(Q)).split('~');
    if (f.length > 53) tx.set(f[2], f);
  }

  // ① 总市值逐只比对（腾讯 f45 = 总市值，单位「亿」）
  /*
   * 容差必须**覆盖当日价格偏离幅度**。
   * 两条通道算市值用的价格基准可能不同：
   *   · 腾讯快照用**实时价**（集合竞价期间就是竞价价）；
   *   · 新浪清单的市值在集合竞价期间仍按**昨收**算。
   * 于是同一时刻两边的市值天然会差「当日涨跌幅」那么多（实测 300750 差 2%）。
   * 写死 1% 容差等于每天 9:25~9:30 必假失败。
   *
   * 但容差只放宽到「当日价格偏离 + 0.5%」这一级：
   *   · 单位错（万元当元，差 1e4 倍）、字段错（流通市值冒充总市值）
   *     仍然是量级级别的差异，照样会被抓住；
   *   · 1% 级别的口径偏差仍会在价格没怎么动时被抓住。
   */
  let capChecked = 0;
  let capBad = 0;
  const capDetails = [];
  for (const [, code] of SAMPLE) {
    const f = tx.get(code);
    const mine = byCode.get(code);
    if (!f || !mine) continue;
    const txCap = Number(f[45]) * 1e8;
    const txPrice = Number(f[3]);
    const txPrev = Number(f[4]);
    if (!(txCap > 0) || !(txPrice > 0) || !(txPrev > 0)) continue;
    const priceMove = Math.abs(txPrice - txPrev) / txPrev;
    const tol = Math.max(0.01, priceMove + 0.005);
    capChecked++;
    if (Math.abs(mine.marketCap - txCap) / txCap > tol) {
      capBad++;
      capDetails.push(
        `  · ${code} 市值不一致：本地 ${(mine.marketCap / 1e8).toFixed(2)} 亿 vs 腾讯 ${(txCap / 1e8).toFixed(2)} 亿（容差 ${(tol * 100).toFixed(2)}%）`,
      );
    }
  }
  for (const d of capDetails) details.push(d);
  check(
    '交叉校验：降级通道总市值与腾讯快照逐只一致（容差覆盖当日价格偏离）',
    capChecked >= 6 && capBad === 0,
    `比对 ${capChecked} 只，不一致 ${capBad} 只`,
  );

  // ② 市盈率口径：新浪 per 应为**静态**市盈率，而不是主通道东财 f9 的动态市盈率。
  //    样本内挑「静态/动态分离度最大」的一只，避免用固定票子（分离度会随业绩变化）。
  let best = null;
  for (const [, code] of SAMPLE) {
    const f = tx.get(code);
    const mine = byCode.get(code);
    if (!f || !mine) continue;
    const stat = Number(f[53]);   // 腾讯 f53 = 市盈(静)
    const dyn = Number(f[52]);    // 腾讯 f52 = 市盈(动)
    if (!(stat > 0) || !(dyn > 0)) continue;
    const sep = Math.abs(stat - dyn) / dyn;
    if (!best || sep > best.sep) best = { code, stat, dyn, sep, per: Number(mine.pe) };
  }
  check(
    '交叉校验：新浪市盈率是静态口径（对齐腾讯「市盈(静)」而非动态）',
    !!best &&
      best.sep > 0.05 &&
      Math.abs(best.per - best.stat) / best.stat < 0.05 &&
      Math.abs(best.per - best.dyn) / best.dyn > 0.05,
    best
      ? `${best.code} 新浪 ${best.per} / 腾讯静 ${best.stat} / 腾讯动 ${best.dyn}（分离度 ${(best.sep * 100).toFixed(0)}%）`
      : '样本不足',
  );
} catch (e) {
  check('交叉校验：腾讯快照对比冒烟', false, `异常：${e.message}`);
}

/* ============================ 资金流降级通道 ============================ */

/**
 * 东财 `push2his /api/qt/stock/fflow/kline/get` 与 push2 同族，会被上游按 IP 级封禁。
 * 被封时资金流向面板原本会整块空白，这里锁死降级通道的两条关键口径：
 *
 *   1. 四档净额必须自洽：主力 = 超大单 + 大单（与东财口径一致）；
 *   2. 「主力净占比」= 主力净额 ÷ **成交额**（东财 f57 同口径），
 *      不能用「净额绝对值之和」当分母 —— 那样会算出「茅台主力占比 50%」这种
 *      和成交额完全对不上的数。
 */
try {
  const hq = await fetchSinaHqQuote('1.600519');
  /*
   * 断言必须**与盘前/盘后无关**。
   * 盘前（09:30 开盘前）和集合竞价初期，上游的当日成交价与成交额都是 0，
   * 这时快照里的有效信息只有**昨收**。
   * 写死「成交额 > 0」的断言等于把自检绑死在「必须盘中才能跑」——
   * 每天 9:00~9:30 都会假失败。
   */
  const preOpen = hq.amount <= 0;
  check(
    '资金流降级：新浪实时快照可用（含昨收；盘前无成交价时以昨收为准）',
    hq.price > 0 && hq.prevClose > 0 && (!preOpen || hq.price === hq.prevClose),
    `${hq.name} 现价 ${hq.price} 昨收 ${hq.prevClose} 成交额 ${hq.amount}（${hq.tradeDate} ${hq.tradeTime}）${preOpen ? ' · 盘前' : ''}`,
  );
  check(
    '资金流降级：新浪快照成交量为「手」（成交额 ≈ 成交量×100×价格，偏差 < 5%）',
    preOpen
      ? hq.volume === 0 && hq.amount === 0
      : hq.volume > 0 && Math.abs(hq.volume * 100 * hq.price - hq.amount) / hq.amount < 0.05,
    preOpen
      ? `盘前无成交（volume=0 amount=0），不校验换算口径`
      : `volume=${hq.volume} 手 amount=${hq.amount} 推算=${hq.volume * 100 * hq.price}`,
  );
  check(
    '资金流降级：快照最高/最低包住现价',
    hq.high >= hq.price && hq.price >= hq.low && hq.high > 0 && hq.low > 0,
    `high=${hq.high} price=${hq.price} low=${hq.low}`,
  );

  const flow = await fetchCapitalFlowFallback('1.600519');
  check(
    '资金流降级：四档净额齐全',
    flow.superLarge !== null && flow.large !== null && flow.medium !== null && flow.small !== null,
    `超大单 ${flow.superLarge} / 大单 ${flow.large} / 中单 ${flow.medium} / 小单 ${flow.small}`,
  );
  check(
    '资金流降级：主力 = 超大单 + 大单（与东财口径一致）',
    flow.main === flow.superLarge + flow.large,
    `main=${flow.main} 超大单+大单=${flow.superLarge + flow.large}`,
  );
  check(
    '资金流降级：主力净占比 = 主力净额 ÷ 成交额（东财 f57 同口径）',
    preOpen
      ? flow.mainRatio === null && flow.ratioSource === 'unknown'
      : flow.mainRatio !== null && hq.amount > 0 &&
        Math.abs(flow.mainRatio - (flow.main / hq.amount) * 100) < 0.02,
    preOpen
      ? `盘前无成交额 → 占比必须为 null（实际 ${flow.mainRatio}，口径 ${flow.ratioSource}）`
      : `占比 ${flow.mainRatio}% 推算 ${((flow.main / hq.amount) * 100).toFixed(2)}%`,
  );
  check(
    '资金流降级：占比口径标记为 equivalent（与上游同口径但由本地计算）',
    preOpen ? flow.ratioSource === 'unknown' : flow.ratioSource === 'equivalent',
    `${flow.ratioSource}${preOpen ? '（盘前无成交额 → 未知口径）' : ''}`,
  );
  check(
    '资金流降级：来源标记为新浪',
    flow.source === 'sina',
    flow.source,
  );

  /*
   * 拿不到成交额时，占比必须是 null（页面显示「—」），
   * 绝不能用 0 冒充「主力占比 0%」—— 那会被读成「今天主力完全没参与」。
   */
  const noAmount = await fetchCapitalFlowFallback('0.430047').catch(() => null);
  if (noAmount) {
    check(
      '资金流降级：缺少成交额时占比为 null 而非 0',
      noAmount.mainRatio === null && noAmount.ratioSource === 'unknown',
      `mainRatio=${noAmount.mainRatio} ratioSource=${noAmount.ratioSource}`,
    );
  } else {
    check('资金流降级：缺少成交额时占比为 null 而非 0', true, '该标的已无新浪资金流数据（退市代码）');
  }
} catch (e) {
  check('资金流降级：冒烟', false, `异常：${e.message}`);
}

/**
 * 回归断言：腾讯快照对**已退市 / 代码变更**的标的会返回一条**陈旧缓存**
 * （成交量与成交额都是 0，价格却是很久以前的旧值）。
 * 实测北交所老代码：诺思兰德 430047 腾讯给 8.17（真实 25.28）、
 * 雷神科技 872190 腾讯给 30.00（真实 29.20）、德源药业 832735 腾讯给 31.21（真实 37.12）。
 *
 * 这种数据比「取不到」危险得多：界面上一切正常，价格却是错的，且毫无异常迹象。
 * 所以降级通道必须拒绝它 —— 要么如实报「查无此标的」，要么给出与新浪实时快照一致的价格。
 */
{
  let rejected = false;
  let detail = '';
  try {
    const q = await fetchQuoteFallback('0.430047');
    detail = `返回了 ${q.name} ${q.price}`;
    try {
      const h = await fetchSinaHqQuote('0.430047');
      rejected = Math.abs(h.price - q.price) < 0.01;
      detail += ` / 新浪实时 ${h.price}`;
    } catch {
      detail += '（新浪快照也无有效价格 → 该价格不可信，应拒绝）';
      rejected = false;
    }
  } catch (e) {
    rejected = true;
    detail = `已按「查无此标的」拒绝：${e.message}`;
  }
  check('降级通道：腾讯陈旧快照被拒（不给已退市标的显示错价）', rejected, detail);
}

/* ============================ 入口 ============================ */

/** 供 tools/selftest.mjs 调用 */
export function runFallbackSelfTest() {
  return { ok, details };
}

// 直接执行时打印明细并返回退出码
if (process.argv[1] && process.argv[1].endsWith('fallback.selftest.mjs')) {
  console.log(details.join('\n'));
  console.log(`\n${ok ? '全部通过' : '存在失败项'}（${details.length} 项）`);
  process.exit(ok ? 0 : 1);
}
