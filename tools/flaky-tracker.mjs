/**
 * Flaky 用例追踪器（IMP-005）。
 * ------------------------------------------------------------------
 * 标准：ISTQB 缺陷报告 + Google/Bitrise flaky 治理实践（隔离 + 建单 + owner + SLA）。
 * 输入：e2e-report/flaky-runs/*.json（Playwright JSON reporter 输出，每轮一份）
 * 输出：
 *   1. 控制台分层日志（毫秒时间戳，FAIL 标红）
 *   2. e2e-report/flaky-summary.json（跨轮次汇总，供仪表板/文档引用）
 *
 * 判定规则（对应 TEST_PROCESS.md 第 6 节）：
 *   - flaky：同一用例在相同代码上出现 ≥1 次 pass 且 ≥1 次 fail，且累计失败 ≥2 次
 *   - 稳定失败：所有轮次均 fail（产品缺陷，不是 flaky）
 *   - 稳定通过：所有轮次均 pass
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
// 环境变量仅供单测注入临时目录，生产运行用默认值
const RUNS_DIR = process.env.FLAKY_RUNS_DIR || join(ROOT, 'e2e-report', 'flaky-runs');
const SUMMARY_FILE = process.env.FLAKY_SUMMARY_FILE || join(ROOT, 'e2e-report', 'flaky-summary.json');
const MIN_FAILURES = 2; // flaky 判定所需最少失败次数

/** 毫秒时间戳，供分层日志使用 */
function stamp() {
  const now = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;
}

/** 控制台分层日志：INFO / WARN / FAIL（FAIL 用 ANSI 红色） */
function log(level, message) {
  const color = level === 'FAIL' ? '\x1b[31m' : level === 'WARN' ? '\x1b[33m' : '\x1b[36m';
  console.log(`${color}[${stamp()}] ${level.padEnd(5)} ${message}\x1b[0m`);
}

/**
 * 从单轮 Playwright JSON 报告提取用例结果。
 * @param {string} file JSON 报告绝对路径
 * @returns {Array<{title:string,status:string,duration:number}>} 用例结果列表
 */
function readRun(file) {
  // PowerShell 写出的文件可能带 UTF-8 BOM，先剥离再解析
  const text = readFileSync(file, 'utf-8').replace(/^\uFEFF/, '');
  const raw = JSON.parse(text);
  const results = [];
  for (const suite of raw.suites ?? []) {
    for (const spec of suite.specs ?? []) {
      const title = [...(suite.title ? [suite.title] : []), spec.title].join(' › ');
      for (const test of spec.tests ?? []) {
        for (const result of test.results ?? []) {
          results.push({ title, status: result.status, duration: result.duration ?? 0 });
        }
      }
    }
  }
  return results;
}

/**
 * 汇总所有轮次，按用例标题统计 pass/fail 次数。
 * @returns {{runs:number, byTitle:Map<string,object>}} 汇总结果
 */
function aggregate() {
  const files = existsSync(RUNS_DIR)
    ? readdirSync(RUNS_DIR).filter((f) => /^run-\d{8}-\d{6}-\d{3}\.json$/.test(f)).sort()
    : [];
  const byTitle = new Map();
  let validRuns = 0;
  for (const file of files) {
    try {
      const results = readRun(join(RUNS_DIR, file));
      validRuns += 1;
      for (const { title, status, duration } of results) {
        if (!byTitle.has(title)) byTitle.set(title, { title, pass: 0, fail: 0, skip: 0, durations: [] });
        const entry = byTitle.get(title);
        if (status === 'passed') entry.pass += 1;
        else if (status === 'failed' || status === 'timedOut') entry.fail += 1;
        else entry.skip += 1;
        entry.durations.push(duration);
      }
    } catch (exc) {
      // 单轮报告被中断时会留下空/半截 JSON；跳过而不让整条汇总链路失败
      log('WARN', `跳过损坏的轮次报告 ${file}: ${exc.message}`);
    }
  }
  return { runs: validRuns, byTitle };
}

/**
 * 主流程：汇总 → 分类 → 输出摘要与日志。
 */
function main() {
  try {
    const { runs, byTitle } = aggregate();
    if (!runs) {
      log('WARN', `未找到任何轮次报告（${RUNS_DIR}/run-*.json），请先运行 npm run test:flaky:run`);
      process.exitCode = 1;
      return;
    }
    const flaky = [];
    const stableFail = [];
    for (const entry of byTitle.values()) {
      if (entry.fail >= MIN_FAILURES && entry.pass >= 1) {
        flaky.push({ ...entry, avgDuration: Math.round(entry.durations.reduce((a, b) => a + b, 0) / entry.durations.length) });
      } else if (entry.fail > 0 && entry.pass === 0) {
        stableFail.push(entry);
      }
    }
    const summary = {
      generatedAt: new Date().toISOString(),
      runs,
      totalCases: byTitle.size,
      flaky,
      stableFail,
      rule: `间歇失败 ≥${MIN_FAILURES} 次且至少 1 次通过判定为 flaky`,
    };
    mkdirSync(dirname(SUMMARY_FILE), { recursive: true });
    writeFileSync(SUMMARY_FILE, `${JSON.stringify(summary, null, 2)}\n`);

    log('INFO', `汇总 ${runs} 轮 / ${byTitle.size} 用例 → flaky ${flaky.length} / 稳定失败 ${stableFail.length}`);
    for (const f of flaky) log('FAIL', `FLAKY  ${f.title}  pass=${f.pass} fail=${f.fail} avg=${f.avgDuration}ms`);
    for (const f of stableFail) log('WARN', `STABLE-FAIL  ${f.title}  fail=${f.fail}`);
    log('INFO', `摘要已写入 ${SUMMARY_FILE}`);
    if (flaky.length) process.exitCode = 1;
  } catch (exc) {
    log('FAIL', `flaky-tracker 异常：${exc.stack ?? exc.message}`);
    process.exitCode = 1;
  }
}

main();
