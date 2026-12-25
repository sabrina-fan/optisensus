# QA-RUNTIME 验收证据 · 跨仓契约与执行器验收

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-runtime`（分支 `work/qa-runtime`，HEAD `e0cd4f8af73665b8d93ef1fbe2a85f08a8104020`）；tc-agent-runtime 只读基线 `/Users/tongchong/Desktop/tc-agent-runtime`（分支 `feature/sunwentong`，HEAD `9a1504396c79826d4b81c5717cfa0f8189864fa6`，工作区无改动）。Node v26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12、FFmpeg/ffprobe 9.1、Playwright/Chromium 1.66.1（Chromium 161.0.8219.4）；Docker 上下文 `colima-optisensus`（2 CPU / 4 GiB，PostgreSQL 17、Redis 7）。两仓六份契约逐字节一致：MP-002 `0.1.0` SHA-256 `a51607657283266a54e66752d4aad9a1e5744cb43e4bf99c465d33c02a8a8367`、MP-003 `0.1.0` `1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512`、MP-003-V2 `0.2.0` `97467f87eb4a45a77b3598fcf4c6e6db12075eeeddd0bfad318ad244e69e7a0c`、MP-003-V3 `0.3.0` `63b00cb58051b0380c4f8ec7b8ddc0b1077ded0b954e419507e2657eaf86e6b6`、MP-005 `0.6.0` `013a86fb60e54cd35df42db878b3e1124596e2b4564f4d49166550637c3afe5d`、MP-006 `0.4.0` `2f1652b376cf8330d286b6fac1ea57371adad46ab63c7f0173077dd1a5ab2465`。仅使用合成样片、合成账号、临时 PostgreSQL/Redis 容器、本机模拟供应商与本地模拟 COS；未连接真实 COS、真实模型供应商、付费任务、生产数据库或 SCRM，`references/` 全程只读；`tc-agent-runtime` 未修改。本轮无两仓源代码提交，仅在 Optisensus 分支本地提交本票证据与工单。

复跑　Optisensus 执行 `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`、`pnpm test:contract`、`pnpm check`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web build`、`pnpm test:containers`、`node tools/dev/integration.mts run --run-id qa-runtime-20261225 --workdir .cache/qa-runtime-integration --evidence-dir .scratch/delivery/evidence/qa-runtime --runtime-root /Users/tongchong/Desktop/tc-agent-runtime`、`node tools/dev/integration.mts preflight --runtime-root /Users/tongchong/Desktop/tc-agent-runtime`、`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{identity-config,identity-http,permissions-http,asset-contract,assets-http}.test.mts`、`apps/api/test/{mp003-consumer,mp003-legacy,mp003-preview,mp003-composition,mp003-v3-contract,mp003-v3-consumer,mp003-v3-compose,mp003-v3-lifecycle,canvas-frame-domain,canvas-frame-http}.test.mts`、`apps/api/test/{frame-studio-policy,frame-studio-http,frame-studio-access-http,frame-studio-lifecycle-http,remake-domain,remake-http,remake-plan-domain,remake-plan-http,remake-plan-media}.test.mts`、`apps/api/test/{tasks-http,tasks-policy-http,tasks-history-http,tasks-usage-http,tasks-usage-ledger-http,executor-policy,executor-http,observability-http,frame-jobs-submit-http,frame-jobs-recovery-http,frame-jobs-events-http,frame-jobs-settlement-http}.test.mts`、`apps/api/test/models-*.test.mts`（27 文件）、`apps/api/test/speech-*.test.mts`（7 文件）、`apps/api/test/render-*.test.mts`（13 文件）、`apps/api/test/{depth-domain,depth-http,depth-http-failures,depth-http-auth,jm-010-generation-http,jm-011-recovery-http,jm-011-remake-http,jm-009-budget-http}.test.mts`、`pnpm test`、`python3 -B docs/check_tickets.py`、`python3 -B docs/check.py`、`git diff --check`。tc-agent-runtime 在只读基线执行 `pnpm exec vitest run`（`platform/database`）、`pnpm exec vitest run --maxWorkers=1`（`platform/api`）、`pnpm exec vitest run`（`platform/workers/media`）、`pnpm exec vitest run src/engine/engine.test.ts`（`platform/workers/media`）、`node --test test/*.test.mjs`（`platform/sdk`）、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`、`node platform/scripts/boundary.mjs`、`node platform/scripts/verify.mjs`、`pnpm exec tsc --noEmit -p tsconfig.json`（`platform/api`、`platform/workers/media`、`platform/database`、`platform/tsconfig.json`）。

结果　主路径跨仓联调、契约对照、业务定向套件、平台数据库/API/SDK/边界/类型检查与 Optisensus 工作区检查均通过；发现并记录 1 项平台媒体 Worker 超时/取消竞态缺陷、1 项 Python 文档夹具既有失败及 Docker 并发内存限制首次失败，均未修改 `tc-agent-runtime` 或共享文档。**未完成项：QA-RENDER 因 ENG-RIGHTS 全部许可/授权当前状态为「未放行」而未执行干净 Linux 逐引擎、中文字体及 Hypit/Remotion/Popost/Player 许可验收；本轮也没有真实 COS、真实模型供应商或付费任务联调。** 因此 QA-RUNTIME 保持 `in-progress`，未勾选全部验收项；详见下方缺口与阻塞。

## 1. 逐项验收矩阵（MP-001～012、QA-RUNTIME、QA-RENDER）

| 编号 | 责任仓 | 调用方与覆盖链路 | 契约版本/SDK | 实际命令（本工作树） | 结果 | 缺口 |
| --- | --- | --- | --- | --- | --- | --- |
| MP-001 身份权限 | 中台；业务身份/权限 | 各工作台 API 的身份、工作台开通、权限与资源归属；服务 JWT 身份/作用域 | `mp-002` 等既有服务鉴权；无独立 MP-001 契约文件 | `node --test … identity-config.test.mts identity-http.test.mts permissions-http.test.mts`；平台 `platform/api` 全套（含 `service-auth`、`resource-auth`）；联调 `identity` 核对 | 业务 3 文件通过；平台 API 38 文件 298/298 通过；联调匿名 401、probe 作用域写存储 403、跨应用读取/认领 403 | 真实身份供应商未连；仅本机合成身份 |
| MP-002 文件存储 | 中台 | Optisensus 素材上传/读取、分片、Range、版本与引用；无限画布/IC/CY 素材链路 | `mp-002` `0.1.0`；平台存储 SDK | `asset-contract.test.mts assets-http.test.mts`；`pnpm test:contract`；联调 `run` 的 `storage`/浏览器上传读取 | 业务 2 文件通过；契约 27 文件 201/201；联调上传/2 次上传、206 Range、416 越界、元数据 ready、跨命名空间 403 | 仅本地 COS 模拟器；**未验证真实腾讯云 COS** |
| MP-003 媒体处理 | 中台（API + media worker） | CY-007 取帧、IC-015 参考片、JM-012 重做/恢复、任务执行器；SDK 调用 probe/frame/audio | `mp-003` `0.1.0`、`mp-003-v2` `0.2.0`、`mp-003-v3` `0.3.0` | `mp003-{consumer,legacy,preview,composition,v3-contract,v3-consumer,v3-compose,v3-lifecycle}`；`frame-studio-*`、`remake*`、`canvas-frame-*`；平台 media worker `vitest run` 与 `engine.test.ts` 重跑 | 业务 MP-003 组 38/38 通过（10 文件）；frame/remake 组 42/42 通过（9 文件）；平台 media worker 64/65 首跑（1 项超时竞态失败，单文件重跑 13/13） | 真实解码产物质量未做人工审片；媒体超时竞态缺陷见第 7 节；无真实 COS |
| MP-004 任务调度 | 中台；业务任务服务/Outbox | JM/IC/CY 任务提交、幂等重放、取消、查单、恢复、执行记录；联调浏览器任务与供应商模拟 | `mp-003`/`mp-005` 请求契约；平台执行 API | 业务 `tasks-{http,policy-http,history-http,usage-http,usage-ledger-http}`、`executor-{policy,http}`、`frame-jobs-{submit,recovery,events,settlement}-http`、`observability-http`；联调 `run` 的 `identity`/`browser` | 业务组 35/35 通过（12 文件）；联调幂等重放同 `executionId`、第二应用独立执行、跨读/认领 403、任务完成与用量结算 | 仅 mock 供应商执行；真实供应商异步状态未连 |
| MP-005 模型与共享目录 | 中台；业务模型网关/管理页 | 各工作台模型调用、发布/回滚、共享模型目录、命名空间隔离、作用域白名单；MP-005-C/D/I/L/S 与 Seedance 守卫 | `mp-005` `0.6.0`；平台模型/SDK | `apps/api/test/models-*.test.mts`（27 文件，含 `models-shared-catalog-c-http`、`models-shared-catalog-c`）；平台 `platform/api` 全套（含 `models*`、`service-auth`、`resource-auth`）与 `platform/database` 全套（含 `model-catalog-migration`）；联调 `identity` 作用域核对 | 业务 114/114 通过；平台 API 298/298、数据库 48/48 通过；共享目录跨命名空间读取/取消隔离、查找 400、伪造 `model.admin` 和错误 `X-Catalog-Client-Id` 拒绝、共享限流、迁移冲突阻断均由上述测试覆盖 | 真实模型调用与付费任务未运行；Seedance 真实凭据未授权 |
| MP-006 语音处理 | 中台；业务语音接口 | 口播转写/合成/分析（MP-006-R/T/V）；本机合成正弦波与模拟供应商 | `mp-006` `0.4.0`；平台 speech API | 业务 `apps/api/test/speech-*.test.mts`（7 文件）；平台 `platform/api` 全套（含 speech e2e/分析）与 `pnpm test:contract` | 业务 41/41 通过；平台 API 298/298 通过；契约 27 文件 201/201 通过 | 真实火山/供应商语音未连；真实 VAD/模型质量未验 |
| MP-007 视频渲染 | 业务仓（CY·Studio、无限画布） | CY 渲染 HTTP/CLI、固定卡片与转码引擎、渲染沙箱与许可门禁；无限画布独立引擎 | 业务内部渲染配方/AST 与许可门禁（无跨仓契约文件） | 业务 `apps/api/test/render-*.test.mts`（13 文件，macOS 本机） | 13 文件 64/64 通过；覆盖非法配方、坏批准、许可门禁默认阻断 Remotion、无网/零凭据策略、超时清理、卡片帧数/时长/音轨/原片未变、输出校验 | **QA-RENDER 干净 Linux 逐引擎与真实 Hypit/Remotion/Popost 未执行**；见第 6 节明确阻塞 |
| MP-008 视觉算法 | 业务仓（无限画布） | 无限画布深度推理、深度任务、权限/失败/复刻规则；中台仅提供通用模型/媒体能力 | 业务 depth API；模型经 `mp-005` | 业务 `depth-domain.test.mts depth-http.test.mts depth-http-failures.test.mts depth-http-auth.test.mts`（在 48/48 组内）；模型 `models-depth*`/`models-ocr*` 在 `models-*` 组 | 业务组 48/48 通过（含 depth 4 文件）；模型组 114/114 通过 | 仅合成深度样片/模拟；真实深度模型与独立 VAD 未验（文档既有缺口） |
| MP-009 计算资源与容量 | 中台；业务专属执行器规范 | 任务队列并发/限流/超时/取消/容量隔离；执行器策略与共享/专属队列 | 平台执行 API/SDK；`mp-003` 请求 | 业务 `executor-policy.test.mts executor-http.test.mts`（在 35/35 组）；平台 `platform/api` 全套含容量测试；`pnpm test:containers` 的 Redis 入队/出队 | 业务执行器组通过；平台 API 298/298 通过；容器测试 Redis 入队/出队与 PostgreSQL 事务通过 | 仅本机临时容器；未做真实远程队列容量压测 |
| MP-010 用量计量 | 中台；业务预算/结算 | 任务用量预留、结算、冲正、账本；JM 预算；联调浏览器任务计量 | 平台 usage API；`mp-005`/`mp-003` 执行关联 | `tasks-usage-http.test.mts tasks-usage-ledger-http.test.mts jm-009-budget-http.test.mts`（在 35/35 与 48/48 组）；平台 `platform/api` 全套（usage 测试）；联调 `preProviderUsage`/`settled`/`repeated` | 业务两组通过；平台 API 298/298；联调预留 1300→结算 1560（compute_ms 1200 + provider_fee_micros 360），重放账本保持 4 条且同一 `usageId` | 真实供应商账单/计费未验；仅合成用量 |
| MP-011 即梦分段编排 | 业务仓（即梦自动生成工作台） | JM 分段依赖、预算确认、查单、单段重做、恢复；复用 MP-005 模型接口与 MP-010 计量 | 业务 JM API；模型复用 `mp-005` `0.6.0` | `jm-009-budget-http.test.mts jm-010-generation-http.test.mts jm-011-recovery-http.test.mts jm-011-remake-http.test.mts`（在 48/48 组）；`models-generation-*` 在 `models-*` 组 | 业务组 48/48 通过；模型生成/Seedance 守卫与回执组在 114/114 内通过 | 真实 Seedance/即梦接口未调用（ENG-RIGHTS「未放行」且凭据待定） |
| MP-012 日志与监控 | 双仓（中台观测 + 业务审计/日志） | 业务 `X-Trace-Id` 入请求上下文并回传；任务持久化 traceId 复用至平台提交/查单/取消/事件/用量；双仓观测记录、审计导出、指标与日志脱敏 | 平台观测 HTTP；业务观测 HTTP；`mp-005`/`mp-003` | `observability-http.test.mts`（在 35/35 组）；平台 `platform/api` 全套（含 `observability.test.ts`、`server.test.ts`）；`node platform/scripts/verify.mjs`；联调 `services.verification.platformApi.ready.traceEcho` | 业务与平台测试通过；`verify.mjs` 10/10（含 `/ready` 回显 traceId、错误令牌 503、日志不含 token）；联调 `traceEcho: true` | 未接真实 Langfuse/OTLP 外部服务（仅本地模拟/断言零出站） |
| QA-RUNTIME | 双仓验收（只读执行） | 上述 MP-001～012 提供方/调用方；本票跨仓联调、契约、容器隔离与缺陷记录 | 六份契约全部一致；平台 SDK；`platform/scripts/verify.mjs` | 见顶部「复跑」与第 2～5、7 节 | `contract:compare` 6/6 一致；`pnpm test:contract` 201/201；`pnpm check` 通过；`pnpm architecture --fitness` 通过（`newDebt=0`，但输出 38 条既有「出向依赖增长」提示）；`pnpm test:containers` 通过；联调 run 0 失败、两批最终清理残余 0；平台 DB 48/48、API 298/298、SDK 13/13、脚本 14/14、verify 10/10、类型检查 4 项通过；发现的媒体 Worker 竞态与 pytest 夹具缺陷已由主线程修复并复测 | 平台预构建 dist 与 HEAD 差 1 个纯文档提交；无真实 COS/供应商 |
| QA-RENDER | 业务仓（CY·Studio、无限画布） | 干净 Linux 逐引擎、中文字体、帧数/时长/音轨/整片重渲染/审批快照；旧审批拒绝、非法配方、无网无凭据、超时清理、同轨构建差异；Player/自动渲染许可；Hypit 双片段同轨/单片段/分轨 | 业务渲染配方/许可门禁；`ENG-RIGHTS` 登记 | `apps/api/test/render-*.test.mts`（13 文件，macOS 离线本机）；未执行干净 Linux 逐引擎命令 | macOS 离线 64/64 通过（含默认许可门禁阻断 Remotion、坏批准/非法配方拒绝、沙箱无网/零凭据/超时清理）；**干净 Linux 逐引擎、中文字体实际渲染、Hypit/Popost/Remotion/Player 许可验收均未执行** | 明确阻塞：`evidence/ENG-RIGHTS.md` 七类项目「当前放行」全部为「未放行」，无书面授权/放行记录；不得伪造通过 |

## 2. 两仓契约与 SDK 核对

- `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` 退出码 0：MP-002 `0.1.0`、MP-003 `0.1.0`、MP-003-V2 `0.2.0`、MP-003-V3 `0.3.0`、MP-005 `0.6.0`、MP-006 `0.4.0` 六份契约全部一致（SHA-256 见顶部「版本」）。
- `pnpm test:contract` 退出码 0：**27 个测试文件、201/201 通过**（3.70s），包含契约生成与 TypeScript 严格契约校验（3 个 OpenAPI 文件生成、`contract:check` 通过）。
- tc-agent-runtime `platform/sdk`：`node --test test/*.test.mjs` → **13/13 通过**（48.9ms），包含 v3 语义摘要、v0.3.0 客户端提交/查单/探测/续签/取消/用量读取。
- 平台预构建服务版本：联调响应 `platform-api` 与 `platform-media-worker` 均报 `version 0.1.0`、`commit ff502db5c94e396c38977f3d84125617dc2ee9a1`、`dirty false`；该 dist 构建时点比当前只读 HEAD `9a150439` 早 1 个提交（差异仅为文档提交 `align remote COS check with local simulation`）。类型检查与平台测试对当前 HEAD 源码执行；`contract:compare` 对当前工作树执行，因此契约一致性不受该文档提交影响，但正式发布前仍应基于最新提交重建 dist。

## 3. 真实跨仓 HTTP 联调与脱敏记录

- 命令：`node tools/dev/integration.mts preflight --runtime-root /Users/tongchong/Desktop/tc-agent-runtime` → `status: ok`、`missingChecks: []`、`doctor.ok: true`、`contract.ok: true`，8 项构建产物全部存在。
- 命令：`node tools/dev/integration.mts run --run-id qa-runtime-20261225 --workdir .cache/qa-runtime-integration --evidence-dir .scratch/delivery/evidence/qa-runtime --runtime-root /Users/tongchong/Desktop/tc-agent-runtime` → 退出码 0，`durationMs: 41659`，`failuresCount: 0`。
  - 隔离：`testRunIds` 为 `qa-runtime-20261225-a` / `-b`；两批临时数据库 `optisensus_test_int_f68a43798a10bb1a` / `optisensus_test_int_42a57d0a7538a517`；不同 PostgreSQL/Redis/服务端口；`isolation.isolated: true`（workspace、databaseName、runtimeDatabaseName、postgresPort、redisPort、servicePorts、queuePrefix、namespacePrefix、objectPrefix、storageRoot、tmpDir、identityUserIds、scopes 等字段均隔离）。
  - 身份与执行：匿名 `401 SERVICE_UNAUTHORIZED`；仅 `platform.probe` 作用域写存储 `403 SERVICE_SCOPE_FORBIDDEN`；主/副执行标识 `run_07c68940-…` / `run_0b30f76a-…`；`replaySameExecution: true`、`secondAppDistinctExecution: true`；跨应用读取均 `403`、跨应用认领 `403 FORBIDDEN`；trace 头回显 `traceEcho: true`（traceId 为每请求随机 UUID，业务观测测试与平台 `server`/`usage`/`observability` 测试断言 `X-Trace-Id` 回传、`context.traceId`、记录与执行按同一 `traceId` 关联；测试固定值包括 `traceId=11111111-1111-4111-8111-111111111111`、`trace-usage-test`、`trace-fallback`，联调中已脱敏为 `<uuid>`）。
  - 本地模拟存储（非真实 COS）：上传就绪版本 `av_04c28c21-…`，第二批次等价版本 `av_bbceb183-…`；第二应用上传 `av_998782ed-…`；Range `206 bytes 2-9/24`，越界 `416 bytes */24`；写入版本 `av_ad9c25fb-…`；跨命名空间读取均 `403 RESOURCE_ACCESS_DENIED`、probe 上传 `403 SERVICE_SCOPE_FORBIDDEN`。
  - 浏览器任务与计量：`taskId tsk_d66bd985-…`、`executionId run_8ea1e18e-…`、`usageId usage_27ff4fd1-…`；输入对象版本 `obj-av_qa-runtime-20261225-a_multi_ic_v2`，输出对象版本 `out_qa-runtime-20261225-a_02b0c0`；模拟供应商 `status: succeeded`、`progress: 100`、幂等回执 `duplicate: true`；预留 `1300`（compute_ms 1000 + provider_fee_micros 300）结算为 `1560`（1200 + 360），重复查询 `ledgerCount: 4` 且 `usageId` 不变；`blockedExternalHosts: []`。
  - 拒绝样例：`refusals.allRejected: true`，8 项全部拒绝；两批控制数据在清理前存在、清理后保留对照；首次清理删除两批记录/存储行/文件/Redis 键及业务数据库，第二次清理均 `alreadyClean: true`；最终 `remaining` 各项为 0、`databaseExists: false`、`runtimeCleaned: true`；服务进程全部停止，`teardown` 完成。
  - 联调产物：`.scratch/delivery/evidence/qa-runtime/integration-evidence.json`、`integration-evidence.pre-cleanup.json`、`base-008-integration-a-pre-cleanup.json`、`base-008-integration-b-pre-cleanup.json` 及截图。
- 截图（本次实际运行生成）：![联调成功](./qa-runtime/base-008-integration-succeeded.png)

## 4. 旧版本查单、失配拒绝与隔离核对

- **旧版本查单与兼容回退**：`mp003-legacy.test.mts`（0.1.0 旧结构接受、0.2.0 执行可回退到 0.1.0 查单与按号查询、旧路径拒绝新字段）、`mp003-consumer.test.mts`（v1/v2 旧版本查单投影、版本失配拒绝与 `source_object_version_mismatch`）、`mp003-v3-{contract,consumer,compose,lifecycle}.test.mts`（v3 契约/生命周期、取消不发布半成品且释放计量、终态续签拒绝）均在 38/38 通过组内；平台 SDK 测试验证 v0.3.0 客户端提交/查单/取消/用量路径通过。错误回退与错误样例还由 `remake-http.test.mts`（非法/越界时间点、失败/取消/未完成不生成依据、旋转显示尺寸校验）、`frame-studio-lifecycle-http.test.mts`、`frame-jobs-recovery-http.test.mts`、`jm-011-recovery-http.test.mts` 覆盖。
- **调用身份与作用域白名单**：平台 `platform/api` 298/298 通过，含 `service-auth`、`resource-auth`、`models-c` 等共享目录/作用域测试；联调实测匿名 401、`platform.probe` 令牌只能探测、写存储 403、缺/错作用域拒绝；MP-005-C 的共享目录仅独立平台管理员写、业务服务 JWT 不含 `model.admin`、跨命名空间 get/cancel 404、lookup 400、共享限流、伪造 `X-Catalog-Client-Id` 拒绝均在业务 `models-shared-catalog-c*.test.mts`（114/114 组内）与平台 API 套件通过。
- **SCRM、队列与凭据隔离**：
  - `node platform/scripts/boundary.mjs` 退出码 0；`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs` **14/14 通过**；`node platform/scripts/verify.mjs` **10/10 通过**（静态检查确认平台源码/构建产物无 SCRM/Mastra/第三方运行时依赖、相对导入不越界；日志不含 token；Worker 单独停止/重启时 `/ready` 503/200 行为正确）。
  - `pnpm test:containers` 退出码 0：PostgreSQL 三模块各自读写通过，**30 次越权操作均被拒绝**；Redis 入队、出队验证通过。
  - 联调两批数据面、队列前缀、命名空间前缀、对象前缀与临时目录隔离，跨读取/越权认领均 403；本地临时数据库与 Redis 容器在清理后删除。
  - 仅使用合成凭据/令牌；未读取或写入 SCRM、生产凭据、`/data/tc-ai/runtime` 或真实 COS。
- **专属执行留业务仓**：MP-007 渲染、MP-008 深度、MP-011 即梦编排均只在 Optisensus 业务仓实现并测试（见矩阵及 `render-*`、`depth-*`、`jm-0*` 测试）；平台 `verify.mjs` 的依赖边界检查通过，平台 API 套件不含渲染/深度算法服务。`references/` 只读；本轮未静默修改任何原版差异。

## 5. IC-015、CY-007、JM-012 时间点/旋转/尾帧/错误回退

- 合成样片与本机模拟器命令：`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{frame-studio-policy,frame-studio-http,frame-studio-access-http,frame-studio-lifecycle-http,remake-domain,remake-http,remake-plan-domain,remake-plan-http,remake-plan-media}.test.mts` → **42/42 通过**（9 文件，约 108.7s）。
  - CY-007 取帧：`frame-studio-http.test.mts` 覆盖源上传真实探测、旋转与失败原因；精确帧 `41.66ms` 与 `41.67ms` 选择帧 0/1；本地 COS 模拟上传、结算、Range、预览链接、上传续签、帧/执行错误与缺失引用。
  - IC-015 重做与参考片：`remake-http.test.mts` 覆盖参考片导入与源版本锁定、合法小数时间点重放、越界/格式错误时间点拒绝、旋转参考片按显示尺寸校验取帧输出、失败/取消/未完成不生成依据、异常与隔离；`remake-plan-media.test.mts` 使用真实本机 FFmpeg 验证分镜识别、单镜替换、运镜/转场、音轨相关性及取消。
  - JM-012 单段重做：`jm-011-remake-http.test.mts`、`jm-010-generation-http.test.mts`、`jm-011-recovery-http.test.mts` 在 48/48 通过组内，覆盖生成/恢复/单段重做与预算接口。
- MP-003 契约/预览/尾帧：`mp003-preview.test.mts` 覆盖固定帧率、旋转与变帧率探测保留真实时基并映射时间点；拒绝负数/越界/非法时间点与不可确认末点尾帧；旋转预览几何与展示尺寸一致性；`mp003-v3-consumer.test.mts` 覆盖非 CY 调用方按映射时间点及精确尾帧提交 PNG 任务；平台 media worker `engine.test.ts` 的 13/13 单文件重跑覆盖固定/VFR/旋转探测、有理数显示时间取帧、VFR 尾帧不重写时基、不可判定末点拒绝猜测、坏片/越界/摘要/鉴权/超限与临时目录清理。
- 上述测试均使用合成样片和本地模拟器；**没有使用真实 COS 样片，也没有声称真实 COS 已验证**。

## 6. QA-RENDER 与许可/授权核对

- 已核对 `.scratch/delivery/evidence/ENG-RIGHTS.md`：Hypit `0.3.8`、Popost `4.6.28`、Remotion Player `4.0.484`、Remotion 自动化渲染 `4.0.484`、字体、即梦正式接口（Seedance 2.5/2.6）、真人资料七类项目均仅完成「登记」，**当前放行状态全部为「未放行」**；登记与获准使用分开，具名责任人与书面授权/凭证未登记。
- 已实际执行的本机（macOS）离线测试：`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/render-*.test.mts`（13 文件）→ **64/64 通过**（约 11.1s）。覆盖默认许可门禁允许 FFmpeg 与受控 Chromium、阻断 Remotion；坏批准/非法配方/越界路径拒绝；沙箱无网、零凭据、最小挂载与环境白名单；超时/失败清理临时目录；固定卡片帧数、时长、音轨、原片未变与版本摘要；输出规格校验；MAC 本机 Chromium 字体清单与受控回退校验。
- **明确缺口（未执行、不得算通过）**：干净 Linux 逐引擎（Hypit/Remotion/Popost）实际渲染、中文字体在干净 Linux 镜像中的实际渲染、整片重渲染与审批快照全链路、旧审批不放行、同轨构建差异、Hypit 双片段同轨/单片段/分轨结果、Popost/Remotion Player 与自动渲染许可运行检查均未在本轮执行；原因不是测试失败，而是 `ENG-RIGHTS` 未放行且缺少书面授权/许可凭证。未使用任何真实原版/引擎、私人素材或付费任务；没有伪造通过结果。
- 未修改 `references/`，也未静默修改未确认的原版差异；该部分仍需负责人完成授权与实际复测后才能关闭。

## 7. 平台缺陷、既有失败与环境限制

1. **平台媒体 Worker 超时/取消竞态（主线程已修复；本票验收时只读记录）**
   - 失败命令：`cd /Users/tongchong/Desktop/tc-agent-runtime/platform/workers/media && pnpm exec vitest run`
   - 首次结果：64 通过 / 1 失败。失败用例：`src/engine/engine.test.ts > MP-003 真实探测与精确取帧 > 临时盘不足、取消与超时均不写回，并清理临时目录`，`AssertionError: expected 'CANCELLED' to be 'EXECUTION_TIMEOUT'`（`engine.test.ts:698:27`，实际 `Received: "CANCELLED"`）。
   - 单文件重跑：`pnpm exec vitest run src/engine/engine.test.ts` → **13/13 通过**（2.44s），确认是时序竞态而非稳定失败。
   - 根因定位：`src/engine/engine.test.ts:684` 对超时用例设置 `jobTimeoutMs: 1`；`src/engine/execute.ts:153-158` 超时时以 `new MediaError('EXECUTION_TIMEOUT', 408, ...)` 中止组合信号；但 `src/engine/read-cache.ts:528` 在 `materialize` 入口对任意 `input.signal.aborted` 直接 `throw new MediaError('CANCELLED', 499, false)`，忽略了 `signal.reason` 已携带的 `EXECUTION_TIMEOUT`。同文件 `src/engine/grants.ts:84-89` 的 `abortReason(signal)` 已正确优先返回 `signal.reason instanceof MediaError`。
   - 主线程修复：`tc-agent-runtime` 本地提交 `ab3aa290` 将中止原因映射统一为 `platform/workers/media/src/engine/errors.ts:55` 的 `abortMediaError`，`read-cache.ts`、`grants.ts`、`process.ts` 共用同一逻辑；新增确定性回归 `read-cache.test.ts`（先复现 `CANCELLED` 失败，再验证保留 `EXECUTION_TIMEOUT`）。复跑结果：媒体 Worker 全套 **66/66**、`tsc --noEmit` 通过、`boundary.mjs` 与 `verify.mjs` **10/10** 通过。

2. **平台 API 并行测试内存不足（环境限制，串行重跑通过）**
   - 首次命令：`cd /Users/tongchong/Desktop/tc-agent-runtime/platform/api && pnpm exec vitest run` → 14 个文件失败 / 24 通过；`Tests 185 passed | 113 skipped`；日志显示临时 Postgres 容器进程被 `signal 9` 终止（`initdb: removing contents of data directory`），与 `colima-optisensus` 仅 4 GiB 内存下并行启动大量容器相符。
   - 复跑命令：`pnpm exec vitest run --maxWorkers=1` → **38 个文件 298/298 全部通过**（58.51s）。未修改测试或降低断言。

3. **根 `pnpm test` 的 Python 文档夹具既有失败（主线程已修复）**
   - 命令：`pnpm test` → 退出码 1：`test:contract` 27 文件 201/201 通过；`test:python` 中 2 失败 / 20 通过（2.81s）：`tools/migration/tests/test_ticket_docs.py::test_rebuild_is_deterministic`、`::test_close_with_evidence`，均因临时夹具报 `失效链接 ENG-ENV.md → ../../../docs/adr/0005-platform-network.md`。
   - 实际工作树命令：`python3 -B docs/check_tickets.py` → 退出码 0（144 项归属唯一、105 张工单、18 批、78 编号、0 项待确认、8 项暂不纳入）；`python3 -B docs/check.py` → 退出码 0（文档检查通过，66 个功能编号、12 项后端能力、193 个待办、6 条目标命令）。根因是 `tools/migration/tests/test_ticket_docs.py` 的 `work` 夹具只复制部分 `docs/` 文件，没有复制 `docs/adr/0005-platform-network.md`，且排除 `evidence` 后仍保留了已存在证据链接。主线程已补复制 `docs/adr`，并为真实仓库中存在的排除路径生成最小链接占位；复跑 `pnpm test`：Python **22/22**、契约 **201/201**，全部通过。

4. **其他环境与证据边界**
   - Docker 默认上下文不可用，使用 `colima-optisensus`；未删除其他会话遗留容器。
   - 已执行构建 `pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web build`（均退出 0）；`apps/api/dist`、`apps/web/.next` 为忽略产物，未纳入提交。
   - `pnpm architecture --fitness` 退出 0（6 个套件 27 项通过、`newDebt=0`、可维护性提醒 0、重复片段对 1936），但输出包含 38 条既有 `出向依赖增长` 提示（非阻断，未修改基线）。
   - `git diff --check` 退出 0（无输出）；`tc-agent-runtime` `git status --short` 为空；未 push、未部署、未发 PR。

## 8. 缺口与阻塞汇总

1. **QA-RENDER 阻塞**：`ENG-RIGHTS` 七类许可/授权全部「未放行」，无书面授权；干净 Linux 逐引擎、中文字体、Hypit/Popost/Remotion/Player 许可与离线渲染验收未执行，不能标记通过。
2. **真实外部联调未执行**：本轮没有真实腾讯云 COS、真实模型供应商、支付宝/付费任务、真实 Langfuse/OTLP、真实深度模型/独立 VAD；只验证本地模拟器与临时容器链路，不得把本地模拟结果写成真实 COS 或真实供应商已验证。
3. **平台缺陷已修复**：`tc-agent-runtime` 本地提交 `ab3aa290` 修复超时信号被映射为 `CANCELLED` 的竞态；`platform/api` 在 4 GiB colima 下仍需串行执行。
4. **平台 dist 版本差**：联调使用的预构建 dist 为 `ff502db5`，当前只读 HEAD 为 `9a150439`（1 个纯文档提交）；正式发布前需基于最新提交重建并复跑联调。
5. **既有夹具失败已修复**：根 `pnpm test` 的 2 项 `test_ticket_docs.py` 失败已通过补齐 ADR 与排除路径链接夹具修复，`pnpm test:python` 22/22 通过。

**结论**　MP-001～012 的本机跨仓契约、HTTP 联调、临时数据库/存储模拟、隔离、旧版本查单/失配、IC-015/CY-007/JM-012 合成样片链路已实际复跑并有通过证据；本轮发现的两项代码/夹具缺陷已由主线程修复并复测。但 QA-RENDER 受 `ENG-RIGHTS` 未放行阻塞，且无真实 COS/供应商，验收未全部完成。本票保持 `in-progress`，不勾选全部验收项，等待授权后复测。
