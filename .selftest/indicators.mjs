// src/indicators/basic.ts
var closesOf = (bars) => bars.map((b) => b.close);
var volumesOf = (bars) => bars.map((b) => b.volume);
function sma(src, n) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length === 0) return out;
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= n) sum -= src[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}
function ema(src, n) {
  const out = new Array(src.length).fill(0);
  if (!src.length) return out;
  const period = Math.max(1, n);
  const alpha = 2 / (period + 1);
  out[0] = src[0];
  for (let i = 1; i < src.length; i++) out[i] = alpha * src[i] + (1 - alpha) * out[i - 1];
  return out;
}
function macdOf(src, fast = 12, slow = 26, signal = 9) {
  const ef = ema(src, fast);
  const es = ema(src, slow);
  const dif = ef.map((v, i) => v - es[i]);
  const dea = ema(dif, signal);
  const hist = dif.map((v, i) => 2 * (v - dea[i]));
  return { dif, dea, hist };
}
function bollOf(src, n = 20, k = 2) {
  const len = src.length;
  const mid = new Array(len).fill(null);
  const upper = new Array(len).fill(null);
  const lower = new Array(len).fill(null);
  if (n <= 0) return { mid, upper, lower };
  for (let i = n - 1; i < len; i++) {
    let sum = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) sum += src[k2];
    const m = sum / n;
    let sq = 0;
    for (let k2 = i - n + 1; k2 <= i; k2++) {
      const d = src[k2] - m;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / n);
    mid[i] = m;
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
  }
  return { mid, upper, lower };
}
function trueRange(bars) {
  return bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
}
function wilderSmooth(src, n) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length < n) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += src[i];
  let prev = sum / n;
  out[n - 1] = prev;
  for (let i = n; i < src.length; i++) {
    prev = (prev * (n - 1) + src[i]) / n;
    out[i] = prev;
  }
  return out;
}
function atrOf(bars, n = 14) {
  return wilderSmooth(trueRange(bars), n);
}
function rsiOf(src, n = 14) {
  const out = new Array(src.length).fill(null);
  if (n <= 0 || src.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = src[i] - src[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    gain = (gain * (n - 1) + (d > 0 ? d : 0)) / n;
    loss = (loss * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
function kdjOf(bars, n = 9, m1 = 3, m2 = 3) {
  const len = bars.length;
  const k = new Array(len).fill(null);
  const d = new Array(len).fill(null);
  const j = new Array(len).fill(null);
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < len; i++) {
    if (i < n - 1) continue;
    let hh = -Infinity;
    let ll = Infinity;
    for (let p = i - n + 1; p <= i; p++) {
      if (bars[p].high > hh) hh = bars[p].high;
      if (bars[p].low < ll) ll = bars[p].low;
    }
    const rsv = hh === ll ? 50 : (bars[i].close - ll) / (hh - ll) * 100;
    const curK = ((m1 - 1) * prevK + rsv) / m1;
    const curD = ((m2 - 1) * prevD + curK) / m2;
    prevK = curK;
    prevD = curD;
    k[i] = curK;
    d[i] = curD;
    j[i] = 3 * curK - 2 * curD;
  }
  return { k, d, j };
}

// src/indicators/advanced.ts
function superTrend(bars, period = 10, mult = 3) {
  const len = bars.length;
  const upper = new Array(len).fill(null);
  const lower = new Array(len).fill(null);
  const direction = new Array(len).fill(null);
  const line = new Array(len).fill(null);
  const atr = atrOf(bars, period);
  let finalUpper = 0;
  let finalLower = 0;
  let prevUpper = 0;
  let prevLower = 0;
  let trend = 1;
  let started = false;
  for (let i = 0; i < len; i++) {
    const a = atr[i];
    if (a === null || a === void 0) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;
    if (!started) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = 1;
      started = true;
    } else {
      if (trend === -1 && bars[i].close > prevUpper) trend = 1;
      else if (trend === 1 && bars[i].close < prevLower) trend = -1;
      const pc = bars[i - 1].close;
      finalUpper = pc < prevUpper ? Math.min(basicUpper, prevUpper) : basicUpper;
      finalLower = pc > prevLower ? Math.max(basicLower, prevLower) : basicLower;
    }
    upper[i] = finalUpper;
    lower[i] = finalLower;
    direction[i] = trend;
    line[i] = trend === 1 ? finalLower : finalUpper;
    prevUpper = finalUpper;
    prevLower = finalLower;
  }
  return { upper, lower, direction, line };
}
function smartMoney(bars, ratioPeriod = 20) {
  const len = bars.length;
  const flow = new Array(len).fill(0);
  const cumulative = new Array(len).fill(0);
  const direction = new Array(len).fill(0);
  const volumeRatio = new Array(len).fill(null);
  const v = volumesOf(bars);
  const vma = sma(v, ratioPeriod);
  let cum = 0;
  for (let i = 0; i < len; i++) {
    const b = bars[i];
    let dir = 0;
    if (b.close > b.open) dir = 1;
    else if (b.close < b.open) dir = -1;
    else if (i > 0) dir = Math.sign(b.close - bars[i - 1].close);
    const ratio = vma[i] && vma[i] > 0 ? v[i] / vma[i] : 1;
    volumeRatio[i] = vma[i] ? ratio : null;
    const weight = Math.min(ratio, 3);
    const net = dir * v[i] * weight;
    cum += net;
    flow[i] = net;
    cumulative[i] = cum;
    direction[i] = dir;
  }
  return { flow, cumulative, direction, volumeRatio };
}

// src/indicators/distribution.ts
function vpSingle(bars, buckets = 20) {
  const len = bars.length;
  const rows = Array.from({ length: buckets }, () => new Array(len).fill(0));
  if (buckets <= 0) return rows;
  for (let i = 0; i < len; i++) {
    const b = bars[i];
    const range = b.high - b.low;
    if (range <= 0) {
      rows[0][i] = b.volume;
      continue;
    }
    const bh = range / buckets;
    for (let r = 0; r < buckets; r++) {
      const lo = b.low + r * bh;
      const hi = lo + bh;
      const overlap2 = Math.min(hi, b.high) - Math.max(lo, b.low);
      if (overlap2 > 0) rows[r][i] = b.volume * overlap2 / range;
    }
  }
  return rows;
}
function bucketize(bars, values, low, high, buckets, weighted) {
  const len = bars.length;
  const rows = Array.from({ length: buckets }, () => new Array(len).fill(0));
  const histogram = new Array(buckets).fill(0);
  const size = high > low ? (high - low) / buckets : 0;
  for (let i = 0; i < len; i++) {
    const v = values[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    const w = weighted ? bars[i].volume : 1;
    histogram[idx] += w;
    for (let r = 0; r < buckets; r++) {
      const prev = i > 0 ? rows[r][i - 1] : 0;
      rows[r][i] = prev + (r === idx ? w : 0);
    }
  }
  let pocIndex = 0;
  for (let r = 1; r < buckets; r++) if (histogram[r] > histogram[pocIndex]) pocIndex = r;
  const poc = size > 0 ? low + (pocIndex + 0.5) * size : low;
  return { rows, histogram, bucketLow: low, bucketHigh: high, bucketSize: size, pocIndex, poc, count: len };
}
function vpRange(bars, buckets = 24) {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars.length) {
    low = 0;
    high = 0;
  }
  const closes = bars.map((b) => b.close);
  const base = bucketize(bars, closes, low, high, buckets, true);
  const amps = bars.map((b) => b.close ? (b.high - b.low) / b.close * 100 : 0);
  const avgAmplitude = amps.length ? amps.reduce((a, c) => a + c, 0) / amps.length : 0;
  const maxAmplitude = amps.length ? Math.max(...amps) : 0;
  return { ...base, avgAmplitude, maxAmplitude };
}
function pdRange(bars, buckets = 24) {
  let low = Infinity;
  let high = -Infinity;
  for (const b of bars) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  if (!bars.length) {
    low = 0;
    high = 0;
  }
  const closes = bars.map((b) => b.close);
  const base = bucketize(bars, closes, low, high, buckets, false);
  const size = base.bucketSize;
  const amountHistogram = new Array(buckets).fill(0);
  for (let i = 0; i < bars.length; i++) {
    const v = closes[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    amountHistogram[idx] += bars[i].close * bars[i].volume;
  }
  return { ...base, amountHistogram };
}
function adRange(bars, buckets = 24) {
  const amps = bars.map((b) => b.high - b.low);
  const low = amps.length ? Math.min(...amps) : 0;
  const high = amps.length ? Math.max(...amps) : 0;
  const base = bucketize(bars, amps, low, high, buckets, false);
  const size = base.bucketSize;
  const avgAmplitudePerBucket = new Array(buckets).fill(0);
  const sumAmp = new Array(buckets).fill(0);
  for (let i = 0; i < bars.length; i++) {
    const v = amps[i];
    let idx = 0;
    if (size > 0) {
      idx = Math.floor((v - low) / size);
      if (idx < 0) idx = 0;
      if (idx > buckets - 1) idx = buckets - 1;
    }
    sumAmp[idx] += v;
  }
  for (let r = 0; r < buckets; r++) {
    avgAmplitudePerBucket[r] = base.histogram[r] > 0 ? sumAmp[r] / base.histogram[r] : 0;
  }
  return { ...base, avgAmplitudePerBucket };
}

// src/chan/merge.ts
function hasContainment(a, b) {
  const aContainsB = a.high >= b.high && a.low <= b.low;
  const bContainsA = b.high >= a.high && b.low <= a.low;
  return aContainsB || bContainsA;
}
function mergeBars(bars) {
  const out = [];
  let cur = null;
  const create = (i, b) => {
    const prev = out.length ? out[out.length - 1] : null;
    let dir = "none";
    if (prev) {
      if (b.high > prev.high && b.low > prev.low) dir = "up";
      else if (b.high < prev.high && b.low < prev.low) dir = "down";
    }
    return {
      index: out.length,
      high: b.high,
      low: b.low,
      time: b.t,
      dir,
      startIndex: i,
      endIndex: i,
      highIndex: i,
      lowIndex: i
    };
  };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!cur) {
      cur = create(i, b);
      continue;
    }
    if (hasContainment(cur, b)) {
      if (cur.dir === "up") {
        if (b.high > cur.high) {
          cur.high = b.high;
          cur.highIndex = i;
        }
        if (b.low > cur.low) {
          cur.low = b.low;
          cur.lowIndex = i;
        }
      } else if (cur.dir === "down") {
        if (b.high < cur.high) {
          cur.high = b.high;
          cur.highIndex = i;
        }
        if (b.low < cur.low) {
          cur.low = b.low;
          cur.lowIndex = i;
        }
      } else {
        let up;
        if (b.high > cur.high) up = true;
        else if (b.high < cur.high) up = false;
        else up = b.low > cur.low;
        if (up) {
          cur.dir = "up";
          if (b.high > cur.high) {
            cur.high = b.high;
            cur.highIndex = i;
          }
          if (b.low > cur.low) {
            cur.low = b.low;
            cur.lowIndex = i;
          }
        } else {
          cur.dir = "down";
          if (b.high < cur.high) {
            cur.high = b.high;
            cur.highIndex = i;
          }
          if (b.low < cur.low) {
            cur.low = b.low;
            cur.lowIndex = i;
          }
        }
      }
      cur.endIndex = i;
    } else {
      cur.emitIndex = i;
      out.push(cur);
      cur = create(i, b);
    }
  }
  return out;
}

// src/chan/fenxing.ts
function findFenxing(merged) {
  const out = [];
  const seen = [];
  for (let i = 2; i + 2 < merged.length; i++) {
    const isTop = merged[i].high > merged[i - 1].high && merged[i].high > merged[i - 2].high && merged[i].high >= merged[i + 1].high && merged[i].high >= merged[i + 2].high;
    const isBottom = merged[i].low < merged[i - 1].low && merged[i].low < merged[i - 2].low && merged[i].low <= merged[i + 1].low && merged[i].low <= merged[i + 2].low;
    if (!isTop && !isBottom) continue;
    let type;
    if (isTop && isBottom) {
      if (merged[i].dir === "up") type = "top";
      else if (merged[i].dir === "down") type = "bottom";
      else type = out.length && out[out.length - 1].type === "top" ? "bottom" : "top";
    } else {
      type = isTop ? "top" : "bottom";
    }
    const rawIndex = type === "top" ? merged[i].highIndex ?? merged[i].startIndex ?? i : merged[i].lowIndex ?? merged[i].startIndex ?? i;
    const price = type === "top" ? merged[i].high : merged[i].low;
    const confirmedAt = merged[i + 2].emitIndex ?? merged[i + 2].startIndex ?? i;
    const fx = { index: i, price, type, confirmedAt, rawIndex };
    if (out.length === 0) {
      out.push(fx);
      seen.push(confirmedAt);
      continue;
    }
    const prev = out[out.length - 1];
    if (fx.type === prev.type) {
      const anchor = out.length >= 2 ? out[out.length - 2] : null;
      const gapOk = anchor ? fx.index - anchor.index >= 4 : true;
      const moreExtreme = fx.type === "top" ? fx.price > prev.price : fx.price < prev.price;
      if (moreExtreme && gapOk) {
        fx.firstSeenAt = seen[out.length - 1];
        out[out.length - 1] = fx;
      }
    } else {
      if (fx.index - prev.index >= 4) {
        out.push(fx);
        seen.push(confirmedAt);
      }
    }
  }
  for (let k = 0; k < out.length; k++) {
    if (out[k].firstSeenAt === void 0) out[k].firstSeenAt = seen[k];
  }
  return out;
}

// src/chan/bi.ts
function buildBis(fenxing, bars) {
  const out = [];
  if (fenxing.length < 2) return out;
  const merged = mergeBars(bars);
  const rawOf = (fx) => fx.rawIndex ?? fx.index;
  const priceOf = (fx) => fx.price;
  const extremeOk = (a, b) => {
    for (let k = a.index + 1; k < b.index; k++) {
      const m = merged[k];
      if (!m) continue;
      if (b.type === "top") {
        if (m.high > priceOf(b)) return false;
        if (m.low < priceOf(a)) return false;
      } else {
        if (m.low < priceOf(b)) return false;
        if (m.high > priceOf(a)) return false;
      }
    }
    return true;
  };
  let i = 0;
  while (i + 2 < fenxing.length) {
    const a = fenxing[i];
    const b = fenxing[i + 1];
    const lock = fenxing[i + 2];
    if (b.index - a.index < 4) {
      i += 1;
      continue;
    }
    if (!extremeOk(a, b)) {
      i += 1;
      continue;
    }
    const type = b.type === "top" ? "up" : "down";
    out.push({
      startIndex: rawOf(a),
      endIndex: rawOf(b),
      startPrice: priceOf(a),
      endPrice: priceOf(b),
      type,
      // 确认时刻 = 锁定该笔的分型位置被占位的时刻
      confirmedAt: lock.firstSeenAt ?? lock.confirmedAt
    });
    i += 1;
  }
  return out;
}

// src/chan/duanduan.ts
var highOf = (b) => Math.max(b.startPrice, b.endPrice);
var lowOf = (b) => Math.min(b.startPrice, b.endPrice);
function buildDuanduans(bis, bars) {
  const out = [];
  if (bis.length < 3) return out;
  let biStart = 0;
  while (biStart < bis.length) {
    const up = bis[biStart].type === "up";
    const elems = [];
    for (let i = biStart + 1; i < bis.length; i++) {
      if (bis[i].type === "down" === up) elems.push(i);
    }
    let center = -1;
    for (let k = 1; k + 1 < elems.length; k++) {
      const e12 = elems[k - 1], e22 = elems[k], e32 = elems[k + 1];
      const isTop = highOf(bis[e22]) > highOf(bis[e12]) && highOf(bis[e22]) > highOf(bis[e32]);
      const isBottom = lowOf(bis[e22]) < lowOf(bis[e12]) && lowOf(bis[e22]) < lowOf(bis[e32]);
      if (up ? isTop : isBottom) {
        center = k;
        break;
      }
    }
    if (center < 0) break;
    const e1 = elems[center - 1], e2 = elems[center], e3 = elems[center + 1];
    let confirmAt = Math.max(bis[e1].confirmedAt, bis[e2].confirmedAt, bis[e3].confirmedAt);
    const gap = up ? highOf(bis[e1]) < lowOf(bis[e3]) : lowOf(bis[e1]) > highOf(bis[e3]);
    if (gap) {
      let gapCenter = -1;
      for (let k = center + 1; k + 1 < elems.length; k++) {
        const f1 = elems[k - 1], f2 = elems[k], f3 = elems[k + 1];
        const isTop = highOf(bis[f2]) > highOf(bis[f1]) && highOf(bis[f2]) > highOf(bis[f3]);
        const isBottom = lowOf(bis[f2]) < lowOf(bis[f1]) && lowOf(bis[f2]) < lowOf(bis[f3]);
        if (up ? isBottom : isTop) {
          gapCenter = k;
          break;
        }
      }
      if (gapCenter < 0) break;
      confirmAt = Math.max(confirmAt, bis[elems[gapCenter - 1]].confirmedAt, bis[elems[gapCenter]].confirmedAt, bis[elems[gapCenter + 1]].confirmedAt);
    }
    const start = bis[biStart];
    const end = up ? { index: bis[e2].startIndex, price: bis[e2].startPrice } : { index: bis[e2].endIndex, price: bis[e2].endPrice };
    out.push({
      startIndex: start.startIndex,
      endIndex: end.index,
      startPrice: start.startPrice,
      endPrice: end.price,
      up,
      confirmedAt: confirmAt
    });
    biStart = e2;
    if (biStart >= bis.length) break;
  }
  return out;
}

// src/chan/zhongshu.ts
var rangeOf = (b) => ({ low: Math.min(b.startPrice, b.endPrice), high: Math.max(b.startPrice, b.endPrice) });
var overlap = (r, zd, zg) => r.low <= zg && r.high >= zd;
function evaluate(bis, s) {
  if (s + 2 >= bis.length) return null;
  const zg = Math.min(rangeOf(bis[s]).high, rangeOf(bis[s + 1]).high, rangeOf(bis[s + 2]).high);
  const zd = Math.max(rangeOf(bis[s]).low, rangeOf(bis[s + 1]).low, rangeOf(bis[s + 2]).low);
  if (zd >= zg) return null;
  let endBi = s + 2;
  let j = s + 3;
  let ended = false;
  let exitBi = null;
  while (j < bis.length) {
    const r = rangeOf(bis[j]);
    if (overlap(r, zd, zg)) {
      endBi = j;
      j += 1;
      continue;
    }
    if (j + 1 < bis.length) {
      const r2 = rangeOf(bis[j + 1]);
      if (overlap(r2, zd, zg)) {
        endBi = j + 1;
        j += 2;
        continue;
      }
    }
    ended = true;
    exitBi = j;
    break;
  }
  return { s, endBi, zd, zg, nextStart: j, ended, exitBi, len: endBi - s + 1 };
}
function buildZhongshus(bis, bars, version = "classic") {
  const out = [];
  if (bis.length < 3) return out;
  const smart = version === "smart";
  let i = 0;
  while (i + 2 < bis.length) {
    const best = evaluate(bis, i);
    if (!best) {
      i += 1;
      continue;
    }
    let zd = best.zd;
    let zg = best.zg;
    let confirmedAt;
    if (smart) {
      if (i + 3 >= bis.length) break;
      const r4 = rangeOf(bis[i + 3]);
      const nzg = Math.min(zg, r4.high);
      const nzd = Math.max(zd, r4.low);
      if (nzd < nzg) {
        zg = nzg;
        zd = nzd;
      }
      confirmedAt = bis[i + 3].confirmedAt;
    } else {
      confirmedAt = bis[best.s + 2].confirmedAt;
    }
    let level = 1;
    const prev = out[out.length - 1];
    if (prev && zd <= prev.zg && zg >= prev.zd) level = prev.level + 1;
    out.push({
      startIndex: bis[best.s].startIndex,
      endIndex: bis[best.endBi].endIndex,
      zd,
      zg,
      level,
      version: smart ? "smart" : "classic",
      // 成立确认时刻：形成中枢的那一笔被确认的那根 K 线（固定，不随后续行情变化）
      confirmedAt,
      // 终结时刻：离开中枢的那一笔被确认时；仍在延伸中为 null
      endedAt: best.ended && best.exitBi != null && best.exitBi < bis.length ? bis[best.exitBi].confirmedAt : null
    });
    const next = best.ended ? best.nextStart : bis.length;
    i = next > best.endBi + 1 ? next : best.endBi + 1;
    if (i + 2 >= bis.length) break;
  }
  return out;
}

// src/chan/tradepoint.ts
var DIVERGENCE_RATIO = 0.9;
function findTradePoints(zhongshus, bis, duanduans, bars) {
  const out = [];
  if (!zhongshus.length || !bis.length) return out;
  for (const zs of zhongshus) {
    let firstBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex >= zs.startIndex) {
        firstBi = i;
        break;
      }
    }
    let lastBi = -1;
    for (let i = 0; i < bis.length; i++) {
      if (bis[i].endIndex <= zs.endIndex) lastBi = i;
    }
    if (firstBi < 0 || lastBi < firstBi) continue;
    let exitIdx = -1;
    let exitUp = false;
    for (let i = lastBi + 1; i < bis.length; i++) {
      const b = bis[i];
      if (b.type === "up" && b.endPrice > zs.zg) {
        exitIdx = i;
        exitUp = true;
        break;
      }
      if (b.type === "down" && b.endPrice < zs.zd) {
        exitIdx = i;
        exitUp = false;
        break;
      }
    }
    if (exitIdx < 0) continue;
    const exit = bis[exitIdx];
    const exitAmp = Math.abs(exit.endPrice - exit.startPrice);
    let prevSame = null;
    for (let i = Math.min(lastBi, bis.length - 1); i >= 0; i--) {
      if (bis[i].type === exit.type) {
        prevSame = bis[i];
        break;
      }
    }
    const prevAmp = prevSame ? Math.abs(prevSame.endPrice - prevSame.startPrice) : 0;
    const divergence = prevAmp > 0 && exitAmp < prevAmp * DIVERGENCE_RATIO;
    if (exitUp) {
      let s1Price = null;
      if (divergence) {
        s1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: "S1", price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const pull = bis[exitIdx + 1];
      if (pull) {
        if (pull.endPrice > zs.zg) {
          out.push({ index: pull.endIndex, type: "B3", price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
        const rebound = bis[exitIdx + 2];
        if (rebound && s1Price !== null && rebound.endPrice < s1Price) {
          out.push({ index: rebound.endIndex, type: "S2", price: rebound.endPrice, confirmedAt: rebound.confirmedAt });
        }
      }
    } else {
      let b1Price = null;
      if (divergence) {
        b1Price = exit.endPrice;
        out.push({ index: exit.endIndex, type: "B1", price: exit.endPrice, confirmedAt: exit.confirmedAt });
      }
      const rally = bis[exitIdx + 1];
      if (rally) {
        if (rally.endPrice < zs.zd) {
          out.push({ index: rally.endIndex, type: "S3", price: rally.endPrice, confirmedAt: rally.confirmedAt });
        }
        const pull = bis[exitIdx + 2];
        if (pull && b1Price !== null && pull.endPrice > b1Price) {
          out.push({ index: pull.endIndex, type: "B2", price: pull.endPrice, confirmedAt: pull.confirmedAt });
        }
      }
    }
  }
  const order = { B1: 0, B2: 1, B3: 2, S1: 0, S2: 1, S3: 2 };
  out.sort((a, b) => a.index - b.index || order[a.type] - order[b.type]);
  return out;
}

// src/chan/tunnel.ts
function computeTunnel(bars, bis) {
  const n = bars.length;
  const upper = new Array(n).fill(null);
  const lower = new Array(n).fill(null);
  const direction = new Array(n).fill(null);
  let lastTop = null;
  let lastBottom = null;
  let lastDir = null;
  let biIdx = 0;
  for (let i = 0; i < n; i++) {
    while (biIdx < bis.length && bis[biIdx].confirmedAt <= i) {
      const b = bis[biIdx];
      if (b.type === "up") {
        lastTop = b.endPrice;
        lastDir = 1;
      } else {
        lastBottom = b.endPrice;
        lastDir = -1;
      }
      biIdx++;
    }
    upper[i] = lastTop;
    lower[i] = lastBottom;
    direction[i] = lastDir;
  }
  return { upper, lower, direction };
}

// src/chan/index.ts
function runChan(bars, opts) {
  const merged = mergeBars(bars);
  const fenxing = findFenxing(merged);
  const bis = buildBis(fenxing, bars);
  const duanduans = buildDuanduans(bis, bars);
  const zhongshus = buildZhongshus(bis, bars, opts?.zhongshuVersion ?? "classic");
  const tradePoints = findTradePoints(zhongshus, bis, duanduans, bars);
  const tunnel = computeTunnel(bars, bis);
  return { merged, fenxing, bis, duanduans, zhongshus, tradePoints, tunnel };
}

// src/indicators/registry.ts
var INDICATORS = [
  {
    id: "ma",
    name: "MA \u5747\u7EBF",
    pane: "main",
    draw: "line",
    warmup: 2,
    params: [
      { key: "n", label: "\u5468\u671F", default: 5, min: 2, max: 250, step: 1 },
      { key: "n2", label: "\u5468\u671F2", default: 10, min: 0, max: 250, step: 1 },
      { key: "n3", label: "\u5468\u671F3", default: 20, min: 0, max: 250, step: 1 }
    ]
  },
  {
    id: "ema",
    name: "EMA \u6307\u6570\u5747\u7EBF",
    pane: "main",
    draw: "line",
    warmup: 1,
    params: [
      { key: "n", label: "\u5468\u671F", default: 12, min: 2, max: 250, step: 1 },
      { key: "n2", label: "\u5468\u671F2", default: 26, min: 0, max: 250, step: 1 }
    ]
  },
  {
    id: "macd",
    name: "MACD",
    pane: "sub",
    draw: "custom",
    custom: "macd",
    warmup: 26,
    params: [
      { key: "fast", label: "\u5FEB\u7EBF", default: 12, min: 2, max: 100, step: 1 },
      { key: "slow", label: "\u6162\u7EBF", default: 26, min: 3, max: 200, step: 1 },
      { key: "signal", label: "\u4FE1\u53F7", default: 9, min: 2, max: 100, step: 1 }
    ]
  },
  {
    id: "boll",
    name: "BOLL \u5E03\u6797\u5E26",
    pane: "main",
    draw: "band",
    warmup: 20,
    params: [
      { key: "n", label: "\u5468\u671F", default: 20, min: 5, max: 250, step: 1 },
      { key: "k", label: "\u500D\u6570", default: 2, min: 0.5, max: 5, step: 0.1 }
    ]
  },
  {
    id: "atr",
    name: "ATR \u771F\u5B9E\u6CE2\u5E45",
    pane: "main",
    draw: "line",
    warmup: 14,
    params: [{ key: "n", label: "\u5468\u671F", default: 14, min: 2, max: 250, step: 1 }]
  },
  {
    id: "rsi",
    name: "RSI \u76F8\u5BF9\u5F3A\u5F31",
    pane: "sub",
    draw: "line",
    warmup: 15,
    params: [{ key: "n", label: "\u5468\u671F", default: 14, min: 2, max: 250, step: 1 }]
  },
  {
    id: "kdj",
    name: "KDJ \u968F\u673A\u6307\u6807",
    pane: "sub",
    draw: "line",
    warmup: 9,
    params: [
      { key: "n", label: "RSV", default: 9, min: 2, max: 250, step: 1 },
      { key: "m1", label: "K \u5E73\u6ED1", default: 3, min: 1, max: 100, step: 1 },
      { key: "m2", label: "D \u5E73\u6ED1", default: 3, min: 1, max: 100, step: 1 }
    ]
  },
  {
    id: "vol",
    name: "VOL \u6210\u4EA4\u91CF",
    pane: "sub",
    draw: "histogram",
    warmup: 10,
    params: [
      { key: "fast", label: "\u5747\u91CF\u5FEB\u7EBF", default: 5, min: 1, max: 250, step: 1 },
      { key: "slow", label: "\u5747\u91CF\u6162\u7EBF", default: 10, min: 1, max: 250, step: 1 }
    ]
  },
  {
    id: "supertrend",
    name: "\u8D85\u7EA7\u8D8B\u52BF",
    pane: "main",
    draw: "step",
    warmup: 10,
    params: [
      { key: "period", label: "ATR \u5468\u671F", default: 10, min: 2, max: 250, step: 1 },
      { key: "mult", label: "\u500D\u6570", default: 3, min: 0.5, max: 10, step: 0.1 }
    ]
  },
  {
    id: "smartmoney",
    name: "\u806A\u660E\u94B1",
    pane: "sub",
    draw: "area",
    warmup: 20,
    params: [{ key: "ratioPeriod", label: "\u91CF\u6BD4\u5468\u671F", default: 20, min: 2, max: 250, step: 1 }]
  },
  {
    id: "tunnel",
    name: "\u591A\u7A7A\u96A7\u9053",
    pane: "main",
    draw: "step",
    warmup: 5,
    custom: "tunnel",
    params: []
  },
  {
    id: "chan_merge",
    name: "\u7F20\u8BBA\xB7\u5305\u542B\u5904\u7406",
    pane: "main",
    draw: "custom",
    custom: "chan_merge",
    warmup: 2,
    params: []
  },
  {
    id: "chan_fenxing",
    name: "\u7F20\u8BBA\xB7\u5206\u578B",
    pane: "main",
    draw: "custom",
    custom: "chan_fenxing",
    warmup: 5,
    params: []
  },
  {
    id: "chan_bi",
    name: "\u7F20\u8BBA\xB7\u7B14",
    pane: "main",
    draw: "custom",
    custom: "chan_bi",
    warmup: 5,
    params: []
  },
  {
    id: "chan_duanduan",
    name: "\u7F20\u8BBA\xB7\u7EBF\u6BB5",
    pane: "main",
    draw: "custom",
    custom: "chan_duanduan",
    warmup: 9,
    params: []
  },
  {
    id: "chan_zhongshu",
    name: "\u7F20\u8BBA\xB7\u4E2D\u67A2",
    pane: "main",
    draw: "custom",
    custom: "chan_zhongshu",
    warmup: 9,
    params: [{ key: "smart", label: "\u667A\u80FD\u7248\u4E2D\u67A2", default: 0, min: 0, max: 1, step: 1 }]
  },
  {
    id: "vp_single",
    name: "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u5355\u6839K\uFF09",
    pane: "sub",
    draw: "custom",
    custom: "vp_single",
    warmup: 1,
    params: [{ key: "buckets", label: "\u6876\u6570", default: 20, min: 5, max: 100, step: 1 }]
  },
  {
    id: "vp_range",
    name: "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u533A\u95F4\uFF09",
    pane: "sub",
    draw: "custom",
    custom: "vp_range",
    warmup: 1,
    params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
  },
  {
    id: "pd_range",
    name: "\u4EF7\u683C\u5206\u5E03",
    pane: "sub",
    draw: "custom",
    custom: "pd_range",
    warmup: 1,
    params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
  },
  {
    id: "ad_range",
    name: "\u632F\u5E45\u5206\u5E03",
    pane: "sub",
    draw: "custom",
    custom: "ad_range",
    warmup: 1,
    params: [{ key: "buckets", label: "\u6876\u6570", default: 24, min: 6, max: 100, step: 1 }]
  }
];
var DEFAULT_PARAMS = {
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
  ad_range: { buckets: 24 }
};
var SPEC_MAP = new Map(INDICATORS.map((s) => [s.id, s]));
function indicatorSpec(id) {
  const spec = SPEC_MAP.get(id);
  if (!spec) throw new Error(`\u672A\u77E5\u6307\u6807\uFF1A${String(id)}`);
  return spec;
}
var nullRow = (len) => new Array(len).fill(null);
function computeIndicator(id, bars, params) {
  const spec = SPEC_MAP.get(id);
  if (!spec) throw new Error(`\u672A\u77E5\u6307\u6807\uFF1A${String(id)}`);
  const len = bars.length;
  const p = { ...DEFAULT_PARAMS[id] ?? {}, ...params ?? {} };
  switch (id) {
    case "ma": {
      const periods = [p.n, p.n2, p.n3].filter((x) => x && x > 0);
      const src = closesOf(bars);
      return { id, values: periods.map((n) => sma(src, n)) };
    }
    case "ema": {
      const periods = [p.n, p.n2].filter((x) => x && x > 0);
      const src = closesOf(bars);
      return { id, values: periods.map((n) => ema(src, n)) };
    }
    case "macd": {
      const { dif, dea, hist } = macdOf(closesOf(bars), p.fast, p.slow, p.signal);
      return { id, values: [dif, dea, hist] };
    }
    case "boll": {
      const { mid, upper, lower } = bollOf(closesOf(bars), p.n, p.k);
      return { id, values: [mid, upper, lower] };
    }
    case "atr": {
      return { id, values: [atrOf(bars, p.n)] };
    }
    case "rsi": {
      return { id, values: [rsiOf(closesOf(bars), p.n)] };
    }
    case "kdj": {
      const { k, d, j } = kdjOf(bars, p.n, p.m1, p.m2);
      return { id, values: [k, d, j] };
    }
    case "vol": {
      const v = volumesOf(bars);
      return { id, values: [v, sma(v, p.fast), sma(v, p.slow)] };
    }
    case "supertrend": {
      const st = superTrend(bars, p.period, p.mult);
      return { id, values: [st.upper, st.lower, st.direction], meta: { st_line: st.line } };
    }
    case "smartmoney": {
      const sm = smartMoney(bars, p.ratioPeriod);
      return {
        id,
        values: [sm.flow, sm.cumulative, sm.direction],
        meta: {
          volume_ratio: sm.volumeRatio,
          cumulative_total: sm.cumulative.length ? sm.cumulative[sm.cumulative.length - 1] : 0
        }
      };
    }
    case "tunnel": {
      const chan = runChan(bars);
      const t = computeTunnel(bars, chan.bis);
      return { id, values: [t.upper, t.lower, t.direction], meta: { bis_count: chan.bis.length } };
    }
    case "chan_merge": {
      const merged = mergeBars(bars);
      const high = nullRow(len);
      const low = nullRow(len);
      for (const m of merged) {
        const i = m.startIndex ?? m.index;
        if (i >= 0 && i < len) {
          high[i] = m.high;
          low[i] = m.low;
        }
      }
      return { id, values: [high, low], meta: { merged } };
    }
    case "chan_fenxing": {
      const merged = mergeBars(bars);
      const fxs = findFenxing(merged);
      const top = nullRow(len);
      const bottom = nullRow(len);
      for (const f of fxs) {
        const i = f.rawIndex ?? f.index;
        if (i >= 0 && i < len) {
          if (f.type === "top") top[i] = f.price;
          else bottom[i] = f.price;
        }
      }
      return { id, values: [top, bottom], meta: { fenxing: fxs } };
    }
    case "chan_bi": {
      const chan = runChan(bars);
      const up = nullRow(len);
      const down = nullRow(len);
      for (const b of chan.bis) {
        const row = b.type === "up" ? up : down;
        if (b.startIndex >= 0 && b.startIndex < len) row[b.startIndex] = b.startPrice;
        if (b.endIndex >= 0 && b.endIndex < len) row[b.endIndex] = b.endPrice;
      }
      return { id, values: [up, down], meta: { bis: chan.bis } };
    }
    case "chan_duanduan": {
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
    case "chan_zhongshu": {
      const chan = runChan(bars, { zhongshuVersion: p.smart >= 1 ? "smart" : "classic" });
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
    case "vp_single": {
      const rows = vpSingle(bars, p.buckets);
      return { id, values: rows, meta: { bucket_count: rows.length } };
    }
    case "vp_range": {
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
          max_amplitude: r.maxAmplitude
        }
      };
    }
    case "pd_range": {
      const r = pdRange(bars, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          amount_histogram: r.amountHistogram,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize
        }
      };
    }
    case "ad_range": {
      const r = adRange(bars, p.buckets);
      return {
        id,
        values: r.rows,
        meta: {
          histogram: r.histogram,
          avg_amplitude_per_bucket: r.avgAmplitudePerBucket,
          bucket_low: r.bucketLow,
          bucket_high: r.bucketHigh,
          bucket_size: r.bucketSize
        }
      };
    }
    default:
      throw new Error(`\u672A\u77E5\u6307\u6807\uFF1A${String(id)}`);
  }
}
function computeAll(ids, bars, params) {
  return ids.map((id) => computeIndicator(id, bars, params?.[id]));
}

// src/indicators/selftest.ts
var EPS = 1e-6;
function makeBars(specs) {
  return specs.map((s, i) => ({
    t: 17e11 + i * 864e5,
    open: s[0],
    high: s[1],
    low: s[2],
    close: s[3],
    volume: s[4] ?? 1e3,
    amount: 0,
    pct: 0,
    turnover: 0
  }));
}
function runIndicatorSelfTest() {
  const details = [];
  let ok = true;
  const assert = (cond, msg) => {
    details.push(`${cond ? "PASS" : "FAIL"} \xB7 ${msg}`);
    if (!cond) ok = false;
  };
  const near = (a, b, eps = EPS) => a !== null && a !== void 0 && Math.abs(a - b) < eps;
  const ma3 = sma([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
  assert(ma3[0] === null && ma3[1] === null, "MA\uFF1A\u524D n-1 \u4E2A\u4E3A null");
  assert(near(ma3[2], 2), `MA\uFF1AMA3 \u7B2C 3 \u4E2A\u4E3A (1+2+3)/3 = 2\uFF08\u5B9E\u9645 ${ma3[2]}\uFF09`);
  assert(near(ma3[3], 3), `MA\uFF1AMA3 \u7B2C 4 \u4E2A\u4E3A 3\uFF08\u5B9E\u9645 ${ma3[3]}\uFF09`);
  assert(near(ma3[4], 4), `MA\uFF1AMA3 \u7B2C 5 \u4E2A\u4E3A 4\uFF08\u5B9E\u9645 ${ma3[4]}\uFF09`);
  const ema3 = ema([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
  assert(near(ema3[0], 1), `EMA\uFF1A\u9996\u503C\u7B49\u4E8E\u9996\u503C\uFF08\u5B9E\u9645 ${ema3[0]}\uFF09`);
  assert(near(ema3[1], 1.5), `EMA\uFF1Aalpha=2/(n+1)\uFF0C\u7B2C 2 \u4E2A = 0.5*2+0.5*1 = 1.5\uFF08\u5B9E\u9645 ${ema3[1]}\uFF09`);
  assert(near(ema3[2], 2.25), `EMA\uFF1A\u7B2C 3 \u4E2A = 0.5*3+0.5*1.5 = 2.25\uFF08\u5B9E\u9645 ${ema3[2]}\uFF09`);
  assert(near(ema3[3], 3.125), `EMA\uFF1A\u7B2C 4 \u4E2A = 0.5*4+0.5*2.25 = 3.125\uFF08\u5B9E\u9645 ${ema3[3]}\uFF09`);
  const m = macdOf([1, 2, 3], 2, 3, 2);
  assert(near(m.dif[0], 0) && near(m.dea[0], 0) && near(m.hist[0], 0), "MACD\uFF1A\u7B2C 1 \u6839 DIF/DEA/HIST \u5747\u4E3A 0");
  assert(near(m.dif[1], 1 / 6), `MACD\uFF1ADIF[1] = EMA2-EMA3 = 5/3-3/2 = 1/6\uFF08\u5B9E\u9645 ${m.dif[1]}\uFF09`);
  assert(near(m.dea[1], 1 / 9), `MACD\uFF1ADEA[1] = SMA2(DIF) = 1/9\uFF08\u5B9E\u9645 ${m.dea[1]}\uFF09`);
  assert(near(m.hist[1], 1 / 9), `MACD\uFF1AHIST[1] = 2*(1/6-1/9) = 1/9\uFF08\u5B9E\u9645 ${m.hist[1]}\uFF09`);
  assert(near(m.dif[2], 11 / 36), `MACD\uFF1ADIF[2] = 23/9-9/4 = 11/36\uFF08\u5B9E\u9645 ${m.dif[2]}\uFF09`);
  assert(near(m.dea[2], 13 / 54), `MACD\uFF1ADEA[2] = 13/54\uFF08\u5B9E\u9645 ${m.dea[2]}\uFF09`);
  assert(near(m.hist[2], 7 / 54), `MACD\uFF1AHIST[2] = 2*(11/36-13/54) = 7/54\uFF08\u5B9E\u9645 ${m.hist[2]}\uFF09`);
  const src20 = Array.from({ length: 20 }, (_, i) => i + 1);
  const boll = bollOf(src20, 20, 2);
  const sd = Math.sqrt(665 / 20);
  assert(near(boll.mid[19], 10.5), `BOLL\uFF1A\u4E2D\u8F68 = MA20 = 10.5\uFF08\u5B9E\u9645 ${boll.mid[19]}\uFF09`);
  assert(near(boll.upper[19], 10.5 + 2 * sd, 1e-9), `BOLL\uFF1A\u4E0A\u8F68 = \u4E2D\u8F68 + 2*\u603B\u4F53\u6807\u51C6\u5DEE\uFF08\u5B9E\u9645 ${boll.upper[19]}\uFF09`);
  assert(near(boll.lower[19], 10.5 - 2 * sd, 1e-9), `BOLL\uFF1A\u4E0B\u8F68 = \u4E2D\u8F68 - 2*\u603B\u4F53\u6807\u51C6\u5DEE\uFF08\u5B9E\u9645 ${boll.lower[19]}\uFF09`);
  assert(boll.mid[18] === null, "BOLL\uFF1A\u4E0D\u8DB3\u5468\u671F\u5904\u4E3A null");
  const atrBars = makeBars([
    [9, 10, 8, 9],
    [11.5, 12, 11, 11.5],
    [12.5, 13, 12, 12.5],
    [10.5, 12, 10, 10.5]
  ]);
  const tr = trueRange(atrBars);
  assert(near(tr[0], 2), `ATR\uFF1ATR[0] = H-L = 2\uFF08\u5B9E\u9645 ${tr[0]}\uFF09`);
  assert(near(tr[1], 3), `ATR\uFF1ATR[1] = max(1, |12-9|, |11-9|) = 3\uFF08\u5B9E\u9645 ${tr[1]}\uFF09`);
  assert(near(tr[2], 1.5), `ATR\uFF1ATR[2] = 1.5\uFF08\u5B9E\u9645 ${tr[2]}\uFF09`);
  assert(near(tr[3], 2.5), `ATR\uFF1ATR[3] = 2.5\uFF08\u5B9E\u9645 ${tr[3]}\uFF09`);
  const atr = atrOf(atrBars, 3);
  assert(atr[1] === null, "ATR\uFF1A\u4E0D\u8DB3\u5468\u671F\u5904\u4E3A null");
  assert(near(atr[2], 6.5 / 3), `ATR\uFF1AATR[2] = (2+3+1.5)/3 = 2.1667\uFF08\u5B9E\u9645 ${atr[2]}\uFF09`);
  assert(near(atr[3], (6.5 / 3 * 2 + 2.5) / 3), `ATR\uFF1AATR[3] = Wilder \u5E73\u6ED1 = 2.2778\uFF08\u5B9E\u9645 ${atr[3]}\uFF09`);
  const ws = wilderSmooth([1, 2, 3], 3);
  assert(near(ws[2], 2), `Wilder\uFF1A\u9996\u4E2A\u503C = \u524D n \u4E2A\u5747\u503C\uFF08\u5B9E\u9645 ${ws[2]}\uFF09`);
  const rsi = rsiOf([1, 2, 3, 4, 5, 4, 3, 2, 1], 3);
  assert(rsi[2] === null, "RSI\uFF1A\u4E0D\u8DB3\u5468\u671F\u5904\u4E3A null");
  assert(near(rsi[3], 100), `RSI\uFF1ARSI[3] = 100\uFF08\u8FDE\u7EED\u4E0A\u6DA8\uFF0C\u5B9E\u9645 ${rsi[3]}\uFF09`);
  assert(near(rsi[5], 200 / 3, 1e-6), `RSI\uFF1ARSI[5] = 66.6667\uFF08\u5B9E\u9645 ${rsi[5]}\uFF09`);
  assert(near(rsi[6], 400 / 9, 1e-6), `RSI\uFF1ARSI[6] = 44.4444\uFF08\u5B9E\u9645 ${rsi[6]}\uFF09`);
  assert(near(rsi[7], 800 / 27, 1e-6), `RSI\uFF1ARSI[7] = 29.6296\uFF08\u5B9E\u9645 ${rsi[7]}\uFF09`);
  assert(near(rsi[8], 1600 / 81, 1e-6), `RSI\uFF1ARSI[8] = 19.7531\uFF08\u5B9E\u9645 ${rsi[8]}\uFF09`);
  const kdjBars = makeBars(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1.5, i + 0.5, i + 1]));
  const kdj = kdjOf(kdjBars, 9, 3, 3);
  assert(kdj.k[7] === null, "KDJ\uFF1A\u4E0D\u8DB3\u5468\u671F\u5904\u4E3A null");
  const rsv = (9 - 0.5) / (9.5 - 0.5) * 100;
  const kExp = (2 * 50 + rsv) / 3;
  const dExp = (2 * 50 + kExp) / 3;
  assert(near(kdj.k[8], kExp, 1e-6), `KDJ\uFF1AK = (2*50+RSV)/3 = ${kExp.toFixed(4)}\uFF08\u5B9E\u9645 ${kdj.k[8]}\uFF09`);
  assert(near(kdj.d[8], dExp, 1e-6), `KDJ\uFF1AD = (2*50+K)/3 = ${dExp.toFixed(4)}\uFF08\u5B9E\u9645 ${kdj.d[8]}\uFF09`);
  assert(near(kdj.j[8], 3 * kExp - 2 * dExp, 1e-6), `KDJ\uFF1AJ = 3K-2D\uFF08\u5B9E\u9645 ${kdj.j[8]}\uFF09`);
  const volBars = makeBars([
    [1, 1, 1, 1, 100],
    [1, 1, 1, 1, 200],
    [1, 1, 1, 1, 300],
    [1, 1, 1, 1, 400],
    [1, 1, 1, 1, 500],
    [1, 1, 1, 1, 600]
  ]);
  const volRes = computeIndicator("vol", volBars, { fast: 5, slow: 10 });
  assert(near(volRes.values[0][4], 500), "VOL\uFF1A\u7B2C 1 \u884C\u4E3A\u6210\u4EA4\u91CF");
  assert(near(volRes.values[1][4], 300), `VOL\uFF1AMA5 = (100+200+300+400+500)/5 = 300\uFF08\u5B9E\u9645 ${volRes.values[1][4]}\uFF09`);
  assert(volRes.values[2][5] === null, "VOL\uFF1AMA10 \u4E0D\u8DB3\u5468\u671F\u5904\u4E3A null");
  const trendBars = [];
  for (let i = 0; i < 40; i++) {
    const base = 100 + i * 0.5;
    trendBars.push({
      t: 17e11 + i * 864e5,
      open: base,
      high: base + 0.4,
      low: base - 0.4,
      close: base + 0.2,
      volume: 1e3,
      amount: 0,
      pct: 0,
      turnover: 0
    });
  }
  const st = superTrend(trendBars, 10, 3);
  assert(st.upper[8] === null, "SuperTrend\uFF1A\u4E0D\u8DB3 ATR \u5468\u671F\u5904\u4E3A null");
  const stVals = st.direction.filter((d) => d !== null);
  assert(stVals.every((d) => d === 1 || d === -1), "SuperTrend\uFF1A\u65B9\u5411\u53D6\u503C\u4EC5\u4E3A \xB11");
  assert(stVals.length > 0 && stVals[stVals.length - 1] === 1, "SuperTrend\uFF1A\u5355\u8FB9\u4E0A\u6DA8\u4E2D\u65B9\u5411\u4E3A\u591A\u5934");
  assert(
    st.upper.every((u, i) => u === null || st.lower[i] === null || u >= st.lower[i]),
    "SuperTrend\uFF1A\u4E0A\u8F68\u6052\u4E0D\u5C0F\u4E8E\u4E0B\u8F68"
  );
  const smBars = [];
  for (let i = 0; i < 30; i++) {
    const up = i % 2 === 0;
    smBars.push({
      t: 17e11 + i * 864e5,
      open: 100,
      high: up ? 103 : 101,
      low: up ? 99 : 97,
      close: up ? 102 : 98,
      volume: 1e3 + i * 100,
      amount: 0,
      pct: 0,
      turnover: 0
    });
  }
  const sm = smartMoney(smBars, 5);
  assert(sm.direction[0] === 1 && sm.direction[1] === -1, "\u806A\u660E\u94B1\uFF1A\u65B9\u5411\u6309 K \u7EBF\u6DA8\u8DCC\u7ED9\u51FA \xB11");
  const flowSum = sm.flow.reduce((a, c) => a + c, 0);
  assert(near(sm.cumulative[sm.cumulative.length - 1], flowSum, 1e-9), "\u806A\u660E\u94B1\uFF1A\u7D2F\u8BA1\u503C = \u5355\u6839\u51C0\u6D41\u5165\u4E4B\u548C");
  assert(sm.flow[0] > 0 && sm.flow[1] < 0, "\u806A\u660E\u94B1\uFF1A\u4E0A\u6DA8\u65E5\u51C0\u6D41\u5165\u4E3A\u6B63\u3001\u4E0B\u8DCC\u65E5\u4E3A\u8D1F");
  const distBars = makeBars([
    [10, 11, 9, 10, 1e3],
    [11, 13, 10, 12, 2e3],
    [12, 12, 11, 11, 1500]
  ]);
  const vpS = vpSingle(distBars, 20);
  const sumVp = vpS.reduce((acc, row) => acc + row.reduce((a, c) => a + c, 0), 0);
  const totalVol = distBars.reduce((a, b) => a + b.volume, 0);
  assert(near(sumVp, totalVol, 1e-6), `\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u5355\u6839K\uFF09\uFF1A\u5404\u6876\u4E4B\u548C\u7B49\u4E8E\u603B\u6210\u4EA4\u91CF\uFF08${sumVp} vs ${totalVol}\uFF09`);
  assert(vpS.length === 20 && vpS[0].length === distBars.length, "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u5355\u6839K\uFF09\uFF1A20 \u884C\u4E14\u4E0E K \u7EBF\u7B49\u957F");
  const vpR = vpRange(distBars, 24);
  assert(near(vpR.histogram.reduce((a, c) => a + c, 0), totalVol, 1e-6), "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u533A\u95F4\uFF09\uFF1A\u76F4\u65B9\u56FE\u4E4B\u548C\u7B49\u4E8E\u603B\u6210\u4EA4\u91CF");
  assert(vpR.poc >= vpR.bucketLow && vpR.poc <= vpR.bucketHigh, "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u533A\u95F4\uFF09\uFF1APOC \u843D\u5728\u533A\u95F4\u4EF7\u683C\u8303\u56F4\u5185");
  assert(vpR.avgAmplitude > 0 && vpR.maxAmplitude >= vpR.avgAmplitude, "\u6210\u4EA4\u91CF\u5206\u5E03\uFF08\u533A\u95F4\uFF09\uFF1A\u5E73\u5747/\u6700\u5927\u632F\u5E45\u5408\u6CD5");
  const pdR = pdRange(distBars, 24);
  assert(pdR.histogram.reduce((a, c) => a + c, 0) === distBars.length, "\u4EF7\u683C\u5206\u5E03\uFF1A\u76F4\u65B9\u56FE\u8BA1\u6570\u4E4B\u548C\u7B49\u4E8E K \u7EBF\u6839\u6570");
  const adR = adRange(distBars, 24);
  assert(adR.histogram.reduce((a, c) => a + c, 0) === distBars.length, "\u632F\u5E45\u5206\u5E03\uFF1A\u76F4\u65B9\u56FE\u8BA1\u6570\u4E4B\u548C\u7B49\u4E8E K \u7EBF\u6839\u6570");
  assert(INDICATORS.length === 20, `\u6307\u6807\u76EE\u5F55\uFF1A\u6536\u5F55 ${INDICATORS.length} \u4E2A\u6307\u6807\uFF08\u5E94\u4E3A 20\uFF09`);
  assert(INDICATORS.every((s) => !!s.name && !!s.pane && !!s.draw), "\u6307\u6807\u76EE\u5F55\uFF1A\u6BCF\u9879\u5747\u542B\u540D\u79F0/\u7A97\u683C/\u7ED8\u5236\u65B9\u5F0F");
  assert(indicatorSpec("ma").id === "ma", "\u6307\u6807\u76EE\u5F55\uFF1AindicatorSpec \u53EF\u6309 id \u53D6\u56DE");
  assert(Object.keys(DEFAULT_PARAMS).length === 20, "\u6307\u6807\u76EE\u5F55\uFF1ADEFAULT_PARAMS \u8986\u76D6\u5168\u90E8\u6307\u6807");
  let threw = false;
  try {
    computeIndicator("not_exist", distBars);
  } catch (e) {
    threw = e.message.includes("\u672A\u77E5\u6307\u6807");
  }
  assert(threw, "\u7EDF\u4E00\u5165\u53E3\uFF1A\u672A\u77E5\u6307\u6807\u629B\u51FA\u660E\u786E\u9519\u8BEF");
  const shortRes = computeIndicator("rsi", distBars.slice(0, 3));
  assert(shortRes.values.length === 1 && shortRes.values[0].every((v) => v === null), "\u7EDF\u4E00\u5165\u53E3\uFF1A\u6570\u636E\u4E0D\u8DB3\u8FD4\u56DE null \u586B\u5145\u800C\u975E\u5D29\u6E83");
  const shortBoll = computeIndicator("boll", distBars.slice(0, 3));
  assert(shortBoll.values[0].every((v) => v === null), "\u7EDF\u4E00\u5165\u53E3\uFF1ABOLL \u6570\u636E\u4E0D\u8DB3\u8FD4\u56DE null \u586B\u5145");
  const all = computeAll(["ma", "macd", "vol"], distBars);
  assert(all.length === 3 && all[0].id === "ma" && all[1].id === "macd" && all[2].id === "vol", "\u7EDF\u4E00\u5165\u53E3\uFF1AcomputeAll \u6279\u91CF\u8FD4\u56DE\u7ED3\u679C");
  assert(all.every((r) => r.values.every((row) => row.length === distBars.length)), "\u7EDF\u4E00\u5165\u53E3\uFF1A\u7ED3\u679C\u884C\u4E0E K \u7EBF\u7B49\u957F");
  const chanBars = [];
  for (let i = 0; i < 120; i++) {
    const wave = Math.sin(i % 12 / 12 * Math.PI * 2);
    const mid = 100 + wave * 3 + i * 0.02;
    chanBars.push({
      t: 17e11 + i * 864e5,
      open: mid - wave * 0.3,
      high: mid + 0.3,
      low: mid - wave * 0.3 - 0.1,
      close: mid + wave * 0.2,
      volume: 1e5,
      amount: 0,
      pct: 0,
      turnover: 0
    });
  }
  const chanRes = computeIndicator("chan_bi", chanBars);
  assert(chanRes.values.length === 2 && chanRes.values[0].length === chanBars.length, "\u7F20\u8BBA\u6307\u6807\uFF1Achan_bi \u8FD4\u56DE\u4E24\u6761\u4E0E K \u7EBF\u7B49\u957F\u7684\u7EBF");
  assert(Array.isArray(chanRes.meta.bis), "\u7F20\u8BBA\u6307\u6807\uFF1Ameta \u4E2D\u5E26\u7B14\u7684\u8D77\u6B62\u7D22\u5F15");
  const tunnelRes = computeIndicator("tunnel", chanBars);
  assert(tunnelRes.values.length === 3 && tunnelRes.values[0].length === chanBars.length, "\u591A\u7A7A\u96A7\u9053\u6307\u6807\uFF1A\u8FD4\u56DE\u4E0A\u4E0B\u8F68\u4E0E\u65B9\u5411");
  return { ok, details };
}
export {
  runIndicatorSelfTest
};
