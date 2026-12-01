/**
 * 糖葫芦 Web 版 · RRG 数据装载（相对轮动页与布局窗格共用）
 * ------------------------------------------------------------------
 * 布局页的「相对轮动」窗格之前只写了一句「需要 Pro 会员」，
 * 无论用户是什么档位都显示那句话 —— 连 Pro+ 用户都被挡住。
 * 现在该窗格在有权限时必须**真的画出轮动图**，所以需要一份
 * 能被「页」和「窗格」共同复用的数据装载逻辑。
 *
 * 数据口径与 `rrgPage.ts` 完全一致：
 *   - 取成交额最大的 N 个行业板块；
 *   - 每个板块取日线 250 根；
 *   - 以**等权行业组合**为基准算 RS-Ratio / RS-Momentum；
 *   - 两轴尺度对齐（否则官网引擎的等比锁定会压扁其中一轴）。
 */

import { api } from '../core/api';
import { alignRrgAxes, computeRsFromPrices, type RrgSeries } from './rrg';
import type { Bar, Board, Klt } from '../core/types';

/** 参与轮动的行业数量（页面用 10 个；窗格里用更少以控制开销） */
export const DEFAULT_BOARD_COUNT = 10;

/* ------------------------------------------------------------------ */
/* 周期（对齐官网 official-rrg.js 的 PERIODS）                         */
/* ------------------------------------------------------------------ */

/**
 * 官网 RRG 引擎的周期表：`G=[["1d","日"],["1w","周"],["30min","30分"],["5min","5分"]]`。
 * 之前我们只做日线，用户在 RRG 页找不到周期切换 —— 官网有的能力我们缺一档。
 */
export type RrgPeriod = '1d' | '1w' | '30min' | '5min';

export interface RrgPeriodOption {
  id: RrgPeriod;
  name: string;
  /** K 线周期（与 types.ts 的 Klt 对齐） */
  klt: Klt;
  /** 取多少根：分钟线要更多根才有足够轨迹 */
  limit: number;
}

/** 官网同款四档周期 */
export const RRG_PERIODS: RrgPeriodOption[] = [
  { id: '1d', name: '日', klt: 101, limit: 250 },
  { id: '1w', name: '周', klt: 102, limit: 250 },
  { id: '30min', name: '30分', klt: 30, limit: 500 },
  { id: '5min', name: '5分', klt: 5, limit: 1000 },
];

/** 取周期配置；未知 id 退回日线 */
export function rrgPeriodOption(period: RrgPeriod): RrgPeriodOption {
  return RRG_PERIODS.find((p) => p.id === period) ?? RRG_PERIODS[0];
}

/** 等权组合基准线 */
function buildBenchmark(all: { bars: Bar[] }[]): Bar[] {
  const byT = new Map<number, number[]>();
  for (const s of all) {
    for (const b of s.bars) {
      const arr = byT.get(b.t);
      if (arr) arr.push(b.close);
      else byT.set(b.t, [b.close]);
    }
  }
  return Array.from(byT.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([t, closes]) => ({
      t,
      open: closes[0],
      high: Math.max(...closes),
      low: Math.min(...closes),
      close: closes.reduce((a, b) => a + b, 0) / closes.length,
      volume: 0,
      amount: 0,
      pct: 0,
      turnover: 0,
    }));
}

/** 一个板块的原始 RS 序列 */
interface RawSeries extends Omit<RrgSeries, 'r' | 'm'> {
  r: number[];
  m: number[];
}

/**
 * 装载 RRG 序列。
 * 同一批板块的结果会被缓存，页面与多个窗格共用，避免重复打上游。
 * 缓存键必须带上**周期**：同一批板块在不同周期下的 RS 序列完全不同，
 * 只按板块数缓存会让「切到周线后画出来的还是日线」。
 */
export async function loadRrgSeries(boardCount = DEFAULT_BOARD_COUNT, period: RrgPeriod = '1d'): Promise<RrgSeries[]> {
  const key = `${boardCount}|${period}`;
  const cached = seriesCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  const data = await fetchRrgSeries(boardCount, period);
  seriesCache.set(key, { at: Date.now(), data });
  return data;
}

/** 序列缓存有效期（毫秒）—— 板块轮动是慢变量，60 秒足够新鲜 */
const CACHE_TTL_MS = 60_000;

/** 按「板块数 + 周期」缓存已算好的序列 */
const seriesCache = new Map<string, { at: number; data: RrgSeries[] }>();

async function fetchRrgSeries(boardCount: number, period: RrgPeriod): Promise<RrgSeries[]> {
  const opt = rrgPeriodOption(period);
  let boards: Board[] = [];
  try {
    /*
     * 排序键用成交额，但**不能用 `amount > 0` 过滤**：
     * 盘前（未开盘）全市场当日成交额都是 0，按它过滤会把板块全部清空，
     * 于是相对轮动直接报「行业板块数据不可用」——
     * 真相是「还没开盘」，不是「数据没了」。
     *
     * 正确做法：按成交额降序取前 N 个，成交额为 0 的排在后面但仍然可用。
     */
    boards = (await api.getBoards('industry'))
      .filter((b) => !!b.secid && !!b.code)
      .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
      .slice(0, boardCount);
  } catch {
    return [];
  }
  if (!boards.length) return [];

  const results = await Promise.all(
    boards.map(async (b) => {
      try {
        const k = await api.getKline(b.secid, opt.klt, 1, opt.limit);
        return { board: b, bars: k.bars };
      } catch {
        return null;
      }
    }),
  );
  const valid = results.filter((r): r is { board: Board; bars: Bar[] } => !!r && r.bars.length > 30);
  if (!valid.length) return [];

  const bench = buildBenchmark(valid);
  const rawSeries: RawSeries[] = valid.map(({ board, bars }) => {
    const { r, m } = computeRsFromPrices(bars, bench);
    return {
      code: board.code,
      name: board.name,
      r,
      m,
      pct: bars.map((b) => b.pct),
      amt: bars.map((b) => b.amount),
      amplitude: bars.map((b, i) => {
        const prev = i > 0 ? bars[i - 1].close : b.open;
        return prev > 0 ? ((b.high - b.low) / prev) * 100 : 0;
      }),
      vol: bars.map((b) => b.volume),
    };
  });
  return alignRrgAxes(rawSeries);
}
