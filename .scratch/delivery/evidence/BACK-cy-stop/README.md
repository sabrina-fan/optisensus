# CY-011、012、015 自动出片停止

父终端 t192，work/back-cy-stop-1230，基线 b2924c4ae。版本用 git log -1 -- .scratch/delivery/evidence/BACK-cy-stop 确认。只读核对 references/CY-Studio/app/web/app.js:634、server.py:225–235、331、873、905–912、book_free.py:83–96。原版区分单条停止和仅取消排队，保留原素材。复核同编号工单与历史证据及 CY-BATCH-QUEUE，沿用已有 cancel-pending，不扩展它的作用域。

## 入口和交接

- 图书批次列表和详情按运行号返回 execution，创作目录提供 activeRuns。停止复用写权限，按工作空间、归属、工作台、书和运行号核对。受理返回 202 和 stopping，重复在途请求 requested 为 false。提交开始后关闭停止入口。已取消项不能再被迟到完成消息改写或入工程。
- 共享客户端 cy.bookBatch.stopStudioCreationRun(base, bookId, runId) 经 bookBatch 通配导出。POST /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/stop，请求体 {}。客户端专测 apps/web/test/cy-book-stop-client.test.mts。t192 处理 CY-015 操作及 coverage 登记，实际页面入口归用户。
- 页面和交互已独立保全，不计入本提交。未动公共任务、表、动画、Remotion 或计费规则。正式停止落批为 cancelled。创作记录沿用表允许的 failed 加 BOOK_CREATION_STOPPED，旧一键入口沿用无创作记录的行为。

## 定向复验

首次失败分别为创作目录缺 activeRuns，模型已受理后找不到运行，停止时预览持有只有 acquire 无 release，断点恢复误入 failed。后端和客户端结果见 api-results 和 client-results。运行时使用本树专用 CAS 和工作目录、隔离临时 PostgreSQL 和合成 PDF、音频、模型、平台。数据库用例并发为 1。t192 通知地址池限制后按本树 Compose 工作目录标签查询无剩余容器，无建库失败项需要重跑。未变更网络配置。

从仓库根目录复跑，构建和测试单次上限 240 秒，顺序执行。

```sh
export OPTISENSUS_CREATION_CAS_ROOT="$PWD/.cache/back-cy-stop/cas"
export OPTISENSUS_CREATION_WORK_ROOT="$PWD/.cache/back-cy-stop/work"
pnpm --filter @optisensus/api... run build
(cd apps/api && node --test --test-concurrency=1 --test-timeout=150000 test/cy-book-stop.test.mts test/cy-book-stop-free.test.mts test/cy-batch-queue.test.mts test/qa71-bookclaim.test.mts test/book-creation-batch-retry-reconcile.test.mts test/book-creation-batch-write-fence.test.mts)
(cd apps/web && node --test --test-concurrency=1 --test-timeout=150000 test/cy-book-stop-client.test.mts)
```

- API 29/29。运行与排队分离，越权及非法参数拒绝，同单重复停止只触发一次，读取中断、未保存预览持有按原编号释放，调度 active、queued、reservedBytes 均归零。回读文案、页码、音频与导出不变，未入工程。断点恢复不换单，迟到成功不能覆盖取消。
- 模型模拟器按原调用号取消，三组分别为已取消、迟到成功含 providerFeeMicros 1700 和取消回执丢失。分别断言发送一次、取消一次，无修正重投，保留回执或 unknown。未认定退款或实扣。复用的同稿转写只退出当前等待，不撤销其他消费者的原单。
- 共享客户端 1/1。模拟 fetch 校验同源请求、运行号、处理中回执、重复受理、错误状态与权限拒绝。正常钩子首次缺离线原型依赖，离线安装后发现测试事件工具超出 ES2023，改为复用现有 deferred，定向复跑 4/4。此前页面版本的浏览器结果不用于本后端提交签收。

## 仍需核对

进程内注册执行权，需路由到执行节点。已写停止记录可恢复，写入前进程被杀或跨节点停止未覆盖。自由沙箱和已启动编码在返回边界丢弃迟到产物，未直接终止公共子进程。未测真实跨机、付费、供应商退款或实扣。按 docs/validation-policy.md 查 CY-012、QA-CY 仅合成回执，当前无可核的 CY 专用测试账号空间、预算凭据、同单原件或实际报价，未发新单。未运行原程序或全仓 verify。

pstack 分项 principle-test-behavior-not-implementation、principle-make-operations-idempotent，用于公开入口副作用与重复停止、恢复。参考 verify-optisensus 和 verify-optisensus-formal 的离线证据与未知计费边界，未改 MP-003 协议。
