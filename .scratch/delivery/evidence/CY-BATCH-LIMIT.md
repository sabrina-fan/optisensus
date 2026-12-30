# CY-BATCH-LIMIT · 查看并选择制作并发

版本　2026-12-30，Optisensus work/parity-batch，基线 4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64，顺接 81ac4d50fdbd166186e934a523c1a6c933a33436。代码和证据同提交，可用 git log -1 -- .scratch/delivery/evidence/CY-BATCH-LIMIT.md 定位并用 git revert 回退。

复跑　Node 26.14.0 与 pnpm 11.21.0，测试 Docker 使用 colima-optisensus。

- pnpm --filter @optisensus/api... run build
- pnpm --dir apps/web build
- cd apps/api && node --test test/cy-batch-limit.test.mts
- cd apps/api && node --test --test-concurrency=1 test/book-batch-modes-http.test.mts test/book-batch-retry-http.test.mts
- cd apps/api && node --test test/cy-batch-queue.test.mts
- cd apps/web && node --test test/cy-batch-queue-browser.test.mts
- pnpm test:registry、pnpm typecheck、pnpm architecture 和 node tools/dev/business-api.mts 均通过，架构无新增重复或可维护性提醒。1199 项操作、28 项仓库缺口。pnpm affected --plan 回退全量，组合 verify 归 t1fx。

结果　只读核对 references/CY-Studio/app/web/book-studio.js 508–536 与决定 19、20。原版按同时制作数量显示排队与执行，Web 按本批偏好和现有服务端限制执行。首败为合法 1 被拒。仅放开解析时伪造 3 被错误受理，修复后 0、小数、字符串、空值、超限均为 400 且无批次。HTML 首败无“同时制作”，React 首败未显示本批上限。

- 后端定向 2/2。组合复跑五种模式和风格轮换、补交、进程恢复、并发与摘要共五项通过后达到 295 秒限时，最后一项队列测试拆出通过。两草稿手动 1 时实测执行 1、排队 1、峰值 1，上限 2 时峰值 2。重放完全相同，同批改值或改自动报 409。重启后降额至 1，自动和手动 2 均回读有效值 1，保留原偏好，补交一次，成功项完全不变。
- 两票浏览器 2/2，追加降额交互后单票 1/1。独立 apps/web/test/support/cy-batch.html 使用 host.js 和 cy.js，完成两条后在 /workbench/cy/projects/{projectId}/books?workspaceId={workspaceId} 同账号重开。提交请求依次为 1、省略、1。拦截一次状态响应模拟额度 2 降到 1，原选择超限不可提交，改选 1 后成功。暂停首项，刷新看到一项制作、一项排队，完成后重开均归零。见 [HTML](cy-batch/limit-html.png)、[并发控件](cy-batch/limit-controls.png)、[React](cy-batch/limit-react.png)。
- 复用 cy.bookBatch.batchStudioCreation、getStudioCreationBatchStatus 和批次回读。路径为 /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation 下 POST batch、GET batch/status、GET batches 和 GET batches/{batchId}。concurrency 仅手动发送并参与摘要，自动保持旧字节。summary.requestedConcurrency 保存偏好，effectiveConcurrency 按当前上限计算，观测峰值仍取全局调度器。沿用写权限、磁盘预留、草稿串行、失败补交和计量，未改公共调度器或 MP 受理取消。
- 仅合成 PDF、音频、隔离 PostgreSQL、模拟存储与模型、拦外联 Chromium。原项目未运行，未接生产凭据、真实模型或付费渠道。Matt implement/tdd 与 pstack 并发、行为、边界、简化和实物复核用于先失败再验收，finesse-ui 沿用工作台控件，frame-smith 仅参考动效。verify-optisensus 用于离线验证，formal 只核对适用性。
