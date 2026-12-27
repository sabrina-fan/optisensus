# QA-RUNTIME R5 当前工作树并行验收

2026-12-26 19:01 PST 取样。业务 b6b26f3a、中台 b1dc0579，均为 feature/sunwentong，含未提交改动。状态 in-progress。临时目录 /tmp/qaR5.wFSZul。两仓按工作树复制源文件，复用本机依赖，限时 300 秒。实际使用 pstack principle-test-behavior-not-implementation、verify-optisensus 和 verify-optisensus-formal，核对公开 HTTP、重启回读、远端请求、账本和反例。

## P2 持续 204 导致取消待核任务重复写事件

入库前丢请求，禁止补交，用户取消。单个 Worker 在 2 秒和累计 6 秒采样。任务均为 dispatching / requested，提交总数均为 1。每次查单都产生 task.lookup_deferred。测试轮询 50 ms 时分别观察到 19、62 次，显式使用默认 1000 ms 时为 3、7 次。测试轮询下改用 baseDelayMs=100、maxDelayMs=30000 仍有 9、32 次。次数受调度影响。只观察到重复查单及写入，未观察到重复受理。

- apps/api/src/task-lookup.ts:106、118、137、142 按固定的提交次数计算查单间隔，每次未命中都写任务与事件。apps/api/src/task-policy.ts:141、301 允许零延迟。apps/api/src/task-worker-policy.ts:21、48 使已到期的未知提交继续可执行。apps/api/test/support/tasks-env.mts:49 默认 50 ms，apps/api/src/worker-config.ts:51 服务默认 1000 ms。
- 建议保留迟到原单追踪，为连续未命中独立计数，设置非零最小间隔和有上限的退避。原因未变时合并事件，达到阈值转低频核对并允许人工查单。继续验证迟到受理能取消或结算一次，避免按本地期限确认取消或提前释放预算。

复测采用 `dropNextBeforePersist()`，原请求只许发送一次、无可重试原因、延时为零。发起对账和取消，在 2 秒与累计 6 秒分别读取状态、提交数、查单数和事件数。后续固定回归见 `qa-runtime-deferred-lookup-http.test.mts` 和 `worker-tasks.test.mts`。

## R4 回归

业务 task-lookup、task-dispatch、task-reconcile、task-cancel-attempts、task-worker-policy 的 SHA-256 前缀依次为 8db754b4ebde、81e5e1e36f5c、aa74f16aea9d、6c9250fc1d1e、01e7bf8a58d6。

- R4 双实例并发取消探针，双 API 交替 8 路和 12 路取消，持续 503。两组重启前均 2 次，重启后 blocked blocked 2 2 2，原单随后成功。实际请求和记录均未超过上限。
- R4 迟到受理探针首次报 missing deadline，当前实现已移除 submitLeaseUntil。将旧期限替换成 new Date(Date.now()+9000).toISOString()。立即和延迟 9 秒放行各跑对账、取消。四组提交均为一次，重启后执行号一致。两组成功各有两项 reserve、settle，两组取消均为 cancelled / completed，各有两项 reserve、release。中台 platform/database/src/execution-repository.ts:1000、1128 提交与查单现共用作用域锁，platform/api/src/execution.test.ts:499 串行化回归通过。
- worker-recovery.test.mts:95 默认超时接管用例 3.51 秒通过。快照后 tasks-policy-http.test.mts 增加 9200 ms 检查与提前释放断言，另有 JM 预算和中台存储改动。等待主线程合入后锁版复测，当前结果只覆盖取样版本。

合并后的同类回归入口见 [R4 双实例探针与正式回归](QA-RUNTIME-R4.md)。本页数字只对应当时探针。

## 本地合成验收

|范围|观测|
|---|---|
|MP-001、002|身份、actor、scope、服务令牌重放、对象清理归属和恢复通过。中台 checkPlatformBoundaries 返回空数组。|
|MP-003、004|7 份跨仓契约一致，含 MP-002 0.1.0、MP-003 0.1.0 至 0.3.1、MP-005 0.7.0、MP-006 0.5.0。SDK 0.3.1，摘要 8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9，v3 和 v3.1 两仓 sdk-lock 逐字节一致。v2 中台无单独 lock，业务锁与新版兼容清单一致。旧单双向投影、换参冲突、版本窗口、取消与超时回收通过。|
|MP-005、006|独立管理员身份、业务禁签 model.admin、同租户目录共享、异 namespace 同键查单取消隔离、轮换后按历史版本查单、语音丢回执找回与合成恢复通过。|
|MP-007、008|业务沙箱和深度领域测试通过。本轮仅覆盖定向行为，洁净 Linux 逐引擎及真实深度待验。|
|MP-009、010|多实例接管、资源归还、迟到回写拒绝、重复回执去重通过。跨仓账本 4 条，算力 1200 ms、模拟费用 360 微元。|
|MP-011、012|JM 指定段重做与历史下载、traceId 贯通、脱敏、指标隔离和追踪零出站通过。|
|IC-015、CY-007、JM-012|画布 25 fps 的 0.750 秒命中帧 18，首尾 PNG 持久化。CY 41.66/41.67 ms 分别取 0/1，含旋转源探测。即梦 JM-006 的 90°/270° 均命中 720×1280 白心尾帧，JM-012 只重做第二段。业务模拟平台与中台 FFmpeg 真实解码分别验证，跨仓浏览器走 IC 合成入口。|

跨仓 qar5local 退出 0，65.365 秒。业务使用现有构建，中台使用副本编译产物。浏览器选择同名第二版，任务 tsk_85a0d1f9-bc40-4ac0-95dc-92ddef75bbe1 成功。A/B 数据库、端口、队列、命名空间、对象前缀及身份隔离，两批 10 个服务均停止，compose down，执行、记录、文件和 Redis 残留均为 0。截图与日志位于 /tmp/qaR5.wFSZul/proof3 和 cross3.log。首次副本缺 Web/媒体构建及 doctor、契约工作区环境。补齐后 qar5proof 的 prepare 连接 127.0.0.1:52293 被拒，两批已 down。更换运行 ID 原参数重跑通过，首败原因尚未确定。

## 复跑入口和结果

业务 doctor、compare 通过。临时副本 pnpm 依赖链接导致目录保护和相对路径报错，改用已安装的绝对 tsc 和 node 直接运行 Vitest。业务 API、中台数据库、API 和媒体 Worker 的 TypeScript 编译均退出 0。契约误用 node --test 首败，改 Vitest 后 88/88。业务依次 76/76、22/22、31/31、5/5。中台 SDK 18/18、媒体 134/134、API 146/146。以下命令各自限时 300 秒。

```sh
pnpm contract:compare ../tc-agent-runtime/platform
node node_modules/vitest/vitest.mjs run contracts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/mp003-*.test.mts apps/api/test/{frame-clock-behavior,frame-clock-origin,render-sandbox,depth-domain}.test.mts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/{canvas-frame-http,frame-studio-http,qa-runtime-jm-http,frame-jobs-recovery-http,worker-recovery}.test.mts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/{tasks-policy-http,worker-tasks}.test.mts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/models-shared-catalog-c*.test.mts
node tools/dev/integration.mts run --runtime-root /tmp/qaR5.wFSZul/tc-agent-runtime --run-id qar5local --evidence-dir /tmp/qaR5.wFSZul/proof3 --workdir /tmp/qaR5.wFSZul/run3
# platform/sdk
pnpm test
# platform/workers/media
node node_modules/vitest/vitest.mjs run --maxWorkers=1
# platform/api
node node_modules/vitest/vitest.mjs run --reporter=verbose --maxWorkers=1 src/{models-c,models-catalog,service-auth,resource-auth,execution,execution-media.e2e,execution-recovery,execution-inline-usage,contract-version-compatibility,usage,observability,speech-lookup.e2e,speech-synthesis-recovery.e2e,storage-recovery,storage-cleanup-ownership}.test.ts
```

形式化入口 env UV_OFFLINE=1 node tools/dev/formal.mts 首次副本缺 docs/Optisensus.md，补齐 docs 和独立 Python 环境后退出 0。8 条规则通过，Lean gateSound 通过，Z3 为 sat、unsat、sat，重复 Send 和撤权反例已复现。passed.json 所列输入与工作树一致。tools/dev/formal.mts:107～110 指纹仅列至 v3，缺少 v3.1，建议补入采样契约并核对对应事件映射。模型假设见 tools/formal/Frame.tla:50，持续 204 的事件增长由上述 HTTP 探针验证。

真实外部、付费、生产凭据和远端环境均未调用。合入后复测重点为持续 204、跨实例迟到受理、取消预算、默认接管与三台样片。

## MP-003 0.3.1 形式化覆盖复测 · 2026-12-26 19:10 PST

覆盖缺口已关闭。业务 b6b26f3a 工作树，原验证文件最近提交 01ade356。按 pstack maintain-formal-verification-skill 和 verify-optisensus-formal 核对。旧报告可通过但 inputs 缺少 v3.1 契约和 pin，检查 openapi.json 时首次断言失败。这是验证范围遗漏。

- tools/dev/formal.mts 将 contracts/mp-003-v3.1/openapi.json、pin.json 和 tools/dev/formal-sampling.mts 纳入运行前后 SHA-256 比对，成功后在 passed.json 写出 samplingEvents。报告时间 2026-12-27T03:10:08.088Z，逐文件复算 18/18 一致，5 个公开状态的事件序列与映射文件逐项一致。
- tools/dev/formal.test.mts 检查 0.3.1 版本、原始字节摘要、media.frame-sample 提交与同键查单、frame-bundle 输出、204 与 404/503、续签与用量入口。执行状态机验证提交受理、运行、取消 202 后仍可成功、失败、取消确认和迟到消息。取消终态禁止发布结果。单键模型的提交不明、补交和迟到受理由 Frame.tla 的 Send、Absent、LateAccept 覆盖。
- 仓库根目录执行 `perl -e 'alarm 300;exec @ARGV' env UV_OFFLINE=1 pnpm formal` 退出 0。Vitest 5/5，Python 1/1。TLC 探索 96 个状态、230 步，SingleOwner、NoResubmit、Conservation、Consistent、NoLateCharge、NoNewGrant、NoDeadlock、Converges 均成立。Lean gateSound 为 Clean，Z3 依次 sat、unsat、sat。反例报告确认两次 Send 且 calls=2、Authorize → Revoke → Sign 导致泄漏，以及错误迁移门槛放行等待样例。
- 临时副本执行 `node node_modules/vitest/vitest.mjs run tools/dev/formal.test.mts`。正常对照 5/5。分别将 pin 摘要清零、从 Lookup 移除采样操作并同步更新摘要、将 cancelRequested 错映射为 cancel，三组均退出 1，各命中对应断言。格式与类型感知 lint 通过。报告目录为 .cache/formal/report。

本次核验覆盖契约和合成状态转换。持续 204 的 P2 仍按上文独立跟踪。
