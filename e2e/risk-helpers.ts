/**
 * L3 风险场景可复用工具。
 * ------------------------------------------------------------------
 * 对应 roadmap/RISK_SCENARIO_PLAYBOOK.md。
 * 四个 helper 分别服务 SSE 叠加、多标签竞争、慢网重复提交、边界值显示。
 */
import { Page, BrowserContext, expect } from '@playwright/test';

/** SSE 受控事件 */
export interface SseEvent {
  ts: number;
  quotes: Array<Record<string, unknown>>;
}

/**
 * 拦截 SSE 端点并按序推送受控事件；支持在事件间插入延迟。
 * @param page Playwright 页面
 * @param events 事件列表
 * @param gapMs 事件间隔毫秒
 */
export async function mockSse(page: Page, events: SseEvent[], gapMs = 50): Promise<void> {
  await page.route('**/api/stream/quotes*', async (route) => {
    const body = [': connected\n\n'];
    for (const ev of events) {
      body.push(`event: quotes\ndata: ${JSON.stringify(ev)}\n\n`);
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      headers: { 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
      body: body.join(''),
    });
  });
  await page.waitForTimeout(gapMs);
}

/**
 * 拦截行情列表接口，返回受控 JSON（文件路径或对象）。
 * @param page Playwright 页面
 * @param data 响应体或 JSON 文件路径
 */
export async function mockList(page: Page, data: string | object): Promise<void> {
  // 字符串既可能是文件路径，也可能是已经读好的 JSON 文本（以 { 或 [ 开头）
  const isJsonText = typeof data === 'string' && /^[\s]*[\[{]/.test(data);
  const body = typeof data === 'string' && !isJsonText
    ? (await import('node:fs')).readFileSync(data, 'utf-8')
    : typeof data === 'string' ? data : JSON.stringify(data);
  await page.route('**/api/list*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body,
  }));
}

/**
 * 同一 context 新开标签页（共享 localStorage），关闭时自动清理。
 * @param context 浏览器上下文
 * @param path 相对路径
 * @returns 新页面
 */
export async function openSecondTab(context: BrowserContext, path = '/'): Promise<Page> {
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

/**
 * 读取共享状态（localStorage）中的指定键。
 * @param page Playwright 页面
 * @param key localStorage 键
 * @returns 值或空字符串
 */
export async function readSharedState(page: Page, key: string): Promise<string> {
  return page.evaluate((k) => localStorage.getItem(k) ?? '', key);
}

/**
 * 慢网模拟：延迟响应后再 fulfill。用于验证重复提交是否产生重复副作用。
 * @param page Playwright 页面
 * @param pattern 路由匹配模式
 * @param delayMs 延迟毫秒
 * @param response 响应对象
 */
export async function slowRoute(
  page: Page,
  pattern: string,
  delayMs: number,
  response: { status?: number; body?: unknown },
): Promise<void> {
  await page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({
      status: response.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(response.body ?? { ok: true }),
    });
  });
}

/**
 * 统计匹配元素行数，用于判断重复提交。
 * @param page Playwright 页面
 * @param selector 选择器
 * @returns 数量
 */
export async function countRows(page: Page, selector: string): Promise<number> {
  return page.locator(selector).count();
}

/**
 * Web-first 断言：等待行数等于期望值。
 * @param page Playwright 页面
 * @param selector 选择器
 * @param expected 期望行数
 */
export async function expectRowCount(page: Page, selector: string, expected: number): Promise<void> {
  await expect.poll(() => countRows(page, selector), { timeout: 10_000, intervals: [200, 500] })
    .toBe(expected);
}
