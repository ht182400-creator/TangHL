/**
 * IMP-004 第四批 A 组：layout/screener/watchlist/rrgAnalytics/research 共 15 项。
 * 数据驱动：e2e/data/imp004-batch4a.json；矩阵登记：test-cases-batch13.json。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp004-batch4a.json'), 'utf-8')) as { cases: Case[] };
const LIST = JSON.parse(readFileSync(join(HERE, 'data', 'fixtures', 'list-controlled.json'), 'utf-8')) as { total: number; items: Record<string, unknown>[] };
const STOCK = LIST.items[0] as { secid: string; code: string; name: string };

/** 登录并进入左轨页面 */
async function openPage(page: Page, id: string): Promise<void> {
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

/** mock 列表类接口 */
async function mockList(page: Page): Promise<void> {
  await page.route('**/api/list**', (route) => route.fulfill({ json: LIST }));
  await page.route('**/api/quotes*', (route) => route.fulfill({ json: LIST.items }));
}

const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** R01 布局页列表 12 列 */
  layoutTableCols: async (page) => {
    await mockList(page);
    await openPage(page, 'layout');
    await expect(page.locator('.pane .tbl-wrap table.tbl thead th')).toHaveCount(12, { timeout: 15_000 });
  },
  /** R02 布局页标题选股弹窗 */
  layoutSymbolPicker: async (page) => {
    await page.route('**/api/search**', (route) => route.fulfill({ json: [STOCK] }));
    await openPage(page, 'layout');
    await page.locator('.pane__head b.pane__title.is-clickable').first().click();
    await expect(page.locator('.modal__panel')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.modal__title')).toContainText(/选|标的/);
  },
  /** R03 关闭窗格 */
  layoutClosePane: async (page) => {
    await openPage(page, 'layout');
    const panes = page.locator('.workspace > .pane');
    const before = await panes.count();
    expect(before).toBeGreaterThan(0);
    await page.locator('.workspace > .pane .pane__head span[title="关闭窗格"]').first().click();
    // 预设缩略图同样复用 .pane 类，关闭会触发重绘；只断言窗格数减少
    await expect.poll(() => panes.count(), { timeout: 10_000 }).toBeLessThan(before);
  },
  /** R04 表行单击载入目标窗格 */
  layoutRowLoad: async (page) => {
    await mockList(page);
    await openPage(page, 'layout');
    const listPane = page.locator('.pane').filter({ has: page.locator('.pane__title').filter({ hasText: '列表 K 线' }) }).first();
    const row = listPane.locator('.tbl tbody tr').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await page.waitForTimeout(400);
    await expect(page.locator('#toast-layer .toast').filter({ hasText: /载入 K线窗格/ })).toBeVisible({ timeout: 10_000 });
  },
  /** R05 自选侧栏切换 */
  layoutSideToggle: async (page) => {
    await mockList(page);
    await openPage(page, 'layout');
    const btn = page.locator('button.btn--sm[title="打开自选侧栏：点谁换谁"]').first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
    await expect(page.locator('aside.layout-side')).toBeVisible({ timeout: 10_000 });
    await expect(btn).toHaveClass(/is-on/);
  },
  /** R06 四个下拉切换 */
  layoutSelects: async (page) => {
    await openPage(page, 'layout');
    const labels = ['K 线周期', 'K 线样式', '回播速度', '热力图目标'];
    for (const label of labels) {
      const sel = page.locator(`select[aria-label="${label}"]`).first();
      await expect(sel).toBeVisible({ timeout: 10_000 });
      const opts = await sel.locator('option').evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptionElement).value));
      const current = await sel.inputValue();
      const other = opts.find((v) => v !== current);
      if (other !== undefined) {
        await sel.selectOption(other);
        await expect(sel).toHaveValue(other);
      }
    }
  },
  /** R07 筛选条件额度校验 */
  screenerQuota: async (page) => {
    await openPage(page, 'screener');
    const addBtn = page.getByRole('button', { name: '添加条件' }).first();
    await expect(addBtn).toBeVisible({ timeout: 15_000 });
    const rows = page.locator('select[aria-label="筛选字段"]');
    for (let i = 0; i < 12; i += 1) {
      if (!(await addBtn.isVisible())) break;
      await addBtn.click();
      // 每次点击必须真的新增一行，避免按钮失效时循环空转后仍"通过"
      await expect.poll(() => rows.count()).toBeGreaterThan(i);
    }
    const capped = await rows.count();
    expect(capped, '条件行数应受档位上限约束，不会无限增长').toBeLessThanOrEqual(12);
    // 按钮消失必须是因为到达上限，而不是加载未完成导致的假绿
    expect(capped, 'Ultra 档位应可添加至 12 条条件').toBe(12);
  },
  /** R08 筛选页 Agent 生成 */
  screenerAgent: async (page) => {
    await page.route('**/api/agent/chat**', (route) => route.fulfill({ json: { text: '已生成', filters: [{ key: 'pct', op: '>', value: 0 }] } }));
    await openPage(page, 'screener');
    const btn = page.getByRole('button', { name: /Agent 生成条件/ }).first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
    await expect(page.locator('#toast-layer .toast').filter({ hasText: /筛选条件|生成/ })).toBeVisible({ timeout: 15_000 });
  },
  /** R09 自选表 12 列 */
  watchlistCols: async (page) => {
    await mockList(page);
    await openPage(page, 'watchlist');
    await expect(page.locator('.shl__page .tbl-wrap table.tbl thead th')).toHaveCount(12, { timeout: 15_000 });
  },
  /** R10 自选页添加标的 prompt */
  watchlistAdd: async (page) => {
    await page.route('**/api/search**', (route) => route.fulfill({ json: [STOCK] }));
    await openPage(page, 'watchlist');
    const chip = page.locator('.chip').filter({ hasText: '添加标的' }).first();
    await expect(chip).toBeVisible({ timeout: 15_000 });
    page.once('dialog', (dialog) => dialog.accept(STOCK.code));
    await chip.click();
    await expect(page.locator('table.tbl tbody tr').filter({ hasText: STOCK.code })).toBeVisible({ timeout: 15_000 });
  },
  /** R11 RRG 分析单帧时间 */
  raFrameMs: async (page) => {
    await openPage(page, 'rrgAnalytics');
    const input = page.locator('input[aria-label="单帧时间（毫秒）"]').first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill('500');
    await input.dispatchEvent('change');
    await expect(input).toHaveValue('500');
  },
  /** R12 RRG 分析统计表 11 列 */
  raStatsCols: async (page) => {
    await openPage(page, 'rrgAnalytics');
    await expect(page.locator('.ra-stats .ra-tr--head > span')).toHaveCount(11, { timeout: 15_000 });
  },
  /** R13 RRG 分析分段切换 */
  raSegSwitch: async (page) => {
    await openPage(page, 'rrgAnalytics');
    const seg = page.locator('.seg button').filter({ hasText: '统计表' }).first();
    await expect(seg).toBeVisible({ timeout: 15_000 });
    await seg.click();
    await expect(seg).toHaveClass(/is-on/);
  },
  /** R14 RRG 分析统计表行选中 */
  raRowSelect: async (page) => {
    await openPage(page, 'rrgAnalytics');
    const row = page.locator('.ra-stats .ra-tr:not(.ra-tr--head)').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expect(row).toHaveClass(/is-selected/);
  },
  /** R15 投研板块行切全景 */
  researchPanorama: async (page) => {
    await openPage(page, 'research');
    const row = page.locator('.research__table-host tbody tr[title="点击查看成分股"]').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expect(page.locator('.seg button').filter({ hasText: '行业全景' }).first()).toHaveClass(/is-on/, { timeout: 10_000 });
  },
};

for (const item of DATA.cases) {
  test(`${item.id} ${item.title}`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    try {
      await ACTIONS[item.action](page);
    } catch (exc) {
      console.error(`[${item.id}] ${item.title} 交互失败：${exc instanceof Error ? exc.message : String(exc)}`);
      throw exc;
    }
    expect(errors, `${item.id} 不应出现 JS 错误`).toEqual([]);
  });
}
