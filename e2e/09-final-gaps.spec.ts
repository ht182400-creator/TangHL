/**
 * 功能点矩阵第七批：轮询（时钟快进）、分页、K线键盘、公告弹窗等收尾交互。
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/**
 * 登录并进入页面（可选在安装时钟后调用）。
 * @param page Playwright 页面
 * @param id 页面 id
 */
async function open(page: Page, id: string): Promise<void> {
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await page.waitForTimeout(700);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

/**
 * 验证页面轮询定时器已注册（IMP-005 改造）。
 * ------------------------------------------------------------------
 * 原实现在 open() 之后才 clock.install()，此时 startPolling 的 setInterval
 * 早已创建，虚拟快进根本触发不到；只断言 .shl__page 可见（轮询前后都可见），
 * 是典型假绿。改为 addInitScript hook window.setInterval —— 它在每次文档
 * 加载前注入，能捕获页面渲染时注册的轮询间隔，断言确定性强且不依赖时钟实现。
 * @param page Playwright 页面
 * @param id 页面 id
 * @param expectedMs 该页面预期间的轮询间隔
 */
async function checkPolling(page: Page, id: string, expectedMs: number): Promise<void> {
  // 必须在 loginPro 的 goto 之前注入，才能捕获后续页面渲染时的 setInterval
  await page.addInitScript(() => {
    const w = window as unknown as { __pollIntervals?: number[] };
    w.__pollIntervals = [];
    const original = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      w.__pollIntervals?.push(Number(timeout) || 0);
      return original(handler, timeout, ...args);
    }) as typeof window.setInterval;
  });
  await open(page, id);
  // startPolling 在 document.hidden 时故意不注册定时器（页面隐藏暂停）。
  // headless 下先 bringToFront 并派发 visibilitychange 让轮询按真实可见路径注册，
  // 避免只断言「页面可见」的假绿。
  await page.bringToFront();
  const hidden = await page.evaluate(() => document.hidden);
  if (hidden) {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }
  const intervals = await page.evaluate(() => (window as unknown as { __pollIntervals?: number[] }).__pollIntervals ?? []);
  expect(intervals, `${id} 页面应注册 ${expectedMs}ms 轮询定时器`).toContain(expectedMs);
}

test('资金监控 60s 轮询已注册', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'capital', 60_000);
  expect(errors).toEqual([]);
});

test('龙虎榜 120s 轮询已注册', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'dragon', 120_000);
  expect(errors).toEqual([]);
});

test('统计页 90s 轮询已注册', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'stats', 90_000);
  expect(errors).toEqual([]);
});

test('节奏页 60s 轮询已注册', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'rhythm', 60_000);
  expect(errors).toEqual([]);
});

test('警报页 30s 轮询已注册', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'alerts', 30_000);
  expect(errors).toEqual([]);
});

test('资金流向 60s 轮询与分段切换', async ({ page }) => {
  const errors = collectErrors(page);
  await checkPolling(page, 'capitalFlow', 60_000);
  await page.locator('.shl__page .seg button').filter({ hasText: '背离榜' }).first().click();
  expect(errors).toEqual([]);
});

test('行情列设置浮层点外部关闭', async ({ page }) => {
  await open(page, 'quotes');
  await page.getByRole('button', { name: '列设置' }).first().click();
  await expect(page.locator('.colpop')).toBeVisible();
  await page.locator('.page__title').first().click();
  await expect(page.locator('.colpop')).toBeHidden();
});

test('行情表翻页按钮可用', async ({ page }) => {
  await open(page, 'quotes');
  const next = page.getByRole('button', { name: '下一页' }).first();
  // 只有一页时下一页按钮理应不存在；保留可选判断但断言表格存在，避免空跑
  if (await next.count()) {
    await next.click();
    const prev = page.getByRole('button', { name: '上一页' }).first();
    await expect(prev, '翻页后上一页按钮应出现').toBeVisible({ timeout: 10_000 });
    await prev.click();
  } else {
    await expect(page.locator('.shl__page table').first()).toBeVisible({ timeout: 10_000 });
  }
});

test('布局页：窗格选中与双击换组件弹窗', async ({ page }) => {
  await open(page, 'layout');
  const host = page.locator('.shl__page .chart-host').first();
  await expect(host, '布局页应有图表窗格').toBeVisible({ timeout: 10_000 });
  await host.click({ timeout: 5_000 });
  await host.dblclick({ timeout: 5_000 });
  // 双击是否弹窗取决于窗格内容；若弹窗出现则必须能 Escape 关闭
  const modal = page.locator('.modal');
  if (await modal.count()) {
    await expect(modal).toBeVisible({ timeout: 5_000 });
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  }
});

test('交易台内嵌 K线：右键副图配置与方向键平移', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  await page.locator('.td-chart svg').first().dblclick();
  await expect(page.locator('.td-kline-view')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  // IMP-005：按 data-testid 精确命中 K线画布；原 if(count) 守卫使右键验证可能整段落空
  const chart = page.locator('[data-testid="td-kline-canvas"]');
  await expect(chart, '内嵌K线画布应存在').toBeVisible({ timeout: 10_000 });
  const box = await chart.boundingBox();
  if (!box) throw new Error('K线画布无 boundingBox');
  await page.mouse.click(box.x + 40, box.y + 40, { button: 'right' });
});

test('我的：K线样式下拉与立即同步', async ({ page }) => {
  await open(page, 'me');
  const sel = page.locator('select[aria-label="K 线样式"]').first();
  await expect(sel, 'K线样式下拉应存在').toBeVisible({ timeout: 10_000 });
  // IMP-005：按可见文本选值，避免 option 顺序调整后选到错误样式
  const labels = await sel.locator('option').evaluateAll((o: HTMLOptionElement[]) => o.map((x) => x.textContent?.trim() || ''));
  await expect(labels.length, 'K线样式应至少 2 个选项').toBeGreaterThan(1);
  const current = await sel.locator('option:checked').textContent();
  const other = labels.find((t) => t && t !== current?.trim());
  if (!other) throw new Error('未找到可切换的 K线样式');
  await sel.selectOption({ label: other });
  await page.getByRole('button', { name: '立即同步' }).click();
});

test('绘图：文字工具 prompt 输入不抛错', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page, 'drawing');
  page.once('dialog', (dlg) => dlg.accept('测试文字'));
  const text = page.locator('.shl__page .chip').filter({ hasText: '文字' }).first();
  await expect(text, '绘图页文字工具 chip 应存在').toBeVisible({ timeout: 10_000 });
  await text.click();
  // IMP-005：文字工具交互挂在 overlay 层，按 data-testid 精确命中
  const canvas = page.locator('[data-testid="drawing-overlay-canvas"]');
  await expect(canvas).toBeVisible({ timeout: 10_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('绘图画布无 boundingBox');
  await page.mouse.click(box.x + 80, box.y + 80);
  expect(errors).toEqual([]);
});

test('个股：K线十字线与双击日K详情关闭', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  const chart = page.locator('.stock__chart canvas').first();
  await expect(chart).toBeVisible({ timeout: 15_000 });
  // 直接 dblclick；先 mouse.move 会让十字线状态干扰双击事件（03 spec 已验证此写法）
  await chart.dblclick();
  const modal = page.locator('.modal__panel.daydetail');
  // 双击 K线应打开日K详情弹窗；原 if(count) 守卫会让弹窗未打开时静默通过
  await expect(modal, '双击 K线应打开日K详情弹窗').toBeVisible({ timeout: 10_000 });
  // 日K详情弹窗不响应 Escape，须点「关闭」按钮（与 03 spec 一致）
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(modal).toHaveCount(0);
});

test('资讯卡片点击展开摘要', async ({ page }) => {
  // 真实接口返回的资讯都带 url（点开原文），不覆盖「无 url 展开摘要」分支；
  // 用 mock 注入一条无 url 资讯，让该交互分支真正可测（原 if(count) 守卫从未测到）。
  await page.route('**/api/news**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      id: 'e2e-no-url', title: 'E2E 测试资讯', summary: '这是一条用于验证展开摘要的测试资讯。',
      source: 'E2E', publishedAt: new Date().toISOString(), url: '',
    }]),
  }));
  await open(page, 'news');
  // 只有无原文链接的卡片（title="点击展开内容"）点击才展开摘要；
  // 精确 title 定位，不依赖 .shl__page 作用域。原 if(count) 守卫让列表为空时静默通过。
  const card = page.locator('.card[title="点击展开内容"]').first();
  await expect(card, '资讯列表应有可展开卡片').toBeVisible({ timeout: 10_000 });
  await card.click();
  const detail = card.locator('.page__sub').last();
  await expect(detail, '点击卡片应展开完整摘要').toBeVisible({ timeout: 10_000 });
});
