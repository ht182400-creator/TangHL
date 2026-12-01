/**
 * 统一轮询管理器
 * ------------------------------------------------------------------
 * 之前 7 个页面（home/quotes/watchlist/alerts/rhythm/dragon/capital/stats）
 * 各自手写 `setInterval(() => void load(), N)`，存在三个共性隐患：
 *   1. 回调异常会静默中断后续轮询（interval 还在跑，但 load 的前置状态可能已坏）；
 *   2. 慢接口堆积：load 耗时 > 间隔时，异步回调叠罗汉；
 *   3. 浏览器窗口切走（最小化/切应用）后仍在无意义空转。
 *
 * 这里收敛为唯一入口 `startPolling()`，在手写版语义之上增强：
 *   - **异常隔离**：每轮回调 try-catch，连续失败达到阈值自动停表并告警（防长期空转）；
 *   - **防重入**：上一轮未完成（接口 hang 住）时跳过本轮，绝不叠罗汉；
 *   - **页面隐藏暂停**：document.hidden 时停表，恢复可见立即补偿刷新一次再续表；
 *   - **统一注销**：返回 stop()，与页面 render 的 cleanup 返回值模式无缝衔接。
 *
 * 注意：布局页回放、RRG 播放这类**动画驱动器**不属于数据轮询，仍各自持有
 * interval（高频步进 + 需要与播放状态机紧耦合），不纳入本管理器。
 */

/** 轮询条目 */
interface PollerEntry {
  /** 轮询回调（允许同步或异步） */
  fn: () => void | Promise<void>;
  /** 轮询间隔（毫秒） */
  intervalMs: number;
  /** 标识（用于日志定位是哪个页面的轮询） */
  label: string;
  /** setInterval 句柄；页面隐藏（document.hidden）时为 null */
  timer: number | null;
  /** 上一轮回调尚未完成 —— 本轮跳过，防慢接口堆积 */
  busy: boolean;
  /** 连续失败计数（成功清零；达到 _MAX_CONSECUTIVE_ERRORS 自动停表） */
  consecutiveErrors: number;
}

/** 所有存活轮询（页面 cleanup 时移除） */
const entries = new Set<PollerEntry>();

/** 连续失败自动停表阈值：接口长期挂掉时停止空转，页面重新渲染时会重开 */
const MAX_CONSECUTIVE_ERRORS = 5;

/** 轮询间隔下限（毫秒）：防止误用高频轮询打爆上游（行情 API 缓存最低也有 5s） */
const MIN_INTERVAL_MS = 5_000;

/** 标记 visibilitychange 是否已挂监听（全局只挂一次） */
let visibilityHooked = false;

/**
 * 启动一个受管轮询。
 * @param fn 轮询回调（同步/异步均可；内部应自带数据缓存与失败回落）
 * @param intervalMs 轮询间隔（毫秒），低于下限会被抬到下限并告警
 * @param label 标识，如 'home' / 'watchlist'，用于日志定位
 * @returns stop() 注销函数 —— 直接作为页面 render 的 cleanup 返回即可
 */
export function startPolling(
  fn: () => void | Promise<void>,
  intervalMs: number,
  label = 'poll',
): () => void {
  let effective = Math.max(MIN_INTERVAL_MS, intervalMs);
  if (effective !== intervalMs) {
    console.error(`[polling] ${label} 间隔 ${intervalMs}ms 低于下限，已抬到 ${MIN_INTERVAL_MS}ms`);
  }
  const entry: PollerEntry = {
    fn,
    intervalMs: effective,
    label,
    timer: null,
    busy: false,
    consecutiveErrors: 0,
  };
  entries.add(entry);
  hookVisibility();
  // 浏览器当前处于后台（如页面加载后被切走）：先不启动 timer，等恢复可见再跑
  if (!document.hidden) entry.timer = window.setInterval(() => void tick(entry), effective);
  return () => stop(entry);
}

/** 执行一轮：异常隔离 + 防重入 + 连续失败熔断 */
async function tick(entry: PollerEntry): Promise<void> {
  // 上一轮还没回来（接口 hang / 网络极慢）：跳过本轮，绝不叠罗汉
  if (entry.busy) return;
  entry.busy = true;
  try {
    await entry.fn();
    entry.consecutiveErrors = 0;
  } catch (e) {
    entry.consecutiveErrors += 1;
    console.error(`[polling] ${entry.label} 第 ${entry.consecutiveErrors} 轮刷新失败`, e);
    if (entry.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
      console.error(`[polling] ${entry.label} 连续 ${entry.consecutiveErrors} 轮失败，自动停止轮询`);
      stop(entry);
    }
  } finally {
    entry.busy = false;
  }
}

/** 停止并移除一个轮询条目 */
function stop(entry: PollerEntry): void {
  if (entry.timer !== null) {
    window.clearInterval(entry.timer);
    entry.timer = null;
  }
  entries.delete(entry);
}

/**
 * 挂载 visibilitychange 监听（模块级单次）：
 * - 页面隐藏：全部停表（interval 对后台标签页本就被浏览器节流，显式停掉更干净）；
 * - 恢复可见：先立即补偿刷新一轮（后台期间行情早已过期），再重启各自 interval。
 */
function hookVisibility(): void {
  if (visibilityHooked) return;
  visibilityHooked = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      for (const entry of entries) {
        if (entry.timer !== null) {
          window.clearInterval(entry.timer);
          entry.timer = null;
        }
      }
      return;
    }
    for (const entry of entries) {
      // 恢复可见：先补偿刷新（不等 interval 到点），失败也不影响重启轮询
      void tick(entry);
      if (entry.timer === null) {
        entry.timer = window.setInterval(() => void tick(entry), entry.intervalMs);
      }
    }
  });
}
