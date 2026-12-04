/**
 * 轻量 SVG 图表（柱状 / 折线 / 雷达）
 * ------------------------------------------------------------------
 * tanghulu 无 ECharts 依赖，`src/chart/chart.ts` 是 K 线专用，
 * 财务面板的柱线/雷达用本模块即可，零依赖、随主题变量自适应。
 * 所有函数在没有有效数据时返回空 <svg>，不抛异常。
 */

/** 默认画布尺寸（财务卡片内宽度受限，取小一点） */
const W = 260;
const H = 92;
const PAD = 6;
/** 雷达图尺寸 */
const RADAR_SIZE = 132;
const RADAR_R = 48;

/** 创建 SVG 元素（带命名空间，不能用 el()） */
function svg(tag: string, attrs: Record<string, string> = {}): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * 过滤出有效数值对（null / undefined / NaN 剔除，保持索引对齐）。
 * 注意：不能先 Number(v) 再判断——Number(null)===0 会把缺失值画成 0。
 */
function validPairs(values: (number | null | undefined)[]): { i: number; v: number }[] {
  return values
    .map((v, i) => ({ i, v }))
    .filter((x): x is { i: number; v: number } =>
      x.v !== null && x.v !== undefined && Number.isFinite(x.v));
}

/** 共享坐标轴绘图区 */
interface Frame { x: (i: number, total: number) => number; y: (v: number, min: number, span: number) => number }

function frame(): Frame {
  return {
    x: (i, total) => PAD + (i / Math.max(total - 1, 1)) * (W - 2 * PAD),
    // span 由调用方的 `max - min || 1` 保证 ≥1，无需重复兜底
    y: (v, min, span) => H - PAD - ((v - min) / span) * (H - 2 * PAD),
  };
}

/**
 * 分组柱状图：每个标签一组，组内多序列并排。
 * @param labels 横轴标签
 * @param series 序列数组（name/color/values）
 */
export function barChart(labels: string[], series: { name: string; color: string; values: (number | null | undefined)[] }[]): SVGElement {
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: String(H), preserveAspectRatio: 'none' });
  const all = series.flatMap((s) => validPairs(s.values).map((x) => x.v));
  if (!all.length || !labels.length) return root;

  /** 柱状图从 0 起算，避免负值序列错位 */
  const min = Math.min(0, ...all);
  const max = Math.max(0, ...all);
  const span = max - min || 1;
  const g = frame();
  const zero = g.y(0, min, span);
  /** 每组宽度与单柱宽度 */
  const groupW = (W - 2 * PAD) / labels.length;
  const barW = Math.max(2, (groupW - 4) / Math.max(series.length, 1));

  root.append(svg('line', { x1: String(PAD), y1: String(zero), x2: String(W - PAD), y2: String(zero), stroke: 'var(--outline)', 'stroke-width': '1' }));
  series.forEach((s, si) => {
    validPairs(s.values).forEach(({ i, v }) => {
      const y = g.y(v, min, span);
      const x = PAD + i * groupW + 2 + si * barW;
      root.append(svg('rect', {
        x: x.toFixed(1), y: Math.min(y, zero).toFixed(1),
        width: (barW - 1).toFixed(1), height: Math.max(Math.abs(zero - y), 0.5).toFixed(1),
        fill: s.color, opacity: '0.85', rx: '1',
      }));
    });
  });
  return root;
}

/**
 * 多序列折线图（支持不同量纲：每条线各自归一化到 0~1）。
 * 适用于 ROE / 毛利率 / 净利率这种百分比混排，但**不能据此比较绝对值**，仅看趋势。
 * @param labels 横轴标签
 * @param series 序列数组
 */
export function lineChart(labels: string[], series: { name: string; color: string; values: (number | null | undefined)[] }[]): SVGElement {
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: String(H), preserveAspectRatio: 'none' });
  if (!labels.length) return root;
  const g = frame();

  series.forEach((s) => {
    const pairs = validPairs(s.values);
    if (pairs.length < 2) return;
    /** 每条线独立归一化（不同量纲不共用一个 y 轴） */
    const vals = pairs.map((x) => x.v);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pts = pairs.map(({ i, v }) => `${g.x(i, labels.length).toFixed(1)},${g.y(v, min, span).toFixed(1)}`).join(' ');
    root.append(svg('polyline', { points: pts, fill: 'none', stroke: s.color, 'stroke-width': '1.6' }));
  });
  return root;
}

/**
 * 雷达图：五维评分等 0~100 指标。
 * @param items [{label,value}]，value 假设 0~100（超出会截断到边界）
 */
export function radarChart(items: { label: string; value: number | null | undefined }[]): SVGElement {
  const root = svg('svg', {
    viewBox: `0 0 ${RADAR_SIZE} ${RADAR_SIZE}`, width: String(RADAR_SIZE), height: String(RADAR_SIZE),
  });
  if (items.length < 3) return root;
  const cx = RADAR_SIZE / 2;
  const cy = RADAR_SIZE / 2;
  /** 第 i 个顶点的角度（从正上方开始顺时针） */
  const angle = (i: number): number => (Math.PI * 2 * i) / items.length - Math.PI / 2;
  /** 极坐标 → 画布坐标 */
  const pt = (i: number, r: number): [number, number] => [
    cx + Math.cos(angle(i)) * r,
    cy + Math.sin(angle(i)) * r,
  ];

  /** 背景网格：3 圈 + 轴线 */
  for (const ratio of [0.33, 0.66, 1]) {
    const pts = items.map((_, i) => pt(i, RADAR_R * ratio).map((n) => n.toFixed(1)).join(',')).join(' ');
    root.append(svg('polygon', { points: pts, fill: 'none', stroke: 'var(--outline)', 'stroke-width': '1' }));
  }
  items.forEach((_, i) => {
    const [x, y] = pt(i, RADAR_R);
    root.append(svg('line', { x1: String(cx), y1: String(cy), x2: x.toFixed(1), y2: y.toFixed(1), stroke: 'var(--outline)' }));
  });

  /** 数据多边形 */
  const dataPts = items.map((it, i) => {
    const v = Math.max(0, Math.min(100, Number(it.value) || 0));
    return pt(i, (v / 100) * RADAR_R).map((n) => n.toFixed(1)).join(',');
  }).join(' ');
  root.append(svg('polygon', {
    points: dataPts, fill: 'var(--accent)', 'fill-opacity': '0.25', stroke: 'var(--accent)', 'stroke-width': '1.6',
  }));

  /** 顶点标注中文名（半径外扩 10px） */
  items.forEach((it, i) => {
    const [x, y] = pt(i, RADAR_R + 10);
    const text = svg('text', {
      x: x.toFixed(1), y: (y + 3).toFixed(1), 'text-anchor': 'middle',
      fill: 'var(--text-3)', 'font-size': '10',
    });
    text.textContent = it.label;
    root.append(text);
  });
  return root;
}

/**
 * 图例：颜色点 + 序列名，水平排列。
 * @param series 序列数组
 */
export function chartLegend(series: { name: string; color: string }[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'row';
  wrap.style.cssText = 'gap:12px;flex-wrap:wrap;justify-content:center';
  for (const s of series) {
    const item = document.createElement('span');
    item.className = 'page__sub';
    const dot = document.createElement('span');
    dot.style.cssText = `display:inline-block;width:8px;height:8px;border-radius:50%;background:${s.color};margin-right:4px`;
    item.append(dot, document.createTextNode(s.name));
    wrap.append(item);
  }
  return wrap;
}
