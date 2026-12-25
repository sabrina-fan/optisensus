版本　Optisensus 分支 `feature/sunwentong`（首次独立取证基线 `a6029d69`、产品修复 `548e7044` 与 `05cf79a8`）；tc-agent-runtime 分支 `feature/sunwentong`（`254c672c5bb1bb00791f7261e974fc44765d6327`，含默认允许 `video/webm` 的 `f233b745`）。实测环境：macOS Darwin 27.0.0 arm64，Node `v26.14.0`、pnpm `11.21.0`、TypeScript `7.0.2`、Next.js `16.5.3`、Prisma `7.10.1`、Playwright `1.66.1`、Chromium `161.0.8219.4`、FFmpeg/ffprobe `9.1`；临时 `postgres:17-alpine` 与 `redis:7.4` 由 `tools/dev/integration.mts prepare` 在本机 Docker context `colima-optisensus` 启动。真实本机中台链路使用 `/Users/tongchong/Desktop/tc-agent-runtime` 平台 API、媒体 worker、`LocalFsObjectStore` 落盘 COS 文件系统模拟器与本地自签 TLS 反向代理（`PLATFORM_API_TRUST_PROXY=true`，满足 MP-003 `https://` 授权要求；所有平台请求使用临时测试 JWT 与临时库角色）；**不是真实腾讯云 COS，也未运行付费模型**。Windows 侧使用既有 SSH Host `sunlan` 的 win32 x64、Node `v26.14.0`、Chromium `161.0.8219.4` 无头浏览器，只作为浏览器客户端经临时本机 TCP 中继访问托管在 macOS 的同一批服务。全部输入为合成素材（合成 64×64 12 帧 24fps H.264 MP4、PCM WAV、仓库公开样例 PNG/WebM、合成素材包复制件），浏览器拦截全部非 `127.0.0.1/localhost` 外联，未使用私人素材、生产凭据、真实 COS 或付费任务；未复制或运行 `references/`。模型相关定向用例使用仓库既有确定性模拟供应商（`mp-005` 模拟器/测试夹具），不调用个人模型工具；无个人模型工具环境复跑时使用仅链接 `node/docker/ffmpeg/ffprobe` 的清理 PATH，`command -v codex` 为空并移除模型 API 环境变量。

复跑　首次独立取证复用并通过上述 API/Web/Browser 套件（含清理 PATH 无个人模型工具、Hypit、口播尾帧、OCR/短人声/旁白优先级）。产品修复后的最终复跑：`pnpm --filter @optisensus/api build`；`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/personal-assets-http.test.mts apps/api/test/frame-studio-http.test.mts apps/api/test/frame-jobs-submit-http.test.mts apps/api/test/frame-jobs-recovery-http.test.mts apps/api/test/remake-http.test.mts apps/api/test/remake-domain.test.mts`（31 passed）；重启隔离本地双仓栈后运行 `qa-ic-task-grant-defect.mjs`（生成 `task-grants-fixed.json`）、`qa-ic-check-task-output.mjs`（生成 `ic-task-output-check.json`）、`qa-ic-cy-write-complete.mjs`（生成 `cy-write-complete.json`）、`qa-ic-success-screenshots.mjs`（生成 `success-ui.json` 与 4 张页面/面板截图）、`qa-ic-webm-live.mjs`（生成 `webm-import-live.json` 与 2 张 WebM 截图）；`pnpm check`（JS/TS 3386、Python 10、TS `7.0.2`，3 项契约 0 broken）；`pnpm architecture --fitness`（28/28，`newDebt=0`，可维护性提醒 0）；`git diff --check`。证据目录：`.scratch/delivery/evidence/qa-ic/`；辅助取证脚本仅保存在本机 `.cache/qa-ic-r1/scripts/`（不在提交范围）。

结果　**`done`**：QA-REUSE 双仓取帧对照、macOS/Windows 真实本地只画布浏览器链路、IC-006～010 无个人模型工具定向复跑、Hypit 与口播尾帧独立入口核对均通过。首次发现的两项真实本地产品缺陷已修复并复测：任务取帧真实授权与输出完成写路径使 IC-015 与 CY-007 输出均成为正式 `av_` 版本；中台允许 `video/webm` 后公开 WebM 样例包可完成上传、播放、重载、同步与授权读回。本票在已确认的本地 COS 模拟、合成素材和确定性模拟供应商范围内签收；真实 COS、真实付费模型、原始 0.8.6/0.8.5 素材包字节与 Windows 服务端托管边界单列于 §7，不写成已验证。

## 1. QA-REUSE（仅画布权限双仓取帧对照，真实本地中台模拟）

证据：`reuse-reconciliation.json`、`reuse-canvas-frame.png`、`reuse-cy-frame.jpg`。两仓均经同一 MP-003 接口 `POST /v2/media/frame-jobs`（本地 TLS 代理记录为 `POST /v2/media/frame-jobs` 202 + 平台版本/授权读写链路），但分别使用各自命名空间与账号：`ic` 账号只画布权限；`cy` 账号独立上传同一合成 64×64/12 帧/24fps 视频（源 sha256 `51d94d37d7de3335b5c2f280c5104aedf83fa80baca06b26714a7b057ee02de3`，1859B，帧 6 橙色）。

- **画布 PNG**：`POST .../workbenches/ic/canvases/prj_16d345d2-.../media/frame` 请求 `current`/`0.25s`，HTTP 200，业务 trace `9aff1016...`，中台 trace `0cea96aa-699f-4e9a-a056-8f35cd11b1c6`；返回节点 `frame-current-1`/边 `edge-frame-current-1`，`frameIndex=6`、`timeSeconds=0.25`、`fps=24`、`mimeType=image/png`、64×64、247B、sha256 `c49e29b660e81bff036e4f172d4960465905df17ef97471334e42768972b7574`；输出平台版本 `av_a1fb6e58-d54c-4442-8bc0-d996fea02b35`（源版本 `av_1b59c827-a86f-4320-ac38-1aa9ca87c91d`），画布版本 v2→v3，读授权下载后解码中心像素 `[255,127,0,255]`（PNG 魔数 `89504e470d0a1a0a`）；耗时约 305ms，起止时间 `2026-12-25T17:56:51.328Z`→`...51.634Z`。
- **CY JPEG**：`cy` 侧经 CY-005 `reference-proposals/analyses` 创建分析 `cyref-ana-e758c2c6-30f4-416a-9266-bd3f2c53ae6c`（区间 0–0.46s，4 帧，请求点 `69/250` 秒，实际选中帧索引 2、`1/4` 秒），4 张 JPEG 均经平台播放授权读回；选中输出平台版本 `av_b52bf62e-f184-4545-8cd7-c1f72e39e227`（源版本 `av_abcce72b-767a-4f39-a6ad-6e3afeaa56f2`），229B、sha256 `37b49d631cd9f3c8f773d523720e45ed1629788e9a54a10a675f523fdec78a5e`、JPEG 魔数 `ffd8ff`、64×64、中心像素 `[253,128,0,255]`、耗时约 795ms；独立再申请平台读授权读回并与播放版本摘要一致。
- **对照与隔离**：输出格式/版本不同（`av_a1fb...` vs `av_b52b...`）、摘要不同、时间不同（0.25s 帧 6 vs 1/4s 帧 2），中心像素差 `[2,1,0]` 均近橙色；`ic` 账号直读 CY 项目、参考总览、分析、平台资产读授权全部被拒（`403 WORKBENCH_FORBIDDEN`，`allDenied=true`），未读取 CY 工程。CY-005 reference-proposals 与 CY-007 frame-studio 两条 CY 取帧路径均分别完成真实授权和版本登记；画布账号仍不能读取任何 CY 记录。

## 2. 真实本地产品缺陷与修复复测

### QA-IC-DEFECT-TASK-GRANTS　任务取帧授权与输出完成写（已修复）

- **首败与根因**　原 `TaskMediaGateway` 以 `https://media-grants.optisensus.invalid` 作为占位授权域名，真实本地中台 worker 无法读写对象，IC-015 复刻取帧与 CY-007 frame-studio 均失败为 `GRANT_UPLOAD_FAILED`。随后输出完成写路径仍把临时 `wrt_...` 留作业务输出，未完成平台版本登记。失败原样保留在 `task-grant-defect.json`（首败任务 `tsk_bff6900e-...` 与 `tsk_e9f56b0c-...`）。
- **修复**　Optisensus 已以 `548e7044` 通过 `PlatformAssetsClient.issueReadGrant` / `issuePlatformWriteGrant` 签发真实读写授权；`05cf79a8` 将 `TaskService` 输出校验回调接入 Remake 创建与核对，完成 `POST /v1/storage/write-grants/{writeId}/complete`，并将正式 `av_...` 版本同时写回业务任务输出与帧依据。FrameStudio 保留原有带附件验图登记路径，不绕过摘要、尺寸、时间或权限校验。
- **IC-015 最终复测**　`task-grants-fixed.json`：参考 `rr_5d4ceff5-b033-4de6-9370-1e07888bc127`，帧 `rfb_cd2a9c0b-07c8-4e9e-bc8d-1539436942bb`，任务 `tsk_55b33cfc-efd7-45f5-9dce-fa846fb34bfd`，执行 `run_6a141e84-e55d-4ac8-baff-5c1051307d2a`；帧 `ready`、任务 `succeeded`，请求点 `1/4s` 对应实际 PTS `75000 / 1/300000`，输出 64×64 PNG、247B、SHA-256 `c49e29b6...b7574`、平台版本 `av_7e43884f-f0aa-485d-ad01-b81995090cb3`。`ic-task-output-check.json` 核对 Task API `output.objectVersion` 与帧依据完全一致；页面截图 `ic-015-remake-ready-page.png`、`ic-015-remake-ready.png` 实际展示该正式版本。
- **CY-007 最终复测**　`task-grants-fixed.json` 与 `cy-write-complete.json` 均带真实附件：任务完成 `write-grants` → COS PUT → `complete`，`task.output.objectVersion`、`output.registration.platformVersionId` 与资产当前版本均为 `av_...`，核对到 `frame.output_verified`、`frame.output_registered` 与结算完成；`success-ui.json` 及 `cy-007-write-complete*.png` 确认页面显示最终版本、验图通过、登记完成。回归 31/31 覆盖写授权完成、错摘要拒绝不登记、IC-015 复刻与既有 FrameStudio 流程。

### QA-IC-DEFECT-WEBM-STORAGE　中台默认存储内容类型白名单不含 `video/webm`（已修复）

- **首败与根因**　`tc-agent-runtime` 默认存储白名单缺少 `video/webm`，公开样例 `apps/web/public/ic-003/fixtures/cfr30-sample.webm` 在 `POST /v1/storage/uploads` 返回 `415 CONTENT_TYPE_NOT_ALLOWED`；业务侧当时显示笼统 503。原失败保留在 `live-browser-mac.json` 与 `06b-live-webm-storage-failure.png`。
- **修复与复测**　tc-agent-runtime `254c672c`（含 `f233b745`）已接受 `video/webm`，Optisensus `0d492e39` 保留内容类型错误映射。`webm-import-live.json` 实测素材包上传 `201`、COS PUT `200`、完成 `201`、页面对应条目可播放、重载保持一致、同步 `missing={}`，授权读回字节与 SHA-256 一致；代理轨迹无 415/503。页面证据 `webm-import-success.png`、`webm-import-success-page.png`。

## 3. QA-IC 真实本地只画布端到端（macOS 浏览器 + 本机中台/业务/Web）

证据：`live-browser-mac.json`、`live-personal-export.zip`、`task-grants-fixed.json`、`ic-task-output-check.json`、`success-ui.json`、`webm-import-live.json` 与截图 `01`–`09`（`01-live-workbench-ic.png`、`01b-live-cy-denied.png`、`02-live-delivery.png`、`03-live-prompts-snapshot.png`、`04`/`05`/`06`/`06b` 个人素材与 WebM 首败、`07-live-canvas-frame.png`、`08-live-canvas-import.png`、`09-live-canvas-reload-export.png`），以及修复复测的 `ic-015-remake-ready*.png`、`cy-007-write-complete*.png`、`webm-import-success*.png`。

- **身份与入口**　`test-ic-owner@example.test` 仅画布账号 UI 登录后总览工作台链接只有 `["ic"]`，IC 工作台权限 `data-can-write=true`；直达 CY 工作台显示 `workbench-denied`“无权访问该工作台”。无外联与页面脚本错误（`blockedExternal=[]`、`pageErrors=[]`）。
- **画布取帧**　通过 `/ic-001/canvas` 公开页面选中合成画布并点击当前帧 0.25s，页面 `canvas-frame-result` 显示 `frameIndex=6`、`0.25s`、`24fps`、`image/png`、64×64、247B、sha256 `c49e29b6...b7574`，canvas v2→v3、节点 1→2、边 0→1、媒体 1→2；重载后仍为 v3/2/1/2，后台画布节点读取到 `derivedAssetVersionId=av_2ff5f7e8-6083-4283-831c-127ac3777e8e` 与同一摘要/尺寸/时间。
- **交付归档**　工作台创建归档 `arc_4a450e15-f11e-4799-8b32-f5d6fdcf94c4`（日期 `2026-12-25`，key `qa-ic-live-1798223120699`，2 项，状态 complete），清单 schema `optisensus.delivery-manifest.v1`、manifest sha256 `8d94047e7cba3ab0be4447e3e56b9a45d0d54595fc06b78b467e5317fb581010`、下载清单含 2 项；点击“浏览器下载”经真实平台读授权返回 200（`https://127.0.0.1:<proxyPort>/v1/cos/grants/grt_535dc046-d81a-4fbc-8301-b3a754c4589b?...` 路径，36B，摘要 `70549c...52bd` 与源文件一致，`matchesSource=true`）；重载后归档与清单摘要一致。
- **提示词与生成快照**　创建分类/提示词并生成快照 `pref_68360329-1293-4408-843a-d6f1e2052465`（初始文本“晨雾中的湖边栈道，最初文本”）；编辑提示词到版本 2 后快照文本未变；重载后点击“读回快照”仍返回同一 referenceId 与初始文本。
- **公开/定制形态素材包对照**　按公开 0.8.6 与定制 0.8.5 字段形态构造的合成 ZIP（原版实测包 ZIP 未随仓库提供，声明为形态合成包，不宣称原版字节）：两者各含共享 MP4 的甲/乙两条视频、PNG 参考图与文本提示词，各导入 4 条；导入后立即 4 条（2 视频、1 图片）可播放/解码，重载一致；第二次导入后共 8 条、8 个独立条目 ID、4 个非空 assetVersionId，回执 `entryCount=8` 且 revision 递增，同步核对显示完成；重载后条目/回执一致；导出 `我的素材.zip`（4672B，sha256 `a009ad6d...a8ac`）含 8 assets、4 files（2 MP4、2 PNG），所有文件摘要与原合成素材一致。
- **画布归档导入/编辑/重载/导出**　将 v3 结构复用 `canvas-archive-fixture`、媒体字节替换为真实合成 MP4 与 3 个 PCM WAV 的 ZIP 导入（首次使用夹具占位文本字节触发真实平台 422 `ASSET_CONTENT_INVALID`“对象格式与声明类型不符”，替换为有效合成媒体后通过；不改产品校验）：版本 v1、6 节点/2 边/4 媒体；改名为“QA-IC 定制归档已编辑”、视口 k=0.5、背景 dots、保存至 v3；重载后版本/名称/背景不变；浏览器导出 ZIP（11439B，sha256 `a0d72414...98f2`）经 `parseImportArchive` 解析 `ready=true`、6 节点/2 连接、`viewport.k=0.5`、`backgroundMode=dots`。
- **首败与边界**　（1）s2 平台库首次只有 4/15 个迁移，`POST /v2/media/frame-jobs` 500 报 `media_executions.trace_id` 不存在；不改中台源码，用中台自身 `platform/database/dist/cli/migrate.js` 补齐 15 个迁移并重启后取帧通过。（2）真实本地重载一次等待超时，隔离重载探针与完整复跑通过，未复现产品缺陷。

## 4. 已依赖、取消迟到、素材同步、跨机导出与 Windows 复验

证据：`windows-live-result.json`、`win-personal-export.zip`、`win-canvas-export.zip`、`win-delivery-manifest.json`、`windows-01`–`windows-11` 截图。Windows（win32 x64、Node `v26.14.0`、Chromium `161.0.8219.4`）经临时 localhost TCP 中继访问 macOS 托管的同一业务/Web 服务（服务与数据库未在 Windows 重建）。

- **入口与交付**　仅画布账号登录后工作台链接仅 `ic`、可写；Windows 新建交付归档 `arc_2619b12a-f663-486f-97fc-94a20363e9c8`（2 项完成），清单下载 `win-delivery-manifest.json` 2 项，授权下载响应 200（44B，sha256 `aef615f6...e36a` 与源一致）；重载后归档与清单摘要一致。
- **提示词跨机重开**　Windows 浏览器读回 macOS 账号下由 macOS 侧创建的快照 `pref_68360329-...`，文本仍为“晨雾中的湖边栈道，最初文本”。
- **素材跨机导入/同步/导出**　Windows 导入 macOS 导出的 `live-personal-export.zip`（4672B，8 条）后，个人素材 8→16 条（视频 4→8、图片 2→4），导入当下全部视频可播放且图片已解码，回执 `entryCount=16`（revision 43）；点击同步核对显示完成；重载后 16 条不变；Windows 再导出 `win-personal-export.zip`（8592B，sha256 `266d5347...1886`），经 macOS 解析含 16 assets、8 files（4 PNG+4 MP4），8 个文件摘要全部匹配原合成素材（`videoSha`/`pngSha`）。
- **画布取帧与归档跨机**　Windows 在新建真实取帧画布 `prj_6c6e32a0-7c5f-4501-b4e8-cdf4bef283ff` 点击当前帧 0.25s，约 2.3s 成功：PNG 64×64、247B、frame 6、sha256 与 macOS 相同 `c49e29b6...b7574`，版本 v2→v3、节点 1→2、边 0→1、媒体 1→2，重载一致；导入同一 v3 合成归档（6/2/4）→改名/视口/背景编辑保存 v3→重载核对→导出 `win-canvas-export.zip`（11447B，sha256 `7f9605d8...308f6`），macOS 侧 `parseImportArchive` 校验 `ready=true`、6 节点/2 连接、k=0.5、dots。Windows 页面无外联（`blockedExternal=[]`）与脚本错误（`pageErrors=[]`），弹窗授权 URL 在证据中仅保留路径。
- **边界**　Windows 仅验证浏览器客户端（win32 Chromium）及跨机导入导出；业务 API、Web、临时 PG/Redis、平台 API/worker/本地 COS 模拟器仍托管于 macOS，未能验证 Windows 本机重建/托管，也未在 Windows 浏览器单独跑生成/复刻/深度模型提交（这些由下一节 Playwright/API 入口覆盖）。

## 5. IC-006～010 无个人模型工具核对、MCP 撤权、素材包与旁白/OCR/短人声

- **静态与运行环境**　仓库无 `codex`/`comfyui` 包依赖或产品调用（仅注释/迁移基线文字）；清理 PATH 后 `command -v codex` 为空，移除模型 API 环境变量后定向 API 54/54 通过：`canvas-assistant-http/mcp/policy`（含独立 MCP 撤权 `ASSISTANT_MCP_GRANT_REVOKED`、未授权工具/越界目标拒绝）、`image-workflow-domain/http/guards-http`、`prompts-domain`、`prompt-http`、`models-ocr`、`models-depth`、`models-depth-async`、`models-generation-async`（确定性模拟供应商，不调用个人模型工具）。
- **Web/浏览器**　Playwright batch1 覆盖 IC-006 绑定/批量同步/异步取消保留成功项/重开查单/非法绑定/只读、IC-009 分类/搜索/引用/编辑删除/生成快照读回/只读、IC-010 授权/网关/确认撤销/越界拒绝/撤权立即生效/只读隔离、IC-011 重复导入 ID 独立/共享视频删除后播放导出/回执刷新重登跨端一致/同步删除/只读；batch2 覆盖 IC-007 图片创作生成/异步/数量不符/丢回执恢复/重试、IC-008 视频创作/下载/丢回执/供应商故障/重试、IC-014 口播渲染/重渲染保留旧版/字体失败/自预览、IC-015-B 分镜识别/镜头替换/审核/导出、IC-015 复刻、IC-016 深度/取消/缺帧/接缝/超时/只读、IC-017 脚本视频/归档/重试、JM-006/010 口播提示词与尾帧、QA-FRAME 重开。均通过（44 passed）。
- **保存前后**　提示词快照在“编辑为版本 2”与重载后仍保持原快照文本（见 §3）；个人素材在导入当下、刷新、同步核对、重载与再导出前后条目/回执/哈希一致（见 §3、§4）。
- **旁白优先级**　`popost-http` 5/5 通过（含上传语音优先/混合旁白、重渲染旧摘要保留）；`ic-014-popost.spec.mts` 通过（含旁白优先级页面流程）。
- **OCR 与短人声**　`remake-plan-http` + `popost-license-http` 6/6 通过（含 OCR 正常/异常、短人声审计 `noValidVoice=true`、`speechRate=null`、取消/迟到结果与重启恢复）；`ic-015-b-remake-replica.spec.mts` 通过（页面显示语音审计与分镜）。
- **核对入口**　IC-006～010 更细的既有签收证据仍见 `evidence/IC-006.md`～`IC-010.md`；本票只做独立复跑与无个人模型工具环境核对，不改其实现。

## 6. Hypit 与口播尾帧（各自入口独立核对）

- **Hypit**　`apps/web/test/ic-013-hypit.test.mts`（5 项）与 `ic-013-hypit-browser.test.mts`（2 项，合计 7 passed）：从 `/ic-013/hypit-lab` 原始入口验证本人上传/允许链接导入与拒绝路径/未授权/凭据/重定向/超限/超时，媒体探测（`cuts.mp4` 480×270/30fps、`cfr25` 1.2s/25fps）、0.750s 命中帧 19 差异（画布帧 18）、SVML/SVS/SVRun 编译失败不发布、含中文字体 Chromium 对照预览与导出清单下载；API `hypit-source-media/svml-compile/render-export` 亦通过。**边界**：使用仓库合成 fixture 与本地浏览器/测试运行器，不是真实生产媒体链接或真实模型/COS 联调。
- **口播尾帧**　`jm-006-prompts.spec.mts` 通过（入口 `/workbench/jm/projects/.../narration`，任务生成两段提示词，第二段行显示 `narration-prompt-tail-ref-2`“引用第一段尾帧”与固定机位/光线/站位复用约束）；`jm-010-generation.spec.mts` 通过（首段 720p 生成、确认与尾帧、后续 480p、单段替换保留旧版、停止后不再派发、只读态）；API `jm-006-prompts-domain`（领域批次）与 `jm-010-generation-http`（含 `models-ocr/depth/generation` 同批 27 passed）通过。**边界**：确定性模拟供应商夹具，非真实模型计费尾帧抽帧；真实模型授权另属其他票。

## 7. 验收边界（不作为已验证声明）

1. **真实 COS 未联调**：本轮对象存储为中台 `LocalFsObjectStore` 落盘文件系统模拟器（本机临时目录），不是腾讯云 COS 或同版真实云服务；未验证真实 COS 权限/签名/分片/跨域/清理。
2. **原版素材包与完整原版回放缺口**：公开 0.8.6/定制 0.8.5 原始实测素材包 ZIP 未随仓库提供，本轮以字段形态一致、共享视频存储键一致的合成包对照；未声明原版真实素材包字节或完整原版界面逐点/回放验收；QA-FRAME 记录的 41 个原版组件点与真实 COS 边界继续保留。
3. **Windows 与真实模型边界**：Windows 只验证 Chromium 客户端（服务/数据库托管在 macOS），未在 Windows 本机重建/托管服务，也未在 Windows 浏览器单独提交生成/复刻/深度模型任务；生成/复刻/深度覆盖来自 macOS 侧 Playwright/API（模拟供应商）及真实本地画布/交付/素材/取帧链路；真实模型、付费任务与生产凭据未使用。
4. **无个人模型工具环境范围**：静态扫描 + 清理 PATH/移除模型 API 环境变量下 54 项 API 测试与既有 Playwright 复跑通过；未声称对所有历史测试或 OS 级个人工具卸载做穷尽证明。
5. **本地产品缺陷状态**：`QA-IC-DEFECT-TASK-GRANTS` 与 `QA-IC-DEFECT-WEBM-STORAGE` 均已修复并在最新双仓版本复测通过；本票保留首次失败证据，不把它们继续列为阻塞。
