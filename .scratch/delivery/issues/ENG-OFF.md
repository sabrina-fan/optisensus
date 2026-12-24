# ENG-OFF · 【平台新增】中台中断时保存草稿

**What to build:** 断开中台后保存文字和已持有引用，浏览历史，恢复后重放 Outbox 并重新授权。

**Blocked by:** BASE-006、SH-001

**Status:** done

**负责人**　Claude Code 主线程（本工作树 `work/eng-off`）

**验收证据**　evidence/ENG-OFF.md

**复用核对**　保留既有工作台项目权限、业务库隔离、素材库上传/引用持有与 MP-002 短时 `ReadGrant`/`WriteGrant` 契约、Outbox 幂等处理和 Playwright 合成身份/外联拦截测试辅助；复用 NestJS + Fastify 业务 API、Prisma `business` 迁移与 `platform/assets` / `assets_app` 运行时角色，以及工作台详情页面板挂载、gallery 卡片布局和 UI-001 视觉基线机制。本次差异为新增草稿与版本/引用/渲染请求持久化、授权过期状态与重新授权、待确认引用不发布渲染、恢复后 Outbox 幂等补登、对象待删除/缺失/权限变化时标记需重新选择，以及工作台草稿面板与端到端页面测试。

**写入文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/src/app.module.ts、Optisensus/apps/api/src/asset-kernel.ts、Optisensus/apps/api/src/asset-store-references.ts、Optisensus/apps/api/src/asset-store-tx.ts、Optisensus/apps/api/src/asset-store-types.ts、Optisensus/apps/api/src/asset-store.ts、Optisensus/apps/api/src/draft-action.ops.ts、Optisensus/apps/api/src/draft-context.ts、Optisensus/apps/api/src/draft-grant.ops.ts、Optisensus/apps/api/src/draft-live.ts、Optisensus/apps/api/src/draft-ops-common.ts、Optisensus/apps/api/src/draft-policy.ts、Optisensus/apps/api/src/draft-read.ops.ts、Optisensus/apps/api/src/draft-records.ts、Optisensus/apps/api/src/draft-reference-resolve.ts、Optisensus/apps/api/src/draft-save.ops.ts、Optisensus/apps/api/src/draft-store.ts、Optisensus/apps/api/src/draft-views.ts、Optisensus/apps/api/src/draft.controller.ts、Optisensus/apps/api/src/draft.service.ts、Optisensus/apps/api/test/drafts-http.test.mts、Optisensus/apps/api/test/support/api-http-test-env.mts、Optisensus/apps/api/test/support/drafts-http-flow.mts、Optisensus/apps/api/test/support/drafts-http-reselect-scenarios.mts、Optisensus/apps/api/test/support/drafts-http-scenarios.mts、Optisensus/apps/web/app/globals.css、Optisensus/apps/web/app/workbench/[workbench]/page.tsx、Optisensus/apps/web/app/workbench/draft/DraftAuthBar.tsx、Optisensus/apps/web/app/workbench/draft/DraftCreateForm.tsx、Optisensus/apps/web/app/workbench/draft/DraftDetail.tsx、Optisensus/apps/web/app/workbench/draft/DraftFields.tsx、Optisensus/apps/web/app/workbench/draft/DraftHistory.tsx、Optisensus/apps/web/app/workbench/draft/DraftList.tsx、Optisensus/apps/web/app/workbench/draft/DraftPanel.tsx、Optisensus/apps/web/app/workbench/draft/DraftReferences.tsx、Optisensus/apps/web/app/workbench/draft/DraftRefPicker.tsx、Optisensus/apps/web/app/workbench/draft/DraftVersionForm.tsx、Optisensus/apps/web/lib/draft-actions.ts、Optisensus/apps/web/lib/draft-client.ts、Optisensus/apps/web/lib/draft-model.ts、Optisensus/apps/web/lib/draft-parsers.ts、Optisensus/apps/web/lib/draft-store.ts、Optisensus/apps/web/test/drafts.spec.mts、Optisensus/apps/web/test/support/drafts-web-api.mts、Optisensus/apps/web/test/support/drafts-web-expiry-scenario.mts、Optisensus/apps/web/test/support/drafts-web-fixtures.mts、Optisensus/apps/web/test/support/drafts-web-flow.mts、Optisensus/apps/web/test/support/drafts-web-offline-scenarios.mts、Optisensus/apps/web/test/support/drafts-web-reselect-scenario.mts、Optisensus/apps/web/test/support/drafts-web-viewer-scenario.mts、Optisensus/apps/web/test/support/identity-web-services.mts、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-dark-desktop.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-dark-narrow.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-dark-tablet.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-light-desktop.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-light-narrow.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/detail-multi-light-tablet.png、Optisensus/apps/web/test/visual-baselines/ui-001/darwin/metadata.json、Optisensus/infrastructure/database/prisma/business/schema.prisma、Optisensus/infrastructure/database/prisma/business/migrations/20261224130000_asset_drafts/migration.sql、Optisensus/infrastructure/database/src/fixture-drafts.mts、Optisensus/infrastructure/database/src/fixture.mts、Optisensus/infrastructure/database/src/ownership-tables.mts、Optisensus/infrastructure/database/src/prisma.mts、Optisensus/infrastructure/database/test/database.test.mts、Optisensus/infrastructure/database/test/ownership-registry.test.mts、Optisensus/tools/dev/ownership.json、Optisensus/.scratch/delivery/issues/ENG-OFF.md、Optisensus/.scratch/delivery/evidence/ENG-OFF.md、Optisensus/.scratch/delivery/evidence/eng-off

**原任务归属**　ENG-OFF

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [x] 授权过期暂停播放和下载，未确认引用不发布，恢复不重复登记。
