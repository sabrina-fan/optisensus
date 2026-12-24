# FRAME-04 · 【CY·Studio】提交、断线查单与幂等恢复

版本　Optisensus 工作树 `work/frame-04`，基于本地提交 `e83f10b`，本票改动未提交、未推送；对照 tc-agent-runtime 已锁定 MP-002/MP-003/MP-003-V2 契约，未修改 `references/` 或跨仓源码。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3、Playwright 1.66.1。仅使用合成样例、本机 MP-003 模拟器、临时 PostgreSQL 容器与本地 Chromium，未连接真实 COS、模型、付费任务、生产数据库或远端部署。

复跑　`pnpm python:sync`、`pnpm check`、`pnpm typecheck`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`node --test apps/web/test/status-route.test.mts apps/web/test/identity-route.test.mts apps/web/test/delivery-route.test.mts apps/web/test/delivery-model.test.mts apps/web/test/gallery-model.test.mts apps/web/test/supervise.test.mts apps/web/test/ui-theme.test.mts apps/web/test/ui-navigation.test.mts apps/web/test/frame-jobs-model.test.mts apps/web/test/frame-jobs-route.test.mts apps/web/test/ic-003-graph.test.mts apps/web/test/ic-003-media-math.test.mts`、`pnpm --dir apps/web exec playwright test -c playwright.config.mts test/frame-jobs.spec.mts`、`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`、`pnpm knip`、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py` 与 `git diff --check`。

结果　`pnpm check` 通过，JS/TS 766 个、Python 10 个、TS 7.0.2，Oxlint/Oxfmt/dependency-cruiser/Python 与 3 项导入契约全部通过。`pnpm typecheck` 通过。`pnpm architecture --fitness` 通过，6 个套件 27 项测试通过，`newDebt=0`、可维护性提醒 0，重复片段对 268，新增重复率 3.31%（超过 3% 建议值，仅为非阻断提示），未改基线或 `debt.json`。数据库测试 19/19 通过。业务 API 全套 200/200 通过，其中本票新增 11 项取帧 HTTP 测试（提交 4、恢复 3、事件 2、结算 2）与既有任务、预算结算回归全部通过。Web 生产构建通过，生成动态页面 `/workbench/[workbench]/projects/[projectId]/frame-jobs` 与 BFF 路由 `/api/cy/frame-jobs/[...path]`；Web 单元组 53/53 通过，其中取帧模型与 BFF 定向测试 10/10；Playwright 取帧场景 3/3 通过，覆盖下列十个截图状态。跨仓契约对照 MP-002、MP-003 与 MP-003-V2 三项一致。`pnpm knip` 退出 1，但报告仅为既有未改动模块的 16 条未使用函数导出与 76 条未使用类型导出，本票新增导出已清理，未新增债务。`python3 docs/check_tickets.py --write` 与 `python3 -B docs/check.py` 通过，`git diff --check` 无输出。

## 复用核对

沿用既有业务任务账本、Outbox 派发、任务事件、预算预留与结算账本，不重建任务队列，不新增数据库迁移。新增取帧业务策略把 CY 当前帧请求编译为既有 MP-003 `media.frame` 任务，复用既有查单、权威 204 同键补交、有限退避、SSE 事件与 `Last-Event-ID` 游标逻辑；Web 增加取帧工作区与流式 BFF，复用既有会话、工作区权限、项目修订与平台模拟器。新增源文件为后端 `frame-context.ts`、`frame-job-policy.ts`、`frame-job-stream.ts`、`frame-job-view.ts`、`frame-job.controller.ts`、`frame-job.service.ts`、`event-cursor.ts`、`task-lookup-retry.ts`、`task-request-types.ts` 与 Web `apps/web/lib/frame-jobs-*.ts`、`apps/web/app/api/cy/frame-jobs/[...path]`、`apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs` 及对应测试支持与 Playwright 场景；既有任务策略、派发、执行、查单、对账、存储与控制器按取帧边界扩展并保持原回归通过。

## 验收覆盖

- **CY-007/05 提交与按业务号恢复。** CY 用户附当前帧后以 v1 请求点 750 ms 提交一次，映射实际帧序号 18、PTS 区间 8640～9120 与 `cfr-a-sample.webm` / `source-cfr-a-v1` 对象摘要，校验素材版本引用、映射、输出策略、预留与可靠派发记录。创建前阻止非法路径、满 3 张附件、授权失效、只读与过期项目修订，且失败不残留任务与预留。平台 202 受理返回不透明关联执行号，界面显示“处理中 · 已受理”；关闭页面不中止已受理任务，重开按 `jobId`（及业务意图号）找回原单并继续进度。同名 v2 切换后旧 v1 任务仍独立指向 v1，新单指向 v2，两条历史各自保留。浏览器 DOM 与响应扫描未包含服务凭据、签名下载链接、密钥、本机路径或中台归属命名空间。
- **CY-007/07 连点、断网、重启与幂等恢复。** 同屏双击仅发送一次创建请求。创建响应丢失时显示“待核对”与未知态提示，保留业务意图号与既有预留，不另发新单；同键重试返回原单并提示找回原单。模拟业务 API 重启后按 `jobId` 重开，SSE 首次连接被中断后按 `Last-Event-ID` 与 `after` 游标补齐并恢复进度；终态后迟到乱序进度/失败事件不回退成功状态、进度、事件数或游标。丢回执场景按有限退避执行 4 次查单（404、503、超时、404），每次保留“待核对”、记录查单尝试次数与可重试文案，不因超时另发新单；权威 204 表示未受理后仅在授权有效且未取消时同键补交，生成新执行号但幂等键相同、traceId 不同，中台仅产生一个有效执行与一次结算。相同意图键变更版本、取帧时间或输出质量均返回 409 `INTENT_CONFLICT`，显式移除并重新附图产生新意图与新单；重复请求重放与移除后重附属于不同操作，不被旧键吞并或复用。未解决记录不会因超时自动过期为新单。
- **两端核对、副作用与证据标签。** 从 CY Web 核对平台执行/尝试次数、附件前后数量、登记、预留与结算账本：业务任务与尝试计数为实测，素材版本引用/项目修订/映射/任务与事件/预留账本为实测，平台执行与输出图片为本机 MP-003 模拟器模拟，用量实测费用与时长来自合成执行回执；平台真实登记、平台尝试次数与真实逐单对账明确标为未知或未涉及，真实 COS、真实 FFmpeg、真实计费与真实逐单核对标记为未涉及。重复查单、重放、迟到事件与终态后操作不新增任务、中台提交/执行、预留流水或结算流水；成功意图恰好一次有效执行、一次任务记录与至多一次结算。
- **隔离与回归。** 覆盖应用/环境/租户/工作台/项目/操作隔离、未登录拒绝、旧修订不可建新单、旧单保留原版本与跨项目不可读；API 全套 200 项与数据库 19 项回归通过，未破坏既有任务受理、审批、取消、预算预留与结算行为。

## 首败与修复

1. 首次 Playwright 场景中卡片停在“待派发”，Outbox 与预留为空。定位为 Web BFF 在空请求体的查单 POST 仍转发 `Content-Type: application/json`，上游 Fastify 返回 400，任务未进入查单。修正 `frame-jobs-proxy.ts` 对零字节请求体不附带该内容类型，并在路由测试新增断言 `contentType === undefined`、`body === ''`；复跑查单、恢复与结算全部通过。
2. 首次验证结算断言误把时长 1200 写入费用行。核对账本后修正为费用行校验 300 与 360、时长行校验 1200，产品与预期未放宽；复跑单次结算、重放无新增副作用通过。
3. 模型测试补充 `dispatching` 显示“待核对”断言时漏导入 `statusDescription`，并暴露 `dispatching` 尚未映射为待核对文案；补齐状态标签、说明与待核对提示框后模型测试 10/10 通过。
4. 新增测试支持首次类型检查报 `reader` 可能为空与历史断言参数类型不匹配，改为先校验响应流再取 reader、收窄断言参数后通过；`pnpm check` 前缺少 Python 虚拟环境，执行 `pnpm python:sync` 同步 43 个锁定包后通过。
5. 首次可维护性检查报 `openFrameSse` 61 行、`prepare` 67 行、路由首测复杂度 15、模型测试 415 行与 `task-policy.ts` 超出 400 行；分别抽出 SSE 块解析、资源种子步骤与路由断言辅助、模型夹具支持文件，并将任务请求公共类型移到 `task-request-types.ts`。最终 `newDebt=0`、可维护性提醒 0。
6. 首次 `pnpm knip` 额外报告本票新增的 15 条未使用导出；移除未使用代码、取消仅内部使用的导出与无用再导出后，仅余既有 16 条函数与 76 条类型债务。

## 截图

![提交受理与 750ms 映射、核对矩阵](frame-04/01-submit-accepted.png)

![关页后按 jobId 找回并完成单次结算与对账](frame-04/02-succeeded-reconciliation.png)

![同名 v2 新单保留旧 v1 历史](frame-04/03-version-v2-old-v1.png)

![创建响应丢失显示待核对](frame-04/04-submit-unknown.png)

![同键重试找回原单并提示重放](frame-04/05-retry-replayed.png)

![API 重启后按 Last-Event-ID 补齐 SSE](frame-04/06-restart-sse-recovered.png)

![重启恢复后完成结算与终态不回退](frame-04/07-recovered-succeeded.png)

![丢回执待核对与有限查单重试文案](frame-04/08-pending-verification.png)

![查单退避耗尽后仍保留待核对](frame-04/09-backoff-exhausted.png)

![权威 204 未受理后同键补交并复用原任务](frame-04/10-auto-resubmitted.png)

## 缺口与边界

- 按用户要求仅本地验证工作树，不提交、不推送、不部署、不派发子线程。
- **模拟范围。** 仅使用合成片源、本机 MP-003 模拟器、临时 PostgreSQL、固定注入故障与本地 Chromium；未连接真实 COS、真实 FFmpeg/媒体处理、真实桌面应用中台、真实计费、生产数据库或跨机器部署。真实逐单核对与真实平台登记留待工单 11，当前界面将平台登记与平台尝试次数标为未知，真实外部联调相关项标为未涉及。
- **测试范围。** 未运行完整 Web 浏览器全量场景或 `pnpm verify`；`pnpm knip` 因既有未改动模块的 16 条函数/76 条类型未使用导出退出 1，本票新增项已清零；未新增迁移，未运行迁移门禁。其余请求的检查、定向与全套 API、数据库、Web 单元/构建及取帧 Playwright 场景均已复跑通过。
