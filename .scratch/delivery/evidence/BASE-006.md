# BASE-006 · 契约、持久执行与业务任务恢复

版本　Optisensus 独立提交 `3516f03`，并在 `feature/sunwentong` 与 CY-010、PL-006、SH-007 合并后由主线程独立复跑；tc-agent-runtime 独立提交 `d5ca4c2f`、合并提交 `af29ff48`。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、NestJS 12.3.2、Fastify 5.12.7、Prisma 7.10.1、Vitest 4.1.12。仅使用合成样例、本机模拟器、临时 PostgreSQL 容器与合成身份，未连接真实 COS、真实模型、付费任务、生产数据库或远端中台。

复跑　合并后的 Optisensus 按冻结锁文件安装依赖后执行 `pnpm check`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm test`、`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`、`python3 -B docs/check_tickets.py --write`、`python3 -B docs/check.py`、`pnpm knip` 与 `git diff --check`。合并后的 tc-agent-runtime 先重建平台数据库包，再执行 `pnpm exec tsc --noEmit -p platform/tsconfig.json`、`pnpm exec oxlint platform/api/src platform/database/src platform/sdk/src platform/sdk/test`、`pnpm exec oxfmt --check platform/api/src platform/database/src platform/sdk platform/contracts/mp-003-v2/pin.json platform/contracts/mp-003-v2/README.md`、`pnpm --dir platform/sdk test`、`pnpm --filter @tongchong/platform-db test`、`pnpm --filter @tongchong/platform-api test`、`pnpm --filter @tongchong/platform-api build`、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`、`node platform/scripts/verify.mjs` 与 `git diff --check`。

结果　合并后的 Optisensus 工作区检查通过，JS/TS 554 个、Python 10 个，TS 7.0.2 干净；架构门禁 6 个套件 27 项全部通过，`newDebt=0`、可维护性提醒 0（新增重复率 4.32% 仅作提示，门禁通过）；数据库测试 19/19 通过，含 33 张真实表、44 条合成读回记录及 `assets_app`、`books_app`、`imports_app`、`delivery_app` 等角色边界；业务 API 测试 150/150 通过（新增契约、旧版兼容、任务恢复、策略与历史 20 项）；根测试组媒体 3/3、Python 22/22、契约门禁 16 个文件 105/105 全部通过；文档检查通过。tc-agent-runtime 平台 TS7 与两个包 typecheck 通过，Oxlint 通过，Oxfmt 80 个文件格式一致；平台数据库 6 个文件 45/45、平台 API 13 个文件 110/110、SDK 9/9 测试通过；平台 API 构建成功，边界与发布元数据脚本测试 14/14，`platform/scripts/verify.mjs` 10/10 通过。两仓 `git diff --check` 均为 0；跨仓契约比较确认 MP-002 0.1.0（SHA-256 `a51607657283266a54e66752d4aad9a1e5744cb43e4bf99c465d33c02a8a8367`）、MP-003 0.1.0（SHA-256 `1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512`）与 MP-003 0.2.0（SHA-256 `97467f87eb4a45a77b3598fcf4c6e6db12075eeeddd0bfad318ad244e69e7a0c`）一致。`pnpm knip` 中 BASE-006 新增未使用导出已清理为零，剩余 16 条既有值导出与 77 条既有类型导出位于范围外模块，`pnpm verify` 仍在既有 Knip 阶段阻断。

## 验收覆盖

- **6A 精确契约与参数化规则。** 保留 0.1.0 原状，新增并按草案锁定 0.2.0 的整数 PTS + 有理时基 `MediaTime`、`timestamp` / `head` / `tail` 选帧策略、`DisplayPoint`、输入与输出对象版本、实际 PTS、探测映射、执行中续签和 `/v2/usage/{usageId}` 用量关联。输出格式（JPEG/PNG）、尺寸策略（`long-edge` / `box` / `source`）、JPEG 质量 1..100 与写授权内容类型/最大字节均由请求声明并校验，公共代码不按工作台名称分支；消费测试以 CY JPEG、IC PNG `box` 与 JM PNG `source`/`tail` 合成样例覆盖。0.2.0 与 0.1.0 摘要、pin、版本化 SDK `@tongchong/platform-media-sdk@0.2.0` 与 `sdk-lock.json` 两仓一致；正反样例、缺少/多余字段、不兼容版本、跨版本同键换参冲突和旧路径拒绝新版字段均被拒绝。
- **6A 幂等、错误与查单语义。** 幂等作用域包含客户端、环境、租户、命名空间、操作和幂等键；同键同参重放返回原执行，同键换参返回 `IDEMPOTENCY_CONFLICT`。查单只有明确 204 才触发同键自动补交；404、503、超时和畸形响应保持待核对且不补交。0.1.0 真正形状继续受理，0.2.0 执行可按原键或执行号回退到 0.1.0 查单/按号查询，查单投影不泄露新字段。
- **6B 中台持久执行。** `media_executions`、`execution_attempts`、`execution_events` 与 `usage_records` 持久化受理、执行号、尝试与 fencing token、租约续签/过期切换、单调进度、取消和权威终态；旧尝试迟到回写不能覆盖新尝试或终态。授权过期或失效不得派发，执行中续签与到期阻断可验证；进度与事件按序号传输，乱序或重复事件不倒退终态。429 模拟限流拒绝与恢复、调用方隔离与 `PerCallerConcurrencyLimit` / `unlimitedExecutionLimits` 资源限制接入点已验证，容量策略仍留给 MP-009，不以其替代。
- **6B 业务任务恢复与可靠性。** 新增 `business_tasks`、`business_task_intents`、`business_task_outbox`、`business_task_events`，任务、意图键与 Outbox 同事务落库；支持审批与拒绝终态、取消待审任务、授权更新与恢复、按工作台重试策略（重试上限/退避/可重试错误由请求声明，不含工作台名称分支）、显式对账补偿、重启恢复和按原单/原键找回同一次有效执行。丢回执、丢受理前请求、重复投递、进程重启、同键换参冲突、取消与完成竞态、断线重连补发均通过真实 HTTP + PostgreSQL + 模拟中台测试；任务表、Outbox 与队列扫描确认不保存授权链接，临时授权只在派发请求中携带。
- **SH-003 三类任务。** 节点任务覆盖进度事件断线补发、乱序不倒退、终态事件历史与恢复；剪辑任务覆盖重复投递、逆序事件和终态历史；口播任务覆盖取消意图、重连补发与重开后的历史查询。三类样例均通过任务 API 与 PostgreSQL 重启/恢复路径验证，公共恢复逻辑不按工作台名称分支。

## 首败与修复

1. 首次运行 `pnpm architecture --fitness` 报 `newDebt=19`，集中在模拟器、契约消费测试与任务测试的文件/函数长度、复杂度和参数数量。将模拟器拆为 router/submit/executions/api/model/http/shared/state/types 模块，并用上下文对象消除超参函数；拆分契约与任务测试及共享 harness，提取完成执行辅助函数。复跑架构门禁 `newDebt=0`、可维护性提醒 0。
2. 核对 MP-003 0.1.0 时发现提供方 v1 解析器错误要求 `role='source'` 与 `objectVersion`，会拒绝契约合法的 0.1.0 请求；同步修正运行时解析器、SDK、消费端校验、模拟器与样例，使真正 0.1.0 形状可受理，并从 `assetVersionId` 推导源对象版本。消费端旧版客户端原先错误携带 `operation` 与 `objectVersion`，已改正并补齐 0.1.0 严格字段校验与负样例。
3. 消费端输出校验最初拒绝合法负实际 PTS，且未强制 `sourceObjectVersion` 存在并与源对象版本一致；修正校验并在消费测试与 SDK 测试中补正向负 PTS 与版本不一致反例。
4. 业务中台网关最初在授权过期时伪造 30 秒续期，续签失败还会把本地授权改为 active；改为授权失效直接拒绝派发（401/403 对应 `AUTHORIZATION_EXPIRED` / `AUTHORIZATION_REVOKED`），续签失败保留原授权状态并记录事件，续签成功才同步有效期。
5. 任务 HTTP harness 初版相对导入与仓库根路径错误，且启动失败未释放已启动的模拟器与临时 PostgreSQL，导致首次 `tasks-http` 全失败并挂起；修正路径、补充启动失败清理后通过。
6. `pnpm check` 首次发现 8 个新文件格式问题、`ExecutionV2` 字段误写 `.id`（应为 `.executionId`）及未使用类型导入；定向 `pnpm fix` 与类型修正后工作区检查通过。运行时 `oxfmt --check` 另发现 2 个源文件格式差异，格式化后 80 个文件通过。
7. `pnpm contract:compare` 未传参默认指向相邻主工作树路径而失败；改传本票 tc-agent-runtime 工作树的 `platform` 目录后三份契约全部一致。
8. 主线程合并 CY-010、PL-006、SH-007 后，任务迁移与 CY-010 同用 `20261224080000` 前缀，已顺延为 `20261224110000_business_tasks`；同时把 `fixture.mts` 的新增夹具字段收束为交叉类型以满足单文件 400 行约束，保留 `authorizeProject` 兼容入口并委托现有 `authorizeProjectScope`。重建平台数据库产物后，两仓完整复跑全部通过。

## 缺口与边界

本票验证限定为本机合成执行、模拟中台 HTTP、临时 PostgreSQL 与业务角色边界；不连接真实 COS、真实 FFmpeg 解码、真实模型供应商、付费任务或生产数据库，不能证明真实媒体验签、CORS、跨域网络、多区域一致性、真实解码像素结果或生产容量。中台完成态只校验合成输出字段与策略/版本关联，不执行媒体解码或有损质量比对；真实帧选择、不放大和实际 PTS 的像素级验证仍归 MP-003 与后续真实联调。

自动恢复由显式对账接口 `POST .../tasks/{taskId}/reconcile` 驱动，本票未增加后台定时轮询 worker；调用方或运维在重启后按原单/原键对账可恢复，不宣称自动无人值守轮询。资源限制仅提供可替换端口与本地按调用方并发实现，队列、并发、时间、内存和临时盘等容量策略由 MP-009 验证，本票不替代 MP-009。真实 COS、模型、真实中台联调与生产部署不在本机授权范围。

本票为后端契约、API、数据库与恢复链路改动，没有新增网页入口，因此无法提供页面截图；验证结果以上述两仓命令输出、契约比较和自动化测试证据为准。
