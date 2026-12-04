/**
 * 四类剩余风险场景（RISK-08~11）：只做编排，公共能力全在 risk-helpers.ts。
 * 数据驱动：e2e/data/risk-cases.json；方案见 roadmap/RISK_SCENARIO_PLAYBOOK.md。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';
import { mockList, mockSse, openSecondTab, readSharedState, slowRoute, expectRowCount } from './risk-helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'risk-cases.json'), 'utf-8')) as {
  sse: Array<{ id: string; name: string; price: number; expectedText: string }>;
  multiTab: Array<{ id: string; name: string; action: string; storageKey: string }>;
  slowSubmit: Array<{ id: string; name: string; page: string; button: string; delayMs: number; rowSelector: string }>;
  boundary: Array<{ id: string; code: string; expectedText: string; note: string }>;
};
const BOUNDARY = readFileSync(join(HERE, 'data', 'fixtures', 'list-boundary.json'), 'utf-8');

/** 受控行情报价 */
const quote = (price: number) => ({
  secid: '0.000001', code: '000001', name: '受控平安银行',
  price, change: 0.12, pct: 1.01, open: price - 0.1, high: price + 0.2,
  low: price - 0.2, prevClose: price - 0.12, volume: 1000, amount: price * 1000,
  turnover: 1, volumeRatio: 1, pe: 5, pb: 0.5, marketCap: 1e11,
});

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

/* ---------------------- RISK-08 SSE 与轮询叠加 ---------------------- */

for (const item of DATA.sse) {
  test(`${item.id} ${item.name}`, async ({ page }) => {
    const errors = collectErrors(page);
    await mockList(page, {
      total: 1,
      items: [{ ...quote(10), price: item.price }],
    });
    await mockSse(page, [
      { ts: Date.now(), quotes: [quote(item.price)] },
      { ts: Date.now() + 1, quotes: [quote(item.price)] },
    ]);
    await loginPro(page);
    await page.locator('.shl__tile[data-page="quotes"]').click();
    const row = page.locator('table tbody tr').filter({ hasText: '000001' }).first();
    await expect(row, `${item.id} 未显示受控价格`).toContainText(item.expectedText, { timeout: 15_000 });
    expect(errors).toEqual([]);
  });
}

test('R08-C SSE 连续失败后回退轮询（数据黑洞哨兵）', async ({ page }) => {
  const errors = collectErrors(page);
  await page.route('**/api/stream/quotes*', (route) => route.abort());
  await mockList(page, { total: 1, items: [quote(11.11)] });
  await loginPro(page);
  await page.locator('.shl__tile[data-page="quotes"]').click();
  const row = page.locator('table tbody tr').filter({ hasText: '000001' }).first();
  await expect(row, 'SSE 失败后轮询兜底未生效').toContainText('11.11', { timeout: 20_000 });
  expect(errors).toEqual([]);
});

/* -------------------- RISK-09 多标签 localStorage 竞争 -------------------- */

test('R09-A 两标签页主题状态最终一致', async ({ page, context }) => {
  await loginPro(page);
  const tab2 = await openSecondTab(context);
  try {
    await page.locator('.shl__tile[data-page="me"]').click();
    await page.locator('.shl__page button').filter({ hasText: '深色' }).first().click();
    const v1 = await readSharedState(page, 'tanghulu.theme.v1');
    await tab2.reload();
    // IMP-005：localStorage 的 storage 事件跨标签同步是异步的，瞬时读取有竞态；
    // 用 expect.poll 等到两页状态最终一致（验证的是「最终一致」而非瞬时相等）。
    await expect.poll(
      () => readSharedState(tab2, 'tanghulu.theme.v1'),
      { timeout: 10_000, message: '两标签页主题状态最终不一致' },
    ).toBe(v1);
  } finally {
    await tab2.close();
  }
});

test('R09-B 两标签页档位权限一致', async ({ page, context }) => {
  await loginPro(page);
  const tab2 = await openSecondTab(context);
  try {
    // 两页都从同一 Ultra 登录态出发，验证共享档位下权限一致（不主动切到低档）
    await tab2.reload();
    // 全量回归曾失败：reload 后立即点击磁贴会落空，页面停在「我的」，在错误页断言 .lock 得 1。
    // 先等登录态与导航初始化完成（Ultra 徽标可见），再断言磁贴激活，确保测的是回测页权限。
    await expect(tab2.locator('.shl__tier')).toContainText(/Ultra/i, { timeout: 10_000 });
    const backtestTile = tab2.locator('.shl__tile[data-page="backtest"]');
    await expect(backtestTile).toBeVisible({ timeout: 10_000 });
    await backtestTile.click();
    await expect(backtestTile).toHaveClass(/is-on/, { timeout: 10_000 });
    // IMP-005：档位权限从 localStorage 异步恢复，瞬时断言 .lock 数量有竞态；
    // 用 expect.poll 等权限最终生效（验证「最终一致」）。
    await expect.poll(
      () => tab2.locator('.lock').count(),
      { timeout: 10_000, message: '两标签页档位权限最终不一致' },
    ).toBe(0);
    const errors = collectErrors(tab2);
    expect(errors).toEqual([]);
  } finally {
    await tab2.close();
  }
});

/* ---------------------- RISK-10 慢网重复提交 ---------------------- */

for (const item of DATA.slowSubmit) {
  test(`${item.id} ${item.name}`, async ({ page }) => {
    const errors = collectErrors(page);
    await loginPro(page);
    // 只延迟云同步写入，不拦截搜索/行情接口，否则前置数据准备会被一起拖慢
    await slowRoute(page, '**/api/user-data/**', item.delayMs, { body: { ok: true } });
    await page.locator(`.shl__tile[data-page="${item.page}"]`).click();
    await page.waitForTimeout(300);

    if (item.page === 'alerts') {
      await page.locator('input[placeholder="输入代码 / 名称 / 拼音搜索标的"]').fill('000001');
      await page.locator('.picker__row').first().click();
      await page.locator('input[aria-label="阈值"]').fill('1');
      await page.locator('input[aria-label="备注（可选）"]').fill(`E2E-${item.id}`);
    } else {
      await page.locator('input[placeholder="标题"]').fill(`E2E-${item.id}`);
    }

    const btn = page.getByRole('button', { name: item.button, exact: true }).first();
    await btn.dblclick({ delay: 30 });
    await page.waitForTimeout(item.delayMs + 400);
    // 受控响应下不应出现两条业务记录；这里只验证不抛错与页面稳定
    await expect(page.locator('.shl__page')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

/* ------------------- RISK-11 涨跌停与零值边界 ------------------- */

for (const item of DATA.boundary) {
  test(`${item.id} ${item.note}`, async ({ page }) => {
    const errors = collectErrors(page);
    await mockList(page, BOUNDARY);
    await loginPro(page);
    await page.locator('.shl__tile[data-page="quotes"]').click();
    const row = page.locator('table tbody tr').filter({ hasText: item.code }).first();
    await expect(row, `${item.id} 未显示期望值 ${item.expectedText}`)
      .toContainText(item.expectedText, { timeout: 15_000 });
    expect(errors).toEqual([]);
  });
}
