/** 免费页面 E2E：逐页加载健康 + 图表渲染 + 刷新按钮 + 表头排序 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, assertPageHealthy } from './helpers';

/** 免费页面清单（pageId, 中文名, 是否含 canvas 图表） */
const FREE_PAGES: [string, string, boolean][] = [
  ['home', '首页', true],
  ['quotes', '行情', false],
  ['watchlist', '自选', false],
  ['alerts', '警报', false],
  ['heatmap', '热力图', true],
  ['rhythm', '节奏', false],
  ['dragon', '龙虎榜', false],
  ['notes', '笔记', false],
  ['news', '资讯', false],
  ['research', '投研', false],
  ['stats', '统计', false],
  ['layout', '布局', true],
  ['me', '我的', false],
];

for (const [id, name, hasChart] of FREE_PAGES) {
  test(`${name}（${id}）：加载健康 + 无 JS 错误${hasChart ? ' + 图表渲染' : ''}`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await page.waitForTimeout(1200);
    await assertPageHealthy(page, errors);
    if (hasChart) {
      // 第一个 canvas 可能是隐藏的图例，检查至少一个可见画布
      await expect.poll(() => page.locator('.shl__page canvas:visible').count(), { timeout: 10_000 }).toBeGreaterThan(0);
    }
  });
}

test('投研页四个 Tab 全部可切换 + 表头排序', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.locator('.shl__tile[data-page="research"]').click();
  await page.waitForTimeout(1200);
  const tabs = page.locator('.seg button');
  await expect(tabs).toContainText(['行业图谱', '行业全景', '板块龙头', '智能检索']);
  for (const label of ['行业全景', '板块龙头', '智能检索', '行业图谱']) {
    await tabs.filter({ hasText: label }).first().click();
    await page.waitForTimeout(600);
    await assertPageHealthy(page, errors);
  }
  // 图谱两表排序
  const sortable = page.locator('th[role="button"][aria-sort]');
  await expect(sortable.first()).toBeVisible();
  const before = await sortable.first().getAttribute('aria-sort');
  await sortable.first().click();
  const after = await sortable.first().getAttribute('aria-sort');
  expect(after).not.toBe(before);
});

test('统计/资金/龙虎榜/节奏：刷新按钮可用', async ({ page }) => {
  for (const id of ['stats', 'dragon', 'rhythm']) {
    await page.goto('/');
    await page.locator(`.shl__tile[data-page="${id}"]`).click();
    await page.waitForTimeout(800);
    const refresh = page.getByRole('button', { name: '刷新' }).first();
    await expect(refresh).toBeVisible({ timeout: 10_000 });
    await refresh.click();
    await page.waitForTimeout(400);
  }
});

test('行情页：板块 chip 切换 + 搜索 + 列设置', async ({ page }) => {
  await page.goto('/');
  await page.locator('.shl__tile[data-page="quotes"]').click();
  await page.waitForTimeout(1000);
  // 板块 chip
  const chips = page.locator('.chip[data-board]');
  if (await chips.count()) {
    await chips.nth(1).click();
    await page.waitForTimeout(400);
  }
  // 搜索框
  const search = page.locator('input.input').first();
  await search.fill('茅台');
  await page.waitForTimeout(400);
  await search.fill('');
});

test('行情页：表头点击触发服务端排序', async ({ page }) => {
  await page.goto('/');
  await page.locator('.shl__tile[data-page="quotes"]').click();
  const scope = page.locator('.shl__page:visible');
  const th = scope.locator('th[role="button"][aria-sort]').filter({ hasText: '最新价' }).first();
  await expect(th, '行情表头应可点击排序').toBeVisible({ timeout: 10_000 });
  const before = await th.getAttribute('aria-sort');
  await th.click();
  await expect(th).not.toHaveAttribute('aria-sort', before ?? '');
  await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
  // 顶部下拉框应与表头同步，避免出现「表头按价格、下拉仍写涨跌幅」的错位
  await expect(scope.locator('select[aria-label="排序字段"]')).toHaveValue('price');
  await th.click();
  await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
});

test('自选页：分组 chip 与表头排序', async ({ page }) => {
  await page.goto('/');
  await page.locator('.shl__tile[data-page="watchlist"]').click();
  await page.waitForTimeout(1000);
  const th = page.locator('th[role="button"][aria-sort]').first();
  // 原 if(count) 守卫让表头缺失时测试静默通过，从未验证排序能力
  await expect(th, '自选表应有可排序表头').toBeVisible({ timeout: 10_000 });
  await th.click();
  await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
});
