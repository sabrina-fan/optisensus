# BASE-008 · 可重复的测试环境与联调命令

**What to build:** 接入已有测试夹具与统一命令。仅本机模拟。远程适配、真实网络与限定测试桶归 ENG-ENV。

**Blocked by:** BASE-007

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（`base-008` 工作树续接执行）

**验收证据**　evidence/BASE-008.md

**复用核对**　已复用 `pnpm run doctor`、`pnpm test:contract`、`@optisensus/database` 的测试库标记/运行角色/Prisma 客户端与合成夹具、现有 MP-003/MP-004 中台接口和模拟供应商执行流程；Optisensus 新增统一 `tools/dev/integration.mts` 与联调入口 `/workbench/integration`，tc-agent-runtime 新增 `platform/scripts/integration.mjs`（prepare/cleanup/inspect/control/health）。两仓仅通过既有 HTTP 契约、运行清单和环境变量交互，不互引源码。

**写入文件**　Optisensus/tools/dev/integration.mts、Optisensus/tools/dev/integration、Optisensus/tools/dev/integration.compose.yaml、Optisensus/package.json、Optisensus/infrastructure/database/src/bootstrap.mts、Optisensus/infrastructure/database/src/index.mts、Optisensus/infrastructure/database/src/admin-sql.mts、Optisensus/apps/web/lib/integration-types.ts、Optisensus/apps/web/lib/integration-parsers.ts、Optisensus/apps/web/lib/integration-client.ts、Optisensus/apps/web/app/workbench/integration、Optisensus/apps/web/app/globals.css、Optisensus/docs/Optisensus.md、Optisensus/docs/to-do-list.md、Optisensus/.scratch/delivery、tc-agent-runtime/platform/scripts/integration.mjs、tc-agent-runtime/platform/scripts/integration.test.mjs、tc-agent-runtime/platform/scripts/integration

**原任务归属**　BASE-008、ENG-CLI

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [x] [BASE-008](../../foundation/issues/08-fixtures.md)　从空环境一键准备本地合成数据，重跑并只清理本次运行。逐条核对链接内原验收标准。
- [x] **ENG-CLI**　复用 `pnpm run doctor` 和 `pnpm test:contract`，新增 `test:integration` 脚本，核对服务版本、就绪、授权与测试存储，模拟供应商跑通本机样片。
- [x] 误指生产环境立即拒绝，缺依赖报告检查项，按 testRunId 清理两次。
