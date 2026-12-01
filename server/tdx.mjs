/**
 * 糖葫芦 Web 版 · 本地通达信数据源
 * ------------------------------------------------------------------
 * 移植自 deepthinkcomp_stock/sources/tdx.py：
 *   - 日线 vipdoc/{sh,sz,bj}/lday/{mkt}{code}.day，每条 32 字节 <iiiiifii>
 *   - 分钟 vipdoc/{sh,sz,bj}/minline/{mkt}{code}.lc1，每条 32 字节 <HHfffffII>
 * 日/周/月与分钟周期全部从本地文件聚合，无网络依赖。
 *
 * 通达信 vipdoc 是盘后快照、没有实时 tick：本源承担 K 线 / 历史分时的第一优先级，
 * 并在在线源全失败时提供带日期标注的离线报价兜底。
 */

import fs from 'node:fs';
import path from 'node:path';

import { toTxSymbol } from './fallback.mjs';
import {
  getTdxRoot,
  TDX_DAY_RECORD_BYTES,
  TDX_MIN_RECORD_BYTES,
  TDX_PRICE_SCALE,
  TDX_WEEK_BARS,
  TDX_MONTH_BARS,
  TDX_MINUTE_PERIODS,
  TDX_KLT_PERIOD,
  TDX_LDAY_DIR,
  TDX_MINLINE_DIR,
  TDX_DAY_EXT,
  TDX_MIN_EXT,
  TDX_VOL_SHARE_PER_LOT,
  TDX_VOL_UNIT_TOLERANCE,
  PRICE_DIGITS,
  DAY_MS,
} from './config.mjs';

/** 本地数据源统一异常：上层据此判断「可以降级」 */
export class TdxSourceError extends Error {
  /** @param {string} message 面向用户的中文原因 */
  constructor(message) {
    super(message);
    this.name = 'TdxSourceError';
  }
}

/** 保留两位小数 */
const r2 = (v) => Number(Number(v || 0).toFixed(PRICE_DIGITS));

/** YYYYMMDD 整数 → `YYYY-MM-DD` */
function fmtDay(d) {
  const y = Math.floor(d / 10000);
  const m = Math.floor((d % 10000) / 100);
  const day = d % 100;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** `YYYYMMDD` 或 `YYYY-MM-DD` → `YYYY-MM-DD` */
function cnDay(s) {
  const t = String(s ?? '').trim();
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return t;
}

/**
 * K 线时间字符串 → 东八区毫秒时间戳。
 * 分钟线必须保留时分，否则同一天的所有 bar 会塌缩成同一时刻。
 */
function parseBarTime(s) {
  const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return 0;
  const hh = (m[4] ?? '0').padStart(2, '0');
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${hh}:${m[5] ?? '00'}:00+08:00`);
  return Number.isFinite(t) ? t : 0;
}

/**
 * 解析本地文件路径。
 * @param {string} symbol 形如 `sh600519`
 * @param {'lday'|'minline'} kind 日线 / 分钟线
 */
export function resolveTdxPath(symbol, kind) {
  const mkt = String(symbol).slice(0, 2);
  const dir = kind === 'lday' ? TDX_LDAY_DIR : TDX_MINLINE_DIR;
  const ext = kind === 'lday' ? TDX_DAY_EXT : TDX_MIN_EXT;
  return path.join(getTdxRoot(), mkt, dir, `${symbol}${ext}`);
}

/**
 * 读取单只标的的全部本地日线。
 * @param {string} symbol 形如 `sh600519`
 * @returns {Array<{date:string,open:number,high:number,low:number,close:number,vol:number,amount:number}>}
 */
export function readTdxDay(symbol) {
  const file = resolveTdxPath(symbol, 'lday');
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    throw new TdxSourceError(`通达信日线文件不可读：${file}（${e.message}）`);
  }
  try {
    const n = Math.floor(buf.length / TDX_DAY_RECORD_BYTES);
    if (!n) throw new TdxSourceError(`通达信日线文件为空：${file}`);
    const out = [];
    for (let i = 0; i < n; i++) {
      const off = i * TDX_DAY_RECORD_BYTES;
      const d = buf.readInt32LE(off);
      const open = buf.readInt32LE(off + 4) / TDX_PRICE_SCALE;
      const high = buf.readInt32LE(off + 8) / TDX_PRICE_SCALE;
      const low = buf.readInt32LE(off + 12) / TDX_PRICE_SCALE;
      const close = buf.readInt32LE(off + 16) / TDX_PRICE_SCALE;
      const amount = buf.readFloatLE(off + 20);
      const vol = buf.readInt32LE(off + 24);
      // 停牌 / 损坏记录：日期或收盘价非法，直接跳过，绝不拿 0 冒充价格
      if (d <= 0 || close <= 0) continue;
      out.push({ date: fmtDay(d), open: r2(open), high: r2(high), low: r2(low), close: r2(close), vol, amount: r2(amount) });
    }
    if (!out.length) throw new TdxSourceError(`通达信日线无有效记录：${file}`);
    /*
     * 成交量量纲自动判定：实测本机 .day 的 vol 是「股」（amount / close ≈ vol），
     * 但部分通达信版本存的是「手」。用最后一根的 amount/close 比对，
     * 接近则按股处理并 /100，统一成前端 Bar.volume 的「手」。
     */
    const last = out[out.length - 1];
    const estShares = last.amount > 0 && last.close > 0 ? last.amount / last.close : 0;
    const volIsShares = estShares > 0 && Math.abs(last.vol - estShares) / estShares < TDX_VOL_UNIT_TOLERANCE;
    for (const r of out) {
      r.volIsShares = volIsShares;
      r.vol = volIsShares ? Math.round(r.vol / TDX_VOL_SHARE_PER_LOT) : r.vol;
    }
    return out;
  } catch (e) {
    if (e instanceof TdxSourceError) throw e;
    console.error('[tdx] 解析日线异常: %s\n%s', e.message, e.stack);
    throw new TdxSourceError(`通达信日线解析失败：${file}（${e.message}）`);
  }
}

/**
 * 读取单只标的的全部本地 1 分钟线。
 * 日期编码是无符号 uint16：year = n/2048 + 2004，2026+ 的值超过 32767，不能用有符号读取。
 * @param {string} symbol 形如 `sh600519`
 */
export function readTdxMinute(symbol) {
  const file = resolveTdxPath(symbol, 'minline');
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    throw new TdxSourceError(`通达信分钟线文件不可读：${file}（${e.message}）`);
  }
  try {
    const n = Math.floor(buf.length / TDX_MIN_RECORD_BYTES);
    if (!n) throw new TdxSourceError(`通达信分钟线文件为空：${file}`);
    const out = [];
    for (let i = 0; i < n; i++) {
      const off = i * TDX_MIN_RECORD_BYTES;
      const dateCode = buf.readUInt16LE(off);
      const timeCode = buf.readUInt16LE(off + 2);
      const open = buf.readFloatLE(off + 4);
      const high = buf.readFloatLE(off + 8);
      const low = buf.readFloatLE(off + 12);
      const close = buf.readFloatLE(off + 16);
      const amount = buf.readFloatLE(off + 20);
      const vol = buf.readUInt32LE(off + 24);
      if (close <= 0) continue;
      const y = Math.floor(dateCode / 2048) + 2004;
      const rem = dateCode % 2048;
      const mo = Math.floor(rem / 100);
      const da = rem % 100;
      const hh = Math.floor(timeCode / 60);
      const mm = timeCode % 60;
      const date = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
      const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      out.push({ date, dateTime: `${date} ${time}`, time, open: r2(open), high: r2(high), low: r2(low), close: r2(close), vol, amount: r2(amount) });
    }
    if (!out.length) throw new TdxSourceError(`通达信分钟线无有效记录：${file}`);
    return out;
  } catch (e) {
    if (e instanceof TdxSourceError) throw e;
    console.error('[tdx] 解析分钟线异常: %s\n%s', e.message, e.stack);
    throw new TdxSourceError(`通达信分钟线解析失败：${file}（${e.message}）`);
  }
}

/**
 * 日线 → 周/月线，或 1 分钟 → N 分钟。
 * 取首根 open、末根 close、max high、min low、sum vol/amount，与
 * deepthinkcomp_stock/sources/tdx.py 的 aggregate / aggregate_minute 完全一致。
 * @param {Array<object>} rows 原始行
 * @param {number} n 每根包含的根数
 * @param {string} timeField 时间字段名
 */
/**
 * 轻量读取 .lc1 最后一条记录的日期（YYYY-MM-DD），不解析全文件。
 * @param {string} symbol 形如 `sh600519`
 * @returns {string} 读不到时返回空串
 */
export function readTdxMinuteLastDate(symbol) {
  const file = resolveTdxPath(symbol, 'minline');
  try {
    const stat = fs.statSync(file);
    if (stat.size < TDX_MIN_RECORD_BYTES) return '';
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(TDX_MIN_RECORD_BYTES);
      fs.readSync(fd, buf, 0, TDX_MIN_RECORD_BYTES, stat.size - TDX_MIN_RECORD_BYTES);
      const dateCode = buf.readUInt16LE(0);
      const y = Math.floor(dateCode / 2048) + 2004;
      const rem = dateCode % 2048;
      return `${String(y).padStart(4, '0')}-${String(Math.floor(rem / 100)).padStart(2, '0')}-${String(rem % 100).padStart(2, '0')}`;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

export function aggregate(rows, n, timeField = 'date') {
  if (!Number.isInteger(n) || n <= 0) throw new TdxSourceError(`非法聚合根数：${n}`);
  const out = [];
  for (let i = 0; i < rows.length; i += n) {
    const chunk = rows.slice(i, i + n);
    if (!chunk.length) continue;
    out.push({
      date: chunk[chunk.length - 1][timeField],
      open: chunk[0].open,
      close: chunk[chunk.length - 1].close,
      high: Math.max(...chunk.map((r) => r.high)),
      low: Math.min(...chunk.map((r) => r.low)),
      vol: chunk.reduce((s, r) => s + (Number(r.vol) || 0), 0),
      amount: r2(chunk.reduce((s, r) => s + (Number(r.amount) || 0), 0)),
    });
  }
  return out;
}

/**
 * 原始行 → 前端 Bar[]。
 * 通达信本地无换手率字段，按 0 占位（与腾讯/新浪降级通道一致），不参与涨跌幅计算。
 * @param {Array<object>} rows 聚合后的行
 * @param {boolean} isMinute 是否来自 .lc1（成交量 股 → 手）
 */
function toBars(rows, isMinute) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const prev = i > 0 ? rows[i - 1].close : r.open;
    const rawVol = Number(r.vol) || 0;
    out.push({
      t: parseBarTime(r.date),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: isMinute ? Math.round(rawVol / TDX_VOL_SHARE_PER_LOT) : rawVol,
      amount: Number(r.amount) || 0,
      pct: prev > 0 ? r2(((r.close - prev) / prev) * 100) : 0,
      turnover: 0,
    });
  }
  return out;
}

/** 按 YYYYMMDD / YYYY-MM-DD 闭区间过滤 bar */
function filterByRange(bars, beg, end) {
  const lo = beg ? parseBarTime(cnDay(beg)) : 0;
  const hi = end ? parseBarTime(cnDay(end)) + DAY_MS : Number.MAX_SAFE_INTEGER;
  return bars.filter((b) => Number.isFinite(b.t) && b.t > 0 && b.t >= lo && b.t < hi);
}

/**
 * 本地通达信 K 线（数据源链第 1 级）。
 *
 * @param {{secid:string,klt?:number,fqt?:number,limit?:number,beg?:string,end?:string}} params 与 `/api/kline` 一致
 * @returns {object} KlineSeries，source='tdx' / adjust='none'
 * @throws {TdxSourceError} 本地无数据或不支持的周期 → 上层降级到腾讯/新浪
 */
export function fetchTdxKline({ secid, klt = 101, fqt = 1, limit = 1200, beg = '', end = '' }) {
  try {
    const period = TDX_KLT_PERIOD[Number(klt)];
    if (!period) throw new TdxSourceError(`本地通达信不支持周期：klt=${klt}`);
    if (String(secid).startsWith('90.')) throw new TdxSourceError(`本地通达信不支持板块 K 线：${secid}`);

    const symbol = toTxSymbol(secid);
    /*
     * 新鲜度守卫：本机 .lc1 常常只更新到几个月前，而 .day 是最新交易日。
     * 非历史区间请求若直接用陈旧分钟线，界面会把几个月前的分时当成最近分时。
     * 显式指定 beg/end 的历史回溯不受限制 —— 那正是本地分钟线的价值所在。
     */
    if (period === 'minute' && !(beg || end)) {
      let staleMessage = '';
      try {
        const minLast = readTdxMinuteLastDate(symbol);
        const dayLast = readTdxDay(symbol).at(-1)?.date ?? '';
        if (minLast && dayLast && minLast < dayLast) {
          staleMessage = `本地分钟线落后日线（${minLast} < ${dayLast}），转在线源`;
        }
      } catch {
        /* 日线缺失时无法判定新鲜度，不阻断分钟线读取 */
      }
      if (staleMessage) throw new TdxSourceError(staleMessage);
    }
    let rows;
    if (period === 'day') rows = readTdxDay(symbol);
    else if (period === 'week') rows = aggregate(readTdxDay(symbol), TDX_WEEK_BARS);
    else if (period === 'month') rows = aggregate(readTdxDay(symbol), TDX_MONTH_BARS);
    else rows = aggregate(readTdxMinute(symbol), TDX_MINUTE_PERIODS[Number(klt)], 'dateTime');

    let bars = toBars(rows, period === 'minute');
    if (beg || end) bars = filterByRange(bars, beg, end);
    if (Number(limit) > 0) bars = bars.slice(-Number(limit));
    if (!bars.length) throw new TdxSourceError(`通达信本地无 ${symbol} 该区间 K 线`);

    return {
      secid,
      code: symbol.slice(2),
      name: '',
      klt: Number(klt),
      fqt: Number(fqt),
      bars,
      prevClose: bars.length > 1 ? bars[bars.length - 2].close : bars[0].open,
      source: 'tdx',
      adjust: 'none',
      // 本地 .day / .lc1 均为未复权数据，绝不冒充前复权
      ...(Number(fqt) !== 0 ? { note: '本地通达信为未复权数据，已按不复权口径返回' } : {}),
    };
  } catch (e) {
    if (e instanceof TdxSourceError) throw e;
    console.error('[tdx] 取 K 线异常: %s\n%s', e.message, e.stack);
    throw new TdxSourceError(`本地通达信 K 线不可用：${String(e.message)}`);
  }
}

/**
 * 本地通达信离线报价（报价链最后一级）。
 * ------------------------------------------------------------------
 * vipdoc 的 .day/.lc1 是盘后下载的历史行情，不是实时 tick —— 通达信实时行情
 * 走 TCP 行情服务器，不落盘到 vipdoc。因此这里给的是「最近本地快照」：
 * - .lc1 末根日期不早于 .day 时，用分钟线末根 close（非实时，但更接近最近成交）；
 * - 否则用 .day 末根 close，并置 stale=true，界面显示「昨收」。
 * 任何异常都转成 TdxSourceError，由上层决定如何降级。
 * @param {string} secid 形如 `1.600519`
 */
export function fetchTdxQuote(secid) {
  try {
    const symbol = toTxSymbol(secid);
    const days = readTdxDay(symbol);
    const lastDay = days.at(-1);
    if (!lastDay || !(lastDay.close > 0)) {
      throw new TdxSourceError(`通达信日线无有效收盘价：${secid}`);
    }

    let price = lastDay.close;
    let quoteDate = lastDay.date;
    let fromMinute = false;
    try {
      const mins = readTdxMinute(symbol);
      const lastMin = mins.at(-1);
      if (lastMin && lastMin.close > 0 && lastMin.date >= quoteDate) {
        price = lastMin.close;
        quoteDate = `${lastMin.date} ${lastMin.time}`;
        fromMinute = true;
      }
    } catch {
      /* 分钟线缺失不影响日线兜底 */
    }

    const prevClose = lastDay.close;
    const change = fromMinute ? Number((price - prevClose).toFixed(PRICE_DIGITS)) : 0;
    const pct =
      fromMinute && prevClose > 0
        ? Number((((price - prevClose) / prevClose) * 100).toFixed(PRICE_DIGITS))
        : 0;

    return {
      secid,
      code: symbol.slice(2),
      name: '',
      price,
      change,
      pct,
      open: lastDay.open,
      high: fromMinute ? Math.max(lastDay.high, price) : lastDay.high,
      low: fromMinute ? Math.min(lastDay.low, price) : lastDay.low,
      prevClose: fromMinute ? prevClose : price,
      stale: !fromMinute,
      volume: lastDay.vol,
      amount: lastDay.amount,
      turnover: null,
      volumeRatio: null,
      marketCap: null,
      floatCap: null,
      pe: null,
      pb: null,
      totalShares: null,
      floatShares: null,
      source: 'tdx',
      degraded: true,
      quoteDate,
      note: fromMinute
        ? `本地通达信 ${quoteDate} 分钟线末根快照（非实时 tick）`
        : `本地通达信离线报价（${quoteDate} 收盘价）`,
    };
  } catch (e) {
    if (e instanceof TdxSourceError) throw e;
    console.error('[tdx] 取报价异常: %s\n%s', e.message, e.stack);
    throw new TdxSourceError(`本地通达信报价不可用：${String(e.message)}`);
  }
}

/**
 * 扫描本地 lday 目录得到全市场代码（离线搜索 / 清单兜底用）。
 * @returns {Array<{secid:string,code:string,name:string}>}
 */
export function listTdxCodes() {
  const out = [];
  for (const mkt of ['sh', 'sz', 'bj']) {
    const dir = path.join(getTdxRoot(), mkt, TDX_LDAY_DIR);
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch (e) {
      console.warn(`[tdx] 目录不可读，跳过：${dir}（${e.message}）`);
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(TDX_DAY_EXT) || name.length <= TDX_DAY_EXT.length) continue;
      const code = name.slice(0, -TDX_DAY_EXT.length).slice(2);
      if (!/^\d{6}$/.test(code)) continue;
      out.push({ secid: `${mkt === 'sh' ? '1' : '0'}.${code}`, code, name: '' });
    }
  }
  return out;
}
