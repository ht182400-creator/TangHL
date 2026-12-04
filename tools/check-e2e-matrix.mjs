/**
 * E2E 功能点覆盖矩阵校验器。
 * ------------------------------------------------------------------
 * 标准方法：ISTQB 基于规格说明的测试 + ISO/IEC 29119 测试设计规格。
 * 输入：
 *   roadmap/test-matrix/function-points.json  功能点基线（静态审计产出）
 *   roadmap/test-matrix/test-cases*.json      用例到功能点的追踪矩阵（可分批）
 * 输出：
 *   按页面 / 按维度的 L0~L3 覆盖率、未覆盖功能点清单、无效引用错误。
 * 门禁：
 *   1. 用例引用的功能点 ID 必须全部存在于基线，否则退出码 1；
 *   2. 与 baseline.json 比较，覆盖率只允许上升不允许下降（棘轮门禁）。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const MATRIX_DIR = join(ROOT, 'roadmap', 'test-matrix');
const DOCS_DIR = join(ROOT, 'roadmap');
const POINTS_FILE = join(MATRIX_DIR, 'function-points.json');
// 自动发现所有批次文件，新增批次无需改代码；test-cases.json 视为第 0 批排最前
const CASES_FILES = readdirSync(MATRIX_DIR)
  .filter((f) => /^test-cases(?:-batch\d+)?\.json$/.test(f))
  .sort((a, b) => (Number(a.match(/batch(\d+)/)?.[1] ?? 0) - Number(b.match(/batch(\d+)/)?.[1] ?? 0)))
  .map((f) => join(MATRIX_DIR, f));
const BASELINE_FILE = join(MATRIX_DIR, 'baseline.json');
const SCENARIO_FILE = join(MATRIX_DIR, 'scenario-cases.json');
const LEVELS = ['L0', 'L1', 'L2', 'L3'];
const DIM_ORDER = ['LOAD', 'B', 'I', 'S', 'C', 'T', 'M', 'A'];

// 文档关系图节点：位置与文件集中定义，内容随仪表板数据输出供页面内渲染
const DOC_FILES = [
  { id: '方案', file: 'TEST_LEVELS_DESIGN.md', x: 90, y: 40 },
  { id: '标准', file: 'TEST_DESIGN_STANDARD.md', x: 300, y: 40 },
  { id: '流程', file: 'TEST_PROCESS.md', x: 510, y: 40 },
  { id: '台账', file: 'DEFECT_REGISTER.md', x: 300, y: 150 },
  { id: '报告', file: 'E2E_COVERAGE_2026-12-03.md', x: 510, y: 150 },
  { id: '可视化', file: 'VISUALIZATION.md', x: 90, y: 150 },
];

// 未覆盖项可测试性规则：按标签特征给出补测条件；占位 ID 单独判定，不进入此表
const UNCOVERED_RULES = [
  { testability: '非独立控件', reason: '该交互由其他控件的选中态驱动，无独立命中检测，已由驱动源用例覆盖', pattern: /非独立控件/ },
  { testability: '需虚拟时钟', reason: '轮询触发需 page.clock.fastForward 快进后断言', pattern: /轮询|60s|90s|120s|15s|30s/ },
  { testability: '需指针模拟', reason: '需 Playwright hover / 拖拽 / resize / dblclick 模拟', pattern: /hover|拖拽|resize|双击|onRowDbl|contextmenu|旋转/ },
  { testability: '需数据或状态', reason: '依赖外部窗口、后端数据或账号状态，需 mock 后补测', pattern: /window\.open|openStock|订阅|恢复购买|公告|一键登录|获取验证码|picker/ },
];

/**
 * 读取并解析 JSON 文件。
 * @param {string} path 绝对路径
 * @returns {object} 解析后的对象
 */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf-8'));
  } catch (exc) {
    throw new Error(`读取 ${path} 失败：${exc.message}`);
  }
}

/**
 * 构造功能点基线：每个 owner 的每个维度展开为 <owner>.<DIM><NN>。
 * @param {object} base function-points.json 内容
 * @returns {Map<string, {owner:string, dim:string, label:string}>} 功能点字典
 */
function buildInventory(base) {
  const inv = new Map();
  const add = (id, owner, dim, label, placeholder = false) => inv.set(id, { owner, dim, label, placeholder });

  for (const owner of base.owners) {
    for (const dim of DIM_ORDER) {
      const count = owner.counts?.[dim] ?? 0;
      const labels = owner.items?.[dim] ?? [];
      for (let i = 1; i <= count; i += 1) {
        // LOAD 是单例点，ID 不带序号，便于用例统一写 owner.LOAD
        const id = dim === 'LOAD'
          ? `${owner.id}.LOAD`
          : `${owner.id}.${dim}${String(i).padStart(2, '0')}`;
        // 标签缺失说明该 ID 是按声明模板展开的占位点，不对应独立控件
        const label = labels[i - 1] ?? `${base.dimensions[dim]} ${i}`;
        add(id, owner.id, dim, label, labels[i - 1] === undefined);
      }
    }
  }

  // 左轨磁贴单列为 shell.T01~T22，便于逐磁贴追踪
  for (let i = 0; i < base.railTiles.length; i += 1) {
    add(`shell.T${String(i + 1).padStart(2, '0')}`, 'shell', 'T', `磁贴 ${base.railTiles[i]}`);
  }
  base.chartFunctions.forEach((name, i) => {
    add(`chart.F${String(i + 1).padStart(2, '0')}`, 'chart', 'F', name);
  });
  base.chartEventTypes.forEach((name, i) => {
    add(`chart.EV${String(i + 1).padStart(2, '0')}`, 'chart', 'EV', name);
  });
  return inv;
}

/**
 * 展开 covers 表达式：owner.B01-B03@1 / owner.B*@0 / shell.T01-T22@0。
 * @param {string} expr 单个覆盖表达式
 * @returns {{ids:string[], level:number}} ID 列表与级别
 */
function parseCover(expr) {
  const match = /^([A-Za-z][\w-]*)\.([A-Za-z0-9*,\-\.]+)@([0-3])$/.exec(expr.trim());
  if (!match) throw new Error(`covers 表达式格式非法：${expr}`);
  const [, owner, idExpr, levelText] = match;
  const ids = [];
  for (const part of idExpr.split(',')) {
    if (part === '*') {
      ids.push(`${owner}.*`);
      continue;
    }
    // 用纯字符串解析区间，避免正则中的反斜杠在工具链里被重复转义
    const dash = part.indexOf('-');
    if (dash > 0) {
      const left = part.slice(0, dash);
      const right = part.slice(dash + 1);
      let dim = '';
      let fromText = '';
      for (const ch of left) {
        if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) dim += ch;
        else if (ch >= '0' && ch <= '9') fromText += ch;
      }
      let toText = '';
      for (const ch of right) {
        if (ch >= '0' && ch <= '9') toText += ch;
      }
      const from = Number(fromText);
      const to = Number(toText);
      if (dim && fromText && toText && Number.isFinite(from) && Number.isFinite(to)) {
        for (let i = from; i <= to; i += 1) {
          ids.push(`${owner}.${dim}${String(i).padStart(2, '0')}`);
        }
        continue;
      }
    }
    ids.push(`${owner}.${part}`);
  }
  return { ids, level: Number(levelText) };
}

/**
 * 计算每个功能点的最高覆盖级别，并收集无效引用。
 * @param {object} cases test-cases.json 内容
 * @param {Map<string, object>} inv 功能点字典
 * @returns {{coverage:Map<string, number>, errors:string[]}} 覆盖表与错误列表
 */
function buildCoverage(cases, inv) {
  const coverage = new Map();
  const errors = [];
  for (const item of cases.cases) {
    for (const expr of item.covers) {
      let parsed;
      try {
        parsed = parseCover(expr);
      } catch (exc) {
        errors.push(`${item.id} ${exc.message}`);
        continue;
      }
      for (const id of parsed.ids) {
        const targets = id.endsWith('.*')
          ? [...inv.keys()].filter((k) => k.startsWith(id.slice(0, -1)))
          : [id];
        // 非通配符引用必须真实存在于基线，否则静默忽略会造成覆盖率虚高
        if (!targets.length || (!id.endsWith('.*') && !inv.has(id))) {
          errors.push(`${item.id} 引用了不存在的功能点：${id}`);
        }
        for (const target of targets) {
          const prev = coverage.get(target);
          if (prev === undefined || parsed.level > prev) coverage.set(target, parsed.level);
        }
      }
    }
  }
  return { coverage, errors };
}

/**
 * 生成可读的覆盖率报告文本。
 * @param {Map<string, object>} inv 功能点字典
 * @param {Map<string, number>} coverage 覆盖表
 * @param {object} cases 用例集
 * @param {string[]} errors 无效引用
 * @returns {string} Markdown 报告
 */
function renderReport(inv, coverage, cases, errors) {
  const lines = [];
  const countAt = (pred) => [...inv.keys()].filter((id) => pred(coverage.get(id))).length;
  const total = inv.size;
  const pct = (n) => ((n / total) * 100).toFixed(2);
  const l0 = countAt((v) => v !== undefined);
  const l1 = countAt((v) => v !== undefined && v >= 1);
  const l2 = countAt((v) => v !== undefined && v >= 2);
  const l3 = countAt((v) => v !== undefined && v >= 3);

  lines.push('# E2E 功能点覆盖矩阵报告');
  lines.push('');
  lines.push(`- 用例数：**${cases.cases.length}**（既有 E2E）`);
  lines.push(`- 功能点总数：**${total}**`);
  lines.push(`- L0 触达：**${l0}/${total} = ${pct(l0)}%**`);
  lines.push(`- L1 行为：**${l1}/${total} = ${pct(l1)}%**`);
  lines.push(`- L2 结果：**${l2}/${total} = ${pct(l2)}%**`);
  lines.push(`- L3 健壮：**${l3}/${total} = ${pct(l3)}%**`);
  lines.push('');
  lines.push('## 按维度');
  lines.push('');
  lines.push('| 维度 | 总数 | L0 | L1 | L2 | L3 |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const dim of new Set([...DIM_ORDER, 'F', 'EV'])) {
    const ids = [...inv.keys()].filter((id) => inv.get(id).dim === dim);
    if (!ids.length) continue;
    const c = (min) => ids.filter((id) => (coverage.get(id) ?? -1) >= min).length;
    lines.push(`| ${dim} | ${ids.length} | ${c(0)} | ${c(1)} | ${c(2)} | ${c(3)} |`);
  }
  lines.push('');
  lines.push('## 按页面 / 模块（L0 触达率）');
  lines.push('');
  lines.push('| owner | 总数 | L0 | L1 | L2 | 触达率 |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  const owners = [...new Set([...inv.values()].map((v) => v.owner))];
  for (const owner of owners) {
    const ids = [...inv.keys()].filter((id) => inv.get(id).owner === owner);
    const c = (min) => ids.filter((id) => (coverage.get(id) ?? -1) >= min).length;
    lines.push(`| ${owner} | ${ids.length} | ${c(0)} | ${c(1)} | ${c(2)} | ${((c(0) / ids.length) * 100).toFixed(1)}% |`);
  }
  lines.push('');
  lines.push('## 完全未触达的功能点');
  lines.push('');
  const uncovered = [...inv.keys()].filter((id) => coverage.get(id) === undefined);
  lines.push(`共 ${uncovered.length} 项。`);
  for (const owner of owners) {
    const own = uncovered.filter((id) => inv.get(id).owner === owner);
    if (!own.length) continue;
    lines.push(`- **${owner}** (${own.length})：${own.slice(0, 12).map((id) => `${id}(${inv.get(id).label})`).join('、')}${own.length > 12 ? ' …' : ''}`);
  }
  lines.push('');
  if (errors.length) {
    lines.push('## 无效引用');
    lines.push('');
    errors.forEach((e) => lines.push(`- ${e}`));
  }
  return lines.join('\n');
}

/**
 * 棘轮门禁：与 baseline.json 比较，覆盖率不得下降。
 * @param {{l0:number,l1:number,l2:number,l3:number}} current 当前覆盖率
 * @returns {string[]} 回归错误列表
 */
function checkBaseline(current) {
  if (!existsSync(BASELINE_FILE)) return [];
  try {
    const base = JSON.parse(readFileSync(BASELINE_FILE, 'utf-8'));
    return LEVELS.filter((lv) => current[lv] < base[lv]).map(
      (lv) => `${lv} 覆盖率回退：${base[lv]} → ${current[lv]}`,
    );
  } catch (exc) {
    return [`读取 baseline.json 失败：${exc.message}`];
  }
}

/**
 * 从缺陷台账解析状态看板数据（表格行自动提取，避免手工维护两份）。
 * @returns {Array<object>} 缺陷条目
 */
function parseDefects() {
  const path = join(ROOT, 'roadmap', 'DEFECT_REGISTER.md');
  if (!existsSync(path)) return [];
  const out = [];
  for (const line of readFileSync(path, 'utf-8').split(/\r?\n/)) {
    if (!/^\|\s*(?:D|E2E|TOOL|IMP|OBS)-\d+\s*\|/.test(line)) continue;
    const cells = line.split('|').map((s) => s.trim()).filter(Boolean);
    const status = cells.find((c) => /(Open|InProgress|Fixed|Verified|Closed|Deferred|Completed|方案已定|部分完成)/.test(c)) ?? '';
    out.push({ id: cells[0], title: cells[1], severity: cells[2], status });
  }
  return out;
}

/**
 * 判定未覆盖项的可测试性与补测说明。
 * @param {{label:string, placeholder?:boolean}} item 功能点条目
 * @returns {{testability:string, reason:string}} 可测试性标签与原因
 */
function classifyUncovered(item) {
  if (item.placeholder) {
    return { testability: '不可独立测试', reason: '基线按声明模板计数，不对应独立控件（IMP-003）' };
  }
  for (const rule of UNCOVERED_RULES) {
    if (rule.pattern.test(item.label)) return { testability: rule.testability, reason: rule.reason };
  }
  return { testability: '可测试（待补）', reason: '有明确控件与交互，按未覆盖清单补测' };
}

/**
 * 输出可视化仪表板数据（JS 变量，file:// 可直接加载，无 CORS 问题）。
 * @param {Map<string, object>} inv 功能点字典
 * @param {Map<string, number>} coverage 覆盖表
 * @param {object} cases 用例集
 */
function writeDashboardData(inv, coverage, cases) {
  const dims = new Set([...DIM_ORDER, 'F', 'EV']);
  const dimensions = [...dims].map((dim) => {
    const ids = [...inv.keys()].filter((id) => inv.get(id).dim === dim);
    const c = (min) => ids.filter((id) => (coverage.get(id) ?? -1) >= min).length;
    return { dim, total: ids.length, l0: c(0), l1: c(1), l2: c(2), l3: c(3) };
  }).filter((d) => d.total > 0);

  const owners = [...new Set([...inv.values()].map((v) => v.owner))].map((owner) => {
    const ids = [...inv.keys()].filter((id) => inv.get(id).owner === owner);
    const c = (min) => ids.filter((id) => (coverage.get(id) ?? -1) >= min).length;
    return { owner, total: ids.length, l0: c(0), l1: c(1), l2: c(2), l3: c(3) };
  });

  const uncovered = [...inv.keys()]
    .filter((id) => coverage.get(id) === undefined)
    .map((id) => {
      const item = inv.get(id);
      return { id, owner: item.owner, dim: item.dim, label: item.label, ...classifyUncovered(item) };
    });

  // 读取文档源码随数据输出；单个文件读取失败不阻断仪表板生成
  const docs = DOC_FILES.map((d) => {
    try {
      return { ...d, content: readFileSync(join(DOCS_DIR, d.file), 'utf-8') };
    } catch (exc) {
      return { ...d, content: '', error: exc.message };
    }
  });

  const countAt = (min) => [...inv.keys()].filter((id) => (coverage.get(id) ?? -1) >= min).length;
  const payload = {
    generatedAt: new Date().toISOString(),
    summary: {
      cases: cases.cases.length,
      total: inv.size,
      l0: countAt(0), l1: countAt(1), l2: countAt(2), l3: countAt(3),
    },
    dimensions,
    owners,
    uncovered,
    cases: cases.cases,
    defects: parseDefects(),
    scenarios: existsSync(SCENARIO_FILE) ? readJson(SCENARIO_FILE) : null,
    docs,
  };
  const out = join(MATRIX_DIR, 'dashboard-data.js');
  writeFileSync(out, `/* 由 tools/check-e2e-matrix.mjs 自动生成，请勿手改 */\nwindow.__COVERAGE_DASHBOARD__ = ${JSON.stringify(payload, null, 2)};\n`);
  console.log(`\n可视化数据已更新：${out}`);
}

/**
 * 主流程：加载基线 → 展开覆盖 → 输出报告 → 执行门禁。
 */
function main() {
  try {
    const base = readJson(POINTS_FILE);
    // 多个批次的用例合并为同一份追踪矩阵，便于按批次逐步补齐
    const cases = CASES_FILES.map((f) => readJson(f)).reduce(
      (acc, part) => ({ cases: [...acc.cases, ...part.cases] }),
      { cases: [] },
    );
    const inv = buildInventory(base);
    const { coverage, errors } = buildCoverage(cases, inv);
    const report = renderReport(inv, coverage, cases, errors);
    console.log(report);
    // 三份产物同步生成，避免 latest-report.txt 停留在旧批次快照
    writeFileSync(join(MATRIX_DIR, 'latest-report.txt'), `${report.trimEnd()}\n`);
    writeDashboardData(inv, coverage, cases);

    const countAt = (min) => [...inv.keys()].filter((id) => (coverage.get(id) ?? -1) >= min).length;
    const current = Object.fromEntries(LEVELS.map((lv, i) => [lv, countAt(i)]));
    const regressions = checkBaseline(current);
    if (process.argv.includes('--update-baseline')) {
      writeFileSync(BASELINE_FILE, `${JSON.stringify(current, null, 2)}\n`);
      console.log(`\n已更新基线：${BASELINE_FILE}`);
    }
    if (errors.length || regressions.length) {
      [...errors, ...regressions].forEach((e) => console.error(`[FAIL] ${e}`));
      process.exitCode = 1;
    } else {
      console.log('\n[PASS] 追踪矩阵引用合法且覆盖率未回退。');
    }
  } catch (exc) {
    console.error(`[ERROR] E2E 覆盖矩阵检查失败：${exc.message}`);
    process.exitCode = 1;
  }
}

main();
