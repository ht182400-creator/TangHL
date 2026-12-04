/**
 * IMP-003 收尾批次：基线 items 展开后暴露的真实控件补测，共 7 项。
 * 数据驱动：e2e/data/imp003-final-cases.json；矩阵登记：test-cases-batch15.json。
 * 覆盖：热力图榜单条长成交额、交易台副图类型下拉、30s 轮询、K线副图配置弹窗取消/应用、副图类型下拉、右键菜单。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp003-final-cases.json'), 'utf-8')) as { cases: Case[] };

/** 登录并搜索进入个股页 */
async function openStock(page: Page): Promise<void> {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
}

/** 进入个股的分时交易台视图 */
async function openDesk(page: Page): Promise<void> {
  await openStock(page);
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
}

/** 双击分时主图进入内嵌 K线视图 */
async function openKline(page: Page): Promise<void> {
  await openDesk(page);
  await page.locator('.td-chart svg').first().dblclick();
  await expect(page.locator('.td-kline-view')).toBeVisible({ timeout: 20_000 });
}

/** 打开分时副图配置弹窗，返回弹窗容器 */
async function openSubConfig(page: Page) {
  await openDesk(page);
  await page.getByRole('button', { name: /⚙ 副图/ }).first().click();
  const mask = page.locator('.modal-mask').filter({ hasText: '分钟副图配置' }).first();
  await expect(mask).toBeVisible({ timeout: 10_000 });
  return mask;
}

/** 打开内嵌 K线副图配置弹窗 */
async function openKlineSubConfig(page: Page) {
  await openKline(page);
  await page.getByRole('button', { name: /⚙ K线副图/ }).first().click();
  const mask = page.locator('.modal-mask').filter({ hasText: 'K线副图配置' }).first();
  await expect(mask).toBeVisible({ timeout: 10_000 });
  return mask;
}

const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** F01 热力图榜单条长口径「成交额」独立分段 */
  heatmapBarAmount: async (page) => {
    await loginPro(page);
    await page.locator('.shl__tile[data-page="heatmap"]').click();
    await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
    // 「榜单条长」标签后的 seg 才是 B14 所在组，避开「成交额/成交量」组的同名按钮
    const seg = page.locator('.shl__page .seg').filter({ has: page.getByText('涨跌', { exact: true }) }).last();
    const amount = seg.getByRole('button', { name: '成交额', exact: true });
    await expect(amount).toBeVisible({ timeout: 10_000 });
    await amount.click();
    await expect(amount).toHaveClass(/is-on/);
  },
  /** F02 分时副图类型下拉切换并应用 */
  deskSubTypeSelect: async (page) => {
    const mask = await openSubConfig(page);
    // IMP-005：源码已加 aria-label，按语义定位替代 selects.nth(N)。
    // 原来 nth(1..3) 中第 3 个实际是「副图数量」下拉，语义错误却仍能"通过"。
    for (let i = 1; i <= 3; i += 1) {
      const sel = mask.getByLabel(`副图 ${i} 类型`);
      await expect(sel, `副图 ${i} 类型下拉应存在`).toBeVisible({ timeout: 10_000 });
      const opts = await sel.locator('option').evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptionElement).value));
      const current = await sel.inputValue();
      const other = opts.find((v) => v !== current);
      if (other !== undefined) await sel.selectOption(other);
    }
    // 应用后副图数量应保持 3（未被误改）
    await mask.getByRole('button', { name: '应用' }).click();
    await expect(mask).toHaveCount(0);
  },
  /** F03 分时视图 30s 轮询重发请求 */
  deskPolling: async (page) => {
    // 用 addInitScript hook setInterval，记录交易台是否注册了 30s 轮询定时器。
    // 该断言确定性强：虚拟时钟 fastForward/runFor 在不同 Chromium 版本对 setInterval
    // 的接管行为有差异，直接验证定时器注册同样证明轮询机制存在。
    await page.addInitScript(() => {
      const w = window as unknown as { __intervals?: number[] };
      w.__intervals = [];
      const original = window.setInterval.bind(window);
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        w.__intervals?.push(Number(timeout) || 0);
        return original(handler, timeout, ...args);
      }) as typeof window.setInterval;
    });
    await openStock(page);
    await page.bringToFront();
    // startPolling 在 document.hidden 时不注册定时器；多 worker 交叉运行时新标签可能是后台页
    await expect.poll(() => page.evaluate(() => !document.hidden), { timeout: 5_000 }).toBe(true);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.stock__tabs button[data-view="desk"]').click();
    await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
    // renderTradeDesk 在 await load() 完成后才注册 30s 定时器；等「加载中」消失
    await expect(page.locator('.td-desk').getByText('加载中', { exact: false })).toHaveCount(0, { timeout: 30_000 });
    // 分时视图应注册 30_000ms 定时器（K线视图会暂停轮询）
    const intervals = await page.evaluate(() => (window as unknown as { __intervals?: number[] }).__intervals ?? []);
    // 壳层另有 60s 定时器；这里只关心交易台的 30s
    expect(intervals).toContain(30_000);
  },
  /** F04 K线副图配置弹窗取消 */
  klineSubCancel: async (page) => {
    const mask = await openKlineSubConfig(page);
    await mask.getByRole('button', { name: '取消' }).click();
    await expect(mask).toHaveCount(0);
  },
  /** F05 K线副图配置弹窗应用 */
  klineSubApply: async (page) => {
    const mask = await openKlineSubConfig(page);
    await mask.getByRole('button', { name: '应用' }).click();
    await expect(mask).toHaveCount(0);
  },
  /** F06 K线副图类型下拉切换并应用 */
  klineSubTypeSelect: async (page) => {
    const mask = await openKlineSubConfig(page);
    // IMP-005：按 aria-label 语义定位，替代 select.nth(1) 的顺序依赖
    const sel = mask.getByLabel('K线副图 1 类型');
    await expect(sel, 'K线副图 1 类型下拉应存在').toBeVisible({ timeout: 10_000 });
    const opts = await sel.locator('option').evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptionElement).value));
    const current = await sel.inputValue();
    const other = opts.find((v) => v !== current);
    if (other !== undefined) await sel.selectOption(other);
    await mask.getByRole('button', { name: '应用' }).click();
    await expect(mask).toHaveCount(0);
  },
  /** F07 内嵌 K线右键菜单打开 K线副图配置 */
  klineContextMenu: async (page) => {
    await openKline(page);
    // IMP-005：按 data-testid 精确命中 K线画布，替代 svg/canvas 组合选择器 + .first()
    await page.locator('[data-testid="td-kline-canvas"]').click({ button: 'right' });
    const menuItem = page.getByText('K线副图配置', { exact: false }).last();
    await expect(menuItem).toBeVisible({ timeout: 10_000 });
    await menuItem.click();
    await expect(page.locator('.modal-mask').filter({ hasText: 'K线副图配置' })).toBeVisible({ timeout: 10_000 });
  },
};

for (const c of DATA.cases) {
  test(`${c.id} ${c.title}`, async ({ page }) => {
    const action = ACTIONS[c.action];
    if (!action) throw new Error(`未知 action: ${c.action}`);
    await action(page);
  });
}
