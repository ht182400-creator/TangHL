/**
 * 糖葫芦 Web 版 · 布局引擎 —— 自检
 * ------------------------------------------------------------------
 * 不引入任何测试框架：所有断言写在本函数内，返回逐条结果。
 * 覆盖：
 *   1. 全量排法数 === 39（含各格数分布）
 *   2. 每种排法的单元格数量 === count 且面积和 ≈ 1
 *   3. buildTree → rectsOf 的窗格数 === count 且互不重叠
 *   4. compileSlots 能把 rectsOf 的槽位还原为等价树（面积与 pane 顺序一致）
 *   5. 模板存取往返
 */

import {
  ALL_ARRANGEMENT_COUNTS,
  arrangementsForCount,
  allArrangements,
  arrangementKey,
  cellsOf,
  DEFAULT_ARRANGEMENT,
  LAYOUT_CONST,
} from './arrangements';
import {
  buildTree,
  compileSlots,
  countPanes,
  decompile,
  makePane,
  rectsOf,
  updateRatio,
  type LayoutNode,
  type PaneNode,
  type Slot,
} from './tree';
import { templateStore } from './templates';
import { DEFAULT_PANE_SYMBOLS, defaultSymbolAt } from './defaultSymbols';
import { displayCode } from '../core/secid';
import { featureLabel } from '../core/features';
import { RRG_TRAIL_DAYS } from '../market/rrg';
import { MINI_RRG_TRAIL_DAYS } from '../market/rrgMini';
import { TIERS as SERVER_TIERS } from '../../server/tiers.mjs';

/** 自测用的容器尺寸（像素） */
const BOX_W = 1000;
const BOX_H = 600;

/** 生成带唯一 componentKey 的窗格工厂 */
function makeMk(prefix = 'p'): (i: number) => PaneNode {
  return (i: number) => ({
    k: 'pane',
    componentKey: `${prefix}${i}`,
    args: null,
    id: `${prefix}-${i}`,
  });
}

/** 按阅读顺序（先上后下、先左后右）排序 */
function readingOrder<T extends { x: number; y: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => (Math.abs(a.y - b.y) > 1e-6 ? a.y - b.y : a.x - b.x));
}

/** 面积 */
function area(w: number, h: number): number {
  return w * h;
}

/** 两个矩形是否重叠（容差 tol） */
function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  tol = 1e-6,
): boolean {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > tol && oy > tol;
}

/**
 * 运行布局引擎自检。
 * @returns ok 是否全部通过；details 为逐条断言说明。
 */
export function runLayoutSelfTest(): { ok: boolean; details: string[] } {
  const details: string[] = [];
  let ok = true;

  const pass = (msg: string): void => {
    details.push(`PASS · ${msg}`);
  };
  const fail = (msg: string): void => {
    details.push(`FAIL · ${msg}`);
    ok = false;
  };
  const check = (cond: boolean, msg: string): boolean => {
    if (cond) pass(msg);
    else fail(msg);
    return cond;
  };

  /* ---------------- 1. 排法枚举 ---------------- */
  const all = allArrangements(LAYOUT_CONST.MAX_WINDOWS);
  check(all.length === 39, `排法总数 39（实际 ${all.length}）`);

  // 各格数的排法数量分布
  const dist = ALL_ARRANGEMENT_COUNTS.map((expected, i) => {
    const n = i + 1;
    const got = arrangementsForCount(n, LAYOUT_CONST.MAX_WINDOWS).length;
    return got === expected ? null : `n=${n} 期望 ${expected} 实际 ${got}`;
  }).filter((x): x is string => x !== null);
  check(
    dist.length === 0,
    dist.length ? `各格数排法分布不符：${dist.join('；')}` : '各格数排法分布与原版一致（1→1,2→2,…,16→2）',
  );

  // label 撞车坑：n=6 的 `2×3` 同时对应 [3,3] 与 [2,2,2]，必须用复合键区分
  const six = arrangementsForCount(6, LAYOUT_CONST.MAX_WINDOWS);
  const dup = six.filter((a) => a.label === '2×3');
  const keys = new Set(six.map((a, i) => arrangementKey(a, i)));
  check(
    dup.length === 2 && keys.size === six.length,
    `label 撞车可用复合键区分（2×3 出现 ${dup.length} 次，复合键 ${keys.size} 个）`,
  );

  /* ---------------- 2. 单元格几何 ---------------- */
  let cellBad = 0;
  let areaBad = 0;
  for (const arr of all) {
    const cells = cellsOf(arr);
    if (cells.length !== arr.count) cellBad++;
    const sum = cells.reduce((acc, c) => acc + area(c.w, c.h), 0);
    if (Math.abs(sum - 1) > 1e-9) areaBad++;
  }
  check(cellBad === 0, `每种排法的单元格数量 === count（异常 ${cellBad} 种）`);
  check(areaBad === 0, `每种排法的单元格面积和 ≈ 1（异常 ${areaBad} 种）`);

  /* ---------------- 3. 建树 + 矩形不重叠 ---------------- */
  let paneBad = 0;
  let overlapBad = 0;
  for (const arr of all) {
    const tree = buildTree(arr, makeMk());
    const { panes } = rectsOf(tree, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    if (panes.length !== arr.count) paneBad++;
    for (let i = 0; i < panes.length; i++) {
      for (let j = i + 1; j < panes.length; j++) {
        if (rectsOverlap(panes[i], panes[j])) overlapBad++;
      }
    }
  }
  check(paneBad === 0, `buildTree → rectsOf 的窗格数 === count（异常 ${paneBad} 种）`);
  check(overlapBad === 0, `rectsOf 产出的窗格互不重叠（重叠 ${overlapBad} 处）`);

  /* ---------------- 4. compileSlots 还原等价树 ---------------- */
  let rtFail = 0;
  let rtNotSliceable = 0;
  const rtDetails: string[] = [];
  for (const arr of all) {
    const tree = buildTree(arr, makeMk());
    const { panes } = rectsOf(tree, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    const slots: Slot[] = panes.map((p) => ({
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      componentKey: p.node.componentKey,
      args: p.node.args ?? null,
    }));

    const res = compileSlots(slots);
    if (!res.ok) {
      rtNotSliceable++;
      rtDetails.push(`${arr.label}:${res.reason}`);
      continue;
    }

    const back = rectsOf(res.node, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W);
    if (back.panes.length !== arr.count) {
      rtFail++;
      rtDetails.push(`${arr.label}:窗格数不符`);
      continue;
    }

    // 逐窗格按 componentKey 对齐，比较面积与位置
    const byKey = new Map(back.panes.map((p) => [p.node.componentKey, p]));
    let matched = true;
    for (const p of panes) {
      const q = byKey.get(p.node.componentKey);
      if (!q) {
        matched = false;
        break;
      }
      const tol = 1e-6 + 1e-9 * Math.max(1, area(p.w, p.h));
      if (
        Math.abs(area(p.w, p.h) - area(q.w, q.h)) > tol ||
        Math.abs(p.x - q.x) > 1e-6 ||
        Math.abs(p.y - q.y) > 1e-6
      ) {
        matched = false;
        break;
      }
    }
    if (!matched) {
      rtFail++;
      rtDetails.push(`${arr.label}:几何不一致`);
      continue;
    }

    // 阅读顺序（pane 顺序）一致
    const srcOrder = readingOrder(panes).map((p) => p.node.componentKey).join(',');
    const dstOrder = readingOrder(back.panes).map((p) => p.node.componentKey).join(',');
    if (srcOrder !== dstOrder) {
      rtFail++;
      rtDetails.push(`${arr.label}:pane 顺序不一致`);
    }
  }
  check(
    rtFail === 0 && rtNotSliceable === 0,
    rtFail === 0 && rtNotSliceable === 0
      ? 'compileSlots 能把 rectsOf 的槽位还原为等价树（面积与 pane 顺序一致）'
      : `compileSlots 还原失败 ${rtFail} 种 / 不可切片 ${rtNotSliceable} 种：${rtDetails.slice(0, 6).join('；')}`,
  );

  /* ---------------- 5. decompile / updateRatio ---------------- */
  const decomp = decompile(buildTree(DEFAULT_ARRANGEMENT, makeMk()));
  const decompArea = decomp.reduce((acc, s) => acc + area(s.w, s.h), 0);
  check(
    decomp.length === DEFAULT_ARRANGEMENT.count && Math.abs(decompArea - 1) < 1e-9,
    `decompile 输出归一化槽位（${decomp.length} 个，面积和 ${decompArea.toFixed(6)}）`,
  );

  const tree0 = buildTree(DEFAULT_ARRANGEMENT, makeMk());
  const firstSplit = rectsOf(tree0, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W).splits[0];
  const updated = updateRatio(tree0, firstSplit.node.id, 0.9);
  const after = rectsOf(updated, 0, 0, BOX_W, BOX_H, LAYOUT_CONST.SPLIT_W).splits[0];
  check(
    after.node.ratio === 0.9 && tree0 !== updated,
    'updateRatio 不可变更新并裁剪比例',
  );

  /* ---------------- 6. 模板存取往返 ---------------- */
  const store = templateStore();
  const tplTree = buildTree(DEFAULT_ARRANGEMENT, makeMk());
  let tplId = '';
  try {
    const saved = store.save('自测布局', tplTree);
    tplId = saved.id;
    const got = store.get(saved.id);
    check(
      !!got && got.name === '自测布局' && got.tree.k === 'split' && got.id === saved.id,
      '模板保存后可读取（name / tree / id 一致）',
    );
    check(
      store.list().some((t) => t.id === saved.id),
      '模板列表包含新模板',
    );
    store.rename(saved.id, '自测布局-改名');
    check(
      store.get(saved.id)?.name === '自测布局-改名',
      '模板改名生效',
    );
    store.remove(saved.id);
    check(store.get(saved.id) === undefined, '模板删除生效');
  } finally {
    if (tplId) store.remove(tplId);
  }

  /* ---------------- 7. K 线窗格标的互不相同 ---------------- */
  /*
   * 本轮用户反馈：「为何会有这么多 k 线图都是一样的」。
   * 根因：建树时所有 K 线窗格的 args 都是 null，渲染统一 fallback 到写死的
   * `1.600519`，于是 16 格布局里 12 张图一模一样、标题也全是「K 线」。
   * 现在建树时按窗格序号分配互不相同的标的。
   */
  const symPool = DEFAULT_PANE_SYMBOLS.map((s) => s.secid);
  check(symPool.length > 0, `默认标的池非空（${symPool.length} 个）`);
  check(
    new Set(symPool).size === symPool.length,
    `默认标的池无重复 secid（${symPool.length} → ${new Set(symPool).size}）`,
  );
  check(
    new Set(DEFAULT_PANE_SYMBOLS.map((s) => s.name)).size === DEFAULT_PANE_SYMBOLS.length,
    '默认标的池无重复名称',
  );
  check(
    DEFAULT_PANE_SYMBOLS.every((s) => !!s.name && !!s.secid),
    '默认标的都有名称与 secid',
  );
  check(
    DEFAULT_PANE_SYMBOLS.every((s) => !displayCode(s.secid).includes('.')),
    '默认标的展示代码不泄露内部分隔符',
  );
  check(defaultSymbolAt(0).secid === symPool[0], 'defaultSymbolAt(0) 取池首');
  check(symPool.includes(defaultSymbolAt(999).secid), 'defaultSymbolAt 越界回绕到池内');
  check(symPool.includes(defaultSymbolAt(-1).secid), 'defaultSymbolAt 负数回绕到池内');

  // 复刻布局页的建树逻辑，断言多窗格时标的互不相同
  const buildWithSymbols = (count: number): LayoutNode => {
    const arr = arrangementsForCount(count, LAYOUT_CONST.MAX_WINDOWS)[0];
    let klineSeq = 0;
    return buildTree(arr, (i) => {
      const key = (['kline', 'kline', 'listChart', 'heatmap', 'rrg'] as const)[i] ?? 'kline';
      if (key !== 'kline') return makePane(key, null);
      const sym = defaultSymbolAt(klineSeq++);
      return makePane(key, { secid: sym.secid, name: sym.name });
    });
  };

  const collectPanes = (root: LayoutNode): PaneNode[] =>
    root.k === 'pane' ? [root] : [...collectPanes(root.first), ...collectPanes(root.second)];

  for (const count of [4, 8, 16]) {
    const tree = buildWithSymbols(count);
    const klines = collectPanes(tree).filter((p) => p.componentKey === 'kline');
    const secids = klines.map((p) => String((p.args as Record<string, unknown>)?.secid ?? ''));
    check(
      secids.every((s) => !!s) && new Set(secids).size === secids.length,
      `${count} 格布局的 K 线窗格标的互不相同（${klines.length} 个窗格 / ${new Set(secids).size} 个标的）`,
    );
    check(
      klines.every((p) => !!String((p.args as Record<string, unknown>)?.name ?? '')),
      `${count} 格布局每个 K 线窗格都有名称（标题可显示）`,
    );
    check(countPanes(tree) === count, `${count} 格布局窗格总数正确`);
  }

  // 16 格布局的窗格矩形不越界
  const rects16 = rectsOf(buildWithSymbols(16), 0, 0, 1200, 800, LAYOUT_CONST.SPLIT_W).panes;
  const oob = rects16.filter(
    (r) => r.x < -0.01 || r.y < -0.01 || r.x + r.w > 1200.01 || r.y + r.h > 800.01,
  );
  check(oob.length === 0, `16 格布局的窗格矩形不越界（异常 ${oob.length} 个）`);

  /* ---------------- 8. rrg 门控文案由档位表推导 ---------------- */
  /*
   * 本轮用户反馈：「相对轮动提示需要 Pro 会员，我现在已经是 Pro+ 会员权限了」。
   * 根因：布局页的 RRG 窗格里写死了「相对轮动需要 Pro 会员」，
   * 既不查当前档位也不查 features —— 文案与真实权限脱钩。
   * 事实：官网权益表里 `rrg` 属于 Pro+ 档，Pro 档没有。
   */
  const pro = SERVER_TIERS.find((t) => t.id === 'pro')!;
  const proPlus = SERVER_TIERS.find((t) => t.id === 'pro_plus')!;
  const ultra = SERVER_TIERS.find((t) => t.id === 'ultra')!;
  check(!pro.quota.features.includes('rrg'), 'Pro 档不含 rrg（锁定文案不能写 Pro）');
  check(proPlus.quota.features.includes('rrg'), 'Pro+ 档含 rrg');
  check(ultra.quota.features.includes('rrg'), 'Ultra 档含 rrg');

  const firstWithRrg = SERVER_TIERS.find((t) => t.quota.features.includes('rrg'));
  check(
    firstWithRrg?.id === 'pro_plus',
    `rrg 的最低可用档位是 Pro+（实际 ${firstWithRrg?.name ?? '无'}）`,
  );
  check(firstWithRrg?.name !== 'Pro', 'rrg 锁定文案不会被写成 Pro');
  check(featureLabel('rrg') === '相对轮动', 'rrg 有中文名（界面不显示内部 id）');

  // 每个 feature 都必须能推导出最低档位，否则锁定文案无法生成
  const allFeatures = [...new Set(SERVER_TIERS.flatMap((t) => t.quota.features as string[]))] as string[];
  const noTier = allFeatures.filter((f) => !SERVER_TIERS.some((t) => t.quota.features.includes(f)));
  check(noTier.length === 0, `所有 feature 都能推导出最低档位（异常：${noTier.join(',')}）`);

  /* ---------------- 9. RRG 尾迹裁剪（防止再次糊成一团） ---------------- */
  /*
   * 官网 live 层 off-rrg_live.js 有 `days` 参数：尾迹只画「头部往前
   * days/frames × 全程」这一段（Lt = clamp(days/f, 0, 1)）。
   * 我们引擎早期漏实现，250 天完整轨迹全画出来 → 窗格里糊成一团。
   * 这里锁死两条：官网默认 5 天；迷你 RRG 的默认尾迹必须是有限值（不能等于全部）。
   */
  check(RRG_TRAIL_DAYS === 5, `官网默认尾迹天数 = 5（实际 ${RRG_TRAIL_DAYS}）`);
  check(
    Number.isFinite(MINI_RRG_TRAIL_DAYS) &&
      MINI_RRG_TRAIL_DAYS > 0 &&
      MINI_RRG_TRAIL_DAYS <= 30 &&
      Number.isInteger(MINI_RRG_TRAIL_DAYS),
    `迷你 RRG 默认尾迹 ${MINI_RRG_TRAIL_DAYS} 天（必须是 1~30 的整数，不能退化成「全部」）`,
  );

  return { ok, details };
}
