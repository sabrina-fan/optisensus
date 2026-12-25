# ENG-EVAL · 【平台新增】按批次评测 Agent

版本　Optisensus 工作树 `work/eng-eval`（基线 `322f7c01`）与 tc-agent-runtime 工作树 `eng-eval`（基线 `965fdbce`）；按用户要求未提交、未推送、未部署、未创建 PR、未合并。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、NestJS 12、Prisma 7.10.1、Vitest 4.1.12。仅使用合成账号/工作台/评测样例、临时 PostgreSQL、本机 MP-005 模型模拟器、本地假 Langfuse/OTLP 接收端与本地环境；未访问真实外网、真实 Langfuse、真实 COS、付费任务、生产凭据、生产数据库或只读 `references/`。

复跑　Optisensus 执行 `pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api build`、`cd apps/api && node --test --test-force-exit --test-reporter=tap --test-concurrency=1 --test-timeout=120000 test/agent-evaluation-http.test.mts`、`pnpm --filter @optisensus/api test`、`pnpm check`、`pnpm architecture --fitness`、`pnpm formal`、`pnpm test`、`pnpm knip`、`pnpm contract:compare /Users/tongchong/Desktop/worktrees/tc-agent-runtime/eng-eval/platform`、`pnpm migration:gate ENG-EVAL`、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py` 与 `git diff --check`；tc-agent-runtime 执行 `pnpm --filter @tongchong/platform-db test`、`pnpm --filter @tongchong/platform-api exec vitest run src/observability.test.ts`、`pnpm --filter @tongchong/platform-api exec vitest run --maxWorkers=1`、`pnpm --filter @tongchong/platform-db typecheck`、`pnpm --filter @tongchong/platform-api typecheck`、`pnpm --filter @tongchong/platform-api build`、`pnpm --filter @tongchong/platform-media-worker typecheck`、`pnpm --filter @tongchong/platform-media-worker build`、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`、`node platform/scripts/verify.mjs`、定向 `oxlint --type-aware --deny-warnings`、`oxfmt --check` 与 `git diff --check`。

结果　业务 API 全套测试 840/840 通过（`pnpm --filter @optisensus/api test` 含构建与全部 178 个测试文件），评测验收测试重建后复跑 3/3 通过（默认关闭零出站、校验/批准/隔离、脱敏导出/工具证据/版本/评分/人工复核/离线幂等补传/审计指标）；数据库测试 19/19 通过；`pnpm check` 通过（JS/TS 2659 个、Python 10 个、TS 7.0.2，3 项导入契约保留）；`pnpm architecture --fitness` 通过（6 套件 27/27、`newDebt: 0`、可维护性提醒 0、重复片段对 1463、新增重复率 0.74%）；`pnpm formal` 通过（Vitest 2/2、TLC 96 状态 230 步、Lean 2 项与 Z3 反例核验）；两仓契约 `contract:compare` 全部一致（MP-002 0.1.0、MP-003 0.1.0、MP-003-V2 0.2.0、MP-003-V3 0.3.0、MP-005 0.5.0、MP-006 0.3.0）；`pnpm knip` 不再包含本票新增文件命中（仅余未修改模块既有告警）；`pnpm test` 中媒体测试 3/3、Python 22/22、Vitest 193/194 通过（唯一失败为未修改的文档检查超时用例）；`pnpm migration:gate ENG-EVAL` 返回 `无此编号 ENG-EVAL`。中台数据库测试 45/45、API 单 worker 全套 29 文件 217/217、观测定向 3/3、脚本回归 14/14、`verify.mjs` 10/10 通过，类型检查、构建、定向 Oxlint/Oxfmt 与 `git diff --check` 通过。

## 复用核对

- 复用 MP-012 的可观测请求上下文/结构日志、`ObservabilityRecorder` 审计记录和 `/observability` 指标；已核对 `docs/Optisensus.md` 日志/用量/Agent 评测章节、`docs/to-do-list.md` 评测导出条目、`platform/README.md` 可观测接口、MP-012/MP-005/IC-010 既有实现与 `pstack` 逐项核验流程；本票仅新增 `agent_evaluation.*` 审计动作与 `agentEvaluation` 统计，不新增普通日志转发链路。
- 复用 MP-005-L 模型档案、模拟器与 `ModelGatewayClient.submitInvocation`（不新增模型供应商直连）；评测运行用稳定 `idempotencyKey` 与 `traceId`，版本与用量来自模型调用结果。
- 复用 IC-010 画布助手工具定义、`createToolContext`/`planToolCalls` 与 `parseInvocationOutput`，仅生成脱敏工具证据；不复制画布助手源码。
- 复用既有 `WorkbenchAccessService` 权限（仅 `ic` 工作台，viewer 不可写，用户/工作区隔离）及 Prisma `business` 迁移、ownership、fixture、运行时角色模式；新增 `agent_evaluation_*` 三表并登记 `observability_app` 角色。
- 复用中台跨仓追踪 `/v1/observability/traces/:traceId`，仅扩展安全投影 `modelInvocations`（仅调用 ID/状态/用途/档案/版本/供应商/模型/用量/时间，不返回输入、输出、参数、供应商请求 ID 或凭据），不改变既有记录/执行查询语义。
- 复用现有 Langfuse 实例但默认关闭：新增独立导出器只读取 `OPTISENSUS_AGENT_EVALUATION_*` 配置，不读取通用 `LANGFUSE_*`/`OTEL_*` 环境，不引入独立监控平台或供应商 SDK。

## 首败与修复

1. 业务验收测试首跑 3/3 失败：两个新路由返回 404（尚未实现），第三项在重启后使用旧 API 客户端报 `fetch failed`；实现路由并将测试 harness 改为按当前端口动态创建客户端后，定向 3/3 通过。
2. 中台观测测试首跑在断言 `expect(traceBody.modelInvocations).toHaveLength(1)` 失败（trace 响应无该字段）；实现仓库安全查询与 HTTP 响应投影后 3/3 通过。
3. 业务数据库测试首跑 17/19 失败：新增三表未登记到 ownership/角色集合，导致期望表数 132 与实际 129 不一致；新增 `agent-evaluation-ownership.mts` 并在 `ownership-tables.mts` 展开后 19/19 通过（所有权登记 109 项）。
4. 创建评测批次首跑 500：Prisma 对可空 JSON 字段传入 `null` 写入了 JSON null，违反 `agent_evaluation_cases_document_check`；改为 null 时省略该字段写 SQL NULL，复跑通过。
5. 修复 `langfuse-payloads.ts` 漏导入 `langfuseScoreId`、测试辅助类型/重复类型定义及 `mp-005-harness.mts` 的进程环境类型问题；`pnpm check` 复跑通过。
6. 架构适应度首跑报告 8 项新增债务（测试辅助函数复杂度/行数、存储工厂函数 125 行、测试文件 508 行）；拆分本地假 Langfuse、导出/离线检查辅助模块并将存储实现拆为工厂后复跑 `newDebt: 0`、可维护性提醒 0。
7. 中台 API 默认并行首跑有 8 个数据库相关套件因同时启动多个临时 PostgreSQL 容器出现 `docker logs` 提前退出/启动日志超时（同时本机在跑业务全量测试）；用 `--maxWorkers=1` 顺序复跑后 29 文件 217/217 全部通过，未修改测试或降低基线。
8. `pnpm knip` 首跑命中本票 7 个未使用导出（`REDACTED` 与 6 个内部类型）；收回内部导出后复跑本票新增命中为 0。`pnpm test` 的既有 `tools/dev/checks.test.mts` 文档提交用例在本机因 4 秒 `git add .` 超时（`.scratch/delivery` 203MB）失败，与本票改动无关，未放宽超时或基线。

## 验收覆盖

- 默认关闭零导出：配置通用 `LANGFUSE_*` 与 `OTEL_EXPORTER_OTLP_*` 指向本地假接收端时，普通 API、404 报错、普通画布助手模型请求、评测批次运行与导出均产生 0 条出站请求；只有 `OPTISENSUS_AGENT_EVALUATION_EXPORT_ENABLED=true` 且批次 `exportApproved=true` 才导出。
- 输入与权限边界：未批准内容返回 400 `EVALUATION_CONTENT_NOT_APPROVED`，缺少/额外字段、未知工具、非法 caseKey、伪造工作区字段返回 400；无会话返回 401；其他用户列表为空/详情与运行 404；viewer 列表为空且创建 403；非 `ic` 工作台 403 `EVALUATION_WORKBENCH_FORBIDDEN`；未批准批次导出返回 `EXPORT_NOT_APPROVED` 且零出站。
- 脱敏与导出内容：稳定记录 ID（`evr_` + 32 位十六进制摘要）；样例、判定、人工复核、模型请求、工具参数/结果、Langfuse 数据集项、OTel span、评分与审计均不含合成 Bearer/API key/签名 URL/原始 data URI/复核凭据；工具证据包含名称、类型、位置与节点结果；版本取自调用记录，用量为 exact 四字段；数据集项 metadata 仅含批次/样例/记录/版本；OTel 含 AGENT/GENERATION/TOOL 父子 span、会话 ID、模型版本/供应商、用量与安全元数据；基础评分为 `generation_succeeded`/`tool_evidence` BOOLEAN；人工复核为 `human_review_verdict` CATEGORICAL 与 `human_review_score` NUMERIC。
- 幂等复核与离线补传：重复导出不重复写评分；复核修订后导出只更新同一确定性评分 ID（4 个评分实体、无新增数据集/OTel）；非法复核分数 400；假 Langfuse 503 时导出失败仅将记录保持 pending 并增加 `exportAttempts`、写入 `LANGFUSE_HTTP_503`、结构化日志 `agent_evaluation.export_pending` 与审计，模型提交计数不增；重启后 pending 仍持久化，恢复后补传成功（attempts=2）且只需 1 次模型提交、1 条 OTel 与 1 条 `generation_succeeded`；重跑批次和再次导出均为零模型提交/零新增 Langfuse 请求。
- 审计与指标：读写路径写入 `agent_evaluation.batch_created`/`batch_run`/`review_recorded`/`exported`/`export_pending` 安全审计记录；观测指标 `agentEvaluation` 精确返回 `{batches:2,cases:2,records:2,completed:2,failed:0,pendingExport:0,exported:2,reviewed:1}`，响应不含凭据与内部命名空间。
- 数据库与平台契约：新增迁移 `20261229120000_agent_evaluation`（3 表、CHECK 约束、索引及 `observability_app` DML 授权）并完成 Prisma schema/fixture/ownership/角色登记；中台 trace 查询与测试覆盖 `modelInvocations` 安全投影，空记录/执行/调用才返回 404。

## 缺口与说明

- 本票只修改两个指定工作树，未提交、推送、部署、创建 PR 或合并，也未改动主工作区、其他工作树或只读 `references/`。
- 未连接真实 Langfuse 实例、真实 COS、真实模型供应商、生产数据库或外网；全部脱敏、零导出、离线补传和幂等断言基于本地合成数据与本地模拟服务，不代表真实环境联调。
- `pnpm test` 的失败项为未修改的 `tools/dev/checks.test.mts` 既有超时（本机 `git add .` 超 4 秒），其余测试通过；未放宽检查。
- `pnpm migration:gate ENG-EVAL` 因仓库未登记 ENG-EVAL 原版迁移编号返回 `无此编号 ENG-EVAL`（退出码 1），本票未伪造样例或放宽门禁。
- 业务 API 全套 840/840、中台 API 全套 217/217 均在本地模拟环境通过；未发现本票改动引入的失败，唯一 `pnpm test` 失败来自未修改的既有文档提交超时用例。
