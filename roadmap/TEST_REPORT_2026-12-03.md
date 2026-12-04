# 测试报告 · 2026-12-03

## 1. 标准与范围

| 项 | 内容 |
|---|---|
| 采用标准 | ISTQB 测试级别（单元/集成/系统）、ISO/IEC 29119 测试过程与文档、测试金字塔 |
| 测试设计技术 | 边界值分析（BVA）、等价类划分（ECP）、错误推测、状态转换（熔断三态）、契约测试 |
| 语言/模块 | TypeScript 纯函数层（排序/格式化/图表/数据转换）、Node.js 服务端代理与熔断 |
| 环境 | Node v24.13.0、Windows、esbuild bundle → V8 coverage |
| 入口 | `npm test`（92 项）、`npm run coverage`（覆盖率门禁）、`npm run selftest`、`npm run typecheck` |

## 2. 覆盖率：从假象到真实

**问题**：原 `tools/*.test.mjs` 用 `esbuild transformSync + new Function` 加载 TS，
V8 coverage 完全追踪不到。之前"92 项全绿"实际测出的覆盖率是
**行 60.30% / 分支 67.67% / 函数 26.84%**，且 `src/` 一行都没被计入。

**修复**：
- `tools/coverage.test.mjs`：esbuild **bundle** 成 `.cov/*.mjs` 后动态 `import()`，V8 可追踪；
- `src/core/format.ts`：格式化函数从 `pages/table.ts` 抽出（原来 bundle 会带入 800 行 DOM 代码拉低分母）；
- `tools/check-coverage.mjs` + `npm run coverage`：强制 95% 门槛，低于即 exit 1。

**当前真实覆盖率**（`npm run coverage` 实测）：

| 模块 | 行 | 分支 | 函数 |
|---|---|---|---|
| `tableSort.ts` | 100.00% | 100.00% | 100.00% |
| `format.ts` | 100.00% | 100.00% | 100.00% |
| `tradeDeskData.ts` | 100.00% | 100.00% | 100.00% |
| `tradeChart.ts` | 100.00% | 100.00% | 100.00% |
| `svgchart.ts` | 100.00% | 100.00% | 100.00% |
| **合计** | **100.00%** | **100.00%** | **100.00%** |

**从 96.03% 到 100% 的方法**：剩余 12 个分支先逐个判定可达性——
可达的 8 个用针对性数据补测（NaN 断点、全平价 span=0、`preClose=0`、
异动阈值中位数×3、历史分时全 0）；不可达的 4 个是死防御，直接删代码：
`bars()` 的 `span||1`（`range()` 已保证 span≥1）、`colorFn ? ... : 默认色`
（4 个调用点全部传 colorFn）、`frame().y` 的 `span||1`。
**原则：不可达分支应删代码而非写测试硬凑**，否则覆盖率就变成数字游戏。
门槛已同步从 95% 提到 100%。

## 3. 主动审计发现的潜伏缺陷（39 项）

按 A–E 五类扫描"与已修四个缺陷同类"的问题。已修 5 项高风险，其余按风险登记。

### 3.1 本轮已修（P0）

| ID | 缺陷 | 类型 | 验证 |
|---|---|---|---|
| DEF-001 | `day5` 副图调用 `renderSubchart` 时未传 `day5`，永远显示「暂无数据」 | 样式/数据未接线 | 覆盖率测试全 13 副图有数据分支 |
| DEF-002 | DTO `day_fund_5d[].main` 与后端 `main_net` 错配 | 契约漂移 | DTO 修正 + 副图渲染测试 |
| DEF-003 | 财务面板 `Number(f.revenue)` 把 null 变 0 | 缺失值伪装 | `fmtPct/fmtNum/fmtOrDash` 全分支测试 |
| DEF-004 | 分钟明细 `m.price.toFixed(2)` 遇 null 抛错、量额 `Math.max(0,null)` 变 0 | 缺失值伪装/崩溃 | 边界测试 + 类型检查 |
| DEF-005 | 五档 `validLevel` 要求 `vol>0`，把集合竞价 price>0,vol=0 当空档（与 iframe 口径不一致） | 两处实现不一致 | 五档 3 项边界测试 |

### 3.2 已登记未修（按风险排序）

| ID | 风险 | 位置 | 说明 |
|---|---|---|---|
| RISK-001 | 高 | `server/dt-proxy.mjs` vs `deepthink.mjs` | 同一 Python 服务超时 30s/150s vs 8s/20s，iframe 与原生页成功率不同 |
| RISK-002 | 高 | `server/fallback.mjs` 多处 catch | 异常被静默降级成 `null`/`amount=0`，与缺失值伪装叠加 |
| RISK-003 | 中 | `src/styles/app.css:1405` | `.skeleton` 样式存在但无引用，加载态退化成纯文本 |
| RISK-004 | 中 | `server/deepthink.mjs:296-315` | `setWatchlist` 独立 fetch 绕开熔断，熔断中仍被反复探测 |
| RISK-005 | 中 | `src/core/api.ts` | `getDtQuote`/`getDtFundamentals` 导出但无调用，字段变更无暴露 |
| RISK-006 | 中 | 深度分析 iframe `single-app.js:577-578` | 分钟量额被二次差分（上游已差分），属**另一个仓库**，本轮不改 |
| RISK-007 | 低 | `src/core/features.ts:50` | `featureLabels()` 无人调用，与 `featureLabel()` 可能漂移 |

**审计误报（已核实不改）**：`src/chart/intraday.ts` 的 `Number(b.volume)` 有 `Number.isFinite` 守卫、
`b.close.toFixed` 前的 `usable` 已过滤 `close>0`，不存在审计怀疑的崩溃风险。

## 4. 缺陷根因与流程改进

用户指出："为什么不能直接发现这些简单低级错误？"——这是**流程缺陷**，不是测试数量问题。

**根因**：
1. 我按"用户截图 → 修复"的被动模式工作，没有在每批完成后做**同类缺陷横扫**；
2. 用"测试项数"冒充"覆盖率"，而实际测量口径下 `src/` 覆盖为 0；
3. 复刻深度分析功能时只对照截图观感，没有逐字段对照 `single-app.js` 的过滤/口径逻辑。

**防范机制（已落地）**：
- `npm run coverage` 强制 95% 门槛，CI/提交前必跑；
- `npm run test:all` 串联 test + coverage + selftest + typecheck；
- 本报告的 A–E 五类审计清单作为每批交付前的固定检查项；
- 新增纯函数一律放 `src/core/`，便于覆盖率追踪（不再埋在页面 DOM 代码里）。

## 5. 测试执行记录

| 套件 | 命令 | 结果 |
|---|---|---|
| 单元 | `npm test` | 92/92 通过 |
| 覆盖率 | `npm run coverage` | 行 100% / 分支 100% / 函数 100%，exit 0（含 15 项覆盖率测试） |
| 核心自检 | `npm run selftest` | 通过 |
| 类型 | `npm run typecheck` | 通过 |
| 构建 | `npm run build` | 通过 |

日志：覆盖率明细见 `npm run coverage` 输出；本轮 Playwright 截图与逐项结果见
`docs/01_全功能测评报告与优化计划_2026-12-01.md` 第三十三至三十九节。

## 追加：2026-12-04 覆盖矩阵补齐与缺陷登记

| ID | 缺陷 | 复现 | 修复 | 回归 |
|---|---|---|---|---|
| E2E-003 | 个股侧栏用例用负向断言等异步内容，元素为空时立即通过 | 单独运行侧栏用例 2.4s 即失败 | 改 `expect.poll` 正向等待文本长度 >100 | 通过 |
| E2E-004 | 布局页弹窗不支持 Escape 关闭 | 打开「添加面板」后按 Escape 弹窗不消失 | `src/layout/pickers.ts` 的 `openModal()` 加 keydown 监听并自动解绑 | 重新构建后通过 |
| TOOL-001 | 矩阵区间解析右端带维度字母，区间未展开 | `B01-B13` 被当成字面 ID | 改纯字符串解析，右端剔除字母 | 覆盖率由假 19.04% 更正为 38.94% |
| TOOL-002 | 非通配符 ID 未校验存在性 | `chart.drawIntraday` 静默通过 | 用 `inv.has(id)` 校验，无效引用使门禁失败 | 通过 |

追加后的执行结果：单测 117/117；纯函数覆盖率 100%；E2E 分批全绿（累计 163 项）；
功能点 L0 80.79% / L1 48.71% / L2 3.60% / L3 1.20%。**以上为 2026-12-03 历史快照。**
详见 `roadmap/TEST_DESIGN_STANDARD.md` 与 `roadmap/E2E_COVERAGE_2026-12-03.md` 第 8 节。

## 追加：2026-12-04 最终状态（当前口径）

| 项 | 当前结果 |
|---|---|
| 单元 / 覆盖率 | `npm test` 123/123；纯函数行/分支/函数均 100% |
| 类型 / 矩阵门禁 | `tsc --noEmit` 0 错误；`npm run test:matrix` PASS |
| 核心自检 | `node tools/selftest.mjs` 14 模块全绿 |
| 全量 E2E | **257/257 通过**（19 个 spec，最终复跑 10.9 分钟，0 失败） |
| 全量日志 | `e2e-report/full-regression.log` |
| 功能点覆盖 | 267 用例 / 588 点；L0 587（99.83%）、L1 380、L2 40、L3 19 |
| 场景口径 | 业务 7/7、风险 12/12 |
| 改进项 | IMP-001~005 全部 Completed；FLAKY_REGISTER P0/P1/P2 清零 |
| 遗留 | OBS-003 `rrgAnalytics.A10` 观察项，非产品缺陷 |

数据源同步修复：`npm run test:matrix` 现同时写出 `latest-report.txt` 与 `dashboard-data.js`；
棘轮基线已由 472/288/30/10 更新为 587/380/40/19。详见 `roadmap/VISUALIZATION.md` 第 7 节。

## 追加：上传前代码审查修复（2026-12-04）

| ID | 缺陷 | 修复 | 验证 |
|---|---|---|---|
| LAYOUT-001 | `removePane` 忽略 id，删任意窗格都塌缩到第一格 | 内部按 id 删除并提升兄弟子树，保证至少留一格 | `tools/layoutPane.test.mjs` 新增 7 项，130/130 全绿 |
| UI-001 | K线视图副图按钮双触发，弹出两个配置弹窗 | 按 `view` 分发 + 删除额外监听器 | 31/31 定向回归 |
| UI-002 | 交易台弹窗非 Escape 关闭后 keydown 监听泄漏 | `mask.isConnected` 自检解绑 | 同上 |
| R09-B | 登录 token 300ms 防抖未落盘，新标签读到「免费」 | `loginPro` 等 localStorage token 落盘 | 连续 3 轮 2/2 |
| TOOL-004 | PS 5.1 重定向 UTF-16LE；grep 正则 `\|` 被当管道符 | cmd 字节级重定向 + 参数整体加引号 | 含 `\|` 轮次 JSON 解析成功 |
| TOOL-005 | 损坏的单轮 JSON 阻断整个汇总 | 逐文件 try-catch + WARN 跳过 | 汇总正常输出 3 轮 / 257 用例 |

修复后 `npm test` 130/130、`tsc --noEmit` 0、`npm run build` 通过。
