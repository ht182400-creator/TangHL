/**
 * 分时交易台数据工具（纯函数，无 DOM 依赖，便于单测）
 * ------------------------------------------------------------------
 * 口径对齐深度分析 single-app.js：
 *   - 资金流 fund[] 是当日累计元值，弹窗/副图必须相邻差分；CSV 却导出原始累计值。
 *   - 分钟 vol/amount：详情页列表与 CSV 做 max(0, 差分) 截零；副图直接用后端增量。
 *   - K 线行 deepthink 口径 {date,open,close,high,low,vol,amount} → 本仓 Bar。
 */

import type { Bar } from './types';
import type { DtQuoteDetail } from './api';

/** 元 → 万元 */
const YUAN_PER_WAN = 1e4;
/** 元 → 亿元 */
const YUAN_PER_YI = 1e8;
/** 右键菜单近似宽度（px），用于边界 clamp */
const CTX_MENU_W = 170;
/** 右键菜单近似高度（px），用于边界 clamp */
const CTX_MENU_H = 210;
/** 视口右边距（px） */
const VIEWPORT_PAD = 8;

/** deepthink K 线原始行 */
export interface DtKlineRow {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  vol: number;
  amount?: number;
}

/** 资金流明细行（单位万元，首行为 0） */
export interface FundDeltaRow {
  t: string;
  main: number;
  super_big: number;
  big: number;
  mid: number;
  small: number;
}

/**
 * CSV 单元格转义：含逗号/引号/换行时用双引号包裹，内部引号翻倍。
 * @param v 原始值
 */
export function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * 分钟量/额差分截零：首行用原值，其余取 max(0, 当前 - 上一)。
 * @param vals 原始序列
 */
export function diffClamp(vals: number[]): number[] {
  return vals.map((v, i) => (i === 0 ? v : Math.max(0, v - vals[i - 1])));
}

/**
 * 资金流累计元值 → 每分钟净额（万元）：首行强制 0，其余相邻差分。
 * 显式保留上一分钟的原始累计值（元）作为差分基准，避免单位错位。
 * @param fund quote_detail 的 fund[]
 */
export function fundDeltas(fund: NonNullable<DtQuoteDetail['fund']>): FundDeltaRow[] {
  const keys = ['main', 'super_big', 'big', 'mid', 'small'] as const;
  let rawPrev: Record<string, number> | null = null;
  return fund.map((x, i) => {
    const row = { t: x.t, main: 0, super_big: 0, big: 0, mid: 0, small: 0 } as FundDeltaRow;
    const raw: Record<string, number> = {};
    for (const k of keys) {
      raw[k] = Number(x[k]) || 0;
      row[k] = i > 0 && rawPrev ? (raw[k] - rawPrev[k]) / YUAN_PER_WAN : 0;
    }
    rawPrev = raw;
    return row;
  });
}

/**
 * 构造导出 CSV：分时（量额差分截零）+ 资金流（原始累计元值）。
 * @param d quote_detail 快照
 * @param code 深度分析代码，如 sh600519
 * @param dateISO 日期 YYYY-MM-DD
 */
export function buildDeskCsv(d: DtQuoteDetail, code: string, dateISO: string): string {
  const lines: string[] = [];
  const m = d.minute ?? [];
  if (m.length) {
    lines.push('=== 分时 ===');
    lines.push('时间,价格,均价,量(手),额(万元)');
    const vols = diffClamp(m.map((x) => Number(x.vol) || 0));
    const amts = diffClamp(m.map((x) => Number(x.amount) || 0));
    m.forEach((x, i) => {
      lines.push([
        csvCell(x.t), csvCell(x.price), csvCell(x.avg),
        csvCell(vols[i]), csvCell((amts[i] / YUAN_PER_WAN).toFixed(1)),
      ].join(','));
    });
  }
  const f = d.fund ?? [];
  if (f.length) {
    if (lines.length) lines.push('');
    lines.push('=== 资金流（元） ===');
    lines.push('时间,主力,超大单,大单,中单,小单');
    f.forEach((x) => lines.push([
      csvCell(x.t), csvCell(x.main), csvCell(x.super_big),
      csvCell(x.big), csvCell(x.mid), csvCell(x.small),
    ].join(',')));
  }
  if (!lines.length) return '';
  // BOM 让 Excel 正确识别 UTF-8 中文表头
  return `\ufeff${code}_${dateISO}\n${lines.join('\n')}\n`;
}

/**
 * deepthink K 线行 → 本仓 Bar（MA5/10/20 由 buildChartSpec 计算）。
 * @param rows deepthink /api/stock/kline 返回行
 */
export function klineToBars(rows: DtKlineRow[]): Bar[] {
  let prevClose = 0;
  return rows.map((r) => {
    const open = Number(r.open) || 0;
    const close = Number(r.close) || 0;
    const base = prevClose || open;
    const pct = base ? ((close - base) / base) * 100 : 0;
    const t = Date.parse(String(r.date).replace(' ', 'T'));
    const bar: Bar = {
      t: Number.isFinite(t) ? t : 0,
      open, high: Number(r.high) || 0, low: Number(r.low) || 0, close,
      volume: Number(r.vol) || 0,
      amount: Number(r.amount) || 0,
      pct, turnover: 0,
    };
    prevClose = close;
    return bar;
  });
}

/**
 * 右键菜单边界 clamp：避免靠近屏幕右/下边缘时菜单溢出。
 * @param x 鼠标 clientX
 * @param y 鼠标 clientY
 * @param vw 视口宽度
 * @param vh 视口高度
 */
export function clampMenuPos(x: number, y: number, vw: number, vh: number): { left: number; top: number } {
  return {
    left: Math.max(VIEWPORT_PAD, Math.min(x, vw - CTX_MENU_W - VIEWPORT_PAD)),
    top: Math.max(VIEWPORT_PAD, Math.min(y, vh - CTX_MENU_H - VIEWPORT_PAD)),
  };
}

/**
 * 元 → 亿（K线 tooltip 用）。
 * @param v 元
 */
export function yuanToYi(v: number): number {
  return v / YUAN_PER_YI;
}
