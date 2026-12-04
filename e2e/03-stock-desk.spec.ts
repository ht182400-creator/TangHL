/** 个股详情 + 分时交易台 E2E：Tab、K线、副图、右键菜单、弹窗、图表 */
import { test, expect, Page } from '@playwright/test';
import { loginPro, collectErrors, assertPageHealthy } from './helpers';

async function openStock(page: Page, code = '000001'): Promise<void> {
  await loginPro(page);
  const input = page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]');
  await input.fill(code);
  await expect(page.locator('.shl__searchpop button.shl__searchrow').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
}

/**
 * 打开分时交易台并等待数据渲染（五档出现即 data 已加载）。
 * 五档来自上游实时行情，偶发返回空盘口；统一在助手里 mock 固定数据，
 * 让「布局/交互」用例不受上游波动影响（真实数据口径由契约层覆盖）。
 */
async function openDesk(page: Page): Promise<void> {
  await page.route('**/api/deepthink/quote_detail**', (route) => route.fulfill({ json: {
    code: '000001',
    quote: {
      code: '000001', name: '测试标的', price: 10, pre_close: 9.9, source: 'mock',
      order_book: {
        bids: Array.from({ length: 5 }, (_, i) => ({ price: 10 - i * 0.01, vol: 100 + i * 10 })),
        asks: Array.from({ length: 5 }, (_, i) => ({ price: 10.01 + i * 0.01, vol: 100 + i * 10 })),
      },
    },
    // 导出 CSV 依赖分钟数据；空数组会让导出逻辑直接 return，download 事件永不触发
    minute: [
      { t: '2026-12-04 09:30', price: 10, volume: 100, amount: 1000 },
      { t: '2026-12-04 09:31', price: 10.01, volume: 200, amount: 2002 },
    ],
    fund: [],
  } }));
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  await expect(
    page.locator('.td-kv').filter({ has: page.locator('.td-k', { hasText: /^买1$/ }) }),
  ).toBeVisible({ timeout: 30_000 });
}

/** 在交易台内触发右键菜单，并等待菜单可见 */
async function openContextMenu(page: Page): Promise<void> {
  const box = await page.locator('.td-desk').boundingBox();
  if (!box) throw new Error('td-desk 无 boundingBox');
  await page.mouse.click(box.x + 120, box.y + 120, { button: 'right' });
  await expect(page.locator('.td-ctx-menu')).toBeVisible({ timeout: 5_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('个股详情：K线详情 Tab 健康 + 图表 + 周期/复权/样式下拉', async ({ page }) => {
  const errors = collectErrors(page);
  await openStock(page);
  await assertPageHealthy(page, errors);
  await expect(page.locator('.stock__chart canvas')).toBeVisible({ timeout: 15_000 });
  for (const label of ['K 线周期', '复权方式', 'K 线样式']) {
    const sel = page.locator(`select[aria-label="${label}"]`);
    await expect(sel).toHaveCount(1);
  }
});

test('个股详情 → 分时交易台：三栏布局 + 主图 + 副图 + 五档', async ({ page }) => {
  const errors = collectErrors(page);
  await openStock(page);
  await openDesk(page);
  await expect(page.locator('.td-desk svg').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.td-sub').first()).toBeVisible();
  // 五档 10 行
  const levels = page.locator('.td-kv').filter({ has: page.locator('.td-k', { hasText: /^(买|卖)[1-5]$/ }) });
  await expect(levels).toHaveCount(10, { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('交易台：副图配置弹窗 — 打开/选择/应用', async ({ page }) => {
  await openStock(page);
  await openDesk(page);
  const cfgBtn = page.locator('.td-toolbar button[title="配置副图（最多 5 个）"]');
  await expect(cfgBtn).toHaveCount(1);
  await cfgBtn.click();
  await expect(page.locator('.modal-mask')).toBeVisible();
  await expect(page.getByText('分钟副图配置')).toBeVisible();
  await page.getByRole('button', { name: '应用' }).click();
  await expect(page.locator('.modal-mask')).toBeHidden();
});

test('交易台：右键菜单 5 项 + K线专属项显隐', async ({ page }) => {
  await openStock(page);
  await openDesk(page);
  await openContextMenu(page);
  const menu = page.locator('.td-ctx-menu');
  await expect(menu).toContainText('副图配置');
  await expect(menu).toContainText('资金流明细');
  await expect(menu).toContainText('导出 CSV');
  await expect(menu).toContainText('立即刷新');
  // 分时视图下 K线副图配置虽在 DOM 中但隐藏
  await expect(menu.locator('.td-ctx-item').filter({ hasText: 'K线副图配置' })).toBeHidden();
});

test('交易台：资金流明细弹窗表格', async ({ page }) => {
  await openStock(page);
  await openDesk(page);
  await openContextMenu(page);
  await page.locator('.td-ctx-item').filter({ hasText: '资金流明细' }).click();
  const title = page.getByRole('heading', { name: '分钟资金流明细' });
  await expect(title).toBeVisible({ timeout: 10_000 });
  // 数据缺失时显示空态也是合法行为，只要弹窗骨架出现
  await expect(page.getByText(/暂无资金流数据|主力净额/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(title).toBeHidden();
});

test('交易台：CSV 导出触发下载', async ({ page }) => {
  await openStock(page);
  await openDesk(page);
  await openContextMenu(page);
  const dlPromise = page.waitForEvent('download', { timeout: 10_000 });
  await page.locator('.td-ctx-item').filter({ hasText: '导出 CSV' }).click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toMatch(/^\d+_\d{4}-\d{2}-\d{2}\.csv$/);
});

test('交易台：双击分时图进内嵌 K线 + 周期切换 + 返回', async ({ page }) => {
  await openStock(page);
  await openDesk(page);
  await page.locator('.td-chart svg').first().dblclick();
  await expect(page.locator('.td-kline-view')).toBeVisible({ timeout: 20_000 });
  const periods = page.locator('.kperiod[data-p]');
  await expect.poll(() => periods.count(), { timeout: 10_000 }).toBeGreaterThanOrEqual(5);
  await periods.filter({ hasText: '周' }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '返回分时' }).click();
  await expect(page.locator('.td-kline-view')).toBeHidden();
});

test('个股详情：侧栏各卡片内容渲染（财务/股东/龙虎榜/北向/公告）', async ({ page }) => {
  await openStock(page);
  // 负向断言在元素为空时也会立刻通过，必须先等主区加载完成、再正向等侧栏出现内容
  await expect(page.locator('.shl__page')).not.toContainText('加载中…', { timeout: 35_000 });
  await expect.poll(
    async () => (await page.locator('.stock__side').textContent() ?? '').length,
    { timeout: 35_000, intervals: [500, 1000] },
  ).toBeGreaterThan(100);
  const sideText = await page.locator('.stock__side').textContent() ?? '';
  // 至少包含 2 个已知小节标题（上游失败时卡片仍渲染空态骨架）
  const hits = ['股东户数', '龙虎榜', '北向资金', '最新公告'].filter((s) => sideText.includes(s));
  expect(hits.length).toBeGreaterThanOrEqual(2);
});

test('个股详情：日K详情弹窗可打开关闭', async ({ page }) => {
  await openStock(page);
  // 双击 K 线图打开日K详情
  const chart = page.locator('.stock__chart canvas').first();
  await expect(chart).toBeVisible({ timeout: 15_000 });
  await chart.dblclick();
  const modal = page.locator('.modal__panel.daydetail');
  // 原 if(count) 守卫让「双击打开弹窗」这一核心行为在弹窗缺失时静默通过
  await expect(modal, '双击 K线应打开日K详情弹窗').toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(modal).toBeHidden();
});
