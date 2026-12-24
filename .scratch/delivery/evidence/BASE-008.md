# BASE-008 · 可重复的测试环境与联调命令

版本　Optisensus `feature/sunwentong` 合并 BASE-008（基于 `28f5c1a`）；tc-agent-runtime 集成工具 `692abaa`，外部执行调度修复 `f48e620`。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Prisma 7.10.1、Vitest 4.1.12。平台 API `f48e620851ab843d8f680d59a3bcf7aac5d5021c`、平台媒体 Worker `692abaa61cfeb5af69afa5e9f15932990826c07d`，均为 `0.1.0`。仅使用本机合成夹具、临时 PostgreSQL/Redis 容器、本地 COS 文件系统模拟器和本机模拟供应商，未连接真实 COS、模型、付费任务、生产数据库或远端环境。

复跑　合并后最终一键联调：`pnpm test:integration run --run-id base008-merge2`，退出 0，耗时 28.6 秒。根仓执行 `pnpm check`、`pnpm architecture --fitness`、`pnpm test`、`pnpm exec vitest run tools/dev/integration/integration.test.mts tools/dev/integration/integration-env.test.mts`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web test`、`pnpm affected`、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py` 与 `git diff --check`。tc-agent-runtime 执行格式检查、`@tongchong/platform-api` 类型检查、135/135 API 测试与构建。未推送、未部署、未创建 PR。

结果　`base008-merge2` 两批（`-a`、`-b`）均 `status: ok`、`failuresCount: 0`。`pnpm check` 通过（JS/TS 1211 个、Python 10 个、TS 7.0.2，Oxlint/Oxfmt/dependency-cruiser/Python 检查与 3 项导入契约全部通过）。`pnpm architecture --fitness` 通过（6 个套件 27/27、`newDebt=0`、可维护性提醒 0、重复片段对 460、新增重复率 0.54%）。`pnpm test` 通过（根 Vitest 118/118、媒体 3/3、Python 22/22），联调单测 10/10。数据库 19/19、业务 API 299/299、Web Node 91/91、浏览器 Node 17/17、Playwright 47/47。tc-agent-runtime 平台 API 15 个测试文件 135/135 通过并构建成功；其 `server.test.ts` 覆盖外部调度模式。`pnpm affected` 仍在既有 Knip 阶段退出 1：26 条未使用值导出与 73 条未使用类型导出均位于未改动模块，BASE-008 新增项为 0；其余已执行阶段通过。

## 验收覆盖

- **双仓命令与夹具。** Optisensus 新增 `pnpm test:integration`（`tools/dev/integration.mts`），提供 `prepare`、`seed`（幂等重跑 `prepare`）、`start`、`stop`、`down`、`inspect`、`verify`、`cleanup`、`preflight`、`run`；`--target local-synthetic` 仅允许本机合成目标，其余目标立即以 `PRODUCTION_TARGET_REJECTED` 拒绝。联调入口 `apps/web/app/workbench/integration/page.tsx` 展示四种测试身份、工作空间、工作台、项目、同名异版样片和业务账本。tc-agent-runtime `node platform/scripts/integration.mjs` 提供 `prepare`、`cleanup`、`inspect`、`control`、`health`，准备第二测试应用、独立数据库/队列/命名空间/对象/记录前缀和工作目录；凭据与临时密钥不进入命令行、日志或证据。
- **启停顺序与缺依赖检查。** `preflight` 复用 `pnpm run doctor` 与 `pnpm test:contract`，并核对 8 项构建/生成产物；缺失项进入 `missingChecks` 并在启动容器前失败。两批按 `data-services` → `platform-api` → `platform-worker` → `business-api` → `business-worker: not_applicable` → `optisensus-web` 启动，结束后 8 个进程均停止、compose 已 down。
- **服务版本、就绪与授权。** 两批均核对平台 API commit `f48e620851ab`、媒体 Worker commit `692abaa61cfe`、`/ready`、`workerReady: true` 和 trace 回显；业务 API 与 Web 健康检查返回 200。匿名访问 401，仅 `platform.probe` 令牌写存储 403；幂等重放复用同一 `executionId`，主应用与第二应用互读及越权认领均返回 403。
- **测试存储与模拟供应商。** 24 字节合成 PNG 按 8 字节分 3 片上传完成，完成重放返回同一版本；完整读取 200、Range 206、越界 416；写授权与跨应用拒绝场景均符合契约。模拟供应商以 `synthetic-provider-base008-merge2-a` 认领主执行，提交 `provider_fee_micros=360` 与 `compute_ms=1200`，输出 `out_base008-merge2-a_e56074`（SHA-256 `0a9cc2a9…`）。
- **并行两批隔离与幂等重跑。** A：`optisensus_test_int_ca29319a8efe72ef` / `tc_platform_test_rca29319a8efe`，服务端口 60470–60473、PostgreSQL 35286、Redis 35285；B：`optisensus_test_int_51a8d8ecfa4396d3` / `tc_platform_test_r51a8d8ecfa43`，服务端口 60547–60550、PostgreSQL 35288、Redis 35287。跨批 8 个 workspaceId、12 个 projectId/assetId/ownerNamespace/pricingRuleId、24 个 versionId/budgetAccountId 与 8 个身份 userId 无重叠。每批再次准备均为 `reused: true`、零新增、计数不变、前缀与端口稳定。
- **网页到账本闭环与脱敏证据。** A 批多工作台身份（`userId r9gzjY3sUJjji0RahhTVLt67M5HDipsu`，`ws_base008-merge2-a_multi`）在 `/workbench/integration` 查看同名异版 v1/v2，创建任务 `tsk_d5f18cc9-5deb-4ad8-9875-93e2e1241a04`、执行 `run_b3d2f0b7-2c9c-4958-8657-a8a14fe56074`、用量 `usage_dba89048-2866-46af-aadb-041c69919918`。预留后 `reservedAmount=1300`；完成后结算 4 条（两单位 reserve + settle），`limitAmount=200000`、`reservedAmount=0`、`settledAmount=1560`、`availableAmount=198440`；重复 reconcile 仍为 4 条。证据无密钥、密码或签名链接；Playwright 拦截非同源请求，`blockedExternalHosts: []`。截图见 `base-008/base-008-integration-initial.png`、`base-008/base-008-integration-succeeded.png`，首败见 `base-008/base-008-integration-failure.png`。
- **先留证、按 testRunId 清理两次与拒绝场景。** 清理前先写两批 pre-cleanup 与合并证据。8 个真实 CLI 拒绝场景全部退出 1 且无副作用。拒绝后 A 剩余 executions 3、B 剩余 2，存储与 Redis 完整。A 首次删除 runtime records 19、storageRows 10、files 3、redisKeys 3 并删业务库，此时 B 仍完整；A 二次清理 `alreadyClean: true`、删除计数 0。B 首次删除 records 8、storageRows 10、files 3、redisKeys 3 并删业务库，二次同样幂等。最终两批剩余计数均为 0、业务库不存在、非测试对照记录保留、`controls.pass: true`。

## 首败与修复

1. `base008-e2e01` 准备阶段因缺少 auth Prisma 生成客户端报 `ERR_MODULE_NOT_FOUND`；生成客户端并把两份产物纳入 `preflight`。
2. `base008-e2e02` 复用同一 JWT `jti` 导致防重放 401；改为每次请求签发新 `jti`。
3. `base008-e2e03` 多工作台身份合法共享 workspaceId，批内未去重导致隔离误报；改为批内去重后跨批比较。
4. `base008-e2e04` 解析器把数值 `progress` 当作字符串；修正后浏览器闭环通过，失败截图保留。
5. 拆分超限测试与辅助函数，消除 BASE-008 新增维护性债务和 Knip 新增项后，`newDebt=0`。
6. 合并后 `base008-merge1` 报 `PROVIDER_SIMULATION_FAILED`，模拟供应商认领返回 409 `LEASE_HELD`。原因是平台 API 启动时默认安装进程内 `ExecutionRunner`，与外部模拟供应商竞争执行租约。tc-agent-runtime 新增 `PLATFORM_EXECUTION_DISPATCH=inline|external`（默认 `inline`，外部 Worker 模式为 `external`），BASE-008 联调环境显式使用 `external`；新增配置与拒绝非法值测试后在 `base008-merge2` 完整通过。

## 缺口与边界

- **独立业务 Worker 不适用。** 本仓没有独立业务 Worker 进程，业务 API 在 reconcile 时同步调度中台并结算；证据记录 `not_applicable` 与原因。
- **仅本机合成与模拟范围。** 使用临时 PostgreSQL/Redis、本地 COS 模拟器、本机模拟供应商与合成 PNG；未验证真实 COS、真实供应商、跨机网络或生产隔离。
- **浏览器外联边界。** Playwright 拦截全部非同源请求；本次无外部请求，不能替代真实 COS 下载与远端联调。
- **既有 Knip 债务。** 工作区级 `pnpm affected` / `pnpm verify` 在既有 26+73 条未使用导出处阻断，BASE-008 新增项为 0；未放宽规则或删除范围外代码。
- **环境卫生。** 本次 `base008-merge2` 资源已全部清理、进程已停止；未触碰既有非本次运行资源。
