/**
 * 糖葫芦 Web 版 · 引擎自检 runner
 * ------------------------------------------------------------------
 * 用 esbuild（Vite 自带依赖）的 JS API 把各引擎自检模块打包后用 Node 执行。
 * 之所以走 JS API 而不是 CLI：Windows 下 Node 的 execFile 无法直接执行
 * .cmd 包装脚本，会导致误判为「打包失败」。
 *
 * 用法：node tools/selftest.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.selftest');

const MODULES = [
  { name: 'layout', entry: 'src/layout/selftest.ts', fn: 'runLayoutSelfTest' },
  { name: 'chart', entry: 'src/chart/selftest.ts', fn: 'runChartSelfTest' },
  { name: 'market', entry: 'src/market/selftest.ts', fn: 'runMarketSelfTest' },
  { name: 'indicators', entry: 'src/indicators/selftest.ts', fn: 'runIndicatorSelfTest' },
  { name: 'chan', entry: 'src/chan/selftest.ts', fn: 'runChanSelfTest' },
  { name: 'core', entry: 'src/core/selftest.ts', fn: 'runCoreSelfTest' },
];

/** esbuild 为 Vite 的传递依赖，解析不到时给出明确提示 */
let esbuild;
try {
  esbuild = await import('esbuild');
} catch {
  console.error('找不到 esbuild，请先执行 npm install');
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

let failed = 0;
for (const m of MODULES) {
  const entry = path.join(ROOT, m.entry);
  if (!fs.existsSync(entry)) {
    console.log(`[${m.name}] 跳过：${m.entry} 不存在`);
    continue;
  }
  const outFile = path.join(OUT, `${m.name}.mjs`);
  try {
    await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: outFile,
      logLevel: 'error',
    });
  } catch (e) {
    console.log(`[${m.name}] 打包失败`);
    for (const m2 of e.errors ?? []) console.log(`  ${m2.text} @ ${m2.location?.file}:${m2.location?.line}`);
    failed++;
    continue;
  }

  const mod = await import(pathToFileURL(outFile).href);
  const fn = mod[m.fn];
  if (typeof fn !== 'function') {
    console.log(`[${m.name}] 缺少导出 ${m.fn}`);
    failed++;
    continue;
  }

  const r = await fn();
  const details = r.details ?? [];
  // 只认行首的 FAIL 标记：检查名里含「失败」字样的 PASS 行不该被误判（如「失败回落旧缓存」）
  const bad = details.filter((d) => /^FAIL|^✗/.test(d.trim()));
  console.log(`[${m.name}] ok=${r.ok} checks=${details.length} failed=${bad.length}`);
  if (bad.length) {
    for (const b of bad.slice(0, 12)) console.log(`  ${b}`);
    failed++;
  }
}

console.log(failed ? `\n${failed} 个模块自检未通过` : '\n全部引擎自检通过');

// 后端自检（纯 ESM，无需打包）
for (const mod of [
  { name: 'backtest', file: 'server/backtest.selftest.mjs', fn: 'runBacktestSelfTest' },
  { name: 'fallback', file: 'server/fallback.selftest.mjs', fn: 'runFallbackSelfTest' },
  { name: 'api', file: 'server/api.selftest.mjs', fn: 'runApiSelfTest' },
  { name: 'conformance', file: 'server/conformance.selftest.mjs', fn: 'runConformanceSelfTest' },
  { name: 'a11y', file: 'server/a11y.selftest.mjs', fn: 'runA11ySelfTest' },
  { name: 'agent', file: 'server/agent.selftest.mjs', fn: 'runAgentSelfTest' },
  { name: 'f10', file: 'server/f10.selftest.mjs', fn: 'runF10SelfTest' },
  { name: 'tiers', file: 'server/tiers.selftest.mjs', fn: 'runTiersSelfTest' },
]) {
  try {
    const m = await import(pathToFileURL(path.join(ROOT, mod.file)).href);
    const r = m[mod.fn]();
    const bad = (r.details ?? []).filter((d) => /FAIL|✗/i.test(d));
    console.log(`[${mod.name}] ok=${r.ok} checks=${(r.details ?? []).length} failed=${bad.length}`);
    for (const b of bad.slice(0, 12)) console.log(`  ${b}`);
    if (bad.length) failed++;
  } catch (e) {
    console.log(`[${mod.name}] 运行失败：${e.message}`);
    failed++;
  }
}

console.log(failed ? `\n${failed} 个模块自检未通过` : '\n全部自检通过');
process.exit(failed ? 1 : 0);