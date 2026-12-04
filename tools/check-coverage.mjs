/**
 * 覆盖率门禁脚本
 * ------------------------------------------------------------------
 * 背景：原测试用 esbuild transformSync + new Function 加载 TS，V8 coverage 追踪不到，
 * 「92 项全绿」实际只有 60% 行覆盖。本脚本先 bundle 纯函数模块为 .mjs（可被 V8 追踪），
 * 再用 Node 24 原生覆盖率跑 tools/coverage.test.mjs，并强制 100% 阈值。
 *
 * 用法：npm run coverage
 * 阈值：lines 100% / branches 100% / functions 100%（低于任一即 exit 1）
 * 剩余分支若不可达，应删除死防御代码（如 range() 已保证 span>=1 时的 `span||1`），
 * 而不是写测试硬凑——覆盖率的意义是发现真实缺口，不是数字游戏。
 */

import { spawnSync } from 'node:child_process';

const THRESHOLD = '100';
const args = [
  '--experimental-test-coverage',
  '--test-coverage-include=.cov/**',
  '--test-coverage-exclude=tools/**',
  `--test-coverage-lines=${THRESHOLD}`,
  `--test-coverage-branches=${THRESHOLD}`,
  `--test-coverage-functions=${THRESHOLD}`,
  '--test',
  'tools/coverage.test.mjs',
];

console.log('[coverage] 执行：node ' + args.join(' '));
const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: process.cwd() });
if (r.status !== 0) {
  console.error(`[coverage] 未达到 ${THRESHOLD}% 门槛（exit=${r.status}）`);
  process.exit(r.status ?? 1);
}
console.log(`[coverage] 通过：lines/branches/functions 均 ≥ ${THRESHOLD}%`);
