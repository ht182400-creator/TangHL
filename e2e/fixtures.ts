/**
 * 可复用测试夹具与断言工具。
 * ------------------------------------------------------------------
 * 设计依据：Playwright 官方最佳实践（测试用户可见行为、测试隔离、fixtures、参数化、
 * Web-first 断言）与契约测试（先验证 API 数值口径，再做端到端数值一致性）。
 * 所有新增 L2 用例必须复用本文件，禁止在 spec 里重复造轮子。
 */
import { test as base, expect, Locator, Page } from '@playwright/test';
import { loginPro } from './helpers';

/** 项目自定义夹具：已登录 Ultra 的独立页面 */
export type StudioFixtures = {
  studioPage: Page;
};

export const test = base.extend<StudioFixtures>({
  /** 每个测试独立登录，Playwright 默认每个测试独立 context，天然隔离 localStorage */
  studioPage: async ({ page }, use) => {
    await loginPro(page);
    await use(page);
  },
});

export { expect };

/** 规则操作符 */
export type RuleOp =
  | 'eq' | 'type' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'between' | 'exists' | 'len_min' | 'each' | 'cross_gte' | 'nullable_number';

/** 数据驱动的契约断言规则 */
export interface Rule {
  path: string;
  op: RuleOp;
  value?: unknown;
  min?: number;
  max?: number;
  rules?: Rule[];
  other?: string;
}

/**
 * 按点路径取值（支持数组下标，如 `items.0.price`）。
 * @param data 根数据
 * @param path 点路径
 * @returns 字段值，不存在返回 undefined
 */
export function getPath(data: unknown, path: string): unknown {
  // 空路径表示根本身，用于 each / len_min 直接断言数组
  if (!path) return data;
  return path.split('.').reduce<unknown>((cur, key) => {
    if (cur === null || cur === undefined) return undefined;
    return (cur as Record<string, unknown>)[key];
  }, data);
}

/**
 * 执行一组数据驱动规则，返回全部失败原因（不提前中断，便于一次看全）。
 * @param data 被断言数据
 * @param rules 规则列表
 * @param prefix 失败信息前缀
 * @returns 失败原因数组
 */
export function evaluateRules(data: unknown, rules: Rule[], prefix = ''): string[] {
  const failures: string[] = [];
  for (const rule of rules) {
    const actual = getPath(data, rule.path);
    const label = `${prefix}${rule.path}`;
    switch (rule.op) {
      case 'exists':
        if (actual === undefined || actual === null) failures.push(`${label} 不存在`);
        break;
      case 'type':
        if (typeof actual !== rule.value) failures.push(`${label} 类型应为 ${String(rule.value)}，实际 ${typeof actual}`);
        break;
      case 'eq':
        if (actual !== rule.value) failures.push(`${label} 应等于 ${JSON.stringify(rule.value)}，实际 ${JSON.stringify(actual)}`);
        break;
      case 'gt':
        if (typeof actual !== 'number' || !(actual > Number(rule.value))) failures.push(`${label} 应大于 ${String(rule.value)}，实际 ${String(actual)}`);
        break;
      case 'gte':
        if (typeof actual !== 'number' || !(actual >= Number(rule.value))) failures.push(`${label} 应不小于 ${String(rule.value)}，实际 ${String(actual)}`);
        break;
      case 'lt':
        if (typeof actual !== 'number' || !(actual < Number(rule.value))) failures.push(`${label} 应小于 ${String(rule.value)}，实际 ${String(actual)}`);
        break;
      case 'lte':
        if (typeof actual !== 'number' || !(actual <= Number(rule.value))) failures.push(`${label} 应不大于 ${String(rule.value)}，实际 ${String(actual)}`);
        break;
      case 'between':
        if (typeof actual !== 'number' || actual < Number(rule.min) || actual > Number(rule.max)) {
          failures.push(`${label} 应在 [${String(rule.min)}, ${String(rule.max)}]，实际 ${String(actual)}`);
        }
        break;
      case 'len_min':
        if (!Array.isArray(actual) || actual.length < Number(rule.value)) {
          failures.push(`${label} 长度应至少 ${String(rule.value)}，实际 ${Array.isArray(actual) ? actual.length : '非数组'}`);
        }
        break;
      case 'each':
        if (!Array.isArray(actual)) {
          failures.push(`${label} 应为数组`);
        } else {
          actual.forEach((item, i) => {
            failures.push(...evaluateRules(item, rule.rules ?? [], `${label}[${i}].`));
          });
        }
        break;
      case 'cross_gte':
        if (typeof actual !== 'number' || typeof getPath(data, rule.other ?? '') !== 'number'
          || actual < Number(getPath(data, rule.other ?? ''))) {
          failures.push(`${label} 应不小于 ${rule.other}`);
        }
        break;
      case 'nullable_number':
        // 行情字段允许缺失（null），但不允许字符串/对象等第三种形态
        if (actual !== null && (typeof actual !== 'number' || !Number.isFinite(actual))) {
          failures.push(`${label} 应为有限数字或 null，实际 ${typeof actual}: ${JSON.stringify(actual)}`);
        }
        break;
      default:
        failures.push(`${label} 未知操作符 ${rule.op}`);
    }
  }
  return failures;
}

/**
 * 从用户可见文本中解析数值（去千分位，取第一个数字）。
 * @param text 页面文本
 * @returns 数值，无法解析返回 NaN
 */
export function numericFromText(text: string): number {
  const matched = text.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return matched ? Number(matched[0]) : NaN;
}

/**
 * 断言元素文本中的数值与期望值一致（Web-first，自动重试）。
 * @param locator 目标元素
 * @param expected 期望数值
 * @param tolerance 允许误差
 */
export async function expectNumericText(locator: Locator, expected: number, tolerance = 0.005): Promise<void> {
  await expect.poll(
    async () => Math.abs(numericFromText(await locator.innerText()) - expected),
    { timeout: 10_000, intervals: [200, 500] },
  ).toBeLessThanOrEqual(tolerance);
}
