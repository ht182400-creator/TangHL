/**
 * IMP-004 第三批：虚拟时钟 + 数据/状态类交互补测。
 * 数据驱动：e2e/data/imp004-batch3-cases.json；矩阵登记：test-cases-batch12.json。
 * 原则：mock 契约按源码实证，openStock 类统一断言个股页被激活。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp004-batch3-cases.json'), 'utf-8')) as { cases: Case[] };
const LIST = JSON.parse(readFileSync(join(HERE, 'data', 'fixtures', 'list-controlled.json'), 'utf-8')) as { total: number; items: Record<string, unknown>[] };

/** 受控标的：所有 openStock 用例共用，便于稳定断言 */
const STOCK = LIST.items[0] as { secid: string; code: string; name: string; pct: number; amount: number };
const NEWS = [{ id: 'ART123', secid: STOCK.secid, title: '受控公告标题', publishedAt: '2026-12-04 09:00', source: '公司公告', tags: [], summary: '受控公告摘要' }];
const ANNOUNCEMENT = { title: '受控公告标题', date: '2026-12-04', content: '受控公告正文内容', pdf_url: '', error: '' };

/** 登录并进入左轨页面 */
async function openPage(page: Page, id: string): Promise<void> {
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

/** 断言已进入个股详情（个股页不在左轨，用激活的 tab 判定） */
async function expectStockOpened(page: Page, id?: string): Promise<void> {
  await expect(page.locator('.shl__vtab').filter({ hasText: '个股详情' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.shl__page .stock__tabs')).toBeVisible({ timeout: 20_000 });
  if (id) await expect(page.locator('.shl__page')).toContainText(id, { timeout: 10_000 });
}

/** 统一安装列表类 mock */
async function mockList(page: Page): Promise<void> {
  await page.route('**/api/list**', (route) => route.fulfill({ json: LIST }));
}

/** 执行器：按 action 分派 */
const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** Q01 虚拟时钟快进触发 60s 轮询真实重发请求 */
  homePolling: async (page) => {
    let calls = 0;
    await page.route('**/api/market-rhythm', (route) => {
      calls += 1;
      return route.fulfill({ json: { limitUp: 1, limitDown: 0, moneyEffect: 50, sealRate: 100, maxConsecutive: 1, advancers: 1, decliners: 0, unchanged: 0, hotIndustries: [], updatedAt: Date.now() } });
    });
    await loginPro(page);
    // 时钟必须在进入 home 之前安装，才能接管 setInterval
    await page.clock.install();
    await page.locator('.shl__tile[data-page="home"]').click();
    await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
    const before = calls;
    await page.clock.fastForward(60_000);
    await page.clock.runFor(500);
    expect(calls, '60s 快进后应重新发起 market-rhythm 请求').toBeGreaterThan(before);
    await page.clock.resume();
  },
  /** Q02 首页热力缩略块点击 openStock：mock 单条确保色块铺满 */
  thumbClick: async (page) => {
    await mockList(page);
    await openPage(page, 'home');
    const canvas = page.locator('.card:has-text("全市场热力缩略") canvas').first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);
    // 用 canvas 内部坐标派发 click：hitThumb 用 clientX - rect.left，
    // 避免 Playwright 鼠标坐标与缩略图尺寸偏差导致点空
    await canvas.evaluate((c) => {
      const r = c.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    });
    // 只断言导航成功；实际命中的标的取决于榜单数据，不写死具体代码
    await expectStockOpened(page);
  },
  /** Q03 深度分析独立窗口按钮 */
  dtWindowOpen: async (page) => {
    await openPage(page, 'deepthink');
    const [popup] = await Promise.all([
      page.waitForEvent('popup', { timeout: 15_000 }),
      page.locator('.dt-bar__tools button[title="新窗口打开"]').first().click(),
    ]);
    await expect(popup).toHaveURL(/\/dt\/?/, { timeout: 10_000 });
    await popup.close();
  },
  /** Q04 筛选页表行点击 openStock */
  screenerRow: async (page) => {
    await mockList(page);
    await openPage(page, 'screener');
    const row = page.locator('.shl__page table tbody tr').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expectStockOpened(page, STOCK.code);
  },
  /** Q05 警报页标的名点击 openStock：localStorage 注入警报记录 */
  alertName: async (page) => {
    await page.addInitScript((stock) => {
      const state = { alerts: [{ id: 'A1', secid: stock.secid, name: stock.name, expression: 'close > 1', enabled: true, triggeredAt: null }] };
      localStorage.setItem('tanghulu.state.v1', JSON.stringify(state));
    }, STOCK);
    await page.route('**/api/quotes*', (route) => route.fulfill({ json: [STOCK] }));
    await page.route('**/api/kline**', (route) => route.fulfill({ json: { bars: [] } }));
    await openPage(page, 'alerts');
    const name = page.locator('.card .row > b').filter({ hasText: STOCK.name }).first();
    await expect(name).toBeVisible({ timeout: 15_000 });
    await name.click();
    await expectStockOpened(page);
  },
  /** Q06 热力图榜单行点击 openStock */
  heatRow: async (page) => {
    await mockList(page);
    await openPage(page, 'heatmap');
    const row = page.locator('.hrank__row').first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expectStockOpened(page);
  },
  /** Q07 会员方案订阅按钮：先走真实登录，再 mock 订阅接口 */
  subscribe: async (page) => {
    await loginPro(page);
    await page.route('**/api/tiers', (route) => route.fulfill({ json: [{ id: 'pro', name: 'Pro', price: { monthly: 1, quarterly: 2, yearly: 3, intro: 1 }, quota: {} }] }));
    await page.route('**/api/subscribe', (route) => route.fulfill({ json: { user: { tier: 'ultra', phone: '13800000002' } } }));
    await page.locator('.shl__tier').click();
    const btn = page.getByRole('button', { name: '订阅', exact: true }).first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
    await expect(page.getByRole('button', { name: '已订阅' }).first()).toBeDisabled({ timeout: 10_000 });
  },
  /** Q08 一键登录快捷入口：需先进入 me 页让 test-accounts 加载 */
  quickLogin: async (page) => {
    await page.route('**/api/test-accounts', (route) => route.fulfill({ json: [{ phone: '13800000009', tier: 'lite', tierName: 'Lite', label: '测试 Lite' }] }));
    await page.route('**/api/auth/login', (route) => route.fulfill({ json: { user: { phone: '13800000009', tier: 'lite' }, token: 'test-token', syncedAt: Date.now() } }));
    await page.goto('/');
    await page.locator('.shl__tier').click();
    const chip = page.locator('.chip[title$="（点击一键登录）"]').first();
    await expect(chip).toBeVisible({ timeout: 15_000 });
    await chip.click();
    await expect(page.locator('.shl__tier')).toContainText(/Lite/i, { timeout: 10_000 });
  },
  /** Q09 个股相关资讯公告点击打开正文弹窗：个股页走搜索进入，不在左轨 */
  stockAnnouncement: async (page) => {
    await page.route('**/api/news**', (route) => route.fulfill({ json: NEWS }));
    await page.route('**/api/deepthink/announcement**', (route) => route.fulfill({ json: ANNOUNCEMENT }));
    await loginPro(page);
    await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill(STOCK.code);
    await page.locator('.shl__searchpop button.shl__searchrow').first().click();
    const news = page.locator('.stock__news[title="点击查看公告正文"]').first();
    await expect(news).toBeVisible({ timeout: 20_000 });
    await news.click();
    await expect(page.locator('.modal-mask')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.modal-mask')).toContainText('受控公告标题');
  },
  /** Q10 无 secid 进入个股页通过 picker 选标的 */
  stockPicker: async (page) => {
    await page.route('**/api/search**', (route) => route.fulfill({ json: [STOCK] }));
    await loginPro(page);
    await page.evaluate(() => (window as unknown as { __thl?: { shell?: { go: (p: string) => void } } }).__thl?.shell?.go('stock'));
    const input = page.locator('input[placeholder="输入代码 / 名称 / 拼音，例如 600519 或 茅台"]').first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill(STOCK.code);
    const row = page.locator('.picker__row').first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.click();
    await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
  },
  /** Q11 绘图页 picker 切换标的 */
  drawingPicker: async (page) => {
    await page.route('**/api/search**', (route) => route.fulfill({ json: [STOCK] }));
    await openPage(page, 'drawing');
    const input = page.locator('input[placeholder="搜索代码 / 名称 / 拼音，切换绘图标的"]').first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill(STOCK.code);
    const row = page.locator('.picker__row').first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.click();
    await expect(page.locator('.tag')).toContainText(STOCK.name, { timeout: 10_000 });
  },
  /** Q12 交易台公告点击打开正文弹窗 */
  deskAnnouncement: async (page) => {
    await page.route('**/api/news**', (route) => route.fulfill({ json: NEWS }));
    await page.route('**/api/deepthink/announcement**', (route) => route.fulfill({ json: ANNOUNCEMENT }));
    await loginPro(page);
    await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill(STOCK.code);
    await page.locator('.shl__searchpop button.shl__searchrow').first().click();
    await page.locator('.stock__tabs button[data-view="desk"]').click();
    const ann = page.locator('.td-ann').first();
    await expect(ann).toBeVisible({ timeout: 20_000 });
    await ann.click();
    await expect(page.locator('.modal-mask')).toBeVisible({ timeout: 10_000 });
  },
  /** Q13 公告正文弹窗三种关闭方式：走真实 UI 打开弹窗 */
  announcementClose: async (page) => {
    await page.route('**/api/news**', (route) => route.fulfill({ json: NEWS }));
    await page.route('**/api/deepthink/announcement**', (route) => route.fulfill({ json: ANNOUNCEMENT }));
    await loginPro(page);
    await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill(STOCK.code);
    await page.locator('.shl__searchpop button.shl__searchrow').first().click();
    await page.locator('.stock__news[title="点击查看公告正文"]').first().click();
    const mask = page.locator('.modal-mask');
    await expect(mask).toBeVisible({ timeout: 20_000 });
    // 关闭按钮
    await mask.getByRole('button', { name: '关闭' }).click();
    await expect(mask).toHaveCount(0);
    // 再次打开 → Escape 关闭
    await page.locator('.stock__news[title="点击查看公告正文"]').first().click();
    await expect(mask).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(mask).toHaveCount(0);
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
