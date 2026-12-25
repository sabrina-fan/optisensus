# QA-FRAME 验收证据 · CY·Studio 取帧跨机验收

版本　Optisensus 分支 `feature/sunwentong`，验收基线 `0ce638b7`，本轮 SSE 结算顺序修复提交 `49b8a22f`；tc-agent-runtime 测试服务器 `254c672c5bb1bb00791f7261e974fc44765d6327`（release `254c672c5bb1`）。契约：MP-003 `0.2.0`（sha256 `97467f87…9e7a0c`）、v3 探测/续签契约 `0.3.0`、SDK `@tongchong/platform-media-sdk@0.2.0`。环境为 macOS arm64、Node `v26.14.0`、pnpm `11.21.0`、Playwright `1.66.1`、本机 FFmpeg/ffprobe；Windows 使用 `sunlan` 的 win32 x64、Node `v26.14.0` 无头 Chromium。测试服务器为 `ubuntu@124.221.89.232`，远端 `https://airesp.tongchongpet.cn/platform-api`。

边界　按用户确认当前没有腾讯云 COS，只能使用服务器 `/data/tc-ai/platform-api/storage` 的本地 COS 文件系统模拟目录（**不是真实 COS**）。未修改 `/data/tc-ai/runtime`、SCRM、Nginx、生产数据库或其他服务；未运行、复制或修改 `references/`。所有素材、账号、Workspace、项目和命名空间均为合成/唯一测试值；服务身份材料只从本机私有位置读入内存，未输出或提交密钥、JWT、签名 URL。Windows 只验证浏览器客户端，服务与数据库托管在 macOS/远端。

复跑　官方远端主验 `QA_FRAME_PREVIEW_TTL_SECONDS=60 QA_FRAME_EXPECTED_PLATFORM_VERSION=0.1.0 QA_FRAME_REMOTE_HOLD_MS=360000 QA_FRAME_REMOTE_STATE=/tmp/qa-frame-remote-official-20261225-state.json QA_FRAME_REMOTE_RELEASE=/tmp/qa-frame-remote-official-20261225-state.json.release pnpm -C apps/web exec playwright test -c playwright.config.mts test/qa-frame-remote.spec.mts --reporter=list`（1 passed，1.8m）；Windows 复核脚本 `node .cache/qa-frame-windows-run.mjs <state> <release>`（`ok=true`、6 项检查）；`node apps/web/test/support/qa-frame-remote-joint.mts`（38/38，含读授权约 28.6 秒过期等待）；`node apps/web/test/support/qa-frame-remote-41.mts`（见下）；`node apps/web/test/support/qa-frame-remote-business-cancel.mts`；API 取帧定向测试 11 文件 41 项通过；Web 取帧/恢复回归 `frame-studio.spec.mts`、`frame-jobs.spec.mts`、`frame-05.spec.mts`、`qa-frame-reopen.spec.mts` 共 9 项通过（1.2m）；`pnpm verify feature CY-007`（4 个 migration 测试通过、原版 16 条样例回放通过、新版一致 3/78、待定 4）；`pnpm check` 通过（JS/TS 3385、Python 10、TS 7.0.2）；`pnpm --filter @optisensus/api build` 通过；`git diff --check` 通过。

结果　QA-FRAME 在本地 COS 模拟范围内通过，CY-007/11 的网页主验收、跨机重开、41 点对照、两仓联合、业务取消、真实用量回执与预算结算、清理与质量门禁均已完成。真实腾讯云 COS 依赖未提供，按用户确认以服务器本地 COS 文件系统模拟目录验收；不把这部分写成真实 COS 已验证。

## 1. macOS 网页主验收（远端 platform-api，本地 COS 模拟）

- **旋转 90° 成功单 `tsk_b28ece7f-f36e-4793-936b-6c275225e8b1`**：trace `715e3262-700d-43f0-97e1-d05e02775b81`，intentKey `cy-studio-ad17a423-937f-41da-84c7-4024264260c5`，执行 `run_c6487310-ecf1-4cbb-b196-1dbf03e72431`（业务尝试 1、outbox 1 次 done，平台 attempt `att_7cd85501-d40c-475c-87ce-4032da7194ed` 1 次），usage `usage_1ebdcf94-8dec-4a16-9684-602c585c015b`。来源 `av_3cb21628-dc67-4f8b-9186-ce8c873f2a22`（`rotated-90.mp4`，sha256 `d7ac7dc4…a6a1`，75507B；v3 probe 展示尺寸 1080×1920、编码 1920×1080、旋转 90°、首 PTS 0）；请求点 12498/300000（frame 0 `[0,12500)`，保存 `0.042s`），实际 PTS 0/300000；输出 JPEG 720×1280、5606B、sha256 `3f5743f2…07d9`、平台输出对象版本 `av_df79a735-176f-490c-ab83-e1e1835a8150`；附件标记 `[cy-frame seq=1 seconds=0.042 version=av_3cb21628-dc67-4f8b-9186-ce8c873f2a22]`、附件摘要 `7f55c685…aa37`/6162B；输出资产与引用持有均登记。平台真实用量回执 `compute_ms=213`、`provider_fee_micros=0`，业务两笔预留均 `settled`（settledAmount 213/0，reservedAmount=0），写入 `task.budget_settled`，无 `task.budget_review_required`。
- **非零首 PTS 225000 成功单 `tsk_0505a311-1f62-4119-a635-67322a41748d`**：trace `ac5e2f91-4e15-4038-8ed7-d9bc71058f58`，intentKey `cy-studio-b78d87b2-dee3-4bbe-b25e-455a2de9f69d`，执行 `run_4109f13b-9717-4d22-865f-e95a73a2b5f4`（业务 1 次、平台 attempt `att_aa62100a-a17f-4ae9-a130-6b2fe1f51838` 1 次），usage `usage_fc4044b4-0efe-48cb-99c5-559a2fc41d47`。来源 `av_2260c565-e37b-4bba-81c3-3d32a835484c`（输出视频/已有输出角色，`nonzero-start.mp4`，sha256 `7147486f…8b4a`，75547B；展示 1920×1080、首 PTS 225000）；默认 0 秒被 `所选时刻早于首帧`/`POINT_OUT_OF_FRAME` 拒绝，改填 `0.79167s` 命中 frame 1 `[237500,250000)`，请求点 237501/300000，平台归一化选帧点 1501，实际 PTS 237500/300000、保存 `0.792s`；输出 JPEG 1280×720、5605B、sha256 `03900556…90f7`、平台输出版本 `av_0442896a-71da-42fd-bace-1591a349fb0d`；附件标记 `[cy-frame seq=1 seconds=0.792 version=av_2260c565-e37b-4bba-81c3-3d32a835484c]`、附件摘要 `1b627d46…7e7a`/6160B。平台回执 `compute_ms=206`、`provider_fee_micros=0`，业务两笔预留 `settled`（206/0），写入 `task.budget_settled`。
- **错摘要失败单 `tsk_e5bfd860-5616-4f32-ab80-2ccf213bbe2d`**：trace `b2c962e4-bf94-4c32-93a7-11e141d78514`，执行 `run_e8461630-4f39-4a7d-992d-590779a0d56d`，usage `usage_3c8b6370-a176-4612-8125-dbf1849167d2`；平台真实输出为 JPEG 1280×720、5606B、sha256 `4410f24e…7fb0`，代理仅篡改业务读取到的摘要为全 0。业务任务失败 `DIGEST_MISMATCH`（`retryable=false`）、`output=null`、`registration=not_executed`、`settlement=released`，事件 `frame.output_rejected`、`task.terminal`、`task.budget_released`，两笔预留 `released`/`settledAmount=0`，页面禁用预览签发；平台侧仍有该执行的真实用量回执 `compute_ms=206`/`provider_fee_micros=0`，业务未登记、未新增扣费。
- **重开与版本核对**：`page.reload()` 后刷新历史，旋转/非零两单保留 jobId、来源版本、文件名、请求 PTS、附件数量各 1；切回已有素材版本核对旋转 1080×1920/首 PTS 0、非零 1920×1080/首 PTS 225000；重开旋转/非零历史分别下载并核对红/绿像素、720×1280/1280×720 JPEG、标记与摘要，期间平台执行/提交/验图计数均为 1、executionId 不变，未重复执行。浏览器 `externalRequests=0`、授权令牌泄露检查通过。截图：`remote-mac-01-rotated-ready.png` 至 `remote-mac-08-wrong-digest-failed.png`。
- **60 秒预览链接与撤权**：`reconciliation-remote.json.previewExpiry` 签发于 `20:42:02.836Z`（TTL 60s、`reexecuted=false`），过期前 GET 200、Range 206、5606B、摘要一致；`20:43:03.343Z` 实测过期后 GET/Range 均 410 `PREVIEW_LINK_EXPIRED`；刷新于 `20:43:03.058Z` 复用同一输出（`reexecuted=false`），GET 200/Range 206 同摘要，执行提交/派发/验图计数 `1→1`。撤权于 `20:43:34.371Z` 生效，撤权前 live 200，撤权后旧链接 GET/Range 410 `PREVIEW_LINK_REVOKED`，刷新与再次签发均 410 `PREVIEW_LINK_REVOKED`。
- **后台合计**：`limitAmount=20000000`、`reservedAmount=0`、`settledAmount=419`、`reversedAmount=0`、`availableAmount=19999581`；两成功单共 4 笔预留、6 条业务预留记录、12 条账本记录，历史素材可读。

## 2. Windows 客户端复验（`sunlan`）

- 通过 SSH Host `sunlan` 以既有测试身份（未读取/输出密钥）在 win32 无头 Chromium 中访问 `http://127.0.0.1:60563`；本次由动态 TCP 转发/临时 `portproxy` 访问同一批 macOS/远端服务，结束后无 `portproxy` 残留、临时目录已删除。
- `windows-remote.json`：`os=win32`、`node=v26.14.0`、`ok=true`、`blocked=[]`、`finishedAt=2026-12-25T20:43:28.058Z`；6 项检查 `windows-login`、`windows-history-rows`、`windows-rotated-history-preview`、`windows-nonzero-history-preview`、`windows-failed-history`、`windows-source-versions` 全部通过。回传 5 张截图 `remote-windows-01-history.png` 至 `remote-windows-05-source-versions.png`。Windows 仅验证浏览器客户端，未在 Windows 重建/托管服务。

## 3. 41 个原版组件点（`remote-41-points.json`，namespace `ns_qa_frame_41_1798231452779`，scopeHash `a71cb1fb1844ddf3e1e45d221c40a425`）

样片真实远端 v3 probe：CFR24 `av_ab22d88c…a8`（640×360、1/12000、24/1、首 PTS 0、endConfirmed=true）；CFR25 `av_e807cc4c…a3`（1920×1080、25/1、true）；CFR30 `av_43ca0823…19`（480×270、30/1、true）；VFR `av_f6fafb83…0d`（640×360、2000/123、首 PTS 0、**endConfirmed=false/duration_mismatch**）；VFR-offset `av_4860a2ae…b3`（展示 1080×1920、编码 1920×1080、旋转 270°、1/1000、400/21、首 PTS 500、**endConfirmed=false/duration_mismatch**）；VFR-turn `av_a8ceb470…3e`（1080×1920、旋转 270°、endConfirmed=true）。6 个样片上传摘要均与基线 `FRAME_PROBE_FIXTURES.sourceProbe.inputSha256` 一致。

汇总：`total=41, executed=39, succeeded=38, requestFrameMatched=38, requestFrameMismatched=1, originalActualFrameMatched=37, notRepresentable=2`。38 个成功输出都完成远端写回、重新签发读授权下载，并核对 JPEG 格式、尺寸、字节数、sha256 与平台输出一致（`sha256Ok=true`）。未出图的两处分别是：非整数 tick 无法精确表示，以及末点 `endConfirmed=false` 返回 `POINT_UNDECIDABLE`；系统拒绝猜帧，网页在无法判定定位/映射时显示提示（本轮 `frame-studio.spec.mts` 及其 `frame-studio-web-negative-flow` 支撑覆盖）。

| 序号 | 样片 | 请求秒 | 原版请求帧 / 回读→帧 | 原版实截图帧（保存） | 新系统请求 PTS（平台选帧） | 新系统实际 PTS / 派生帧 | 请求帧匹配 | JPEG 下载核对 | 结论与差异 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | CFR24 | 0.001 | 帧0 / —→帧— | 帧0（保存0.001s） | 12 | 0 / 帧0 | 是 | JPEG 640×360，12610B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 2 | CFR24 | 0.5 | 帧12 / —→帧— | 帧12（保存0.5s） | 6000 | 6000 / 帧12 | 是 | JPEG 640×360，14534B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 3 | CFR24 | 0.75 | 帧18 / —→帧— | 帧18（保存0.75s） | 9000 | 9000 / 帧18 | 是 | JPEG 640×360，13828B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 4 | CFR25 | 0.75 | 帧18 / —→帧— | 帧18（保存0.75s） | 9000 | 8640 / 帧18 | 是 | JPEG 1280×720，36312B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 5 | CFR25 | 0.759 | 帧18 / —→帧— | 帧18（保存0.759s） | 9108 | 8640 / 帧18 | 是 | JPEG 1280×720，36312B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 6 | CFR25 | 0.76 | 帧19 / —→帧— | 帧19（保存0.76s） | 9120 | 9120 / 帧19 | 是 | JPEG 1280×720，37062B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 7 | CFR25 | 0.761 | 帧19 / —→帧— | 帧19（保存0.761s） | 9132 | 9120 / 帧19 | 是 | JPEG 1280×720，37062B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 8 | CFR30 | 0.001 | 帧0 / —→帧— | 帧0（保存0.001s） | 12 | 0 / 帧0 | 是 | JPEG 480×270，7825B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 9 | CFR30 | 0.5 | 帧15 / —→帧— | 帧15（保存0.5s） | 6000 | 6000 / 帧15 | 是 | JPEG 480×270，9664B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 10 | CFR30 | 0.75 | 帧22 / —→帧— | 帧22（保存0.75s） | 9000 | 8800 / 帧22 | 是 | JPEG 480×270，9143B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 11 | VFR | 0 | 帧0 / —→帧— | 帧0（保存0s） | 0 | 0 / 帧0 | 是 | JPEG 640×360，12622B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 12 | VFR | 0.039 | 帧0 / —→帧— | 帧0（保存0.039s） | 468 | 0 / 帧0 | 是 | JPEG 640×360，12622B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 13 | VFR | 0.04 | 帧1 / —→帧— | 帧1（保存0.04s） | 480 | 480 / 帧1 | 是 | JPEG 640×360，12873B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 14 | VFR | 0.119 | 帧1 / —→帧— | 帧1（保存0.119s） | 1428 | 480 / 帧1 | 是 | JPEG 640×360，12873B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 15 | VFR | 0.12 | 帧2 / —→帧— | 帧2（保存0.12s） | 1440 | 1440 / 帧2 | 是 | JPEG 640×360，13031B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 16 | VFR | 0.208 | 帧2 / —→帧— | 帧2（保存0.208s） | 2496 | 1440 / 帧2 | 是 | JPEG 640×360，13031B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 17 | VFR | 0.209 | 帧3 / —→帧— | 帧3（保存0.209s） | 2508 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 18 | VFR | 0.21 | 帧3 / —→帧— | 帧3（保存0.21s） | 2520 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 19 | VFR | 0.282 | 帧3 / —→帧— | 帧3（保存0.282s） | 3384 | 2508 / 帧3 | 是 | JPEG 640×360，13469B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 20 | VFR | 0.283 | 帧4 / —→帧— | 帧4（保存0.283s） | 3396 | 3396 / 帧4 | 是 | JPEG 640×360，13277B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 21 | VFR | 0.368 | 帧4 / —→帧— | 帧4（保存0.368s） | 4416 | 3396 / 帧4 | 是 | JPEG 640×360，13277B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 22 | CFR24 | 0.041 | 帧0 / 0.041→帧0 | 帧0（保存0.041s） | 492 | 0 / 帧0 | 是 | JPEG 640×360，12610B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 23 | CFR24 | 0.04166 | 帧0 / 0.04166→帧0 | 帧0（保存0.042s） | — | — | — | — | 非整数 tick，无法精确表示，未提交（TIME_NOT_REPRESENTABLE） |
| 24 | CFR24 | 0.041666666666666664 | 帧1 / 0.041666→帧0 | 帧0（保存0.042s） | 500 | 500 / 帧1 | 是 | JPEG 640×360，12874B，sha256Ok=True | 差异：新系统按精确边界取请求帧1；原版浏览器回读0.041666取帧0（实截图帧0） |
| 25 | CFR24 | 0.04167 | 帧1 / 0.04167→帧1 | 帧1（保存0.042s） | — | — | — | — | 非整数 tick，无法精确表示，未提交（TIME_NOT_REPRESENTABLE） |
| 26 | CFR24 | 0.042 | 帧1 / 0.042→帧1 | 帧1（保存0.042s） | 504 | 500 / 帧1 | 是 | JPEG 640×360，12874B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 27 | CFR25 | 0.039 | 帧0 / 0.039→帧0 | 帧0（保存0.039s） | 468 | 0 / 帧0 | 是 | JPEG 1280×720，33689B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 28 | CFR25 | 0.04 | 帧1 / 0.04→帧1 | 帧1（保存0.04s） | 480 | 480 / 帧1 | 是 | JPEG 1280×720，34316B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 29 | CFR25 | 0 | 帧0 / 0→帧0 | 帧0（保存0s） | 0 | 0 / 帧0 | 是 | JPEG 1280×720，33689B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 30 | CFR25 | 1.999 | 帧49 / 1.999→帧49 | 帧49（保存1.999s） | 23988 | 23520 / 帧49 | 是 | JPEG 1280×720，37471B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 31 | VFR-offset | 0.619 | 帧1 / 0.619→帧1 | 帧1（保存0.619s） | 619（119） | 540 / 帧1 | 是 | JPEG 720×1280，35359B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 32 | VFR-offset | 0.62 | 帧2 / 0.62→帧2 | 帧2（保存0.62s） | 620（120） | 620 / 帧2 | 是 | JPEG 720×1280，35741B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 33 | VFR-offset | 0.709 | 帧3 / 0.65→帧3 | 帧3（保存0.65s） | — | — | 否 | — | 失败 POINT_UNDECIDABLE：末点无法确认，严格拒绝猜帧；原版回读 0.65s/帧3 实截帧3 |
| 34 | VFR-turn | 0.039 | 帧0 / 0.039→帧0 | 帧0（保存0.039s） | 39 | 0 / 帧0 | 是 | JPEG 720×1280，34546B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 35 | VFR-turn | 0.04 | 帧1 / 0.04→帧1 | 帧1（保存0.04s） | 40 | 40 / 帧1 | 是 | JPEG 720×1280，35359B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 36 | VFR-turn | 0.119 | 帧1 / 0.119→帧1 | 帧1（保存0.119s） | 119 | 40 / 帧1 | 是 | JPEG 720×1280，35359B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 37 | VFR-turn | 0.12 | 帧2 / 0.12→帧2 | 帧2（保存0.12s） | 120 | 120 / 帧2 | 是 | JPEG 720×1280，35741B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 38 | VFR-turn | 0.149 | 帧2 / 0.149→帧2 | 帧2（保存0.149s） | 149 | 120 / 帧2 | 是 | JPEG 720×1280，35741B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 39 | VFR-turn | 0.15 | 帧3 / 0.15→帧3 | 帧3（保存0.15s） | 150 | 150 / 帧3 | 是 | JPEG 720×1280，36624B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 40 | VFR-turn | 0.209 | 帧3 / 0.209→帧3 | 帧3（保存0.209s） | 209 | 150 / 帧3 | 是 | JPEG 720×1280，36624B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |
| 41 | VFR-turn | 0 | 帧0 / 0→帧0 | 帧0（保存0s） | 0 | 0 / 帧0 | 是 | JPEG 720×1280，34546B，sha256Ok=True | 通过（请求帧与原版请求帧一致；实际帧与原版实截图帧一致） |

- **差异说明**：第 24 个点 CFR24 `1/24` 新系统按精确边界取请求帧 1（PTS 500），原版浏览器三位小数回读 `0.041666` 后落在帧 0；保留精确帧 1 的行为并记录差异。第 23/25 个点 `0.04166`/`0.04167` 在 1/12000 时基下非整数 tick，按无法精确表示处理，未提交、不猜帧。第 33 个点 VFR-offset `0.709` 因真实 probe `endConfirmed=false`，严格返回 `POINT_UNDECIDABLE` 不出图；原版回读 `0.65s`/帧 3 实截图。VFR/VFR-offset 的 `duration_mismatch` 如实保留，不写成 41 点全部成功。

## 4. SH-002/003 与 MP-001～004 联合验证（`remote-joint.json`，38/38）

namespace `ns_qa_frame_joint_1798231419168`，scopeHash `d82fc5763a554627c42c31dd1ca6cb34`，`total=38/passed=38/failed=0`。覆盖 MP-001 认证与跨 namespace 拒绝；MP-002 版本读取、读写授权、Range 206/416、篡改/类型/超限、摘要校验、持有/释放、清理权限与约 28.6 秒到期；MP-003 v3 探测、取帧成功/重放/冲突、损坏片 `MEDIA_CORRUPT`、输出超限和取消；MP-004 lookup、事件 attemptId、usage detail、取消与续签；SH-002/003 统一素材版本、范围读取、写回与持有链路。MP-004 真实 usage detail 返回 1 条 `usage_receipt`（`compute_ms=192`、`provider_fee_micros=0`），不再只是 HTTP 200 空回执。

## 5. 业务取消、释放与清理

`remote-cancel.json`（namespace `ns_7f19d8037fd845078b8591176de88fdc`，scopeHash `1a84e3aa70296c36f3bb0e9db4fb52b6`）：任务 `tsk_61e23d55-9366-454d-85a1-9dfd782e7f87` 在派发前取消，HTTP 200、`jobStatus=cancelled`、`cancelRequested=true`、`cancelState=completed`、`errorCode=CANCELLED_BEFORE_DISPATCH`、`output=null`；事件顺序 `task.created → task.budget_reserved → task.cancel_requested → task.cancelled → task.budget_released → frame.cleanup_recorded`。账户总额保持 `limit=20000000/reserved=0/settled=0/reversed=0/available=20000000`，但保留 2 条预留和 4 条 reserve/release 账本用于追溯。清理只保留 `source_original`（不删除、不隔离），记录 `manifest_only`、`platformDeleteSupported=false` 与平台留存委托，未误删原片。

`remote-cleanup.json`：本轮最后清理了 9 个仅属于 QA-FRAME（含官方主验、41 点、联合验证、业务取消及此前官方重跑）的 scopeHash 目录；`ourDirectoriesRemain=[]`、`ourObjectsRemoved=true`。保留 4 个非本票目录 `8c37f524…`、`ca51faece…`、`cd1a60af…`、`e518282f…`；平台数据库执行元数据按中台留存未删除；Windows 临时目录与 portproxy 无残留。

## 6. 发现、修复与回归

1. **旧版远端成功单缺少实测回执**：`ff502db5c94e` 上 usage detail 的 `receipts=[]`、`measured=null`，业务只能进入 `task.budget_review_required`。tc-agent-runtime `f233b745`（部署为 `254c672c5bb1`）在完成事务中写入实测 `compute_ms` 与 `provider_fee_micros` 回执；本轮实复跑两成功单均得到正数 compute 实测，业务预留结算、无人工核对事件。
2. **成功终态与结算事件 SSE 竞态**：业务先提交 `task.terminal`，再向平台查 usage detail 并写 `task.budget_settled`；旧 SSE 看到成功终态就结束，页面可能漏结算事件。新增 600ms 延迟回执回归测试先复现失败，再在 `49b8a22f` 修改 SSE：成功任务有预留时等待 `task.budget_settled`/`review_required`/`released`，并让重复对账补写缺失结算事件；API 41 项回归通过。
3. **历史修复保留**：旋转展示尺寸双重交换与非零首 PTS 平台选帧偏移已在 `548e7044` 修正并由本轮真实样片复核；错摘要、超限、盘满、损坏片、取消释放、迟到对象、撤权、重开与重复副作用均有 API/Web 回归或远端实测。`pnpm verify feature CY-007` 首次复跑暴露测试模拟器参数缺少类型标注，补齐后通过；`pnpm check` 首轮发现 2 个测试支撑文件格式差异，按项目 `pnpm fix` 修正后全通过。

## 7. 剩余边界（不写成已验证）

- 真实腾讯云 COS 未提供，本轮是远端 platform-api + 服务器本地 COS 文件系统模拟目录；真实 COS 的权限、签名、分片、跨域与清理未验证。
- Windows 仅验证 win32 Chromium 浏览器客户端；业务、API、临时数据库和平台托管未在 Windows 上重建。
- 41 点中 2 点非整数 tick 未提交，1 点因真实 probe `endConfirmed=false` 返回 `POINT_UNDECIDABLE`；不声称 41 点全部出图。
- 盘满、损坏片、超限、迟到对象和确认取消后迟到使用 API 回归/接口级联合验证覆盖，未对真实云 COS 注入故障；生产发布、部署回退和真实付费任务不在本票执行范围。
