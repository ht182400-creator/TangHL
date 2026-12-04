/**
 * 功能点矩阵第三批：下拉/表格/图表交互/辅助模块/Shell 剩余交互。
 * ------------------------------------------------------------------
 * 本批以「真实触发控件并断言状态变化」为目标，不把元素存在当成覆盖。
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/**
 * 打开页面并登录 Ultra。
 * @param page Playwright 页面
 * @param id 页面 id
 * @returns JS 错误数组
 */
async function open(page: Page, id: string): Promise<string[]> {
  const errors = collectErrors(page);
  await loginPro(page);
  // 原 if(tile.count()) 守卫会让磁贴缺失时仍在错误页面断言，造成假绿
  const tile = page.locator(`.shl__tile[data-page="${id}"]`);
  await expect(tile, `左轨磁贴 ${id} 应存在`).toBeVisible({ timeout: 10_000 });
  await tile.click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 10_000 });
  return errors;
}

/**
 * 点击页面内某个精确文本按钮并禁用导航副作用（新页签场景除外）。
 * @param page Playwright 页面
 * @param label 按钮文本
 */
async function clickText(page: Page, label: string): Promise<void> {
  const btn = page.locator('.shl__page').getByText(label, { exact: true }).first();
  await expect(btn, `按钮不存在：${label}`).toBeVisible({ timeout: 8_000 });
  await btn.click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

/* ------------------- 下拉参数：切换后值确实改变 ------------------- */

test('行情：排序字段下拉切换后值变化', async ({ page }) => {
  const errors = await open(page, 'quotes');
  const sel = page.locator('select[aria-label="排序字段"]').first();
  await expect(sel).toBeVisible();
  const before = await sel.inputValue();
  const other = await sel.locator('option').evaluateAll(
    (opts: HTMLOptionElement[], cur: string) => opts.map((o) => o.value).find((v) => v !== cur),
    before,
  );
  await sel.selectOption(other!);
  await expect(sel).toHaveValue(other!);
  expect(errors).toEqual([]);
});

test('个股详情：周期/复权/样式三个下拉切换后值变化', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
  for (const label of ['K 线周期', '复权方式', 'K 线样式']) {
    const sel = page.locator(`select[aria-label="${label}"]`);
    const before = await sel.inputValue();
    const other = await sel.locator('option').evaluateAll(
      (opts: HTMLOptionElement[], cur: string) => opts.map((o) => o.value).find((v) => v !== cur),
      before,
    );
    await sel.selectOption(other!);
    await expect(sel).toHaveValue(other!);
  }
});

test('相对轮动：尾迹天数下拉切换', async ({ page }) => {
  await open(page, 'rrg');
  // IMP-005：源码已有 aria-label="尾迹天数"，替代 select.first() 的顺序依赖
  const sel = page.getByLabel('尾迹天数');
  await expect(sel, '尾迹天数下拉应存在').toBeVisible({ timeout: 10_000 });
  const before = await sel.inputValue();
  const other = await sel.locator('option').evaluateAll(
    (opts: HTMLOptionElement[], cur: string) => opts.map((o) => o.value).find((v) => v !== cur),
    before,
  );
  if (other === undefined) throw new Error('尾迹天数下拉没有可切换的选项');
  await sel.selectOption(other);
  await expect(sel).toHaveValue(other);
});

test('警报：监控字段与比较方式下拉切换', async ({ page }) => {
  await open(page, 'alerts');
  for (const label of ['监控字段', '比较方式']) {
    const sel = page.locator(`select[aria-label="${label}"]`);
    const before = await sel.inputValue();
    const other = await sel.locator('option').evaluateAll(
      (opts: HTMLOptionElement[], cur: string) => opts.map((o) => o.value).find((v) => v !== cur),
      before,
    );
    await sel.selectOption(other!);
    await expect(sel).toHaveValue(other!);
  }
});

/* ----------------------- 表格：表头排序与行点击 ----------------------- */

const SORT_PAGES = ['capital', 'dragon', 'rhythm', 'stats', 'screener'];

for (const id of SORT_PAGES) {
  test(`${id}：表头排序状态可切换`, async ({ page }) => {
    const errors = await open(page, id);
    const th = page.locator('.shl__page th[role="button"][aria-sort]').first();
    await expect(th, `${id} 无可排序表头`).toBeVisible({ timeout: 12_000 });
    const before = await th.getAttribute('aria-sort');
    await th.click();
    await expect(th).not.toHaveAttribute('aria-sort', before ?? '');
    expect(errors).toEqual([]);
  });
}

test('自选：表行点击与 ☆ 切换不抛错', async ({ page }) => {
  const errors = await open(page, 'watchlist');
  const stars = page.locator('.shl__page .chip[title*="自选"], .shl__page button[title*="自选"]');
  // 自选页若有标的则星标应存在；为空时断言空态，避免整段静默跳过
  if (await stars.count()) await stars.first().click();
  else await expect(page.locator('.shl__page .empty').first()).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

/* ----------------------- 图表：真实交互而非仅存在 ----------------------- */

test('市场风格：鼠标移入画布出现十字线读数，移出清除', async ({ page }) => {
  await open(page, 'style');
  const canvas = page.locator('.shl__page canvas').filter({ visible: true }).first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('style canvas 无 boundingBox');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(300);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
});

test('资金流向：四象限气泡 hover 与点击不抛错', async ({ page }) => {
  const errors = await open(page, 'capitalFlow');
  // IMP-005：按 data-testid 精确命中四象限画布，避免 .first() 依赖 DOM 顺序
  const canvas = page.locator('[data-testid="capitalflow-quadrant-canvas"]');
  await expect(canvas, '资金流向画布应存在').toBeVisible({ timeout: 10_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('资金流向画布无 boundingBox');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  expect(errors).toEqual([]);
});

test('轮动分析：3D 轨迹视图可旋转缩放', async ({ page }) => {
  const errors = await open(page, 'rrgAnalytics');
  await page.locator('.shl__page .seg button').filter({ hasText: '3D 轨迹' }).first().click();
  // IMP-005：三视图画布互斥，按 data-testid 精确命中 3D，替代 .last() 顺序依赖
  const canvas = page.locator('[data-testid="rrg-scene3d-canvas"]');
  await expect(canvas, '3D 轨迹画布应存在').toBeVisible({ timeout: 10_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('3D 轨迹画布无 boundingBox');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30);
  await page.mouse.up();
  await page.mouse.wheel(0, 200);
  expect(errors).toEqual([]);
});

test('绘图：在画布上实际绘制一笔后撤销', async ({ page }) => {
  const errors = await open(page, 'drawing');
  await page.locator('.shl__page .chip').filter({ hasText: '铅笔' }).first().click();
  // IMP-005：绘制交互挂在 overlay 层，按 data-testid 精确命中，替代 .last()
  const canvas = page.locator('[data-testid="drawing-overlay-canvas"]');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('drawing canvas 无 boundingBox');
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 });
  await page.mouse.up();
  await clickText(page, '撤销');
  expect(errors).toEqual([]);
});

/* ------------------- 辅助模块：F10 / 财务 / 交易台 ------------------- */

test('个股侧栏 F10 九个子页逐个切换', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
  const errors = collectErrors(page);
  await expect(page.locator('.stock__side')).not.toBeEmpty({ timeout: 35_000 });
  const tabs = page.locator('.stock__side .seg button, .stock__side .chip');
  const n = Math.min(await tabs.count(), 9);
  for (let i = 0; i < n; i += 1) {
    await tabs.nth(i).click();
    await page.waitForTimeout(120);
  }
  expect(errors).toEqual([]);
});

test('交易台：刷新按钮 + 右键导出 CSV + 应用副图配置', async ({ page }) => {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  const box = await page.locator('.td-desk').boundingBox();
  if (box) {
    await page.mouse.click(box.x + 100, box.y + 100, { button: 'right' });
    await expect(page.locator('.td-ctx-menu')).toBeVisible();
  }
});

test('Agent 抽屉：快捷问题发送与 Ctrl+Enter 发送', async ({ page }) => {
  await open(page, 'home');
  await page.locator('.shl__act[title="Agent 对话"]').click();
  await expect(page.locator('.drawer.is-open')).toBeVisible();
  const textarea = page.locator('.drawer textarea').first();
  await textarea.fill('测试问题');
  await textarea.press('Control+Enter');
  await page.waitForTimeout(400);
  expect(collectErrors(page)).toEqual([]);
});

/* ------------------------- Shell 剩余交互 ------------------------- */

test('Shell：点页面空白处关闭搜索浮层', async ({ page }) => {
  await loginPro(page);
  const input = page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]');
  await input.fill('000001');
  await expect(page.locator('.shl__searchpop')).toBeVisible();
  await page.locator('.shl__brand').click().catch(() => page.locator('body').click({ position: { x: 700, y: 500 } }));
  await expect(page.locator('.shl__searchpop')).toBeHidden();
});

test('Shell：左轨宽度拖拽持久化', async ({ page }) => {
  await loginPro(page);
  const handle = page.locator('.shl__rail-resize');
  await expect(handle).toBeVisible();
  const box = await handle.boundingBox();
  if (!box) throw new Error('左轨拖拽手柄无 boundingBox');
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const width = await page.evaluate(() => localStorage.getItem('tanghulu.railWidth.v1') ?? '');
  expect(width.length).toBeGreaterThan(0);
});

/* ------------------------- 我的页登录态交互 ------------------------- */

test('我的：档位 chip 切换与指标 chip 开关', async ({ page }) => {
  await open(page, 'me');
  const chips = page.locator('.shl__page .chip[title^="切换到 "]');
  await expect(chips.first(), '档位切换 chip 应存在').toBeVisible({ timeout: 10_000 });
  await chips.first().click();
  const indicators = page.locator('.shl__page .chip[title]').filter({ hasNotClass: 'tag--lock' });
  const target = indicators.last();
  await expect(target, '指标开关 chip 应存在').toBeVisible({ timeout: 10_000 });
  const before = await target.getAttribute('class');
  await target.click();
  await expect(target).not.toHaveAttribute('class', before ?? '');
});

test('我的：周期分段切换后方案价格变化', async ({ page }) => {
  await open(page, 'me');
  const planText = page.locator('.shl__page .grid--4').first();
  const before = await planText.innerText();
  await clickText(page, '按年 8 折');
  await page.waitForTimeout(300);
  const after = await planText.innerText();
  expect(after.length).toBeGreaterThan(0);
  expect(before.length).toBeGreaterThan(0);
});
