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

// src/chan/selftest.ts
function makeBar(t, open, high, low, close, volume = 1e3) {
  return { t, open, high, low, close, volume, amount: close * volume, pct: 0, turnover: 0 };
}
function synthBars(n, period = 12, amp = 3, drift = 0.03) {
  const out = [];
  const t0 = Date.UTC(2024, 0, 1);
  for (let i = 0; i < n; i++) {
    const leg = Math.floor(i / period);
    const wave = Math.sin(i % period / period * Math.PI * 2);
    const legAmp = amp * (1 + 0.28 * Math.sin(leg * 1.7));
    const mid = 100 + wave * legAmp + i * drift;
    const open = mid - wave * 0.35;
    const close = mid + wave * 0.25;
    const high = Math.max(open, close) + 0.3;
    const low = Math.min(open, close) - 0.3;
    out.push(makeBar(t0 + i * 864e5, open, high, low, close, 1e5 + i % 7 * 1e3));
  }
  return out;
}
var EPS = 1e-6;
function sameBi(a, b) {
  return a.startIndex === b.startIndex && a.endIndex === b.endIndex && Math.abs(a.startPrice - b.startPrice) < EPS && Math.abs(a.endPrice - b.endPrice) < EPS && a.type === b.type && a.confirmedAt === b.confirmedAt;
}
function runChanSelfTest() {
  const details = [];
  let ok = true;
  const assert = (cond, msg) => {
    details.push(`${cond ? "PASS" : "FAIL"} \xB7 ${msg}`);
    if (!cond) ok = false;
  };
  const mergeBarsInput = [
    makeBar(1, 9, 10, 8, 9),
    // bar0
    makeBar(2, 9.5, 10, 9, 9.8),
    // bar1 包含 bar0 → 向上合并
    makeBar(3, 10.5, 12, 11, 11.5),
    // bar2 不含 → 固化
    makeBar(4, 11.5, 13, 12, 12.5)
    // bar3 不含 → 固化
  ];
  const merged = mergeBars(mergeBarsInput);
  assert(merged.length === 2, `\u5305\u542B\u5408\u5E76\uFF1A\u5408\u5E76\u540E\u6839\u6570\u4E3A 2\uFF08\u5B9E\u9645 ${merged.length}\uFF0C\u672B\u5C3E\u672A\u56FA\u5316 K \u4E0D\u8F93\u51FA\uFF09`);
  assert(
    Math.abs(merged[0].high - 10) < EPS && Math.abs(merged[0].low - 9) < EPS,
    `\u5305\u542B\u5408\u5E76\uFF1A\u5411\u4E0A\u53D6\u9AD8\u9AD8\u5F97 [9,10]\uFF08\u5B9E\u9645 [${merged[0]?.low},${merged[0]?.high}]\uFF09`
  );
  assert(merged[0].dir === "up", `\u5305\u542B\u5408\u5E76\uFF1A\u5408\u5E76\u65B9\u5411\u4E3A up\uFF08\u5B9E\u9645 ${merged[0]?.dir}\uFF09`);
  assert(
    merged[0].startIndex === 0 && merged[0].endIndex === 1,
    `\u5305\u542B\u5408\u5E76\uFF1A\u4FDD\u7559\u539F\u59CB\u7D22\u5F15\u533A\u95F4 [0,1]\uFF08\u5B9E\u9645 [${merged[0]?.startIndex},${merged[0]?.endIndex}]\uFF09`
  );
  assert(
    merged[1].startIndex === 2 && merged[1].endIndex === 2,
    `\u5305\u542B\u5408\u5E76\uFF1A\u7B2C\u4E8C\u6839\u5408\u5E76 K \u5BF9\u5E94\u539F\u59CB\u7D22\u5F15 2\uFF08\u5B9E\u9645 ${merged[1]?.startIndex}\uFF09`
  );
  const downMerge = mergeBars([
    makeBar(1, 9, 10, 8, 9),
    makeBar(2, 8.5, 10, 7, 7.5),
    // 包含 bar0 → 向下合并
    makeBar(3, 7, 8, 6, 7.5)
  ]);
  assert(
    downMerge.length === 1 && Math.abs(downMerge[0].high - 10) < EPS && Math.abs(downMerge[0].low - 7) < EPS,
    `\u5305\u542B\u5408\u5E76\uFF1A\u5411\u4E0B\u53D6\u4F4E\u4F4E\u5F97 [7,10]\uFF08\u5B9E\u9645 [${downMerge[0]?.low},${downMerge[0]?.high}]\uFF09`
  );
  const fakeMerged = [
    { index: 0, high: 10, low: 8, time: 1, dir: "up", emitIndex: 101 },
    { index: 1, high: 12, low: 10, time: 2, dir: "up", emitIndex: 102 },
    { index: 2, high: 14, low: 12, time: 3, dir: "up", emitIndex: 103 },
    { index: 3, high: 13, low: 11, time: 4, dir: "down", emitIndex: 104 },
    { index: 4, high: 11, low: 9, time: 5, dir: "down", emitIndex: 105 },
    { index: 5, high: 9, low: 8, time: 6, dir: "down", emitIndex: 106 },
    { index: 6, high: 8, low: 6, time: 7, dir: "down", emitIndex: 107 },
    { index: 7, high: 10, low: 8, time: 8, dir: "up", emitIndex: 108 },
    { index: 8, high: 12, low: 10, time: 9, dir: "up", emitIndex: 109 }
  ];
  const fxs = findFenxing(fakeMerged);
  assert(fxs.length === 2, `\u5206\u578B\uFF1A\u8BC6\u522B\u51FA\u9876\u5E95\u5404 1 \u4E2A\uFF08\u5B9E\u9645 ${fxs.length}\uFF09`);
  assert(
    fxs[0]?.type === "top" && Math.abs((fxs[0]?.price ?? 0) - 14) < EPS,
    `\u5206\u578B\uFF1A\u9876\u5206\u578B\u4EF7\u683C 14\uFF08\u5B9E\u9645 ${fxs[0]?.type}/${fxs[0]?.price}\uFF09`
  );
  assert(
    fxs[1]?.type === "bottom" && Math.abs((fxs[1]?.price ?? 0) - 6) < EPS,
    `\u5206\u578B\uFF1A\u5E95\u5206\u578B\u4EF7\u683C 6\uFF08\u5B9E\u9645 ${fxs[1]?.type}/${fxs[1]?.price}\uFF09`
  );
  assert(fxs[0]?.confirmedAt === 105, `\u5206\u578B\uFF1A\u786E\u8BA4\u65F6\u523B\u53D6 merged[i+2] \u7684\u56FA\u5316\u4F4D\u7F6E\uFF08\u5B9E\u9645 ${fxs[0]?.confirmedAt}\uFF09`);
  const tooClose = findFenxing(fakeMerged.slice(0, 8));
  assert(tooClose.length === 1, `\u5206\u578B\uFF1A\u95F4\u9694\u4E0D\u8DB3\u7684\u53CD\u5411\u5206\u578B\u88AB\u5FFD\u7565\uFF08\u5B9E\u9645\u4FDD\u7559 ${tooClose.length} \u4E2A\uFF09`);
  const bars = synthBars(240);
  const full = runChan(bars);
  assert(full.bis.length >= 2, `\u7B14\uFF1A\u5408\u6210\u6570\u636E\u4E0A\u8BC6\u522B\u51FA ${full.bis.length} \u7B14`);
  let biShapeOk = true;
  for (let i = 0; i < full.bis.length; i++) {
    const b = full.bis[i];
    if (b.startIndex >= b.endIndex) biShapeOk = false;
    if (b.type === "up" && !(b.endPrice > b.startPrice)) biShapeOk = false;
    if (b.type === "down" && !(b.endPrice < b.startPrice)) biShapeOk = false;
    if (i > 0) {
      const prev = full.bis[i - 1];
      if (prev.type === b.type) biShapeOk = false;
      if (b.startIndex !== prev.endIndex) biShapeOk = false;
      if (Math.abs(b.startPrice - prev.endPrice) > EPS) biShapeOk = false;
    }
  }
  assert(biShapeOk, "\u7B14\uFF1A\u65B9\u5411\u4EA4\u66FF\u3001\u8D77\u6B62\u4EF7\u683C\u4E0E\u7AEF\u70B9\u7D22\u5F15\u81EA\u6D3D");
  assert(full.duanduans.length >= 1, `\u7EBF\u6BB5\uFF1A\u5408\u6210\u6570\u636E\u4E0A\u8BC6\u522B\u51FA ${full.duanduans.length} \u6BB5`);
  assert(full.zhongshus.length >= 1, `\u4E2D\u67A2\uFF08\u7ECF\u5178\u7248\uFF09\uFF1A\u4EA7\u51FA ${full.zhongshus.length} \u4E2A\u4E2D\u67A2`);
  const smart = runChan(bars, { zhongshuVersion: "smart" });
  assert(smart.zhongshus.length >= 1, `\u4E2D\u67A2\uFF08\u667A\u80FD\u7248\uFF09\uFF1A\u4EA7\u51FA ${smart.zhongshus.length} \u4E2A\u4E2D\u67A2`);
  const classicWidth = full.zhongshus.length ? full.zhongshus[0].zg - full.zhongshus[0].zd : Infinity;
  const smartWidth = smart.zhongshus.length ? smart.zhongshus[0].zg - smart.zhongshus[0].zd : Infinity;
  assert(
    smartWidth <= classicWidth + EPS,
    `\u4E2D\u67A2\uFF1A\u667A\u80FD\u7248\u533A\u95F4\u4E0D\u5BBD\u4E8E\u7ECF\u5178\u7248\uFF08\u667A\u80FD ${smartWidth.toFixed(4)} vs \u7ECF\u5178 ${classicWidth.toFixed(4)}\uFF09`
  );
  let zsShapeOk = true;
  for (const z of full.zhongshus) {
    if (!(z.zd < z.zg)) zsShapeOk = false;
    if (z.startIndex > z.endIndex) zsShapeOk = false;
    if (z.version !== "classic") zsShapeOk = false;
  }
  assert(zsShapeOk, "\u4E2D\u67A2\uFF1A\u6EE1\u8DB3 zd < zg \u4E14\u533A\u95F4\u7D22\u5F15\u6709\u5E8F\uFF08\u7ECF\u5178\u7248\uFF09");
  let zsShapeOk2 = true;
  for (const z of smart.zhongshus) {
    if (!(z.zd < z.zg)) zsShapeOk2 = false;
    if (z.version !== "smart") zsShapeOk2 = false;
  }
  assert(zsShapeOk2, "\u4E2D\u67A2\uFF1A\u6EE1\u8DB3 zd < zg \u4E14\u7248\u672C\u6807\u8BB0\u6B63\u786E\uFF08\u667A\u80FD\u7248\uFF09");
  assert(full.tradePoints.every((p) => p.index >= 0 && p.index < bars.length), "\u4E70\u5356\u70B9\uFF1A\u7D22\u5F15\u5747\u843D\u5728 K \u7EBF\u8303\u56F4\u5185");
  assert(full.tradePoints.every((p) => ["B1", "B2", "B3", "S1", "S2", "S3"].includes(p.type)), "\u4E70\u5356\u70B9\uFF1A\u7C7B\u578B\u53D6\u503C\u5408\u6CD5");
  assert(
    !!full.tunnel && full.tunnel.upper.length === bars.length && full.tunnel.lower.length === bars.length && full.tunnel.direction.length === bars.length,
    "\u591A\u7A7A\u96A7\u9053\uFF1A\u4E0A\u4E0B\u8F68\u4E0E\u65B9\u5411\u5E8F\u5217\u4E0E K \u7EBF\u7B49\u957F"
  );
  const zsForTp = { startIndex: 0, endIndex: 30, zd: 104, zg: 108, level: 1, version: "classic", confirmedAt: 32, endedAt: 32 };
  const upExitBis = [
    { startIndex: 0, endIndex: 10, startPrice: 100, endPrice: 110, type: "up", confirmedAt: 12 },
    { startIndex: 10, endIndex: 20, startPrice: 110, endPrice: 104, type: "down", confirmedAt: 22 },
    { startIndex: 20, endIndex: 30, startPrice: 104, endPrice: 108, type: "up", confirmedAt: 32 },
    { startIndex: 30, endIndex: 40, startPrice: 108, endPrice: 105, type: "down", confirmedAt: 42 },
    { startIndex: 40, endIndex: 50, startPrice: 105, endPrice: 120, type: "up", confirmedAt: 52 },
    { startIndex: 50, endIndex: 60, startPrice: 120, endPrice: 115, type: "down", confirmedAt: 62 }
  ];
  const b3Points = findTradePoints([zsForTp], upExitBis, [], []);
  assert(
    b3Points.some((p) => p.type === "B3" && p.index === 60 && Math.abs(p.price - 115) < EPS),
    `\u4E70\u5356\u70B9\uFF1A\u5411\u4E0A\u79BB\u5F00\u4E2D\u67A2\u540E\u56DE\u8C03\u4E0D\u7834 ZG \u2192 \u4EA7\u751F B3\uFF08\u5B9E\u9645 ${JSON.stringify(b3Points.map((p) => p.type))}\uFF09`
  );
  const downExitBis = [
    { startIndex: 0, endIndex: 10, startPrice: 100, endPrice: 110, type: "up", confirmedAt: 12 },
    { startIndex: 10, endIndex: 20, startPrice: 110, endPrice: 104, type: "down", confirmedAt: 22 },
    { startIndex: 20, endIndex: 30, startPrice: 104, endPrice: 108, type: "up", confirmedAt: 32 },
    { startIndex: 30, endIndex: 40, startPrice: 108, endPrice: 103.5, type: "down", confirmedAt: 42 },
    { startIndex: 40, endIndex: 50, startPrice: 103.5, endPrice: 106, type: "up", confirmedAt: 52 },
    { startIndex: 50, endIndex: 60, startPrice: 106, endPrice: 104.2, type: "down", confirmedAt: 62 }
  ];
  const b12Points = findTradePoints([zsForTp], downExitBis, [], []);
  assert(b12Points.some((p) => p.type === "B1" && p.index === 40), "\u4E70\u5356\u70B9\uFF1A\u4E0B\u8DCC\u79BB\u5F00\u4E2D\u67A2\u4E14\u529B\u5EA6\u8870\u51CF \u2192 \u4EA7\u751F B1");
  assert(b12Points.some((p) => p.type === "B2" && p.index === 60), "\u4E70\u5356\u70B9\uFF1AB1 \u540E\u56DE\u8C03\u4E0D\u521B\u65B0\u4F4E \u2192 \u4EA7\u751F B2");
  let biMismatch = 0;
  let ddMismatch = 0;
  let firstBad = "";
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1));
    const expectBis = full.bis.filter((b) => b.confirmedAt <= i);
    const expectDd = full.duanduans.filter((d) => d.confirmedAt <= i);
    if (prefix.bis.length !== expectBis.length || !prefix.bis.every((b, k) => sameBi(b, expectBis[k]))) {
      biMismatch++;
      if (!firstBad) firstBad = `\u7B14\u5728\u622A\u65AD\u70B9 ${i} \u4E0D\u4E00\u81F4\uFF1A\u622A\u65AD ${prefix.bis.length} \u7B14 vs \u5B8C\u6574 ${expectBis.length} \u7B14`;
    }
    const ddSame = prefix.duanduans.length === expectDd.length && prefix.duanduans.every((d, k) => d.startIndex === expectDd[k].startIndex && d.endIndex === expectDd[k].endIndex && d.up === expectDd[k].up && d.confirmedAt === expectDd[k].confirmedAt);
    if (!ddSame) {
      ddMismatch++;
      if (!firstBad) firstBad = `\u7EBF\u6BB5\u5728\u622A\u65AD\u70B9 ${i} \u4E0D\u4E00\u81F4\uFF1A\u622A\u65AD ${prefix.duanduans.length} \u6BB5 vs \u5B8C\u6574 ${expectDd.length} \u6BB5`;
    }
  }
  assert(biMismatch === 0, `\u65E0\u672A\u6765\u51FD\u6570\u4E00\u81F4\u6027\u901A\u8FC7\uFF1A\u5DF2\u786E\u8BA4\u7684\u7B14\u5728 ${bars.length - 30} \u4E2A\u622A\u65AD\u70B9\u4E0A\u4E0E\u5B8C\u6574\u5E8F\u5217\u5B8C\u5168\u4E00\u81F4${firstBad ? "\uFF5C" + firstBad : ""}`);
  assert(ddMismatch === 0, `\u65E0\u672A\u6765\u51FD\u6570\u4E00\u81F4\u6027\u901A\u8FC7\uFF1A\u5DF2\u786E\u8BA4\u7684\u7EBF\u6BB5\u5728 ${bars.length - 30} \u4E2A\u622A\u65AD\u70B9\u4E0A\u4E0E\u5B8C\u6574\u5E8F\u5217\u5B8C\u5168\u4E00\u81F4${firstBad ? "\uFF5C" + firstBad : ""}`);
  let zsMismatch = 0;
  let zsFirstBad = "";
  const zsIdentity = (z) => `${z.startIndex}|${z.zd.toFixed(6)}|${z.zg.toFixed(6)}|${z.level}|${z.version}|${z.confirmedAt}`;
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1));
    if (prefix.zhongshus.length > full.zhongshus.length) {
      zsMismatch++;
      if (!zsFirstBad) {
        zsFirstBad = `\u622A\u65AD\u70B9 ${i} \u7684\u4E2D\u67A2\u6570(${prefix.zhongshus.length})\u8D85\u8FC7\u5B8C\u6574\u5E8F\u5217(${full.zhongshus.length})`;
      }
      continue;
    }
    for (let k = 0; k < prefix.zhongshus.length; k++) {
      const p = prefix.zhongshus[k];
      const f = full.zhongshus[k];
      if (zsIdentity(p) !== zsIdentity(f)) {
        zsMismatch++;
        if (!zsFirstBad) zsFirstBad = `\u4E2D\u67A2 #${k} \u5728\u622A\u65AD\u70B9 ${i} \u7684\u533A\u95F4/\u8EAB\u4EFD\u53D1\u751F\u53D8\u5316`;
        break;
      }
      if (p.endedAt != null && (p.endedAt !== f.endedAt || p.endIndex !== f.endIndex)) {
        zsMismatch++;
        if (!zsFirstBad) zsFirstBad = `\u5DF2\u7EC8\u7ED3\u4E2D\u67A2 #${k} \u5728\u622A\u65AD\u70B9 ${i} \u7684\u53F3\u8FB9\u754C/\u7EC8\u7ED3\u65F6\u523B\u53D1\u751F\u53D8\u5316`;
        break;
      }
    }
  }
  assert(
    zsMismatch === 0,
    `\u65E0\u672A\u6765\u51FD\u6570\u4E00\u81F4\u6027\u901A\u8FC7\uFF1A\u5DF2\u6210\u7ACB\u7684\u4E2D\u67A2\u5728 ${bars.length - 30} \u4E2A\u622A\u65AD\u70B9\u4E0A\u533A\u95F4\u4E0E\u8EAB\u4EFD\u5747\u4E0D\u53D8${zsFirstBad ? "\uFF5C" + zsFirstBad : ""}`
  );
  let zsSmartMismatch = 0;
  let zsSmartFirstBad = "";
  for (let i = 30; i < bars.length; i++) {
    const prefix = runChan(bars.slice(0, i + 1), { zhongshuVersion: "smart" });
    if (prefix.zhongshus.length > smart.zhongshus.length) {
      zsSmartMismatch++;
      if (!zsSmartFirstBad) {
        zsSmartFirstBad = `\u622A\u65AD\u70B9 ${i} \u7684\u667A\u80FD\u4E2D\u67A2\u6570\u8D85\u8FC7\u5B8C\u6574\u5E8F\u5217`;
      }
      continue;
    }
    for (let k = 0; k < prefix.zhongshus.length; k++) {
      if (zsIdentity(prefix.zhongshus[k]) !== zsIdentity(smart.zhongshus[k])) {
        zsSmartMismatch++;
        if (!zsSmartFirstBad) zsSmartFirstBad = `\u667A\u80FD\u4E2D\u67A2 #${k} \u5728\u622A\u65AD\u70B9 ${i} \u7684\u533A\u95F4/\u8EAB\u4EFD\u53D1\u751F\u53D8\u5316`;
        break;
      }
    }
  }
  assert(
    zsSmartMismatch === 0,
    `\u65E0\u672A\u6765\u51FD\u6570\u4E00\u81F4\u6027\u901A\u8FC7\uFF1A\u667A\u80FD\u7248\u4E2D\u67A2\u5728 ${bars.length - 30} \u4E2A\u622A\u65AD\u70B9\u4E0A\u533A\u95F4\u4E0E\u8EAB\u4EFD\u5747\u4E0D\u53D8${zsSmartFirstBad ? "\uFF5C" + zsSmartFirstBad : ""}`
  );
  const tiny = runChan(bars.slice(0, 5));
  assert(
    Array.isArray(tiny.merged) && Array.isArray(tiny.bis) && Array.isArray(tiny.zhongshus),
    "\u6570\u636E\u4E0D\u8DB3\uFF1A5 \u6839 K \u7EBF\u4E5F\u80FD\u5B89\u5168\u8FD4\u56DE\uFF08\u4E0D\u629B\u5F02\u5E38\uFF09"
  );
  const empty = runChan([]);
  assert(empty.bis.length === 0 && empty.merged.length === 0, "\u6570\u636E\u4E0D\u8DB3\uFF1A\u7A7A\u6570\u7EC4\u5B89\u5168\u8FD4\u56DE");
  return { ok, details };
}
export {
  makeBar,
  runChanSelfTest,
  synthBars
};
