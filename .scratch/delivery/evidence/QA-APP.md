# QA-APP · 应用与工作台隔离验收证据

版本　Optisensus `work/qa-app`（基线 `e0cd4f8a`，本轮验收改动提交于本地分支）；tc-agent-runtime HEAD `9a150439`，联调使用的平台服务构建 `ff502db5c94e`（平台仓仅只读使用，未写入源码）。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。仅使用临时 PostgreSQL/Redis、本地 COS 文件系统模拟器、本机模拟媒体服务、离线 Chromium 与合成夹具；未使用真实 COS、真实模型、付费任务或私人素材。

复跑　最终跨仓联调：`DOCKER_CONTEXT=colima-optisensus node tools/dev/integration.mts run --run-id qaapp-1225d --runtime-root /Users/tongchong/Desktop/tc-agent-runtime --evidence-dir .scratch/delivery/evidence/qa-app --target local-synthetic`，退出 0，耗时 35.6 秒。联调单测：`pnpm exec vitest run tools/dev/integration/integration.test.mts tools/dev/integration/integration-env.test.mts`，10/10 通过。业务定向 HTTP 测试：`cd apps/api && OPTISENSUS_TEST_REPORTER=spec DOCKER_CONTEXT=colima-optisensus node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/frame-studio-access-http.test.mts test/identity-http.test.mts test/permissions-http.test.mts test/projects-http.test.mts test/assets-http.test.mts test/tasks-http.test.mts test/tasks-usage-http.test.mts test/tasks-usage-ledger-http.test.mts test/frame-jobs-events-http.test.mts test/frame-studio-http.test.mts test/frame-studio-lifecycle-http.test.mts test/canvas-http.test.mts test/jm-http.test.mts test/tasks-history-http.test.mts`，51/51 通过。平台只读相关单测：`platform/api/src/execution/capacity.test.ts` 3/3、`platform/workers/media/src/engine/engine.test.ts` 13/13 通过。根仓 `pnpm check`、`pnpm architecture --fitness`（27 项套件通过，`newDebt=0`）、`git diff --check` 均通过；`pnpm verify` 在既有 `unused:check`（Knip）阶段退出 1，清理本次新增 4 个未使用导出后 `pnpm run unused:check` 已无 QA-APP 新增项，剩余为 BASE-008 记录的既有债务。

结果　QA-APP 与 QA-ACCESS 全部验收项通过。最终联调 `qaapp-1225d` 两批（`-a`、`-b`）均 `status: ok`、`failuresCount: 0`，8 个拒绝场景全部退出 1 且无副作用，两次按 `testRunId` 清理幂等，最终两批剩余 executions/platformRecords/storageRows/files/redisKeys 均为 0、业务库不存在、对照记录保留、teardown 全部停止并 `compose down`；`integration-evidence.json` 已覆盖写入本轮成功证据，截图见 `qa-app/base-008-integration-initial.png`、`qa-app/base-008-integration-succeeded.png`。

## QA-APP：同键重放、双应用隔离、容量、身份与账本

- **同键重放与独立执行。** 统一使用 `assetVersionId=av_iso_<run>_shared`、`objectVersion=obj_iso_<run>_shared`。主应用（A）同幂等键重放返回同一 `executionId`（A 批 `run_6aaa73a3-4531-4ed3-afd6-896e79d90c4a`，`replaySameExecution: true`）；第二测试应用（B）使用同一键、同一素材版本与对象版本独立创建 `run_3ab4f6fb-3c65-4ee8-a864-a79c789d4046`（`secondAppDistinctExecution: true`）。两批 `-a`/`-b` 均得到相同结论。
- **尝试、限流与容量。** 平台环境通过 `PLATFORM_CAPACITY_POLICY` 将主应用命名空间限制为 `maxActive: 1`、`maxQueued: 1`（`integration-env.test.mts` 断言环境变量）。A 首批任务排队后新键 A2 返回 429 `QUEUE_FULL`；A1 认领得到 attempt 1、fencing token 1，A1 状态 `running` 且 `attempt_started` 为 1；A3 排队成功、A4 返回 429 `QUEUE_FULL`；A1 占用并发时 A3 认领返回 429 `CAPACITY_LIMITED`，A3 保持 `queued` 且 `attempt_started` 为 0；取消 A1 后状态 `cancelled`、A3 可认领且 attempt 1、`attempt_started` 为 1。A 批与 B 批结果一致。
- **A 耗尽额度不影响 B。** 在 A 队列/并发上限已满时，B 以新键提交 B2，并先后认领 B1、B2 均得到 attempt 1、`attempt_started` 各 1（`secondUnaffected`），说明 A 的容量限制不影响 B。
- **互查、跨应用取消与查询拒绝。** 互读执行状态 403、互认领/互取消 403、互读事件 403；互读用量与用量明细均 404 `NOT_FOUND`，响应不泄露 executionId、usageId、namespace 等内部标识；拒绝前后 A1/B1 状态保持 `queued`、尝试次数均为 0。自身执行/用量/明细读取 200。探针身份 401 `SERVICE_UNAUTHORIZED`，仅 `platform.probe` 令牌调用存储写接口 403 `SERVICE_SCOPE_FORBIDDEN`。
- **伪造身份与越权 scope 拒绝。** 共 18 项全部拒绝：错误私钥签名、错误 clientId、错误 tenantId、错误 environment、错误 issuer、错误 audience、加入 `model.admin` 的超范围 scope、过期令牌、第二应用越界命名空间均 401；缺少 actorId 403；仅 `platform.probe` 令牌读取/取消/提交 403；错误请求命名空间 403；header 的租户/命名空间/操作者与签名 claims 不一致各 403；错误 clientId 提交 401。拒绝前后受保护主执行保持 `running`、尝试次数保持 1，自身用量仍可读 200。
- **对象存储隔离。** 24 字节合成 PNG 分 8 字节三片上传就绪，完成重放返回同一版本；完整读取 200、Range 206（`bytes 2-9/24`）、越界 416、元数据 200；写授权 PUT 200、完成 201；跨应用读取 403 `RESOURCE_ACCESS_DENIED`、跨应用上传 403、仅探针上传 403 `SERVICE_SCOPE_FORBIDDEN`。
- **缓存隔离。** 复核平台 `capacity.test.ts`（3/3）与 Worker `engine.test.ts`（13/13）：缓存 scope 为五维摘要，不同 scope 不共享缓存（`ENG-CACHE`）；联调中 A/B 同素材版本各自独立创建执行与用量账本，未共享执行、缓存结果或计量。
- **两账与对象归属。** A 用量 `usage_82370d24-dd28-4eb5-b140-51365227ff66`、B 用量 `usage_8850f456-e561-4157-b049-5ee5ef694533`（B 批同样互异），`distinct: true`；两者各自的 executionId、assetVersionId 归属正确。初始均为 `reserved`、quantity 1；清理后均为 `released`、quantity 0，用量明细仍可读 200。两应用共享同一对象版本但账本、执行、尝试和状态互不影响。
- **凭证与边界。** 每请求签发独立 `jti` 以符合平台单次使用重放保护；未使用真实凭据或绕过鉴权。

## QA-ACCESS：三单台与多台交叉访问、未登录与撤权窗口

- **六作用域同名资源。** 三个单工作台账号（ic、cy、jm）与一个多工作台账号在 ic、cy、jm 下的三个作用域共 6 个范围，统一创建同名项目「同名项目」、同名素材「同名素材」、同一 intent 的任务（`qa-same-intent`），6 个任务全部 `succeeded`。项目 ID、素材 ID、任务 ID、命名空间均两两不同；四个工作空间 ID 唯一。每个账号仅能看到自己的项目列表/详情、素材（上传素材 + 任务输出资产 `ast_<jobId>`，上传项名称保持「同名素材」）、任务列表与账本；用量 summary 仅包含本任务，不串入其他 5 个任务。
- **未登录 401。** 对项目列表/详情、素材列表/详情、读授权签发、任务列表/详情/事件/取消/预览链接签发/预览下载共 11 个入口返回 401 `SESSION_REQUIRED`；SSE 事件流返回 401；事件历史与平台 executions 数量无变化。
- **越权 403 且不泄露元数据。** 其他账号访问任一作用域的同名项目/素材/任务：详情、素材列表/详情、读授权、任务列表/详情、事件、取消、预览链接签发、authorization 更新、预览下载全部 403 `WORKBENCH_FORBIDDEN`（或预览下载 403 `PREVIEW_LINK_INVALID`）；响应不包含 workspaceId、projectId、namespace、userId、assetId、versionId、jobId。预览下载的 403 响应与伪造 token 的响应完全一致且不含 JPEG 字节；所有者下载 200 且 SHA-256 匹配输出。整个越权矩阵前后事件快照与平台 executions 数不变。
- **多工作台跨工作台拒绝。** 多工作台账号用 cy 工作台访问 ic 工作台同名项目/素材/任务返回 403 `PROJECT_FORBIDDEN`，响应文本与访问不存在项目的响应一致，不泄露 ic 元数据。
- **撤权停止新授权与旧窗口实测。** 对多工作台账号撤销 cy 权益后，项目/素材/任务/事件/取消/预览签发/刷新/撤销/authorization 更新均立即 403 `WORKBENCH_FORBIDDEN`，SSE 403；同一账号的 ic、jm 工作台仍 200 可读。撤权前签发的旧预览链在撤权后窗口内仍按既有规则可读：完整下载 200、SHA-256 匹配，Range 请求 206、100 字节；到期后完整与 Range 均 410 `PREVIEW_LINK_EXPIRED`，无图片字节，平台对象请求数在到期检查前后保持 7 不变。实测记录：`issuedAt 2026-12-25T17:22:36.172Z`、`expiresAt 2026-12-25T17:22:38.170Z`、`revokeAt 2026-12-25T17:22:36.172Z`、`lastReadableAt 2026-12-25T17:22:36.182Z`、`residualAfterRevokeMs 10`、`lastReadableBeforeExpiryMs 1988`、`assetRequestsBeforeExpiryCheck 7`、`assetRequestsAfterExpiryCheck 7`、`icJmStillReadable true`。既有 frame-studio 撤权测试同批复跑通过：成员移除/撤销 CY 权益的新授权拒绝、旧链到期不取对象（`FRAME05_REVOCATION_RECORD` 残窗 61ms/42ms，对象请求 6→6），SSE 撤权后约 119ms/123ms 关闭且不发送结束事件或后续事件。
- **网页闭环与脱敏。** 离线 Chromium 经 `/workbench/integration` 完成多工作台身份创建任务、派发、模拟供应商回执、结算与重复 reconcile：任务 `tsk_f7674210-1171-4595-89cc-e2d9bd0c4721`、执行 `run_df54dc5c-389e-4ba9-b258-ed28c70e7dfb`、用量 `usage_1dd28e0c-05d0-4d3c-869b-7c7f30074f62`；结算总额 `limitAmount=200000`、`reservedAmount=0`、`settledAmount=1560`、`availableAmount=198440`，账本 4 条，重复 reconcile 仍 4 条；`blockedExternalHosts: []`。

## 首败、修复与复跑

1. **QA-ACCESS 素材列表断言首败。** 任务成功后素材列表包含上传素材与任务输出资产 `ast_<jobId>`，原断言只期望上传素材；调整为断言两素材集合与上传项名称，复跑通过。
2. **越权事件快照首败。** 事件快照在所有者签发预览链之前采集，签发产生的 `frame.preview_link_issued` 被误判为外部副作用；改为在签发后采集基线，复跑通过。
3. **维护性债务首败。** `pnpm architecture --fitness` 曾报告 `newDebt=6`（文件长度、函数长度、复杂度）；拆分 `identity-verify` 与 `qa-access-http-flow` 辅助模块并改用键表循环后复跑 `newDebt=0`。
4. **Knip 新增导出首败。** `pnpm verify` 首次在既有 `unused:check` 阶段退出 1，并显示本次 4 个未使用导出（`SECOND_ACTOR`、`actorIdOf`、`assertNoLeak`、`frameSubmitBody`）；改为内部符号（或不再导出）后 `pnpm run unused:check` 已无 QA-APP 新增项。剩余约 26 个未使用值与 73 个未使用类型导出及 2 组重复导出分布在未改动模块，与 BASE-008 既有记录一致。
5. **联调默认运行根首败。** `qaapp-1225b` 未显式指定 `--runtime-root` 时，工具选中 `/Users/tongchong/Desktop/worktrees/tc-agent-runtime/base-008` 的旧构建 `02896cc90676`，未加载容量策略，主应用排队满新键返回 202 而非 429。显式传入 `--runtime-root /Users/tongchong/Desktop/tc-agent-runtime` 后 `qaapp-1225c` 与最终 `qaapp-1225d` 均通过。建议后续联调命令固定携带该参数，或在工具中优先使用当前平台工作树而非历史 `base-008` 工作树。
6. **最终复跑。** 最终代码变更后依次复跑定向 HTTP 测试 51/51、联调单测 10/10、完整联调 `qaapp-1225d`、`pnpm check`、`pnpm architecture --fitness` 与 `git diff --check`，均通过；无失败遗留。

## 证据与边界

- 联调最终证据：`qa-app/integration-evidence.json`、`qa-app/integration-evidence.pre-cleanup.json`、`qa-app/base-008-integration-a-pre-cleanup.json`、`qa-app/base-008-integration-b-pre-cleanup.json`、`qa-app/base-008-integration-initial.png`、`qa-app/base-008-integration-succeeded.png`。
- 清理记录：A 首次删除 runtime records 37、storageRows 10、files 3、redisKeys 3 并删除业务库；B 首次删除 records 26、storageRows 10、files 3、redisKeys 3 并删除业务库；两批二次清理均 `alreadyClean: true`，最终剩余计数全 0、`controls.pass: true`。
- **MP-001 证据文件缺失。** `.scratch/delivery/evidence/MP-001.md` 不存在；已核对 `BASE-004.md` 的 MP-001 条款（服务身份、授权范围、不透明 namespace）与本次平台探针/伪造身份/跨应用拒绝实测，以及 `MP-005-C.md`、`MP-009.md`、`MP-012.md`、`BASE-008.md`；该文件缺失不阻断本次实测结论，但引用索引需由主线程补齐。
- **仅本地合成环境。** 未连接真实 COS、真实模型/媒体供应商、付费任务、生产数据库、远端环境或私人素材；未验证跨机网络与真实供应商行为。
- **范围与环境边界。** 未修改 `references/`、`docs/` 共享文档、其他 QA 票或 `tc-agent-runtime` 源码；平台仓存在其他并行改动的未提交工作区文件，本票未触碰。未 push、未创建 PR、未部署；仅计划在本分支本地提交。
