import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

/**
 * 全站 E2E 测试配置
 * ------------------------------------------------------------------
 * 目标：覆盖 23 个页面、导航、按钮、弹窗、图表、表头排序。
 * 前置：先在另一个终端启动 `npm run start`（serve-dist 模式，端口 8787）。
 *
 * 浏览器复用本机已安装的 chromium，避免重复下载。
 */
const candidates = [
  'C:/Users/ht182/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe',
  'C:/Users/ht182/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe',
];
const executablePath = candidates.find((p) => existsSync(p));

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // 共享同一个后端与登录态，串行更稳定
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8787',
    // 不保留 trace：IDE 的 safe-delete guard 会拦截 Playwright 清理临时 zip，
    // 导致测试末段报 SAFE_DELETE_BULK_CONFIRM_REQUIRED（与被测功能无关）
    trace: 'off',
    screenshot: 'off',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
  },
});
