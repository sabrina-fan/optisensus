# QA-LOAD 验收证据

## 2026-12-26 复测前登记 · 本机模拟目标

负责人已确认下列标准。只适用于本机合成身份、临时数据库、模拟 COS 与模拟供应商。对应测试为 `apps/api/test/qa-load-capacity.test.mts`。先单并发，再同时启动各组负载，最后逐队列注入取消和回收。延迟按每组最近秩 P95 统计，缺测不能通过。

| 场景 | 通过条件 |
| --- | --- |
| 4 文件上传、4 项预览、8 个深度任务 | 上传 ≤ 1 秒，预览 ≤ 2 秒，深度 ≤ 1 秒。预览验证播放，深度验证成品下载 |
| 正常负载下的平台排队 | ≤ 0.5 秒。故意超时和队列满分开记录 |
| 每轮图书批次 | 30 条全部完成，每批 ≤ 120 秒。按当轮新增命中与未命中计算 CAS 命中率 ≥ 50% |
| 资源及清理 | 全阶段托管进程总 RSS 采样峰值 ≤ 3 GiB，测试目录采样峰值 ≤ 1 GiB。并发不超过各队列配置，核对预留、缓存保护、取消和清理零残留 |

超限时先保留失败证据，限制批量任务并发、暂停额外重任务，预览和已受理任务优先。若单并发仍超限，或常态工作量造成持续排队或盘预留不足，须定位瓶颈并评估独立媒体节点或扩容后复测。真实供应商容量和线上服务等级另计。

## 2026-12-26 复测通过 · 本机模拟

业务仓 `79a29391`，中台 `1cb06e44`。在登记目标的 `e5bc7900` 上加入本次测试后运行，核对变更与 `79a29391` 一致。执行 `pnpm --filter @optisensus/api test:qa-load`，4 个测试文件共 22 项通过，运行 264.86 秒。容量、队列和清理共 62 项判定通过。命令使用隔离的本地中台构建和测试数据库。

| 指标 | 单组基线 | 并发组 |
| --- | ---: | ---: |
| 上传 P95 | 89.81 ms | 385.63 ms |
| 可播放预览生成 P95 | 395.19 ms | 812.94 ms |
| 深度捕捉 P95 | 121.99 ms | 679.40 ms |
| 正常排队 P95 | 17 ms | 89 ms |
| 图书成片与入工程 | 30/30，72.35 秒 | 30/30，72.15 秒 |
| 当轮 CAS 命中率 | 60% | 60% |

含故障组的总 RSS 峰值 2,085,520 KiB，测试目录峰值 339,024 KiB。图书并发峰值 4/4。限流场景中转码 1/1、渲染 1/1、浏览器 2/2、模型 1/1。计数来自本机进程采样和模拟服务。未压测真实供应商，线上并发和实际 COS 容量没有据此放行。

- 首轮缺陷一在 Wave A 复测，取消占用者后原排队任务从 queued 进入 running，队列状态为 active。
- 首轮缺陷二在 Wave C 复测，回收后进程、预留和工作项立即为零，缓存摘要与只读保护通过。
- 首轮缺陷三复测，清理前巡检识别 15 条排队记录及 2,512 条观测记录，清理后两类计数均为零。测试工作目录已移除，Compose 无残留，未触及共享环境。

原始脱敏记录见[容量报告](qa-load/qaload-261226-f94aaf-capacity.json)与[清理报告](qa-load/qaload-261226-f94aaf-cleanup.json)。已将本机绝对路径前缀替换为 `<workspace>`。下文历史失败仅对应旧版本。

## 2026-12-25 首轮历史记录

版本　Optisensus 分支 `work/qa-load`（基线 `986cd3a8`，本票本地提交基于该基线、只含本票文件）；tc-agent-runtime git HEAD `af9f3955ffeaf71443d542e4e8f39c2a18488c81`，最终测试时平台 dist release `af9f3955ffea`（`builtAt 2026-12-25T22:49:13.019Z`，此前 run 曾为 `a4883bf21dbd`，本票未修改平台仓库）；Node v26.14.0、pnpm 11.21.0、TypeScript 7.0.2、macOS darwin；最终 runId `qaload-261225-e9d596`。

复跑　`node tools/dev/node-test.mts apps/api/test/qa-load-retry.test.mts`（EXIT=0，日志 `.cache/qa-load-retry-final.log`）、`node tools/dev/node-test.mts apps/api/test/qa-load-capacity.test.mts`（EXIT=0，约 3.5min，日志 `.cache/qa-load-capacity-final.log`，runId `qaload-261225-e9d596`）、相关回归 `preview-http`(9)、`executor-http`(4)、`book-batch-quota-http`(1)、`depth-http-failures`(8)、`preview-domain`(6)、`book-batch-thirty-http`(1)、`mp003-preview`(3) 均 EXIT=0；tc-agent-runtime 只读测试 `platform-api src/execution/capacity.test.ts`(3 tests)、`src/execution.test.ts`(14 tests)、`platform-media-worker src/server.test.ts src/engine/engine.test.ts`(21 tests) 均 EXIT=0，平台仓库 `git status --porcelain` 为空；`pnpm check` EXIT=0（工作区检查通过，JS/TS 3415 个、Python 10 个、Contracts 3 kept）；`pnpm architecture --fitness` EXIT=0（newDebt 0、架构测试 28 项通过、可维护性提醒 0；仍有非阻断 warning：重复率 3.89%、出向依赖增长 `apps/api/test 39→40`、`support 22→23`，未改基线或规则）；`git diff --check` EXIT=0。

结果　在已确认隔离边界内完成单并发基线、并发直传/预览/30 条图书批/深度捕捉、分队列取消超时回收与清理实测，但仓库未登记量化容量/P95/排队/内存/盘峰值/CAS 命中通过阈值，且 3 项平台缺陷待主线程处理、真实 COS 与真实供应商容量另需授权证据，故只记录测量与阻塞，不填通过阈值、不勾选验收项，工单保持 `in-progress`，不可进入 QA-FINAL。

## 环境与边界

- Optisensus 在本工作树运行；测试启动临时 PostgreSQL、临时 Redis、本地 COS 文件系统模拟器、本地合成身份与模拟供应商，以及业务 API、平台 API、media worker、gateway。运行后清理全部临时目录、容器/进程、DB 数据与 Redis 项。
- 未连接真实腾讯云 COS、真实供应商、真实付费模型、生产数据或私人素材；未修改 `/data/tc-ai/runtime`、SCRM 或其他服务；`references/` 只读未触碰；未复制、导入、安装、构建或运行 `references/` 代码。
- 本地 COS 模拟器结果不等同真实 COS 联调；模拟供应商只提供 `maxActiveModelSubmits`/`maxActiveModelCalls` 等计数，不等同实际供应商容量或授权。
- macOS 无 cgroups，进程内存为托管 Node/服务 RSS 采样，磁盘为测试目录占用峰值；临时盘预留来自平台 execution 队列记录。

## 原始脱敏记录

- `.scratch/delivery/evidence/qa-load/qaload-261225-e9d596-capacity.json`（容量、队列与场景明细）
- `.scratch/delivery/evidence/qa-load/qaload-261225-e9d596-cleanup.json`（清理与残留核验）
- 均已扫描 `secret|token|password|cookie|authorization|bearer|postgres://|redis://|PRIVATE KEY`，0 命中。

## 仓库容量目标与基线核对

- 未找到量化容量目标或通过阈值（P95、排队、内存、盘峰值、CAS 命中率、供应商并发均无数值目标）。`docs/Optisensus.md:91` 将 30 条批列为兼容性与临时盘压力场景；`:593` 说明限流告警阈值由基准和真实负载确定；`:973-981` 与 `docs/to-do-list.md:244` 要求记录指标但未给阈值；CY-015 是历史实测记录而非通过阈值；ENG-CACHE 指出真实 COS、30 条、P95 压测归 QA-LOAD。
- 因此本次仅完成可执行测量，将量化阈值缺失登记为阻塞，不自填通过阈值、不虚报通过。平台容量策略采用测试环境显式配置（例如单 active transcode 临时盘约 1.1GB、队列上限等），只作为测量环境条件记录，不作为通过标准。

## 实测结果（runId `qaload-261225-e9d596`）

### 1. 单并发基线（elapsed 77,135ms）

- 延迟 P95：`book.batch30` 76,484.02ms、`depth.submit` 73.08ms、`depth.submit.video` 10.4ms、`preview.ensure` 341.22ms、`preview.ensure.playback` 5.97ms、`preview.map` 10.66ms、`preview.reuse` 13.66ms、`upload.total` 52.78ms（2MB/2 parts）。
- 内存峰值：总 RSS 1,700,560KB（测试进程 763,136KB；服务 937,424KB：worker 76,304、platformApi 317,392、businessApi 543,728）。
- 磁盘峰值：总 255,604KB（cos-storage 156,644、business-tmp 102,080、business-cas 3,864、worker-work 392、preview-cache 4、runtime-tmp 0、business-work 0）。
- 模拟供应商：totalRequests 13、modelRequests 1、modelSubmit 1、speech 12、maxActiveModelCalls 1、maxActiveModelSubmits 1。
- 平台队列：newQueueRows 1、peakConcurrentActive 1、peakActiveTempDiskBytes 1,074,142,668、peakActiveMemoryBytes 400,844、maxJobTempDiskBytes 1,074,142,668、completed 1、released 1、queueWait P95 17ms；platformRequests 773、P95 37ms、max 95ms；statusCounts 200:46、201:725、202:2。
- 30 条图书批：total 30、completed 30、failed 0、pending 0、running 0、enrolled 30、enrollFailed 0、retried 0、peakActive 4、peakQueued 2、peakReservedBytes 79,045,200、diskBudgetBytes 68,719,476,736；调度器结束 active 0、queued 0、reserved 0、rejected 0、waitingAdmissions 0、workTempFiles 0。
- CAS：hits 36、misses 24、writes 24、entries 24、bytes 3,916,500、evictions 0、maxBytes 536,870,912；businessCas objects 24、bytes 3,916,500、tmp 0、layoutValid true；workerCas objects 1、bytes 400,844、readonlyOk/digestOk/layoutValid true、tmp 0、workEntries 0。
- 预览缓存：files 1、valid 1、invalid 0、ready 1、bytes 1597。
- 深度捕捉：succeeded、frameCount 8、trajectoryKeys 5、writebackCanvasVersion 2、latency 73.08ms、videoBytes 8264、videoVerified true。

### 2. 并发场景（elapsed 73,899ms）

- 直传：4 个 2MB/2 parts 请求延迟 518.04/486.98/454.37/507.46ms，P95 518.04ms。
- 预览：4 个 `preview.ensure` 延迟 1094.15/1159.86/1174.32/1229.44ms，P95 1229.44ms、mean 1164.44ms；playback P95 24.18ms。
- 深度捕捉：8 个 `depth.submit` P95 435.21ms、max 435.21ms、mean 373.36ms；`depth.submit.video` P95 72.67ms；8 个任务全部 succeeded，frameCount 8、trajectoryKeys 5、writebackCanvasVersion 2、videoBytes 8264、videoVerified true（延迟 240.34~435.21ms）。
- 状态轮询：`batchStatus` 265 轮 P95 30.4ms、max 153.81ms；`depthList` 265 轮 P95 25.95ms、max 278.05ms；errors 0。
- 30 条图书批：`book.batch30` 73,522.25ms；total 30、completed 30、failed 0、pending 0、running 0、enrolled 30、enrollFailed 0、retried 0、peakActive 4、peakQueued 2、peakReservedBytes 79,045,200；结束后 active 0、queued 0、reserved 0、rejected 0、waitingAdmissions 0、workTempFiles 0；CAS 本段 delta hits 36、misses 24、writes 24、bytes 3,917,016（累计 hits 72、misses 48、writes 48、entries 48、bytes 7,833,516）。
- 内存峰值：总 RSS 1,451,456KB（测试进程 506,864KB；服务 944,592KB：worker 78,880、platformApi 279,984、businessApi 585,728）。
- 磁盘峰值：总 282,224KB（cos 177,328、business-tmp 102,504、business-cas 7,728、worker-work 2,312、preview-cache 20）。
- 模拟供应商：totalRequests 20、modelRequests 8、modelSubmit 8、speech 12、maxActiveModelCalls 1、maxActiveModelSubmits 1。
- 平台队列：newQueueRows 4、peakConcurrentActive 4、peakActiveTempDiskBytes 4,296,608,087、peakActiveMemoryBytes 1,640,791、maxJobTempDiskBytes 1,074,162,143、completed 4、released 4、queueWait P95 120ms；platformRequests 908、P95 34ms、max 155ms；statusCounts 200:146、201:754、202:8。
- CAS/缓存终态：businessCas objects 48、bytes 7,833,516、tmp 0、layoutValid；workerCas objects 5、bytes 2,041,635、clean；previewCache files 5、valid 5、ready 5、bytes 7985。

### 3. 分队列取消、超时与资源回收（queues，elapsed 57,401ms）

- 延迟 P95：`executor.request` 47.22ms(n=2)、`platform.cancel` 27.03ms(n=3)、`platform.preview.ensure` 2131.81ms(n=12)、`platform.reap` 31.13ms(n=2)、`queue.book.batch` 14235.96ms、`queue.book.quota` 81.25ms、`queue.book.admissionTimeout` 217.31ms、`queue.depth.submit` 109.7ms(n=2)、`queue.depth.cancel` 23.97ms、`cancelReplay` 16.25ms、`reconcile` 23.21ms(n=2)、`videoRejected` 15.99ms、`queue.preview.cleanup` 25.95ms(n=7)、`queue.preview.ensure` 358.52ms、`leaseRelease` 5.48ms、`mapAfterCleanup` 5.82ms。
- 内存峰值：总 RSS 2,256,768KB（测试进程 767,744KB；服务 1,489,024KB：worker 163,424、platformApi 282,384、businessApi 583,040、businessQueueExtra 460,176）。
- 磁盘峰值：总 366,412KB（cos 192,252、worker-work 165,980、business-cas 8,156、business-tmp 26,012、preview-cache 32、runtime-tmp 0、business-work 0）。
- 模拟供应商：totalRequests 11、modelRequests 4、modelSubmit 2、speech 4、maxActiveModelCalls 1、maxActiveModelSubmits 1。
- 平台队列：newQueueRows 10、peakConcurrentActive 1、peakActiveTempDiskBytes 1,105,266,795、peakActiveMemoryBytes 31,524,971、maxJobTempDiskBytes 1,105,266,795、completed 10、released 10、queueWait count 8、P95 43ms；platformRequests 709、P95 20ms、max 2019ms；statusCounts 200:571、201:111、202:26、429:1；operationLatency：`execution.cancel` n=6 P95 26ms、`probe` n=8 P95 2016ms、`media.probe` n=8 P95 2019ms、`execution.submit` n=10 P95 30ms、`media.submit.v3` n=11 P95 32ms。

分队列明细：

- **executor 队列**：render 容量 maxActive 1、maxQueued 4、heavy 1、cpu 4、mem 4GiB、temp 8GiB、gpu 0；browser maxActive 2、maxQueued 4、heavy 1、cpu 4、mem 4GiB、temp 2GiB；model maxActive 1、maxQueued 4、heavy 1、cpu 4、mem 8GiB、gpuSlots 1、gpuMemory 8GiB。结果：render succeeded 1、cancelled 4；browser cancelled 3；model succeeded 1、cancelled 1；`noAutoTimeoutWaitMs` 400；覆盖码 `EXECUTOR_QUEUE_FULL`、`EXECUTOR_CAPACITY_LIMITED`、`EXECUTOR_RESOURCE_EXHAUSTED`、`EXECUTOR_JOB_STATE_CONFLICT`。render 作业 a succeeded heavy seq2，b 已启动后 cancelled heavy seq3，c/d/f queued 未启动即 cancelled（startedAt false）；browser 3 个已启动后 cancelled；model 1 个 succeeded、1 个 cancelled；renderIds 包含实际 f 作业。
- **预览租约与清理**：leaseIdPrefix `pls_`；清理锁定项 skipped `in_use`（含 leaseExpiresAt）；租约不匹配 `PREVIEW_LEASE_MISMATCH`；`cleanupRemoved` 删除 proxyVersionId `av_840e1d2a-...`；holds 增量 active 0、released 1；原资源仍可读 byteSize 421503、sha256Matches true；cache before/after files 5、valid 5、ready 5、bytes 7985、invalid 0。
- **图书批配额/排队**：507 `BOOK_CREATION_DISK_QUOTA`；get 404 `BOOK_CREATION_BATCH_NOT_FOUND`；scheduler rejected 1、reserved 0、diskBudget 5,000,000、catalogRuns 0；并发准入 activePeak 1、reservedBytes 2,634,840、peakReserved 2,634,840；admissionTimeout 503 `BOOK_CREATION_QUEUE_TIMEOUT`；batchA completed items 1、runId `bcr_475dd87359bcdfc5`、重复 batch runId 一致、catalogA `{a:1,b:0}`、exports `{a:1,b:0}`；释放后 active 0、queued 0、reserved 0、peakActive 1、completed 1、rejected 2、waitingAdmissions 0、workTempFiles 0；batchC completed、catalogRuns 2；最终 completed 2、rejected 2；businessCas hits 0、misses 4、writes 4、entries 52、bytes 8,266,182、tmp 0、layoutValid true。
- **深度捕捉队列取消/超时**：取消 jobId `depth_c3df1d2c-...` status cancelled、error `DEPTH_CANCELLED`、invocations cancelled、canvasVersion 1、canvasNodes 1、videoDownloadStatus 409、reconcileIdempotent true、replayReplayed true；超时 jobId `depth_7866d4f0-...` status timed_out、error `DEPTH_JOB_TIMEOUT`、status 504、reason `deadline_exceeded`、canvasVersion 1、video 409、reconcileIdempotent true；列表 total 11、pendingOrRunning 0、cancelStatus cancelled、timeoutStatus timed_out；simulatorOperations before 9、after 13、cancelCount 2、`cancelOperations` 2。
- **平台队列 Wave A（队列满/取消/重调度观察）**：queueBusy 503 `PREVIEW_BUSY`、executionsCreated 0；v2 pending cache pending attempt1；cancel0 latency 26.96ms cancelled；取消后 worker 88ms 内清理干净（workerCas objects 9、bytes 43,546,380、tmp 0、workEntries 0、processes []、reservation 0）；**取消后等待 1200ms，v1 仍为 queued（平台缺陷 1 复现）**；cancel1 latency 8.49ms cancelled released；最终 ready proxyVersionId `av_ed7fd3d7-...`、proxySha256 `855c6a8c...`、bytes 3,049,257、lease `pls_0a83b376-...`、playbackVerified true；cleanup v0/v1/v2 全 removed；cache baseline 5 ready。
- **平台队列 Wave B（queueTimeout）**：reap latency 19.54ms，reaped queue_timeout，failedV4 `QUEUE_TIMEOUT` retryable false、queue released、reserved 0；等待中 v4StillPendingForV3 running；v4FailureEnsure 502 `PREVIEW_TRANSCODE_FAILED`；失败后缓存 pending attempt2、executionIdPresent false；cancel3 latency 11.59ms cancelled；worker 90ms 内 clean（objects 11、bytes 80,640,370）；v4RetrySubmit 202（不同幂等键）；execution4Retry succeeded、queue released、reserved 0；worker 93ms 内 clean；v4Executions 2（failed QUEUE_TIMEOUT 与 succeeded，幂等键不同）；ready proxy `av_8c76eab5-...`、sha `69a8a168...`、bytes 11,090,148、lease `pls_5aaf2eb3-...`、playbackVerified true；cleanup v3/v4 removed；cache baseline 5。
- **平台队列 Wave C（active execution timeout）**：reap latency 31.05ms，reaped execution_timeout，failedV5 `EXECUTION_TIMEOUT` retryable false、queue released、reserved 0；**reap 后立即 reservation count 0、temp 0、mem 0，但 processCount 1（`{pid:82846,executable:'ffprobe'}`）、workerCas workEntries 1（objects 12、bytes 111,866,388）、storage 145 files/196,548,726 bytes、cache pending attempt1、executionIdPresent true（平台缺陷 2 复现）**；等待 2350ms 后 worker 清理完成（workEntries 0、processes []、reservation 0、storageDelta files 0、bytes 0、assetWritesDelta 1）；ensureAfterTimeout 502 `PREVIEW_TRANSCODE_FAILED`；失败后 cache pending attempt2、executionIdPresent false；cleanup removed；cache baseline 5。
- **平台队列 Wave D（重试后成功/失败上限）**：`platformApi` 用 `executionTimeoutMs=4000` 重启；ensureMs 9925.48ms，status 502 `PREVIEW_TRANSCODE_FAILED`；executions 2 条均 failed `EXECUTION_TIMEOUT` retryable true、幂等键与 id 均不同；queue 状态均 released、reserved 0；worker 131ms 内 clean（objects 13、bytes 141,885,938）；失败后 cache pending attempt3、executionIdPresent false；cleanup removed；cache baseline 5。
- **queues 终态**：previewCache files 5、valid 5、ready 5、bytes 7985、invalid 0；workerCas objects 13、bytes 141,885,938、tmp 0、workEntries 0、readonly/digest/layout true；businessCas objects 52、bytes 8,266,182、tmp 0、layoutValid；processes []；reservation 0；holds active 495、released 3。

## 清理与残留核验（runId `qaload-261225-e9d596`）

- 清理前：executions 15、queueEntries 15、observability 2496、holds active 495/released 3、assetVersions 415、assetUploads 21、assetWrites 403、storageGrants 783、platformRecords 3（含 control:keep）、storageFiles 145、storageBytes 196,548,726、tmpFiles 0。
- 运行平台清理首轮：runtime 删除 records 142、storageRows 2120、files 145、redisKeys 3；业务数据库已删除；但 **平台 `cleanupBatch` 返回 status ok 时仍残留 queueEntries 15、observabilityRecords 2496，且 `inspectRun` 未检出（平台缺陷 3 复现）**。
- 本票 cleanup helper 使用 `RuntimeDb.residualAfterRuntimeCleanup` + `cleanupResidual` 补删：queueEntriesDeleted 15、observabilityDeleted 2496；补删后所有 runtime 表计数 0、业务数据库不存在、Redis keys 清空、storage 与 tmp 目录不存在、workerTmpFiles 0、进程 list 空（等待 58ms）、workspaceRemoved true、compose containers []、controlsPass true、failures []。

## Optisensus 首败与修复（TDD）

- 首败：修复前 `qa-load-retry` 复现：可重试 `EXECUTION_TIMEOUT` 后 `asset-preview-generate.ts` 递归重试传入未递减的 `retriesLeft`，导致无限重试。修复前日志 `.cache/qa-load-retry-firstfail.log`：请求 12,000ms 超时（outcome timeout），executions 5→8、`distinctIdempotencyKeys` 8、可重试失败不断生成新 execution。
- 修复：`apps/api/src/asset-preview-generate.ts` `handleExecution` 递归改为 `submitAttempt(run, next, retriesLeft - 1)`。
- 复跑：修复后 `qa-load-retry.test.mts` 请求 502 `PREVIEW_TRANSCODE_FAILED` @6222ms，恰 2 次 failed `EXECUTION_TIMEOUT` retryable true 且幂等键/id 不同，停止业务 API 等待后仍是 2 条；保留为永久回归测试。
- 测试环境修正：平台用 `PLATFORM_EXECUTION_TIMEOUT_MS=2000` 时探测约 1.9s，曾偶发 `media.probe` 503；调整合成环境到 4000ms（探测约 1.9s、转码约 5.9s）后复跑通过，未改断言预期。

## 平台缺陷（tc-agent-runtime 只读，交主线程处理）

最终 run 仍基于平台 HEAD `af9f3955`（dist release `af9f3955ffea`）复现以下 3 项：

1. **取消排队任务后不重新调度已排队 execution**
   - 位置：`platform/api/src/execution/runner.ts:178-187`（`internalClaim` catch 中 `CAPACITY_LIMITED` 分支）。
   - 最小复现：Wave A 提交 v0（active）与 v1（queued），取消 v0 后释放容量，观察 v1 1200ms：`statusBefore/After` 均 `queued`，`queueBefore/After` 均 `queued`，无自动重调度。
   - 原因：claim 遇到 `CAPACITY_LIMITED` 只写 `execution_claim_failed` 日志并 return，没有延后重试或通知调度循环。
   - 建议：在该分支延迟重排/唤醒调度器，或保留队列轮询直到容量可用。
2. **reap 超时后不立即终止运行中的 worker/进程与清理 limits**
   - 位置：`platform/api/src/execution/service.ts:225-237`（`reapExpired` 直接调用 `#repository.reclaimExpired`）。
   - 最小复现：Wave C 设置 `timeoutMs=150`，reap 后立即看到 `reservation count=0`、`temp=0`、`mem=0`，但 `processes=[{pid:82846,executable:'ffprobe'}]`、`workerCas.workEntries=1`、cache `executionIdPresent=true`；约 2350ms 后租约续签失败/abort 才回收。
   - 原因：经 repository 直接回收，未通知 runner 取消监听、终止 worker 或清理 limits。
   - 建议：`reapExpired` 对每个回收 execution 触发 runner cancel/worker abort 通知并清理 limits，使资源即时释放。
3. **清理与巡检漏掉队列/观测记录**
   - 位置：`platform/scripts/integration/operations.mjs:349-392`（`deleteRunRecords`）与 `operations.mjs:506-560`（`inspectRun`）。
   - 最小复现：完整运行后调用平台清理，首轮返回 `status ok`，随后用 `RuntimeDb.residualAfterRuntimeCleanup` 检查发现 `queueEntries=15`、`observabilityRecords=2496`；`inspectRun` 仅统计 execution/platformRecord/storage rows/files/redis，不检测这些表。
   - 建议：`deleteRunRecords` 按 executionId 删除 scoped `execution_queue_entries`、按 ownerNamespace 删除 `observability_records`，并在 `inspectRun` 统计和校验这些表。

以上平台问题未在本票修改平台源码，仅提供只读复现与修复建议。

## 阻塞与缺口

- **量化容量目标缺失（验收项 2 阻塞）**：仓库未登记 P95、排队、内存、盘峰值、CAS 命中率、供应商并发的通过阈值或经确认基线，无法判断“对照事先登记的容量目标”是否通过；仅完成可执行测量，未自填阈值，不虚构通过。需要主线程/负责人登记目标与降载、迁移条件。
- **平台缺陷未闭环**：上述 3 项平台缺陷由主线程处理；当前平台版本仍复现。
- **真实环境与授权缺口**：无真实腾讯云 COS、真实供应商/付费模型授权及容量证据；模拟供应商只验证计数与队列行为，实际供应商容量须另列授权证据。本次不能作为真实 COS 或真实供应商联调验收。
- **测量边界**：macOS 无 cgroups，内存为 Node/服务 RSS 采样而非 cgroup 限制；本地模拟器与合成输入不等同生产负载。
- **验收复选框与状态**：因存在上述未解决缺口，`QA-LOAD` 三个验收复选框均未勾选，状态保持 `in-progress`，不填写完成验收，不可进入 QA-FINAL。

## 截图说明

本票无 UI 改动，全部为后端 API、队列、缓存、资源回收与清理测试，无法页面截图；以实际运行的命令日志与脱敏 JSON 证据为准，上述命令与结果均为最终代码复跑所得。
