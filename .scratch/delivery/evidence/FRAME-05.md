# FRAME-05 · 【CY·Studio】续签、取消与撤权

版本　Optisensus `work/frame-05` 工作树（基于本地提交 `2e171d5d`，改动尚未提交、未推送）；对照 tc-agent-runtime 已锁定 MP-002～MP-004 与预览授权契约，未修改 `references/` 或跨仓源码。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3、Playwright 1.66.1。仅使用合成样例、本机平台模拟器、临时 PostgreSQL 容器与离线 Chromium，未连接真实 COS、模型、付费任务、生产数据库或远端部署。

复跑　`pnpm check`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database test`、目标 API 9 个测试文件（`apps/api/test/frame-studio-policy.test.mts`、`frame-studio-http.test.mts`、`frame-studio-lifecycle-http.test.mts`、`frame-studio-access-http.test.mts`、`frame-jobs-submit-http.test.mts`、`frame-jobs-recovery-http.test.mts`、`frame-jobs-events-http.test.mts`、`frame-jobs-settlement-http.test.mts`、`tasks-policy-http.test.mts`）、目标 Web 4 个测试文件（`apps/web/test/frame-jobs-model.test.mts`、`frame-jobs-route.test.mts`、`frame-studio-model.test.mts`、`frame-studio-lifecycle-model.test.mts`）、`pnpm --filter @optisensus/web build`、`cd apps/web && pnpm exec playwright test -c playwright.config.mts test/frame-05.spec.mts`、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py`、`git diff --check`；另尝试 `UV_OFFLINE=1 pnpm verify`。

结果　`pnpm check` 通过，JS/TS 1878 个、Python 10 个、TS 7.0.2，Oxlint/Oxfmt/dependency-cruiser/Python 与 3 项导入契约全部通过。`pnpm architecture --fitness` 通过，6 个套件 27 项测试通过，`newDebt=0`、可维护性提醒 0，重复片段对 882，新增重复率 4.35%（超过 3% 建议值，仅为非阻断提示），未改基线或 `debt.json`。数据库测试 19/19 通过。目标 API 9 文件 32/32 通过，覆盖 FRAME-05 续签、失败手动重试、取消与终态、撤权与 SSE 即时停止，以及 FRAME-03/04 取帧、预览和任务策略回归。目标 Web 4 文件 26/26 通过；Web 生产构建通过并生成动态页面 `/workbench/[workbench]/projects/[projectId]/frame-jobs` 与 BFF 路由 `/api/cy/frame-jobs/[...path]`；Playwright 离线 Chromium 验收 1/1 通过（10.0s，整轮 16.5s），浏览器外联拦截记录为空，生成下列 9 张实测截图。`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py` 与 `git diff --check` 通过。`UV_OFFLINE=1 pnpm verify` 在全仓 Knip 未使用导出债务处中止（运行时为 82 条未使用导出、87 条未使用导出类型与既有未引用文件 `RemakePanels.tsx`；移除本票新增未使用导出后复跑 `pnpm knip` 降为 77 条与 83 条）；逐项核对剩余项均位于本票未修改文件或修改前已存在符号，未抬高基线或改写范围外债务。

## 复用核对

仅维护 CY 取帧的操作编排与状态显示，复用既有 SH-003 任务记录、Outbox、幂等键、权威 204 同键补交、任务事件、预算预留与结算账本；授权有效性、项目修订、素材版本与对象持有由既有项目/素材/账本能力处理，未复制中台规则，未新增迁移。新增后端 `frame-job-actions.ts`（续签与失败重试操作）、`frame-job-audit.ts`、`frame-job-cleanup-policy.ts`、`frame-job-cleanup.ts`、`task-terminal-guard.ts`，并扩展 `task-authorization.ts`、`task-cancel.ts`、`task-execution.ts`、`task-reconcile.ts`、`task-usage.ts`、`frame-preview-token.ts`、`frame-studio-preview.ts`、`frame-job-stream.ts`、`frame-job.controller.ts`、`frame-job.service.ts`、`frame-studio.service.ts` 与访问存储。Web 新增 `frame-studio-lifecycle-actions.ts`、`FrameStudioJobStatusSections.tsx`，扩展 `frame-studio-workspace-model.ts`、`frame-studio-job-actions.ts`、`frame-studio-workspace-controller.ts`、`FrameStudioWorkspace*.tsx`、`FrameStudioHistoryPanel.tsx`、`FrameStudioJobDetailPanel.tsx`、`frame-studio-api*.ts`、`frame-studio-job-parser.ts`、`frame-jobs-route.ts` 与对应测试。FRAME-03 的精确取帧、验图、登记、预览链接和 FRAME-04 的提交/查单/结算链路保持通过。

## 验收覆盖

- **CY-007/08 续签与终态失败。** 派发前授权过期进入 `authorization_blocked`（`AUTHORIZATION_EXPIRED`），不产生平台执行；过期或篡改授权请求分别返回 409 `SOURCE_AUTHORIZATION_INVALID` 与 400 `INVALID_INPUT`；权限仍有效时 `POST /authorization` 更新同一任务、同一 intentKey 的授权并记录 `task.authorization_renewed`（`sameIntentKey=true`），恢复派发后同键仅一个执行且执行号一致；终态后更新授权返回 409 `TASK_ALREADY_TERMINAL` 且不改有效期。执行中原单授权续签先查原执行，只更新该执行 `transfer.writeGrant`/`readGrants` 到期时间，执行数与 executionId 不变并最终成功。已登记结果预览过期仅刷新签名链接，图片版本、摘要、执行、登记与结算次数不变（既有预览链接回归通过）。注入终态失败 `GRANT_EXPIRED`（`retryable=false`）后显示 failed、输出为空、预留全部释放，重复对账不自动重跑、不新增派发事件；成员重试 403 `TASK_ACTION_FORBIDDEN`，过期授权重试 409，仅原任务发起人可手动重试；合法重试创建新意图与新任务并保留旧失败单的 status、error、executionId、terminalAt 与旧事件，旧单记录 `frame.manual_retry_requested`（关联新单与旧单，`oldOutputPreserved=false`）；源引用移除后重试 409 且不新增执行。浏览器验证失败单显示不自动重试与手动重试按钮，重试后新单成功且历史保留旧失败单（截图 01、02）；授权临期页面自动发起续签并提示“已自动续签原任务授权至”（截图 03）。
- **CY-007/10 取消与结算。** 派发前本地取消：状态 cancelled、`cancelState=completed`、错误 `CANCELLED_BEFORE_DISPATCH`，平台执行数不变、预留全部 released、账本零 settle/release，事件含 `task.cancel_requested`（before_dispatch）、`task.cancelled`（before_dispatch）与清理清单；重复对账与取消不产生副作用并记录 `task.cancel_ignored`（terminal）。受理不明时保留取消意图并先查原键，权威 204 表示未受理且已取消时不再同键补交（`autoResubmit=false`），无新增执行，取消后释放预留且零扣费。平台已受理取消时显示 accepted/取消中、预留保持 reserved、记录 `task.cancel_accepted`；平台确认执行 cancelled 后对账为 cancelled/completed、预留全部 released、账本零 settle/release、记录 `task.terminal`（cancelled）与 `task.budget_released`，重复取消被忽略。成功优先竞态：取消已受理后平台完成成功，对账保持 succeeded、`cancelState=superseded`、输出登记、两条预留 settled、账本两条 settle 且零 release、事件含 `task.cancel_superseded` 与 `frame.output_registered`。终态矛盾（执行 cancelled 且事件同时出现 succeeded/failed）冻结为 `awaiting_verification` + `TERMINAL_CONFLICT`（`retryable=false`、`frozen=true`、`settlement=disputed`），输出为空、预留保持 reserved、无验图/登记/释放/结算事件，重复对账与取消保持冻结并记录 `task.cancel_ignored`（terminal_conflict）。迟到成功事件（两次重复）与无引用临时对象注入后任务仍为 cancelled/completed、不覆盖输出、不新增结算；清理清单记录两版 revision，将迟到临时对象标为 `late_output`/`isolate_and_cleanup` 且 `cleanupEligible=true`，原视频、已登记输出、持有对象保留（含 `historical_registered` 等原因），`mode=manifest_only`、`platformDeleteSupported=false`、`deleted=[]`，模拟器对象仍存在。浏览器验证取消中、取消已确认与预留释放、成功优先覆盖、终态冲突冻结（截图 04～07）。
- **CY-007/09 隔离与撤权。** 测试身份覆盖创建、列表、单号/业务键查询、对账、续签、重试、取消、事件列表/SSE、预览签发/刷新/撤销/读图：未认证全部 401 `SESSION_REQUIRED`；跨租户、跨工作台、跨项目、缺失项目/工作台与伪造请求头均 403，返回码分别为 `WORKBENCH_FORBIDDEN`/`PROJECT_FORBIDDEN`，错误文本不泄露工作区、项目、命名空间、对象或 jobId，且任务/事件/用量快照与平台执行数无变化；伪造 body 归属字段返回 400 `INVALID_INPUT`。合法 member 可查单、对账、签发与读取预览，但重试 403 `TASK_ACTION_FORBIDDEN`；viewer 可读列表/单号/事件/预览，但取消、对账、续签、重试、撤销预览均 403 `ROLE_FORBIDDEN` 且无副作用。预览 token 绑定 jobId、工作区、项目、工作台、actorId、素材版本与输出对象版本，外部账号使用有效 token 与伪造 token 得到相同 403 文案且无 JPEG 字节，owner 正常读取摘要一致。移除成员与撤销 CY 权益后立即拒绝新签发、刷新、撤销、查单、读取事件、取消、续签与 SSE（403），不新增执行或事件；撤权前刚签发的旧链接仅在原 2 秒 TTL 窗口内可读 Range（206 image/jpeg）与整图（200，`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、sha256 与登记一致，5606 字节），窗口内读取记录脱敏 `frame.preview_residual_read`（不含 token）；实际等待到期后 GET、Range 与重复 GET 均 410 `PREVIEW_LINK_EXPIRED`，不含 JPEG 魔数，且平台对象请求数保持 6→6 不重新取图；成员被移除后重新登录仍无法签发。实测记录（本机系统时钟，测试配置 TTL=2 秒并实际等待）：成员移除记录 `issuedAt=2026-12-25T02:39:25.168Z`、`revokeAt=2026-12-25T02:39:25.171Z`、`lastReadableAt=2026-12-25T02:39:25.237Z`、`residualMs=66`、`lastReadableBeforeExpiryMs=1931`、到期检查 `2026-12-25T02:39:27.250Z`；撤销 CY 权益记录 `issuedAt=2026-12-25T02:39:27.835Z`、`revokeAt=2026-12-25T02:39:27.837Z`、`lastReadableAt=2026-12-25T02:39:27.877Z`、`residualMs=40`、`lastReadableBeforeExpiryMs=1958`、到期检查 `2026-12-25T02:39:29.915Z`；两组资产请求均 6→6。SSE 撤权即时停止：成员移除在 `revokeAt=2026-12-25T02:39:30.632Z` 后 129ms 关闭、撤销权益在 `2026-12-25T02:39:33.272Z` 后 118ms 关闭，均未发送 `event: end`，关闭后字节不再变化，后续登记事件未推送，重连均 403。浏览器验证 viewer 只读提示且无续签/取消/重试按钮（截图 08），成员被移除后重开显示无权访问页（截图 09）。
- **两端核对与证据标签。** 业务任务、事件、预算预留/结算、素材版本引用、实际帧时间（PTS 12498、保存 0.042s）、输出摘要与登记状态来自本机 API 与模拟平台；素材与对象存储、平台执行/登记/用量回执、预览签名与 Range/Cache 响应由本机模拟器提供，浏览器通过离线 Chromium 操作并拦截外联。真实 COS 签名 60 秒边界、真实计费、真实平台删除接口与跨机部署均未涉及，真实逐单对账留待 11。
- **副作用核对。** 所有拒绝矩阵前后任务、事件、用量快照一致；取消与失败路径零 settle、预留释放；成功优先路径恰好两次 settle（费用与时长）且零 release；撤权到期后不新增对象读取；迟到对象清理只记录清单与隔离分类，不删除仍被参考的对象。

## 首败与修复

1. Playwright 首次运行中，直接调用本机 API 的辅助函数误用不存在的 `services.projectId`，请求落到 `/frame-jobs/undefined/...` 并返回 403 `PROJECT_FORBIDDEN`；改为 `services.project.id` 后，owner 与 viewer 场景的 API 校验全部恢复通过。
2. 取消中界面断言误把 `data-cancel-state` 挂到 `studio-job-panel`；核对实际 DOM 后该属性由 `studio-job-status` 暴露，修正断言位置，未放宽状态与文案校验。
3. 平台已受理取消的终态测试曾断言 `task.cancelled`；实际终态走统一 `commitTerminalExecution`，记录 `task.cancel_accepted`、`task.terminal`（payload.status=cancelled）与 `task.budget_released`，本地派发前取消才写 `task.cancelled`；按真实契约区分并保留两处断言。
4. 成功优先场景的预留守卫辅助曾把 `settledAmount` 期待为空字符串而失败；改为仅在显式传入时校验已结算金额，保留状态必须为 settled 的核心断言，并分别验证浏览器预留行与账本两条 settle。
5. 架构重构后复跑目标 API，`frame-studio-http` 的“验图与执行异常”失败：`detectTerminalConflict` 把“查询执行时仍在 running、随后事件接口已出现 succeeded”的正常竞态误判为终态冲突。修正为仅在事件侧出现多个终态、或执行终态与事件终态不一致时冻结；重跑该文件 6/6，再跑目标套件 32/32 通过，取消终态冲突测试仍覆盖真实矛盾并冻结。
6. 首次 `pnpm architecture --fitness` 报告 21 项新增可维护性债务，主要为预览令牌/签发/读取参数与长度、流与模拟器复杂度、Web 详情组件行数与生命周期函数复杂度、取消/续签测试支持文件超行数；随后仍有 1 项 `recordPreviewLinkIssued` 六参数提醒。分别拆分预览令牌字段校验、预览链接签发参数对象、流事件写入、平台续签/取消辅助、测试支持辅助文件与 Web 状态子组件，并把签发记录参数合并为对象后，`newDebt=0`、可维护性提醒 0。
7. `pnpm verify` 首次运行在 Knip 失败，列出本票新增模块中的 9 处未使用导出（含内部解析/审计辅助、清理策略再导出、未使用守卫函数与访问类型再导出）。将内部函数去导出、删除无调用函数与冗余再导出后，本票新增未使用导出清零；剩余 Knip 条目均为本票修改前既有符号或未改动文件，未改动基线。
8. `pnpm check` 曾因新测试支持文件格式化与 Web 模型夹具缺 `cancelRequested`/`cancelState` 字段失败；补齐夹具字段并运行 `pnpm fix` 后，类型检查、Oxlint 与 Oxfmt 全部通过。

## 截图

![终态 GRANT_EXPIRED 失败、预留释放与手动重试入口](frame-05/01-grant-expired-failed-manual-retry.png)

![本人手动重试生成新单并保留旧失败单与历史证据](frame-05/02-manual-retry-new-job-old-evidence.png)

![权限有效时自动续签原任务并沿用同业务号](frame-05/03-auto-renew-same-job.png)

![平台已受理取消：取消中、预留保持占用](frame-05/04-cancel-accepted-waiting-confirmation.png)

![取消已确认：预留全部释放、零扣费与事件链](frame-05/05-cancel-confirmed-reservations-released.png)

![成功优先：取消已覆盖、输出登记与两次结算](frame-05/06-success-first-cancel-superseded.png)

![终态冲突冻结发布与结算并保留核对记录](frame-05/07-terminal-conflict-frozen.png)

![viewer 只读可看单但无续签、取消与重试操作](frame-05/08-viewer-readonly-no-lifecycle-actions.png)

![成员被移除后重开 Studio 显示无权访问](frame-05/09-removed-member-denied.png)

## 缺口与边界

- 按任务要求仅保留本地工作树改动，不提交、不推送、不部署、不创建 PR 或合并；未写入 `references/`，未导入中台源码或复制中台规则。
- **模拟与未知。** 平台执行、输出登记、素材持有、预览签名与 Range/Cache 行为由本机模拟器和临时 PostgreSQL 提供；未连接真实 COS、真实 FFmpeg 媒体服务、真实计费或生产数据库，真实逐单对账与平台尝试次数未知，留待 11。
- **撤权时限边界。** 本票用本机系统时钟、测试 TTL=2 秒与实际等待验证撤权后原窗口剩余可读、到期 410 且不再请求对象，未模拟独立时钟；真实 COS 的 60 秒签名边界仍由 11 独立核验，缺少该真实证据不得放行跨机验收。
- **迟到对象清理。** 当前平台模拟器没有对象删除接口，清理仅记录 `manifest_only` 清单与隔离/保留分类，不执行物理删除；真实删除能力与保留策略后续接入。
- **全仓门禁。** `pnpm check`、定向 API/Web/数据库、Web 构建、离线 Chromium 浏览器验收与 `architecture --fitness` 均通过；新增迁移为空，不适用迁移门禁。`pnpm verify` 在全仓既有 Knip 未使用导出债务处中止（撤除本票新增导出后 `pnpm knip` 仍列出范围外既有条目），本票未新增该项债务，统一全仓收口时再处理既有基线。
