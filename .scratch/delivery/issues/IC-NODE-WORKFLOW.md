# IC-NODE-WORKFLOW · 节点绑定已授权工作流

**What to build:** 选择已配置且获授权的工作流版本，将节点输入映射到工作流并关联输出。

**Blocked by:** IC-006、SH-005、IC-NODE-CONFIG

**Status:** done

**验收证据**　evidence/IC-NODE-WORKFLOW.md

**负责人**　t1g9，工作树 `work/parity-workflow`，起点 `67e99b2e9`，按交接快进至 `7439c7c0e`。

**写入文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/src/model-gateway-project-generation.ts、Optisensus/apps/api/src/mp-005-generation-preflight.ts、Optisensus/apps/api/test/ic-node-workflow.test.mts、Optisensus/apps/web/app/ic-001/canvas/NodeWorkflow.module.css、Optisensus/apps/web/app/ic-001/canvas/NodeWorkflow.tsx、Optisensus/apps/web/app/ic-001/canvas/canvas-node-generation.tsx、Optisensus/apps/web/lib/business-api/coverage/ic.json、Optisensus/apps/web/lib/business-api/ic.json、Optisensus/apps/web/lib/business-api/ic.ts、Optisensus/apps/web/lib/ic/canvas/canvas-node-plan.ts、Optisensus/apps/web/lib/ic/canvas/node-workflow-plan.ts、Optisensus/apps/web/lib/ic/canvas/node-workflow.ts、Optisensus/apps/web/test/ic-node-workflow.spec.mts、Optisensus/apps/web/test/support/ic-node-workflow.html、Optisensus/apps/web/lib/ic/canvas/canvas-node-request.ts、Optisensus/.scratch/delivery/issues/IC-NODE-WORKFLOW.md

**原任务归属**　IC-NODE-WORKFLOW

**增量覆盖**　IC-003、IC-006、SH-005

**产品追溯**　画布第二批 D4 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　沿用现有工作流目录、执行器和任务历史。只补节点映射，不引入第二套编排或凭据。

**改动边界**　只补本票场景，保留既有操作入口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 绑定、保存和重开后核对版本及必填输入。运行后结果可追溯到对应执行与来源节点，重放不重复执行。
- [x] 缺参、类型错配、版本下线、工作流或素材撤权时说明原因并拒绝执行，不自动换版本。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

## 交付记录

- 原版只读核对 `references/InfiniteCanvas/upstream/web/src/app/(user)/canvas/components/canvas-config-node-panel.tsx:42,108,130,209–212`，非文本模式可选择工作流。IC-006 已有模板批量，SH-005 已有编排。本票补单节点版本绑定和输入映射，沿用 MP-005 执行、任务历史与项目归档。未增加凭据、编排、数据库权限或跨仓契约。
- API 首败见 `.cache/wf-red.log`，仅发布 restyle v1 却允许 v2 预检，直接提交失败仍有预留和账本记录。改为新单预留前校验。未发布和空清单返回 422，换版 409，撤权和失效素材 403，素材类型错配 422，拒绝时未增预留、账本或执行。换版后同键回读原执行和归档，账本不变。
- 离线合成模拟使用隔离 PostgreSQL 和本地模型替身，浏览器拦截外联。先验独立 `apps/web/test/support/ic-node-workflow.html` 挂载的 `/workflow.html`，空提示词拒绝，保存 ink v2 后刷新运行。正式 React 最初缺工作流入口，现从 `/ic-001/canvas` → 节点工具 → 生成节点 → 节点工作流核对同一来源、执行、产物版本。改为 ink v1 和松林初雪，核对 expectedModel 和最终参数，丢失回执后重开重放仅执行一次。撤权拒绝，解除绑定恢复普通输入。截图 `.cache/workflow/html.png`、`.cache/workflow/react.png`。
- 两端共用 `ic.nodeWorkflow` 的 listNodeWorkflows、saveNodeWorkflow 和 runNodeWorkflow。实测 GET 画布、PUT 画布 /document、GET models/capabilities?purpose=media.generate、POST models/generate/preflight、POST models/generate、GET models/generate/{invocationId}?kind=workflow&count=1。完整路径和入口见 `apps/web/lib/business-api/coverage/ic.json`。映射只接提示词、固定素材版本和已发布默认参数，缺必填项阻断。多镜头原会漏传，改用共享 validateOptions，同时保留视频编辑拒绝。
- 复跑 `node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/ic-node-workflow.test.mts` 通过，models-generation-guards、models-generation 和 qa-icsv-workflow 共 23 项通过。原单回放按接口 200 修正测试预期。Web 运行 `pnpm --dir apps/web exec playwright test ic-node-workflow.spec.mts ic-node-config.spec.mts ic-006-image-workflows.spec.mts` 加入 `ic-node-video-edit.spec.mts` 后联跑 11 项通过，见 `.cache/wf-final.log`。API、Web 构建和 `pnpm architecture` 通过，可维护性提醒 0。首次查询因未打开节点工具超时，修正操作顺序后六条请求均命中。IC-003 生成 12 项通过。日志见本树 `.cache/wf-*.log`。
- 原版未运行，未做真实渠道、生产或付费联调。跨工作台隔离和并发写冲突沿用已有服务，本票未独立穷举。业务 API 审计和测试登记通过，`pnpm affected --plan` 判全量，组合 verify 和最终签收归 t1fx。回退时撤销本票提交并保留前置票，不清理既有任务与资产。
