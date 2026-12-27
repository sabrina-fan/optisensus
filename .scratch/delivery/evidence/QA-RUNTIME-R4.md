# QA-RUNTIME R4 独立验收

## 2026-12-26 18:50 PST 快照 · 两项 P1 复核

业务 b6b26f3a、中台 b1dc0579，均包含未提交修改。独立副本限时 300 秒，测试 PostgreSQL、合成身份和回环 HTTP。按 pstack 的 principle-fix-root-causes 和 principle-make-operations-idempotent 对照实际请求、原单、重启后事件与账本。当前 QA-RUNTIME 仍为 **in-progress**。下方历史快照保留首次失败及门禁记录。

### P1 并发明确取消 · 已测范围可关闭

task-cancel-attempts.ts、task-execution.ts、task-cancel.ts 的 SHA-256 前缀依次为 6c9250fc1d1e、a0862c4246b1、7531e3f9fa60。发送前条件占用 sending 并计次，活跃尝试期间其他请求等待，回写检查 sending、attempts 和 updatedAt，明确重开要求上一轮已阻塞。

- 双 API 同库交替发 8、12 路明确取消，持续 503、延迟响应 250 ms。修前每组实际 3 次却记 1 次。本次两组重启前各 1 次，重启再对账均输出 blocked blocked 2 2 2，随后原单成功。另一次早期快照重启前已用完 2 次。
- 持有首个 503 回包，12 路取消和 8 路对账重叠，先让原单完成再返回 503。输出 held 1、complete succeeded、final succeeded superseded 1。可见多条 cancel_requested，但只有一次远端取消、一次 task.terminal 和一次 task.budget_settled，时长和费用各 reserve、settle 一次。

### P1 迟到受理 · 仍可复现

task-dispatch.ts 78857cfc66ea、task-lookup.ts 6242f3b68b35、task-lookup-retry.ts 04834ad888ff、task-reconcile.ts 9317449af3ba。A 提交，模拟器 holdNextSubmitBeforePersist 在收到后暂停，超时 1 秒，maxAttempts=1、retryOn=[]。B 查单或要求取消。等待期限从提交起算 9 秒。每行只受理一次，A 重启后再次对账。

|放行原请求时点|B 动作|重启后执行号|远端 / 业务最终状态|两项预算|
|---|---|---|---|---|
|期限内|对账|原号|succeeded / succeeded|各结算一次|
|期限内|取消|原号|cancelled / cancelled|各释放一次|
|到期再查 204 后|对账|空|succeeded / failed|各释放一次|
|到期再查 204 后|取消|空|succeeded / cancelled，cancelState=completed|各释放一次|

后两行由模拟器完成远端执行，业务已发出 lookup_not_accepted 和 budget_released。另一种独立复现是代理确认收到提交后主动断开客户端回包，随后让 B 操作再放行入库。两组均为 SUBMIT_UNAVAILABLE → lookup 204 → frame-jobs 202，无远端取消。重启仍为 failed 或 cancelled，执行号均空。

task-dispatch.ts:344 只给 timeout 设置 submitLeaseUntil。task-lookup.ts:166、224 在期限过后或断连无期限时直接消费 204，走 cancelAfterNotAccepted 或 prepareNotAcceptedResubmit。task-reconcile.ts 跳过失败和取消终态，后续无法补回原单。实测风险是误取消和本地预算提前释放，真实费用待验。

**中台独立验证**。platform/database/src/execution-repository.ts:985 的提交事务取作用域同键 advisory lock，:1122 查单直接读。测试事务先占同键锁，真实中台 HTTP 和 PostgreSQL 观察 waiting=1。9322 ms 查 204，释放后 9357 ms 提交返回 202，再查 200。对照客户端在 1002 ms TimeoutError，9323 ms 仍查 204，释放后 9578 ms 查 200 且含 executionId、usageId。此组与业务模拟器分开运行。修复验收应覆盖提供方能保证原提交此后不会落库的否定结果，或业务保留对迟到执行的追踪与补偿，单靠延长本地期限仍有反例。

### 复跑命令与在途版本

```sh
pnpm --filter @optisensus/api build
pnpm contract:compare ../tc-agent-runtime/platform
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{tasks-policy-http,worker-tasks}.test.mts
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/mp003-*.test.mts
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/worker-recovery.test.mts
env TC_PLATFORM_REQUEST_TIMEOUT_MS=1000 node --test --test-timeout=60000 --test-concurrency=1 --test-name-pattern='禁用重试后|超过停机宽限' apps/api/test/{worker-tasks,worker-recovery}.test.mts
# 中台 platform/sdk
pnpm test
# 中台 platform/api
pnpm exec vitest run --maxWorkers=1 src/execution.test.ts src/execution-recovery.test.ts src/execution-inline-usage.test.ts src/usage.test.ts src/contract-version-compatibility.test.ts src/execution-media.e2e.test.ts --reporter=verbose
```

- 业务构建成功，compare 7/7，新增 MP-003 0.3.1 摘要 8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9。MP-003 测试 40/40 → 41/41。中台 SDK 18/18，API 定向 54/54，覆盖恢复、并发限额、取消和用量重放。
- tasks-policy-http 与 worker-tasks 在 18:39 曾 27/28（在途取消 2 !== 1），同版复测 28/28。增加期限后曾 25/30（四个即时断言、禁止补交超时），18:44 曾 28/30（tasks-policy-http:171 返回 500 INTERNAL_ERROR、Worker 超时），18:45 为 29/30（等待 禁止补交 超时）。后续收窄到 timeout，18:46 和 18:50 快照分别 30/30，最后一次 81.34 秒。早期 500 原因未确定。
- worker-recovery.test.mts:95 默认配置反复 4/5，等待租约过期后接管超时。首个 Worker 租约 700 ms、停机宽限 100 ms，模拟提交延迟 1500 ms，退出码 0。独立观察 3012、16035、123040 ms 均 dispatching，远端已有原单。128011 ms accepted，执行号匹配，提交总数 1。task-reconcile.ts:122 对 sending 在期限内连正向查单也跳过，task-media.gateway.ts:71 默认 4 × 30000 + 5000 = 125000 ms，超出 waitTask 的 15 秒。将请求超时设为 1 秒的对照 2/2。此处观察到接管延迟。
- 副本初缺 docs、pytest、工单链接和 Git 元数据，补齐后 env UV_OFFLINE=1 pnpm formal 通过，96 状态、230 步。修正本证据中被识别为业务根脚本的中台 build 写法。pnpm migration:gate MP-004 首次进入类型检查时报 mp003-v31-contract.test.mts:138 等 TS2540，刷新测试后 MP-003 41/41、文档、边界、类型通过，门禁仍退出 1，11 个样例中 7 项差异，replayCount=0，具体样例同下方历史记录。外部阻断见文末。

### 双实例探针与正式回归入口

两个业务 API 共用测试 PostgreSQL 和同一模拟执行服务。先扣住提交落库或断开回包，再由另一实例查单或取消，分别立即和延迟 9 秒放行。取消用例另将响应延迟 250 ms、连续返回 503，核对实际 POST、出箱次数与原单终态。中台则在独立事务先占同键锁，观察提交和查单的顺序。历史测量见上下两组表格。

| 验证点 | 从仓库根目录可定位的回归 |
| --- | --- |
| 同时取消、在途取消与原单先完成 | `apps/api/test/tasks-policy-cancel-http.test.mts`、`apps/api/test/frame-studio-lifecycle-http.test.mts` |
| 在途、超时、断连、204、恢复与核销 | `apps/api/test/tasks-policy-http.test.mts`、`apps/api/test/qa-runtime-deferred-lookup-http.test.mts` |
| 同键提交与查询排队 | 中台 `platform/api/src/execution.test.ts` 的 `lookup-serialized` |
| Worker 退出、接管和并发结算 | `apps/api/test/worker-recovery.test.mts`、`apps/api/test/worker-tasks.test.mts` |

本页保留首次失败。修复后的结论见 [R5](QA-RUNTIME-R5.md) 和[跨仓验收](QA-RUNTIME.md)。

## 18:31 及以前的历史快照

2026-12-26（洛杉矶，UTC 12 月 27 日）。结论为 **in-progress**。第 7 节的提交策略、串行取消和视频无号恢复均有通过证据。提交超时后，另一实例可在远端落库前判失败或取消，导致已受理执行失联。并发明确取消、MP-004 回放和门禁也有缺口。

两仓 feature/sunwentong，业务 b6b26f3a，中台 b1dc0579，均含在途改动。按工作树制作临时隔离副本，排除 .env，独立构建，使用测试库、合成身份和本机供应商。首批约 18:15，随后刷新中台模型、采样和业务取消逻辑。各次结果对应各自快照，不能合并为一次最终锁版通过。用 pstack principle-fix-root-causes 对比网关实际请求与持久化状态，用 verify-optisensus 和 verify-optisensus-formal 核对门禁、反例和端到端副作用。

## P1 · 提交超时后先查到 204，远端再受理，业务终态失去原单

**18:31:09 变更后复测**。task-reconcile.ts 9317449af3ba 新增 submitDispatchInFlight，仅在 outbox=sending 且未超过 4 倍请求超时加 5 秒时等待。下表旧探针在超时前已恢复，B 先返回 dispatching，A 受理一次，重启后分别 accepted 或带执行号的 cancelled，实际远端取消 202。

**仍可复现**。用模拟器 holdNextSubmitBeforePersist 在收到请求后、按键登记前暂停。等 A 超时后再调用 B。A 输出 dispatching null SUBMIT_TIMEOUT blocked，task-dispatch.ts 的 recordReceiptLost 已把 outbox 改为 blocked，等待条件立即失效。B 查到 204，随后放行原请求，模拟器记录 frame-jobs 202 且 submissionsFor=1。重启 A 并对账仍为 failed null SUBMIT_TIMEOUT blocked 或 cancelled null undefined done。取消分支无远端 cancel。此时客户端已超时，没有迟到回包处理机会。缺口在于按键查空不能排除已到达但尚未落库的请求，需要中台受理与否定查单之间的互斥保证，或保留可继续恢复的状态。此故障注入使用模拟中台，真实中台相同时序尚待联测。

**修复前的对照**。业务 18:28 副本，task-dispatch.ts / task-lookup.ts / task-lookup-retry.ts 的 SHA-256 前缀分别为 2d2710ec9c0d、97127c5525ee、dba7dab21a21。两个真实业务 API 进程共用临时 PostgreSQL，回环代理只扣住 A 的首个 frame-jobs POST 请求体，B 的查单正常放行。模拟器如实回答此刻未受理。B 返回后才转发 A 的原请求。无伪造响应、无数据库改写。两版业务快照均复现。

|B 的动作|模拟器按时间记录|A 回包后及重启 A 再对账|事件与影响|
|---|---|---|---|
|reconcile|lookup 204 → frame-jobs 202，受理 1 次|failed，executionId=null，SUBMIT_UNAVAILABLE，submit blocked|lookup_not_accepted → retry_exhausted → failed|
|cancel|lookup 204 → frame-jobs 202，受理 1 次|cancelled，executionId=null，submit done|cancel_requested → lookup_not_accepted → cancelled。模拟器没有收到针对该执行的取消|

根因是 task-dispatch.ts:55 在发请求前记录 dispatching、submissionUnknown=true、errorJson=null。task-reconcile.ts:73 只等已有 Worker 租约，人工对账没有在途互斥。task-lookup.ts:173 把这一瞬间的 204 当作原提交不可能再受理，分别走 cancelAfterNotAccepted 或 prepareNotAcceptedResubmit，两处调用预算释放。A 的 202 按旧版本写入失败，task-dispatch.ts:122 的 canRetryWebAccepted 排除终态，重启对账也跳过终态。存在执行继续运行、取消失效及费用漏对账风险，本探针未测真实扣款。应在提交与负查单终结之间建立跨实例互斥，确保在途尝试结束前不能凭 204 释放或确认取消，迟到受理必须能关联原单并继续取消或结算。

## P1 · 并发明确取消仍可重开在途轮次

修复前的对照使用同一合成用户、同一执行、单次明确取消。两个独立业务 API 共用 PostgreSQL 和 MP-003 HTTP 模拟器。持续 503，仅延迟取消响应 250 ms，不阻塞接收。首次取消后 requested/pending，attempts=1。并发 POST reconcile 完成后重启首个 API，再对账一次。所有对账均返回 200。

|并发数|实际 POST 到该执行的 cancel（含首次）|重启后 cancelState / outbox|attempts / maxAttempts|随后模拟原单完成|
|---:|---:|---|---|---|
|1|2|blocked / blocked|2 / 2|succeeded|
|2|3|blocked / blocked|2 / 2|succeeded|
|8|9|blocked / blocked|2 / 2|succeeded|

单 API 无延迟时，8 路先见 9 次，另一次仅 2 次。固定延迟后，单 API、刷新手动重开逻辑后的单 API、双 API 均为 2/3/9。全程只调用一次业务 cancel，手动重开属于另一轮。实际影响为重复请求及次数少计，未观察到重复扣费或终态覆盖。

根因在 apps/api/src/task.service.ts:314 的人工对账入口。task-reconcile.ts:64、:73 仅等待已有租约释放，无租约时多个请求都能进入。task-execution.ts:204 先读 outbox，:208 直接发出取消，收到失败后 :155–164 才按版本 claimTask 并累计。竞争者共享最后一次额度，乐观锁只挡住过时写回。串行 Worker 测试等待 blocked 后再检查请求数，遗漏在途重叠。

上表属修复前，task-execution.ts c09f5dbcb6cd、task-cancel.ts 7e43b11e7c65。18:28 刷新 task-execution.ts b33b21ddbfcd、task-store.ts 7339269aa29d 后，reserveCancelAttempt 在发送前条件递增。重复上述双 API 测试，1/2/8 路均只发 2 次，重启保持 blocked 2/2，后续成功终态可同步。**首次取消后并发对账在此快照已通过**。

另一路径仍有问题。18:27:34 版 tasks-policy-http.test.mts:112 对同一已受理执行并发 8 次 POST cancel，持续 503，每次响应延迟 150 ms。首次 :125 报 4 !== 2，单文件复跑 12/13，3 !== 2。18:28:28 版改成先等首次 cancel 返回，再并发 8 次 reconcile。两者覆盖不同。

独立复现沿用上面双 API，取消提交暂停钩子，以回环 HTTP 代理正常放行 frame-jobs，先 reconcile 到 accepted，设置 harness.simulator.faults.cancelAlways=503，仅将 /cancel 的响应延迟 250 ms。用 Promise.all 将 8 或 12 个 cancel 交替发给 A/B，按 executionId 统计模拟器 POST。两组在重启前均收到 3 次，重启再 reconcile 后均为 blocked/blocked、attempts=1、maxAttempts=2、实际 3 次。随后原单完成仍能同步 succeeded。task-cancel.ts:78 在 attempts 达上限时直接清零，即便前轮返回尚未到达。task-execution.ts 的失败更新只按状态保护，旧轮回包可阻断新轮。建议仅在上一轮明确结束后允许显式重开，用轮次约束迟到写回，同时保留两种并发回归。

## 第 7 节复测

1. 提交超时、按键查单和补交。task-dispatch.ts 的丢回执分支记录 nextLookupAt，task-lookup-retry.ts 用原 submitCode 和次数判断，task-lookup.ts 对权威 204 再检查。maxAttempts=1、空 retryOn、仅允许 UNAVAILABLE 遇到超时均停在一次，允许 TIMEOUT 且上限 2 才补一次。插入 503 后仍保留原失败原因。404 或超时进入待核，已受理丢回执找回原执行，双 Worker 同批单次受理与结算通过。
2. 串行取消持续 403、畸形响应各 1 次，503 两次后 blocked，后续仍可同步进度和成功终态。新明确取消可重开。并发差异见上节。
3. 中台 models/service.ts（4176372125d3）按 provider 和视频类型选用固定档案的超时配置。models/invocation-state.test.ts:296 在模拟 HTTP、Seedance、HappyWan 收到 POST 未回单号时 SIGKILL 提交子进程。对端时钟推进 60 秒，只读按键显示 unknown，此时用量仍 reserved。按 ID 刷新后用量 unknown，原键重放复用 ID 和 usageId，费用 measured=null、unknownCount=1，取消返回 MODEL_INVOCATION_NOT_CANCELLABLE，供应商仅一次 POST。迟到单号仍可绑定原回执。无号时无法证明供应商实际执行结果。

## 双仓通信与契约

- 实际工作树 `pnpm contract:compare ../tc-agent-runtime/platform` 退出 0。MP-002 0.1.0、MP-003 0.1.0 / 0.2.0 / 0.3.0、MP-005 0.7.0、MP-006 0.5.0 共 6/6。逐份计算 OpenAPI SHA-256，核对 info.version、消费 pin、可用的中台 pin 和 SDK 导出。中台 MP-002 与 MP-003 v1 无单独 pin。MP-005/006 请求兼容 0.6.0/0.4.0，响应固定当前版本，越窗拒绝。
- 业务 mp-003-contract.ts 与 mp-003-contract-v3.ts 的 SDK 声明为 0.2.0 和 0.3.0。中台 @tongchong/platform-media-sdk 已改 0.3.1，sdk-lock 列出三个旧版。新增 media.frame-sample 在本轮中台同版本摘要从 70573b7a86c3 变为 6daa2e836f0e54535619d26134c38edbbbb3b0d692d16fd840d7968342af02d9。该版 pin、SDK、lock 与中台样例通过。18:31 再变为 8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9，重算与 API 常量、pin、SDK 常量、sdk-lock 一致，SDK 18/18。tools/dev/contract-files.mts 当时仅列六份，新采样消费端锁版与双仓实调仍待验。
- `pnpm test:integration run --run-id qar4live` 退出 0，95.681 秒。两批数据库、Redis 端口、队列、对象前缀、命名空间、身份、服务端口隔离，重播种新增 0。浏览器拦截外联，A 批 IC 同名异版选择版本 2，任务 tsk_c50dec23-d5ec-4065-93d0-5fb668573170，执行 run_6e140403-3dbd-4836-90e3-9fb11926f947，accepted → running → succeeded。模拟供应商回执重复和重放均去重。usage_37b01901-841b-4f03-8f11-282666b6a5b2 重复对账仍 4 条账，预留 0，算力 1200 ms、模拟费用 360 微元。8 项目标、批次与清理证据错误均拒绝，两批各清理两次无 issues，10 个服务正常停止，compose down。取帧精度由中台合成视频真实解码另验。

## 门禁与可复跑范围

所有命令限时 300 秒。除单列失败外下列通过项退出 0。多轮、不同入口有重叠，不合计。运行 ID 供对照，本轮只保留此文，临时目录清理。

- 本机 Node 26.14.0、pnpm 11.21.0。临时副本首次跨目录层级导致 pnpm 的相对链接失效，prisma 和 typescript 报 MODULE_NOT_FOUND。恢复相同目录深度后中台 API（含 DB）、媒体 Worker、SDK 各自目录的 build 脚本 通过。业务 API、Web 构建通过。pnpm run doctor 首次 .venv ENOENT，建立隔离环境后通过。pnpm test:contract 首次缺 frame-observations.csv 等 277/289，补 CSV 后缺只读快照等 282/289，补齐固定输入后 38 文件 289/289。qar4check 预检曾缺 BUILD_ID 和契约套件失败，补齐后 qar4live 全流程通过。
- pnpm check 首次缺 Git 元数据，恢复副本索引后通过（4220 JS/TS，10 Python）。pnpm verify risks 运行 7fbcb8f9b82e4cc99362caa6e6c51485，39/39。pnpm formal 通过，passed.json 的 15 个输入重算无差异，Frame 96 状态 230 步，8 条规则成立，负例 7 步两次 Send、9 步撤权后签发，Lean gateSound Clean，Z3 sat/unsat/sat。单键模型的 Absent 假设不覆盖先 204 后 202 的网络时序。
- pnpm verify full 先因隔离副本缺 Git 元数据返回 3。恢复后 0517510892424b048ede6f46bf7c1380 缺 ENG-COS.png，补证据时其他线程 QA-JM 临时 trace 消失，rsync 23，后续文档检查通过。pnpm verify replay 依次得到 4f6da89a72884933b60deed9dbffcf39（references 软链使索引判删除）、ea651b97349b49c9b5540273bee1fedb（完整只读快照后文档、边界、Python 22/22、契约 289/289 通过，MP-004 存在差异，退出 1）。首批 task-execution.ts:186 复杂度 12/10 属当时版本，后续已拆函数。
- pnpm migration:gate MP-004 首次退出 1，11 个新增样例中 7 项差异，原版 replayCount=0。刷新 API 源码与测试后连续两次退出 1，apps/api/test/jm-happywan-profile.test.mts:179 TS2739，Record<string, unknown> 缺 platform_version_id 和 image_sha256。独立直接运行下列适配器，仍是这 7 项差异，严格门禁保持失败。
- tools/migration/targets/MP-004.mts:25、:73 为 TIMEOUT 白名单与 errorJson=null。task-dispatch.ts:55 真实在途任务也可出现此状态。task-lookup-retry.ts:10 默认归类 SUBMIT_UNAVAILABLE，故 204 从 ready/pending 变 failed/blocked 并释放 task7。404、超时、不可用、成功缺执行号四例从 pending 变 blocked。到期、撤权两例因 task-lookup.ts:107 的 retry 前提未进入 authorization_blocked，改为 failed 并释放。样例没有明确前次超时，需明确无错误码时的恢复语义。公开 HTTP 的在途反例已独立复现。

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
const samples=JSON.parse(readFileSync('tools/migration/scenarios/MP-004.json'))[0].samples
console.log(Object.keys(samples[0]))
const input=JSON.stringify(samples.map(s=>s.input))
const results=JSON.parse(execFileSync('node',['tools/migration/targets/MP-004.mts'],{input}))
console.log(samples.filter((s,i)=>!isDeepStrictEqual(s.expected,results[i])).map(s=>s.name))
JS
```

### 业务仓定向测试

```sh
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{tasks-policy-http,worker-tasks,worker-recovery,tasks-http,tasks-usage-ledger-http,tasks-usage-permissions-http,frame-jobs-recovery-http,frame-jobs-settlement-http}.test.mts
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{identity-http,permissions-http,assets-http,models-shared-catalog-c,speech-order-recovery-http,jm-011-recovery-http,qa-runtime-jm-http,observability-http,executor-http,depth-http-auth,qa-load-recovery,mp003-*}.test.mts
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{tasks-policy-http,worker-tasks}.test.mts
```

前两组 42/42、66/66。第三组先 25/25，增加 8 次并发 cancel 用例后失败见上，换成首次取消后并发 reconcile 的版本 26/26。18:31 增加发送中对账用例后 27/27，同一版独立双 API 并发 cancel 仍为 3 次。qa-load-recovery 只测检查函数，实际清理由 qar4live 和中台存储测试验证。

### 中台定向和全量

- 根目录 node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs 18/18，node platform/scripts/boundary.mjs 退出 0，node platform/scripts/verify.mjs 11/11，含 SCRM/Mastra 边界、错误令牌不泄漏、Worker 停启 readiness 503/200、trace 回传及模拟切换回退。platform/sdk 的 pnpm test 18/18，platform/database 的 pnpm exec vitest run --maxWorkers=1 为 66/66，platform/workers/media 的 --maxWorkers=2 首批 126/126，刷新 130/130。API 的 pnpm exec tsc --noEmit -p tsconfig.json 通过。
- platform/api 执行 pnpm exec vitest run --maxWorkers=1 --reporter=verbose，以下各行作为独立文件参数组。依次 86/86、42/42、37/37。第三组刷新了 0.3.1，含真实解码、续签及取消。

```text
src/{models/invocation-state,execution-recovery,execution,execution-media.e2e,usage,resource-auth,contract-version-compatibility}.test.ts
src/{models-c,models/expected-model,storage-recovery,storage-cleanup-ownership,speech/get-authorization.e2e}.test.ts
src/{execution-media.e2e,usage,resource-auth,contract-version-compatibility}.test.ts
```

- 全量 pnpm exec vitest run --maxWorkers=1 --reporter=dot 首次 300 秒 SIGALRM 退出 142。刷新中台后 --maxWorkers=2 --reporter=default 退出 1，92 文件 838/842。observability 两项、HappyWan 已有单号查单 read ECONNRESET，非视频 HTTP 原单 connect ECONNREFUSED 127.0.0.1:51743。同副本 --maxWorkers=1 src/models/invocation-state.test.ts src/models/invocation-lookup.test.ts src/observability.test.ts 退出 1，24/26，原四项通过，Seedance 强杀和 HappyWan 无号待核两项改报 read ECONNRESET。再筛选 invocation-state 的 -t 'seedance 收到 POST|happywan 无号超时|非视频 HTTP' 为 3/3，跳过 18 项。错误发生在不同本地连接，尚无证据归因于并行代码变化。全量未绿。

## MP 覆盖边界

|编号|本轮观测|
|---|---|
|MP-001|服务令牌跨进程只消费一次，actor、应用、环境、租户、空间和工作台隔离，撤权后停止签发。|
|MP-002|本地分片、版本、授权、持有与清理互斥，跨 clientId 清理拒绝，复制后登记失败可补登。|
|MP-003|中台 FFmpeg 固定帧率、变帧率、旋转、精确尾帧，异常输入、超时、磁盘不足和取消不发布半成品。旧单回退可查，换参冲突与失配拒绝。|
|MP-004|双 Worker、租约接管、迟到回写、计量去重已测。上列两个跨 API 反例阻断。|
|MP-005|共享目录不复制凭据，同键跨命名空间查取消隔离，同空间异用户拒绝，业务身份禁止 model.admin，历史档案找回原单。|
|MP-006|转写、分析和合成模拟，部分撤权只读不补购，丢回执重启找回，取消跨实例不重发。实时流仍依赖粘性路由。|
|MP-007|仅覆盖执行器队列、媒体原语与隔离边界，未重跑洁净 Linux 各引擎及审批矩阵。|
|MP-008|深度入口的项目、角色和确认范围，合成音频边界。|
|MP-009|中台双实例 30 次突发，队列 4、运行 2，取消可复用，超时归还内存和盘。重启需以原键和摘要重绑内存 Grant。|
|MP-010|重复回执、未知费用、实测补录、冲正、本人用量隔离。|
|MP-011|JM-011 原配置恢复与停止，JM-006 90°/270° 白心末帧，JM-012 第二段重做与历史下载。IC-015、CY-007、JM-012 同版三台完整样片未齐。|
|MP-012|脱敏、traceId、指标隔离和零出站，连接失败复测见上。|

## 外部阻断

- 真实腾讯云 COS 上传、授权、回收和账单待 ENG-COS。
- 真实 Seedance、HappyWan 受理、回读、取消与计费待授权。历史 403 及单次回读不能签收。
- 真人素材、肖像与音色许可，Hypit、Popost、Remotion Player/自动渲染及商业字体授权待确认。
- 真实身份源、深度、VAD、语音供应商、Langfuse、OTLP、远端队列和测试环境联调均待验。

本轮没有提交。当前工作树只新增本文件，实测画面已在会话展示。
