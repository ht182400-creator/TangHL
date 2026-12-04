/**
 * flaky-tracker 单元测试（IMP-005）。
 * 覆盖：稳定通过 / 稳定失败 / 间歇 flaky / 单次失败不判 flaky / BOM 兼容。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const TRACKER = join(HERE, 'flaky-tracker.mjs');

/** 构造一轮 Playwright JSON 报告 */
function makeRun(cases) {
  return {
    suites: [{
      title: 'suite',
      specs: Object.entries(cases).map(([title, status]) => ({
        title,
        tests: [{ results: [{ status, duration: 100 }] }],
      })),
    }],
  };
}

/** 在临时目录写入若干轮报告并运行 tracker，返回 summary */
function runTracker(runs, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'flaky-test-'));
  const runsDir = join(dir, 'runs');
  mkdirSync(runsDir);
  runs.forEach((data, i) => {
    const text = JSON.stringify(data);
    const content = opts.bom && i === 0 ? `\uFEFF${text}` : text;
    writeFileSync(join(runsDir, `run-20260101-00000${i}-000.json`), content, 'utf-8');
  });
  const summaryFile = join(dir, 'summary.json');
  const result = spawnSync(process.execPath, [TRACKER], {
    env: { ...process.env, FLAKY_RUNS_DIR: runsDir, FLAKY_SUMMARY_FILE: summaryFile },
    encoding: 'utf-8',
  });
  const summary = JSON.parse(readFileSync(summaryFile, 'utf-8'));
  rmSync(dir, { recursive: true, force: true });
  return { summary, exitCode: result.status, stdout: result.stdout };
}

test('全部轮次通过：无 flaky、无稳定失败、exit=0', () => {
  const { summary, exitCode } = runTracker([
    makeRun({ A: 'passed', B: 'passed' }),
    makeRun({ A: 'passed', B: 'passed' }),
  ]);
  assert.equal(summary.flaky.length, 0);
  assert.equal(summary.stableFail.length, 0);
  assert.equal(summary.runs, 2);
  assert.equal(exitCode, 0);
});

test('全部轮次失败：归类为稳定失败（非 flaky）', () => {
  const { summary } = runTracker([
    makeRun({ A: 'failed' }),
    makeRun({ A: 'failed' }),
  ]);
  assert.equal(summary.flaky.length, 0);
  assert.equal(summary.stableFail.length, 1);
  assert.equal(summary.stableFail[0].fail, 2);
});

test('1 次失败 + 1 次通过：间歇但未达阈值，不判 flaky', () => {
  const { summary } = runTracker([
    makeRun({ A: 'passed' }),
    makeRun({ A: 'failed' }),
  ]);
  assert.equal(summary.flaky.length, 0);
  assert.equal(summary.stableFail.length, 0);
});

test('2 次失败 + 1 次通过：判定为 flaky，exit=1', () => {
  const { summary, exitCode } = runTracker([
    makeRun({ A: 'passed' }),
    makeRun({ A: 'failed' }),
    makeRun({ A: 'failed' }),
  ]);
  assert.equal(summary.flaky.length, 1);
  assert.equal(summary.flaky[0].title, 'suite › A');
  assert.equal(summary.flaky[0].pass, 1);
  assert.equal(summary.flaky[0].fail, 2);
  assert.equal(exitCode, 1);
});

test('timedOut 按失败计数', () => {
  const { summary } = runTracker([
    makeRun({ A: 'passed' }),
    makeRun({ A: 'timedOut' }),
    makeRun({ A: 'failed' }),
  ]);
  assert.equal(summary.flaky.length, 1);
  assert.equal(summary.flaky[0].fail, 2);
});

test('UTF-8 BOM 文件可正常解析', () => {
  const { summary } = runTracker([
    makeRun({ A: 'passed' }),
    makeRun({ A: 'passed' }),
  ], { bom: true });
  assert.equal(summary.runs, 2);
  assert.equal(summary.totalCases, 1);
});
