# BASE-006 · 契约、持久执行与业务任务恢复

**What to build:** 分两段交付：先锁定通用契约与兼容 SDK，再完成一套任务恢复机制。中台写执行和租约，业务仓写 Outbox 与订阅。提供资源限制接入点，具体容量策略只由 MP-009 实现。合成执行不写媒体解码。

**Blocked by:** BASE-005、FRAME-01

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（`base-006` 工作树续接主线程）

**验收证据**　evidence/BASE-006.md

**复用核对**　已核对 BASE-005 的对象授权、临时 PostgreSQL 容器与合成夹具，BASE-004 的成员/工作台开通/不透明 `ownerNamespace`/项目身份隔离，MP-003 0.1.0 契约与既有 `frame-receipts-gaps` 门禁，以及 tc-agent-runtime 现有服务认证、平台数据库迁移和测试结构；复用本机合成模拟器与 HTTP 测试夹具，不按工作台名称写公共分支，不导入参考快照或跨仓源码。新增 MP-003 0.2.0 契约与版本化 SDK、中台持久执行/租约/取消/用量与限流接入点、业务任务/意图/Outbox/事件及恢复历史。

**写入文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/src/app.module.ts、Optisensus/apps/api/src/workbench-access.service.ts、Optisensus/apps/api/src/mp-003-client-support.ts、Optisensus/apps/api/src/mp-003-client.ts、Optisensus/apps/api/src/mp-003-contract.ts、Optisensus/apps/api/src/mp-003-validation.ts、Optisensus/apps/api/src/task-approval.ts、Optisensus/apps/api/src/task-authorization.ts、Optisensus/apps/api/src/task-cancel.ts、Optisensus/apps/api/src/task-database.service.ts、Optisensus/apps/api/src/task-dispatch.ts、Optisensus/apps/api/src/task-execution.ts、Optisensus/apps/api/src/task-lookup.ts、Optisensus/apps/api/src/task-media.gateway.ts、Optisensus/apps/api/src/task-policy.ts、Optisensus/apps/api/src/task-reconcile.ts、Optisensus/apps/api/src/task-records.ts、Optisensus/apps/api/src/task-service-shared.ts、Optisensus/apps/api/src/task-store-codec.ts、Optisensus/apps/api/src/task-store.ts、Optisensus/apps/api/src/task.controller.ts、Optisensus/apps/api/src/task.service.ts、Optisensus/apps/api/test/mp003-consumer.test.mts、Optisensus/apps/api/test/mp003-legacy.test.mts、Optisensus/apps/api/test/tasks-http.test.mts、Optisensus/apps/api/test/tasks-policy-http.test.mts、Optisensus/apps/api/test/tasks-history-http.test.mts、Optisensus/apps/api/test/support/tasks-http-harness.mts、Optisensus/apps/api/test/support/mp-003-simulator-api.mts、Optisensus/apps/api/test/support/mp-003-simulator-executions.mts、Optisensus/apps/api/test/support/mp-003-simulator-http.mts、Optisensus/apps/api/test/support/mp-003-simulator-model.mts、Optisensus/apps/api/test/support/mp-003-simulator-router.mts、Optisensus/apps/api/test/support/mp-003-simulator-shared.mts、Optisensus/apps/api/test/support/mp-003-simulator-state.mts、Optisensus/apps/api/test/support/mp-003-simulator-submit.mts、Optisensus/apps/api/test/support/mp-003-simulator-types.mts、Optisensus/apps/api/test/support/mp-003-simulator.mts、Optisensus/contracts/mp-003-v2/openapi.json、Optisensus/contracts/mp-003-v2/pin.json、Optisensus/contracts/mp-003-v2/sdk-lock.json、Optisensus/contracts/mp-003/contract.test.mts、Optisensus/infrastructure/database/prisma/business/schema.prisma、Optisensus/infrastructure/database/prisma/business/migrations/20261224080000_business_tasks/migration.sql、Optisensus/infrastructure/database/src/fixture.mts、Optisensus/infrastructure/database/src/fixture-tasks.mts、Optisensus/infrastructure/database/src/prisma.mts、Optisensus/infrastructure/database/src/roles.mts、Optisensus/infrastructure/database/support/task-queue-scan.mts、Optisensus/infrastructure/database/test/database.test.mts、Optisensus/infrastructure/database/test/ownership-registry.test.mts、Optisensus/tools/dev/frame-receipts-gaps.test.mts、Optisensus/tools/dev/ownership.json、Optisensus/.scratch/delivery/issues/BASE-006.md、Optisensus/.scratch/delivery/evidence/BASE-006.md、tc-agent-runtime/platform/api/src/main.ts、tc-agent-runtime/platform/api/src/server.ts、tc-agent-runtime/platform/api/src/execution.test.ts、tc-agent-runtime/platform/api/src/execution/contract.ts、tc-agent-runtime/platform/api/src/execution/http.ts、tc-agent-runtime/platform/api/src/execution/limits.ts、tc-agent-runtime/platform/api/src/execution/service.ts、tc-agent-runtime/platform/contracts/mp-003-v2/README.md、tc-agent-runtime/platform/contracts/mp-003-v2/openapi.json、tc-agent-runtime/platform/contracts/mp-003-v2/pin.json、tc-agent-runtime/platform/database/prisma/schema.prisma、tc-agent-runtime/platform/database/prisma/migrations/20261224020000_media_executions/migration.sql、tc-agent-runtime/platform/database/src/execution-repository.ts、tc-agent-runtime/platform/database/src/index.ts、tc-agent-runtime/platform/database/src/integration.test.ts、tc-agent-runtime/platform/sdk/package.json、tc-agent-runtime/platform/sdk/tsconfig.json、tc-agent-runtime/platform/sdk/src/index.ts、tc-agent-runtime/platform/sdk/test/sdk.test.mjs

**原任务归属**　BASE-006、MP-004、SH-003

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**MP-004 总要求**　中台范围为「写前落库、幂等、租约、进度、取消、异步查单与执行记录」。业务仓范围为「业务阶段、审批与恢复条件」。必验。

**SH-003 总要求**　复用写前落库、幂等查单、执行队列、进度传输、限流与调度。分别保留节点、剪辑和口播任务页，重试与取消规则由业务模块决定。

**交付分段**　A 段锁定通用契约与兼容 SDK；B 段完成持久执行、恢复与事件。A 段通过不替代 B 段。

## 验收标准

- [x] 保留 0.1.0，按 [0.2.0 草案](../../../contracts/mp-003-v2/openapi.json) 核对精确时基、输入输出版本、实际 PTS 和用量关联。锁定前把输出格式、尺寸或长边上限、质量和选帧策略参数化，覆盖 CY 的 JPEG 与 IC、JM 的 PNG 规则，不按工作台名称写分支。查单只有明确的 204 可自动补交，404 或超时保留待核对。

- [x] [BASE-006](../../foundation/issues/06-execution.md)　先交付兼容 SDK，再用合成执行验证一次提交可恢复，实际解码由 MP-003 负责。逐条核对链接内原验收标准。
- [x] **MP-004**　不同调用方注入回执丢失、进程重启与租约切换，从原键找回同一次有效执行。
- [x] 旧尝试不能覆盖新结果，授权失效不得派发，退回兼容版本仍可查单。
- [x] **SH-003**　用三类任务样例验证进度、取消意图、断线补发与重开后的历史。
- [x] 乱序事件不能倒退终态，重试规则由工作台提供。
