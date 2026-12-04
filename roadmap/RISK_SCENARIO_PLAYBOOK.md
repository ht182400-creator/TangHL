# 四个剩余风险场景：可复用测试方案与排期 · 2026-12-04

> 对应 `scenario-cases.json` 的 `RISK-08` ~ `RISK-11`。
> 状态：**已完成 2026-12-04**，12 项用例全绿，不拖到 12-08。
> 本文是 `TEST_LEVELS_DESIGN.md` 第 2.4 节（L3）的专项细化，遵循 `TEST_PROCESS.md` 第 4 节复用规则。

---

## 0. 为什么需要专项方案

这 4 个场景此前只在清单里登记为 `covered:false`，没有写明"怎么测、复用什么、断言什么"。
结果就是每次想补都要重新设计，无法复用。本文把它们固化成**数据驱动 + 共享 helper** 的可重复方案：
新增同类场景时只改 JSON 案例库，不改测试代码。

## 1. 总设计原则

| 原则 | 落地 |
|---|---|
| 受控数据 | 4 个场景全部用 `page.route` mock 后端响应，不用真实行情，消除偶发性 |
| Web-first 断言 | 一律 `await expect(...)` / `expect.poll`，禁止瞬间断言 |
| 测试隔离 | 每个测试独立 context；多标签场景显式用 `context.newPage()`，测完关闭 |
| 数据驱动 | 场景参数抽到 `e2e/data/risk-cases.json`，用 `forEach` 生成用例 |
| 复用优先 | 公共能力放 `e2e/fixtures.ts` / `e2e/risk-helpers.ts`，spec 只做编排 |
| 不靠重试 | flaky 先修根因，禁止 `retries` 掩盖 |

---

## 2. RISK-08：SSE 推送与轮询叠加

### 测试设计技术
**状态转换 + 错误推测**。历史缺陷 D-002（超时误杀）说明"双通道数据竞争"是高危区。

### 后端契约（已查证）
```
GET /api/stream/quotes?secids=...  →  text/event-stream
event: quotes
data: {"ts":...,"quotes":[...]}
```
`src/core/quoteStream.ts`：SSE 是首选，失败 3 次回退 `polling`；`document.hidden` 时关闭连接。

### 可复用 helper
```ts
mockSse(page, events: { ts:number, quotes:Quote[] }[])   // 拦截 SSE，按序推送受控事件
mockList(page, fixture)                                  // 拦截 /api/list，返回受控行情
```
放 `e2e/risk-helpers.ts`。

### 场景与断言
1. SSE 推送更新价格 → 页面显示新价格（证明 SSE 通道生效）。
2. SSE + 轮询同时到达不同值 → 页面显示**确定性结果**（按源码优先级），不能出现抖动/回退到旧值。
3. SSE 连续失败 3 次 → 触发 fallback 轮询，页面继续更新（数据黑洞回归哨兵）。
4. `document.hidden` → 连接关闭；恢复可见 → 重建连接。

### 验收标准
无 JS 错误；页面最终值与受控事件一致；不出现 `aborted`/熔断提示。

---

## 3. RISK-09：多标签页 localStorage 竞争

### 测试设计技术
**状态转换 + 边界值**。共享状态包括：档位、主题、自选、列配置、布局模板。

### 可复用 helper
```ts
openSecondTab(context, path)   // 同一 context 新开页，共享 localStorage
readSharedState(page, key)     // 读取 localStorage 键
```
放 `e2e/risk-helpers.ts`。

### 场景与断言
1. A 页切主题 → B 页收到 `storage` 事件并同步主题（或按设计刷新后同步）。
2. A 页切档位 → B 页刷新后权限一致，不出现"一半锁一半开"。
3. A 页改列配置 → B 页刷新后表头列数一致。
4. 两页同时改自选 → 最终状态确定，不出现丢失（若设计为 last-write-wins 则断言后者生效）。

### 验收标准
两页状态最终一致；无 JS 错误；不出现权限错配。

---

## 4. RISK-10：慢网下重复提交

### 测试设计技术
**错误推测 + 边界值**。历史缺陷集中在超时与重复操作。

### 可复用 helper
```ts
slowRoute(page, pattern, delayMs, response)  // 延迟响应模拟慢网
countRows(page, selector)                    // 统计结果行数，判断重复提交
```
放 `e2e/risk-helpers.ts`。

### 场景与断言
1. 添加警报：慢网 800ms，连续点两次「添加警报」→ 只产生 1 条警报。
2. 笔记保存：慢网下连续点两次「保存」→ 只有 1 条笔记，标题不重复。
3. 回测启动：慢网下双击「开始回测」→ 只跑一次，不出现两次净值曲线。
4. 超时后响应返回 → 页面不出现两份相同结果。

### 验收标准
副作用次数 == 1；无 JS 错误；按钮在请求期间有禁用态（若实现有）。

---

## 5. RISK-11：涨跌停 ±20% 与零值边界

### 测试设计技术
**边界值分析**（ISTQB 经典）：正好越界、刚好边界、极值、零值、缺失值。

### 可复用 helper
复用 `e2e/data/fixtures/list-controlled.json` 扩展边界记录，
用既有 `11-l2-ui-values.spec.ts` 的 `expectedText` 数据驱动机制。

### 边界值矩阵

| 输入 | 期望显示 | 依据 |
|---|---|---|
| `pct = 20` | `+20.00%`，红色 up | 涨停边界 |
| `pct = -20` | `-20.00%`，绿色 down | 跌停边界 |
| `pct = 0` | `+0.00%`，flat | 零值不是缺失 |
| `price = 0` | `0.00`（不是 `—`） | 0 是合法值 |
| `price = null` | `—` | 缺失值口径 |
| `pct = null` | `—` | 缺失值口径 |
| `pct = 999` | 不崩溃，显示原值或截断 | 极值鲁棒性 |

### 验收标准
格式化正确；不把 0 当缺失；不把缺失当 0；无 JS 错误。

---

## 6. 复用资产清单（实施时新增）

| 文件 | 职责 |
|---|---|
| `e2e/risk-helpers.ts` | SSE mock / 慢网 route / 多标签 / 行数统计 |
| `e2e/data/risk-cases.json` | 4 类场景的数据驱动参数 |
| `e2e/data/fixtures/list-boundary.json` | 涨跌停与零值边界受控行情 |
| `e2e/13-risk-scenarios.spec.ts` | 只做编排，不含重复逻辑 |
| `roadmap/test-matrix/test-cases-batch9.json` | 矩阵登记 |
| `scenario-cases.json` | 4 项 `covered` 改 true 并填用例 ID |

## 7. 排期与进度

| 阶段 | 内容 | 日期 | 状态 |
|---|---|---|---|
| 1 | 本文方案（选型、设计技术、复用资产、验收标准） | 2026-12-04 | 已完成 |
| 2 | 写 `risk-helpers.ts` + JSON 案例库 + fixture | 2026-12-04 | 已完成 |
| 3 | 实现 `13-risk-scenarios.spec.ts` 并跑通（12/12） | 2026-12-04 | 已完成 |
| 4 | 登记矩阵 batch9、更新场景口径、重跑门禁与仪表板 | 2026-12-04 | 已完成 |
| 5 | 同步 `DEFECT_REGISTER.md` IMP-002 与开发记录 | 2026-12-04 | 已完成 |

**实施中发现的三处测试脚本问题（已修）**：
1. `mockList` 把 JSON 文本误当文件路径 → 增加 `{`/`[` 前缀判断。
2. 多标签档位用例主动切到低档导致误判锁页 → 改为验证两页共享 Ultra 权限一致。
3. 慢网 mock 拦截 `**/api/**` 导致标的搜索无结果 → 收窄到 `**/api/user-data/**`。

**不再使用"2026-12-08"这个模糊日期**；当天方案当天实施，完成一项勾一项。
