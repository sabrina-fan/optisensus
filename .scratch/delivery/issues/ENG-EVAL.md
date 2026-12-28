# ENG-EVAL · 【平台新增】按批次评测 Agent

**What to build:** 默认关闭，仅显式选定的脱敏样例、工具证据和评分进入现有 Langfuse。

**Blocked by:** IC-010@授权工具

**Status:** done

**负责人**　Claude Code 主线程（本工作树 `work/eng-eval`）

**验收证据**　evidence/ENG-EVAL.md

**复用核对**　复用 MP-012 可观测追踪/审计与 `ObservabilityRecorder`、MP-005-L 模型档案与统一模型网关 `ModelGatewayClient.submitInvocation`、IC-010 画布助手工具上下文与受控工具定义、既有工作台角色/用户隔离与审计模式、Prisma `business` 迁移/ownership/fixture/角色登记模式，以及中台 `/v1/observability/traces/:traceId` 只读链路；中台仅扩展安全投影 `modelInvocations`（不返回输入/输出/参数/凭据），业务新增默认关闭的评测批次 CRUD、运行、人工复核、导出、脱敏与幂等 Langfuse 导出器、数据库持久化、审计与指标。未引入独立监控平台、普通日志/默认 OTel 复制链路或供应商直连，未复制或修改只读 `references/`。

**写入文件**　Optisensus/.scratch/delivery/issues/ENG-EVAL.md、Optisensus/.scratch/delivery/evidence/ENG-EVAL.md、Optisensus/apps/api/package.json、Optisensus/apps/api/src/agent-evaluation/config.ts、Optisensus/apps/api/src/agent-evaluation/controller.ts、Optisensus/apps/api/src/agent-evaluation/database.service.ts、Optisensus/apps/api/src/agent-evaluation/errors.ts、Optisensus/apps/api/src/agent-evaluation/exporter.ts、Optisensus/apps/api/src/agent-evaluation/http.service.ts、Optisensus/apps/api/src/agent-evaluation/ids.ts、Optisensus/apps/api/src/agent-evaluation/langfuse-client.ts、Optisensus/apps/api/src/agent-evaluation/langfuse-payloads.ts、Optisensus/apps/api/src/agent-evaluation/policy.ts、Optisensus/apps/api/src/agent-evaluation/runner.ts、Optisensus/apps/api/src/agent-evaluation/sanitize.ts、Optisensus/apps/api/src/agent-evaluation/views.ts、Optisensus/apps/api/src/agent-evaluation-store/index.ts、Optisensus/apps/api/src/agent-evaluation-store/mapping.ts、Optisensus/apps/api/src/agent-evaluation-store/types.ts、Optisensus/apps/api/src/app.module.ts、Optisensus/apps/api/src/canvas-assistant-run.ts、Optisensus/apps/api/src/observability-records.ts、Optisensus/apps/api/src/observability.service.ts、Optisensus/apps/api/test/agent-evaluation-http.test.mts、Optisensus/apps/api/test/support/agent-evaluation-export-checks.mts、Optisensus/apps/api/test/support/agent-evaluation-http.mts、Optisensus/apps/api/test/support/agent-evaluation-langfuse.mts、Optisensus/apps/api/test/support/agent-evaluation-resilience-checks.mts、Optisensus/apps/api/test/support/mp-005-harness.mts、Optisensus/apps/api/test/support/observability-http-fixtures.mts、Optisensus/infrastructure/database/prisma/business/migrations/20261229120000_agent_evaluation/migration.sql、Optisensus/infrastructure/database/prisma/business/schema.prisma、Optisensus/infrastructure/database/src/agent-evaluation-ownership.mts、Optisensus/infrastructure/database/src/fixture-agent-evaluation.mts、Optisensus/infrastructure/database/src/fixture-seeder.mts、Optisensus/infrastructure/database/src/fixture.mts、Optisensus/infrastructure/database/src/ownership-tables.mts、Optisensus/infrastructure/database/src/prisma.mts、Optisensus/infrastructure/database/test/database.test.mts、Optisensus/infrastructure/database/test/ownership-registry.test.mts、Optisensus/tools/dev/ownership.json、tc-agent-runtime/platform/README.md、tc-agent-runtime/platform/api/src/observability.test.ts、tc-agent-runtime/platform/api/src/observability/http.ts、tc-agent-runtime/platform/api/src/observability/types.ts、tc-agent-runtime/platform/database/src/index.ts、tc-agent-runtime/platform/database/src/observability-repository.ts

**原任务归属**　ENG-EVAL

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [x] 普通调用和用量零导出，评测离线可幂等补传，不重跑模型和扣费。
