# 四级测试层级设计：L0 / L1 / L2 / L3 的选型、依据、优缺点与实施路径

> 状态：**已实施并全量验收（2026-12-04）** · 日期：2026-12-04
> 本文先定设计再落地：第 1–7 节为选型与依据，第 8 节为实施结果。
> 关联文档：`TEST_DESIGN_STANDARD.md`（功能点矩阵）、`DEFECT_REGISTER.md`（缺陷台账）、
> `TEST_PROCESS.md`（执行流程，待写）、`E2E_COVERAGE_2026-12-03.md`（实测报告）。

---

## 0. 为什么先写这份文档

用户提出三个要求：

1. 不要只做 L2，L0 / L1 / L3 都要有方案。
2. 方案里必须说明 **如何选、为什么选、优缺点**。
3. 先形成方案文档，再实施。

此前的问题是"先写用例，再倒推覆盖率"，导致数字好看但质量没有提升。这次反过来：
先把每层的**目的、准入条件、优缺点、退出标准**讲清楚，再决定写什么用例。

### 0.1 方案依据（外部来源，非闭门造车）

| 来源 | 关键结论 | 本项目如何采纳 |
|---|---|---|
| [Playwright 官方最佳实践](https://playwright.net.cn/docs/best-practices) | 测用户可见行为；测试必须隔离；用 Web-first 断言而非立即断言；优先 `getByRole`/文本/`testid`；第三方依赖用网络拦截替代；CI 失败用 trace 而非视频 | L1/L2 断言用户可见结果；每测试独立 context；`expect.poll` 替代瞬间断言；mock 外部行情源 |
| [Playwright 参数化测试](https://playwright.doczh.com/docs/test-parameterize) | 数组/CSV/JSON + `forEach` 生成用例；少量固定数据用数组，大量外部数据用文件；项目级 `projects + use` 做多配置 | L2 案例库用 JSON 驱动，一套规则引擎跑全部端点 |
| [Playwright Fixtures](https://playwright.net.cn/docs/test-fixtures) | fixture 惰性加载、自动清理、可组合；比 `beforeEach` 更强的复用机制 | 抽 `e2e/fixtures.ts`，提供 `studioPage`（已登录 Ultra）与断言工具 |
| 测试金字塔 / Google 测试规模分层（[实践笔记](https://cloud.tencent.com/developer/article/2564854)、[策略指南](https://github.com/sandraschi/advanced-memory-mcp/blob/HEAD/skills/technical/testing-strategy-guide/modules/test-pyramid-and-planning.md)） | 单元 70% / 集成 20% / E2E 10%；E2E 保持精瘦，只覆盖关键用户旅程 | L0/L1 放 E2E，L2 的契约部分前移到 Node 层，避免把数值校验堆进浏览器 |
| 契约测试 / CDC（[Pact](https://pact.io/)、[契约 vs E2E](https://www.asserthired.com/compare/contract-testing-vs-end-to-end-testing)） | 契约测试在部署前发现字段/结构破坏，比 E2E 更早、更快、更稳；E2E 只留少量关键旅程 | 新增"契约层"：真实 API 断言字段结构与数值口径；不引入 Pact broker（见第 7 节取舍） |
| Flaky 治理（[Bitrise 千万次构建分析转述](https://testerhome.com/topics/44559?&order_by=created_at)、[DORA 影响](https://www.minware.com/blog/flaky-tests-impact-dora-metrics)） | 2022→2025 遭遇 flaky 的团队从 10% 增至 26%；策略是隔离/quarantine + 建单 + owner + SLA，E2E flaky 视为 stop-the-line | 第 5 节定义 quarantine 流程；E2E 不稳定先修根因，禁止靠重试掩盖 |

---

## 1. 四级模型总览

| 级别 | 一句话定义 | 回答的问题 | 典型断言 | 主要载体 | 速度 | 稳定性 | 单条成本 | 能抓到的缺陷 |
|---|---|---|---|---|---|---|---|---|
| **L0 存在性** | 页面/元素/画布确实出现，且没有报错 | "东西在不在？" | `toBeVisible()`、无 JS 错误、canvas 非透明像素 | Playwright E2E | 中 | 高 | 低 | 白屏、路由挂错、元素丢失、空白图表 |
| **L1 行为性** | 交互后状态发生**可观察**变化 | "点了有没有反应？" | `is-on` 切换、`aria-sort` 变化、`data-theme` 变化、弹窗开关、下拉值变化 | Playwright E2E | 中 | 高 | 中 | 按钮失灵、事件未绑定、状态不同步 |
| **L2 结果性** | 业务结果/数值**正确** | "数字对不对？" | API 字段口径、UI 显示值 == 受控数据、CSV 内容、盈亏计算 | Node 契约测试 + Playwright UI 断言 | 快（契约）/ 中（UI） | 高 | 中高 | 字段错配、格式化错误、计算错误、假数据 |
| **L3 健壮性** | 异常、边界、权限、并发下的行为 | "出事会不会崩？" | 断网不抛错、超时可恢复、锁页拦截、空/极值/超长输入、轮询与竞态 | Playwright + 虚拟时钟 + route mock | 慢 | 中低 | 高 | 熔断误伤、超时误杀、权限绕过、竞态覆盖 |

**关键原则**：四级不是"越高越好"，而是**回答不同问题**。L0 全绿不代表功能可用，L2 全绿也不代表异常下不崩。
质量结论必须同时报四个数字，禁止用其中任何一个冒充整体覆盖率。

---

### 1.1 四级模型可视化

```mermaid
flowchart BT
    L3["L3 健壮性<br/>异常 / 边界 / 权限 / 并发<br/>19/588 = 3.23%"]
    L2["L2 结果性<br/>数值口径 / 业务结果 / 契约<br/>40/588 = 6.80%"]
    L1["L1 行为性<br/>交互后状态变化<br/>380/588 = 64.63%"]
    L0["L0 存在性<br/>元素 / 画布 / 加载健康<br/>587/588 = 99.83%"]
    L3 --> L2 --> L1 --> L0
    style L0 fill:#1d3a5c,stroke:#4da3ff,color:#dbeafe
    style L1 fill:#1d4a3d,stroke:#3ddc97,color:#d1fae5
    style L2 fill:#4a3a12,stroke:#ffb454,color:#fef3c7
    style L3 fill:#4a1f2b,stroke:#ff6b6b,color:#fee2e2
```

### 1.2 层级选择决策树

```mermaid
flowchart TD
    A(功能点) --> B{用户可见?}
    B -- 否 --> Z[不写 E2E<br/>进 Node 单测 / 覆盖率门禁]
    B -- 是 --> C{只需确认在不在?}
    C -- 是 --> D[L0 存在性]
    C -- 否 --> E{只需确认有反应?}
    E -- 是 --> F[L1 行为性]
    E -- 否 --> G{结果数值影响决策?}
    G -- 是 --> H[L2 契约层 + UI 受控数据层]
    G -- 否 --> I{涉及异常/边界/权限/并发?}
    I -- 是 --> J[L3 健壮性]
    I -- 否 --> F
```

## 2. 分层详细设计

### 2.1 L0 存在性

#### 定义与边界

验证"用户能看到的东西确实存在"：页面可加载、按钮/输入框/下拉/表格存在、canvas 真的画了像素、无 JS 运行时错误。
**不验证**点击后的结果，不验证数值。

#### 如何选（准入规则）

一个功能点进入 L0 的条件：

- 它是用户可见的控件或渲染结果（按钮、表格、图表、弹窗入口）；
- 它的缺失会立即被用户感知（白屏、空图、按钮消失）；
- 它不依赖易变的外部行情数值。

不进 L0 的情况：内部函数、纯算法、用户不可见的 DOM 类名（除非该类名本身就是可见状态的载体）。

#### 为什么选它

- **成本低**：一条用例可覆盖十几个控件（如热图 13 个分段按钮）。
- **回归哨兵**：重构 UI 后最先发现"漏搬了某个按钮"。
- **定位快**：L0 失败基本可确定是渲染/路由问题，不用查业务逻辑。

#### 优点

- 实现简单、稳定、并行安全；
- 能在每次提交时跑（适合 smoke）；
- 对 DOM 结构变化的容忍度可通过"用户可见文本"定位策略提高。

#### 缺点（必须承认）

- **最强的假象来源**：元素存在 ≠ 功能正确。空白 canvas 也能通过 `toHaveCount(1)`。
- 控件全集校验会膨胀用例数量，但不增加业务信心。
- 对"隐藏后才出现的控件"（列设置浮层、选中色块后的打开详情）会产生假失败，需要按真实 UI 状态设计前置步骤。

#### 本项目实现方式

- 控件全集：`05-functional-matrix.spec.ts`（14 页声明式断言）。
- 画布非空：`canvasPainted()` 用 `getImageData` 采样 alpha 通道。
- 页面健康：`assertPageHealthy()` 检查无「加载失败/熔断/aborted」且文本非空。
- 常见陷阱（已踩过）：等待异步内容**禁止用负向断言**（`not.toContainText` 在元素为空时立即通过，见 E2E-003）。

#### 退出标准

所有 588 个功能点至少被一条 L0 用例触达；例外必须进 `DEFECT_REGISTER.md` 登记并说明原因。
当前：**587/588 = 99.83%**，唯一例外 `rrgAnalytics.A10` 为非独立控件（见 OBS-003）。

---

### 2.2 L1 行为性

#### 定义与边界

验证"交互之后状态发生了用户可观察的变化"：按钮点击、分段切换、下拉选择、弹窗开关、表头排序、图表 hover。
**不验证**变化后的数值是否符合业务含义（那是 L2）。

#### 如何选（准入规则）

- 操作是用户在页面上真实可做的（点击/输入/选择/悬浮/拖拽）；
- 结果能通过用户可见属性观察：`is-on`、`aria-sort`、`data-theme`、可见文本、弹窗出现/消失、input 值变化；
- 结果具有确定性（不随行情波动）。

#### 为什么选它

- L0 只能证明"在"，L1 证明"能操作"；绝大多数前端缺陷（事件没绑、状态没同步、弹窗关不掉）都在这一层被抓住。
- 成本低于 L2，且比 L0 更接近用户真实使用。

#### 优点

- 用 Playwright 的 Web-first 断言自动等待，稳定性高；
- 参数化后一套用例可覆盖多个页面（如 5 个页面的表头排序）；
- 缺陷定位明确：失败即"这个交互坏了"。

#### 缺点

- 只断言状态变化，不断言**变化的业务正确性**（主题切换成功但配色错误，L1 看不出来）；
- 依赖 UI 状态载体（class 名、aria 属性），设计重构时维护成本上升——需在"用户可见"与"实现细节"间取舍；
- 异步加载的等待设计错误会产生假失败（已发生两次：侧栏、财务面板）。

#### 本项目实现方式

- `expect.poll` 正向等待内容到达（禁止负向断言等待）；
- 分段/下拉参数化：`06-controls-matrix.spec.ts`；
- 弹窗 Escape 一致性：`08-remaining-interactions.spec.ts`（发现并修复 E2E-004）；
- 定位器优先级：`getByRole` → 文本 → `data-testid` → 稳定 class；禁止 XPath。

#### 退出标准

所有"交互型"功能点（A/B/S 维度）至少一条 L1 用例；关键交互（登录、锁页、导出、保存）必须有 L1。
当前：380/588 = 64.63%（历史快照为 284/583 = 48.71%）。

---

### 2.3 L2 结果性

#### 定义与边界

验证"用户拿到的结果/数字是正确的"：API 字段与数值口径、UI 显示值与数据源一致、计算结果、导出内容。

#### 如何选（准入规则）——关键业务路径清单

只有以下路径进入 L2，不是所有功能都值得：

| 业务路径 | L2 断言内容 | 为什么是 L2 |
|---|---|---|
| 行情列表 | `price > 0`、`high >= low`、`pct ∈ [-100,100]`；UI 显示值 == 受控数据 | 价格错误直接影响交易决策 |
| K线 | `high >= max(open,close)`、`low <= min(open,close)`、`volume >= 0`、时间递增 | OHLC 几何关系是硬约束 |
| 资金流 | 主力净额 = 超大单+大单+中单+小单（口径一致）；单位换算正确 | 曾出现 `main` / `main_net` 错配 |
| 五档盘口 | 只过滤 `price<=0`；`vol=0` 合法；空档显示 `—` 不是 `0.00/0` | 用户实际截图投诉过 |
| 回测 | 初始资金/手续费/滑点参与计算；净值曲线非空；交易明细条数一致 | 计算结果错误比 UI 错误严重得多 |
| CSV 导出 | 文件名格式正确；单元格数值与页面一致；空值导出为空不是 0 | 数据外带后无法在页面复核 |
| 财务/分钟明细 | `null` 显示 `—`，不显示 0 也不抛错 | 缺失值口径统一 |

#### 为什么选"契约层 + UI 受控数据层"双保险

- **契约层（Node，快）**：直接请求真实 API，用 JSON 规则断言结构与数值口径。
  - 优点：不启浏览器、秒级、稳定；字段改名/口径破坏在集成前就发现（契约测试的核心价值）。
  - 缺点：不能证明 UI 把数字正确渲染出来。
- **UI 层（Playwright，受控数据）**：用 `page.route` 拦截 API，返回固定 JSON，断言页面显示的数字与该 JSON 一致。
  - 优点：消除行情波动，数值断言可重复；直接验证"用户看到的数字"。
  - 缺点：mock 可能掩盖真实 API 返回异常 —— 所以必须与契约层配对，不能单独使用。

**两层互补是本项目 L2 的核心设计**：契约层证明"数据源对"，UI 层证明"渲染对"。

#### 优点

- 直接命中用户最在意的"数字对不对"；
- 契约层快且稳，适合每次提交；
- 数据驱动（JSON 案例库）后，新增一个端点断言 = 加一条 JSON 记录，不改代码。

#### 缺点

- 数值断言需要容差策略，处理浮点、千分位、单位换算，编写成本高；
- mock 数据需要维护，接口结构变更时 fixture 与契约案例要同步更新；
- UI 数值断言比存在性断言脆弱（文本格式变化会失败）——用"解析首个数字 + 容差"缓解。

#### 本项目实现方式（设计，待实施）

```
e2e/fixtures.ts              # 可复用 test + evaluateRules + numericFromText + expectNumericText
e2e/data/l2-contract-cases.json   # 契约案例库（端点 + 规则）
e2e/data/l2-ui-cases.json         # UI 数值案例库（mock 数据 + 期望显示）
e2e/data/fixtures/list-controlled.json  # 受控行情数据
e2e/10-l2-contract.spec.ts   # 参数化：读 JSON → request → evaluateRules
e2e/11-l2-ui-values.spec.ts  # 参数化：route mock → 打开页面 → expectNumericText
```

- 规则操作符：`eq / type / gt / gte / lt / lte / between / exists / len_min / each / cross_gte`。
- 容差：价格 `0.005`，百分比 `0.01`，金额按量级相对误差；断言一律用 `expect.poll`。
- 契约层不断言易变的具体行情值，只断言结构与口径（这是它能稳定的原因）。

#### 退出标准

第 2.3 节清单中的 7 条关键路径全部有 L2 用例（7/7）；契约端点覆盖 `/api/health`、`/api/tiers`、`/api/list`、`/api/kline`、`/api/boards`、`/api/deepthink/quote_detail`。
当前：L2 40/588 = 6.80%（历史快照 21/583 = 3.60%）；控件分母偏低属正常，业务保障看场景口径 7/7。

---

### 2.4 L3 健壮性

#### 定义与边界

验证异常、边界、权限、并发条件下的行为：网络失败、服务熔断、超时、空输入、极值、超长字符串、权限锁页、轮询与 SSE 叠加、快速切页。

#### 如何选（准入规则）

用三种测试设计技术选点，不靠灵感：

| 技术 | 产出 |
|---|---|
| 边界值分析 | 空字符串、0、负数、超长（500 字符）、极值、刚好越界 |
| 错误推测 | 依据历史缺陷（D-001 熔断、D-002 超时、D-005 vol=0）反推同类场景 |
| 状态转换 | 登录/未登录 × 档位 × 页面权限；加载到成功/失败/超时；打开→关闭→重开弹窗 |

#### 为什么选它

用户投诉最强烈的往往是健壮性问题（`This operation was aborted`、卖出全 0、锁页失效），
而这类问题在 L0/L1/L2 的正常路径里永远发现不了。

#### 优点

- 能发现正常路径无法暴露的底层缺陷；
- 一次设计可复用 across 页面（权限矩阵、断网方案）。

#### 缺点（必须承认）

- **最慢、最不稳定**：依赖时钟、网络拦截、异步竞态；
- 虚拟时钟使用不当会导致整批超时（`page.clock.install()` 必须在登录/加载之后；`fastForward` 传数字毫秒）；
- 并发/竞态用例天然有偶发性，必须配合 quarantine 机制，不能让它阻塞主干。

#### 本项目实现方式

| 场景 | 手段 | 已有用例 |
|---|---|---|
| 网络失败 | `page.route('**/api/**', route => route.abort())` | `05-functional-matrix.spec.ts` |
| 轮询 | `page.clock.install()` + `fastForward(ms)` | `09-final-gaps.spec.ts`（6 条） |
| 空/超长/非法数值 | 直接输入边界值 | `05-functional-matrix.spec.ts`（3 条） |
| 权限 | 清 localStorage + 未登录访问 Pro+ | 同上 + `04-pages-pro.spec.ts` |
| 并发切页 / SSE 竞态 | 已补：快速切页 + SSE 推送/轮询叠加/失败回退，见 `RISK_SCENARIO_PLAYBOOK.md` | IMP-002（已完成） |

#### 退出标准

- 每个核心 API 至少 1 条失败路径用例；
- 五档权限矩阵全覆盖；
- 并发/竞态场景有专项用例（IMP-002 已完成 12 项风险场景）。

当前：L3 19/588 = 3.23%（历史快照 7/583 = 1.20%）；风险场景口径 12/12。

---

## 3. 层级选择决策树

面对一个功能点，按以下顺序决定写哪一级：

```
Q1 这个点用户能看见吗？
   否 → 不写 E2E（进 Node 单测 / 覆盖率门禁）
   是 ↓
Q2 只需确认"在不在"就能防住主要风险吗？
   是 → L0（存在性）
   否 ↓
Q3 只需确认"点了有反应"吗？
   是 → L1（行为性）
   否 ↓
Q4 结果/数字的正确性是否影响用户决策？
   是 → L2（契约层 + UI 受控数据层）
   否 ↓
Q5 是否涉及异常/边界/权限/并发？
   是 → L3
   否 → 停在 L1 即可，不要为了层级而升级
```

### 配比建议（参考金字塔）

| 层级 | 建议占比 | 理由 |
|---|---:|---|
| L0 | 30–40% | 数量多但便宜，做回归哨兵 |
| L1 | 30–35% | 交互覆盖主体 |
| L2 | 20–25% | 关键业务路径，价值最高 |
| L3 | 5–10% | 必要但昂贵，控制规模 |

**不要追求每层都是 100%**：L2 覆盖 7 条关键路径比 L2 覆盖 583 个点更有价值。

### 什么情况下不写自动化

- 一次性验证、第三方不可控页面、纯视觉审美判断、需要真人判断的体验问题；
- 外部行情数据易变且没有 mock 手段时，不做数值断言（改做口径断言）。

---

## 4. 复用架构（为后续测试设计）

```
e2e/
  fixtures.ts                     # 可复用 test / 规则引擎 / 数值断言
  helpers.ts                      # 登录、页面健康、错误收集（已有）
  data/
    l2-contract-cases.json        # 契约案例库（新增端点只改这里）
    l2-ui-cases.json              # UI 数值案例库
    fixtures/list-controlled.json # 受控行情数据
  10-l2-contract.spec.ts          # 参数化契约测试
  11-l2-ui-values.spec.ts         # 参数化 UI 数值测试
roadmap/
  DEFECT_REGISTER.md              # 缺陷唯一台账
  TEST_PROCESS.md                 # 执行/回归/复用流程（待写）
```

复用规则：

1. **新增用例先查 `fixtures.ts` 有没有现成工具**，禁止重复实现登录/数值解析/规则判断。
2. **数据驱动优先**：同类断言超过 3 条就抽 JSON 案例库，用 `forEach` 生成测试。
3. **稳定定位器**：`getByRole` / 文本 / `data-testid`，避免 CSS 类名和 DOM 层级。
4. **每个测试独立**：Playwright 默认每测试独立 context；不要跨测试共享 localStorage 或数据。
5. **测试名含参数值**：保证唯一且失败时可读。

---

## 5. 执行策略（四级如何跑）

| 套件 | 包含内容 | 触发时机 | 目标时长 |
|---|---|---|---|
| **Smoke** | L0 关键页面 + L1 登录/锁页 | 每次提交 | <3 分钟 |
| **Contract** | Node 单测 + L2 契约层 | 每次提交 | <1 分钟 |
| **Full** | 全部 L0–L3 | 每日夜间 / 发版前 | 可接受较长 |
| **Regression** | 缺陷台账中每条 Closed 缺陷的回归用例 + 改动模块相关用例 | 每次修复后 | 按范围 |

触发矩阵：

- 改 UI 组件 → Smoke + 相关 L0/L1；
- 改 API 字段/计算 → Contract + L2 UI 数值；
- 改熔断/超时/权限 → L3 定向 + Full；
- 发版 → Full + Contract + 覆盖率门禁。

**Flaky 治理**：不稳定用例先打 `quarantine` 标签移出阻塞套件，同时建缺陷单（owner + SLA），
禁止靠 `retries` 掩盖。E2E flaky 视为 stop-the-line（参考 Google/Bitrise 实践）。

---

## 6. 与缺陷台账的闭环

1. 任何层级发现的问题 → 立即写入 `DEFECT_REGISTER.md`，带复现步骤与严重度。
2. 修复方案写入台账 `InProgress` 阶段。
3. `Verified` 必须注明**定向回归用例 ID**。
4. `Closed` 前必须跑过第 5 节的 Regression 套件。
5. 每批测试结束在 `TEST_REPORT_*.md` 追加执行证据（用例数、日志路径、失败清单）。

---

## 7. 风险与取舍（知无不言）

| 取舍 | 决定 | 理由 |
|---|---|---|
| 是否引入 Pact broker | **不引入** | 本项目是单端口 Node 代理 + Python 引擎，没有多消费者独立部署；轻量 JSON 规则引擎已能覆盖字段口径，引入 Pact 成本大于收益 |
| 是否把 L0 冲到 100% | **不强行** | IMP-003 后占位 ID 已清零（29→0）；唯一未覆盖 `rrgAnalytics.A10` 无独立命中检测，由 A05/A06 驱动（OBS-003），为它补用例是粉饰数字 |
| 是否所有功能都升 L2 | **不** | L2 成本最高；只对 7 条关键业务路径做，其余停在 L1 |
| 是否 mock 全部 API | **只 mock L2 UI 层** | 契约层必须用真实 API，否则两层都假；L0/L1 用真实 API 才能发现集成问题 |
| 是否用 `retries` 解决 flaky | **禁止** | 重试掩盖根因；用隔离、稳定定位器、Web-first 断言解决 |
| 是否断言 CSS 类名 | **仅限状态载体** | `is-on`/`aria-sort` 是用户可观察状态，可以用；纯布局 class 不用 |
| 虚拟时钟是否用于所有轮询 | **只用于 L3** | 会改变测试时序语义，L0/L1 不用 |

---

## 8. 实施计划（确认后执行）

| 阶段 | 内容 | 产出 | 状态 |
|---|---|---|---|
| 1 | 方案确认（本文） | 方案文档 | 已完成 |
| 2 | L2 契约层：fixtures + 规则引擎 + JSON 案例库 + `10-l2-contract.spec.ts` | 8 项契约测试 | **已完成，8/8 通过** |
| 3 | L2 UI 层：受控数据 + `11-l2-ui-values.spec.ts` | 5 项 UI 数值测试 | **已完成，5/5 通过** |
| 4 | L1/L3 补强：并发切页、权限矩阵、500/断网、弹窗监听 | `12-l1l3-reinforce.spec.ts` 6 项 | **已完成，6/6 通过** |
| 5 | `TEST_PROCESS.md` + package.json 分层脚本 | 6 套命令 | **已完成** |
| 6 | 文档同步（测评报告、测试报告、开发记录） | 可审计 | 已完成 |

**当时实施后实测**：L0 80.96% / L1 49.40% / L2 5.15% / L3 1.72%；
E2E 182 项、单测 117 项全绿；契约 8/8、L2 13/13、冒烟 26/26、回归 71/71 通过。

**当前最终实测（IMP-003/004/005 全部完成）**：L0 587/588 = 99.83% / L1 380/588 = 64.63% /
L2 40/588 = 6.80% / L3 19/588 = 3.23%；业务场景 7/7、风险场景 12/12；
E2E 全量 257/257、单测 123/123、selftest 14 模块全绿、覆盖率 100%。

**实施中发现并处理的契约口径问题**：`/api/boards` 的 `mainNetInflow` 在 159 条记录中
139 条为 `null`（上游缺失），前端 `capital.ts` / `research.ts` 已正确显示 `—`。
契约断言原写死 `type: number` 导致假失败，已扩展规则引擎 `nullable_number`，
口径明确为"有限数字或 null，不允许第三种形态"，记入 `DEFECT_REGISTER.md` 的 OBS-001。

---

## 附录：本次方案引用的公开资料

1. Playwright 官方最佳实践：<https://playwright.net.cn/docs/best-practices>
2. Playwright 参数化测试：<https://playwright.doczh.com/docs/test-parameterize>
3. Playwright Fixtures：<https://playwright.net.cn/docs/test-fixtures>
4. Pact 契约测试：<https://pact.io/>
5. 契约测试 vs E2E：<https://www.asserthired.com/compare/contract-testing-vs-end-to-end-testing>
6. 测试金字塔与策略指南：<https://github.com/sandraschi/advanced-memory-mcp/blob/HEAD/skills/technical/testing-strategy-guide/modules/test-pyramid-and-planning.md>
7. Google 软件工程实践笔记：<https://cloud.tencent.com/developer/article/2564854>
8. Flaky 趋势与治理（社区转述 Bitrise 数据）：<https://testerhome.com/topics/44559?&order_by=created_at>
9. Flaky 对 DORA 指标影响：<https://www.minware.com/blog/flaky-tests-impact-dora-metrics>
