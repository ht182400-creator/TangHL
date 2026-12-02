/**
 * 糖葫芦 Web 版 · 全市场热力图引擎
 * ------------------------------------------------------------------
 * 与官网原版 `heatmap_engine.js` 1:1 对齐：
 *  - 数据契约：并行数组 a（面积指标，必须 > 0）、p（涨跌幅）、i（分组 ID）、ind（分组显示名）；
 *  - 分组权重模式 raw / avg / sqrt / logn / equal；
 *  - Squarified Treemap（照抄原版算法）；
 *  - 两级布局：组头 treemap + 组内个股 treemap；
 *  - 颜色映射以近黑底 (22,22,30) 向红/绿插值，|pct| >= 10 饱和。
 */

/* ============================ 类型定义 ============================ */

/** 热力图单元格（一个标的） */
export interface HeatItem {
  code: string;
  /** 标准 secid，用于点击打开个股详情；老数据可缺省 */
  secid?: string;
  name: string;
  /** 面积指标（成交额 / 市值等），必须 > 0 */
  value: number;
  /** 涨跌幅 % */
  pct: number;
  /** 分组 ID */
  group: string;
  /** 分组显示名 */
  groupName: string;
}

/** 分组 */
export interface HeatGroup {
  key: string;
  name: string;
  items: HeatItem[];
  /** 组内面积指标合计 */
  total: number;
  /** 组在 treemap 中的取值（由权重模式决定） */
  weight: number;
  /** 组均涨跌幅 % */
  avgPct: number;
}

/** 单元格矩形 */
export interface HeatRect {
  item: HeatItem;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 两级布局结果 */
export interface HeatLayout {
  groups: { group: HeatGroup; x: number; y: number; w: number; h: number }[];
  rects: HeatRect[];
}

/** 分组权重模式 */
export type HeatWeightMode = 'raw' | 'avg' | 'sqrt' | 'logn' | 'equal';

/* ============================ 常量 ============================ */

/** 组头标题带高度（像素） */
export const HEAT_HEADER_H = 18;

/** 单元格间隙（像素） */
export const HEAT_CELL_GAP = 1;

/** 底色（近黑） */
export const HEAT_BASE_RGB: [number, number, number] = [22, 22, 30];

/** 平盘色 */
export const HEAT_FLAT_RGB: [number, number, number] = [156, 163, 175];

/** 饱和红 */
export const HEAT_UP_RGB: [number, number, number] = [242, 54, 69];

/** 饱和绿 */
export const HEAT_DOWN_RGB: [number, number, number] = [8, 153, 129];

/* ============================ 分组权重 ============================ */

/**
 * 分组权重：raw → total；avg → total/n（默认）；sqrt → sqrt(total)；
 * logn → log(1+total)；equal → 1。
 */
export function applyGroupWeight(total: number, n: number, mode: HeatWeightMode = 'avg'): number {
  const t = isFinite(total) && total > 0 ? total : 0;
  const cnt = n > 0 ? n : 0;
  switch (mode) {
    case 'raw':
      return t;
    case 'sqrt':
      return Math.sqrt(t);
    case 'logn':
      return Math.log(1 + t);
    case 'equal':
      return 1;
    case 'avg':
    default:
      return cnt > 0 ? t / cnt : 0;
  }
}

/**
 * 按分组聚合：组内指标 = sumPct / n（组均涨跌幅）；
 * 组按 treemap 取值（totalValue = weight）降序排序，权重相同时按合计值降序。
 * 面积指标必须 > 0，非法的单元格会被丢弃。
 */
export function buildHeatGroups(items: HeatItem[], mode: HeatWeightMode = 'avg'): HeatGroup[] {
  const map = new Map<string, HeatItem[]>();
  for (const it of items) {
    if (!it || !isFinite(it.value) || it.value <= 0) continue;
    const key = it.group || '';
    const arr = map.get(key);
    if (arr) arr.push(it);
    else map.set(key, [it]);
  }
  const groups: HeatGroup[] = [];
  for (const [key, list] of map) {
    let total = 0;
    let sumPct = 0;
    for (const it of list) {
      total += it.value;
      sumPct += isFinite(it.pct) ? it.pct : 0;
    }
    groups.push({
      key,
      name: list[0].groupName || key,
      items: list,
      total,
      weight: applyGroupWeight(total, list.length, mode),
      avgPct: list.length ? sumPct / list.length : 0,
    });
  }
  groups.sort((a, b) => b.weight - a.weight || b.total - a.total || a.key.localeCompare(b.key));
  return groups;
}

/* ============================ Squarified Treemap ============================ */

interface RowMetric {
  long: number;
  short: number;
}

/**
 * 计算一组候选行的最大长宽比（短边 / 长边取较大者）。
 * long = maxSide * (groupValue / total)  —— 组在长轴上的长度；
 * short = side * (itemValue / groupValue) —— 单项在短轴上的长度。
 */
function rowRatio(
  values: number[],
  group: number[],
  groupValue: number,
  total: number,
  side: number,
  maxSide: number,
): number {
  let ratio = 0;
  const long = maxSide * (groupValue / total);
  for (const idx of group) {
    const v = values[idx];
    if (!(v > 0)) continue;
    const short = side * (v / groupValue);
    if (!(short > 0)) continue;
    const r = Math.max(long / short, short / long);
    if (r > ratio) ratio = r;
  }
  return ratio;
}

/**
 * Squarified Treemap（照抄官网原版算法）。
 *
 * 逐轮：
 *   ① 贪心并行：把 item[i..i+e] 合成一行，取该组「最大长宽比」最小者，
 *      只要并入下一项不使 ratio 变大就继续并入，否则断行；
 *   ② 落位：rowLen = maxSide * (groupValue / total)，逐项 thickness = side * (itemValue / groupValue)；
 *   ③ 剩余矩形沿长轴推进。
 *
 * 面积守恒：每行面积 = rowLen * side = rect 面积 * (groupValue / total)，
 * 各行之和等于容器面积。
 */
export function squarify(
  items: HeatItem[],
  rect: { x: number; y: number; w: number; h: number },
): HeatRect[] {
  if (!items || !items.length) return [];
  const values = items.map((it) => (isFinite(it.value) && it.value > 0 ? it.value : 0));
  let total = 0;
  for (const v of values) total += v;

  const degenerate = !(rect.w > 0 && rect.h > 0);
  if (total <= 0 || degenerate) {
    // 退化：全部返回零尺寸矩形
    return items.map((it) => ({ item: it, x: rect.x, y: rect.y, w: 0, h: 0 }));
  }

  const out: HeatRect[] = [];
  let remaining = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  let remTotal = total;
  let i = 0;

  while (i < items.length) {
    const landscape = remaining.w >= remaining.h;
    const maxSide = landscape ? remaining.w : remaining.h;
    const side = landscape ? remaining.h : remaining.w;

    // ① 贪心并行
    const group: number[] = [];
    let groupValue = 0;
    let bestRatio = Infinity;
    let j = i;
    while (j < items.length) {
      const candValue = groupValue + values[j];
      const cand = group.concat([j]);
      const candRatio = rowRatio(values, cand, candValue, remTotal, side, maxSide);
      if (group.length > 0 && candRatio > bestRatio) break;
      group.push(j);
      groupValue = candValue;
      bestRatio = candRatio;
      j++;
    }
    if (!group.length) {
      // 兜底：至少放置一项，避免死循环
      group.push(j);
      groupValue = values[j];
      j++;
    }

    // ② 落位
    const rowLen = maxSide * (groupValue / remTotal);
    let acc = 0;
    for (const idx of group) {
      const thickness = side * (values[idx] / groupValue);
      const r: HeatRect = landscape
        ? { item: items[idx], x: remaining.x, y: remaining.y + acc, w: rowLen, h: thickness }
        : { item: items[idx], x: remaining.x + acc, y: remaining.y, w: thickness, h: rowLen };
      out.push(r);
      acc += thickness;
    }

    // ③ 剩余矩形沿长轴推进
    remaining = landscape
      ? { x: remaining.x + rowLen, y: remaining.y, w: remaining.w - rowLen, h: remaining.h }
      : { x: remaining.x, y: remaining.y + rowLen, w: remaining.w, h: remaining.h - rowLen };
    remTotal -= groupValue;
    i = j;
  }
  return out;
}

/* ============================ 颜色映射 ============================ */

/**
 * 涨跌幅 → RGB：以近黑底 (22,22,30) 向红/绿插值。
 * i = (min(|pct|,10)/10)^0.7，|pct| >= 10 饱和；pct = 0 或非有限值 → 平盘灰。
 */
export function pctToRgb(pct: number): [number, number, number] {
  if (!isFinite(pct)) return [HEAT_FLAT_RGB[0], HEAT_FLAT_RGB[1], HEAT_FLAT_RGB[2]];
  const i = Math.pow(Math.min(Math.abs(pct), 10) / 10, 0.7);
  const base: [number, number, number] =
    pct > 0 ? HEAT_UP_RGB : pct < 0 ? HEAT_DOWN_RGB : HEAT_FLAT_RGB;
  return [
    Math.round(22 + (base[0] - 22) * i),
    Math.round(22 + (base[1] - 22) * i),
    Math.round(30 + (base[2] - 30) * i),
  ];
}

/* ============================ 两级布局 ============================ */

/**
 * 两级布局：
 *   1. 先按 totalValue（= group.weight）对「组」做 treemap 得到组头矩形；
 *   2. 再在每个组头矩形下方扣掉 HEADER_H 的标题带，
 *      对组内个股（按 |value| 降序）再跑一次 treemap，单元格间隙 CELL_GAP。
 */
export function layoutTreemap(
  groups: HeatGroup[],
  rect: { x: number; y: number; w: number; h: number },
): HeatLayout {
  const layoutGroups: { group: HeatGroup; x: number; y: number; w: number; h: number }[] = [];
  const rects: HeatRect[] = [];
  if (!groups || !groups.length) return { groups: layoutGroups, rects };

  // 组级 treemap 的伪单元格（value = 组在 treemap 中的取值）
  const pseudo: HeatItem[] = groups.map((g) => ({
    code: g.key,
    name: g.name,
    value: g.weight,
    pct: g.avgPct,
    group: g.key,
    groupName: g.name,
  }));
  const placed = squarify(pseudo, rect);

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const pr = placed[i];
    if (!pr) continue;
    layoutGroups.push({ group: g, x: pr.x, y: pr.y, w: pr.w, h: pr.h });

    // 扣掉标题带
    const inner = { x: pr.x, y: pr.y + HEAT_HEADER_H, w: pr.w, h: pr.h - HEAT_HEADER_H };
    if (!(inner.w > 0) || !(inner.h > 0)) continue;

    const sorted = g.items.slice().sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const cells = squarify(sorted, inner);
    for (const c of cells) {
      rects.push({
        item: c.item,
        x: c.x,
        y: c.y,
        w: Math.max(0, c.w - HEAT_CELL_GAP),
        h: Math.max(0, c.h - HEAT_CELL_GAP),
      });
    }
  }
  return { groups: layoutGroups, rects };
}

/* ============================ 图例与统计 ============================ */

/** 图例色带：28 段连续色带，样本值 -3.4 + o*(6.8/27) */
export function heatLegendStops(): number[] {
  const stops: number[] = [];
  for (let o = 0; o < 28; o++) stops.push(-3.4 + o * (6.8 / 27));
  return stops;
}

/** 统计条：共 N / 涨 / 跌 / 平 */
export function heatStats(items: HeatItem[]): { total: number; up: number; down: number; flat: number } {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const it of items) {
    const p = it ? it.pct : 0;
    if (p > 0) up++;
    else if (p < 0) down++;
    else flat++;
  }
  return { total: items ? items.length : 0, up, down, flat };
}

/* ============================ 交互辅助 ============================ */

/** 缩放因子 */
export const HEAT_ZOOM_FACTOR = 3.2;

/**
 * 缩放后平移：保证选中块（target）完整落在视口内。
 * 返回新的视口原点（相对未缩放的画布坐标）。
 */
export function heatPanToKeepVisible(
  target: { x: number; y: number; w: number; h: number },
  viewport: { x: number; y: number; w: number; h: number },
  zoom: number = HEAT_ZOOM_FACTOR,
): { x: number; y: number } {
  const z = zoom > 0 ? zoom : 1;
  let vx = viewport.x;
  let vy = viewport.y;
  if (target.x < vx) vx = target.x;
  if (target.y < vy) vy = target.y;
  if (target.x + target.w > vx + viewport.w) vx = target.x + target.w - viewport.w;
  if (target.y + target.h > vy + viewport.h) vy = target.y + target.h - viewport.h;
  void z;
  return { x: vx, y: vy };
}

/**
 * 取分位数（用于热力榜条形缩放）。
 * 极端涨停/跌停会把最大值拉到 100%+，用分位数做「满格」参考，
 * 绝大多数个股的条形才不会全挤成一根针。
 */
export function heatPercentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const ratio = Math.max(0, Math.min(1, q));
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio));
  return sorted[idx];
}
