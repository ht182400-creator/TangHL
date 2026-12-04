/**
 * L2 UI 数值层：用受控数据消除行情波动，断言用户可见数字与数据源一致。
 * ------------------------------------------------------------------
 * 与 10-l2-contract.spec.ts 配对：契约层证明"数据源对"，本层证明"渲染对"。
 * 数据驱动：新增断言只需改 e2e/data/l2-ui-cases.json，不改代码。
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const load = (name: string): string => readFileSync(join(HERE, 'data', name), 'utf-8');

interface UiCase {
  id: string;
  name: string;
  page: string;
  code: string;
  expectedText: string;
}

const cases = (JSON.parse(load('l2-ui-cases.json')) as { cases: UiCase[] }).cases;
const controlled = load('fixtures/list-controlled.json');

for (const item of cases) {
  test(`${item.id} ${item.name}`, async ({ page }) => {
    // 在页面打开前拦截行情接口，返回固定数据；遵循官方"受控外部依赖"实践
    await page.route('**/api/list*', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: controlled,
    }));

    await page.goto('/');
    await page.locator(`.shl__tile[data-page="${item.page}"]`).click();

    // 用用户可见文本定位目标行，再断言该行包含期望数值
    const row = page.locator('table tbody tr').filter({ hasText: item.code }).first();
    await expect(row, `${item.id} 未找到 ${item.code} 所在行`).toBeVisible({ timeout: 15_000 });
    await expect(row, `${item.id} 数值不符：期望 ${item.expectedText}`)
      .toContainText(item.expectedText);
  });
}
