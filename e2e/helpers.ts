/** E2E 公共辅助：登录态注入、页面导航、通用断言 */
import { Page, expect } from '@playwright/test';

/** Pro 测试账号（项目内置的演示账号） */
export const TEST_PHONE = '13800000002';
export const TEST_CODE = '8888';

/**
 * 通过 UI 登录 Pro 账号。
 * 不用直接写 localStorage —— 要走真实登录链路才能验证前后端契约。
 */
export async function loginPro(page: Page): Promise<void> {
  await page.goto('/');
  // 顶栏档位徽标 → 我的页面（含登录框）。
  // IMP-005：原为 if (await tier.count()) 守卫，徽标缺失时会静默跳过登录，
  // 后续断言可能在未登录页面上巧合通过（假绿）。改为 Web-first 断言驱动。
  const tier = page.locator('.shl__tier');
  await expect(tier).toBeVisible({ timeout: 10_000 });
  await tier.click();
  await expect(page.locator('input[placeholder="请输入手机号"]')).toBeVisible({ timeout: 10_000 });
  await page.locator('input[placeholder="请输入手机号"]').fill(TEST_PHONE);
  const codeBtn = page.getByRole('button', { name: '获取验证码' });
  await expect(codeBtn).toBeVisible({ timeout: 10_000 });
  await codeBtn.click();
  await page.locator('input[placeholder="验证码"]').fill(TEST_CODE);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.locator('.shl__tier')).toContainText(/Pro|Ultra/i, { timeout: 10_000 });
  // 切到 Ultra：rrg/capital/style 等页面需要 Pro+，Pro 档会被锁。
  // 独立 context 下登录后档位不会预置为 Ultra，故 chip 必须存在；改为断言。
  const ultra = page.locator('.chip[title^="切换到 "]').filter({ hasText: /Ultra/i }).first();
  await expect(ultra).toBeVisible({ timeout: 10_000 });
  await ultra.click();
  await expect(page.locator('.shl__tier')).toContainText(/Ultra/i, { timeout: 10_000 });
  // store.scheduleSave 有 300ms 防抖：DOM 显示 Ultra 时 token 可能还没落盘。
  // 新标签页靠 localStorage 的 token + bootstrap 恢复档位，必须等持久化完成再返回，
  // 否则跨标签用例会读到未登录态（免费）——这是 R09-B 偶发失败的根因。
  await expect.poll(
    () => page.evaluate(() => Boolean(localStorage.getItem('tanghulu.state.v1.token'))),
    { timeout: 5_000, message: '登录态 token 未写入 localStorage' },
  ).toBe(true);
}

/** 通过左轨磁贴进入页面；若被锁则断言锁页提示 */
export async function gotoPage(page: Page, pageId: string, locked = false): Promise<void> {
  const tile = page.locator(`.shl__tile[data-page="${pageId}"]`);
  await expect(tile).toHaveCount(1, { timeout: 10_000 });
  await tile.click();
  if (locked) {
    await expect(page.locator('.lock')).toBeVisible({ timeout: 10_000 });
  } else {
    await expect(page.locator('.shl__page .page')).toBeVisible({ timeout: 10_000 });
  }
}

/**
 * 通用页面健康检查：
 * - 无「加载失败」「熔断」「aborted」提示
 * - 至少渲染出内容（非纯空白）
 * - 无 JS 运行时错误
 */
export async function assertPageHealthy(page: Page, errors: string[]): Promise<void> {
  await page.waitForTimeout(600);
  // flush 页面（rrg/layout/stock）没有 .page 包裹，用 .shl__page 作为统一容器
  const text = await page.locator('.shl__page').innerText().catch(() => '');
  expect(text.length).toBeGreaterThan(10);
  expect(text).not.toMatch(/加载失败|熔断中|This operation was aborted/);
  expect(errors.filter((e) => !/favicon|ERR_CONNECTION/.test(e))).toEqual([]);
}

/** 收集页面 JS 错误 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
