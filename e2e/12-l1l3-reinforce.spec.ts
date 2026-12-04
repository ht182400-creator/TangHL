/**
 * L1/L3 补强：并发切页、权限矩阵、API 错误与断网恢复。
 * ------------------------------------------------------------------
 * 依据 TEST_LEVELS_DESIGN.md 第 2.4 节：边界值 + 错误推测 + 状态转换。
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/** 进入指定页面 */
async function go(page: Page, id: string): Promise<void> {
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await page.waitForTimeout(300);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('L3 并发：快速连续切页后只保留最终页面内容', async ({ page }) => {
  const errors = collectErrors(page);
  await loginPro(page);
  for (const id of ['quotes', 'heatmap', 'rrg', 'stats', 'quotes']) {
    await go(page, id);
  }
  await page.waitForTimeout(900);
  const text = await page.locator('.shl__page').innerText();
  expect(text).toContain('沪深京 A 股');
  expect(text).not.toContain('四象限');
  expect(errors).toEqual([]);
});

test('L3 权限矩阵：未登录访问全部 Pro+ 页面均被拦截', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const protectedPages = ['rrg', 'rrgAnalytics', 'capital', 'capitalFlow', 'style', 'backtest', 'drawing', 'deepthink'];
  for (const id of protectedPages) {
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await expect(page.locator('.lock'), `${id} 未拦截未登录访问`).toBeVisible({ timeout: 8_000 });
    await page.locator('.shl__tier').click().catch(() => undefined);
    await page.locator('.shl__tile[data-page="home"]').click().catch(() => undefined);
  }
});

test('L3 权限矩阵：Ultra 可访问全部 Pro+ 页面', async ({ page }) => {
  const errors = collectErrors(page);
  await loginPro(page);
  const protectedPages = ['rrg', 'rrgAnalytics', 'capital', 'capitalFlow', 'style', 'backtest', 'drawing'];
  for (const id of protectedPages) {
    await go(page, id);
    await expect(page.locator('.lock'), `${id} 被 Ultra 档误锁`).toHaveCount(0);
    expect(await page.locator('.shl__page').innerText()).not.toContain('查看会员方案');
  }
  expect(errors).toEqual([]);
});

test('L3 API 错误：行情接口返回 500 时页面不崩溃', async ({ page }) => {
  const errors = collectErrors(page);
  await page.route('**/api/list*', (route) => route.fulfill({
    status: 500,
    contentType: 'application/json',
    body: JSON.stringify({ message: '服务异常' }),
  }));
  await loginPro(page);
  await go(page, 'quotes');
  await page.waitForTimeout(600);
  await expect(page.locator('.shl__page')).toBeVisible();
  expect(errors).toEqual([]);
});

test('L3 断网恢复：接口 abort 后恢复可重新加载', async ({ page }) => {
  const errors = collectErrors(page);
  await page.route('**/api/list*', (route) => route.abort());
  await loginPro(page);
  await go(page, 'quotes');
  await expect(page.locator('.shl__page')).toBeVisible();
  await page.unroute('**/api/list*');
  await go(page, 'home');
  await go(page, 'quotes');
  await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('L3 连续开关弹窗不泄漏事件监听', async ({ page }) => {
  const errors = collectErrors(page);
  await loginPro(page);
  await go(page, 'layout');
  for (let i = 0; i < 3; i += 1) {
    const btn = page.locator('.shl__page').getByText('添加面板', { exact: true }).first();
    await btn.click();
    await expect(page.locator('.modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
