/**
 * 指标目录与统一调用入口
 * ------------------------------------------------------------------
 * - INDICATORS：全部指标的描述（供图表层绘制与参数面板使用）
 * - computeIndicator / computeAll：统一计算入口
 * - DEFAULT_PARAMS：各指标默认参数
 *
 * 约定：
 *  - values 为 number | null[][]，行数与 bars 无关（由指标自身决定），
 *    每行长度恒等于 bars.length，数据不足处填 null；
 *  - meta 存放额外绘制数据（中枢矩形、笔的起止索引、分布直方图等），键名用小写下划线。
 */

import type { Bar, IndicatorId, IndicatorResult, IndicatorSpec } from '../core/types';
import {
  atrOf, bollOf, closesOf, ema, kdjOf, macdOf, rsiOf, sma, volumesOf,
} from './basic';
import { smartMoney, superTrend } from './advanced';
import { adRange, pdRange, vpRange, vpSingle } from './distribution';
import {
  buildBis, buildDuanduans, buildZhongshus, computeTunnel, findFenxing, findTradePoints, mergeBars, runChan,
} from '../chan';

/* ------------------------------------------------------------------ */
/* 指标目录                                                            */
/* ------------------------------------------------------------------ */

export const INDICATORS: IndicatorSpec[] = [
  {
    id: 'ma', name: 'MA 均线', pane: 'main', draw: 'line', warmup: 2,
    params: [
      { key: 'n', label: '周期', default: 5, min: 2, max: 250, step: 1 },
      { key: 'n2', label: '周期2', default: 10, min: 0, max: 250, step: 1 },
      { key: 'n3', label: '周期3', default: 20, min: 0, max: 250, step: 1 },
    ],
  },
  {
    id: 'ema', name: 'EMA 指数均线', pane: 'main', draw: 'line', warmup: 1,
    params: [
      { key: 'n', label: '周期', default: 12, min: 2, max: 250, step: 1 },
      { key: 'n2', label: '周期2', default: 26, min: 0, max: 250, step: 1 },
    ],
  },
  {
    id: 'macd', name: 'MACD', pane: 'sub', draw: 'custom', custom: 'macd', warmup: 26,
    params: [
      { key: 'fast', label: '快线', default: 12, min: 2, max: 100, step: 1 },
      { key: 'slow', label: '慢线', default: 26, min: 3, max: 200, step: 1 },
      { key: 'signal', label: '信号', default: 9, min: 2, max: 100, step: 1 },
    ],
  },
  {
    id: 'boll', name: 'BOLL 布林带', pane: 'main', draw: 'band', warmup: 20,
    params: [
      { key: 'n', label: '周期', default: 20, min: 5, max: 250, step: 1 },
      { key: 'k', label: '倍数', default: 2, min: 0.5, max: 5, step: 0.1 },
    ],
  },
  {
    id: 'atr', name: 'ATR 真实波幅', pane: 'main', draw: 'line', warmup: 14,
    params: [{ key: 'n', label: '周期', default: 14, min: 2, max: 250, step: 1 }],
  },
  {
    id: 'rsi', name: 'RSI 相对强弱', pane: 'sub', draw: 'line', warmup: 15,
    params: [{ key: 'n', label: '周期', default: 14, min: 2, max: 250, step: 1 }],
  },
  {
    id: 'kdj', name: 'KDJ 随机指标', pane: 'sub', draw: 'line', warmup: 9,
    params: [
      { key: 'n', label: 'RSV', default: 9, min: 2, max: 250, step: 1 },
      { key: 'm1', label: 'K 平滑', default: 3, min: 1, max: 100, step: 1 },
      { key: 'm2', label: 'D 平滑', default: 3, min: 1, max: 100, step: 1 },
    ],
  },
  {
    id: 'vol', name: 'VOL 成交量', pane: 'sub', draw: 'histogram', warmup: 10,
    params: [
      { key: 'fast', label: '均量快线', default: 5, min: 1, max: 250, step: 1 },
      { key: 'slow', label: '均量慢线', default: 10, min: 1, max: 250, step: 1 },
    ],
  },
  {
    id: 'supertrend', name: '超级趋势', pane: 'main', draw: 'step', warmup: 10,
    params: [
      { key: 'period', label: 'ATR 周期', default: 10, min: 2, max: 250, step: 1 },
      { key: 'mult', label: '倍数', default: 3, min: 0.5, max: 10, step: 0.1 },
    ],
  },
  {
    id: 'smartmoney', name: '聪明钱', pane: 'sub', draw: 'area', warmup: 20,
    params: [{ key: 'ratioPeriod', label: '量比周期', default: 20, min: 2, max: 250, step: 1 }],
  },
  {
    id: 'tunnel', name: '多空隧道', pane: 'main', draw: 'step', warmup: 5, custom: 'tunnel',
    params: [],
  },
  {
    id: 'chan_merge', name: '缠论·包含处理', pane: 'main', draw: 'custom', custom: 'chan_merge', warmup: 2,
    params: [],
  },
  {
    id: 'chan_fenxing', name: '缠论·分型', pane: 'main', draw: 'custom', custom: 'chan_fenxing', warmup: 5,
    params: [],
  },
  {
    id: 'chan_bi', name: '缠论·笔', pane: 'main', draw: 'custom', custom: 'chan_bi', warmup: 5,
    params: [],
  },
  {
    id: 'chan_duanduan', name: '缠论·线段', pane: 'main', draw: 'custom', custom: 'chan_duanduan', warmup: 9,
    params: [],
  },
  {
    id: 'chan_zhongshu', name: '缠论·中枢', pane: 'main', draw: 'custom', custom: 'chan_zhongshu', warmup: 9,
    params: [{ key: 'smart', label: '智能版中枢', default: 0, min: 0, max: 1, step: 1 }],
  },
  {
    id: 'vp_single', name: '成交量分布（单根K）', pane: 'sub', draw: 'custom', custom: 'vp_single', warmup: 1,
    params: [{ key: 'buckets', label: '桶数', default: 20, min: 5, max: 100, step: 1 }],
  },
  {
    id: 'vp_range', name: '成交量分布（区间）', pane: 'sub', draw: 'custom', custom: 'vp_range', warmup: 1,
    params: [{ key: 'buckets', label: '桶数', default: 24, min: 6, max: 100, step: 1 }],
  },
  {
    id: 'pd_range', name: '价格分布', pane: 'sub', draw: 'custom', custom: 'pd_range', warmup: 1,
    params: [{ key: 'buckets', label: '桶数', default: 24, min: 6, max: 100, step: 1 }],
  },
  {
    id: 'ad_range', name: '振幅分布', pane: 'sub', draw: 'custom', custom: 'ad_range', warmup: 1,
    params: [{ key: 'buckets', label: '桶数', default: 24, min: 6, max: 100, step: 1 }],
  },
];

/** 默认参数表 */
export const DEFAULT_PARAMS: Record<IndicatorId, Record<string, number>> = {
  ma: { n: 5, n2: 10, n3: 20 },
  ema: { n: 12, n2: 26 },
  macd: { fast: 12, slow: 26, signal: 9 },
  boll: { n: 20, k: 2 },
  atr: { n: 14 },
  rsi: { n: 14 },
  kdj: { n: 9, m1: 3, m2: 3 },
  vol: { fast: 5, slow: 10 },
  supertrend: { period: 10, mult: 3 },
  smartmoney: { ratioPeriod: 20 },
  tunnel: {},
  chan_merge: {},
  chan_fenxing: {},
  chan_bi: {},
  chan_duanduan: {},
  chan_zhongshu: { smart: 0 },
  vp_single: { buckets: 20 },
  vp_range: { buckets: 24 },
  pd_range: { buckets: 24 },
  ad_range: { buckets: 24 },
};

const SPEC_MAP = new Map<IndicatorId, IndicatorSpec>(INDICATORS.map((s) => [s.id, s]));

/**
 * 获取指标描述
 * @throws 未知指标时抛出明确错误
 */
export function indicatorSpec(id: IndicatorId): IndicatorSpec {
  const spec = SPEC_MAP.get(id);
  if (!spec) throw new Error(`未知指标：${String(id)}`);
  return spec;
}

/* ------------------------------------------------------------------ */
/* 计算入口                                                            */
/* ------------------------------------------------------------------ */

const nullRow = (len: number): (number | null)[] => new Array(len).fill(null);

/**
 * 计算单个指标
 * @param id 指标 id
 * @param bars K 线
 * @param params 参数（缺省使用 DEFAULT_PARAMS）
 * @throws 未知指标时抛出明确错误
 */
export function computeIndicator(
  id: IndicatorId,
  bars: Bar[],
  params?: Record<string, number>,
): IndicatorResult {
  const spec = SPEC_MAP.get(id);
  if (!spec) throw new Error(`未知指标：${String(id)}`);
  const len = bars.length;
  const p: Record<string, number> = { ...(DEFAULT_PARAMS[id] ?? {}), ...(params ?? {}) };

  switch (id) {
    /* ---------------- 基础指标 ---------------- */
    case 'ma': {
      const periods = [p.n, p.n2, p.n3].filter((x) => x && x > 0);
      const src = closesOf(bars);
      return { id, values: periods.map((n) => sma(src, n)) };
    }
    case 'ema': {
      const periods = [p.n, p.n2].filter((x) => x && x > 0);
      const src = closesOf(bars);
      return { id, values: periods.map((n) => ema(src, n)) };
    }
    case 'macd': {
      const { dif, dea, hist } = macdOf(closesOf(bars), p.fast, p.slow, p.signal);
      return { id, values: [dif, dea, hist] };
    }
    case 'boll': {
      const { mid, upper, lower } = bollOf(closesOf(bars), p.n, p.k);
      return { id, values: [mid, upper, lower] };
    }
    case 'atr': {
      return { id, values: [atrOf(bars, p.n)] };
    }
    case 'rsi': {
      return { id, values: [rsiOf(closesOf(bars), p.n)] };
    }
    case 'kdj': {
      const { k, d, j } = kdjOf(bars, p.n, p.m1, p.m2);
      return { id, values: [k, d, j] };
    }
    case 'vol': {
      const v = volumesOf(bars);
      return { id, values: [v, sma(v, p.fast), sma(v, p.slow)] };
    }

    /* ---------------- 高阶指标 ---------------- */
    case 'supertrend': {
      const st = superTrend(bars, p.period, p.mult);
      return { id, values: [st.upper, st.lower, st.direction], meta: { st_line: st.line } };
    }
    case 'smartmoney': {
      const sm = smartMoney(bars, p.ratioPeriod);
      return {
        id,
        values: [sm.flow, sm.cumulative, sm.direction],
        meta: {
          volume_ratio: sm.volumeRatio,
          cumulative_total: sm.cumulative.length ? sm.cumulative[sm.cumulative.length - 1] : 0,
        },
      };
    }

    /* ---------------- 缠论系 ---------------- */
    case 'tunnel': {
      const chan = runChan(bars);
      const t = computeTunnel(bars, chan.bis);
      return { id, values: [t.upper, t.lower, t.direction], meta: { bis_count: chan.bis.length } };
    }
    case 'chan_merge': {
      const merged = mergeBars(bars);
      const high = nullRow(len);
      const low = nullRow(len);
      for (const m of merged) {
        const i = m.startIndex ?? m.index;
        if (i >= 0 && i < len) { high[i] = m.high; low[i] = m.low; }
      }
      return { id, values: [high, low], meta: { merged } };
    }
    case 'chan_fenxing': {
      const merged = mergeBars(bars);
      const fxs = findFenxing(merged);
      const top = nullRow(len);
      const bottom = nullRow(len);
      for (const f of fxs) {
        const i = f.rawIndex ?? f.index;
        if (i >= 0 && i < len) { if (f.type === 'top') top[i] = f.price; else bottom[i] = f.price; }
      }
      return { id, values: [top, bottom], meta: { fenxing: fxs } };
    }
    case 'chan_bi': {
      const chan = runChan(bars);
      const up = nullRow(len);
      const down = nullRow(len);
      for (const b of chan.bis) {
        const row = b.type === 'up' ? up : down;
        if (b.startIndex >= 0 && b.startIndex < len) row[b.startIndex] = b.startPrice;
        if (b.endIndex >= 0 && b.endIndex < len) row[b.endIndex] = b.endPrice;
      }
      return { id, values: [up, down], meta: { bis: chan.bis } };
    }
    case 'chan_duanduan': {
      const chan = runChan(bars);
      const up = nullRow(len);
      const down = nullRow(len);
      for (const d of chan.duanduans) {
        const row = d.up ? up : down;
        if (d.startIndex >= 0 && d.startIndex < len) row[d.startIndex] = d.startPrice;
        if (d.endIndex >= 0 && d.endIndex < len) row[d.endIndex] = d.endPrice;
      }
      return { id, values: [up, down], meta: { duanduans: chan.duanduans } };
    }
    case 'chan_zhongshu': {
      const chan = runChan(bars, { zhongshuVersion: p.smart >= 1 ? 'smart' : 'classic' });
      const zg = nullRow(len);
      const zd = nullRow(len);
      for (const z of chan.zhongshus) {
        for (let i = z.startIndex; i <= z.endIndex && i < len; i++) {
          if (i < 0) continue;
          zg[i] = z.zg;
          zd[i] = z.zd;
        }
      }
      return { id, values: [zg, zd], meta: { zhongshus: chan.zhongshus } };
    }

    /* ---------------- 分布类 ---------------- */
    case 'vp_single': {
      const rows = vpSingle(bars, p.buckets);
      return { id, values: rows, meta: { bucket_count: rows.length } };
    }
    case 'vp_range': {
      const r = vpRange(bars, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          poc: r.poc,
          poc_index: r.pocIndex,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize,
          avg_amplitude: r.avgAmplitude,
          max_amplitude: r.maxAmplitude,
        },
      };
    }
    case 'pd_range': {
      const r = pdRange(bars, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          amount_histogram: r.amountHistogram,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize,
        },
      };
    }
    case 'ad_range': {
      const r = adRange(bars, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          avg_amplitude_per_bucket: r.avgAmplitudePerBucket,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize,
        },
      };
    }

    default:
      throw new Error(`未知指标：${String(id)}`);
  }
}

/**
 * 批量计算
 * @param ids 指标 id 列表
 * @param bars K 线
 * @param params 各指标参数（可缺省）
 */
export function computeAll(
  ids: IndicatorId[],
  bars: Bar[],
  params?: Record<IndicatorId, Record<string, number>>,
): IndicatorResult[] {
  return ids.map((id) => computeIndicator(id, bars, params?.[id]));
}
