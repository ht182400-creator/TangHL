/**
 * 糖葫芦 Web 版 · 布局引擎 —— 二叉分割树
 * ------------------------------------------------------------------
 * 对应原版「多窗口超级图表」的核心数据结构：
 *  每个窗格是一个 PaneNode，每条分隔条是一个 SplitNode，整棵树是二叉树。
 *  原版的交互：
 *    - 拖拽分隔条 → 改 SplitNode.ratio
 *    - 拖拽窗格   → 反解成新的二叉树（compileSlots）
 *    - 保存模板   → 序列化整棵树
 *  本文件是纯函数模块，不依赖 DOM。
 */

import { LAYOUT_CONST, type Arrangement } from './arrangements';

/* ------------------------------------------------------------------ */
/* 节点定义                                                             */
/* ------------------------------------------------------------------ */

/** 叶子：一个窗格 */
export interface PaneNode {
  k: 'pane';
  /** 组件标识，如 `chart` / `listChart` */
  componentKey: string;
  /** 组件参数 */
  args?: Record<string, unknown> | null;
  /** 唯一 id */
  id: string;
}

/** 分支：一条分隔条 */
export interface SplitNode {
  k: 'split';
  /** horizontal = 左右切；vertical = 上下切 */
  axis: 'horizontal' | 'vertical';
  first: LayoutNode;
  second: LayoutNode;
  id: string;
  /** first 占整体的比例，构造与更新时都会 clamp 到 [RATIO_MIN, RATIO_MAX] */
  ratio: number;
}

export type LayoutNode = PaneNode | SplitNode;

/**
 * 统计布局里的窗格数量。
 * 会员配额「多图 K 线窗口」就是按这个数算的。
 */
export function countPanes(root: LayoutNode): number {
  if (root.k === 'pane') return 1;
  return countPanes(root.first) + countPanes(root.second);
}

/* ------------------------------------------------------------------ */
/* id 生成（自增计数器 + 时间戳，保证稳定唯一）                          */
/* ------------------------------------------------------------------ */

let idSeq = 0;

/** 生成一个稳定唯一的节点 id */
export function nextNodeId(prefix = 'n'): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq.toString(36)}`;
}

/** 比例裁剪到 [RATIO_MIN, RATIO_MAX] */
export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return LAYOUT_CONST.RATIO_MIN;
  return Math.min(
    LAYOUT_CONST.RATIO_MAX,
    Math.max(LAYOUT_CONST.RATIO_MIN, ratio),
  );
}

/** 创建一个窗格节点 */
export function makePane(
  componentKey: string,
  args?: Record<string, unknown> | null,
  id?: string,
): PaneNode {
  return { k: 'pane', componentKey, args: args ?? null, id: id ?? nextNodeId('pane') };
}

/** 创建一个分隔条节点（ratio 会被裁剪） */
export function makeSplit(
  axis: 'horizontal' | 'vertical',
  first: LayoutNode,
  second: LayoutNode,
  ratio: number,
  id?: string,
): SplitNode {
  return {
    k: 'split',
    axis,
    first,
    second,
    id: id ?? nextNodeId('split'),
    ratio: clampRatio(ratio),
  };
}

/* ------------------------------------------------------------------ */
/* 插入窗格                                                            */
/* ------------------------------------------------------------------ */

/**
 * 在指定窗格旁边插入一个新窗格。
 * ------------------------------------------------------------------
 * 官网「自定义并保存」里有「添加面板」：挑一个组件放进来，
 * 新窗格**落在空位上**（把选中的那一格劈成两半）。
 *
 * 这里实现的就是这一步：把目标窗格替换成一个「左右各半」的分隔节点，
 * 左边保留原窗格，右边放新窗格。找不到目标 id 时原样返回（结构共享）。
 */
export function insertPaneBeside(
  root: LayoutNode,
  id: string,
  extra: PaneNode,
  axis: 'horizontal' | 'vertical' = 'horizontal',
): LayoutNode {
  if (root.k === 'pane') {
    if (root.id !== id) return root;
    return makeSplit(axis, root, extra, 0.5);
  }
  const first = insertPaneBeside(root.first, id, extra, axis);
  const second = insertPaneBeside(root.second, id, extra, axis);
  if (first === root.first && second === root.second) return root;
  return { ...root, first, second };
}

/* ------------------------------------------------------------------ */
/* 建树                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 均匀切分：把 list 依次用同轴分隔条串起来。
 * 原版行为：length===1 直接返回该节点，否则 split(axis, list[0], 其余继续均分, 1/length)。
 */
export function evenSplit(
  list: LayoutNode[],
  axis: 'horizontal' | 'vertical',
): LayoutNode {
  if (!list.length) {
    throw new Error('evenSplit: 空列表');
  }
  if (list.length === 1) return list[0];
  return makeSplit(axis, list[0], evenSplit(list.slice(1), axis), 1 / list.length);
}

/**
 * 排法 → 二叉分割树。
 * - bigLeft：主图与右侧竖排的 N 格做一次左右切（比例 BIG_LEFT_RATIO）。
 * - 普通排法：每行内部左右均分，行与行之间上下均分。
 * mk(i) 负责生成第 i 个窗格节点（index 为从左到右、从上到下的阅读序）。
 */
export function buildTree(arr: Arrangement, mk: (i: number) => PaneNode): LayoutNode {
  const panes: PaneNode[] = [];
  for (let i = 0; i < arr.count; i++) panes.push(mk(i));

  if (arr.bigLeft) {
    const rest = panes.slice(1);
    if (!rest.length) return panes[0] ?? makePane('empty');
    return makeSplit(
      'horizontal',
      panes[0],
      evenSplit(rest, 'vertical'),
      LAYOUT_CONST.BIG_LEFT_RATIO,
    );
  }

  const rows = arr.rows.length ? arr.rows : [arr.count];
  const rowNodes: LayoutNode[] = [];
  let idx = 0;
  for (const size of rows) {
    const cells = panes.slice(idx, idx + size);
    idx += size;
    if (!cells.length) continue;
    rowNodes.push(cells.length === 1 ? cells[0] : evenSplit(cells, 'horizontal'));
  }
  if (!rowNodes.length) return panes[0] ?? makePane('empty');
  return evenSplit(rowNodes, 'vertical');
}

/* ------------------------------------------------------------------ */
/* 几何：树 → 像素矩形                                                  */
/* ------------------------------------------------------------------ */

/** 一个窗格的像素矩形 */
export interface PaneRect {
  node: PaneNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 一条分隔条的像素矩形（cx/cy/cw/ch 为中心点与尺寸，便于命中测试） */
export interface SplitBar {
  node: SplitNode;
  x: number;
  y: number;
  w: number;
  h: number;
  axis: 'horizontal' | 'vertical';
  /** 分隔条中心 x */
  cx: number;
  /** 分隔条中心 y */
  cy: number;
  /** 分隔条宽 */
  cw: number;
  /** 分隔条高 */
  ch: number;
}

/**
 * 树 → 每个窗格的像素矩形 + 每条分隔条的位置。
 * - 横向切（左右）：usable = max(0, w-gap)；左块宽 usable*ratio，右块起点 x+左宽+gap。
 * - 纵向切（上下）：同理作用在高度上。
 */
export function rectsOf(
  tree: LayoutNode,
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number = LAYOUT_CONST.SPLIT_W,
): { panes: PaneRect[]; splits: SplitBar[] } {
  const panes: PaneRect[] = [];
  const splits: SplitBar[] = [];

  const walk = (node: LayoutNode, nx: number, ny: number, nw: number, nh: number): void => {
    if (node.k === 'pane') {
      panes.push({ node, x: nx, y: ny, w: nw, h: nh });
      return;
    }
    // 防御：外部导入的树可能带非法 ratio，渲染时统一裁剪
    const ratio = clampRatio(node.ratio);
    if (node.axis === 'horizontal') {
      const usable = Math.max(0, nw - gap);
      const leftW = usable * ratio;
      const rightX = nx + leftW + gap;
      const rightW = usable - leftW;
      splits.push({
        node,
        x: nx + leftW,
        y: ny,
        w: gap,
        h: nh,
        axis: 'horizontal',
        cx: nx + leftW + gap / 2,
        cy: ny + nh / 2,
        cw: gap,
        ch: nh,
      });
      walk(node.first, nx, ny, leftW, nh);
      walk(node.second, rightX, ny, rightW, nh);
    } else {
      const usable = Math.max(0, nh - gap);
      const topH = usable * ratio;
      const bottomY = ny + topH + gap;
      const bottomH = usable - topH;
      splits.push({
        node,
        x: nx,
        y: ny + topH,
        w: nw,
        h: gap,
        axis: 'vertical',
        cx: nx + nw / 2,
        cy: ny + topH + gap / 2,
        cw: nw,
        ch: gap,
      });
      walk(node.first, nx, ny, nw, topH);
      walk(node.second, nx, bottomY, nw, bottomH);
    }
  };

  walk(tree, x, y, w, h);
  return { panes, splits };
}

/* ------------------------------------------------------------------ */
/* 反解：矩形布局 → 二叉分割树                                           */
/* ------------------------------------------------------------------ */

/** 一个槽位（矩形 + 组件信息） */
export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  componentKey: string;
  args?: Record<string, unknown> | null;
}

type SliceResult =
  | { ok: true; node: LayoutNode }
  | { ok: false; reason: string };

/** 浮点比较容差 */
const EPS = 1e-6;

/**
 * 槽位拉伸：把每个槽位的边吸附到邻近槽位的边上（阈值 tol），
 * 用于消除拖拽后残留的细小缝隙 / 浮点误差。
 */
export function stretchToFillGaps(slots: Slot[], tol: number = LAYOUT_CONST.STRETCH_TOL): Slot[] {
  return slots.map((s, i) => {
    const others = slots.filter((_, j) => j !== i);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const o of others) {
      xs.push(o.x, o.x + o.w);
      ys.push(o.y, o.y + o.h);
    }

    let { x, y, w, h } = s;

    if (w >= 1e-4) {
      // 左边吸附
      let best = x;
      let bestD = Infinity;
      for (const c of xs) {
        const d = Math.abs(c - x);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= tol) x = best;

      // 右边吸附
      let bestR = x + w;
      let bestRD = Infinity;
      for (const c of xs) {
        const d = Math.abs(c - (x + w));
        if (d < bestRD) {
          bestRD = d;
          bestR = c;
        }
      }
      if (bestRD <= tol) {
        const nw = bestR - x;
        if (nw >= 1e-4) w = nw;
      }
    }

    if (h >= 1e-4) {
      let best = y;
      let bestD = Infinity;
      for (const c of ys) {
        const d = Math.abs(c - y);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= tol) y = best;

      let bestB = y + h;
      let bestBD = Infinity;
      for (const c of ys) {
        const d = Math.abs(c - (y + h));
        if (d < bestBD) {
          bestBD = d;
          bestB = c;
        }
      }
      if (bestBD <= tol) {
        const nh = bestB - y;
        if (nh >= 1e-4) h = nh;
      }
    }

    return { ...s, x, y, w, h };
  });
}

/** 重叠检测：两个槽位在两个方向都重叠超过容差才算真重叠 */
function findOverlap(slots: Slot[], tol: number): Slot[] | null {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > tol && oy > tol) return [a, b];
    }
  }
  return null;
}

/** 候选切线：所有槽位的左右边界（去重、升序） */
function candidateLines(slots: Slot[], axis: 'x' | 'y'): number[] {
  const set = new Set<number>();
  for (const s of slots) {
    if (axis === 'x') {
      set.add(s.x);
      set.add(s.x + s.w);
    } else {
      set.add(s.y);
      set.add(s.y + s.h);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/** 切片尝试次数上限，防止病态输入导致指数级回溯 */
const MAX_SLICE_ATTEMPTS = 4000;

/**
 * 递归切片：把 slots 反解成二叉分割树。
 * - 先找垂直切线（x ∈ (e+EDGE_HIT, c-EDGE_HIT)）：没有槽位跨越该线时，
 *   左侧槽位组为 near，右侧为 far，ratio = (near 右边界 - e) / ((c - e) - 实测间隙)。
 * - 找不到垂直切线再找水平切线（y ∈ (n+EDGE_HIT, s-EDGE_HIT)），上下切。
 * - 切分后两组槽位必须分别铺满左右（或上下）两个区域，否则该切法作废。
 * - 某个切法走不通时回溯，尝试下一个候选切线。
 */
function sliceSlots(
  slots: Slot[],
  e: number,
  c: number,
  n: number,
  s: number,
  budget: { left: number },
): SliceResult {
  if (budget.left-- <= 0) return { ok: false, reason: 'tooComplex' };

  if (slots.length === 1) {
    // 单个槽位必须铺满整个区域，否则说明上层切分留下了空洞
    const only = slots[0];
    if (
      Math.abs(only.x - e) > EPS ||
      Math.abs(only.x + only.w - c) > EPS ||
      Math.abs(only.y - n) > EPS ||
      Math.abs(only.y + only.h - s) > EPS
    ) {
      return { ok: false, reason: 'notSliceable' };
    }
    return { ok: true, node: makePane(only.componentKey, only.args ?? null) };
  }

  /* 垂直切线（左右切，axis = horizontal） */
  for (const line of candidateLines(slots, 'x')) {
    if (line <= e + LAYOUT_CONST.EDGE_HIT || line >= c - LAYOUT_CONST.EDGE_HIT) continue;
    const near = slots.filter((sl) => sl.x + sl.w <= line + EPS);
    const far = slots.filter((sl) => sl.x >= line - EPS);
    if (!near.length || !far.length) continue;
    if (near.length + far.length !== slots.length) continue; // 有槽位跨越切线

    const leftEdge = Math.max(...near.map((sl) => sl.x + sl.w));
    const rightEdge = Math.min(...far.map((sl) => sl.x));
    if (rightEdge < leftEdge - EPS) continue; // 两组未严格左右分离

    // 两组槽位必须分别铺满左右两个区域，否则该切法无法还原成二叉树
    if (!fitsRegion(near, e, leftEdge, n, s)) continue;
    if (!fitsRegion(far, rightEdge, c, n, s)) continue;

    const realGap = Math.max(0, rightEdge - leftEdge);
    const basis = Math.max(EPS, c - e - realGap);
    const ratio = clampRatio((leftEdge - e) / basis);

    const a = sliceSlots(near, e, leftEdge, n, s, budget);
    if (!a.ok) continue;
    const b = sliceSlots(far, rightEdge, c, n, s, budget);
    if (!b.ok) continue;
    return { ok: true, node: makeSplit('horizontal', a.node, b.node, ratio) };
  }

  /* 水平切线（上下切，axis = vertical） */
  for (const line of candidateLines(slots, 'y')) {
    if (line <= n + LAYOUT_CONST.EDGE_HIT || line >= s - LAYOUT_CONST.EDGE_HIT) continue;
    const near = slots.filter((sl) => sl.y + sl.h <= line + EPS);
    const far = slots.filter((sl) => sl.y >= line - EPS);
    if (!near.length || !far.length) continue;
    if (near.length + far.length !== slots.length) continue;

    const topEdge = Math.max(...near.map((sl) => sl.y + sl.h));
    const bottomEdge = Math.min(...far.map((sl) => sl.y));
    if (bottomEdge < topEdge - EPS) continue;

    if (!fitsRegion(near, e, c, n, topEdge)) continue;
    if (!fitsRegion(far, e, c, bottomEdge, s)) continue;

    const realGap = Math.max(0, bottomEdge - topEdge);
    const basis = Math.max(EPS, s - n - realGap);
    const ratio = clampRatio((topEdge - n) / basis);

    const a = sliceSlots(near, e, c, n, topEdge, budget);
    if (!a.ok) continue;
    const b = sliceSlots(far, e, c, bottomEdge, s, budget);
    if (!b.ok) continue;
    return { ok: true, node: makeSplit('vertical', a.node, b.node, ratio) };
  }

  return { ok: false, reason: 'notSliceable' };
}

/**
 * 槽位组是否恰好铺满给定区域（外接矩形与区域一致）。
 * 这是「切分可还原」的必要条件：否则区域里会留下空洞，二叉树无法表达。
 */
function fitsRegion(
  group: Slot[],
  e: number,
  c: number,
  n: number,
  s: number,
): boolean {
  if (!group.length) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const sl of group) {
    if (sl.x < minX) minX = sl.x;
    if (sl.x + sl.w > maxX) maxX = sl.x + sl.w;
    if (sl.y < minY) minY = sl.y;
    if (sl.y + sl.h > maxY) maxY = sl.y + sl.h;
  }
  return (
    Math.abs(minX - e) <= EPS &&
    Math.abs(maxX - c) <= EPS &&
    Math.abs(minY - n) <= EPS &&
    Math.abs(maxY - s) <= EPS
  );
}

/**
 * 任意矩形布局 → 二叉分割树。
 * 1. stretchToFillGaps 消除缝隙；
 * 2. 重叠检查（8px 容差）；
 * 3. 递归切片。
 */
export function compileSlots(
  slots: Slot[],
): { ok: true; node: LayoutNode } | { ok: false; reason: string } {
  if (!slots.length) return { ok: false, reason: 'empty' };

  const stretched = stretchToFillGaps(slots, LAYOUT_CONST.STRETCH_TOL);

  const overlap = findOverlap(stretched, LAYOUT_CONST.EDGE_HIT);
  if (overlap) return { ok: false, reason: 'overlapping' };

  const e = Math.min(...stretched.map((s) => s.x));
  const c = Math.max(...stretched.map((s) => s.x + s.w));
  const n = Math.min(...stretched.map((s) => s.y));
  const s = Math.max(...stretched.map((s) => s.y + s.h));

  const res = sliceSlots(stretched, e, c, n, s, { left: MAX_SLICE_ATTEMPTS });
  if (!res.ok) return { ok: false, reason: res.reason };
  return { ok: true, node: res.node };
}

/**
 * 树 → 归一化槽位（坐标落在 [0,1]，gap=0，因此整棵树被无缝铺满）。
 * 与 compileSlots 互为逆运算（几何意义）。
 */
export function decompile(tree: LayoutNode): Slot[] {
  const { panes } = rectsOf(tree, 0, 0, 1, 1, 0);
  return panes.map((p) => ({
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    componentKey: p.node.componentKey,
    args: p.node.args ?? null,
  }));
}

/**
 * 不可变地更新某条分隔条的比例（ratio 会被裁剪）。
 * 找不到对应 id 时原样返回（结构共享，不复制未变化的子树）。
 */
export function updateRatio(tree: LayoutNode, id: string, ratio: number): LayoutNode {
  if (tree.k === 'pane') return tree;
  const first = updateRatio(tree.first, id, ratio);
  const second = updateRatio(tree.second, id, ratio);
  if (first !== tree.first || second !== tree.second) {
    return { ...tree, first, second };
  }
  if (tree.id === id) {
    return { ...tree, ratio: clampRatio(ratio) };
  }
  return tree;
}
