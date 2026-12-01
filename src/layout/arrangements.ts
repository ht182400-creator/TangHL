/**
 * 糖葫芦 Web 版 · 布局引擎 —— 排法枚举与单元格几何
 * ------------------------------------------------------------------
 * 对应原版「多窗口超级图表」的排法生成器：
 *  原版把 1~16 个窗格切成 39 种固定排法，供布局选择器展示。
 *  本文件是纯函数模块，不依赖 DOM / 浏览器 API。
 */

/** 一种排法（不含 bigLeft 时的 rows 才有意义） */
export interface Arrangement {
  /** 窗格总数 */
  count: number;
  /** 展示名，如 `2×3` / `主图+2` / `5格` */
  label: string;
  /**
   * 每行格数。
   *  - 普通排法：rows 求和 === count
   *  - bigLeft 排法：主图 + 右侧竖排，rows 为空数组（几何由 bigLeft 决定）
   */
  rows: number[];
  /** 是否「主图+N」布局（左 62% 大图 + 右侧 N 格竖排） */
  bigLeft: boolean;
}

/**
 * 布局引擎的交互常量（与原版一一对应）
 * - SPLIT_W        分隔条宽度（px）
 * - MAX_WINDOWS    最多窗格数
 * - RATIO_MIN/MAX  拖拽分隔条时比例的上下限
 * - BIG_LEFT_RATIO 主图布局的大图占比
 * - MIN_SLOT       窗格最小占比
 * - GRID_STEP      拖拽时吸附网格步长
 * - EDGE_HIT       命中测试的边缘容差
 * - CORNER_HIT     命中测试的角点容差
 * - SNAP_THRESHOLD 吸附阈值
 * - SNAP_TARGETS   吸附目标比例
 * - STRETCH_TOL    槽位拉伸吸附容差
 */
export const LAYOUT_CONST: {
  SPLIT_W: number;
  MAX_WINDOWS: number;
  RATIO_MIN: number;
  RATIO_MAX: number;
  BIG_LEFT_RATIO: number;
  MIN_SLOT: number;
  GRID_STEP: number;
  EDGE_HIT: number;
  CORNER_HIT: number;
  SNAP_THRESHOLD: number;
  SNAP_TARGETS: number[];
  STRETCH_TOL: number;
} = {
  SPLIT_W: 4,
  MAX_WINDOWS: 16,
  RATIO_MIN: 0.05,
  RATIO_MAX: 0.95,
  BIG_LEFT_RATIO: 0.62,
  MIN_SLOT: 0.05,
  GRID_STEP: 0.05,
  EDGE_HIT: 8,
  CORNER_HIT: 14,
  SNAP_THRESHOLD: 0.015,
  SNAP_TARGETS: [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1],
  STRETCH_TOL: 0.02,
};

/**
 * 各格数对应的排法数量（原版分布，合计 39）。
 * 索引 i 对应格数 i+1。
 */
export const ALL_ARRANGEMENT_COUNTS: readonly number[] = [
  1, 2, 4, 4, 3, 4, 2, 4, 2, 2, 1, 3, 1, 2, 2, 2,
];

/** 默认预设布局（2 行：上 2 格 + 下 3 格） */
export const DEFAULT_ARRANGEMENT: Arrangement = {
  count: 5,
  label: '默认布局1',
  rows: [2, 3],
  bigLeft: false,
};

/**
 * 枚举某个格数下的所有排法。
 *
 * 生成规则（严格对齐原版，共 39 种 / cap=16）：
 *  1. 近方形切分：l = min(4, max(1, ceil(sqrt(n))))，从 n 开始每次减 l 分行，
 *     余数并入最后一行；n%l===0 时 label = `${n/l}×${l}`，否则 label = `${n}格`。
 *  2. 整齐行列：对 i∈[2,4]，若 n%i===0 则 f=n/i：
 *     - f<=8 时加入 `i` 行 × 每行 `f` 格，label `${f}×${i}`；
 *     - i!==f && f∈[2,4] && i<=8 时再加入 `f` 行 × 每行 `i` 格，label `${i}×${f}`。
 *  3. n<=4 时加入单行 `[n]`，label `1×${n}`。
 *  4. n<=6 时加入单列 `[1,1,...]`，label `${n}×1`。
 *  5. 3<=n<=9 时加入「主图+N」，label `主图+${n-1}`。
 *  去重键：bigLeft ? 'big' : rows.join(',')。
 */
export function arrangementsForCount(
  n: number,
  cap: number = LAYOUT_CONST.MAX_WINDOWS,
): Arrangement[] {
  const out: Arrangement[] = [];
  const seen = new Set<string>();

  const push = (a: Arrangement): void => {
    const key = a.bigLeft ? 'big' : a.rows.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(a);
  };

  if (!Number.isFinite(n) || n < 1 || n > cap) return out;
  const total = Math.floor(n);

  /* 规则 1：近方形切分 */
  const l = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(total))));
  const nearRows: number[] = [];
  let rest = total;
  while (rest > 0) {
    const take = Math.min(l, rest);
    nearRows.push(take);
    rest -= take;
  }
  push({
    count: total,
    label: total % l === 0 ? `${total / l}×${l}` : `${total}格`,
    rows: nearRows,
    bigLeft: false,
  });

  /* 规则 2：整齐行列
   * 注意：这里的 label 是「列数×行数」，与规则 1 的「行数×列数」相反，
   * 这正是原版会出现 label 撞车的原因（n=6 的 `2×3` 既可能是 [3,3] 也可能是 [2,2,2]）。
   * 两条分支互为转置，故条件里带 i!==f（否则两条分支会生成同一份 rows 被去重掉）。 */
  for (let i = 2; i <= 4; i++) {
    if (total % i !== 0) continue;
    const f = total / i;
    if (f <= 8) {
      push({
        count: total,
        label: `${f}×${i}`,
        rows: new Array<number>(i).fill(f),
        bigLeft: false,
      });
    }
    if (i !== f && f >= 2 && f <= 4 && i <= 8) {
      push({
        count: total,
        label: `${i}×${f}`,
        rows: new Array<number>(f).fill(i),
        bigLeft: false,
      });
    }
  }

  /* 规则 3：单行 */
  if (total <= 4) {
    push({ count: total, label: `1×${total}`, rows: [total], bigLeft: false });
  }

  /* 规则 4：单列 */
  if (total <= 6) {
    push({
      count: total,
      label: `${total}×1`,
      rows: new Array<number>(total).fill(1),
      bigLeft: false,
    });
  }

  /* 规则 5：主图 + N */
  if (total >= 3 && total <= 9) {
    push({
      count: total,
      label: `主图+${total - 1}`,
      rows: [],
      bigLeft: true,
    });
  }

  return out;
}

/** 枚举 1..cap 的全部排法（cap=16 时恰好 39 种） */
export function allArrangements(cap: number = LAYOUT_CONST.MAX_WINDOWS): Arrangement[] {
  const out: Arrangement[] = [];
  for (let n = 1; n <= cap; n++) out.push(...arrangementsForCount(n, cap));
  return out;
}

/**
 * 排法的复合键。
 * 原版里 n=6 的 `2×3` 既可能是 [3,3] 也可能是 [2,2,2]（n=12 的 `3×4` 同理），
 * 因此任何「按 label 找排法」的逻辑都必须带索引，不能只看 label。
 */
export function arrangementKey(arr: Arrangement, index: number): string {
  return `${arr.label}#${index}`;
}

/**
 * 排法 → 归一化单元格几何（宽高之和为 1，坐标原点在左上角）。
 * - bigLeft：首格 {0,0,.62,1}，其余 count-1 格在右侧竖排（每格高度 1/(count-1)，
 *   保证整块铺满、总面积为 1）。
 * - 普通：第 n 行有 s=rows[n] 格，每格宽 1/s、高 1/行数。
 */
export function cellsOf(arr: Arrangement): { x: number; y: number; w: number; h: number }[] {
  if (arr.bigLeft) {
    const side = Math.max(1, arr.count - 1);
    const cells: { x: number; y: number; w: number; h: number }[] = [
      { x: 0, y: 0, w: LAYOUT_CONST.BIG_LEFT_RATIO, h: 1 },
    ];
    for (let r = 0; r < side; r++) {
      cells.push({
        x: LAYOUT_CONST.BIG_LEFT_RATIO,
        y: r / side,
        w: 1 - LAYOUT_CONST.BIG_LEFT_RATIO,
        h: 1 / side,
      });
    }
    return cells;
  }

  const rows = arr.rows.length ? arr.rows : [arr.count];
  const C = rows.length;
  const cells: { x: number; y: number; w: number; h: number }[] = [];
  for (let n = 0; n < C; n++) {
    const s = Math.max(1, rows[n]);
    for (let r = 0; r < s; r++) {
      cells.push({
        x: r / s,
        y: n / C,
        w: 1 / s,
        h: C ? 1 / C : 1,
      });
    }
  }
  return cells;
}
