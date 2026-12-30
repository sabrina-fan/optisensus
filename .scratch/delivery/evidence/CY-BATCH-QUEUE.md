# CY-BATCH-QUEUE · 按批查看并取消排队项

版本　2026-12-30，Optisensus work/parity-batch，基线 4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64。代码、测试和证据同提交，运行 git log -1 -- .scratch/delivery/evidence/CY-BATCH-QUEUE.md 可定位，回退用 git revert 对应提交，若已叠加 LIMIT 则先回退后者。

复跑　Node 26.14.0 与 pnpm 11.21.0。先构建数据库、API、Web，再运行以下定向入口。

- pnpm --filter @optisensus/api... run build
- pnpm --dir apps/web build
- cd apps/api && node --test --test-concurrency=1 test/cy-batch-queue.test.mts test/book-creation-batch-retry-reconcile.test.mts test/book-creation-batch-write-fence.test.mts
- cd apps/api && node --test --test-concurrency=1 test/cy-batch-queue.test.mts test/book-batch-retry-http.test.mts test/book-batch-quota-http.test.mts
- cd apps/web && node --test test/cy-batch-queue-browser.test.mts

结果　首败为已授权 GET 列表 404 和 React 缺少“查看批次”。实库定向回归 17/17、4/4（含一项重复），同账号 HTML → React 浏览器 1/1。只读核对 references/CY-Studio/app/web/book-studio.js 310–333 和增量决定 18。原版按批过滤并取消排队项，Web 将取消单列，保留已完成、失败、待确认和在途项。取消后批次终态沿用 partial。旧摘要缺少取消数按零处理。

- 在 apps/web/test/support/cy-batch.html 用隔离会话绑定 host.js 和 cy.js。提交两条，第一条进入制作后刷新，模拟取消断网再重试。重开并在 /workbench/cy/projects/{projectId}/books?workspaceId={workspaceId} 回读同一批。正式页面再建失败批和运行批，切换全部及单批，验证仅当前批可取消，网络恢复后重试，重开核对三批。见 [HTML](cy-batch/queue-html.png) 和 [React](cy-batch/queue-react.png)。
- 两端复用 cy.bookBatch.listStudioCreationBatches 和 cancelStudioCreationBatchPending。共同前缀 /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation，GET batches、POST batches/{batchId}/cancel-pending，正文为空对象。沿用读取和写入权限、按书和空间隔离、移除条目过滤、批次版本检查及租约。索引见 apps/web/lib/business-api/coverage/cy.json。
- PostgreSQL 中前一批失败和成功各一项，后一批一项执行、两项排队。外部成员被拒，加入后降只读可查不可取消。并发取消计数 2 和 0，重复取消版本不变，排队项尝试数 0 且无 run，仅一项运行并完成，前批完整不变，补交和重启不会再执行，调度占用与预留字节归零。未调用已受理任务取消或重算账单。
- 仅合成 PDF、音频、模拟存储与模型、本地 PostgreSQL 和拦外联 Chromium。未运行原项目或真实渠道、生产和付费任务。未改中台、数据库权限、公共调度或 MP 受理结算。pnpm affected --plan 回退全量，父线程在组合版执行 verify。
- 读取 Matt implement/tdd、pstack 并发、行为、边界与简化分项，按公开入口先失败再复跑。finesse-ui 用于原工作台紧凑筛选与焦点，frame-smith 仅参考动效，未新增动画。verify-optisensus 用于离线验证，verify-optisensus-formal 仅核对适用范围。
- pnpm typecheck、pnpm architecture、node tools/dev/business-api.mts 通过。可维护性提醒 0，测试辅助目录出向依赖增加 1。报告收录两操作，仓库总缺口 28。
