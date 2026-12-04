/**
 * IMP-004 第一批：真实未测的常规交互补测（10 项）。
 * 数据驱动：e2e/data/imp004-batch1-cases.json；矩阵登记：test-cases-batch10.json。
 * 原则：只写现有用例确实未执行的交互；已测未登记的项在既有矩阵中补全 covers。
 */
import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, loginPro } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
type Case = { id: string; title: string; page: string; action: string; covers: string[] };
const DATA = JSON.parse(readFileSync(join(HERE, 'data', 'imp004-batch1-cases.json'), 'utf-8')) as { cases: Case[] };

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

/**
 * 检查 canvas 是否真的画出了内容（非全透明）。
 * @param page Playwright 页面
 * @param selector canvas 定位器
 */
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

/** 交互执行器：按案例的 action 分派 */
const ACTIONS: Record<string, (page: Page) => Promise<void>> = {
  /** V01 首页快捷入口跳转 */
  quickLink: async (page) => {
    await page.getByRole('button', { name: '完整热力图' }).first().click();
    await expect(page.locator('.shl__page')).toContainText(/热力|榜单|面积/, { timeout: 10_000 });
  },
  /** V02/V10 通用刷新按钮：点击后容器仍可见且无错误 */
  refreshButton: async (page) => {
    await page.getByRole('button', { name: '刷新', exact: true }).first().click();
    await expect(page.locator('.shl__page')).toBeVisible();
  },
  /** V03 视口变化触发 ResizeObserver 重绘 */
  resizeRedraw: async (page) => {
    const canvas = page.locator('.card:has-text("风格相对强弱曲线") canvas').first();
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    const before = await canvas.evaluate((el: HTMLCanvasElement) => el.width);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForTimeout(500);
    const after = await canvas.evaluate((el: HTMLCanvasElement) => el.width);
    expect(after, '视口变窄后 canvas 宽度应重算').not.toBe(before);
    await page.setViewportSize({ width: 1440, height: 900 });
  },
  /** V04 RRG 排名模式分段切换 */
  segSwitch: async (page) => {
    const seg = page.locator('.seg button').filter({ hasText: '均匀' }).first();
    await expect(seg).toBeVisible({ timeout: 10_000 });
    await seg.click();
    await expect(seg).toHaveClass(/is-on/);
  },
  /** V05 RRG 回放 / 暂停按钮状态切换 */
  replay: async (page) => {
    const btn = page.locator('button').filter({ hasText: /回放|暂停/ }).first();
    await expect(btn).toBeVisible({ timeout: 10_000 });
    // startPlay() 在 model 未加载时直接 return；画布绘出内容代表数据已就绪
    await expect.poll(() => canvasPainted(page, '.shl__page canvas'), { timeout: 20_000 }).toBe(true);
    const before = await btn.textContent();
    await btn.click();
    await expect.poll(() => btn.textContent(), { timeout: 5_000 }).not.toBe(before);
    await btn.click();
  },
  /** V06 热力图图例色带 canvas 像素非空 */
  legendCanvas: async (page) => {
    await expect(page.locator('.heat-legend canvas').first()).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => canvasPainted(page, '.heat-legend canvas'), { timeout: 10_000 }).toBe(true);
  },
  /** V07 交易台刷新按钮 */
  deskRefresh: async (page) => {
    await openDesk(page);
    await page.locator('button[title="立即刷新行情"]').first().click();
    await expect(page.locator('.td-desk')).toBeVisible({ timeout: 10_000 });
  },
  /** V08 副图配置弹窗 → 应用 */
  deskApply: async (page) => {
    await openDesk(page);
    await page.getByRole('button', { name: '⚙ 副图' }).first().click();
    await expect(page.locator('.modal-mask')).toBeVisible({ timeout: 10_000 });
    await page.locator('.modal-mask').getByRole('button', { name: '应用' }).click();
    await expect(page.locator('.modal-mask')).toHaveCount(0);
  },
  /** V09 副图配置弹窗 → 取消 */
  deskCancel: async (page) => {
    await openDesk(page);
    await page.getByRole('button', { name: '⚙ 副图' }).first().click();
    await expect(page.locator('.modal-mask')).toBeVisible({ timeout: 10_000 });
    await page.locator('.modal-mask').getByRole('button', { name: '取消' }).click();
    await expect(page.locator('.modal-mask')).toHaveCount(0);
  },
  /** V10 筛选页刷新行情按钮 */
  screenerRefresh: async (page) => {
    await page.getByRole('button', { name: '刷新行情' }).first().click();
    await expect(page.locator('.shl__page')).toBeVisible();
  },
};

for (const item of DATA.cases) {
  test(`${item.id} ${item.title}`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    if (item.page === 'desk') {
      // 交易台用例自行完成登录与导航，避免重复登录
    } else {
      await openPage(page, item.page);
    }
    try {
      await ACTIONS[item.action](page);
    } catch (exc) {
      // 记录失败案例上下文后原样抛出，禁止吞异常造成假绿
      console.error(`[${item.id}] ${item.title} 交互失败：${exc instanceof Error ? exc.message : String(exc)}`);
      throw exc;
    }
    expect(errors, `${item.id} 不应出现 JS 错误`).toEqual([]);
  });
}
