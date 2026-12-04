# 全站 E2E 测试报告 · 2026-12-03

## 1. 用户批评与响应

**用户**：「为何只测试了 ts 文件，不应该是所有涉及的功能、代码、页面、页面显示内容、图表、
页面上所有的按钮、参数功能，应该全部涉及啊。」

**承认问题**：此前 100% 覆盖率只覆盖 5 个纯函数模块（`tableSort/format/tradeDeskData/
tradeChart/svgchart`），23 个页面、100+ 交互元素、17 个图表渲染点**零浏览器测试**。
拿局部数字冒充全局质量，是错误做法。

## 2. 审计基线（code-explorer very thorough，84 tool uses）

- `src/pages/` 33 个 TS 文件，其中 **23 个正式注册路由**、10 个辅助模块
- 左轨入口 `.shl__tile[data-page="<id>"]`，SPA 标签页 `.shl__vtab`
- 权限：免费 / Lite / Pro / Pro+ / Ultra 五档（`registry.ts:30-86`、`server/tiers.mjs:35-155`）
- **17 个图表渲染点**（canvas / SVG）
- 原 `tools/*.test.mjs` 12 个文件全部是 Node 单测，**没有任何 Playwright E2E**

## 3. 建立的 E2E 套件

新增 `@playwright/test` devDependency、`playwright.config.ts`（复用本机已装 chromium）、`e2e/` 四个 spec：

| 文件 | 覆盖内容 | 用例数 |
|---|---|---|
| `01-shell.spec.ts` | 首页加载、全局搜索→个股、快捷键 `/`、`Escape`、主题切换、Agent 抽屉、档位徽标、23 个磁贴存在性、多页签切换关闭 | 9 |
| `02-pages-free.spec.ts` | 13 个免费页面逐个加载健康 + 图表存在 + 无 JS 错误；投研四 Tab；统计/龙虎榜/节奏刷新按钮；行情板块切换搜索；自选表头排序 | 17 |
| `03-stock-desk.spec.ts` | 个股详情 K线+图表+三个下拉；交易台三栏+主图+副图+五档 10 行；副图配置弹窗；右键菜单 5 项与 K线项显隐；资金流弹窗；CSV 下载；内嵌 K线周期切换与返回；侧栏卡片；日K弹窗 | 9 |
| `04-pages-pro.spec.ts` | 9 个 Pro/Pro+ 页面加载健康 + 图表；回测参数；筛选器加条件；轮动分析回放；绘图画布；深度分析 iframe 按钮 | 14 |
| **合计** | | **49** |

**实测结果：49/49 通过**（分批验证：26 + 23；全套单次运行会因 IDE 空闲超时被中断，故分批执行并记录）。

## 4. 测试发现并修复的真实缺陷

| ID | 缺陷 | 修复 |
|---|---|---|
| E2E-001 | 交易台弹窗（资金流明细等）不支持 Escape 关闭，与深度分析 iframe 不一致 | `tradeDeskTools.ts` 的 `modal()` 加 `keydown` 监听，关闭时解绑 |
| E2E-002 | E2E 配置保留 trace 触发 IDE safe-delete guard，测试末段误报失败 | 关闭 trace/screenshot |

其余失败均为测试脚本假设错误（非产品缺陷），已按真实 DOM 修正：
- 验证码 placeholder 是「验证码」不是「请输入验证码」
- 主题切换改的是 `<html data-theme>` 不是 body class
- `.shl__vtab` 是多元素，需 `.last()` / `allInnerTexts()`
- Pro 档无法访问 Pro+ 页面，登录后需切到 Ultra
- `flush` 页面无 `.page` 包裹；侧栏卡片在 `.stock__side` 且异步加载
- canvas 第一个可能是隐藏图例，改为检查存在性
- 五档 `.td-kv` 的 `hasText` 正则要匹配 `.td-k` 子元素

## 5. 覆盖边界（诚实说明）

**已覆盖**：页面可加载、无 JS 错误、图表元素存在、按钮可点、弹窗开关、表头排序、CSV 下载、
Tab 切换、右键菜单、键盘快捷键、登录与档位切换。

**未覆盖**：
- 图表**像素内容正确性**（只验证元素存在，不验证画出的线/柱数值正确）
- 每个按钮的**业务结果**（如「开始回测」只验证按钮存在，不验证回测结果数值）
- 极端数据（网络断开、超时、超大数字）在浏览器层的表现
- iframe 内部（深度分析是第三方页面，只验证 iframe 存在与外壳按钮）

这些属于下一阶段：可为关键图表加像素采样断言、为回测/筛选加结果断言。

## 6. 门禁

`npm run test:all` = `npm test && coverage && selftest && typecheck && test:matrix && test:e2e`，
任一步失败即中断。E2E 需先启动后端（`npm run start`，端口 8787）。

## 7. 补充：覆盖度建模后的诚实复核（2026-12-04）

用户继续追问「只有 49 项是全覆盖吗？为何没有标准检查方法？」——**答案是否定的**。
49 项只验证了一部分页面与交互，不能代表 23 个页面的全部功能点。

新增标准化链路（详见 `roadmap/TEST_DESIGN_STANDARD.md`）：

- `roadmap/test-matrix/function-points.json`：静态审计得到 **583 个功能点**（23 页面 + 9 模块 + Shell + 图表）。
- `roadmap/test-matrix/test-cases.json` / `test-cases-batch2.json`：用例→功能点追踪矩阵。
- `tools/check-e2e-matrix.mjs`：按 L0/L1/L2/L3 计算覆盖率、列出未覆盖点、棘轮门禁。
- `baseline.json`：覆盖率基线，任何级别下降即失败。

| 阶段 | 用例数 | L0 触达 | L1 行为 | L2 结果 | L3 健壮 |
|---|---:|---:|---:|---:|---:|
| 第一批 01~04 | 49 | 14.43% | 5.15% | 0.34% | 0% |
| 累计含 05 | 89 | 19.04% | 12.35% | 3.60% | 1.20% |

第二批新增 `e2e/05-functional-matrix.spec.ts` **40 项，全部通过**，包括：

- 14 个页面的控件全集存在性校验（不再只挑代表按钮）
- 8 个页面 canvas 像素非空断言（防止"元素存在但图表空白"）
- 热力图分段、RRG 回放、绘图工具、主题、投研 Tab 的状态变化
- 笔记/警报/筛选器/列设置/资讯/回测的业务结果断言
- 权限锁页、API 全失败、空输入、500 字符超长输入、初始资金 0 五类异常边界

仍未覆盖：图表函数 40 项、图表事件 8 项、大多数表格/下拉参数、并发竞态。
**结论：不是全覆盖。** 后续按 `TEST_DESIGN_STANDARD.md` 的矩阵逐批补齐，并用棘轮门禁保证不倒退。

回归中发现并修复的**测试设计缺陷**（非产品缺陷）：

| ID | 缺陷 | 修复 |
|---|---|---|
| E2E-003 | 侧栏用例用 `not.toContainText('加载基本面')` 等待异步加载，元素为空时负向断言立即通过，导致 2.4s 就误判失败 | 改为先等主区「加载中…」消失，再用 `expect.poll` 正向等侧栏文本长度 >100 |

两批 E2E 最终实测：第一批 49/49 通过，第二批 40/40 通过。

## 8. 继续补齐至 163 项（2026-12-04）

按 `TEST_DESIGN_STANDARD.md` 的矩阵又补了五批，详见该标准第 6 节：

| 批次 | 文件 | 用例 |
|---|---|---:|
| 3 | `06-controls-matrix.spec.ts` | 21 |
| 4 | `tools/chart-api.test.mjs` | 10 |
| 5 | `07-remaining-controls.spec.ts` | 13 |
| 6 | `08-remaining-interactions.spec.ts` | 16 |
| 7 | `09-final-gaps.spec.ts` | 14 |

**最终实测**：单测 117/117、纯函数覆盖率 100%、`typecheck`/`selftest`/矩阵门禁通过；
E2E 分批全绿（49 + 40 + 21 + 13 + 16 + 14），合计 **163 项**。
功能点 L0 触达 **471/583 = 80.79%**，L1 48.71%，L2 3.60%，L3 1.20%。

**矩阵工具修复**：区间解析右端未剔除字母导致 `B01-B13` 未展开，且非通配符 ID 未校验存在性；
修复前第二批改算为 19.04%（假值），修复后为 38.94%。所有历史数字已在标准文档中标注。

**新增产品缺陷 E2E-004**：布局页弹窗不支持 Escape 关闭，已修 `src/layout/pickers.ts` 并回归通过。

**诚实结论**：仍未 100% 全覆盖。剩余 112 项中，一部分是尚未自动化的真实交互（布局窗格拖拽、
侧栏公告弹窗、订阅、Agent 保存脚本等），另一部分是审计计数口径产生的占位 ID
（`rrg.B10-B15`、`heatmap.B14/B16`、`backtest.B10`、`me.A10-A12` 等），它们不对应独立控件。
不为占位 ID 补假用例；后续优先级是把关键业务路径从 L0/L1 提升到 L2 数值断言。

## 9. 四级分层落地（2026-12-04）

按 `roadmap/TEST_LEVELS_DESIGN.md` 方案完成实施：

| 新增文件 | 层次 | 用例 | 结果 |
|---|---|---:|---|
| `10-l2-contract.spec.ts` + `data/l2-contract-cases.json` | L2 契约层 | 8 | 8/8 |
| `11-l2-ui-values.spec.ts` + `data/fixtures/list-controlled.json` | L2 UI 数值层 | 5 | 5/5 |
| `12-l1l3-reinforce.spec.ts` | L1/L3 补强 | 6 | 6/6 |

**契约层**直接请求真实 API，断言结构与数值口径（健康检查、档位、行情、K线 OHLC、
板块资金流、引擎状态、404/405 语义），秒级完成，不依赖浏览器。
**UI 数值层**用 route mock 返回受控行情数据，断言用户可见价格/涨跌幅/缺失值/金额单位与数据源一致；
两层配对使用，避免"数据源对但渲染错"或"两层都 mock 都假"。

**L1/L3 补强**：快速连续切页无陈旧内容、未登录/Ultra 权限矩阵、API 500、断网恢复、
连续开关弹窗不泄漏监听。

**实测结果**：用例数 163 → **182**；L0 80.96%、L1 49.40%、L2 **3.60%→5.15%**、
L3 **1.20%→1.72%**。`npm test` 117/117、覆盖率 100%、typecheck/selftest/矩阵门禁通过；
契约 8/8、L2 13/13、冒烟 26/26、回归 71/71 通过。

**发现并澄清**：`/api/boards` 的 `mainNetInflow` 139/159 为 null，前端已显示 `—`；
契约断言从 `type:number` 改为 `nullable_number`（OBS-001，非产品缺陷）。

**标准流程**：`roadmap/TEST_PROCESS.md` 定义 Smoke/Contract/L2/Regression/Full 五套命令、
触发矩阵、复用流程、缺陷闭环、flaky 治理与变更检查清单；`package.json` 已加对应脚本。

## 10. 风险场景补齐与 IMP-004 第一批（2026-12-04）

**风险场景**（RISK-08~11）：SSE 叠加、多标签竞争、慢网重复提交、涨跌停边界共 12 项全绿，
场景口径风险 **12/12**；方案见 `roadmap/RISK_SCENARIO_PLAYBOOK.md`。

**矩阵标注补全**：核对发现部分「未覆盖」其实已测未登记，补 7 项真实 covers
（`f10.A01`、`dtFinance.A01`、`notes.A01/A03/A04`、`stock.I01/C03`）；
另发现 06 的「交易台：刷新按钮 + 右键导出 CSV + 应用副图配置」标题与实现不符（假覆盖），不能标注。

**IMP-004 第一批**：新增 `e2e/14-imp004-batch1.spec.ts` 10 项数据驱动用例（V01~V10），
覆盖首页快捷入口、风格刷新与 ResizeObserver、RRG 分段与回放、图例色带 canvas、
交易台刷新/应用/取消、筛选刷新行情。案例库 `e2e/data/imp004-batch1-cases.json`，
矩阵 `test-cases-batch10.json`。V05 踩坑：RRG `startPlay()` 在 model 未加载时直接 return，
改为先等 canvas 绘制再断言按钮文本切换。

**工具改进**：`check-e2e-matrix.mjs` 的 `CASES_FILES` 改为自动发现，避免新增批次漏登记。

**实测**：10/10 通过，日志 `e2e-report/imp004-batch1_20261204_100919.log`；门禁 exit=0。
用例 194→**204**，L0 **84.56%**、L1 **52.66%**、L2 **6.69%**、L3 **3.09%**；
未覆盖 107→90（其中不可独立测试 29、可测试待补 33、需数据状态 15、需指针 12、虚拟时钟 1）。
IMP-004 状态 InProgress，剩余 61 项分批补。

## 11. IMP-004 第二批与双击缺陷（2026-12-04）

**12 项指针模拟**（`e2e/15-imp004-batch2.spec.ts`）：hover、拖拽×3、resize×3、
双击导航×4、历史分时弹窗；矩阵 `test-cases-batch11.json`。

**产品缺陷 D-011**：布局页「列表 K 线」行双击无法打开个股——单击 `apply()` 立即重建 DOM，
双击第二下落在被替换行上。修复为单击延迟 220ms、双击取消单击，重新 build 后回归通过。

**验证**：12/12 通过，日志 `e2e-report/imp004-batch2_20261204_104600.log`；门禁 exit=0。
用例 204→**216**，L0 **86.62%**、L1 **54.72%**、L2 **6.69%**、L3 **3.09%**；
未覆盖 90→78（「需指针模拟」归零）。剩余 49 项（可测试待补 33、需数据状态 15、虚拟时钟 1）。

## 12. IMP-004 收官（2026-12-04）

**第三批 13 项**（`16-imp004-batch3.spec.ts`）：虚拟时钟轮询、数据态 openStock、
订阅/一键登录、公告弹窗与 picker。教训：个股页不走左轨、canvas 命中用内部坐标派发。

**第四批 31 项**（`17/18-imp004-batch4a/b.spec.ts`）：常规交互收尾 31 项。
教训：mock 契约需完整（回测 stats `sharpe`、Agent `reply`、sparkline `trend/rows`、
资金明细 `fund[]`）；`toHaveCount` 前不能 `.first()`。

**OBS-002**：`dtExtra.C01` 基线声明 sparkline×3，源码实际 2 处，按真实源码断言。

**验证**：两批 13/13 + 31/31 全绿，日志 `e2e-report/imp004-batch3_20261204_110340.log`
与 `e2e-report/imp004-batch4_20261204_114857.log`；门禁 exit=0，编译/单测全绿。
用例 216→**260**，L0 **95.03%**、L1 **61.92%**、L2 **6.69%**、L3 **3.09%**；
未覆盖 78→**29**（全部为不可独立测试占位 ID），**IMP-004 Completed**。

## 13. IMP-003 完成：功能点基线占位 ID 清零（2026-12-04）

**根因**：`function-points.json` 的 `counts` 按控件实例总数写，但 `items` 只用斜杠合并分组标签
（如 `heatmap.B=16` 只列 7 组），后段 29 个 ID 无真实标签、被工具判为「不可独立测试」。

**修复**：
1. 两次 code-explorer very-thorough 核对源码，把 `items` 逐项展开到与 `counts` 等长（真实控件文本）；
2. 4 处 counts 按源码校正：`rrgAnalytics.B` 21→25、`backtest.I` 5→6、`agent.B` 3→4、`dtExtra.C` 3→2（OBS-002 关闭）；
3. 展开暴露 34 个真实控件：24 项修正 covers 旧 ID 映射（N05/N06/N07 控件全集声明也补全并实测通过），
   7 项新增 `19-imp003-final.spec.ts` 补测（副图类型下拉、K线配置弹窗取消/应用、右键菜单、30s 轮询、榜单条长成交额）；
4. 剩余 1 项 `rrgAnalytics.A10`（3D 选中）无独立命中检测，由 A05/A06 驱动，登记 OBS-003 + 工具 `UNCOVERED_RULES` 识别。

**验证**：`19-imp003-final.spec.ts` 7/7 通过；门禁 exit=0，tsc/unittest/selftest 全绿。
用例 260→**267**，功能点 583→**588**，L0 95.03%→**99.83%（587/588）**，L1 380、L2 40、L3 19，
占位 ID 29→**0**，未覆盖 29→**1**。**IMP-003 Completed**；剩余 IMP-005（Flaky 治理）。

**教训**：
- 功能点基线必须 `items.length === counts`，否则工具会静默生成无标签占位 ID，污染覆盖率分母；
- test-cases 与 `e2e/data/*.json` 的 covers 各存一份，修正 ID 映射必须两处同步；
- `page.clock.install()` 须在被测组件挂载前调用；验证定时器注册用 `addInitScript` hook `window.setInterval`
  比虚拟时钟快进更稳定（后者对已挂载定时器的接管因 Chromium 版本而异）。

## 14. 全量 E2E 验收（2026-12-04）

此前各批次均为分批回归，未验证多批改动累积后的整体状态。本次跑全量 19 个 spec：
**257/257 全绿**（首次 12.9 分钟；文档同步后又修了 4 处 flaky 并以 10.9 分钟复跑 257/257），
0 失败，日志 `e2e-report/full-regression.log`。
IMP-005 状态由 InProgress 改为 **Completed**。覆盖率维持 L0 587/588 = 99.83%、
L1 380/588 = 64.63%、L2 40/588 = 6.80%、L3 19/588 = 3.23%；
矩阵 267 条用例（数据驱动合并后 Playwright 实际 257 个 test）。

## 15. 文档与数据源最终同步（2026-12-04）

全量验收后收尾发现：`latest-report.txt` 仍是 IMP-004 快照（260/583/95.03%），
与 `dashboard-data.js`（267/588/99.83%）脱节；`baseline.json` 也停留在 472/288/30/10。
根因是 `tools/check-e2e-matrix.mjs` 只把报告输出到 stdout，历史 txt 为人工重定向产物。
已修复：脚本现同时写 `latest-report.txt` 与 `dashboard-data.js`，并用 `--update-baseline`
把棘轮基线提升到 587/380/40/19。所有文档的数字统一以重新生成的 `latest-report.txt` 为准
（L1 权威值 380，旧记录 371 有误）。

同步清单：`VISUALIZATION.md`（含新增第 7 节）、`dashboard.html`（未覆盖项说明改为 OBS-003）、
`TEST_LEVELS_DESIGN.md`、`TEST_DESIGN_STANDARD.md`、`TEST_PROCESS.md`、`TEST_REPORT_2026-12-03.md`、
`COVERAGE_ANALYSIS.md`、`FLAKY_REGISTER.md`、`DEFECT_REGISTER.md`、
`docs/01_全功能测评报告与优化计划_2026-12-01.md`、`DEVELOPMENT.md`、开发记录。
`e2e-report/index.html` 与 `e2e-report/trace/*.html` 为 Playwright 自动生成报告，未手工修改。
