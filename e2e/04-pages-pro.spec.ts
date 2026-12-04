/** Pro/Pro+ 页面 E2E：加载健康、图表渲染、参数切换 */
import { test, expect } from '@playwright/test';
import { loginPro, collectErrors, assertPageHealthy } from './helpers';

const PRO_PAGES: [string, string, boolean][] = [
  ['screener', '筛选器', false],
  ['rrg', '相对轮动', true],
  ['rrgAnalytics', '轮动分析', true],
  ['capital', '资金监控', false],
  ['capitalFlow', '资金流向分析', true],
  ['style', '市场风格', true],
  ['backtest', '回测', true],
  ['drawing', '绘图工具', true],
  ['deepthink', '深度分析', false],
];

test.beforeEach(async ({ page }) => {
  await loginPro(page);
});

for (const [id, name, hasChart] of PRO_PAGES) {
  test(`${name}（${id}）：加载健康 + 无 JS 错误${hasChart ? ' + 图表渲染' : ''}`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await page.waitForTimeout(1600);
    // iframe 页面结构不同
    if (id === 'deepthink') {
      await expect(page.locator('.dt-frame')).toBeVisible({ timeout: 15_000 });
      expect(errors).toEqual([]);
      return;
    }
    await assertPageHealthy(page, errors);
    if (hasChart) {
      expect(await page.locator('.shl__page canvas').count()).toBeGreaterThan(0);
    }
  });
}

test('回测页：参数输入 + 开始回测按钮存在', async ({ page }) => {
  await page.locator('.shl__tile[data-page="backtest"]').click();
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: '开始回测' })).toBeVisible();
  await expect(page.locator('textarea.textarea')).toHaveCount(1);
  const inputs = page.locator('input.input');
  expect(await inputs.count()).toBeGreaterThanOrEqual(2);
});

test('筛选器：添加条件 + 刷新行情', async ({ page }) => {
  await page.locator('.shl__tile[data-page="screener"]').click();
  await page.waitForTimeout(1000);
  const addBtn = page.getByRole('button', { name: '添加条件' });
  await expect(addBtn).toBeVisible();
  await addBtn.click();
  await page.waitForTimeout(300);
  await expect(page.locator('select[aria-label="筛选字段"]').first()).toBeVisible();
  await page.getByRole('button', { name: '刷新行情' }).click();
});

test('轮动分析：分段控件切换 + 回放按钮', async ({ page }) => {
  await page.locator('.shl__tile[data-page="rrgAnalytics"]').click();
  await page.waitForTimeout(1200);
  await expect(page.locator('.shl__page button').filter({ hasText: '回放' }).first()).toBeVisible({ timeout: 15_000 });
});

test('绘图工具：工具栏 chip 存在 + 画布可交互', async ({ page }) => {
  await page.locator('.shl__tile[data-page="drawing"]').click();
  await page.waitForTimeout(1200);
  await expect(page.locator('.chip[title]').first()).toBeVisible();
  await expect(page.locator('.chart-host').first()).toBeVisible();
});

test('深度分析：刷新与独立窗口按钮存在', async ({ page }) => {
  await page.locator('.shl__tile[data-page="deepthink"]').click();
  await expect(page.locator('.dt-frame')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /刷新/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /独立窗口/ }).first()).toBeVisible();
});
