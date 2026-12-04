# 标准测试流程与复用规范 · 2026-12-04

> 配套：`TEST_LEVELS_DESIGN.md`（为何这样分层）、`TEST_DESIGN_STANDARD.md`（功能点矩阵）、
> `DEFECT_REGISTER.md`（缺陷唯一台账）。本文说明**怎么跑、怎么复用、怎么闭环**。

### 0.1 缺陷闭环状态机

```mermaid
stateDiagram-v2
    [*] --> Open: 测试/用户/审计发现并登记
    Open --> InProgress: 定级与排期
    InProgress --> Fixed: 代码修复 + 编译单测通过
    Fixed --> Verified: 定向回归用例通过
    Verified --> Closed: 全量回归通过 + 文档同步
    Open --> Deferred: 需用户确认或下迭代
    Deferred --> InProgress: 排期后启动
    Closed --> [*]
```

### 0.2 套件触发关系

```mermaid
flowchart LR
    A[代码改动] --> B{改动类型}
    B -- 纯函数 --> C[npm test + coverage]
    B -- UI/页面 --> D[test:smoke + 受影响页]
    B -- API/计算 --> E[test:contract + test:l2]
    B -- 熔断/权限 --> F[test:regression]
    B -- 发版 --> G[test:all 全门禁]
    C --> H[test:matrix 棘轮门禁]
    D --> H
    E --> H
    F --> H
    G --> H
```

---

## 1. 总原则

1. **先登记，后修复**：任何问题先进 `DEFECT_REGISTER.md`，再动代码。
2. **先设计，后用例**：新增用例先写追踪矩阵 `covers`，再写测试代码。
3. **每层回答不同问题**：L0 存在、L1 行为、L2 结果、L3 健壮；禁止用某一层数字冒充整体质量。
4. **复用优先**：先查 `e2e/fixtures.ts` 与 `e2e/data/*.json`，没有再新增。
5. **禁止靠重试掩盖 flaky**：隔离 + 建单 + owner + SLA。

---

## 2. 套件定义与命令

| 套件 | 命令 | 内容 | 触发时机 | 前置 |
|---|---|---|---|---|
| 单元 + 覆盖率 | `npm test && npm run coverage` | `tools/*.test.mjs`，纯函数行/分支/函数 100% | 每次提交 | 无 |
| 自检 + 类型 | `npm run selftest && npm run typecheck` | 引擎自检、TS 编译 | 每次提交 | 无 |
| 矩阵门禁 | `npm run test:matrix` | 功能点引用合法性 + 覆盖率棘轮 | 每次提交 | 无 |
| **契约** | `npm run test:contract` | `10-l2-contract.spec.ts`，8 项真实 API 结构/口径 | 每次提交 | 后端 8787 |
| **L2 全量** | `npm run test:l2` | 契约层 + UI 数值层，13 项 | API 字段/计算改动 | 后端 8787 |
| **冒烟** | `npm run test:smoke` | 外壳 + 免费页，L0/L1 关键路径 | 每次提交 | 后端 8787 |
| **回归** | `npm run test:regression` | 历史缺陷所在域（交易台/五档/弹窗/权限/断网） | 每次修复后 | 后端 8787 |
| **全量** | `npm run test:full` | 全部 E2E（矩阵 267 条用例，Playwright 实际 257 个 test） | 每日夜间 / 发版前 | 后端 8787 |
| 一键 | `npm run test:all` | 单测→覆盖率→自检→类型→矩阵→全量 | 发版前 | 后端 8787 |

> E2E 需先启动后端：`npm run start`（`--serve-dist`，端口 8787）。
> 分批跑可用 `npx playwright test <spec> --reporter=list`。

---

## 3. 触发矩阵（改什么跑什么）

| 改动类型 | 必跑套件 | 原因 |
|---|---|---|
| 纯函数 / 格式化 / 排序 | `npm test && npm run coverage` | 数值口径集中在这里 |
| UI 组件 / 页面布局 | `test:smoke` + 受影响页 spec | L0/L1 最快发现漏搬元素 |
| API 字段 / 数值口径 | `test:contract` + `test:l2` | 契约层捕获字段破坏，UI 层捕获渲染错误 |
| 熔断 / 超时 / 权限 | `test:regression` + `12-l1l3-reinforce.spec.ts` | 历史高危缺陷域 |
| 弹窗 / 交互状态 | `08-remaining-interactions.spec.ts` | Escape 一致性曾出缺陷 |
| 发版 | `npm run test:all` | 全门禁 |

---

## 4. 复用流程

### 4.1 新增一个 API 契约断言

1. 编辑 `e2e/data/l2-contract-cases.json`，新增一条 `{id, name, endpoint, rules}`。
2. 规则操作符见 `e2e/fixtures.ts` 的 `RuleOp`：`eq/type/gt/gte/lt/lte/between/exists/len_min/each/cross_gte/nullable_number`。
3. **只断言结构与口径，不断言易变行情值**；允许缺失的字段用 `nullable_number`。
4. 跑 `npm run test:contract`。
5. 在 `test-cases-batchN.json` 登记 `covers`。

### 4.2 新增一个 UI 数值断言

1. 若需新受控数据 → 在 `e2e/data/fixtures/` 加 JSON（固定数值、不用真实行情）。
2. 在 `e2e/data/l2-ui-cases.json` 加一条 `{id, name, page, code, expectedText}`。
3. `11-l2-ui-values.spec.ts` 会自动参数化生成用例，无需改代码。
4. 跑 `npm run test:l2`。

### 4.3 新增普通 E2E

1. 从 `e2e/fixtures.ts` 引入 `test`（已登录 Ultra 的 `studioPage`）与 `expect`。
2. 定位器优先级：`getByRole` → 文本 → `data-testid` → 稳定 class；禁用 XPath。
3. 断言一律 Web-first（`await expect(...)` / `expect.poll`），禁止 `isVisible()` 瞬间断言。
4. 等待异步内容**必须正向断言**；负向断言在元素为空时立即通过（E2E-003 教训）。
5. 在 `test-cases-batchN.json` 写 `covers`，并登记到 `tools/check-e2e-matrix.mjs` 的 `CASES_FILES`。
6. 跑 `npm run test:matrix` 确认引用合法、覆盖率未回退。

---

## 5. 缺陷闭环（与台账联动）

```
发现（任一套件失败 / 用户反馈 / 审计）
  ↓ 立即写 DEFECT_REGISTER.md：ID、严重度、复现、根因、方案、进度=Open
  ↓ 定级：S0/S1 当天 InProgress；S2 三工作日；S3 下迭代
修复 → 状态 Fixed（编译/单测通过）
  ↓ 跑 test:regression（或新增定向用例）
验证 → 状态 Verified，台账写明回归用例 ID
  ↓ 跑 test:all
关闭 → 状态 Closed，同步 TEST_REPORT_*.md 与开发记录
```

**规则**：没有回归用例 ID 的缺陷不允许进入 Verified；没有全量通过记录的不允许 Closed。

---

## 6. Flaky 治理

| 步骤 | 做法 |
|---|---|
| 识别 | 同一用例在相同代码上间歇失败 ≥2 次 |
| 隔离 | 打 `quarantine` 标签，移出阻塞套件（用 Playwright `tags` 或单独 spec） |
| 建单 | 在 `DEFECT_REGISTER.md` 登记，指定 owner 与 SLA |
| 根因 | 共享状态 / 第三方依赖 / 脆弱定位器 / 瞬间断言 / 不可控数据，逐项排查 |
| 修复 | 用 fixtures 隔离、route mock、Web-first 断言替代；**禁止提高 retries** |
| 回归 | 连续跑 10 次全绿才解除隔离 |

E2E 中的 flaky 视为 stop-the-line：它比产品缺陷更危险，因为它让人不再信任测试结果。

### 6.1 本项目落地命令（IMP-005，2026-12-04）

```powershell
# 日常阻塞套件：排除 @quarantine 用例（标签用 test('name', { tag: '@quarantine' }, fn)）
npm run test:stable

# 识别：跑 N 轮全量，每轮 JSON 落入 e2e-report/flaky-runs/，自动跨轮汇总
.\run-flaky.ps1 -Rounds 3
# 判定：间歇失败 ≥2 次且至少 1 次通过 = flaky；全部失败 = 产品缺陷（进 DEFECT_REGISTER）

# 定向验证隔离用例
.\run-flaky.ps1 -Rounds 3 -Tag "@quarantine"

# 解除隔离前：连续 10 轮全绿
.\run-flaky.ps1 -Rounds 10 -Stable
```

产物：`e2e-report/flaky-summary.json`（跨轮汇总）、`roadmap/FLAKY_REGISTER.md`（隔离清单 + 待治理 backlog）。
注意：`retries` 恒为 0，**禁止**靠重试掩盖不稳定；`run-flaky.ps1` 的字符串字面量保持 ASCII，
避免 Windows PowerShell 5.1 按 ANSI 读取 UTF-8 导致解析错误。

---

## 7. 报告与门禁

- 每次全量跑完更新 `roadmap/E2E_COVERAGE_*.md`（用例数、四级覆盖率、失败清单、日志路径）。
- `npm run test:matrix` 的棘轮基线在 `roadmap/test-matrix/baseline.json`；覆盖率下降即失败。
- 提升后执行 `node tools/check-e2e-matrix.mjs --update-baseline`。
- 报告统一记录：模块、语言、测试方案、环境、案例数、结果、失败原因；不写本机路径/账号/密钥。

---

## 8. 变更检查清单（每次改动后逐条核对）

- [ ] 缺陷/改进项已登记台账并更新进度
- [ ] 新增用例的 `covers` 已写入矩阵且引用合法
- [ ] `npm test` 全绿、覆盖率 100%
- [ ] `npm run typecheck` 通过
- [ ] `npm run test:matrix` 通过（覆盖率未回退）
- [ ] 改动相关套件 + `test:regression` 通过
- [ ] 发版前 `npm run test:all` 通过
- [ ] `TEST_REPORT_*.md`、测评报告、` .codebuddy/memory/YYYY-MM-DD.md` 已同步
- [ ] 文档无本机绝对路径、账号、主机名、密钥指纹
