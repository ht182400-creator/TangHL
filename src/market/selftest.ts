/**
 * 糖葫芦 Web 版 · 市场引擎自测
 * ------------------------------------------------------------------
 * 覆盖：RRG（象限 / 轨迹 / 排名打分 / 回放 / RS 推算）、热力图（分组权重 /
 * Squarified Treemap / 颜色映射 / 图例 / 统计）、市场风格（等权组合 RS）。
 *
 * 运行方式（开发态）：
 *   import { runMarketSelfTest } from './market/selftest';
 *   console.table(runMarketSelfTest().details);
 */

import type { Bar, Board } from '../core/types';
import {
  alignRrgAxes,
  catmullRom,
  computeRrg,
  computeRsFromPrices,
  rankFrames,
  rrgBubbleRadius,
  rrgFrameAt,
  rrgFrameStepMs,
  rrgHeadRadius,
  rrgQuadrant,
  rrgTailWindow,
  rrgTrailSegments,
  RRG_QUAD_LABEL,
  RRG_TRAIL_DAYS,
  type RrgSeries,
} from './rrg';
import {
  applyGroupWeight,
  buildHeatGroups,
  heatLegendStops,
  heatPercentile,
  heatStats,
  layoutTreemap,
  pctToRgb,
  squarify,
  type HeatItem,
} from './heatmap';
import { computeMarketStyle, styleColor, STYLE_COLORS } from './style';
import {
  computeFlowMetrics,
  findDivergences,
  flowAlignment,
  marketTemperature,
} from './capitalFlow';
import {
  ANALYTICS_QUAD_ORDER,
  buildQuadMatrix,
  computeRrgStats,
  rrgIntensity,
} from './rrgAnalytics';

/* ============================ 工具 ============================ */

/** 合成一段 K 线：按每根 K 线的固定涨跌幅增长 */
function mkBars(startPrice: number, growth: number, n: number, baseT = 1700000000000): Bar[] {
  const bars: Bar[] = [];
  let price = startPrice;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = price * (1 + growth);
    bars.push({
      t: baseT + i * 86400000,
      open,
      high: Math.max(open, close) * 1.01,
      low: Math.min(open, close) * 0.99,
      close,
      volume: 100000 + i * 1000,
      amount: close * (100000 + i * 1000),
      pct: (close / open - 1) * 100,
      turnover: 1.2,
    });
    price = close;
  }
  return bars;
}

function approx(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

function rgbClose(a: [number, number, number], b: [number, number, number], eps = 2): boolean {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps && Math.abs(a[2] - b[2]) <= eps;
}

/** 矩形重叠面积 */
function overlapArea(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

/** 合成热力图样本 */
function mkHeatItems(): HeatItem[] {
  const groups = [
    { key: 'BK1', name: '半导体', n: 6 },
    { key: 'BK2', name: '新能源', n: 5 },
    { key: 'BK3', name: '银行', n: 4 },
  ];
  const items: HeatItem[] = [];
  let k = 0;
  for (const g of groups) {
    for (let i = 0; i < g.n; i++) {
      k++;
      items.push({
        code: `C${k}`,
        name: `${g.name}${i + 1}`,
        value: 1000 + ((k * 37) % 11) * 250,
        pct: ((k % 7) - 3) * 1.1,
        group: g.key,
        groupName: g.name,
      });
    }
  }
  return items;
}

/* ============================ 主函数 ============================ */

/** 执行市场引擎自测，返回逐项明细 */
export function runMarketSelfTest(): { ok: boolean; details: string[] } {
  const details: string[] = [];
  let ok = true;
  const check = (name: string, cond: boolean, msg: string): void => {
    if (cond) details.push(`✓ ${name}：${msg}`);
    else {
      ok = false;
      details.push(`✗ ${name}：${msg}`);
    }
  };

  /* ---------------- 热力图：Squarified Treemap ---------------- */
  {
    const items = mkHeatItems();
    const rect = { x: 0, y: 0, w: 800, h: 600 };
    const rects = squarify(items, rect);
    let area = 0;
    for (const r of rects) area += r.w * r.h;
    const container = rect.w * rect.h;
    const err = Math.abs(area - container) / container;
    check('squarify 面积守恒', err < 0.01, `总面积 ${area.toFixed(2)} / 容器 ${container}，相对误差 ${(err * 100).toFixed(4)}%`);
    check('squarify 单元格数量', rects.length === items.length, `${rects.length} 个单元格（输入 ${items.length} 个）`);

    let maxOverlap = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const ov = overlapArea(rects[i], rects[j]);
        if (ov > maxOverlap) maxOverlap = ov;
      }
    }
    check('squarify 无重叠', maxOverlap < 1e-6, `最大重叠面积 ${maxOverlap.toFixed(8)}`);

    let inside = true;
    for (const r of rects) {
      if (
        r.x < rect.x - 1e-6 ||
        r.y < rect.y - 1e-6 ||
        r.x + r.w > rect.x + rect.w + 1e-6 ||
        r.y + r.h > rect.y + rect.h + 1e-6
      ) {
        inside = false;
        break;
      }
    }
    check('squarify 全部落在容器内', inside, '无越界单元格');

    const degen = squarify(items, { x: 0, y: 0, w: 0, h: 0 });
    check(
      'squarify 退化容器',
      degen.length === items.length && degen.every((d) => d.w === 0 && d.h === 0),
      '退化容器返回零尺寸矩形',
    );

    // 竖向容器（w < h）同样应面积守恒
    const portrait = { x: 10, y: 20, w: 300, h: 700 };
    const pRects = squarify(items, portrait);
    let pArea = 0;
    for (const r of pRects) pArea += r.w * r.h;
    const pErr = Math.abs(pArea - portrait.w * portrait.h) / (portrait.w * portrait.h);
    check('squarify 竖向容器面积守恒', pErr < 0.01, `相对误差 ${(pErr * 100).toFixed(4)}%`);

    // 单个单元格应铺满容器
    const one = squarify([items[0]], { x: 0, y: 0, w: 200, h: 100 });
    check(
      'squarify 单单元格铺满容器',
      one.length === 1 && approx(one[0].w, 200, 1e-9) && approx(one[0].h, 100, 1e-9),
      `矩形 ${one[0].w.toFixed(3)} × ${one[0].h.toFixed(3)}`,
    );
  }

  /* ---------------- 热力图：颜色映射 ---------------- */
  {
    const flat = pctToRgb(0);
    check('pctToRgb(0) 为底色', rgbClose(flat, [22, 22, 30]), `RGB(${flat.join(',')}) ≈ 底色 (22,22,30)`);
    const up = pctToRgb(10);
    check('pctToRgb(10) 为饱和红', rgbClose(up, [242, 54, 69]), `RGB(${up.join(',')}) ≈ (242,54,69)`);
    const down = pctToRgb(-10);
    check('pctToRgb(-10) 为饱和绿', rgbClose(down, [8, 153, 129]), `RGB(${down.join(',')}) ≈ (8,153,129)`);
    const nan = pctToRgb(NaN);
    check('pctToRgb(NaN) 为平盘灰', rgbClose(nan, [156, 163, 175]), `RGB(${nan.join(',')}) = (156,163,175)`);
    const small = pctToRgb(0.5);
    check(
      'pctToRgb 小幅上涨偏暗',
      small[0] > 22 && small[0] < 242,
      `RGB(${small.join(',')}) 位于底色与饱和红之间`,
    );
  }

  /* ---------------- 热力图：分组权重 ---------------- */
  {
    const items = mkHeatItems();
    const groups = buildHeatGroups(items, 'avg');
    check('buildHeatGroups 分组数量', groups.length === 3, `${groups.length} 个分组`);
    let weightOk = true;
    let avgOk = true;
    let sortedOk = true;
    for (const g of groups) {
      if (!approx(g.weight, g.total / g.items.length, 1e-9)) weightOk = false;
      const sumPct = g.items.reduce((s, it) => s + it.pct, 0);
      if (!approx(g.avgPct, sumPct / g.items.length, 1e-9)) avgOk = false;
    }
    for (let i = 1; i < groups.length; i++) {
      if (groups[i].weight > groups[i - 1].weight + 1e-9) sortedOk = false;
    }
    check('buildHeatGroups avg 权重 = total/n', weightOk, '各组 weight 与 total/n 一致');
    check('buildHeatGroups 组均涨跌幅 = sumPct/n', avgOk, '各组 avgPct 与 sumPct/n 一致');
    check('buildHeatGroups 按 totalValue 降序', sortedOk, '分组已按权重降序排列');

    check(
      'applyGroupWeight 模式',
      approx(applyGroupWeight(100, 4, 'raw'), 100) &&
        approx(applyGroupWeight(100, 4, 'avg'), 25) &&
        approx(applyGroupWeight(100, 4, 'sqrt'), 10) &&
        approx(applyGroupWeight(100, 4, 'logn'), Math.log(101)) &&
        approx(applyGroupWeight(100, 4, 'equal'), 1),
      'raw/avg/sqrt/logn/equal 五种模式取值正确',
    );
  }

  /* ---------------- 热力榜：分位数缩放 ---------------- */
  {
    const vals = [0.5, 1, 2, 3, 4, 5, 6, 8, 10, 304];
    check(
      'heatPercentile 取 95% 分位数，不被极端值拉爆',
      approx(heatPercentile(vals, 0.95), 10) && approx(heatPercentile(vals, 0.5), 4),
      `p95=${heatPercentile(vals, 0.95)} p50=${heatPercentile(vals, 0.5)}`,
    );
    check('heatPercentile 空数组返回 0', heatPercentile([], 0.95) === 0, '空数组 → 0');
  }

  /* ---------------- 热力图：两级布局 / 图例 / 统计 ---------------- */
  {
    const items = mkHeatItems();
    const groups = buildHeatGroups(items, 'avg');
    const layout = layoutTreemap(groups, { x: 0, y: 0, w: 900, h: 700 });
    check('layoutTreemap 组头数量', layout.groups.length === groups.length, `${layout.groups.length} 个组头`);
    check('layoutTreemap 单元格数量', layout.rects.length === items.length, `${layout.rects.length} 个单元格`);
    let inside = true;
    for (const r of layout.rects) {
      if (r.x < -1e-6 || r.y < -1e-6 || r.x + r.w > 900 + 1e-6 || r.y + r.h > 700 + 1e-6) inside = false;
    }
    check('layoutTreemap 单元格未越界', inside, '全部单元格落在画布内');

    const stops = heatLegendStops();
    check(
      'heatLegendStops 28 段',
      stops.length === 28 && approx(stops[0], -3.4, 1e-9) && approx(stops[27], 3.4, 1e-9),
      `首值 ${stops[0]} / 末值 ${stops[27]}`,
    );

    const stats = heatStats(items);
    const upExpected = items.filter((i) => i.pct > 0).length;
    const downExpected = items.filter((i) => i.pct < 0).length;
    check(
      'heatStats 涨跌平统计',
      stats.total === items.length && stats.up === upExpected && stats.down === downExpected,
      `共 ${stats.total} / 涨 ${stats.up} / 跌 ${stats.down} / 平 ${stats.flat}`,
    );
  }

  /* ---------------- RRG：象限 ---------------- */
  {
    check(
      'rrgQuadrant 领先',
      rrgQuadrant(110, 110) === 'leading' && rrgQuadrant(100, 100) === 'leading',
      'ratio>=100 且 mom>=100 → leading',
    );
    check(
      'rrgQuadrant 衰退',
      rrgQuadrant(110, 90) === 'weakening' && rrgQuadrant(120, 99.9) === 'weakening',
      'ratio>=100 且 mom<100 → weakening',
    );
    check(
      'rrgQuadrant 滞后',
      rrgQuadrant(90, 90) === 'lagging' && rrgQuadrant(99.9, 0) === 'lagging',
      'ratio<100 且 mom<100 → lagging',
    );
    check(
      'rrgQuadrant 改善',
      rrgQuadrant(90, 110) === 'improving' && rrgQuadrant(0, 100) === 'improving',
      'ratio<100 且 mom>=100 → improving',
    );
    check(
      'RRG 象限标签与配色',
      RRG_QUAD_LABEL.leading === '领先' &&
        RRG_QUAD_LABEL.weakening === '衰退' &&
        RRG_QUAD_LABEL.lagging === '滞后' &&
        RRG_QUAD_LABEL.improving === '改善',
      '四个象限标签齐备',
    );
  }

  /* ---------------- RRG：轨迹平滑 ---------------- */
  {
    const pts: [number, number][] = [
      [0, 0],
      [10, 20],
      [30, 10],
      [40, 40],
      [60, 30],
    ];
    const smooth = catmullRom(pts);
    const same = (a: [number, number], b: [number, number]) => approx(a[0], b[0], 1e-9) && approx(a[1], b[1], 1e-9);
    check(
      'catmullRom 端点与输入一致',
      smooth.length > 0 && same(smooth[0], pts[0]) && same(smooth[smooth.length - 1], pts[pts.length - 1]),
      `首点 (${smooth[0][0].toFixed(6)},${smooth[0][1].toFixed(6)}) / 末点 (${smooth[smooth.length - 1][0].toFixed(6)},${smooth[smooth.length - 1][1].toFixed(6)})`,
    );
    check(
      'catmullRom 每段 9 点',
      smooth.length === (pts.length - 1) * 9,
      `${pts.length} 个输入点 → ${smooth.length} 个平滑点（期望 ${(pts.length - 1) * 9}）`,
    );
    const single = catmullRom([[5, 7]]);
    check('catmullRom 单点', single.length === 1 && same(single[0], [5, 7]), '单点输入原样返回');
  }

  /* ---------------- RRG：排名打分 ---------------- */
  {
    const mkSeries = (code: string, growth: number): RrgSeries => {
      const bars = mkBars(100, growth, 30);
      return {
        code,
        name: code,
        r: bars.map((_, i) => 100 + i * growth * 3),
        m: bars.map((_, i) => 100 + i * growth * 2),
        pct: bars.map((b) => b.pct),
        amt: bars.map((b) => b.amount),
        amplitude: bars.map((b) => ((b.high - b.low) / b.close) * 100),
      };
    };
    const series = [mkSeries('A', 0.02), mkSeries('B', 0.005), mkSeries('C', -0.01)];
    const frames = 10;
    const perframe = rankFrames(series, frames, 'composite');
    check(
      'rankFrames 输出维度 [frames][series]',
      perframe.length === frames && perframe.every((row) => row.length === series.length),
      `${perframe.length} 帧 × ${perframe[0] ? perframe[0].length : 0} 标的`,
    );
    let rangeOk = true;
    for (const row of perframe) {
      for (const v of row) {
        if (!(v >= 1 && v <= 12)) rangeOk = false;
      }
    }
    check('rankFrames 权重落在 1..12', rangeOk, '所有逐帧权重均位于 [1,12]');
    const uniform = rankFrames(series, frames, 'uniform');
    check(
      'rankFrames uniform 模式等权',
      uniform.every((row) => row.every((v) => v === uniform[0][0])),
      `uniform 模式权重恒为 ${uniform[0][0]}`,
    );
  }

  /* ---------------- RRG：模型 / 回放 ---------------- */
  {
    const mkSeries = (code: string, growth: number): RrgSeries => {
      const bars = mkBars(100, growth, 24);
      return {
        code,
        name: code,
        r: bars.map((_, i) => 100 + i * growth * 4),
        m: bars.map((_, i) => 100 + i * growth * 2),
        pct: bars.map((b) => b.pct),
        amt: bars.map((b) => b.amount),
        amplitude: bars.map((b) => ((b.high - b.low) / b.close) * 100),
      };
    };
    const series = [mkSeries('LEAD', 0.03), mkSeries('LAG', -0.02)];
    const model = computeRrg(series, 'composite', 600, 400);
    check('computeRrg 帧数', model.frames === 24, `${model.frames} 帧`);
    check('computeRrg 轨迹数', model.trails.length === 2, `${model.trails.length} 条轨迹`);
    check(
      'computeRrg 逐帧权重维度',
      model.perframe.length === model.frames && model.perframe.every((r) => r.length === series.length),
      `${model.perframe.length} × ${model.perframe[0] ? model.perframe[0].length : 0}`,
    );
    const lead = model.trails[0];
    const lastRaw = lead.raw[lead.raw.length - 1];
    const expectQuad = rrgQuadrant(series[0].r[series[0].r.length - 1], series[0].m[series[0].m.length - 1]);
    check(
      'computeRrg 象限与坐标位置一致',
      lead.quad === expectQuad &&
        (expectQuad === 'leading' ? lastRaw[0] > model.cx && lastRaw[1] < model.cy : true),
      `领先点坐标 (${lastRaw[0].toFixed(1)},${lastRaw[1].toFixed(1)}) 位于原点 (${model.cx.toFixed(1)},${model.cy.toFixed(1)}) 右上`,
    );
    check(
      'computeRrg 归一化半幅',
      model.g > 0 && model.o > 0,
      `g=${model.g.toFixed(4)} / o=${model.o.toFixed(4)}（已含 10% 留白）`,
    );
    check(
      'rrgFrameAt 回放帧号',
      rrgFrameAt(model, 0) === 0 && rrgFrameAt(model, 1) === model.frames - 1 && rrgFrameAt(model, 0.5) === Math.round(0.5 * (model.frames - 1)),
      'm=0/0.5/1 分别对应首帧 / 中帧 / 末帧',
    );
    check(
      'rrgFrameStepMs 步进公式',
      rrgFrameStepMs(0.5, 1) === 3000 &&
        rrgFrameStepMs(10, 1) === 1600 &&
        rrgFrameStepMs(10, 2) === 800 &&
        rrgFrameStepMs(1000, 1) === 40,
      '按 16000ms/frames/speed 反推，clamp(40,3000)；20帧1x=800ms（已放慢一倍）',
    );
    const segs = rrgTrailSegments(model, 0, model.frames - 1);
    check(
      'rrgTrailSegments 尾迹分段',
      segs.length > 0 &&
        segs.every((s) => s.alpha >= 0 && s.alpha <= 1 && s.width >= 0.5 && s.width <= 20) &&
        segs.every((s, i) => i === 0 || s.alpha >= segs[i - 1].alpha),
      `${segs.length} 段，透明度 ${segs.map((s) => s.alpha.toFixed(3)).join('/')}`,
    );
    check(
      'rrg 气泡/头部半径范围',
      approx(rrgBubbleRadius(12, 1), 12 * 0.55, 1e-9) &&
        rrgBubbleRadius(1, 0) === 1.5 &&
        rrgBubbleRadius(40, 1) === 12 &&
        rrgHeadRadius(1) === 3 &&
        approx(rrgHeadRadius(99), 16 * 0.8, 1e-9),
      '气泡半径 clamp(w*(.35+.2H),1.5,12)、头部半径 clamp(clamp(w,1,16)*.8,3,16)',
    );

    /* --------- 尾迹裁剪（官网 off-rrg_live.js 的 days 口径） --------- */
    const lastFrame = model.frames - 1;
    const winShort = rrgTailWindow(model, 0, lastFrame, RRG_TRAIL_DAYS);
    const winAll = rrgTailWindow(model, 0, lastFrame, model.frames);
    const bubbleCount = winShort.rawEnd - winShort.rawStart;
    check(
      'rrgTailWindow 按尾迹天数裁剪',
      bubbleCount >= 1 &&
        bubbleCount <= RRG_TRAIL_DAYS + 1 &&
        winShort.smoothStart > 0 &&
        winShort.smoothEnd === Math.min(lastFrame * 9, model.trails[0].smooth.length - 1) &&
        winAll.smoothStart === 0 &&
        winAll.rawStart === 0,
      `${RRG_TRAIL_DAYS} 天窗口：气泡 ${bubbleCount} 个、轨迹起点 ${winShort.smoothStart}；全部：轨迹起点 ${winAll.smoothStart}`,
    );
    const segsShort = rrgTrailSegments(model, 0, lastFrame, RRG_TRAIL_DAYS);
    const lastSeg = segsShort[segsShort.length - 1];
    check(
      'rrgTrailSegments 裁剪后不越出窗口',
      segsShort.length > 0 &&
        segsShort.length <= 8 &&
        segsShort.every((s) => s.points.length >= 1) &&
        lastSeg.points[lastSeg.points.length - 1][0] === model.trails[0].smooth[winShort.smoothEnd][0] &&
        lastSeg.points[lastSeg.points.length - 1][1] === model.trails[0].smooth[winShort.smoothEnd][1],
      `裁剪后 ${segsShort.length} 段，末段终点 = 窗口终点 (${winShort.smoothEnd})`,
    );
    check(
      'rrgTrailSegments 不传 days 时画完整条轨迹',
      segs.length > 0 && segs[0].points[0][0] === model.trails[0].smooth[0][0],
      `首段起点 = 轨迹第 0 点，${segs.length} 段`,
    );

    /* --------- RRG 轨迹分析：统计表 / 时间矩阵 --------- */
    check(
      'rrgIntensity 强度=到(100,100)距离',
      rrgIntensity(100, 100) === 0 && approx(rrgIntensity(110, 120), Math.hypot(10, 20), 1e-9),
      '基准点强度 0；(110,120) 强度 22.36',
    );
    const stats = computeRrgStats(model, series, lastFrame);
    const dwellSum = stats[0].dwell.leading + stats[0].dwell.improving + stats[0].dwell.lagging + stats[0].dwell.weakening;
    check(
      'computeRrgStats 统计维度与象限停留',
      stats.length === series.length &&
        dwellSum === lastFrame + 1 &&
        stats[0].frame === lastFrame &&
        stats[0].weight >= 1 &&
        stats[0].weight <= 12,
      `${stats.length} 个行业，停留合计 ${dwellSum}/${lastFrame + 1} 帧，权重 ${stats[0].weight}`,
    );
    check(
      'computeRrgStats 边界帧不越界',
      computeRrgStats(model, series, -1)[0].frame === 0 &&
        computeRrgStats(model, series, 99999)[0].frame === lastFrame &&
        computeRrgStats(model, [], 0).length === 0,
      'frame=-1 → 首帧；frame=99999 → 末帧；空序列 → 空结果',
    );
    const matrix = buildQuadMatrix(series, lastFrame, 60, model.perframe);
    check(
      'buildQuadMatrix 时间矩阵维度与帧覆盖',
      matrix.codes.length === series.length &&
        matrix.cells.length === series.length &&
        matrix.cells.every((row) => row.length === 60) &&
        matrix.colFrames.length === 60 &&
        matrix.colFrames[0][0] === 0 &&
        matrix.colFrames[59][1] === lastFrame &&
        matrix.cells.every((row) => row.every((c) => ANALYTICS_QUAD_ORDER.includes(c.quad))),
      `${matrix.cells.length} 行 × 60 列，帧范围 0..${matrix.colFrames[59][1]}`,
    );
  }

  /* ---------------- RRG：从价格推算 RS ---------------- */
  {
    const bench = mkBars(100, 0, 40);
    const strong = mkBars(100, 0.02, 40);
    const weak = mkBars(100, -0.01, 40);
    const rsStrong = computeRsFromPrices(strong, bench);
    const rsWeak = computeRsFromPrices(weak, bench);
    const lastStrong = rsStrong.r[rsStrong.r.length - 1];
    const lastWeak = rsWeak.r[rsWeak.r.length - 1];
    check(
      'computeRsFromPrices 股票强于基准 → RS > 100',
      isFinite(lastStrong) && lastStrong > 100,
      `强于基准：末值 RS-Ratio = ${lastStrong.toFixed(3)}（基准 100）`,
    );
    check(
      'computeRsFromPrices 股票弱于基准 → RS < 100',
      isFinite(lastWeak) && lastWeak < 100,
      `弱于基准：末值 RS-Ratio = ${lastWeak.toFixed(3)}（基准 100）`,
    );
    check(
      'computeRsFromPrices 输出与 K 线对齐',
      rsStrong.r.length === strong.length && rsStrong.m.length === strong.length,
      `r/m 各 ${rsStrong.r.length} 个点，与输入 K 线根数一致`,
    );
    const lastMom = rsStrong.m[rsStrong.m.length - 1];
    check(
      'computeRsFromPrices 动量基准为 100',
      isFinite(lastMom) && lastMom > 100,
      `强于基准：末值 RS-Momentum = ${lastMom.toFixed(3)}（>100 表示相对动量为正）`,
    );
  }

  /* ---------------- 尺度对齐 ---------------- */
  {
    // 构造「两轴量纲悬殊」的极端场景：RS 为 ±25 量级，M 含 +350 离群点
    const mk = (base: number, rAmp: number, mPeak: number): RrgSeries => {
      const r: number[] = [];
      const m: number[] = [];
      for (let i = 0; i < 40; i++) {
        r.push(100 + rAmp * Math.sin(i / 4));
        m.push(100 + (i === 20 ? mPeak : 2 * Math.cos(i / 3)));
      }
      return { code: `C${base}`, name: `标的${base}`, r, m };
    };
    const raw = [mk(1, 25, 350), mk(2, -18, 320), mk(3, 12, 300)];
    const snapshot = JSON.stringify(raw);
    const aligned = alignRrgAxes(raw);

    const allR = aligned.flatMap((s) => s.r);
    const allM = aligned.flatMap((s) => s.m);
    const rAmp = Math.max(...allR.map((v) => Math.abs(v - 100)));
    const mAmp = Math.max(...allM.map((v) => Math.abs(v - 100)));
    check(
      'alignRrgAxes 两轴半幅收敛到同一量级',
      rAmp > 0 && mAmp > 0 && Math.max(rAmp, mAmp) / Math.min(rAmp, mAmp) < 1.5,
      `RS 半幅 ${rAmp.toFixed(2)} / M 半幅 ${mAmp.toFixed(2)}（对齐前约 25 vs 350）`,
    );
    check(
      'alignRrgAxes 输出以 100 为中心且落在截尾区间内',
      allR.every((v) => v >= 100 - 3 * 3 - 1e-9 && v <= 100 + 3 * 3 + 1e-9) &&
        allM.every((v) => v >= 100 - 3 * 3 - 1e-9 && v <= 100 + 3 * 3 + 1e-9),
      `RS ∈ [${Math.min(...allR).toFixed(2)}, ${Math.max(...allR).toFixed(2)}]，M ∈ [${Math.min(...allM).toFixed(2)}, ${Math.max(...allM).toFixed(2)}]`,
    );
    check(
      'alignRrgAxes 不修改入参',
      JSON.stringify(raw) === snapshot,
      '原始序列保持不变（返回新对象）',
    );
    check(
      'alignRrgAxes 保持相对强弱排序',
      (() => {
        const last = (list: RrgSeries[]) => list.map((s) => s.r[s.r.length - 1]);
        const a = last(raw);
        const b = last(aligned);
        for (let i = 0; i < a.length; i++) {
          for (let j = i + 1; j < a.length; j++) {
            if (Math.sign(a[i] - a[j]) !== Math.sign(b[i] - b[j])) return false;
          }
        }
        return true;
      })(),
      '对齐是线性变换 + 截尾，末帧 RS 相对次序不变',
    );
  }

  /* ---------------- 市场风格 ---------------- */
  {
    const styles = [
      { code: 'BIG', name: '大盘', bars: mkBars(100, 0.02, 30) },
      { code: 'MID', name: '中盘', bars: mkBars(100, 0.01, 30) },
      { code: 'SML', name: '小盘', bars: mkBars(100, -0.01, 30) },
    ];
    const bench = mkBars(100, 0.005, 30);
    const ms = computeMarketStyle(styles, bench);
    check('computeMarketStyle 风格数量', ms.styles.length === 3, `${ms.styles.length} 个风格`);
    check(
      'computeMarketStyle RS 序列长度',
      ms.styles.every((s) => s.rs.length === 30 && s.mom.length === 30),
      '每个风格的 rs/mom 与输入 K 线等长',
    );
    check(
      'computeMarketStyle 象限合法',
      ms.styles.every((s) => s.quad in RRG_QUAD_LABEL),
      `象限分布：${ms.styles.map((s) => `${s.name}=${s.quad}`).join('，')}`,
    );
    check('computeMarketStyle 基准曲线', ms.benchmark.length === 30, `等权组合曲线 ${ms.benchmark.length} 个点`);
    const big = ms.styles.find((s) => s.code === 'BIG');
    const sml = ms.styles.find((s) => s.code === 'SML');
    check(
      'computeMarketStyle 强弱风格 RS 方向正确',
      !!big &&
        !!sml &&
        big.rs[big.rs.length - 1] > 100 &&
        sml.rs[sml.rs.length - 1] < 100,
      `大盘 RS=${big ? big.rs[big.rs.length - 1].toFixed(2) : 'NA'} / 小盘 RS=${sml ? sml.rs[sml.rs.length - 1].toFixed(2) : 'NA'}`,
    );
    const empty = computeMarketStyle([], bench);
    check('computeMarketStyle 空输入', empty.styles.length === 0 && empty.benchmark.length === 0, '空输入返回空结果');

    /*
     * 时间轴必须与 rs / mom **逐点对齐**。
     * 之前 StyleSeries 没有时间轴，市场风格页只能画「纯序号」横轴 ——
     * 250 个点挤在一起，既看不出是哪天，也没法按日期对齐多条曲线。
     */
    check(
      'computeMarketStyle 时间轴与 RS 逐点对齐',
      ms.styles.every(
        (s) => s.t.length === s.rs.length && s.t.length === s.mom.length && s.t.every((v, i) => i === 0 || v > s.t[i - 1]),
      ),
      ms.styles.map((s) => `${s.name}: ${s.t.length} 个时间点`).join('，'),
    );
    check(
      'computeMarketStyle 时间轴取自各自的 K 线',
      ms.styles.every((s) => {
        const src = styles.find((x) => x.code === s.code);
        return (
          !!src &&
          s.t.length === src.bars.length &&
          s.t[0] === src.bars[0].t &&
          s.t[s.t.length - 1] === src.bars[src.bars.length - 1].t
        );
      }),
      '首尾时间戳与输入 K 线一致',
    );

    /*
     * 动量必须与「相对轮动」页同一套轴（100 ± 3σ，|z| ≤ 3）。
     * 原始动量的量纲是 `100 + 100·dev/平均绝对偏差`，一个异常交易日就能顶到 ±400+，
     * 直接显示像坏数据 —— 标定只改量纲不改判定（z>0 ⟺ 原始动量>100）。
     */
    const moms = ms.styles.flatMap((s) => s.mom).filter((v) => isFinite(v));
    check(
      '市场风格：动量落在相对轮动页同一套轴（91~109）',
      moms.length > 0 && moms.every((v) => v >= 91 && v <= 109),
      `动量区间 ${Math.min(...moms).toFixed(2)} ~ ${Math.max(...moms).toFixed(2)}`,
    );

    /*
     * 图例色块与曲线颜色必须**同源**。
     * 修之前图例读 `s.color ?? '#5F92FF'`、曲线读页面里另一份 `colors[si]`，
     * 结果市场风格页五个图例色块全是蓝的，线却是黄/绿/橙/紫/蓝五色，对不上。
     */
    const five = [0, 1, 2, 3, 4].map((i) => styleColor({}, i));
    check(
      '市场风格：五条风格的图例色块颜色互不相同（不是全蓝）',
      new Set(five).size === five.length,
      five.join(' '),
    );
    check(
      '市场风格：调色板长度够用且按顺序轮转',
      STYLE_COLORS.length >= 5
        && styleColor({}, 5) === STYLE_COLORS[0]
        && styleColor({}, 1) === STYLE_COLORS[1],
      `${STYLE_COLORS.length} 色，第 6 条回到第 1 色`,
    );
    check(
      '市场风格：接口指定 color 时图例与曲线用同一个颜色',
      styleColor({ color: '#123456' }, 0) === '#123456' && styleColor({ color: '#123456' }, 3) === '#123456',
      'styleColor 是唯一取色入口 → 两边必然一致',
    );
  }

  /* ---------------- 资金流向诊断 ---------------- */
  {
    const mk = (code: string, pct: number, flow: number | null, amount = 1e10, up = 8, down = 2): Board => ({
      secid: `90.${code}` as Board['secid'],
      code,
      name: code,
      type: 'industry',
      pct,
      price: 0,
      change: 0,
      amount,
      upCount: up,
      downCount: down,
      leaderName: '',
      leaderPct: 0,
      mainNetInflow: flow,
    });

    const boards = [
      mk('A', 2, 1e8),
      mk('B', -2, 1e8),
      mk('C', 2, -1e8),
      mk('D', -2, -1e8),
      mk('E', 1, null),
    ];
    const fm = computeFlowMetrics(boards);
    check(
      'computeFlowMetrics 四象限分类正确',
      fm[0].quadrant === 'strongIn' && fm[1].quadrant === 'weakIn' &&
        fm[2].quadrant === 'strongOut' && fm[3].quadrant === 'weakOut' && fm[4].quadrant === null,
      `${fm.slice(0, 4).map((m) => m.quadrant).join('/')}；缺资金 → null`,
    );
    check(
      'computeFlowMetrics 净流入率与广度',
      approx(fm[0].netRate ?? 0, 1, 1e-9) && approx(fm[0].breadth, 0.8, 1e-9) && fm[4].netRate === null,
      '1e8 / 1e10 = 1%；广度 8/(8+2) = 0.8；缺资金不冒充 0',
    );

    const hot = marketTemperature(computeFlowMetrics([
      mk('A', 2, 1e8), mk('B', 1, 2e8), mk('C', 3, 1e8),
    ]));
    const cold = marketTemperature(computeFlowMetrics([
      mk('X', 2, -1e8), mk('Y', 1, -2e8), mk('Z', -1, -1e8), mk('W', -2, -3e8),
    ]));
    const empty = marketTemperature([]);
    check(
      'marketTemperature 冷热两端与空数据',
      hot.inflowCount === 3 && hot.label === 'RISK ON' &&
        cold.inflowCount === 0 && cold.label === 'RISK OFF' && empty.label === 'QUIET',
      `热 ${hot.score}/${hot.label}；冷 ${cold.score}/${cold.label}；空 ${empty.score}/${empty.label}`,
    );

    const div = findDivergences(fm, 2);
    check(
      'findDivergences 只取有资金数据且按背离分降序',
      div.length === 2 && div.every((m) => m.netRate !== null) && div[0].divergence >= div[1].divergence,
      `前 2 项背离分 ${div.map((m) => m.divergence.toFixed(2)).join('/')}，缺资金的 E 被排除`,
    );

    /** 三周期同向：用递增时间戳构造 20 日序列 */
    const mkPoints = (sig: number) =>
      Array.from({ length: 20 }, (_, i) => ({ t: 1700000000000 + i * 86400_000, main: sig * 1000 }));
    const pos = flowAlignment(mkPoints(1));
    const neg = flowAlignment(mkPoints(-1));
    const mixed = flowAlignment([
      ...mkPoints(1).slice(0, 19),
      { t: 1700000000000 + 19 * 86400_000, main: -1000 },
    ]);
    const short = flowAlignment(mkPoints(1).slice(0, 10));
    check(
      'flowAlignment 三周期同向判定',
      pos.aligned && pos.direction === 1 && neg.aligned && neg.direction === -1 &&
        !mixed.aligned && mixed.direction === 0 && !short.aligned,
      `全正=${pos.direction} 全负=${neg.direction} 末日反转=${mixed.direction} 仅10日=${short.direction}`,
    );
    check(
      'flowAlignment 窗口合计与空序列',
      pos.d1.sum === 1000 && pos.d5.sum === 5000 && pos.d20.sum === 20000 &&
        !flowAlignment([]).aligned && flowAlignment([]).d20.sign === 0,
      `1/5/20 日合计 ${pos.d1.sum}/${pos.d5.sum}/${pos.d20.sum}；空序列不误判为持续`,
    );
  }

  return { ok, details };
}
