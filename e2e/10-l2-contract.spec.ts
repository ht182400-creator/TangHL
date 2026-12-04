/**
 * L2 契约层：数据驱动验证真实 API 的结构与数值口径。
 * ------------------------------------------------------------------
 * 依据：契约测试思想（前移发现字段/口径破坏）+ Playwright 参数化测试。
 * 特点：不启浏览器、秒级、稳定；不断言易变行情值，只断言结构与口径。
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateRules, Rule } from './fixtures';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = join(HERE, 'data', 'l2-contract-cases.json');

interface ContractCase {
  id: string;
  name: string;
  endpoint: string;
  method?: string;
  expectStatus?: number;
  expectHeader?: { name: string; op: string; value: string };
  rules: Rule[];
}

const cases = (JSON.parse(readFileSync(FILE, 'utf-8')) as { cases: ContractCase[] }).cases;

for (const item of cases) {
  test(`${item.id} ${item.name}`, async ({ request }) => {
    const response = await request.fetch(item.endpoint, { method: item.method ?? 'GET' });
    expect(response.status(), `${item.id} HTTP 状态异常`).toBe(item.expectStatus ?? 200);

    if (item.expectHeader) {
      const header = response.headers()[item.expectHeader.name.toLowerCase()] ?? '';
      expect(header, `${item.id} 响应头 ${item.expectHeader.name}`).toContain(item.expectHeader.value);
    }

    const body = await response.json();
    const failures = evaluateRules(body, item.rules);
    expect(failures, `${item.id} 数值口径校验失败：\n${failures.join('\n')}`).toEqual([]);
  });
}
