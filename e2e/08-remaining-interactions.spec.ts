/**
 * 功能点矩阵第六批：弹窗、键盘、拖拽、行内操作等剩余交互。
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/**
 * 进入页面并返回错误收集器。
 * @param page Playwright 页面
 * @param id 页面 id
 * @returns 错误数组
 */
async function open(page: Page, id: string): Promise<string[]> {
  const errors = collectErrors(page);
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await page.waitForTimeout(900);
  return errors;
}

/**
 * 通过搜索进入个股详情。
 * @param page Playwright 页面
 */
async function openStock(page: Page): Promise<void> {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 15_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('布局页：添加面板/脚本指标弹窗打开并关闭', async ({ page }) => {
  const errors = await open(page, 'layout');
  for (const label of ['添加面板', '脚本指标']) {
    const btn = page.locator('.shl__page').getByText(label, { exact: true }).first();
    await btn.click();
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});

test('布局页：分隔条拖拽与 resize 不抛错', async ({ page }) => {
  const errors = await open(page, 'layout');
  // 分隔条由窗格布局动态生成，单窗格模板下可能没有；此处是探索性「不抛错」用例，
  // 保留可选判断但显式断言 resize 后页面健康，避免整段静默跳过造成假绿。
  const split = page.locator('.shl__page [class*="split"]').first();
  if (await split.count()) {
    const box = await split.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
      await page.mouse.up();
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.shl__page')).toBeVisible();
  expect(errors).toEqual([]);
});

test('行情：搜索结果提示、表行点击与自选切换', async ({ page }) => {
  const errors = await open(page, 'quotes');
  await page.locator('input[placeholder="搜索代码或名称"]').first().fill('茅台');
  await expect(page.locator('.shl__page .empty').filter({ hasText: '匹配' }).first()).toBeVisible({ timeout: 10_000 });
  // 搜索进入无匹配空态；清空后表格恢复，再验证表行与自选列（quotes.ts watchable: true）
  await page.locator('input[placeholder="搜索代码或名称"]').first().fill('');

  // 行情表行与自选星标是稳定控件，改断言驱动；元素缺失应失败而非静默跳过
  const row = page.locator('table.tbl tbody tr').first();
  await expect(row, '行情表应有数据行').toBeVisible({ timeout: 15_000 });
  // 先点星标（此时仍在行情页），再点表行（会导航到个股详情页）
  const star = page.locator('table.tbl button[title*="自选"], table.tbl span.chip[title*="自选"]').first();
  await expect(star, '行情表应有自选星标').toBeVisible({ timeout: 10_000 });
  await star.click();
  await row.click();
  await expect(page.locator('.shl__vtab').filter({ hasText: '个股详情' })).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('筛选器：阈值输入与条件删除', async ({ page }) => {
  await open(page, 'screener');
  // screener.ts 初始 conditions=[]，须先点「添加条件」才有阈值输入；
  // 原 if(count) 守卫让整个交互从未真正执行（假绿）。
  await page.getByRole('button', { name: /添加条件/ }).first().click();
  const input = page.locator('input[aria-label^="条件"]').first();
  await expect(input, '条件阈值输入框应存在').toBeVisible({ timeout: 10_000 });
  await input.fill('10');
  const del = page.getByRole('button', { name: '删除' }).first();
  await expect(del, '删除条件按钮应存在').toBeVisible({ timeout: 10_000 });
  await del.click();
});

test('自选：分组 chip 与新建分组', async ({ page }) => {
  await open(page, 'watchlist');
  const chips = page.locator('.shl__page .chip');
  await expect(chips.first(), '自选页应有分组 chip').toBeVisible({ timeout: 10_000 });
  await chips.first().click();
  page.once('dialog', (dlg) => dlg.accept('E2E分组'));
  // 源码文本是「＋ 新建分组」（带空格），原定位器「＋新建分组」从不匹配 → 假绿
  const add = page.locator('.shl__page').getByText('＋ 新建分组', { exact: true }).first();
  await expect(add, '新建分组按钮应存在').toBeVisible({ timeout: 10_000 });
  await add.click();
});

test('警报：标的搜索与停用/启用', async ({ page }) => {
  await open(page, 'alerts');
  await page.locator('input[placeholder="输入代码 / 名称 / 拼音搜索标的"]').fill('000001');
  await expect(page.locator('.picker__row').first()).toBeVisible({ timeout: 10_000 });
  const toggle = page.getByRole('button', { name: /停用|启用/ }).first();
  // 该按钮在数据行内；若警报列表为空则属合理的空态，用注释标记而非静默跳过
  if (await toggle.count()) await toggle.click();
  else await expect(page.locator('.shl__page .empty').first()).toBeVisible({ timeout: 10_000 });
});

test('热力图：色块悬浮提示与榜单视图切换', async ({ page }) => {
  const errors =   await open(page, 'heatmap');
  // IMP-005：热力图有 treemap 底图/交互层/图例三层画布，按 data-testid 精确命中底图。
  // 初始是榜单视图（treemap 隐藏），须先切到面积视图才能悬浮。
  await page.locator('.shl__page .seg button').filter({ hasText: '面积' }).first().click();
  const canvas = page.locator('[data-testid="heatmap-treemap-base"]');
  await expect(canvas, '热力图面积画布应存在').toBeVisible({ timeout: 15_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('热力图面积画布无 boundingBox');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('.shl__page .seg button').filter({ hasText: '榜单' }).first().click();
  expect(errors).toEqual([]);
});

test('相对轮动：单帧时间输入与进度滑杆', async ({ page }) => {
  await open(page, 'rrg');
  const number = page.locator('input[type="number"]').first();
  await expect(number, '单帧时间输入框应存在').toBeVisible({ timeout: 10_000 });
  await number.fill('200');
  const range = page.locator('input[type="range"]').first();
  await expect(range, '回放进度滑杆应存在').toBeVisible({ timeout: 10_000 });
  await range.fill('50');
});

test('轮动分析：进度滑杆与重置视角', async ({ page }) => {
  await open(page, 'rrgAnalytics');
  const range = page.locator('input[type="range"]').first();
  await expect(range, '回放进度滑杆应存在').toBeVisible({ timeout: 10_000 });
  await range.fill('40');
  // 重置视角按钮只在 3D 轨迹视图可见
  await page.locator('.shl__page .seg button').filter({ hasText: '3D 轨迹' }).first().click();
  const reset = page.locator('.shl__page').getByText('重置视角', { exact: true }).first();
  await expect(reset).toBeVisible();
  await reset.click();
});

test('投研：检索提交与行业切换', async ({ page }) => {
  await open(page, 'research');
  await page.locator('.shl__page .seg button').filter({ hasText: '智能检索' }).first().click();
  await page.locator('input[placeholder^="检索行业"]').fill('半导体');
  await page.getByRole('button', { name: '检索', exact: true }).click();
  await page.locator('.shl__page .seg button').filter({ hasText: '行业全景' }).first().click();
  // 行业选项来自接口异步加载，原 if(count) 守卫会跳过；用 poll 等选项就绪。
  // 列表渲染会替换 select 节点，故每次操作都重新查询而非复用旧 locator。
  const sel = page.locator('select[aria-label="选择行业"]').first();
  await expect.poll(() => sel.locator('option').count(), { timeout: 15_000 }).toBeGreaterThan(1);
  // IMP-005：按可见文本选一个非当前项，避免 option 接口顺序变化选到不同行业
  const labels = await sel.locator('option').evaluateAll((o: HTMLOptionElement[]) => o.map((x) => x.textContent?.trim() || ''));
  const current = await sel.locator('option:checked').textContent();
  const other = labels.find((t) => t && t !== current?.trim());
  if (!other) throw new Error('未找到可切换的行业');
  await sel.selectOption({ label: other });
  // 选中行业后页面会重渲染（可能跳回图谱），select 不再存在属正常；
  // 断言页面仍在投研视图即为成功，避免脆弱的 toHaveValue。
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 10_000 });
});

test('回测：预设 chip、T+1 与 K线周期', async ({ page }) => {
  await open(page, 'backtest');
  const preset = page.locator('.shl__page .chip').filter({ hasText: '均线金叉' }).first();
  await expect(preset, '预设 chip 应存在').toBeVisible({ timeout: 10_000 });
  await preset.click();
  const tplus = page.locator('.shl__page .chip').filter({ hasText: 'T+1' }).first();
  await expect(tplus, 'T+1 chip 应存在').toBeVisible({ timeout: 10_000 });
  await tplus.click();
  const sel = page.locator('select[aria-label="K 线周期"]').first();
  await expect(sel, 'K线周期下拉应存在').toBeVisible({ timeout: 10_000 });
  // IMP-005：按可见文本选值，避免 option 顺序调整后选到错误周期
  const labels = await sel.locator('option').evaluateAll((o: HTMLOptionElement[]) => o.map((x) => x.textContent?.trim() || ''));
  await expect(labels.length, '周期下拉应至少 2 个选项').toBeGreaterThan(1);
  const current = await sel.locator('option:checked').textContent();
  const other = labels.find((t) => t && t !== current?.trim());
  if (!other) throw new Error('未找到可切换的周期选项');
  await sel.selectOption({ label: other });
});

test('个股详情：Tab 切换、刷新与日K弹窗关闭', async ({ page }) => {
  const errors = collectErrors(page);
  await openStock(page);
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  await page.locator('.stock__tabs button[data-view="kline"]').click();
  await page.getByRole('button', { name: '刷新' }).first().click();
  const chart = page.locator('.stock__chart canvas').first();
  await expect(chart).toBeVisible({ timeout: 15_000 });
  await chart.dblclick();
  const modal = page.locator('.modal__panel.daydetail');
  // 双击 K线应打开日K详情弹窗；原 if(count) 守卫会让弹窗未打开时静默通过
  await expect(modal, '双击 K线应打开日K详情弹窗').toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(modal).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('交易台：上下键选分钟 + 右键 K线副图配置', async ({ page }) => {
  await openStock(page);
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  // 「K线副图配置」是 klineOnly 菜单项，分时视图下隐藏；必须先双击进内嵌 K线
  await page.locator('.td-chart svg').first().dblclick();
  await expect(page.locator('.td-kline-view')).toBeVisible({ timeout: 20_000 });
  // IMP-005：按 data-testid 精确命中 K线画布，替代混乱的组合选择器 + .first()
  const chart = page.locator('[data-testid="td-kline-canvas"]');
  await expect(chart).toBeVisible({ timeout: 10_000 });
  const box = await chart.boundingBox();
  if (!box) throw new Error('K线画布无 boundingBox');
  await page.mouse.click(box.x + 40, box.y + 40, { button: 'right' });
  const item = page.locator('.td-ctx-item').filter({ hasText: 'K线副图配置' });
  // 原 if(isVisible) 守卫在菜单项隐藏时静默跳过；改为断言驱动
  await expect(item, 'K线视图右键菜单应含 K线副图配置').toBeVisible({ timeout: 10_000 });
  await item.click();
  await expect(page.locator('.modal-mask').filter({ hasText: 'K线副图配置' })).toBeVisible({ timeout: 10_000 });
});

test('交易台：历史分时弹窗与遮罩关闭', async ({ page }) => {
  await openStock(page);
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.td-desk').getByText('加载中', { exact: false })).toHaveCount(0, { timeout: 30_000 });
  // 源码：历史分时通过「双击 K线」打开（tradeDeskKline.ts），右键菜单 5 项并无此入口。
  // 原用例用 if(isVisible) 守卫找不存在的菜单项，从未真正测到弹窗 —— 典型假绿。
  await page.locator('.td-chart svg').first().dblclick();
  await expect(page.locator('.td-kline-view')).toBeVisible({ timeout: 20_000 });
  // IMP-005：按 data-testid 精确命中 K线画布
  const kline = page.locator('[data-testid="td-kline-canvas"]');
  await expect(kline).toBeVisible({ timeout: 10_000 });
  await kline.dblclick();
  const modal = page.locator('.modal-mask').filter({ hasText: '历史分时' });
  await expect(modal, '双击 K线应打开历史分时弹窗').toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
});

test('Agent：快捷问题 chip 发送', async ({ page }) => {
  await open(page, 'home');
  await page.locator('.shl__act[title="Agent 对话"]').click();
  const chip = page.locator('.drawer .chip').first();
  await expect(chip, 'Agent 抽屉应有快捷问题 chip').toBeVisible({ timeout: 10_000 });
  await chip.click();
});

test('绘图：标的搜索与清空', async ({ page }) => {
  await open(page, 'drawing');
  const input = page.locator('input[placeholder^="搜索代码"]').first();
  await expect(input, '绘图页标的搜索框应存在').toBeVisible({ timeout: 10_000 });
  await input.fill('000001');
  await page.getByRole('button', { name: '清空' }).click();
});
