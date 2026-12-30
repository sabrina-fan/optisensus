# CY-BATCH-QUEUE · 按批查看并取消排队项

**What to build:** 筛选批次、查看统计，仅取消该批仍在排队的条目。

**Blocked by:** CY-015

**Status:** done

**原任务归属**　CY-BATCH-QUEUE

**增量覆盖**　CY-015

**产品追溯**　18 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 18](../follow-up/asset-library/README.md)

**复用核对**　原版图书批量队列和现有逐条结果、失败重试入口。复用服务端任务状态与取消。

**改动边界**　批次查询、排队取消和状态回读。排除终止已受理任务或重算历史账单。 负责批次列表与筛选区域，保留并发控制的独立入口。

## 验收标准

- [x] 用两批混合排队、运行、成功和失败的任务验证筛选，取消后另一批完全不变。
- [x] 模拟取消与任务出队竞争、重复取消、权限变化及刷新。已运行项不被误停，不重复释放或计费。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 交付记录

**负责人**　t1g6 · work/parity-batch · CY-015 已完成

**验收证据**　evidence/CY-BATCH-QUEUE.md

**写入文件**　apps/api/src/{book-http.controller,book-studio.service,book-creation-batch-queue,books/creation-batch-types}.ts，apps/web/app/workbench/[workbench]/projects/[projectId]/books/{StudioCreationBatchView.tsx,batch.module.css,useStudioCreationActions.ts,useStudioCreationBatchState.ts}，apps/web/lib/book-studio-creation-batch-client.ts，API 和 Web 专属测试、HTML 夹具及父线程交接的 package.json、coverage/cy.json。详见同提交文件清单。

实库首败列表 404，React 首败缺少筛选。按原版 310–333 行补齐批次列表与只取消排队项，复用版本校验与调度。HTML 和 React 同账号重开、失败恢复、权限变更与副作用通过。复跑、截图和未验范围见[证据](../evidence/CY-BATCH-QUEUE.md)。
