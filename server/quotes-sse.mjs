/**
 * 行情报价 SSE 聚合推送
 * ------------------------------------------------------------------
 * 之前 7 个页面各自 setInterval 拉数（15s~120s 不等），同一个上游被
 * 多页面重复请求，且数据新鲜度受限于轮询间隔。这里收敛为**一条 SSE 通道**：
 *
 *   GET /api/stream/quotes?secids=1.600519,0.000001
 *
 * 设计要点：
 *   - **聚合**：所有客户端的订阅按 secid 取并集，服务端每个 intervalMs
 *     只向上游拉一次（fetchQuotes 由 index.mjs 注入 up.fetchQuotes，其内部
 *     自带 5s memo 缓存），再按客户端各自的订阅集过滤下发 ——
 *     N 个客户端不会放大上游请求量；
 *   - **按需启停**：没有任何客户端时停掉上游轮询，绝不空转；
 *   - **首连快照**：客户端连上时先把最近一次已知数据立即下发（不用干等下一轮）；
 *   - **心跳**：heartbeatMs 发一条 SSE 注释行，防止中间层把空闲连接掐断
 *     （dt-proxy 的 SSE 透传已验证过该坑）；
 *   - **可测**：fetchQuotes 依赖注入，单测用假数据源，不打真实上游。
 */

/**
 * @typedef {Object} SseRes
 * @property {(chunk: string) => boolean} write
 * @property {(event: string, fn: () => void) => void} on
 * @property {boolean} writableEnded
 */

/**
 * @typedef {Object} StreamQuote
 * @property {string} secid
 */

/**
 * @typedef {Object} QuotesStream
 * @property {(res: SseRes, secids: string[]) => void} addClient
 * @property {() => number} clientCount
 * @property {() => string[]} subscribedSecids
 * @property {() => Promise<void>} pollOnce
 * @property {() => void} dispose
 */

/**
 * 创建行情 SSE 聚合器。
 * @param {{ fetchQuotes: (secids: string[]) => Promise<StreamQuote[]>, intervalMs?: number, heartbeatMs?: number }} opts
 * @returns {QuotesStream}
 */
export function createQuotesStream(opts) {
  const intervalMs = opts.intervalMs ?? 5_000;
  const heartbeatMs = opts.heartbeatMs ?? 15_000;

  /** 客户端 → 该客户端订阅的 secid 集合 */
  const clients = new Map();
  /** 最近一轮已知报价（首连快照直接用，不干等下一轮） */
  const lastQuotes = new Map();
  let pollTimer = null;
  let hbTimer = null;
  /** 拉取防重入：上一轮未完成时跳过本轮（上游 hang 不叠加） */
  let pulling = false;

  const allSecids = () => {
    const all = new Set();
    for (const set of clients.values()) for (const s of set) all.add(s);
    return [...all];
  };

  const unrefIfPossible = (t) => {
    // 不阻塞进程退出（测试/服务关闭时回收由 dispose 与进程退出负责）
    if (t && typeof t.unref === 'function') t.unref();
  };

  async function pollOnce() {
    const secids = allSecids();
    if (!secids.length || pulling) return;
    pulling = true;
    try {
      const quotes = await opts.fetchQuotes(secids);
      for (const q of quotes) lastQuotes.set(q.secid, q);
      // 按客户端各自的订阅集过滤下发（不同页面订阅的标的集合不同）
      for (const [res, set] of clients) {
        if (res.writableEnded) continue;
        const data = quotes.filter((q) => set.has(q.secid));
        if (!data.length) continue;
        res.write(`event: quotes\ndata: ${JSON.stringify({ ts: Date.now(), quotes: data })}\n\n`);
      }
    } catch {
      // 上游失败静默跳过本轮：SSE 连接还在，下一轮再试；客户端侧有超时兜底
    } finally {
      pulling = false;
    }
  }

  function ensureTimers() {
    if (!pollTimer && clients.size) {
      pollTimer = setInterval(() => void pollOnce(), intervalMs);
      unrefIfPossible(pollTimer);
    }
    if (!hbTimer && clients.size) {
      hbTimer = setInterval(() => {
        for (const res of clients.keys()) {
          if (!res.writableEnded) res.write(': hb\n\n');
        }
      }, heartbeatMs);
      unrefIfPossible(hbTimer);
    }
  }

  function stopTimers() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (hbTimer) {
      clearInterval(hbTimer);
      hbTimer = null;
    }
  }

  return {
    addClient(res, secids) {
      clients.set(res, new Set(secids));
      ensureTimers();
      // 首连快照：把最近一次已知报价立即下发，页面不必空等 intervalMs
      const snapshot = secids.map((s) => lastQuotes.get(s)).filter(Boolean);
      if (snapshot.length && !res.writableEnded) {
        res.write(`event: quotes\ndata: ${JSON.stringify({ ts: Date.now(), quotes: snapshot })}\n\n`);
      }
      res.on('close', () => {
        clients.delete(res);
        if (!clients.size) stopTimers(); // 没有订阅者时绝不空转上游
      });
    },

    clientCount() {
      return clients.size;
    },

    subscribedSecids: allSecids,

    pollOnce,

    dispose: stopTimers,
  };
}
