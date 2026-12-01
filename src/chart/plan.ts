/**
 * 图表装配（指标 → 序列 / 叠加层）
 * ------------------------------------------------------------------
 * 之前这套逻辑写在布局页（src/pages/layoutPage.ts）内部，
 * 于是「布局页的 K 线窗格」和「个股详情页」无法共享同一套装配规则 ——
 * 两边各写一份 inevitably 会漂移（指标画法、副图分组、缠论叠加）。
 *
 * 这里把它抽成公共模块，布局页与个股详情页都从这里取，
 * 保证「同一个指标在任何页面画出来都一样」。
 */

import type { Bar, IndicatorResult, IndicatorSpec } from '../core/types';
import { store } from '../core/store';
import { computeIndicator, INDICATORS } from '../indicators/registry';
import { runChan } from '../chan';
import { evalTscript, type TscriptResult } from '../core/tscript';
import type { ChartOverlay, SeriesDef } from './chart';
import { themeOf } from './theme';

/**
 * 主图叠加序列配色（依次轮转）。
 *
 * ⚠️ 深色主题的取值是原版引擎的配色；浅色主题必须用**等价的深色变体**
 * （见 `theme.ts` 的 `LIGHT_THEME.overlay`）——
 * 原版的 #FBBF24 在白底上只有 1.67:1，等于没画。
 */
export const OVERLAY_COLORS = themeOf('dark').overlay;

/** 图表规格（与 ChartHandle.setSpec 的入参一致） */
export type ChartSpecPatch = Parameters<import('./chart').ChartHandle['setSpec']>[0];

/**
 * 指标 → 图表序列的映射。
 * 指标计算层只给出「行数组」，每一行的语义由指标自身决定，
 * 这里按各指标的真实含义映射为线 / 柱 / 带 / 阶梯 / 面积。
 *
 * @param theme 主题 —— 决定指标线配色（浅色主题下必须换深色变体）
 */
export function planSeries(
  id: string,
  result: IndicatorResult,
  spec: IndicatorSpec | undefined,
  theme: 'dark' | 'light' = 'dark',
): SeriesDef[] {
  const v = result.values;
  const empty = (): (number | null)[] => [];
  const C = themeOf(theme).indicator;
  const mk = (
    suffix: string,
    name: string,
    data: (number | null)[],
    kind: SeriesDef['kind'],
    color: string,
    extra?: Partial<SeriesDef>,
  ): SeriesDef => ({
    id: `${id}_${suffix}`,
    name,
    data,
    kind,
    color,
    width: 1.2,
    ...extra,
  });

  switch (id) {
    /* MACD：DIF 线 + DEA 线 + 柱 */
    case 'macd':
      return [
        mk('dif', 'DIF', v[0] ?? empty(), 'line', C.dif),
        mk('dea', 'DEA', v[1] ?? empty(), 'line', C.dea),
        mk('hist', 'MACD', v[2] ?? empty(), 'histogram', C.hist, { baseline: 0 }),
      ];

    /* BOLL：上轨(data)/下轨(data2) 成带，中轨单独一条线 */
    case 'boll': {
      const band = mk('band', spec?.name ?? 'BOLL', v[1] ?? empty(), 'band', C.band, { width: 1 });
      band.data2 = v[2] ?? empty();
      return [band, mk('mid', 'MA', v[0] ?? empty(), 'line', C.ma)];
    }

    /* VOL：成交量柱 + 两条均量线 */
    case 'vol':
      return [
        mk('vol', '成交量', v[0] ?? empty(), 'histogram', C.vol, { baseline: 0 }),
        mk('ma5', 'MA5', v[1] ?? empty(), 'line', C.ma5),
        mk('ma10', 'MA10', v[2] ?? empty(), 'line', C.ma10),
      ];

    /* KDJ：三条线 */
    case 'kdj':
      return [
        mk('k', 'K', v[0] ?? empty(), 'line', C.k),
        mk('d', 'D', v[1] ?? empty(), 'line', C.d),
        mk('j', 'J', v[2] ?? empty(), 'line', C.j),
      ];

    /* 超级趋势：按方向拆成绿涨 / 红跌两段阶梯 */
    case 'supertrend': {
      const dir = v[2] ?? empty();
      const line = (result.meta?.st_line as (number | null)[] | undefined) ?? v[0] ?? empty();
      return [
        mk('up', '超级趋势', line.map((x, i) => (dir[i] === 1 ? x : null)), 'step', C.up, { width: 1.4 }),
        mk('down', '超级趋势', line.map((x, i) => (dir[i] === -1 ? x : null)), 'step', C.down, { width: 1.4 }),
      ];
    }

    /* 多空隧道：上下两条阶梯轨道 */
    case 'tunnel':
      return [
        mk('upper', '隧道上轨', v[0] ?? empty(), 'step', C.up, { width: 1.2 }),
        mk('lower', '隧道下轨', v[1] ?? empty(), 'step', C.down, { width: 1.2 }),
      ];

    /* 聪明钱：资金流面积 + 累计线 */
    case 'smartmoney':
      return [
        mk('flow', '聪明钱', v[0] ?? empty(), 'area', C.flow, { baseline: 0 }),
        mk('cum', '累计', v[1] ?? empty(), 'line', C.cum),
      ];

    /* 其余指标：逐行绘制 */
    default: {
      const kind: SeriesDef['kind'] =
        spec?.draw === 'histogram' ? 'histogram'
          : spec?.draw === 'band' ? 'band'
            : spec?.draw === 'area' ? 'area'
              : spec?.draw === 'step' ? 'step'
                : 'line';
      const palette = themeOf(theme).overlay;
      return v.map((row, si) =>
        mk(String(si), spec?.name ?? id, row, kind, palette[si % palette.length], {
          baseline: kind === 'histogram' ? 0 : undefined,
        }));
    }
  }
}

/** 缠论结构绘制（笔 / 线段 / 中枢 / 买卖点） */
export function drawChanOverlay(
  ctx: CanvasRenderingContext2D,
  geom: { xOf(i: number): number; yOf(p: number): number },
  helpers: { px(e: number): number; ln(e: number): number },
  chan: ReturnType<typeof runChan>,
  theme: 'dark' | 'light' = 'dark',
): void {
  const C = themeOf(theme).indicator;
  // 笔
  ctx.strokeStyle = C.chanBi;
  ctx.lineWidth = 1.4;
  for (const bi of chan.bis) {
    ctx.beginPath();
    ctx.moveTo(geom.xOf(bi.startIndex), geom.yOf(bi.startPrice));
    ctx.lineTo(geom.xOf(bi.endIndex), geom.yOf(bi.endPrice));
    ctx.stroke();
  }
  // 线段
  ctx.strokeStyle = C.chanDu;
  ctx.lineWidth = 1.8;
  for (const dd of chan.duanduans) {
    ctx.beginPath();
    ctx.moveTo(geom.xOf(dd.startIndex), geom.yOf(dd.startPrice));
    ctx.lineTo(geom.xOf(dd.endIndex), geom.yOf(dd.endPrice));
    ctx.stroke();
  }
  // 中枢
  ctx.strokeStyle = C.chanZhong;
  ctx.fillStyle = theme === 'light' ? 'rgba(124,58,237,.12)' : 'rgba(167,139,250,.12)';
  ctx.lineWidth = 1;
  for (const zs of chan.zhongshus) {
    const x1 = geom.xOf(zs.startIndex);
    const x2 = geom.xOf(zs.endIndex);
    const y1 = geom.yOf(zs.zg);
    const y2 = geom.yOf(zs.zd);
    ctx.fillRect(x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1));
    ctx.strokeRect(x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1));
  }
  // 买卖点
  ctx.fillStyle = C.chanTrade;
  ctx.font = '10px sans-serif';
  for (const tp of chan.tradePoints) {
    const x = geom.xOf(tp.index);
    const y = geom.yOf(tp.price);
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(tp.type, x + 4, y - 2);
  }
  void helpers;
}

/**
 * 按指标清单装配图表规格。
 *
 * @param bars K 线
 * @param indicatorIds 指标 id 列表
 * @param style 蜡烛样式
 * @param opts.theme 主题（默认取当前设置）
 * @param opts.allowed 指标可用性判定（默认按会员档位判定）
 * @param opts.scripts 自定义 TScript 脚本（画到图上的脚本）
 */
export function buildChartSpec(
  bars: Bar[],
  indicatorIds: string[],
  style: string,
  opts: {
    theme?: 'dark' | 'light';
    allowed?: (id: string) => boolean;
    scripts?: { name: string; code: string }[];
  } = {},
): ChartSpecPatch {
  const overlays: ChartOverlay[] = [];
  const subSeries: SeriesDef[] = [];
  const allowed = opts.allowed ?? ((id: string) => store.hasIndicator(id));
  // 主题在这里定一次：指标线、缠论叠加、脚本线都用它取色，避免半深半浅
  const theme: 'dark' | 'light' = opts.theme ?? store.get().settings.theme;
  const overlayPalette = themeOf(theme).overlay;

  for (const id of indicatorIds) {
    if (!allowed(id)) continue;
    let result: IndicatorResult;
    try {
      result = computeIndicator(id as never, bars, {});
    } catch {
      continue;
    }
    const spec = INDICATORS.find((i) => i.id === id);
    if (id.startsWith('chan_')) {
      const chan = runChan(bars);
      overlays.push({
        id,
        name: spec?.name ?? id,
        draw: (ctx, geom, helpers) => drawChanOverlay(ctx, geom, helpers, chan, theme),
      });
      continue;
    }

    const series = planSeries(id, result, spec, theme);
    if (spec?.pane === 'sub') {
      subSeries.push(...series);
    } else {
      // 主图叠加：同一指标的序列合并在一个 overlay 内，便于统一开关
      overlays.push({ id, name: spec?.name ?? id, series });
    }
  }

  // 副图按指标分组，每个指标一个副图窗格
  const subPanes: { title: string; height: number; series: SeriesDef[] }[] = [];
  for (const id of indicatorIds) {
    const spec = INDICATORS.find((i) => i.id === id);
    if (!spec || spec.pane !== 'sub') continue;
    const rows = subSeries.filter((s) => s.id.startsWith(`${id}_`));
    if (rows.length) subPanes.push({ title: spec.name, height: 80, series: rows });
  }

  /*
   * 自定义 TScript 脚本。
   * ------------------------------------------------------------------
   * 「AI 写指标」此前只产出文本，图表引擎不执行 ——
   * 现在有解释器（src/core/tscript.ts），脚本要能真的画到图上。
   *
   * 脚本里的每条输出按 `// @pane: sub` 指令决定落在主图还是副图：
   *   · 主图 → 叠加成一条线（与内置指标同等对待）；
   *   · 副图 → 单独开一个副图窗格。
   * 脚本解析或求值出错时**整段跳过**，不能把图表画崩。
   */
  for (const [si, script] of (opts.scripts ?? []).entries()) {
    if (!script.code?.trim()) continue;
    let res: TscriptResult;
    try {
      res = evalTscript(script.code, bars);
    } catch {
      continue;
    }
    if (res.errors.length && !res.outputs.length) continue;
    /*
     * 按 `@pane` 指令块分组：
     *   · 主图：每个块一个 overlay（多块 → 多条叠加线组）
     *   · 副图：每个块一个**独立**副图窗格
     * 独立成窗很关键 —— 0/1 的信号线（金叉/死叉）必须有自己的坐标轴，
     * 否则和 MACD 的 ±50 共用一根轴，信号会被压成一条贴底线，看不见。
     */
    const mainBlocks = new Map<number, SeriesDef[]>();
    const subBlocks = new Map<number, SeriesDef[]>();
    res.outputs.forEach((o, oi) => {
      if (!o.values.some((v) => v !== null)) return;
      const def: SeriesDef = {
        id: `ts_${si}_${oi}_${o.name}`,
        name: o.name,
        data: o.values,
        kind: 'line',
        color: overlayPalette[oi % overlayPalette.length],
        width: 1.2,
      };
      const bucket = o.pane === 'sub' ? subBlocks : mainBlocks;
      const rows = bucket.get(o.group) ?? [];
      rows.push(def);
      bucket.set(o.group, rows);
    });
    const scriptName = script.name || '脚本指标';
    let mi = 0;
    for (const [, rows] of mainBlocks) {
      overlays.push({ id: `ts_${si}_${mi++}_${scriptName}`, name: scriptName, series: rows });
    }
    let bi = 0;
    for (const [, rows] of subBlocks) {
      /*
       * 标题要能看出这个副图画的是什么。
       * 只写脚本名的话，「测试双均线」这种名字会让人以为副图里是均线，
       * 实际里面可能只有一条量能线 —— 名字和内容对不上是最难查的一类问题。
       */
      const label = rows[0].name;
      const title = bi === 0
        ? (rows.length === 1 ? `${scriptName} · ${label}` : scriptName)
        : `${scriptName} · ${label}`;
      subPanes.push({ title, height: 80, series: rows });
      bi += 1;
    }
  }

  return {
    bars,
    overlays,
    subPanes,
    style: style as 'hollow',
    // 选了 VOL 指标时，VOL 副图本身已经画了成交量柱，
    // 再叠一层内置成交量副区就是**同一个数据画两遍**（个股详情页实测可见）。
    showVolume: !indicatorIds.includes('vol'),
    showGrid: true,
    theme,
  } as ChartSpecPatch;
}
