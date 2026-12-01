/**
 * 行情报价 SSE 订阅层
 * ------------------------------------------------------------------
 * 对接服务端 /api/stream/quotes（聚合推送，服务端 5s 节流 + 心跳）。
 * 与 core/polling.ts 的关系：SSE 是首选通道（推送代替拉取），polling
 * 是回退兜底 —— 调用方通过 onFallback 在 SSE 不可用时切换到 startPolling。
 *
 * 设计要点：
 *   - **单连接多订阅**：多个调用方合并为 secid 并集共享一条 EventSource，
 *     secid 集合变化时重建连接（页面切换旧订阅 cleanup 后自动收敛）；
 *   - **失败回退**：连接从未 open 且连续失败达到阈值 → 通知所有订阅方
 *     onFallback（转轮询），绝不让自己变成「数据黑洞」；
 *   - **页面隐藏暂停**：document.hidden 时关闭连接，恢复可见重建
 *     （后台标签页既收不到推送也无需占用连接）；
 *   - **分发过滤**：每个订阅方只收到自己订阅的 secid 数据。
 */

import type { Quote } from './types';

/** 数据回调：收到订阅集合内的报价 */
type Listener = (quotes: Quote[]) => void;

/** 单个订阅方 */
interface Sub {
  secids: Set<string>;
  listener: Listener;
  /** SSE 不可用时的回退通知（调用方应切换到 startPolling） */
  onFallback?: () => void;
}

/** 连接从未成功建立时的失败阈值（EventSource 自动重连很快，3 次仍不开视为端点不可用） */
const MAX_ERROR_STREAK = 3;

let es: EventSource | null = null;
let errorStreak = 0;
/** 全部存活订阅 */
const subs = new Set<Sub>();
/** visibilitychange 是否已挂监听（全局一次） */
let visibilityHooked = false;

/** 当前所有订阅的 secid 并集 */
function unionSecids(): string[] {
  const all = new Set<string>();
  for (const s of subs) for (const secid of s.secids) all.add(secid);
  return [...all];
}

function close(): void {
  if (es) {
    es.close();
    es = null;
  }
}

/** 依据当前订阅并集重建连接 */
function rebuild(): void {
  close();
  const secids = unionSecids();
  if (!secids.length || document.hidden) return;
  /**
   * 「是否成功连上过」必须按**当前这条连接**独立判断，不能跨连接共享：
   * 否则服务端重启 / 端点下线后，新连接永远连不上却因旧连接的成功记录
   * 而永不回退轮询 —— 界面数据就此停更（数据黑洞）。
   */
  let opened = false;
  es = new EventSource(`/api/stream/quotes?secids=${encodeURIComponent(secids.join(','))}`);
  es.onopen = () => {
    opened = true;
    errorStreak = 0;
  };
  es.onerror = () => {
    errorStreak += 1;
    // 连上过一次的偶发断线：EventSource 会自动重连，交给它；
    // 从未连上且连续失败 → 判定端点不可用，整体回退轮询。
    if (!opened && errorStreak >= MAX_ERROR_STREAK) fallbackAll();
  };
  es.addEventListener('quotes', (ev) => {
    try {
      const { quotes } = JSON.parse((ev as MessageEvent).data) as { quotes: Quote[] };
      const arrived = new Map(quotes.map((q) => [q.secid, q]));
      // 每个订阅方只收到自己订阅的 secid
      for (const sub of subs) {
        const mine = [...sub.secids].map((s) => arrived.get(s)).filter(Boolean);
        if (mine.length) sub.listener(mine as Quote[]);
      }
    } catch (e) {
      console.error('[quoteStream] 推送数据解析失败', e);
    }
  });
}

/** 端点不可用：关闭连接并通知所有订阅方回退轮询 */
function fallbackAll(): void {
  console.error('[quoteStream] SSE 连续失败，回退轮询');
  close();
  const list = [...subs];
  subs.clear();
  for (const sub of list) sub.onFallback?.();
}

/**
 * 订阅行情推送。
 * @param secids 订阅的标的清单（空清单不建连接）
 * @param listener 数据回调（只收到本订阅集合内的报价）
 * @param onFallback SSE 不可用时的回退通知（触发后本订阅已被移除，应改用 startPolling）
 * @returns stop() 注销函数 —— 直接作为页面 cleanup 返回
 */
export function subscribeQuotes(
  secids: string[],
  listener: Listener,
  onFallback?: () => void,
): () => void {
  if (!secids.length) return () => {};
  subs.add({ secids: new Set(secids), listener, onFallback });
  hookVisibility();
  rebuild();
  return () => {
    for (const s of subs) {
      if (s.listener === listener) {
        subs.delete(s);
        break;
      }
    }
    // 还有存活订阅就收敛重建，没有则彻底关闭
    if (subs.size) rebuild();
    else close();
  };
}

/** 挂载 visibilitychange（模块级一次）：隐藏关连接、恢复重建 */
function hookVisibility(): void {
  if (visibilityHooked) return;
  visibilityHooked = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) close();
    else if (subs.size) rebuild();
  });
}
