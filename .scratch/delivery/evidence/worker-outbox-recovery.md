# BASE-006 增量 · 业务后台 Worker 与 Outbox 恢复

票号　BASE-006 增量（业务后台任务推进与 `asset_hold_outbox`、`jm_hold_outbox` 恢复）

版本　Optisensus 本地提交 `207baff7`（基于 `c67680d8`，分支 `work/outbox-recovery`）；Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Prisma 7.10.1。仅使用临时 PostgreSQL、合成身份、本地 MP-003 故障模拟器与合成媒体样例，未连接真实 COS、真实模型、付费任务、生产数据库或远端中台。

复跑　在 `work/outbox-recovery` 工作树执行：`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/worker-tasks.test.mts apps/api/test/worker-recovery.test.mts apps/api/test/worker-rebind.test.mts apps/api/test/worker-outbox.test.mts apps/api/test/worker-media.test.mts`（23/23）、相关 API 回归 `tasks-*`、`executor-*`、`frame-studio-*`、`frame-jobs-*`、`remake-*`、`assets-http`、`jm-http`、`jm-016-recycle-http`、`platform-readiness` 共 24 文件 107/107，另 `asset-contract`、`mp003-legacy`、`mp003-v3-lifecycle` 9/9；`pnpm --filter @optisensus/database test`（39/39）；`pnpm test:containers`；`pnpm exec vitest run tools/dev/integration/integration-env.test.mts`（5/5）与 `tools/dev/integration/integration.test.mts`（5/5）；`pnpm check`；`pnpm architecture --fitness`；`pnpm test:contract`（27 文件 205/205）、`pnpm test:media`、`pnpm test:python`（22/22）；`pnpm verify`、`pnpm knip`；`git diff --check`。

结果　`pnpm check` 通过（JS/TS 3475 个、Python 10 个、TS 7.0.2 干净）；`pnpm architecture --fitness` 通过，28 项架构测试全部通过，`newDebt=0`、可维护性提醒 0（新增重复率 7.02% 仅提示）；定向 Worker 测试 23/23、相关 API 回归 107/107、数据库测试 39/39、容器角色边界与事务测试、联调辅助测试 10/10、契约测试 205/205、媒体与 Python 测试全部通过；`git diff --check` 为 0。`pnpm verify` 在既有 `knip` 阶段阻断，剩余 47 个未使用文件与 15 个未使用导出全部位于本票未改动的 `tools/dev/recovery/*`（QA-RECOVERY 工具）与 `apps/web/test/support/qa-cy-*.mts`；本票新增的文件与导出已清理为零，`pnpm verify` 的 `python:sync` 与工作区检查已通过。迁移 `20261231100000_worker_leases` 经数据库空库迁移、重复迁移、读回与角色边界测试验证。

## 增量范围

- 新增独立业务 Worker 入口 `apps/api/src/worker.ts` 与 `apps/api/package.json` 的 `worker` / `start:worker` 脚本；复用 Nest providers，通过 PostgreSQL 租约（`lease_owner` / `lease_expires_at`）原子领取 `business_tasks`、`asset_hold_outbox` 与 `jm_hold_outbox`，带续约心跳、过期接管与优雅停机。
- 任务推进复用现有 `TaskService` reconcile 路径，覆盖提交、查单、进度/终态、取消、授权阻塞与恢复、限流重试、人工 reconcile 兜底；跳过 `awaiting_approval`，保留终态冲突冻结。
- 中台丢失内存 grants 后，Worker 使用同一 `intentKey` 与同一请求摘要重发原任务请求完成重绑（重新签发 COS 读写授权），不增加平台执行、不修改 `localAttempts` 与既有 submit outbox 状态。
- `media.frame` 任务在 Worker 内复用 frame job / remake 输出验证、附件登记、取消清理与结算钩子，不绕过授权或附件保护。
- `asset_hold_outbox` 与 `jm_hold_outbox` 抽出可复用 drain 逻辑，继续复用 `AssetKernel` / `JmService` 业务实现，仅补充调度与租约。
- Prisma 迁移 `20261231100000_worker_leases` 增加租约与 `execution_rebound_at` 列及索引；更新数据库合成夹具读回字段与联调服务定义（业务 Worker 作为独立进程启动）。

## 自动化验证记录

- 定向 Worker 测试（5 个文件、23 项）：`worker-tasks.test.mts`、`worker-recovery.test.mts`、`worker-rebind.test.mts`、`worker-outbox.test.mts`、`worker-media.test.mts` 全部通过。覆盖无人工对账自动提交至终态、审批等待/批准/拒绝、授权过期阻塞与续签、取消/完成竞态与迟到结果、限流重试与耗尽后人工 reconcile、丢回执查单/丢请求同键补交、API 与 Worker 重启恢复、租约未过期不抢占与过期接管、空闲/宽限内/超时停机、双 Worker 并发不重复提交/结算、同键同摘要重绑且仅一条平台执行/一次结算、帧任务验图登记/拒绝不登记/取消清理、remake 输出验证与状态同步、asset/jm outbox 释放/重试/并发。
- 数据库：`pnpm --filter @optisensus/database test` 通过（含空库迁移、重复迁移与角色读回）；`pnpm test:containers` 通过（PostgreSQL 三模块读写、30 次越权拒绝、事务与 Redis 验证）。
- 联调工具：`pnpm exec vitest run tools/dev/integration/integration-env.test.mts` 5/5 通过；`tools/dev/integration/integration.test.mts` 5/5 通过。
- 工作区静态检查：`pnpm check` 通过（JS/TS 3475、Python 10、TS 7.0.2）；`pnpm architecture --fitness` 通过（28 项架构测试、`newDebt=0`、可维护性提醒 0）；`git diff --check` 通过。

## 首败与修复

1. Worker 入口首次测试预期失败：`apps/api/dist/worker.js` 不存在（首红）；实现并构建入口后通过。
2. 修改 Prisma schema 后 Worker 加载旧生成客户端报 `PrismaClientValidationError`；先完整构建 `@optisensus/database`（generate + tsc）再构建 API 后通过。
3. Worker outbox 测试探针一度连到默认库报 `42P01`；改用 `databaseAdminUrl(container.adminUrl, space.database)`。
4. 模拟器/测试竞态：结算在状态 succeeded 之后异步完成，改为同时等待 `budget_settled` 事件；重绑测试因周期刷新会多次提交，改为观察到第二次重绑后停第二个 Worker，再以长间隔 Worker 完成后续进度与终态，精确验证提交 2 次、`execution_rebound` 1 次、平台执行 1 条、结算 1 次。
5. `pnpm check` 首次失败为格式、未使用导入与 `no-base-to-string`；定向 `pnpm fix` 与类型修正后通过；本机 Python 工具缺失时执行 `pnpm python:sync` 后通过。
6. `pnpm architecture --fitness` 首败 `newDebt=14`（新文件/函数长度、复杂度、参数数量、文件有效行数）；拆分 Worker runtime 工厂、outbox drain、测试 flow 与 harness env 模块，并拆分 `worker-tasks`/`worker-recovery`/`worker-rebind` 等测试后复跑 `newDebt=0`。
7. 数据库测试首败：新增列使合成夹具读回多出 `leaseOwner`/`leaseExpiresAt` 等字段；更新 `fixture*.mts` 对应行定义后数据库测试通过。
8. `pnpm knip` 发现本票新增未使用导出；清理后剩余未使用项均位于本票未改动的既有 `qa-cy-local-stack` / `tools/dev/recovery` 文件。
9. 复跑 Worker 测试时，租约过期接管用例偶发在任务刚受理后立即断言租约已释放而失败（Worker 尚在 `finally` 释放中）；改为等待 `leaseOwner` / `leaseExpiresAt` 释放后再断言，23 项连续通过。

## 缺口与边界

- 自动化验证仅覆盖本机合成执行、本地 MP-003 故障模拟器、临时 PostgreSQL 与合成媒体；未连接真实 COS、真实模型、付费任务或远端中台，不能替代真实媒体验签或生产容量验证。
- 迁移 `20261231100000_worker_leases` 未对应 `tools/migration/cases.json` 中的编号样例，未运行对应编号的 `pnpm migration:gate`；由数据库迁移/读回与角色边界测试验证。
- 本次为后端 Worker、Outbox 与数据库改动，未新增或改变网页入口，因此无法提供页面截图；验证结果以上述命令与自动化测试为准。
