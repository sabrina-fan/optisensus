# QA-LOAD · 【平台新增】容量与性能

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** CY-015、ENG-CACHE、IC-016、QA-HOST

**Status:** in-progress

**原任务归属**　QA-LOAD

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**负责人**　QA-LOAD（Claude Code，worktree `work/qa-load`）

**复用核对**　已核对 CY-015、ENG-CACHE、IC-016、QA-HOST、`docs/Optisensus.md` 与 `docs/to-do-list.md` 中容量/队列/缓存/性能条款；仓库未登记量化容量/P95/内存/盘峰值/CAS 命中/供应商并发通过阈值，仅复用历史实测与测试环境配置，不自填阈值；复用 `tools/dev/node-test.mts` 与现有相关回归，本票新增隔离负载、容量、重试回归与清理脚本；tc-agent-runtime 只读检查并运行 capacity/execution/worker 测试，未修改平台代码。完整测量、首败/修复、平台缺陷与阻塞见 `evidence/QA-LOAD.md` 与脱敏 JSON `evidence/qa-load/`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-LOAD.md、Optisensus/.scratch/delivery/evidence/QA-LOAD.md、Optisensus/.scratch/delivery/evidence/qa-load/qaload-261225-e9d596-capacity.json、Optisensus/.scratch/delivery/evidence/qa-load/qaload-261225-e9d596-cleanup.json、Optisensus/apps/api/src/asset-preview-generate.ts、Optisensus/apps/api/test/qa-load-capacity.test.mts、Optisensus/apps/api/test/qa-load-retry.test.mts、Optisensus/apps/api/test/support/qa-load-cache.mts、Optisensus/apps/api/test/support/qa-load-cleanup.mts、Optisensus/apps/api/test/support/qa-load-environment.mts、Optisensus/apps/api/test/support/qa-load-environment-setup.mts、Optisensus/apps/api/test/support/qa-load-environment-support.mts、Optisensus/apps/api/test/support/qa-load-environment-types.mts、Optisensus/apps/api/test/support/qa-load-fixtures.mts、Optisensus/apps/api/test/support/qa-load-gateway.mts、Optisensus/apps/api/test/support/qa-load-inspect.mts、Optisensus/apps/api/test/support/qa-load-metrics.mts、Optisensus/apps/api/test/support/qa-load-provider-proxy.mts、Optisensus/apps/api/test/support/qa-load-queue-book.mts、Optisensus/apps/api/test/support/qa-load-queue-depth.mts、Optisensus/apps/api/test/support/qa-load-queue-executor.mts、Optisensus/apps/api/test/support/qa-load-queue-platform.mts、Optisensus/apps/api/test/support/qa-load-queue-platform-helpers.mts、Optisensus/apps/api/test/support/qa-load-queue-preview.mts、Optisensus/apps/api/test/support/qa-load-queue-shared.mts、Optisensus/apps/api/test/support/qa-load-queue-wave-a.mts、Optisensus/apps/api/test/support/qa-load-queue-wave-b.mts、Optisensus/apps/api/test/support/qa-load-queue-wave-c.mts、Optisensus/apps/api/test/support/qa-load-queue-wave-d.mts、Optisensus/apps/api/test/support/qa-load-queues.mts、Optisensus/apps/api/test/support/qa-load-scenarios.mts、Optisensus/apps/api/test/support/qa-load-status-poller.mts、Optisensus/apps/api/test/support/qa-load-workloads.mts、Optisensus/infrastructure/database/support/qa-load-runtime-db.mts

**阻塞与缺口**　1）仓库未登记量化容量目标/通过阈值，验收项 2 无法对照判定，只完成可执行测量，不自填阈值；2）tc-agent-runtime 3 项平台缺陷待主线程处理（取消排队后不重新调度 `runner.ts:178-187`；reap 超时不立即终止 worker/进程并清理 limits `service.ts:225-237`；清理与巡检漏队列/观测记录 `operations.mjs:349-392`、`506-560`）；3）无真实 COS/真实供应商/付费模型授权与容量证据，模拟结果不等同真实联调，实际供应商容量须另列授权证据；4）macOS 无 cgroups，内存为托管进程 RSS 采样。因存在未解决缺口，三个验收复选框均未勾选，状态保持 `in-progress`，不进入 QA-FINAL。

## 验收标准

- [ ] **QA-LOAD**　单并发起测，再并发直传、预览、30 条图书批渲染和深度捕捉，记录 P95、排队、内存、盘峰值、CAS 命中及供应商并发。
- [ ] 分队列验证取消与回收，对照事先登记的容量目标，超限列降载和迁移条件，不自填通过阈值。
- [ ] 核对 30 条批次全部结果、缓存读写保护与临时盘预留。自动化使用模拟供应商，供应商容量另列授权证据。
