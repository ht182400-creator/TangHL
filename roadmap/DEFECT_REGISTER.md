# 缺陷台账（唯一权威） · 更新至 2026-12-04

> 规则：所有测试、审计、用户反馈发现的问题必须先登记到此文件，再进入修复。
> 禁止只在聊天里说"已修复"。每条缺陷必须有 **ID / 根因 / 修复方案 / 进度 / 回归用例**。
> 文档脱敏：不写本机绝对路径、账号、主机名、密钥指纹。

## 1. 状态与严重度定义

| 状态 | 含义 | 准入条件 |
|---|---|---|
| Open | 已登记，未开始修 | 有复现步骤或失败用例 |
| InProgress | 修复中 | 有明确方案与责任人 |
| Fixed | 代码已改 | 编译/单测通过 |
| **Verified** | 已回归验证 | 定向回归用例通过 |
| Closed | 已关闭 | 全量回归通过且文档同步 |
| Deferred | 暂缓 | 需用户确认或排期 |

| 严重度 | 定义 | 示例 |
|---|---|---|
| S0 | 阻断：核心路径不可用 | 全站接口熔断导致交易台打不开 |
| S1 | 严重：主要功能结果错误 | 数值口径错配、超时误杀 |
| S2 | 一般：显示/交互异常 | 空档显示 0.00/0、弹窗不响应 Escape |
| S3 | 轻微：体验或一致性 | 文档过时、测试工具报表重复 |

## 2. 已关闭缺陷

| ID | 标题 | 严重度 | 发现方式 | 根因 | 修复方案 | 进度 | 回归用例 |
|---|---|---|---|---|---|---|---|
| D-001 | 全局熔断误伤其它接口 | S0 | 用户截图 + 日志 | `deepthink.mjs` 用单个全局熔断计数，任一接口失败拖垮全部 | 改为 `Map<path,{fails,until}>` 路径级隔离，错误提示带 path | 2026-12-01 Closed | `tools/deepthink.test.mjs` 路径隔离用例 |
| D-002 | 聚合接口 8s 超时误杀交易台 | S1 | 昆船智能 301311 报 `This operation was aborted` | `/api/quote` 串行聚合十余数据源实测 14.98s，超时还计入熔断 | 聚合接口 20s；超时不计入熔断；前端首次/手动刷新失败自动重试一次 | 2026-12-01 Closed | `tools/deepthink.test.mjs` 慢响应用例 + 实测 14.98s HTTP 200 |
| D-003 | 涨停封板五档卖盘显示 `0.00 / 0` | S2 | 用户截图 | 把空档位渲染成 0 价 0 量 | 只过滤 `price<=0`；空档显示 `—`；固定 5 卖 + 5 买 | 2026-12-02 Closed | `tools/tradedesk.test.mjs` + `03-stock-desk.spec.ts` |
| D-004 | 缺失值被伪装成 0 | S1 | 深度分析对照审计 | `null/undefined/NaN` 走数字格式化路径显示 0 | 抽 `src/core/format.ts`，统一 `—` 口径 | 2026-12-02 Closed | `tools/coverage.test.mjs` 格式化边界用例 |
| D-005 | 五档 `vol=0` 被错误过滤 | S2 | 用户纠正 | 集合竞价/停牌的真实档位 `vol=0` 被当成空档 | 只按 `price>0` 过滤，允许 `vol=0` | 2026-12-02 Closed | `formatOrderLevels` 单测 |
| D-006 | `day_fund_5d[].main` 与后端 `main_net` 错配 | S1 | DTO 契约审计 | 前后端字段命名不一致导致副图无数据 | DTO 注释统一口径并传 `main_net` | 2026-12-02 Closed | `tools/tradedesk.test.mjs` |
| D-007 | day5 副图未传数据 | S1 | 截图 + 图表审计 | 渲染函数参数遗漏 | 补齐副图数据传参 | 2026-12-02 Closed | `03-stock-desk.spec.ts` day5 用例 |
| D-008 | 财务/分钟明细 null 导致显示 0 或抛错 | S1 | 边界值测试 | 未处理 `null` | 统一 `fmtOrDash` + try-catch | 2026-12-02 Closed | `tools/coverage.test.mjs` |
| D-009 | `table.ts` 重导出导致 typecheck 失败 | S2 | `npm run typecheck` | `export {x} from` 不创建本地绑定 | 改 `import` + `export` | 2026-12-03 Closed | `npm run typecheck` |
| D-010 | 覆盖率假象（92 项全绿但 src/ 零追踪） | S1 | 覆盖率审计 | `new Function` 加载 TS，V8 coverage 看不见 | esbuild bundle → `.cov/*.mjs` → 动态 import | 2026-12-03 Closed | `tools/coverage.test.mjs` + `check-coverage.mjs` |
| D-011 | 布局页「列表 K 线」表格行双击无法打开个股详情 | S2 | IMP-004 第二批 P03 | 单击 `onRow→apply()` 触发 `renderWorkspace()` 重建 DOM，双击第二下落在被替换行上，`ondblclick` 收不到 | 单击延迟 220ms，双击取消待执行单击 | 2026-12-04 Verified | `15-imp004-batch2.spec.ts` P03/P11 真实双击手势 |
| E2E-001 | 交易台弹窗不支持 Escape | S2 | E2E 探索 | `modal()` 未绑定 keydown | 加 Escape 解绑逻辑 | 2026-12-03 Closed | `03-stock-desk.spec.ts` 资金流弹窗 |
| E2E-002 | 覆盖率 96.03% 无法到 100% | S2 | 用户追问 | 8 个可达未测分支 + 4 个不可达死防御 | 补边界用例；删 `span||1` 等死代码 | 2026-12-03 Closed | 覆盖率 100% 门禁 |
| E2E-003 | 侧栏用例负向断言导致假失败 | S3（测试缺陷） | 第一批回归 | `not.toContainText` 在元素为空时立即通过 | 改 `expect.poll` 正向等待文本长度 >100 | 2026-12-04 Closed | `03-stock-desk.spec.ts` 侧栏用例 |
| E2E-004 | 布局页弹窗不支持 Escape | S2 | 第六批 E2E | `openModal()` 只绑遮罩点击，与交易台不一致 | 加 `keydown` 监听，弹窗移除时自动解绑 | 2026-12-04 Verified | `08-remaining-interactions.spec.ts` 添加面板/脚本指标 |
| TOOL-001 | 矩阵区间解析未展开 | S1（工具缺陷） | 覆盖率核对 | 右端 `T22` 带维度字母，`Number()` 失败 | 改纯字符串解析，右端剔除字母 | 2026-12-04 Closed | `check-e2e-matrix.mjs` 覆盖率更正 |
| TOOL-002 | 无效功能点 ID 静默忽略 | S2（工具缺陷） | 覆盖率核对 | 非通配符引用未校验 `inv.has(id)` | 加存在性校验，无效引用使门禁失败 | 2026-12-04 Closed | 同上 |
| E2E-005 | K04 引用不存在的 `shell.A08` 导致矩阵门禁失败 | S2（测试用例数据缺陷） | 文档同步后重跑矩阵门禁 | `test-cases-batch9.json` 手写引用时把「切换主题」误写为 A 系列；基线 shell 只有 A01~A07 | 改为基线真实存在的 `shell.B02@3`（切换主题按钮） | 2026-12-04 Closed | `node tools/check-e2e-matrix.mjs` exit=0；L2 36/583、L3 18/583 |
| TOOL-003 | 文档关系图点击后只显示 Markdown 源码且覆盖仪表板 | S2（可视化工具缺陷） | 用户截图反馈 | SVG `<a href="*.md">` 在 `file://` 下直接跳转，浏览器以 `text/markdown` 显示未渲染源码 | 生成脚本输出 6 份文档内容；仪表板内模态框 + 极简 Markdown 渲染，保留「打开源文件」新标签入口 | 2026-12-04 Closed | 浏览器实测弹窗、9 个表格渲染、URL 不变、按钮/Escape 可关闭、`pageerror` 0 |
| LAYOUT-001 | 关闭任意窗格都塌缩到第一格 | S1 | 上传前代码审查 | `removePane` 递归基例不比较 `id`，两个叶子时永远返回 `first`；E2E 只断言数量减少，漏检 | 内部 `prunePane` 按 id 删除并提升兄弟子树，外层保证至少保留一个窗格 | 2026-12-04 Closed | `tools/layoutPane.test.mjs` 7 项（含删除首/中/末、不可变、唯一窗格） |
| UI-001 | K线视图点副图按钮同时弹出两个配置弹窗 | S2 | 上传前代码审查 | 按钮 `onclick` 固定打开分钟配置，末尾又追加 K线配置监听器，两者都触发 | 改为按 `view` 分发，删除额外监听器（与右键菜单一致） | 2026-12-04 Closed | `19-imp003-final.spec.ts` F04~F07 + `03-stock-desk.spec.ts` 全绿 |
| UI-002 | 交易台弹窗非 Escape 关闭后监听器泄漏 | S2 | 上传前代码审查 | `onKey` 只在 Escape 分支解绑，✕/遮罩关闭后全局 keydown 监听残留 | 在 `onKey` 开头用 `mask.isConnected` 自检解绑 | 2026-12-04 Closed | `03-stock-desk.spec.ts` 弹窗用例 31/31 通过 |
| R09-B | 跨标签档位权限偶发读到「免费」 | S2（竞态） | flaky 多轮运行 | `store.scheduleSave` 有 300ms 防抖，`loginPro` 只等 DOM 显示 Ultra 就返回，token 尚未落盘，新标签 bootstrap 读不到登录态 | `loginPro` 末尾等 `localStorage` token 落盘；R09-B 再断言磁贴 `is-on` 确认导航成功 | 2026-12-04 Closed | 连续 3 轮 2/2 + 全量 257/257 |
| TOOL-004 | `run-flaky.ps1` 在 PS 5.1 写 UTF-16LE 且 `--grep` 正则被当管道符 | S2（工具缺陷） | 上传前代码审查 | `1>` 重定向经 `Out-File` 默认 UTF-16LE；正则含 `\|` 时 cmd /c 解析为管道 | 改用 `cmd /c` 字节级重定向，并给 `--grep` 参数整体加引号 | 2026-12-04 Closed | 含 `\|` 正则的 1 轮运行 JSON 解析成功 |
| TOOL-005 | 单轮报告损坏导致整个 flaky 汇总失败 | S2（工具缺陷） | 上传前验证 | 被中断的运行留下空 JSON，`JSON.parse` 抛错终止汇总 | `aggregate()` 逐文件 try-catch，跳过并 WARN，有效轮次单独计数 | 2026-12-04 Closed | 汇总跳过损坏报告后正常输出 3 轮 / 257 用例 |
| AUTH-001 | 退出登录后刷新自动恢复登录态 | S1 | 全运行时审查 | `store.save()` 只写 token 不删旧值；服务端 logout 只清内存会话，落盘 token 仍在 | 客户端 `removeItem` + 服务端 `clearToken()` 双清 | 2026-12-04 Closed | `tools/serverRegress.test.mjs` 2 项 + selftest 全绿 |
| API-001 | 中文请求体跨 TCP 包解析成乱码 | S1 | 全运行时审查 | `readBody` 以字符串累加 chunk，UTF-8 多字节字符被切包后解码失败，静默 `{}` | 按 Buffer 收集后一次性 UTF-8 解码；超限 413、非法 JSON 400 | 2026-12-04 Closed | 跨 chunk 解码测试 + selftest 14 模块全绿 |
| API-002 | 畸形 URL 编码导致静态服务抛未捕获异常 | S2 | 全运行时审查 | `decodeURIComponent(pathname)` 未捕获 `URIError`，位于统一 try/catch 之外 | try-catch 后返回 400 | 2026-12-04 Closed | `decodeURIComponent('/%ZZ')` 抛错可捕获测试 |
| CHART-001 | 资金副图把净流出吞成 0 | S2 | 全运行时审查 | `delta()` 用 `Math.max(0, v - prev)` 把负差分截断 | 保留负值，净流出可见 | 2026-12-04 Closed | `delta([10,15,12,12,5]) === [10,5,-3,0,-7]` |
| UI-003 | 指标多选器关闭后全局 keydown 监听泄漏 | S2 | 全运行时审查 | `multiSelect` 只 close 不移除 keydown，切页反复创建累积 | 增加 `destroy()`，个股页/布局页 cleanup 调用 | 2026-12-04 Closed | `tsc --noEmit` 0 + 全量 E2E |
| UI-004 | 风格页 RS 与象限取值不一致 | S3 | 全运行时审查 | 象限在轴对齐前用原始 rs/mom 计算，与显示曲线不同源 | 对齐后重算象限 | 2026-12-04 Closed | 全量 E2E |
| UI-005 | 图表销毁时未清除长按定时器 | S3 | 全运行时审查 | `destroy()` 未 `clearTimeout(longPressTimer)` | 销毁时清理并归零 | 2026-12-04 Closed | 全量 E2E |
| E2E-001 | 回放按钮用例偶发失败 | S3 | 全量回归 | 同名按钮存在于两个页面；数据未就绪时点击只提示不切换 | 限定可见页面作用域 + 等帧标签就绪 | 2026-12-04 Closed | 连续 3 轮通过 + 全量 257/257 |
| FEAT-001 | 行情表头关键字不能点击排序 | S3（功能缺口） | 用户截图反馈 | 行情页排序只靠顶部下拉框；表头是静态 th，且前端排序会只排当前页造成误判 | 表头改为可点击，点击触发服务端重排并同步下拉框；主/降级通道补 name→f14 与中文排序 | 2026-12-04 Closed | `02-pages-free.spec.ts` 新增用例，连续 3 轮 + 全量 258/258 |
| E2E-002 | 交易台 CSV 导出 / 30s 轮询用例受上游与页面状态影响 | S3 | 全量回归 | 五档偶发空盘口；mock 的 minute 为空导致导出无可写数据；后台页 hidden 时轮询不注册 | 五档 mock 提升到 openDesk 并补分钟数据；轮询用例 bringToFront + visibilitychange | 2026-12-04 Closed | 定向 2/2 + 全量 258/258 |

## 3. 待办改进项（非缺陷，但需排期）

| ID | 标题 | 优先级 | 状态 | 方案 | 计划 | 依赖 |
|---|---|---|---|---|---|---|
| IMP-001 | 关键业务路径 L2 数值断言不足（原 3.60%） | P0 | **Completed 2026-12-04** | 契约层 8 项 + UI 受控数据层 5 项，L2 升至 5.15%，7 条关键路径已覆盖 | 已完成 | 已完成 |
| IMP-002 | L3 健壮性偏低（原 1.20%） | P1 | **Completed 2026-12-04** | 已补并发切页、权限矩阵、500/断网恢复、弹窗监听，以及 RISK-08~11 四类场景共 12 项；方案见 `roadmap/RISK_SCENARIO_PLAYBOOK.md` | 已完成 | IMP-001 |
| OBS-001 | `/api/boards` 的 `mainNetInflow` 139/159 为 null | S3（契约口径澄清，非产品缺陷） | **Closed 2026-12-04** | 前端已按 `—` 显示；契约断言改 `nullable_number`，明确"数字或 null，禁止第三种形态" | 已关闭 | L2-C05 |
| OBS-002 | `dtExtra.C01` 基线声明 sparkline×3 但源码只有 2 处 | S3（基线声明偏差，非产品缺陷） | **Closed 2026-12-04** | `dtExtra.ts` 只在「股东户数」「北向资金」两处画 sparkline；IMP-003 已把 `dtExtra.C` counts 从 3 改为 2，items 改为两处真实渲染点 | 已关闭 | S13 + `imp004-batch4b.json` |
| IMP-003 | 功能点基线存在 29 个占位 ID（无独立控件标签） | P2 | **Completed 2026-12-04** | 根因：`counts` 按实例总数写、`items` 只列斜杠合并的分组标签，后段 ID 无标签。修复：code-explorer 逐项核对源码后把 items 展开到与 counts 等长（真实控件文本），3 处 counts 按源码校正（rrgAnalytics.B 21→25、backtest.I 5→6、agent.B 3→4、dtExtra.C 3→2）；34 个暴露的真实控件中 24 项修正 covers 旧 ID 映射、7 项新增 `19-imp003-final.spec.ts` 补测，剩 1 项 `rrgAnalytics.A10` 确认为非独立控件。L0 95.03%→99.83%（587/588），占位 ID 29→0 | 已完成 | 无 |
| IMP-004 | 未自动化交互（布局窗格拖拽、公告弹窗、订阅等） | P1 | **Completed 2026-12-04** | 四批共 66 项用例 + 7 项标注补全：14/15/16 常规与数据态、15 指针、17/18 常规收尾；所有「可测试」项已补完，残余占位 ID 由 IMP-003 收尾 | 已完成 | IMP-001 |
| IMP-005 | Flaky 用例治理 | P1 | **Completed 2026-12-04** | 基础设施已落地（`tools/flaky-tracker.mjs` + `run-flaky.ps1` + `FLAKY_REGISTER.md` + 6 项单测）；静态审计 37 处假绿守卫已修至 8 处（剩余均为配空态断言的合理可选），修正 6 个错误定位器；发现并修复 1 个真实 flaky（热力图色块点击，连续 5 轮全绿）；7 个 spec 共 130/130 回归通过。2 轮全量 257/257 全绿无真实 flaky。本轮修脆弱 `nth()`/`option[1]` 定位 8 处（源码加 aria-label）；修 selftest 3 类第三方依赖 flaky（conformance 裸 fetch、fallback 快照 vs 收盘 1% 断言、api 上游限流误判），连续 5 轮 selftest 14 模块全绿；canvas `.first()/.last()` 语义锚定 12 项已清零（源码补 data-testid，8 个 spec 133/133 通过，热力图连续 5 轮全绿）。最后两项 P2 也已清零：R09 跨标签 localStorage 改 expect.poll；checkPolling 发现"装时钟太晚"的假绿，改 addInitScript hook 定时器 + bringToFront，6 个页面真实断言预期间隔，连续 5 轮全绿。**台账 P0/P1/P2 全部清零**，仅剩持续监控机制 | 持续 | 无 |
| OBS-003 | `rrgAnalytics.A10` 3D 选中无独立命中检测 | S3（非独立控件，非产品缺陷） | **Closed 2026-12-04（Won't fix，非缺陷）** | `rrgScene3d.ts` 的 `draw(frame, selected)` 无独立 click 命中，`selected` 由统计表行选中（A05）/矩阵跳帧（A06）驱动，二者已覆盖。经复核：3D 画布本就是「展示选中结果的视图」而非选择入口，强行加命中检测等于新增产品功能，不属于缺陷修复；覆盖率 588 点中唯一未覆盖项即此，99.83% 为当前真实上限 | 不修复；如需 3D 直接选股另立需求 | A05/A06 |

## 4. 缺陷流转规则

```
发现（E2E/单测/用户/审计）
  → 立即登记本文件（Open + 复现）
  → 定级（S0~S3）与排期
  → InProgress（写修复方案）
  → Fixed（编译/单测通过）
  → Verified（定向回归用例通过，注明用例 ID）
  → Closed（全量回归通过 + 文档同步）
```

**S0/S1 必须当天进入 InProgress；S2 三个工作日内；S3 排入下个迭代。**
每批测试结束后把新增/状态变化的条目更新到本文件，并在 `TEST_REPORT_*.md` 追加执行证据。
