/**
 * IMP-004 第四批 B 组：backtest/stock/drawing/agent/dtExtra/dtMarket/tradeDeskTools 共 16 项。
 * 数据驱动：e2e/data/imp004-batch4b.json；矩阵登记：test-cases-batch14.json。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp004-batch4b.json'), 'utf-8')) as { cases: Case[] };
const LIST = JSON.parse(readFileSync(join(HERE, 'data', 'fixtures', 'list-controlled.json'), 'utf-8')) as { total: number; items: Record<string, unknown>[] };
const STOCK = LIST.items[0] as { secid: string; code: string; name: string };
const NEWS = [{ id: 'ART123', secid: STOCK.secid, title: '受控公告', publishedAt: '2026-12-04', source: '公司公告', tags: [], summary: '' }];
const ANNOUNCEMENT = { title: '受控公告', date: '2026-12-04', content: '正文', pdf_url: '', error: '' };
/** 回测结果：7 列逐笔交易 + 可用于排序/重跑的统计 */
const BT_STATS = { totalReturn: 10, annualReturn: 12, maxDrawdown: 5, winRate: 50, profitFactor: 1.5, tradeCount: 2, sharpe: 1.2, finalCapital: 11000 };
const BT_TRADES = [
  { date: '2026-01-02', side: 'buy', price: 10, shares: 100, amount: 1000, fee: 1, reason: '买入信号' },
  { date: '2026-01-03', side: 'sell', price: 11, shares: 100, amount: 1100, fee: 1, reason: '卖出信号' },
];
const BT_EQUITY = [{ date: '2026-01-02', value: 10000 }, { date: '2026-01-03', value: 11000 }];
const BACKTEST = { trades: BT_TRADES, equity: BT_EQUITY, stats: BT_STATS, diagnostics: null };
/** S06 专用：0 成交 + 有信号 + 建议资金，触发「按建议资金重跑」chip */
const BACKTEST_RERUN = {
  trades: [], equity: BT_EQUITY, stats: BT_STATS,
  diagnostics: { buySignals: 1, suggestedCapital: 1200, minLotCost: 1000, strategy: 'MA', strategyType: 'ma', paramsSource: 'default' },
};

/** 登录并进入左轨页面 */
async function openPage(page: Page, id: string): Promise<void> {
  await loginPro(page);
  await page.locator(`.shl__tile[data-page="${id}"]`).click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

/** 登录 → 搜索进入个股 */
async function openStockPage(page: Page): Promise<void> {
  await loginPro(page);
  await page.locator('input[placeholder="搜索代码 / 名称 / 拼音"]').fill(STOCK.code);
  await page.locator('.shl__searchpop button.shl__searchrow').first().click();
  await expect(page.locator('.stock__tabs')).toBeVisible({ timeout: 20_000 });
}

/** mock 回测接口 */
async function mockBacktest(page: Page, data = BACKTEST): Promise<void> {
  await page.route('**/api/backtest**', (route) => route.fulfill({ json: data }));
}

const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** S01 逐笔交易 7 列 */
  btTradesCols: async (page) => {
    await mockBacktest(page);
    await openPage(page, 'backtest');
    await page.getByRole('button', { name: '开始回测' }).first().click();
    const card = page.locator('.card').filter({ hasText: '逐笔交易' }).first();
    await expect(card.locator('table.tbl thead th')).toHaveCount(7, { timeout: 15_000 });
  },
  /** S02 标的 chip */
  btSymbolChip: async (page) => {
    await page.route('**/api/search**', (route) => route.fulfill({ json: [STOCK] }));
    await openPage(page, 'backtest');
    const input = page.locator('input[placeholder="输入代码 / 名称 / 拼音搜索"]').first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill(STOCK.code);
    await page.waitForTimeout(400);
    const chip = page.locator('.chip').filter({ hasText: STOCK.name }).first();
    await expect(chip).toBeVisible({ timeout: 10_000 });
    await chip.click();
    await expect(page.locator('span.tag')).toContainText(STOCK.code, { timeout: 10_000 });
  },
  /** S03 AI 生成策略 */
  btAiGenerate: async (page) => {
    await page.route('**/api/agent/tscript**', (route) => route.fulfill({ json: { code: 'MA5:=MA(C,5);', explanation: '受控策略' } }));
    await openPage(page, 'backtest');
    const btn = page.getByRole('button', { name: 'AI 生成' }).first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    const prompt = page.locator('input[placeholder*="自然语言描述策略"]').first();
    if (await prompt.count()) await prompt.fill('20日线金叉');
    await btn.click();
    await expect(page.locator('textarea').first()).toHaveValue(/MA5/, { timeout: 15_000 });
  },
  /** S04 开始回测 */
  btStart: async (page) => {
    await mockBacktest(page);
    await openPage(page, 'backtest');
    const btn = page.getByRole('button', { name: '开始回测' }).first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
    await expect(page.locator('.card').filter({ hasText: '逐笔交易' }).first()).toBeVisible({ timeout: 15_000 });
  },
  /** S05 表头排序 */
  btSort: async (page) => {
    await mockBacktest(page);
    await openPage(page, 'backtest');
    await page.getByRole('button', { name: '开始回测' }).first().click();
    const th = page.locator('th[role="button"][aria-sort]').first();
    await expect(th).toBeVisible({ timeout: 15_000 });
    const before = await th.getAttribute('aria-sort');
    await th.click();
    await expect.poll(() => th.getAttribute('aria-sort')).not.toBe(before);
  },
  /** S06 建议资金重跑 */
  btRerun: async (page) => {
    await mockBacktest(page, BACKTEST_RERUN);
    await openPage(page, 'backtest');
    await page.getByRole('button', { name: '开始回测' }).first().click();
    const chip = page.locator('span.chip').filter({ hasText: /按建议资金.*重跑/ }).first();
    await expect(chip).toBeVisible({ timeout: 15_000 });
    await chip.click();
    await expect(page.locator('input[aria-label="初始资金"]')).toHaveValue('1200', { timeout: 10_000 });
  },
  /** S07 个股迷你表 */
  stockMiniTables: async (page) => {
    await openStockPage(page);
    await expect(page.locator('.stock__side table.tbl--mini').first()).toBeVisible({ timeout: 15_000 });
  },
  /** S08 个股 K线下拉 */
  stockSelects: async (page) => {
    await openStockPage(page);
    for (const label of ['K 线周期', '复权方式', 'K 线样式']) {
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
  /** S09 个股脚本指标弹窗 */
  stockScript: async (page) => {
    await openStockPage(page);
    await page.getByRole('button', { name: '脚本指标' }).first().click();
    await expect(page.locator('.modal__title').filter({ hasText: /脚本指标/ })).toBeVisible({ timeout: 15_000 });
  },
  /** S10 个股自选切换 */
  stockWatch: async (page) => {
    await openStockPage(page);
    const btn = page.getByRole('button', { name: /加入自选|移出自选/ }).first();
    await expect(btn).toBeVisible({ timeout: 15_000 });
    const before = await btn.textContent();
    await btn.click();
    await expect.poll(() => btn.textContent()).not.toBe(before);
  },
  /** S11 绘图工具 chip */
  drawingTool: async (page) => {
    await openPage(page, 'drawing');
    const chip = page.locator('.shl__page .chip').filter({ hasText: '直线' }).first();
    await expect(chip).toBeVisible({ timeout: 15_000 });
    await chip.click();
    await expect(chip).toHaveClass(/is-on/);
  },
  /** S12 Agent 保存为脚本指标 */
  agentSaveScript: async (page) => {
    await page.route('**/api/agent/chat**', (route) => route.fulfill({ json: { reply: '```tscript\nMA5:=MA(C,5);\n```', tools: [] } }));
    await loginPro(page);
    await page.locator('.shl__act[title="Agent 对话"]').first().click();
    const drawer = page.locator('.drawer').filter({ has: page.locator('.agent__input') }).first();
    const input = drawer.locator('textarea').first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill('写一个均线指标');
    await drawer.getByRole('button', { name: '发送' }).click();
    const save = page.getByRole('button', { name: '保存为脚本指标并上图' }).first();
    await expect(save).toBeVisible({ timeout: 15_000 });
    await save.click();
    // 保存后按钮所在卡片给出反馈：toast 或「已保存」文案，二选一即可
    await expect(page.locator('#toast-layer .toast, .msg--bot').filter({ hasText: /图上|保存/ }).first()).toBeVisible({ timeout: 10_000 });
  },
  /** S13 个股扩展 sparkline（源码实际 2 处，非基线的 3 处） */
  dtExtraSparkline: async (page) => {
    await page.route('**/api/deepthink/shareholders**', (route) => route.fulfill({ json: { total: 200000, trend: [
      { date: '2026-09', holders: 190000, change_pct: 1 }, { date: '2026-10', holders: 200000, change_pct: 5 },
      { date: '2026-11', holders: 205000, change_pct: 2.5 }, { date: '2026-12', holders: 210000, change_pct: 2.4 },
    ] } }));
    await page.route('**/api/deepthink/north**', (route) => route.fulfill({ json: { latest_date: '2026-12-03', holdings: 5000, rows: [
      { date: '2026-11-25', holdings: 4800, hold_value: 1e8, ratio: 4, change_pct: 1 },
      { date: '2026-12-03', holdings: 5000, hold_value: 1.1e8, ratio: 4.4, change_pct: 4 },
    ] } }));
    await openStockPage(page);
    await expect(page.locator('.stock__side svg polyline, .stock__side svg polygon').first()).toBeVisible({ timeout: 15_000 });
  },
  /** S14 公告弹窗遮罩关闭 */
  dtExtraMaskClose: async (page) => {
    await page.route('**/api/news**', (route) => route.fulfill({ json: NEWS }));
    await page.route('**/api/deepthink/announcement**', (route) => route.fulfill({ json: ANNOUNCEMENT }));
    await openStockPage(page);
    await page.locator('.stock__news[title="点击查看公告正文"]').first().click();
    const mask = page.locator('.modal-mask');
    await expect(mask).toBeVisible({ timeout: 15_000 });
    await mask.evaluate((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await expect(mask).toHaveCount(0);
  },
  /** S15 近5日主力 SVG */
  dtMarketSvg: async (page) => {
    await page.route('**/api/deepthink/full**', (route) => route.fulfill({ json: { day5_funds: [1, 2, 3, 4, 5] } }));
    await openStockPage(page);
    await expect(page.locator('.card').filter({ hasText: '近5日主力' }).locator('svg').first()).toBeVisible({ timeout: 15_000 });
  },
  /** S16 交易台资金流明细 6 列 */
  deskFundDetail: async (page) => {
    await page.route('**/api/deepthink/quote_detail**', (route) => route.fulfill({ json: {
      code: 'sh600519',
      fund: [
        { t: '10:00', main: 100, super_big: 50, big: 30, mid: 10, small: 10 },
        { t: '10:05', main: -50, super_big: -20, big: -20, mid: -5, small: -5 },
      ],
    } }));
    await openStockPage(page);
    await page.locator('.stock__tabs button[data-view="desk"]').click();
    await page.locator('.td-desk').first().click({ button: 'right' });
    await page.locator('.td-ctx-menu .td-ctx-item').filter({ hasText: '资金流明细' }).first().click();
    await expect(page.locator('.modal-mask table.wl-table thead th')).toHaveCount(6, { timeout: 15_000 });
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
