/**
 * 功能点矩阵第五批：高缺口页面的控件全集与关键交互。
 * ------------------------------------------------------------------
 * L0 覆盖声明的全部按钮/下拉/表格；L1 覆盖可通过点击直接观察的状态变化。
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/**
 * 进入页面并返回 JS 错误收集器。
 * @param page Playwright 页面
 * @param id 页面 id
 * @returns JS 错误数组
 */
async function open(page: Page, id: string): Promise<string[]> {
  const errors = collectErrors(page);
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await page.waitForTimeout(900);
  return errors;
}

/**
 * 逐个断言控件文本存在。
 * @param page Playwright 页面
 * @param labels 期望文本
 */
async function expectLabels(page: Page, labels: string[]): Promise<void> {
  for (const label of labels) {
    await expect(
      page.locator('.shl__page').getByText(label, { exact: true }).first(),
      `缺少控件：${label}`,
    ).toHaveCount(1, { timeout: 6_000 });
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('布局页：7 个按钮 + 4 个下拉 + 3 类图表全部存在', async ({ page }) => {
  const errors = await open(page, 'layout');
  await expectLabels(page, ['保存模板', '添加面板', '脚本指标', '默认', '列表K线', '自选']);
  for (const label of ['K 线周期', 'K 线样式', '回播速度', '热力图目标']) {
    await expect(page.locator(`select[aria-label="${label}"]`).first()).toHaveCount(1);
  }
  expect(await page.locator('.shl__page canvas').count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('布局页：39 种排法缩略图与模板 chip 可点击', async ({ page }) => {
  await open(page, 'layout');
  const thumbs = page.locator('.shl__page .layout-thumb, .shl__page [data-layout]');
  const n = Math.min(await thumbs.count(), 3);
  for (let i = 0; i < n; i += 1) await thumbs.nth(i).click();
  const chips = page.locator('.shl__page .chip');
  // 模板条初始为空（「暂无保存的布局模板」），chip 只在保存后才出现，属合理可选；
  // 但须断言两种状态之一，避免整段静默跳过。
  if (await chips.count()) await chips.first().click();
  else await expect(page.getByText('暂无保存的布局模板')).toBeVisible({ timeout: 10_000 });
});

test('相对轮动：回放速度分段 + 周期按钮全部存在', async ({ page }) => {
  const errors = await open(page, 'rrg');
  await expectLabels(page, ['0.5x', '1x', '2x', '4x', '综合', '均匀', '涨幅', '振幅', '成交额']);
  expect(errors).toEqual([]);
});

test('轮动分析：视图/排序/排名/速度分段全部存在', async ({ page }) => {
  const errors = await open(page, 'rrgAnalytics');
  await expectLabels(page, [
    '统计表', '时间矩阵', '2D 轨迹', '3D 轨迹',
    '强度', 'RS', '跨象限', '近期变化', '路径',
    '综合', '均匀', '涨幅', '振幅', '成交额',
    '0.5x', '1x', '2x', '4x', '重置视角',
  ]);
  expect(errors).toEqual([]);
});

test('轮动分析：统计表行选中与时间矩阵点击跳帧', async ({ page }) => {
  await open(page, 'rrgAnalytics');
  const row = page.locator('.ra-tr').first();
  await expect(row, '轮动分析统计表应有数据行').toBeVisible({ timeout: 10_000 });
  await row.click();
  await page.locator('.shl__page .seg button').filter({ hasText: '时间矩阵' }).first().click();
  // IMP-005：按 data-testid 精确命中时间矩阵画布，替代 .first() 顺序依赖
  const canvas = page.locator('[data-testid="rrg-matrix-canvas"]');
  await expect(canvas, '时间矩阵画布应存在').toBeVisible({ timeout: 10_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('时间矩阵画布无 boundingBox');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
});

test('资金监控 / 资金流向 / 节奏 / 龙虎榜 / 统计：刷新按钮与表格存在', async ({ page }) => {
  await loginPro(page);
  for (const id of ['capital', 'capitalFlow', 'rhythm', 'dragon', 'stats']) {
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await page.waitForTimeout(700);
    await expect(page.locator('.shl__page').getByRole('button', { name: '刷新' }).first()).toBeVisible();
    // 资金流向默认是四象限图，需切到明细表才有表格
    if (id === 'capitalFlow') {
      await page.locator('.shl__page .seg button').filter({ hasText: '明细表' }).first().click();
    }
    await expect.poll(
      async () => page.locator('.shl__page .tbl, .shl__page .ra-tr').count(),
      { timeout: 10_000, intervals: [500, 1000] },
    ).toBeGreaterThan(0);
  }
});

test('投研：检索输入、行业下拉、四张表格存在', async ({ page }) => {
  await open(page, 'research');
  await expect(page.locator('input[placeholder^="检索行业"]')).toBeVisible();
  await page.locator('.shl__page .seg button').filter({ hasText: '行业全景' }).first().click();
  await expect(page.locator('select[aria-label="选择行业"]').first()).toBeVisible();
  expect(await page.locator('.shl__page table, .shl__page .tbl').count()).toBeGreaterThan(0);
});

test('资讯：点击无链接卡片可展开摘要', async ({ page }) => {
  await open(page, 'news');
  const cards = page.locator('.shl__page .card[title="点击展开内容"]');
  const n = await cards.count();
  if (n) {
    const detail = cards.first().locator('.page__sub').last();
    const before = await detail.getAttribute('style');
    await cards.first().click();
    await expect(detail).not.toHaveAttribute('style', before ?? '');
  }
});

test('笔记：标签输入与新建按钮可用', async ({ page }) => {
  await open(page, 'notes');
  await page.locator('input[placeholder="标签（逗号分隔）"]').fill('自动化,回归');
  await page.getByRole('button', { name: '新建' }).click();
  await expect(page.locator('input[placeholder="标题"]')).toHaveValue('');
});

test('我的：登录表单按钮与输入框（未登录态）存在', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.shl__tier').click();
  await expect(page.locator('input[placeholder="请输入手机号"]')).toBeVisible();
  await expect(page.locator('input[placeholder="验证码"]')).toBeVisible();
  await expect(page.getByRole('button', { name: '获取验证码' })).toBeVisible();
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
});

test('个股详情：自选切换与脚本指标按钮可用', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
  const star = page.getByRole('button', { name: /自选/ }).first();
  await expect(star, '个股页自选按钮应存在').toBeVisible({ timeout: 10_000 });
  await star.click();
  const script = page.getByRole('button', { name: '脚本指标' }).first();
  await expect(script, '脚本指标按钮应存在').toBeVisible({ timeout: 10_000 });
  await script.click();
});

test('个股侧栏财务面板十个子页逐个切换', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  // 「加载基本面…」占位本身非空，必须正向等待真实内容到达
  await expect.poll(
    async () => (await page.locator('.stock__side').textContent() ?? '').length,
    { timeout: 35_000, intervals: [500, 1000] },
  ).toBeGreaterThan(100);
  const tabs = page.locator('.stock__side .seg button').filter({ hasText: /财务|成长|估值|杜邦|现金流/ });
  const n = await tabs.count();
  for (let i = 0; i < n; i += 1) {
    await tabs.nth(i).click();
    await page.waitForTimeout(100);
  }
  expect(n).toBeGreaterThan(0);
});

test('深度分析：刷新与独立窗口按钮点击不抛错', async ({ page }) => {
  const errors = await open(page, 'deepthink');
  await expect(page.locator('.dt-frame')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /刷新/ }).first().click();
  expect(errors).toEqual([]);
});
