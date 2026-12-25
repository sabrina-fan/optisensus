版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-frame-2`、分支 `work/qa-frame-2`（基于 `b8b1b8f3`，本票本地提交见交付汇总）；MP-003 契约 `0.2.0`、v3 探测契约 `0.3.0`。实测环境：macOS Darwin 27.0.0 arm64、Node `v26.14.0`、pnpm `11.21.0`、Playwright `1.66.1` 离线 Chromium、本机临时 `postgres:17-alpine`、本机 ffmpeg/ffprobe。真实远端中台 `https://airesp.tongchongpet.cn/platform-api` 就绪（`/health` 200）；`/version` 返回 `service=platform-api`、`version=0.1.0`、`commit=ff502db5c94e396c38977f3d84125617dc2ee9a1`、`releaseId=ff502db5c94e`、`dirty=false`、`builtAt=2026-12-25T15:25:23.136Z`。存储边界为远端 platform-api 本地 COS 文件系统模拟目录 `/data/tc-ai/platform-api/storage`（**不是真实 COS**）。服务身份材料仅从本机私有位置读入内存，用已有服务身份私钥签发短时测试 JWT（`clientId=optisensus-business-api`、`keyId=optisensus-20261225`、`environment=test`），未输出、记录或提交任何密钥、私钥、JWT、签名 URL；未修改远端 `/data/tc-ai` 配置、Nginx、现有中台或 SCRM 服务，未修改或运行 `references/`，未修改 `tc-agent-runtime`。业务 API/Web 由测试支撑启动，浏览器拦截全部非本机 Web 请求（官方 macOS 运行 `externalRequests=0`、授权令牌泄露检查通过）；Windows 为 SSH Host `sunlan` 的 win32 无头 Chromium 客户端（Node `v26.14.0`），业务服务、临时数据库与远端存储模拟目录均在 macOS/远端，Windows 仅验证浏览器客户端。所有素材、账号、Workspace、项目与命名空间均为合成/唯一测试值。

复跑　官方远端主验：`QA_FRAME_PREVIEW_TTL_SECONDS=60 QA_FRAME_EXPECTED_PLATFORM_VERSION=0.1.0 QA_FRAME_REMOTE_HOLD_MS=240000 QA_FRAME_REMOTE_STATE=/tmp/qa-frame-remote-official-state.json QA_FRAME_REMOTE_RELEASE=/tmp/qa-frame-remote-official-state.json.release pnpm -C apps/web exec playwright test -c playwright.config.mts test/qa-frame-remote.spec.mts --reporter=list`（1 passed，1.7m；输出官方对账/截图及 Windows 状态，Windows 复验完成后释放持有）；重构测试支撑后的最终代码冒烟：同命令去掉 hold/state 并设 `QA_FRAME_PREVIEW_TTL_SECONDS=2`（1 passed，20.6s；冒烟后已恢复官方证据文件）；`node apps/web/test/support/qa-frame-remote-joint.mts`（38/38，含读授权过期等待约 28.5s）；`node apps/web/test/support/qa-frame-remote-41.mts`（summary 见下）；`node apps/web/test/support/qa-frame-remote-business-cancel.mts`；既有内存桩网页回归 `pnpm -C apps/web exec playwright test -c playwright.config.mts test/qa-frame-reopen.spec.mts --reporter=list`（1 passed，14.1s；跑后已 `git restore` 旧证据文件）；API 定向 `node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/frame-studio-policy.test.mts apps/api/test/frame-studio-http.test.mts apps/api/test/frame-studio-access-http.test.mts apps/api/test/frame-studio-lifecycle-http.test.mts apps/api/test/frame-jobs-submit-http.test.mts apps/api/test/frame-jobs-recovery-http.test.mts apps/api/test/frame-jobs-events-http.test.mts apps/api/test/frame-jobs-settlement-http.test.mts apps/api/test/tasks-history-http.test.mts apps/api/test/tasks-policy-http.test.mts apps/api/test/observability-http.test.mts`（40 项通过，退出 0）；Web 模型测试 9 个文件（52 项通过，退出 0）；`pnpm check`（工作区检查通过，JS/TS 3373、Python 10、TS 7.0.2）；`pnpm --filter @optisensus/api build`（退出 0）；`pnpm migration:gate CY-007`（退出 0，migration 测试 4/4，原版 16 条样例通过，新版一致 3/78、待定 4）；`pnpm architecture --fitness`（见下）；`git diff --check`（退出 0）。未运行全量 `pnpm verify`（本次按最小收口提交，不扩展环境同步/全量构建范围）。

结果　本轮完成了现有授权边界内的真实远端本地 COS 模拟跨机验收与证据收口，但 **`QA-FRAME` 保持 `in-progress`，不勾选 CY-007/11 验收项**：macOS 真实业务 Web/API + 远端 platform-api 的旋转/非零起点/重开/错摘要/60 秒预览过期与刷新复用/撤权流程通过（1 passed 1.7m）；Windows win32 Chromium 复核 6 项通过（`ok=true`、`blocked=[]`）；41 点逐项核对 39 个可表示点执行 38 成功、38 个请求帧匹配、38 个 JPEG 下载摘要/格式/尺寸核对通过，2 个非整数 tick 点未提交，1 个末点无法确认点返回 `POINT_UNDECIDABLE`；SH-002/003 与 MP-001～004 联合验证 38/38 通过；业务取消单取消、释放与清理清单通过；错摘要失败单业务不登记、不产图、2 条预留 released 且 settledAmount=0、无结算事件。**关键未闭合项：** 真实远端版本 `0.1.0/ff502db5c94e` 成功执行的 `GET /v2/usage/{usageId}/detail` 返回 `state="settled", quantity=1, receipts=[], totals[].measured=null`，媒体 worker 未产生实测用量回执；业务按策略标记 `task.budget_review_required`（`measured_usage_missing:compute_ms`），两条成功单预留保持 `reserved`、`settledAmount=0`、无 `task.budget_settled`，因此“成功单实际用量与结算”未完成验收，不能虚报。另保留 41 点差异（CFR24 精确边界 1/24 新系统取帧 1 / 原版浏览器回读取帧 0；VFR-offset 0.709 末点无法确认严格拒绝）、2 个非精确 tick 未提交、真实 COS/盘满/迟到对象注入/Windows 服务托管等边界；详见文末缺口。最终代码重构后的冒烟与 41/联合/取消远端复跑通过。

## 远端中台版本与边界（2026-12-25）

- `/health` 200，`/version` 为 `version=0.1.0`、`releaseId=ff502db5c94e`、`commit=ff502db5c94e396c38977f3d84125617dc2ee9a1`、`dirty=false`、`builtAt=2026-12-25T15:25:23.136Z`。
- 业务经本地转发代理（默认不改包，仅错摘要场景篡改 `GET /v2/executions/{id}` 的 `output.sha256` 为 64 个 0）访问远端；浏览器只访问本机 Web。
- 真实远端存储授权/写回/持有/清理接口与本地 COS 模拟目录一致：写授权 PUT 返回 `writeId`，输出以 `writeId` 经 `POST /v1/storage/write-grants/{writeId}/complete` 转为 `av_...` 不可变版本；读授权为短时签名 URL，仅在内存使用，不落证据；所有证据中签名 URL 已脱敏/不记录。
- 未改远端配置/Nginx/现有服务；清理只删除本次唯一测试命名空间对象，其他会话目录保留（见清理核对）。

## macOS 官方远端网页实测（namespace `ns_d7ef3f0e95004fbcb8c7d87c304c10ed`）

- **旋转 90° 成功单 `tsk_4a90c5b5-8703-4981-8080-2016b1e92543`**（trace `f50616dd-80df-469a-90e3-969da6fb2afd`，执行 `run_d5946aec-4dd4-49cc-b4c5-5987f9df4d03`，usage `usage_45b71c4a-d348-47f3-af5d-3120d3ceb109`）：来源 `av_8ac2b04b-c981-4add-ab99-adc2dee76977`（`rotated-90.mp4`，sha256 `d7ac7dc4…a6a1`，75507B；真实 v3 probe 展示尺寸 1080×1920、编码 1920×1080、旋转 90°、首 PTS 0）；请求点 12498/300000（frame 0 `[0,12500)`，业务保存 0.042 秒），输出 JPEG 720×1280、实际 PTS 0/300000、sha256 `3f5743f2…f07d9`、5606B，平台输出对象版本 `av_309e8d1c-6f6e-431b-84a3-59fa002d40f1`（真实 `writeId` 写回完成）；附件标记 `[cy-frame seq=1 seconds=0.042 version=av_8ac2b04b-c981-4add-ab99-adc2dee76977]`、`0.04s · rotated-90.mp4`、附件 sha256 `7f55c685…aa37`/6162B；输出资产版本/引用/持有登记 `registered=true`，事件含 `frame.output_verified`、`frame.output_registered`。**预算状态：`task.budget_review_required`（`reason=measured_usage_missing:compute_ms`），2 条预留仍 `reserved`、`settledAmount=0`，无 `task.budget_settled`（见缺口）。**
- **非零首 PTS 225000 成功单 `tsk_87a97503-a8b4-44db-a7b5-ccee19c68a6a`**（trace `9ee88b16-d0af-4e7c-ae32-41ad725fe45a`，执行 `run_b0214bba-9861-4216-ba58-2669e8222f41`，usage `usage_43b3be08-b818-4620-9695-59a135dd858a`）：来源 `av_924a841e-6e41-4531-b7df-a616070420ae`（输出视频/已有输出角色，`nonzero-start.mp4`，sha256 `7147486f…8b4a`，75547B；展示尺寸 1920×1080、首 PTS 225000）；默认 0 秒被 `所选时刻早于首帧`/`POINT_OUT_OF_FRAME` 拒绝；0.79167 秒命中 frame 1 `[237500,250000)`，请求 PTS 237501/300000、业务提交平台选帧 PTS 1501（减 firstPts 225000 的零点适配，见修复），实际 PTS 237500/300000、保存 0.792 秒；输出 JPEG 1280×720、sha256 `03900556…90f7`、5605B、平台输出版本 `av_f6104155-e5bd-49ae-8cec-ebb8e0e2aceb`；附件标记/摘要与旋转单互不覆盖。**预算状态同样为 `task.budget_review_required`、预留仍 `reserved`、结算 0。** 账户合计 `limit=20000000, reserved=2600, settled=0, reversed=0, available=19997400`（accounts 2、reservations 6、ledgerEntries 8）。
- **错摘要失败单 `tsk_27856d45-e92b-4949-8238-e2ed3a99da7b`**（trace `66006f72-572b-4b31-ba83-57e542d73f52`，执行 `run_981fdfcf-8854-462d-a3c9-1e4df16b1a76`，usage `usage_8ae5f61a-e074-4a0e-bb13-93236dd09f67`）：执行 0.750 秒请求失败 `DIGEST_MISMATCH`（`retryable=false`），`output=null`，`registration=not_executed`、`settlement=released`，事件 `frame.output_rejected`、`task.terminal`、`task.budget_released`（2 条预留 `released`、`settledAmount=0`、releaseReason `execution_failed`），无登记/结算事件；页面预览签发按钮禁用。平台真实输出为 JPEG 1280×720（sha256 `4410f24e…7fb0`），业务因 GET 响应摘要被本地代理改为全 0 而拒绝登记与结算；平台 usage 状态 `settled/quantity=1/receipts=[]`，业务未新增扣费。
- **重开核对**：`page.reload()` 后刷新历史，旋转/非零两单保留 jobId、来源版本、文件名、请求 PTS 与附件数量（各 1）；重开历史显示对应版本/标记/预热预览，像素颜色实际验证（旋转红 720×1280、非零绿 1280×720），期间用量 `usagesOf` 前后一致、平台执行 `submitted/dispatched/verified` 均为 1 且 executionId 不变（不重执行）；已有素材版本切换核对旋转 1080×1920/首 PTS 0、非零 1920×1080/首 PTS 225000；浏览器 `externalRequests=0`、无授权令牌泄露。截图：`remote-mac-01-rotated-ready.png`、`remote-mac-02-rotated-job.png`、`remote-mac-03-nonzero-default-zero-rejected.png`、`remote-mac-04-nonzero-boundary.png`、`remote-mac-05-nonzero-job.png`、`remote-mac-06-reopen-rotated-history.png`、`remote-mac-07-reopen-nonzero-history.png`、`remote-mac-08-wrong-digest-failed.png`。
- **预览旧链接 60 秒实测**（`reconciliation-remote.json.previewExpiry`）：签发 `issuedAt=2026-12-25T18:54:19.212Z`，`expiresAt=18:55:19.212Z`、`ttlSeconds=60`、`reexecuted=false`；过期前 GET 200、Range 206、5606B、sha256 `3f5743f2…f07d9`；实际等待至 `18:55:19.699Z` 后 GET 与 Range 均 410 `PREVIEW_LINK_EXPIRED`；`preview-links/refresh` 于 `18:55:19.432Z` 复用同输出，新链接 GET 200/Range 206 同摘要、`reexecuted=false`，执行提交/派发/验图计数 `1→1` 且 executionId 不变；撤权 `revokedAt=18:55:43.469Z`，撤权前 live 200，撤权后旧链接 GET/Range 410 `PREVIEW_LINK_REVOKED`、refresh 与再次签发均 410 `PREVIEW_LINK_REVOKED`。截图与完整脱敏对账见 `remote-mac-flow.json`、`reconciliation-remote.json`。

## Windows 客户端实测

- 通过 SSH Host `sunlan` 以既有测试身份（未读取/输出密钥）运行 win32 无头 Chromium；业务 URL 为 `http://127.0.0.1:49702`（Windows 临时 `portproxy` 49702→Mac Tailscale `100.115.9.71:49977`，与公开 Web 同源；测试结束已删除规则），拦截非本机 Web 请求 `blocked=[]`。
- `windows-remote.json`：`os=win32`、`node=v26.14.0`、`ok=true`、`finishedAt=2026-12-25T18:55:33.841Z`；6 项检查 `windows-login`、`windows-history-rows`（3 单旋转/非零/失败）、`windows-rotated-history-preview`（720×1280/实际 PTS 0/标记/红像素）、`windows-nonzero-history-preview`（1280×720/保存 0.792/实际 PTS 237500/标记/绿像素）、`windows-failed-history`（DIGEST_MISMATCH、预留释放、预览禁用）、`windows-source-versions`（旋转 probe 1080×1920/展示 1080×1920/截图 720×1280，非零首 PTS 225000/展示 1920×1080）均通过；5 张截图 `remote-windows-01-history.png` 至 `remote-windows-05-source-versions.png` 已回传。Windows 仅客户端验证，服务/临时数据库托管 macOS。

## 41 个原版组件点逐项核对（`remote-41-points.json`，namespace `ns_qa_frame_41_1798225951008`，scopeHash `846e75b33610e524de5374c0b8b3514e`）

- **样片真实远端 v3 探测**：CFR24 `av_de9c5a83-5040-4dcf-a4ba-5ab25cc9319c`（640×360、1/12000、24/1、首 PTS 0、endConfirmed=true）；CFR25 `av_a56e6bba-e611-431b-8156-8ab48c16d1b7`（1920×1080、1/12000、25/1、首 PTS 0、true）；CFR30 `av_274a9b8b-cbff-4172-977d-0de7076257da`（480×270、1/12000、30/1、首 PTS 0、true）；VFR `av_7a27c58d-3f1c-4ea6-99fd-fb5f832af685`（640×360、1/12000、2000/123、首 PTS 0、**endConfirmed=false / duration_mismatch**）；VFR-offset `av_d6790a8a-62f3-4cdc-8449-82b0ce3386ad`（展示 1080×1920、编码 1920×1080、旋转 270°、1/1000、400/21、首 PTS 500、**endConfirmed=false / duration_mismatch**）；VFR-turn `av_a9d7050f-7463-4eff-91d9-71e0911ef438`（展示 1080×1920、旋转 270°、1/1000、400/21、首 PTS 0、endConfirmed=true）。6 个样片上传摘要均与基线 `FRAME_PROBE_FIXTURES.sourceProbe.inputSha256` 一致。
- **汇总**：`total=41, executed=39, succeeded=38, requestFrameMatched=38, requestFrameMismatched=1, originalActualFrameMatched=37, notRepresentable=2`；38 个成功输出均完成远端写回 `complete`、重新签发读授权下载，下载校验 `format=jpeg`、尺寸等于平台输出、sha256 与平台输出一致（`sha256Ok=true`）。
- **核对表**（请求秒使用基线精确分数，平台选帧 PTS 业务按真实 worker 语义减 `probe.firstPts`；原版列为 `frame-observations.csv` 原始观测）：

| 序号 | 样片 | 请求秒 | 原版请求帧 / 回读→帧 | 原版实截图帧（保存） | 新系统请求 PTS（选帧） | 新系统实际 PTS / 派生帧 | 请求帧匹配 | JPEG 下载核对 | 结论与差异 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | CFR24 | 0.001 | 帧0 / — | 帧0（保存0.001s） | 12 | 0 / 帧0 | 是 | JPEG 640×360，12610B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 2 | CFR24 | 0.5 | 帧12 / — | 帧12（保存0.5s） | 6000 | 6000 / 帧12 | 是 | JPEG 640×360，14534B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 3 | CFR24 | 0.75 | 帧18 / — | 帧18（保存0.75s） | 9000 | 9000 / 帧18 | 是 | JPEG 640×360，13828B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 4 | CFR25 | 0.75 | 帧18 / — | 帧18（保存0.75s） | 9000 | 8640 / 帧18 | 是 | JPEG 1280×720，36312B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 5 | CFR25 | 0.759 | 帧18 / — | 帧18（保存0.759s） | 9108 | 8640 / 帧18 | 是 | JPEG 1280×720，36312B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 6 | CFR25 | 0.76 | 帧19 / — | 帧19（保存0.76s） | 9120 | 9120 / 帧19 | 是 | JPEG 1280×720，37062B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 7 | CFR25 | 0.761 | 帧19 / — | 帧19（保存0.761s） | 9132 | 9120 / 帧19 | 是 | JPEG 1280×720，37062B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 8 | CFR30 | 0.001 | 帧0 / — | 帧0（保存0.001s） | 12 | 0 / 帧0 | 是 | JPEG 480×270，7825B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 9 | CFR30 | 0.5 | 帧15 / — | 帧15（保存0.5s） | 6000 | 6000 / 帧15 | 是 | JPEG 480×270，9664B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 10 | CFR30 | 0.75 | 帧22 / — | 帧22（保存0.75s） | 9000 | 8800 / 帧22 | 是 | JPEG 480×270，9143B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 11 | VFR | 0 | 帧0 / — | 帧0（保存0s） | 0 | 0 / 帧0 | 是 | JPEG 640×360，12622B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 12 | VFR | 0.039 | 帧0 / — | 帧0（保存0.039s） | 468 | 0 / 帧0 | 是 | JPEG 640×360，12622B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 13 | VFR | 0.04 | 帧1 / — | 帧1（保存0.04s） | 480 | 480 / 帧1 | 是 | JPEG 640×360，12873B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 14 | VFR | 0.119 | 帧1 / — | 帧1（保存0.119s） | 1428 | 480 / 帧1 | 是 | JPEG 640×360，12873B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 15 | VFR | 0.12 | 帧2 / — | 帧2（保存0.12s） | 1440 | 1440 / 帧2 | 是 | JPEG 640×360，13031B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 16 | VFR | 0.208 | 帧2 / — | 帧2（保存0.208s） | 2496 | 1440 / 帧2 | 是 | JPEG 640×360，13031B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 17 | VFR | 0.209 | 帧3 / — | 帧3（保存0.209s） | 2508 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 18 | VFR | 0.21 | 帧3 / — | 帧3（保存0.21s） | 2520 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 19 | VFR | 0.282 | 帧3 / — | 帧3（保存0.282s） | 3384 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 20 | VFR | 0.283 | 帧4 / — | 帧4（保存0.283s） | 3396 | 3396 / 帧4 | 是 | JPEG 640×360，13277B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 21 | VFR | 0.368 | 帧4 / — | 帧4（保存0.368s） | 4416 | 3396 / 帧4 | 是 | JPEG 640×360，13277B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 22 | CFR24 | 0.041 | 帧0 / 0.041→帧0 | 帧0（保存0.041s/帧0） | 492 | 0 / 帧0 | 是 | JPEG 640×360，12610B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 23 | CFR24 | 0.04166 | 帧0 / 0.04166→帧0 | 帧0（保存0.042s/帧1） | — | — | — | — | 非整数 tick，无法精确表示，未提交（TIME_NOT_REPRESENTABLE） |
| 24 | CFR24 | 0.041666666666666664 | 帧1 / 0.041666→帧0 | 帧0（保存0.042s/帧1） | 500 | 500 / 帧1 | 是 | JPEG 640×360，12874B，摘要通过 | 差异：新系统按精确边界取请求帧1；原版浏览器回读0.041666取帧0（实截图帧0） |
| 25 | CFR24 | 0.04167 | 帧1 / 0.04167→帧1 | 帧1（保存0.042s/帧1） | — | — | — | — | 非整数 tick，无法精确表示，未提交（TIME_NOT_REPRESENTABLE） |
| 26 | CFR24 | 0.042 | 帧1 / 0.042→帧1 | 帧1（保存0.042s/帧1） | 504 | 500 / 帧1 | 是 | JPEG 640×360，12874B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 27 | CFR25 | 0.039 | 帧0 / 0.039→帧0 | 帧0（保存0.039s/帧0） | 468 | 0 / 帧0 | 是 | JPEG 1280×720，33689B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 28 | CFR25 | 0.04 | 帧1 / 0.04→帧1 | 帧1（保存0.04s/帧1） | 480 | 480 / 帧1 | 是 | JPEG 1280×720，34316B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 29 | CFR25 | 0 | 帧0 / 0→帧0 | 帧0（保存0s/帧0） | 0 | 0 / 帧0 | 是 | JPEG 1280×720，33689B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 30 | CFR25 | 1.999 | 帧49 / 1.999→帧49 | 帧49（保存1.999s/帧49） | 23988 | 23520 / 帧49 | 是 | JPEG 1280×720，37471B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 31 | VFR-offset | 0.619 | 帧1 / 0.619→帧1 | 帧1（保存0.619s/帧1） | 619（平台选帧119） | 540 / 帧1 | 是 | JPEG 720×1280，35359B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 32 | VFR-offset | 0.62 | 帧2 / 0.62→帧2 | 帧2（保存0.62s/帧2） | 620（平台选帧120） | 620 / 帧2 | 是 | JPEG 720×1280，35741B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 33 | VFR-offset | 0.709 | 帧3 / 0.65→帧3 | 帧3（保存0.65s/帧3） | 709（平台选帧209） | 未出图 | 否 | — | 失败 POINT_UNDECIDABLE：末点无法确认，严格拒绝猜帧；原版回读0.65s/帧3实截帧3 |
| 34 | VFR-turn | 0.039 | 帧0 / 0.039→帧0 | 帧0（保存0.039s/帧0） | 39 | 0 / 帧0 | 是 | JPEG 720×1280，34546B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 35 | VFR-turn | 0.04 | 帧1 / 0.04→帧1 | 帧1（保存0.04s/帧1） | 40 | 40 / 帧1 | 是 | JPEG 720×1280，35359B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 36 | VFR-turn | 0.119 | 帧1 / 0.119→帧1 | 帧1（保存0.119s/帧1） | 119 | 40 / 帧1 | 是 | JPEG 720×1280，35359B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 37 | VFR-turn | 0.12 | 帧2 / 0.12→帧2 | 帧2（保存0.12s/帧2） | 120 | 120 / 帧2 | 是 | JPEG 720×1280，35741B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 38 | VFR-turn | 0.149 | 帧2 / 0.149→帧2 | 帧2（保存0.149s/帧2） | 149 | 120 / 帧2 | 是 | JPEG 720×1280，35741B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 39 | VFR-turn | 0.15 | 帧3 / 0.15→帧3 | 帧3（保存0.15s/帧3） | 150 | 150 / 帧3 | 是 | JPEG 720×1280，36624B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 40 | VFR-turn | 0.209 | 帧3 / 0.209→帧3 | 帧3（保存0.209s/帧3） | 209 | 150 / 帧3 | 是 | JPEG 720×1280，36624B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 41 | VFR-turn | 0 | 帧0 / 0→帧0 | 帧0（保存0s/帧0） | 0 | 0 / 帧0 | 是 | JPEG 720×1280，34546B，摘要通过 | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |

- **差异说明**：序号 23（CFR24 1/24 精确边界）新系统取帧 1（请求 PTS 500、实际 500，匹配原版请求帧列 1），原版浏览器回读 0.041666 后实截图帧 0；按精确边界保留新系统行为并记录差异。序号 32（VFR-offset 0.709）平台 probe `endConfirmed=false`，worker 返回 `POINT_UNDECIDABLE`，业务未出图（原版实截图帧 3、回读 0.65/保存 0.65）；不猜帧。序号 23/24 前面的 0.04166、0.04167 在 1/12000 时基非整数 tick（2083/50000、4167/100000 换算均非整数），按“无法精确表示”记录未提交。VFR 归档样片 `endConfirmed=false/duration_mismatch` 与 VFR-turn `true` 均如实保留。

## SH-002/003 与 MP-001～004 联合验证（`remote-joint.json`，namespace `ns_qa_frame_joint_1798225799913`，scopeHash `386f19da7d82d8e6a9c50610f74459f3`）

- 38 项检查全部通过（38/38，0 失败）：MP-001 匿名/坏 token/过期/错钥/错 aud/缺 required scope 均 401（或 403 兼容）、跨 namespace 资产拒绝 403/404、header 身份不匹配 403；MP-002 版本读取、读授权 201、完整读摘要 200、Range 206/416、篡改签名 401/403、写授权篡改/错误 content-type 415/超限 413/正确 PUT/错摘要 complete 422 `ASSET_DIGEST_MISMATCH`、持有获取/跨 namespace 拒绝 403/释放、cleanup 非管理员 403 与管理员 scope 200、读授权过期约 28.5 秒后 401/403；MP-003 帧提交成功（202/200）、实际 PTS 500、同键重放同 executionId、改参 409 `IDEMPOTENCY_CONFLICT`、输出超限 100B 失败 `OUTPUT_EXCEEDS_MAX_BYTES` 不产出、源摘要错误失败/拒绝、损坏片 probe 422 `MEDIA_CORRUPT`；MP-004 lookup by key 200、事件 3 条且 attemptId 唯一、usage detail 200、输出 complete 后版本、持有/释放、取消 202 最终 cancelled/progress 0 无输出、续签 200 最终 succeeded。检查明细与 `sections` 均脱敏保存（`expiringReadGrant` 已移除签名 URL）。
- 说明：真实远端成功执行 `GET /v2/usage/{id}/detail` 在本联合验证中仅检查 HTTP 200 与结构；测得 `receipts=[]`、`measured=null`，与主验成功单预算复核缺口一致，未将“状态 200”写成“已提供实测用量凭证”。

## 业务 API 取消、释放与清理（`remote-cancel.json`，namespace `ns_d2d150594fb44586a7e1b2a5541dac7d`，scopeHash `6d90c7a92df7515aee07b6bd9c5c7793`）

- 通过 Web BFF 路径创建分片上传并直接业务 API complete 上传 `CFR24.mp4` 合成样片（`av_861873a1-1c5c-4253-ba9f-4314bcaecd2e`，126117B，uploadId `upl_7d45bc7d-68c7-4e31-b0ea-b9ef6dd454ec`），创建任务 `tsk_a58cf56e-a232-4fbb-b827-8a09e499519d`（201，初始 `ready`）；立即 POST cancel（无 body）返回 200：`cancelled`、`cancelRequested=true`、`cancelState=completed`、`errorCode=CANCELLED_BEFORE_DISPATCH`、`output=null`。
- 事件：`task.created`、`task.budget_reserved`、`task.cancel_requested`、`task.cancelled`、`task.budget_released`、`frame.cleanup_recorded`；清理记录 `mode=manifest_only`、`platformDeleteSupported=false`、`delegate=platform_retention`、`retained=[source_original av_861873a1…]`、`eligible=[]`、`deleted=[]`、`isolated=[]`；`executionId=null`（未派发）。
- 用量前后：`limit=20000000, reserved=0, settled=0, reversed=0, available=20000000`；`counts` 从 reservations 0/ledgerEntries 0 增至 reservations 2/ledgerEntries 4（预留+释放各两笔）；详情视图 `reservations:[]`（释放后未在 job 视图返回记录，事件与账户余额为释放依据）。

## 缺陷首败、修复与复跑

- **真实缺陷 1：旋转展示尺寸双重交换。** 真实远端 probe 已返回展示方向 `width=1080,height=1920,codedWidth=1920,codedHeight=1080,rotation=90`（契约 v3 示例一致），业务 `displayOf` 与 `expectedScreenshotForProbe` 又按 rotation 交换一次，首败页面 `studio-probe-detail` 显示 1080×1920 而 `studio-display-meta` 显示 1920×1080/截图 1280×720。已修业务函数，并同步 stub probe 输出为展示尺寸、调整旋转断言与旧网页测试预期；`frame-studio-policy`/`frame-studio-http` 定向回归 13/13、远端主验复跑通过。
- **真实缺陷 2：非零首 PTS 提交偏移。** 非零样片（首 PTS 225000）以原始绝对 PTS 237501 提交首败远端返回 `POINT_OUT_OF_RANGE`；只读核对真实 worker `selectFrame` 以 `frame.pts - probe.firstPts` 比较。业务新增 `platformSelection`：时间戳策略提交前用 v3 probe 的 `firstPts` 归一化平台选帧点（`237501 - 225000 = 1501`），业务请求/映射/实际 PTS 仍保留原始绝对语义；离线模拟 worker 同步使用 `data.firstPts` 零点；复跑成功实际 PTS 237500。
- **Windows 支撑修复：** 首败释放时 `forwardServer.close()` 调用不存在的 `server.closeAllConnections` 抛 TypeError；改为保存 sockets 并逐个 `destroy` 后 `server.close`；Windows 登录首败因 `domcontentloaded` 水合未完成偶发无跳转，改 `networkidle` 后稳定通过；传输用 SSH + PowerShell base64（`scp` subsystem 不可用）。
- **测试支撑收口：** 移除 Web 支撑直接 Prisma 访问（数据所有权门禁首败）改为从平台 accepted 事件读取 traceId；拆分过长脚本/函数、修复 `no-base-to-string` 与参数/复杂度；41 点脚本修复精确分数解析、非整数 tick 判定、空保存帧解析和实际时间基准字段；联合验证证据移除签名 URL；最终 `pnpm check` 通过。
- **环境首败（非业务缺陷）：** 工作树缺 `.venv` 时架构门禁无法启动 `lint-imports`，链接本机已有 `.venv` 后通过；测试构建缺生成物/构建产物缺失时按需 `pnpm --filter @optisensus/api build`（已通过）。旧 Playwright 回归覆盖旧截图/对账文件后用 `git restore` 恢复，不混入本轮提交。

## 清理核对（`remote-cleanup.json`）

- **远端本地 COS 模拟目录**：清理前记录 `/data/tc-ai/platform-api/storage/{final,parts,writes}` 全量目录清单，仅删除本次测试唯一命名空间对应的 21 个 scopeHash 目录（probe、早期失败/调试 web 运行、官方主验、41 点各次运行、联合验证各次运行、业务取消各次运行、重构后各次复跑）；最终核对 `ourDirectoriesRemain=[]`、`ourObjectsRemoved=true`。
- **保留未动**：远端剩余 4 个非本票 scopeHash 目录 `8c37f524…`、`ca51faece…`、`cd1a60af…`（非本票创建且清理期间仍有写入）、`e518282f…`，均保留并在 `remote-cleanup.json` 记录；平台数据库执行元数据按中台留存未删除；未修改远端配置。
- **本地与 Windows**：无 qa-frame 临时 Postgres 容器残留；Windows `C:\Users\m1594\AppData\Local\Temp\qa-frame-windows` 已删除；`netsh interface portproxy show all` 为空；本次临时 `/tmp` 脚本/状态/日志已清理（官方证据保留在仓库证据目录）。

## 回归与门禁结果

- `pnpm --filter @optisensus/api build`：通过（退出 0）。
- `pnpm check`：通过（工作区 JS/TS 3373、Python 10、TS 7.0.2；Oxlint --type-aware、Oxfmt 格式、Ruff、ty、Import Linter、TS 全部通过）。
- `pnpm migration:gate CY-007`：通过（退出 0；migration 测试 4/4，原版 16 条样例，新版一致 3/78、待定 4）。
- `pnpm architecture --fitness`：退出 1，`newDebt=1`，唯一剩余项为**既有非本票文件** `tools/dev/release.test.mts:46` 的 `writeArtifacts` 复杂度 11（HEAD `7670b15d` 即存在，未修改该文件/基线）；本票新增 22 项已全部清零，可维护性提醒 1、新增重复率 6.24% 仍高于 3.50% 建议值（仅报告提醒）。
- `git diff --check`：通过（退出 0）。
- 未运行全量 `pnpm verify`（最小收口；原因见复跑）。

## 剩余缺口与边界（不记为通过）

1. **成功单真实用量回执/结算缺口**：远端 `0.1.0/ff502db5c94e` 成功帧执行 usage detail 无 receipts、measured 为空；业务按策略 `task.budget_review_required`，两成功单预留未结算（reserved 2600/settled 0），缺少 `task.budget_settled`。需中台媒体 worker/平台补充真实用量回执或产品确认缺实测策略；未改 `tc-agent-runtime`，不虚填。
2. **41 点差异与不可表示点**：2 点非整数 tick 未提交；VFR-offset 0.709 `POINT_UNDECIDABLE` 未出图；CFR24 1/24 新系统帧 1 / 原版浏览器回读帧 0；VFR/VFR-offset `endConfirmed=false`。详见上表与原 JSON。
3. **未在真实远端覆盖的场景**：盘满、确认取消后迟到对象注入、成功抢先与迟到写回、业务侧自动续签/丢回执重启（仅离线回归/接口级联合验证覆盖）；真实 COS 联调未验证（既定边界为远端本地 COS 文件系统模拟目录，非真实 COS）；Windows 仅 win32 Chromium 客户端，服务未在 Windows 托管；SH-002/003 全量素材中心及其他工作台专项不在本票范围。

---

## 上一轮（2026-12-25 早先轮次：`assets-platform-stub` 内存 HTTP 桩，历史保留）

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-frame`、分支 `work/qa-frame`（基于 `e0cd4f8a`，本票改动提交见交付记录）；核对的 MP-003 契约版本为 `0.2.0`（`apps/api/src/mp-003-contract.ts`）。实测环境：macOS Darwin 27.0.0 arm64、Node `v26.14.0`、pnpm `11.21.0`、本机 Docker 临时 `postgres:17-alpine`、本机 ffmpeg/ffprobe、Playwright 离线 Chromium；业务 Web 与 API 由 `startFrameStudioWebServices` 启动，平台/媒体服务为仓库内 `assets-platform-stub` **内存 HTTP 桩（不是真实 COS，也不是落盘文件系统模拟器）**，预览 TTL 配置为 2 秒、服务令牌 30 秒。Windows 侧通过 SSH Host `sunlan` 的既有测试身份（未读取/输出任何密钥）使用 win32 Chromium `161.0.8219.4` 访问同一批服务。全部数据为合成素材/临时数据库/本机模拟服务，浏览器拦截全部外网请求（`external=[]`），未使用真实 COS、生产凭据、付费任务或生产数据库；未修改、运行或复制 `references/`，未修改 `/Users/tongchong/Desktop/tc-agent-runtime`。

复跑　`pnpm -C apps/web exec playwright test -c playwright.config.mts test/qa-frame-reopen.spec.mts --reporter=list`（含持有等待与 Windows 复验的编排复跑）；`pnpm -C apps/web exec playwright test -c playwright.config.mts test/frame-studio.spec.mts test/frame-jobs.spec.mts test/frame-05.spec.mts --reporter=list`；`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/frame-studio-policy.test.mts apps/api/test/frame-studio-http.test.mts apps/api/test/frame-studio-access-http.test.mts apps/api/test/frame-studio-lifecycle-http.test.mts apps/api/test/frame-jobs-submit-http.test.mts apps/api/test/frame-jobs-recovery-http.test.mts apps/api/test/frame-jobs-events-http.test.mts apps/api/test/frame-jobs-settlement-http.test.mts`；`node tools/dev/node-test.mts apps/web/test/frame-jobs-model.test.mts apps/web/test/frame-jobs-route.test.mts apps/web/test/frame-studio-model.test.mts apps/web/test/frame-studio-lifecycle-model.test.mts apps/web/test/frame-player-math.test.mts apps/web/test/frame-player-position.test.mts apps/web/test/frame-player-preview.test.mts apps/web/test/frame-pixels.test.mts apps/web/test/frame-player-evidence.test.mts`；`pnpm migration:gate CY-007`；`pnpm check`；`pnpm architecture --fitness`；`git diff --check`。证据文件：`.scratch/delivery/evidence/qa-frame/reconciliation.json`、`.scratch/delivery/evidence/qa-frame/windows.json` 及同目录截图。

结果　本票改动方向的实际验证通过，但 `QA-FRAME` 仍需保持 `in-progress`（见文末缺口，不虚报）：`tools/migration/cases.json` 新增 5 条 `scope: "frame"` CY-007 样例，`tools/migration/targets/CY-007.mts` 适配 frame 映射/展示/附件校验，`pnpm migration:gate CY-007` 退出 0（文档检查通过、66 功能编号/12 后端能力/193 待办；类型检查通过；migration 测试 4/4 通过；原版 16 条样例回放通过；新版一致 3/78、待定 4），不再因缺少 frame scope 阻断。macOS 真实公开网页入口的 QA 取帧测试通过：1 passed（普通复跑 5.7s；含 Windows 复验的复跑 14.9s，总 22.6s）；Windows 复验 `windows.json` 为 `ok=true`、`platform=win32`、Chromium `161.0.8219.4`、`external=[]`，登录、历史列表 3 单、旋转图重开、非零起点重开、错摘要失败单重开、已有素材版本复核均通过。现有 frame 回归 Playwright 8/8 通过（1.0m）；API 定向测试 28/28 通过（退出 0）；Web 模型测试 52/52 通过（退出 0）；`pnpm check` 通过（JS/TS 3342、Python 10、TS 7.0.2）；`pnpm architecture --fitness` 退出 0、27/27、`newDebt=0`、可维护性提醒 0（仍输出既有出向依赖增长告警与新增重复率 3.93% 超过建议值 3.50%，不把依赖增长写成已收敛）；`git diff --check` 退出 0。

## 网页实测（macOS 主验收入口与 Windows 重开）

- **macOS 旋转素材与非零起点闭环。** 90° 旋转素材：探测 1920×1080、旋转 90°、首 PTS 0；展示 1080×1920、截图 720×1280；输入 0.04166 秒命中 frame 0、请求 PTS 12498/300000、实际 PTS 0/300000、保存 0.042 秒；页面显示当前素材版本，附图标签 `0.04s · rotated-90.mp4`、标记 `[cy-frame seq=1 seconds=0.042 version=av_1d23cb6c-66d7-410c-877c-3234f636ee08]`，输出 JPEG 720×1280、红色像素核对通过。非零首 PTS 225000 素材以“输出视频/已有输出”角色上传并核对当前版本：默认 0 秒被 `所选时刻早于首帧`/`POINT_OUT_OF_FRAME` 阻止；改为 0.79167 秒命中 frame 1、请求 PTS 237501、映射区间 `[237500, 250000)`、实际 PTS 237500/300000、保存 0.792 秒，输出 JPEG 1280×720、绿色像素核对通过；与旋转输出版本互不覆盖。界面截图：`01-rotated-ready.png`、`02-rotated-job.png`、`02-nonzero-default-zero-rejected.png`、`03-nonzero-boundary.png`、`04-nonzero-job.png`。
- **重开与历史。** `page.reload()` 后刷新历史，两条成功记录各自保留 jobId、版本、文件名、请求 PTS、附件数量；切到已有素材资产后重新选中旋转/非零起点版本均能核对原版本与探测信息；打开旋转历史核对版本/附件/JPEG 720×1280/标记，切到非零历史核对版本/实际 PTS 237500/标记/预览 1280×720，并验证当前素材仍是非零版本（换片不串图）；重开历史期间平台执行数不变（不重执行），合计用量 FEE 720、DURATION 2400。截图：`05-reopen-rotated-history.png`、`06-reopen-nonzero-history.png`。
- **错摘要失败态。** 在非零已选素材上把平台输出摘要篡改为全 0 后提交：页面显示失败 `DIGEST_MISMATCH`，验证/登记节点均为 0，2 条预留均 `released` 且 `settledAmount=0`，预览签发按钮禁用，浏览器无授权令牌泄露、无外网请求；截图 `07-wrong-digest-failed.png`。
- **Windows 复验。** 通过 SSH 在 Windows 提升权限执行临时 `portproxy`（Mac 侧 TCP 代理 `100.115.9.71:18080` 转发到本次 Web 端口，Windows 监听同一 webPort 并映射到 Mac，测试结束删除规则并确认无残留），Windows 无头 Chromium 打开 `http://127.0.0.1:<webPort>` 并屏蔽非本机外联。`windows.json` 记录：登录成功、历史 3 单、旋转历史重开像素 `254,0,0,255`/720×1280/原标记、非零历史重开像素 `0,255,0,255`/1280×720/PTS 237500/原标记、失败历史显示 `DIGEST_MISMATCH` 与预留释放、已有素材版本复核通过；截图由 Windows 回传解码为 `08-windows-reopen.png`，SHA-256 与 `windows.json` 一致（`31df344c75eb1e2c33212a97a6ac3af58b178e87726b27c3961d83ec1b34cf80`）。Windows 侧仅验证浏览器客户端；业务/API/临时数据库仍托管在 macOS，未在 Windows 重建或托管服务（Windows 仓库为他人分支且无 pnpm/ffmpeg 环境，未改动）。

## 后台逐单对账（脱敏，完整记录见 `reconciliation.json`）

- **旋转成功单 `tsk_97d9a049-be66-48c7-8015-58a22f84f9a9`。** 业务任务 `clip_frame`/`media.frame`，intentKey `cy-studio-20737a82-2742-4fd4-b0a5-d294474c075d`，执行 `exe_a85e551e-165a-47d8-a805-9be10317b42c`（traceId `0d414c05-03b4-4cd2-b6dd-ac18c1f35618`，usage `usage_f528c3c8-27e4-4068-82ab-755cd8feb981`，requestDigest `4080c4c56bb1794e7265af7ce7086ac6ad497e5e39bc9ed9f9d55727d29dad5b`），业务尝试 1、outbox submit 1 次 done（平台尝试字段为 `unknown`，桩事件 attemptId 为 null）。来源素材 `ast_ab67569e-4224-4ad3-96a6-923bff1e33fd` 版本 `av_1d23cb6c-66d7-410c-877c-3234f636ee08`（sha256 `d7ac7dc4…a6a1`，75507B）；请求点 12498/300000、frame 0、实际 0/300000、保存 0.042 秒；输出资产 `ast_tsk_97d9a049-be66-48c7-8015-58a22f84f9a9` 版本 `av_3fec906f-c15d-40a6-8f4e-dd9632ec0745`（JPEG 720×1280、sha256 `803f607e…2e32`、5606B、attachment sha256 `7f55c685…aa37`/6162B）；持有 `asset:ast_tsk_97d9a049-be66-48c7-8015-58a22f84f9a9` 与 `ref:ref_tsk_97d9a049-be66-48c7-8015-58a22f84f9a9`（linkId `alv_tsk_97d9a049-be66-48c7-8015-58a22f84f9a9`，registered=true）。预留 `brsv_73ddf2d0-e366-46b9-9240-91a6b6ddad26`（provider_fee_micros 预估 300→结算 360）与 `brsv_1230d109-9744-43f4-9fb2-b97e77877582`（compute_ms 预估 1000→结算 1200）均 settled；事件含 `frame.output_verified`、`frame.output_registered`、`task.budget_settled`、`frame.preview_link_issued`。
- **非零起点成功单 `tsk_4943d2f8-5f11-42e0-8996-c86840dedd62`。** intentKey `cy-studio-1485e53f-7b17-4f37-83a1-e222cd636ea1`，执行 `exe_fa09f940-c4f4-4b40-985f-0f678a31a209`（traceId `6802cd95-a794-4249-8733-8e8de2d02ac0`，usage `usage_474ed99f-99a7-45d9-b646-36ab8a05bc49`，requestDigest `97edc8d2a0cea00396a973beda06b31644a73e6003fbf2d1aa3cb09692771698`），业务尝试 1、outbox 1 次 done。来源素材 `ast_63fa9858-1cdc-4dae-afba-750787359155` 版本 `av_3f45953b-b77f-40d3-9c30-48cea548daaa`（sha256 `7147486f…8b4a`，75547B）；请求点 237501/300000、frame 1 `[237500,250000)`、实际 237500/300000、保存 0.792 秒；输出资产 `ast_tsk_4943d2f8-5f11-42e0-8996-c86840dedd62` 版本 `av_3e4476bb-9918-4fad-b6c2-bf68413e0f32`（JPEG 1280×720、sha256 `66f5416d…07d5`、5605B、attachment sha256 `1b627d46…7e7a`/6160B）；持有 asset/ref 均登记。预留 `brsv_9ae17006-b641-45c2-8ed9-d527ac78e0b4`（300→360）与 `brsv_0dd37ce8-e1f8-46af-b6e2-a1a21eed5008`（1000→1200）均 settled；累计用量 FEE 720、DURATION 2400，账户可用额从 2,000,000 降至 1,996,880。
- **错摘要失败单 `tsk_ba075f70-a633-40a4-81b4-f10605887e97`。** intentKey `cy-studio-c87d7fb1-13a3-43c6-9b64-f4a65722ce6b`，执行 `exe_79fb6496-5d2d-4b1b-b149-46f27c3a8f55`（traceId `4933ae80-d77d-495e-b866-e998bc3aafa7`，usage `usage_2bf18015-b21a-4857-bb4b-a3257659abc0`，requestDigest `636c291c9f0c6c6c45ecf283ccad2d66f86851bbc6d0159aae40ca79c13fc629`），请求点 225000/300000、实际 225000/300000；平台桩输出对象版本 `av_b534d2ca-d850-4b70-8009-8223c8f9b263`（JPEG 1280×720、5606B）但 sha256 为全 0，业务任务 `error.code=DIGEST_MISMATCH`、`output=null`、`registration=not_executed`、`settlement=released`；预留 `brsv_9578d03b-e5c6-4c46-8c1d-ca6ecae2d340`（300）与 `brsv_8d6e2284-c834-4c83-8f0f-d0dbd2b2002c`（1000）均 `released`、`settledAmount=0`、releaseReason `execution_failed`，事件 `frame.output_rejected`、`task.terminal`、`task.budget_released`；平台桩自身记该执行 succeeded/settled 360/1200，但 Optisensus 未登记输出、未新增结算，账户总额仍为 3,120。无产物场景以该失败状态与预留/登记证据为准。
- **清理与异常回归。** `frame-studio-policy.test.mts` 的清理分类断言原片 `source_original` 保留、已登记对象保留、持有对象保留、引用不明对象仅隔离不清理、迟到无引用临时对象才 `isolate_and_cleanup`；`frame-studio-lifecycle-http.test.mts` 覆盖取消释放、取消确认、成功抢先、终态冲突与迟到对象清理清单；`frame-studio-http.test.mts` 覆盖续传续签、重复完成只登记一次、验图失败不登记/不发布/不结算并释放预算、预览过期/撤销/历史鉴权隔离；`frame-studio-access-http.test.mts` 覆盖未认证/跨租户/伪造归属/只读权限与撤权窗口；`frame-jobs-recovery-http.test.mts`、`frame-jobs-settlement-http.test.mts`、`frame-jobs-events-http.test.mts`、`frame-jobs-submit-http.test.mts` 覆盖丢回执恢复、有限退避、同键重放/幂等、项目隔离、续签、取消零扣额、单次结算和 SSE 重排。以上测试均在本轮实际复跑通过。

## 首败与修复

- **构建产物缺失首败。** QA 测试首次运行因缺少数据库生成物及 API/Web 构建失败；执行 `pnpm -C infrastructure/database generate`、`pnpm -C apps/api build`、`pnpm -C apps/web build` 后复跑通过（非代码缺陷）。
- **非零起点默认点预期修正。** 首次实现时默认 0 秒定位被产品正确拒绝，测试改为先断言 `所选时刻早于首帧`/`POINT_OUT_OF_FRAME`，再填入 0.79167 秒定位 frame 1；保留该真实交互，不绕过校验。
- **错摘要步骤竞态。** 首次复用 `selectAsset` 重选非零素材与默认点校验产生异步竞态；改为直接使用已选中的非零版本并填写有效时间，复跑通过。
- **架构门禁首败。** 首次 `pnpm architecture --fitness` 报 `newDebt=5`（QA 测试文件/函数过长、ffmpeg 辅助文件过长/复杂度/参数过多）；拆出 `frame-studio-ffmpeg-clip.mts`、`qa-frame-reopen-ui.mts`、`qa-frame-reopen-evidence.mts`、`qa-frame-reopen-flow.mts`，修复 `encodeArgs` 变量名及 `max-params` 后 `newDebt=0`、退出 0。首轮 `pnpm fix` 另报未使用类型与变量，已修正后 `pnpm check` 通过。
- **Windows 首败与修复。** SSH 反向转发未在 Windows 绑定端口；直连 Tailscale IP 被 Windows 系统代理 `127.0.0.1:7897` 拦截返回 502；首用固定 18080 端口映射导致 `Origin` 与 `OPTISENSUS_PUBLIC_WEB_URL` 不一致（`请求来源不受信任`）。最终改为 Mac 侧 TCP 转发 + Windows 同 webPort 动态 `portproxy`、Windows 使用 `http://127.0.0.1:<webPort>` 与公开地址同源，测试后删除规则并确认无残留；未读取或输出任何密钥。
- **历史证据清理。** 复跑既有 FRAME-03/04/05 Playwright 时其截图被覆盖，已用 `git restore` 恢复，不混入本票提交。

## 缺口与边界（不记为通过）

- **无真实 COS。** 本轮平台/媒体服务是仓库内 `assets-platform-stub` 内存 HTTP 桩，未接真实腾讯云 COS，也未接中台本地 COS 文件系统模拟目录/真实 `tc-agent-runtime` 进程；因此真实 COS 联调、落盘文件系统模拟清理、MP-001～004 真实中台同版服务与 SH-002/003 联合验收均未在本证据中验证。未宣称真实 COS 已验证。
- **Windows 边界。** Windows 仅验证 win32 Chromium 网页重开/对账客户端，服务与数据库托管在 macOS，未验证 Windows 本机重建/托管服务；Windows 仓库未改动。
- **未实测的时长项。** 预览链接配置 TTL 为 2 秒并实际等待过期，策略上限 60 秒与实际 70 秒过期由 `frame-studio-policy.test.mts`/`frame-studio-http.test.mts` 覆盖，但未针对网页旧链接实际等待满 60 秒后执行 GET/Range/缓存复用；MP-003 契约/平台桩的平台尝试次数为 `unknown`（事件 attemptId 为 null），未验证真实中台尝试计数。
- **CY-007/11 其余验收范围。** 41 个原版组件点逐点对照、SH-002/003 联合验收、07～10 全部专项（含盘满、超限、损坏片等未在本轮新增复跑）未在本票完成，故 `QA-FRAME` 保持 `in-progress`，不勾选验收项。
