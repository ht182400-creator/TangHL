/**
 * 功能点矩阵 E2E：按 roadmap/test-matrix/function-points.json 的声明逐项补齐。
 * ------------------------------------------------------------------
 * 覆盖四个层次：
 *   L0 控件全集存在性（不再只测几个代表按钮）
 *   L1 分段/下拉/弹窗等交互后状态变化
 *   L2 保存、新增、导出等业务结果
 *   L3 权限门控、网络失败、空输入、超长输入
 */
import { test, expect, Page } from '@playwright/test';
import { collectErrors, loginPro } from './helpers';

/** 页面控件声明表：每项来自静态审计的功能点清单 */
const CONTROLS: [string, string[]][] = [
  ['home', ['完整热力图', '刷新']],
  ['quotes', ['列设置', '上一页', '下一页']],
  ['screener', ['添加条件', '刷新行情', '用 Agent 生成条件']],
  ['alerts', ['添加警报']],
  // 注意：动态文本控件（如 rrg「▶ 回放 / ❚❚ 暂停」、热力图点击后「打开详情」）不在此表，交由行为用例覆盖
  // heatmap 的「成交额」同时出现在成交额/成交量与涨跌/成交额两组，文本相同只声明一次
  ['heatmap', ['榜单', '面积', '行业', '概念', '全部', '成交额', '成交量', '合计', '均值', '平方根', '对数', '等权', '涨跌', '刷新']],
  ['rrg', ['综合', '均匀', '涨幅', '振幅', '成交额', '0.5x', '1x', '2x', '4x', '日', '周', '30分', '5分', '刷新']],
  ['rrgAnalytics', ['统计表', '时间矩阵', '2D 轨迹', '3D 轨迹', '强度', 'RS', '跨象限', '近期变化', '路径', '综合', '均匀', '涨幅', '振幅', '成交额', '日', '周', '30分', '5分', '0.5x', '1x', '2x', '4x', '重置视角', '刷新']],
  ['capitalFlow', ['四象限', '资金热力', '背离榜', '明细表', '行业', '概念', '刷新']],
  ['notes', ['保存', '新建', '删除']],
  ['news', ['查询']],
  ['research', ['行业图谱', '行业全景', '板块龙头', '智能检索', '检索']],
  ['backtest', ['均线金叉', 'MACD', 'KDJ', 'RSI', '突破', '布林', 'AI 生成', '开始回测', '刷新结果']],
  ['drawing', ['撤销', '清空', '浏览', '铅笔', '直线', '箭头', '矩形', '椭圆', '文字', '擦除', '抓取']],
  ['me', ['立即同步', '退出登录', '恢复购买', '按月', '按季 9 折', '按年 8 折', '深色', '浅色']],
];

/** 需要检查画布真的画出了内容的页面；部分页面需先切到含画布的视图 */
const PAINTED_PAGES: [string, string | null][] = [
  ['home', null],
  ['heatmap', '面积'],
  ['layout', null],
  ['rrg', null],
  ['rrgAnalytics', '2D 轨迹'],
  ['capitalFlow', null],
  ['style', null],
  ['drawing', null],
];

/**
 * 打开指定页面并登录 Ultra，返回 JS 错误收集器。
 * @param {Page} page Playwright 页面
 * @param {string} id 页面 id
 * @returns {Promise<string[]>} JS 错误数组
 */
async function openPage(page: Page, id: string): Promise<string[]> {
  const errors = collectErrors(page);
  await loginPro(page);
  // 原 if(tile.count()) 守卫会让磁贴缺失时仍在错误页断言，造成假绿
  const tile = page.locator(`.shl__tile[data-page="${id}"]`);
  await expect(tile, `左轨磁贴 ${id} 应存在`).toBeVisible({ timeout: 10_000 });
  await tile.click();
  await expect(page.locator('.shl__page')).toBeVisible({ timeout: 10_000 });
  return errors;
}

/**
 * 检查页面内是否有可见 canvas 真的绘制了非透明像素。
 * 只检查元素存在是不够的 —— 空白 canvas 同样能通过存在性断言。
 * @param {Page} page Playwright 页面
 * @returns {Promise<boolean>} 是否有画布被实际绘制
 */
async function canvasPainted(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.shl__page canvas')) as HTMLCanvasElement[];
    for (const node of nodes) {
      if (!node.getClientRects().length) continue;
      const ctx = node.getContext('2d');
      if (!ctx) continue;
      const data = ctx.getImageData(0, 0, node.width, node.height).data;
      let nonEmpty = 0;
      // 逐像素采样 alpha 通道，但最多扫描 25 万字节，避免大画布拖慢测试
      const limit = Math.min(data.length, 250_000);
      for (let i = 3; i < limit; i += 4) if (data[i] > 0) nonEmpty += 1;
      if (nonEmpty > 2) return true;
    }
    return false;
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

/* ------------------------ L0：控件全集存在性 ------------------------ */

for (const [id, labels] of CONTROLS) {
  test(`${id}：声明的 ${labels.length} 个控件全部存在`, async ({ page }) => {
    const errors = await openPage(page, id);
    const scope = page.locator('.shl__page');
    for (const label of labels) {
      await expect(scope.getByText(label, { exact: true }).first(), `${id} 缺少控件：${label}`)
        .toHaveCount(1, { timeout: 5_000 });
    }
    expect(errors).toEqual([]);
  });
}

/* ------------------- L0+：画布像素非空（非空白图表） ------------------- */

for (const [id, prepLabel] of PAINTED_PAGES) {
  test(`${id}：图表 canvas 实际绘制了内容`, async ({ page }) => {
    await openPage(page, id);
    if (prepLabel) {
      await page.locator('.shl__page .seg button').filter({ hasText: prepLabel }).first().click();
      await page.waitForTimeout(600);
    }
    await expect.poll(() => canvasPainted(page), { timeout: 10_000, intervals: [500, 1000] })
      .toBe(true);
  });
}

test('行情：列设置浮层内 恢复默认/上移/下移 全部存在', async ({ page }) => {
  await openPage(page, 'quotes');
  await page.getByRole('button', { name: '列设置' }).first().click();
  await expect(page.locator('.colpop')).toBeVisible();
  await expect(page.locator('.colpop button[title="上移"]').first()).toBeVisible();
  await expect(page.locator('.colpop button[title="下移"]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '恢复默认' })).toBeVisible();
});

test('热力图：点击面积色块后出现 打开详情 按钮', async ({ page }) => {
  await openPage(page, 'heatmap');
  await page.locator('.shl__page .seg button').filter({ hasText: '面积' }).first().click();
  // IMP-005：精确命中 treemap 底图（另有交互层/图例两层画布），避免取错画布
  const canvas = page.locator('[data-testid="heatmap-treemap-base"]');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  // 切换面积视图触发 canvas 重绘，等一帧确保色块已落位（原 openPage 有 900ms sleep）
  await page.waitForTimeout(300);
  // 色块是 treemap 动态布局，固定坐标可能全落空。策略：密集网格移动鼠标，
  // 先用 hover 命中（tooltip 出现）确定真实色块中心，再在该点 click。
  const box = await canvas.boundingBox();
  if (!box) throw new Error('热力图画布无 boundingBox');
  const detailBtn = page.getByRole('button', { name: '打开详情' });
  let hit = false;
  for (let gy = 1; gy <= 9 && !hit; gy += 1) {
    for (let gx = 1; gx <= 12 && !hit; gx += 1) {
      const x = box.x + (box.width * gx) / 13;
      const y = box.y + (box.height * gy) / 10;
      await page.mouse.move(x, y);
      await canvas.evaluate((c, pt) => {
        c.dispatchEvent(new MouseEvent('click', {
          bubbles: true, clientX: pt.x, clientY: pt.y,
        }));
      }, { x, y });
      hit = await detailBtn.count() > 0;
    }
  }
  await expect(detailBtn, '点击色块后应出现打开详情').toBeVisible({ timeout: 10_000 });
});

/* ---------------------------- L1：交互行为 ---------------------------- */

test('热力图：切换面积/榜单与权重分段后 is-on 状态同步', async ({ page }) => {
  await openPage(page, 'heatmap');
  for (const label of ['面积', '榜单', '对数', '成交额']) {
    const btn = page.locator('.shl__page .seg button').filter({ hasText: label }).first();
    await btn.click();
    await expect(btn).toHaveClass(/is-on/);
  }
});

test('相对轮动：回放按钮切换为暂停再切回', async ({ page }) => {
  await openPage(page, 'rrg');
  // 页面可能有隐藏的 rrgAnalytics 也含「回放」按钮，限定可见页面作用域避免选错
  const scope = page.locator('.shl__page:visible');
  const play = scope.locator('button').filter({ hasText: /回放/ }).first();
  await expect(play).toBeVisible({ timeout: 10_000 });
  // 等数据加载完成（帧标签从「—」变为具体间隔），否则点击回放只会提示「加载中」
  await expect(scope.locator('.page__sub.num').filter({ hasText: /—/ }).first()).toHaveCount(0, { timeout: 15_000 });
  await play.click();
  const pause = scope.locator('button').filter({ hasText: /暂停/ }).first();
  await expect(pause).toBeVisible();
  await pause.click();
  await expect(scope.locator('button').filter({ hasText: /回放/ }).first()).toBeVisible();
});

test('绘图：工具 chip 切换后 is-on 状态变化', async ({ page }) => {
  await openPage(page, 'drawing');
  const line = page.locator('.shl__page .chip').filter({ hasText: '直线' }).first();
  await line.click();
  await expect(line).toHaveClass(/is-on/);
});

test('我的：主题分段切换改变 html data-theme', async ({ page }) => {
  await openPage(page, 'me');
  const before = await page.locator('html').getAttribute('data-theme');
  const target = before === 'dark' ? '浅色' : '深色';
  await page.locator('.shl__page button').filter({ hasText: target }).first().click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', before ?? '');
});

test('投研：四个 Tab 切换后内容区文本变化', async ({ page }) => {
  await openPage(page, 'research');
  const texts: string[] = [];
  for (const label of ['行业图谱', '行业全景', '板块龙头', '智能检索']) {
    await page.locator('.shl__page .seg button').filter({ hasText: label }).first().click();
    await page.waitForTimeout(400);
    texts.push((await page.locator('.shl__page').innerText()).slice(0, 400));
  }
  expect(new Set(texts).size).toBeGreaterThan(1);
});

/* ---------------------------- L2：业务结果 ---------------------------- */

test('笔记：新建 → 保存 → 列表出现标题 → 删除后消失', async ({ page }) => {
  const errors = await openPage(page, 'notes');
  const title = `E2E-${Date.now()}`;
  await page.locator('input[placeholder="标题"]').fill(title);
  await page.locator('textarea[placeholder="记录你的复盘思路、交易计划与结论…"]').fill('自动化验证内容');
  await page.getByRole('button', { name: '保存' }).click();
  // 外层「我的笔记」容器与条目 card 都含标题，取最后一个即条目本身
  const card = page.locator('.shl__page .card').filter({ hasText: title }).last();
  await expect(card).toBeVisible({ timeout: 10_000 });
  // 删除按钮在「编辑」卡片中，需先点条目把内容载入编辑器
  await card.click();
  await page.locator('.shl__page').getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.shl__page .card').filter({ hasText: title })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('警报：选标的 + 阈值 → 新增 → 删除', async ({ page }) => {
  const errors = await openPage(page, 'alerts');
  await page.locator('input[placeholder="输入代码 / 名称 / 拼音搜索标的"]').fill('000001');
  await expect(page.locator('.picker__row').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('.picker__row').first().click();
  await page.locator('input[aria-label="阈值"]').fill('1');
  await page.locator('input[aria-label="备注（可选）"]').fill('E2E自动化');
  await page.getByRole('button', { name: '添加警报' }).click();
  const card = page.locator('.shl__page .card').filter({ hasText: 'E2E自动化' });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.shl__page .card').filter({ hasText: 'E2E自动化' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('筛选器：添加条件 → 条件行增加 → 删除后恢复', async ({ page }) => {
  await openPage(page, 'screener');
  const sels = page.locator('select[aria-label="筛选字段"]');
  const before = await sels.count();
  await page.getByRole('button', { name: '添加条件' }).click();
  await expect(sels).toHaveCount(before + 1);
  await page.getByRole('button', { name: '删除' }).last().click();
  await expect(sels).toHaveCount(before);
});

test('行情：列设置取消勾选后表头列数减少', async ({ page }) => {
  await openPage(page, 'quotes');
  await page.getByRole('button', { name: '列设置' }).first().click();
  const boxes = page.locator('.colpop__row input[type="checkbox"]');
  await expect(boxes.first()).toBeVisible();
  const before = await page.locator('th').count();
  const target = boxes.nth(Math.min(2, (await boxes.count()) - 1));
  await target.uncheck();
  await expect.poll(async () => page.locator('th').count()).toBeLessThan(before);
});

test('资讯：输入代码查询后正文区从加载态变为结果', async ({ page }) => {
  const errors = await openPage(page, 'news');
  await page.locator('input[placeholder^="输入股票代码"]').fill('000001');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.locator('.shl__page .empty').filter({ hasText: '加载中' })).toBeHidden({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('回测：点击开始回测后空态消失并产出净值画布', async ({ page }) => {
  const errors = await openPage(page, 'backtest');
  await page.locator('input[aria-label="初始资金"]').fill('200000');
  await page.getByRole('button', { name: '开始回测' }).click();
  await expect(page.locator('.canvasbox__empty')).toBeHidden({ timeout: 45_000 });
  await expect.poll(() => canvasPainted(page), { timeout: 10_000, intervals: [500, 1000] }).toBe(true);
  expect(errors).toEqual([]);
});

/* ------------------------- L3：异常与边界 ------------------------- */

test('权限：未登录时 Pro+ 页面显示锁页并可跳到会员方案', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.shl__tile[data-page="backtest"]').click();
  await expect(page.locator('.lock')).toBeVisible({ timeout: 10_000 });
  await page.locator('.lock').getByRole('button', { name: '查看会员方案' }).click();
  await expect(page.locator('.shl__vtab').last()).toContainText('我的');
});

test('网络异常：API 全部失败时页面不抛 JS 错误', async ({ page }) => {
  const errors = collectErrors(page);
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
  await page.locator('.shl__tile[data-page="quotes"]').click();
  await page.waitForTimeout(1500);
  await expect(page.locator('.shl__page')).toBeVisible();
  expect(errors).toEqual([]);
});

test('空输入：资讯查询空代码不抛错', async ({ page }) => {
  const errors = await openPage(page, 'news');
  await page.getByRole('button', { name: '查询' }).click();
  await page.waitForTimeout(800);
  expect(errors).toEqual([]);
});

test('超长输入：搜索 500 字符不抛错且不卡死', async ({ page }) => {
  const errors = await openPage(page, 'quotes');
  const input = page.locator('input[placeholder="搜索代码或名称"]').first();
  await input.fill('昆船智能'.repeat(125));
  await page.waitForTimeout(800);
  await expect(page.locator('.shl__page')).toBeVisible();
  expect(errors).toEqual([]);
});

test('非法数值：回测初始资金填 0 后点击不抛错', async ({ page }) => {
  const errors = await openPage(page, 'backtest');
  await page.locator('input[aria-label="初始资金"]').fill('0');
  await page.getByRole('button', { name: '开始回测' }).click();
  await page.waitForTimeout(600);
  expect(errors).toEqual([]);
});
