/**
 * IMP-004 第二批：指针模拟交互补测（12 项）。
 * 数据驱动：e2e/data/imp004-batch2-cases.json；矩阵登记：test-cases-batch11.json。
 * 定位器来自 code-explorer 对 src 的源码实证；需要数据的用例统一 mock 受控 fixture。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp004-batch2-cases.json'), 'utf-8')) as { cases: Case[] };
const ROWS = JSON.parse(readFileSync(join(HERE, 'data', 'fixtures', 'pointer-rows.json'), 'utf-8')) as {
  total: number;
  items: Array<{ secid: string; code: string; name: string; pct: number }>;
};

/** 受控节奏数据：一行即可触发双击导航 */
const RHYTHM = {
  limitUp: 1, limitDown: 0, brokenLimit: 0, advancers: 1, decliners: 0, unchanged: 0,
  moneyEffect: 50, yesterdayLimitUpPct: null, sealRate: 100, maxConsecutive: 1,
  limitUpLeaders: [ROWS.items[0]], hotIndustries: [], updatedAt: Date.now(),
};
/** 受控行业全景：一行成分股即可触发双击导航 */
const PANORAMA = { industry: '电子', members: [ROWS.items[0]], chain: [], summary: '' };

/** 登录并进入左轨页面 */
async function openPage(page: Page, id: string): Promise<void> {
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);
}

/** 登录 → 搜索 000001 → 进入分时交易台 */
async function openDesk(page: Page): Promise<void> {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await page.locator('.stock__tabs button[data-view="desk"]').click();
  await expect(page.locator('.td-desk')).toBeVisible({ timeout: 30_000 });
}

/** 进入个股详情页 */
async function openStock(page: Page): Promise<void> {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill('000001');
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
}

/** canvas 是否画出内容 */
async function canvasPainted(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).first().evaluate((el: HTMLCanvasElement) => {
    try {
      const ctx = el.getContext('2d');
      if (!ctx || !el.width || !el.height) return false;
      const data = ctx.getImageData(0, 0, Math.min(el.width, 120), Math.min(el.height, 120)).data;
      return Array.from(data).some((v) => v !== 0);
    } catch {
      return false;
    }
  });
}

/** 断言 canvas 宽度随视口变化（resize 重绘统一判据） */
async function expectResizeRepaint(page: Page, selector: string): Promise<void> {
  const canvas = page.locator(selector).first();
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => canvasPainted(page, selector), { timeout: 20_000 }).toBe(true);
  const before = await canvas.evaluate((el: HTMLCanvasElement) => el.width);
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width), { timeout: 10_000 }).not.toBe(before);
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** 交互执行器：按案例 action 分派 */
const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** P01 热力缩略块 hover 显示 tooltip，移出隐藏 */
  thumbHover: async (page) => {
    // 首页热力缩略走 getList：用真实数据（首页默认会加载榜单），避免 mock 数据量过少导致色块过小
    await openPage(page, 'home');
    const card = page.locator('.card:has-text("全市场热力缩略")');
    const canvas = card.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    const tip = card.locator('canvas + div.card').first();
    await expect(tip).toBeHidden();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('热力缩略 canvas 无 boundingBox');
    // 用 canvas 内部坐标派发 mousemove（hitThumb 用 e.clientX - rect.left），
    // 逐点扫描直到命中色块；这样不依赖 Playwright 鼠标坐标与缩略图兜底尺寸的偏差
    const hit = await canvas.evaluate((c) => {
      const tipEl = c.nextElementSibling as HTMLElement;
      const r = c.getBoundingClientRect();
      for (let ix = 1; ix <= 20; ix += 1) {
        for (let iy = 1; iy <= 15; iy += 1) {
          const x = r.left + (r.width * ix) / 21;
          const y = r.top + (r.height * iy) / 16;
          c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
          if (tipEl.style.display === 'block') return true;
        }
      }
      return false;
    });
    expect(hit, '应至少一个采样点命中热力色块').toBe(true);
    await expect(tip).toContainText(/成交额/);
    await canvas.evaluate((c) => c.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true })));
    await expect(tip).toBeHidden({ timeout: 10_000 });
  },
  /** P02 竖分隔条 pointer 拖拽改变窗格宽度 */
  splitResize: async (page) => {
    await openPage(page, 'layout');
    const split = page.locator('.pane__split.is-v').first();
    await expect(split).toBeVisible({ timeout: 15_000 });
    const pane = page.locator('.pane').first();
    const before = await pane.boundingBox();
    const box = await split.boundingBox();
    if (!box || !before) throw new Error('分隔条或窗格无 boundingBox');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await pane.boundingBox();
    expect(after, '拖拽后窗格宽度应变化').not.toEqual(before);
  },
  /** P03/P11 布局页表行双击进入个股（table.A02 与 layout.A08 同源） */
  layoutRowDbl: async (page) => {
    // 用真实数据：布局默认「列表 K 线」窗格自带行，mock 会让 getQuotes 契约失配
    await openPage(page, 'layout');
    const listPane = page.locator('.pane').filter({
      has: page.locator('.pane__title').filter({ hasText: '列表 K 线' }),
    }).first();
    const row = listPane.locator('.tbl tbody tr').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    // 用真实双击手势（不是 dispatchEvent），验证单击延迟 + 双击取消的修复
    await row.dblclick();
    await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
  },
  /** P04 布局页表行拖拽到另一窗格 */
  layoutRowDrag: async (page) => {
    await page.route('**/api/quotes*', (route) => route.fulfill({ json: ROWS.items }));
    await openPage(page, 'layout');
    const rows = page.locator('.pane .tbl tbody tr');
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    const panes = page.locator('.pane');
    const n = await panes.count();
    expect(n, '拖拽需要至少两个窗格').toBeGreaterThan(1);
    const name = (await rows.first().textContent() ?? '').slice(0, 12);
    await rows.first().dragTo(panes.nth(n - 1));
    await expect.poll(async () => panes.nth(n - 1).textContent(), { timeout: 10_000 }).toContain(name.slice(0, 4));
  },
  /** P05 左轨磁贴拖入布局窗格 */
  tileDrag: async (page) => {
    await openPage(page, 'layout');
    const target = page.locator('.pane').first();
    const before = await target.locator('.pane__title').first().textContent();
    await page.locator('.shl__tile[data-page="quotes"]').dragTo(target);
    await expect.poll(() => target.locator('.pane__title').first().textContent(), { timeout: 10_000 }).not.toBe(before);
  },
  /** P06 RRG 分析 2D 轨迹 resize */
  raResize: async (page) => {
    await openPage(page, 'rrgAnalytics');
    await page.locator('.seg button').filter({ hasText: '2D 轨迹' }).first().click();
    // 页面有 4 个视图容器，仅当前视图可见；用 :visible 避免取到隐藏 canvas
    await expectResizeRepaint(page, '.ra-view:visible .ra-canvas');
  },
  /** P07 资金流向四象限 resize */
  cfResize: async (page) => {
    await openPage(page, 'capitalFlow');
    await expectResizeRepaint(page, '.cf-view .cf-canvas');
  },
  /** P08 个股 K线 resize */
  stockResize: async (page) => {
    await openStock(page);
    await expectResizeRepaint(page, '.stock__chart canvas');
  },
  /** P09 节奏页涨停梯队行双击进入个股 */
  rhythmRowDbl: async (page) => {
    await page.route('**/api/market-rhythm*', (route) => route.fulfill({ json: RHYTHM }));
    await openPage(page, 'rhythm');
    const row = page.locator('.card:has-text("涨停梯队") table.tbl tbody tr').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.dblclick();
    await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
  },
  /** P10 投研行业全景成分股双击进入个股 */
  researchRowDbl: async (page) => {
    await page.route('**/api/research/industry*', (route) => route.fulfill({ json: PANORAMA }));
    await openPage(page, 'research');
    await page.locator('button').filter({ hasText: '行业全景' }).first().click();
    const row = page.locator('.tbl tbody tr:has(.tbl__code)').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.dblclick();
    await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
  },
  /** P11 公共表格行双击回调（与 P03 同源，额外断言选中态） */
  tableRowDbl: async (page) => {
    await openPage(page, 'layout');
    const listPane = page.locator('.pane').filter({
      has: page.locator('.pane__title').filter({ hasText: '列表 K 线' }),
    }).first();
    const row = listPane.locator('.tbl tbody tr').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.dblclick();
    await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.shl__vtab').filter({ hasText: '个股详情' })).toBeVisible({ timeout: 10_000 });
  },
  /** P12 交易台内嵌 K线双击历史分时弹窗 */
  histMinute: async (page) => {
    await openDesk(page);
    await page.locator('.td-chart svg').first().dblclick();
    // IMP-005：按 data-testid 精确命中 K线画布
    await expect(page.locator('[data-testid="td-kline-canvas"]')).toBeVisible({ timeout: 20_000 });
    const canvas = page.locator('[data-testid="td-kline-canvas"]');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('K线 canvas 无 boundingBox');
    await page.mouse.dblclick(box.x + box.width * 0.6, box.y + box.height * 0.5);
    await expect(page.locator('.modal-mask')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.modal-mask')).toContainText(/历史分时/);
    await page.locator('.modal-mask button[aria-label="关闭"]').first().click();
  },
};

for (const item of DATA.cases) {
  test(`${item.id} ${item.title}`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    try {
      await ACTIONS[item.action](page);
    } catch (exc) {
      // 记录上下文后原样抛出，禁止吞异常造成假绿
      console.error(`[${item.id}] ${item.title} 指针交互失败：${exc instanceof Error ? exc.message : String(exc)}`);
      throw exc;
    }
    expect(errors, `${item.id} 不应出现 JS 错误`).toEqual([]);
  });
}
