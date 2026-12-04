/** 外壳 E2E：导航、搜索、快捷键、主题、登录、页签 */
import { test, expect } from '@playwright/test';
import { collectErrors, assertPageHealthy, loginPro } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // 清空登录态/主题/布局缓存，保证测试间独立
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('首页默认加载且无 JS 错误', async ({ page }) => {
  const errors = collectErrors(page);
  await expect(page.locator('.shl__page .page')).toBeVisible();
  await assertPageHealthy(page, errors);
});

test('全局搜索：输入代码 → 结果浮层 → 进入个股详情', async ({ page }) => {
  await loginPro(page);
  const errors = collectErrors(page);
  const input = page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]');
  await input.fill('000001');
  await expect(page.locator('.shl__searchpop button.shl__searchrow').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.shl__vtab').last()).toContainText('个股详情');
  expect(errors).toEqual([]);
});

test('快捷键 / 聚焦搜索框', async ({ page }) => {
  await page.keyboard.press('/');
  await expect(page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]')).toBeFocused();
});

test('Escape 关闭搜索浮层', async ({ page }) => {
  const input = page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]');
  await input.fill('000001');
  await expect(page.locator('.shl__searchpop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.shl__searchpop')).toBeHidden();
});

test('主题切换：按钮点击后 html data-theme 变化', async ({ page }) => {
  const btn = page.locator('.shl__act[title="切换主题"]');
  await expect(btn).toHaveCount(1);
  const before = await page.locator('html').getAttribute('data-theme');
  await btn.click();
  await page.waitForTimeout(300);
  const after = await page.locator('html').getAttribute('data-theme');
  expect(after).not.toBe(before);
});

test('Agent 按钮打开抽屉，Escape 关闭', async ({ page }) => {
  await page.locator('.shl__act[title="Agent 对话"]').click();
  await expect(page.locator('.drawer.is-open')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.drawer.is-open')).toHaveCount(0);
});

test('档位徽标点击进入「我的」页', async ({ page }) => {
  await page.locator('.shl__tier').click();
  await expect(page.locator('.shl__page .page')).toBeVisible();
  await expect(page.locator('.shl__vtab').last()).toContainText('我的');
});

test('左轨导航：遍历全部 23 个页面磁贴存在', async ({ page }) => {
  const ids = [
    'home', 'quotes', 'watchlist', 'alerts', 'heatmap', 'rhythm', 'dragon',
    'notes', 'news', 'research', 'stats', 'me', 'layout', 'screener',
    'rrg', 'rrgAnalytics', 'capital', 'capitalFlow', 'deepthink', 'style',
    'backtest', 'drawing',
  ];
  for (const id of ids) {
    await expect(page.locator(`.shl__tile[data-page="${id}"]`)).toHaveCount(1, { timeout: 5_000 });
  }
});

test('顶栏页签：打开多个页面后可切换与关闭', async ({ page }) => {
  for (const id of ['quotes', 'watchlist', 'stats']) {
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await page.waitForTimeout(300);
  }
  const tabs = page.locator('.shl__vtab');
  const allText = await tabs.allInnerTexts();
  expect(allText.join('|')).toContain('行情');
  expect(allText.join('|')).toContain('自选');
  expect(allText.join('|')).toContain('统计');
  const countBefore = await tabs.count();
  await tabs.filter({ hasText: '自选' }).locator('.x').click();
  await expect(tabs).toHaveCount(countBefore - 1);
});
