# QA-SHARED · 【三个工作台】共用能力与独立运行

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-shared-r2`、分支 `work/qa-shared-r2`，基线提交 `e1fec823`（含 BASE-006 独立业务 Worker/Outbox 恢复），本票改动本地提交、未 push、未部署。环境：macOS Darwin 27.0.0 arm64、Node `v26.14.0`、pnpm `11.21.0`、TypeScript `7.0.2`、Playwright `1.66.1`、Chromium 161（headless shell 1260）与本机缓存 WebKit 2388（`~/Library/Caches/ms-playwright/webkit-2388/pw_run.sh`，Playwright 1.66.1 期望 2413 但本机未安装）；Docker context `colima-optisensus` 临时 PostgreSQL，本地 MP-003/MP-005 模拟器、内存/本地对象存储模拟与 Playwright 外联拦截。仅使用合成项目/素材/视频/截图，未读取或输出密钥，未连接真实 COS、付费模型、Seedance、生产数据库或真实服务器，未复制、导入、安装、格式化、构建或运行 `references/`，未修改其他工作树。

复跑　`DOCKER_CONTEXT=colima-optisensus OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/projects-http.test.mts apps/api/test/canvas-http.test.mts apps/api/test/canvas-projects.test.mts apps/api/test/assets-http.test.mts apps/api/test/preview-http.test.mts apps/api/test/preview-domain.test.mts apps/api/test/preview-policy.test.mts apps/api/test/permissions-http.test.mts apps/api/test/delivery-http.test.mts apps/api/test/delivery-domain.test.mts apps/api/test/drafts-http.test.mts apps/api/test/jm-016-recycle-http.test.mts`；`DOCKER_CONTEXT=colima-optisensus OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/qa-policy-*.test.mts apps/api/test/frame-studio-policy.test.mts apps/api/test/jm-transcription-policy.test.mts apps/api/test/models-*.test.mts apps/api/test/canvas-archive*.test.mts apps/api/test/editor-delivery-*.test.mts apps/api/test/book-pdf.test.mts apps/api/test/personal-assets-http.test.mts apps/api/test/library-http.test.mts apps/api/test/project-history-http*.test.mts packages/storage-driver/test/storage-driver*.test.mts`；`DOCKER_CONTEXT=colima-optisensus OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/worker-tasks.test.mts apps/api/test/worker-recovery.test.mts apps/api/test/worker-rebind.test.mts apps/api/test/worker-outbox.test.mts apps/api/test/worker-media.test.mts`；`node tools/dev/node-test.mts --test-timeout=180000 --test-concurrency=1 apps/api/test/qa-shared-isolation-http.test.mts apps/api/test/qa-shared-agent-gateway.test.mts apps/web/test/qa-shared-preview-browser.test.mts apps/web/test/qa-shared-worker-browser.test.mts`；`apps/web` 下 `DOCKER_CONTEXT=colima-optisensus pnpm exec playwright test -c playwright.config.mts --reporter=line` 执行 `permissions.spec.mts`、`sh-004-models.spec.mts`、`sh-005-workflows.spec.mts`、`delivery.spec.mts`、`drafts.spec.mts`、`ic-001b-canvas-archive.spec.mts`、`jm-016-recycle.spec.mts`、`jm-015-draft-reuse.spec.mts`、`frame-studio.spec.mts`；`node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000` 执行 `test/sh-002-preview-browser.test.mts`、`test/cy-016-delivery-browser.test.mts`；`pnpm --filter @optisensus/web exec playwright test test/qa-frame-reopen.spec.mts test/jm-004-transcription.spec.mts`；`pnpm check`；`pnpm architecture --fitness`；`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`；`pnpm build:business`；`git diff --check`；`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py`。

结果　本地合成/模拟验收与代码门禁全部通过，但工单保留 `in-progress`：QA-JM 仍为 `in-progress`（缺真实 Seedance 凭据、无 `video.generate` 档案、ENG-RIGHTS 未放行即梦正式接口/真人资料，无法用模拟替代），且未在真实 Windows/无独显物理设备上验证。本次实测：既有 API 回归 Group A 59/59、Group B 110/110、Worker 23/23（均退出 0）；Web Playwright 三批 26 + 5 + 2 项及独立浏览器测试 sh-002、cy-016 全部通过；新增 QA-SHARED 定向套件 5/5 通过；`pnpm check` 通过（JS/TS 3527 个、Python 10 个、TS 7.0.2、3 项契约 KEPT）；`pnpm architecture --fitness` 通过（28 项、`newDebt=0`）；`pnpm build:business` 通过；MP-002/MP-003/V2/V3/MP-005/MP-006 contracts 6 项一致；`git diff --check` 通过；`python3 -B docs/check.py` 通过（144 项归属唯一、105 张工单、66 个功能编号）。未改动产品源码，无门禁绕过或预期放宽。

## 验收覆盖

### 1. 同名工程改名、删除、恢复、导出；关闭工作台；双引擎预览与原片保护

- `qa-shared-isolation-http.test.mts` 2/2：在 IC/CY/JM 同一工作空间、同一账号下建立同名工程/素材/归档，分别改名与导出三类允许的 JSON 交付项（IC `scene`、CY `project`、JM `draft`，文件名均为 `同名导出.json`），校验授权下载字节与 SHA-256、归档 ID/摘要互异及跨工作台访问 403 `PROJECT_FORBIDDEN` 无元数据泄露；分别删除/恢复 IC 画布（导出包重新导入恢复，内容与节点边媒体一致，仅 `autoTitlePending` 由 true 归一为 false）、CY 图鉴 clip、JM 任务（回收站与恢复后版本/原内容/历史保持），以及 IC 素材删除后以同名重新上传新素材；每一步校验其他工作台快照不变。
- 依次关闭 CY→IC 时，IC/CY/JM 原片与交付归档的 `asset_ref_holds` 均保留 2 条（`asset:` 与 `ref:` 持有及 `delivery:` 持有）不自动释放；剩余 JM 可继续读取原片与归档、修改工程、追加素材及创建归档；重新开通 CY/IC 生成新 `ownerNamespace`，旧工程与旧内容不可见，JM 结果/持有/历史不变。
- 真实浏览器双引擎：`qa-shared-preview-browser.test.mts` 在 Chromium 与 WebKit 分别真实打开同一套 Web 预览页；先通过 UI/API 依次关闭 CY、JM，校验可见工作台仅 IC、对应工程 403 `WORKBENCH_FORBIDDEN` 且原片持有不变；预览按 4K 旋转/VFR 时间映射生成代理（展示尺寸 1280×720 限制、时长与播放进度推进、`readyState≥2`），导出说明 `uses-original=true` 且 `originalVersionId` 为原片版本、`proxyVersionId` 非原片版本；清理租约后代理条目移除但原片仍 ready、持有不变，按原片申请读取授权成功且仅能导出原片，代理版本冒充原片申请读取授权返回 403 `ASSET_VERSION_FORBIDDEN`；外联拦截列表为空。截图：`qa-shared/chromium-01-preview-ready-original-protection.png`、`qa-shared/chromium-02-preview-cleanup-original-intact.png`、`qa-shared/webkit-01-preview-ready-original-protection.png`、`qa-shared/webkit-02-preview-cleanup-original-intact.png`。

### 2. 关闭模块不丢持有、单模块回退、中台离线降级

- 关闭/回退覆盖见上：关闭 CY、IC 后平台持有不释放，JM 结果与历史保持；重新开通命名空间隔离不污染其他工作台。
- 中台离线按授权边界降级：既有 `drafts-http.test.mts`、Web `drafts.spec.mts` 实测断开中台后保存文字与已持有引用、历史版本与待确认不发布/不渲染，恢复后对账幂等补登；授权过期暂停播放/下载且不重新申请短时授权，重新授权恢复；对象待删除或缺失提示重新选择且不进入渲染；草稿跨空间/项目隔离、只读成员可读不可写。

### 3. 禁用 Agent 直连网关、关闭浏览器后 Worker 终态、未上传文件重新选择

- `qa-shared-agent-gateway.test.mts` 1/1：将 Agent 指向返回 503 的本地 loopback 探针，IC/CY/JM 固定流程分别直接向 MP-005 模型网关发起图片生成（16:9、1:1、9:16），均返回 202、`invocation.status=succeeded`、固定画像/模型、1 个产物与 1 次登记，模拟器新增 3 次 `POST /v1/models/invocations`，Agent 探针 0 命中，证明固定流程不依赖 Agent。
- `qa-shared-worker-browser.test.mts` 1/1（真实浏览器 + 独立业务 Worker）：真实页面提交取帧任务后立即关闭浏览器，任务仍为 `accepted`（未终态）且平台模拟执行推进到 `succeeded`；页面关闭后启动独立业务 Worker 自动接管对账并推进到终态 `succeeded`，`progress=100`、`attempts=1`、验图 `verified=true`、登记 `registered=true` 且平台产物版本与输出对象版本一致、输出 JPEG 1280×720（43ms/精确 PTS）、预算结算与用量（费用 360、时长 1200）正确，事件 `output_verified`/`output_registered`/`budget_settled`/`terminal succeeded` 各 1 且无 `output_rejected`；全新浏览器重开历史列表可见终态与验图/登记状态，无错误、外联拦截为空。截图：`qa-shared/worker-01-reopened-job-succeeded.png`。另 `worker-*.test.mts` 23/23 覆盖 Outbox 释放、租约接管、并发不重复、重启恢复、取消与审批等待、限流重试等。
- 未上传文件重新选择：既有 `frame-studio.spec.mts`（4 项）实测上传中断续传、同名新版本、非法 PTS/缺失回调阻止提交与重新选择；`drafts` 离线/缺失对象流实测重新选择并在新版本重选后恢复渲染发布；`qa-frame-reopen.spec.mts` 覆盖跨机重开与后台逐单对账。

### 4. 三类入口、策略、权限、模型缓存及导出格式回归

- 三类入口与策略：`qa-policy-*.test.mts`、`frame-studio-policy.test.mts`、`jm-transcription-policy.test.mts`、`models-*.test.mts`、`permissions-http.test.mts`、Web `permissions.spec.mts`/`sh-004-models.spec.mts`/`sh-005-workflows.spec.mts` 覆盖角色/开通范围/共享模型目录/固定版本与工作流恢复策略。
- 权限与模型缓存：`permissions-http.test.mts` 与 UI 权限回归覆盖四类身份仅见已开通工作台与所属项目、越权与篡改拒绝、撤权立即生效；`models-shared-catalog-c-http.test.mts`、`models-generation.test.mts` 与 `review`/预览缓存用例覆盖共享目录隔离、版本固定、幂等重绑、同用户缓存作用域复用与越权失效。
- 导出格式：`canvas-archive*.test.mts`、`editor-delivery-*.test.mts`、`book-pdf.test.mts`、`library-http.test.mts`、`project-history-http*.test.mts`、`storage-driver*.test.mts` 与 Web `delivery.spec.mts`、`ic-001b-canvas-archive.spec.mts`、`jm-016-recycle.spec.mts`、`jm-015-draft-reuse.spec.mts`、`jm-004-transcription.spec.mts`、`cy-016-delivery-browser.test.mts` 覆盖画布/工程/图书/成片/字幕/归档 ZIP/交付清单摘要与授权下载格式、跨工作台与跨空间拒绝、回收与恢复。

## 首次失败与修复

1. `qa-shared-agent-gateway.test.mts` 首败：三工作台使用相同生成参数产生相同产物摘要，MP-005 模拟器返回同一 `platformVersionId`，第二个工作台登记触发全局 `assetVersionLink` 唯一冲突 500；调整为三工作台分别使用 16:9/1:1/9:16，复跑 1/1。属测试输入/模拟器夹具冲突，非产品缺陷。
2. `qa-shared-isolation-http.test.mts` 首败四处：三工作台交付项都用 `image` 被 `DELIVERY_KIND_MISMATCH` 拒绝，改为各自允许的 JSON 类型；`GALLERY_NOT_CONFIGURED` 因 `api-http-test-env.mts` 漏传 `OPTISENSUS_GALLERY_DATABASE_URL`，补齐测试环境变量；画布导入恢复后 `autoTitlePending` 由 true 归一为 false，按真实语义断言并单独校验节点/边/媒体；关闭工作台后访问 IC/CY 记录接口返回 403，改为关闭后校验 JM 仍可读与重开新命名空间隔离。修正后 2/2。
3. `qa-shared-preview-browser.test.mts` 首败：Playwright 1.66.1 默认等待本机不存在的 `webkit-2413`；新增 `launchWebkit()` 优先默认启动、失败则选取缓存 `webkit-*/pw_run.sh` 作为 `executablePath`（本机命中 2388）后 Chromium 与 WebKit 双引擎各自通过。属本机浏览器缓存版本差异，未改产品。
4. `qa-shared-worker-browser.test.mts` 首败：重开 helper 通过 URL 追加 `jobId`，页面仅显示“尚未提交取帧任务”；真实页面通过历史列表重开（`studio-history-refresh` 后点击 `studio-history-open[data-job-id]`），修正测试入口后 1/1。属测试入口假设错误，非产品缺陷。
5. 质量门禁首败：`pnpm check` 报 9 个新增文件 Oxfmt 未格式化及 `qa-shared-shared-setup.mts:207` 未使用变量 `group`；`pnpm architecture --fitness` 报 `newDebt=3`（`frame-studio-web-services.mts` `stopStudioResources` 复杂度 11、`qa-shared-closure-checks.mts` `verifyWorkbenchClosureScenario` 61 行、`qa-shared-worker-browser.test.mts` 测试回调 64 行）。仅对本票文件执行定向 `pnpm fix`、删除未使用变量、抽取 `settle`/`stopWorkers`、`closeCyThenIc`、`submitAcceptedJob`/`reopenInFreshBrowser`，复跑 `pnpm check` 退出 0、`pnpm architecture --fitness` `newDebt=0`，并复跑全部新增测试与 `frame-studio.spec.mts`，未降低阈值或改预期。
6. 早期将 `jm-004-transcription.spec.mts` 误交给 `node-test` 运行失败；改用 Playwright 正确入口复跑 2/2 通过，非产品缺陷。
7. `python3 -B docs/check.py` 在工单改为 `in-progress` 后首败：`QA-SHARED 前置未完成 QA-JM`。原因是 QA-JM 仍 `in-progress` 且无检查点，按项目规则其属于最终签收条件而非开工条件；将 QA-JM 从 `Blocked by` 移至 `**签收前置**`（未移除依赖、未改 in-progress、未伪造检查点），用 `python3 docs/check_tickets.py --write` 重生成 `ownership.md`/`ticket-plan.md` 后 `docs/check.py` 退出 0；QA-JM 未完成仍阻止 QA-SHARED 改 done。

## 覆盖边界与缺口

- **外部阻断**：`QA-JM` 仍 `in-progress`：无真实 Seedance 凭据、无 `video.generate` 档案、ENG-RIGHTS 未放行即梦正式接口与真人资料；真实 Seedance 与正式 JM 付费/真人链路未实测，不能以本地模拟替代。QA-SHARED 已把 QA-JM 列为 `签收前置` 并保留 `in-progress`，不勾选完成项。其他前置 `ENG-OFF`、`QA-APP`、`QA-CY`、`QA-IC` 均为 `done`。
- **真实设备差异**：上节首次离线复验时只实测 macOS Chromium 161 与 WebKit 2388（WebKit 为缓存版本 2388 而非期望的 2413），当时未覆盖 Windows 无独显设备。该缺口已由文末[最终设备矩阵复验](#本轮最终设备矩阵复验2026-12-26)补齐：macOS 为 Apple M5 Pro 集成显卡，Windows 为 Intel Iris Xe 无独显物理机，Chrome 160 与 Edge 159 均实跑通过。
- **环境边界**：仅本地合成数据、本地模拟器与临时数据库；未使用真实 COS、付费模型、Seedance、生产凭据或私人素材；未修改 `references/`、主工作树或其他 worktree；未 push、未部署、未创建 PR。

## 本轮离线复验

2026-12-26（UTC−08:00），Codex 在当前主工作树复跑。**348/348 通过，另做 1 次未上传文件重选复验。QA-SHARED 保持 `in-progress`。** 上文保留原工作树历史，签收前置与设备缺口以本节为准。

| 仓库 | `git rev-parse HEAD` | 本次用途 |
|---|---|---|
| Optisensus | `f00bb911fdc9230b9722fb49f487787f8bc2df2f` | 重建数据库包、API、Web，运行本机测试 |
| tc-agent-runtime | `b1dc0579cd4d68cb12eea756567163c2d623f570` | 只读比对契约，未启动该仓服务 |

两仓分别运行 `git worktree list --porcelain` 和 `git status -sb`。开跑时各只有 `~/Desktop/optisensus`、`~/Desktop/tc-agent-runtime` 主工作树，均为 `feature/sunwentong` 且干净。收尾时另见 QA-RUNTIME 文档并行改动，未纳入本票。环境为 macOS Darwin 27.0.0 arm64、Node 26.14.0、pnpm 11.21.0、Playwright 1.66.1、Chromium 161.0.8219.4、WebKit 缓存 2388（默认 2413 缺失）。只用合成素材、临时 PostgreSQL、本机中台与存储模拟器，浏览器拦截外联。未调用真实模型、COS 或远程设备。

### 运行与耗时

根目录 zsh，单批外层限时 295 秒。下列耗时按命令墙钟计，部分批次并行。环境、构建及契约均退出 0。重建前 A 组预跑 30/30（40.355 秒），旧构建未计入总数。

```sh
export DOCKER_CONTEXT=colima-optisensus
pnpm run doctor                                      # 0.530 s
NEXT_TELEMETRY_DISABLED=1 npm_config_offline=true pnpm build:business  # 3.587 s
pnpm contract:compare ../tc-agent-runtime/platform   # 0.246 s，MP-002、003、003-V2、003-V3、005、006 一致
export OPTISENSUS_TEST_REPORTER=spec
run_shared_tests() { node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 "$@"; }
run_shared_tests apps/api/test/qa-shared-*.test.mts apps/api/test/drafts-http.test.mts apps/api/test/permissions-http.test.mts apps/api/test/preview-{domain,policy,http}.test.mts
run_shared_tests apps/api/test/worker-*.test.mts
run_shared_tests apps/api/test/{delivery-*,canvas-archive*,editor-delivery-*,book-pdf,library-http,project-history-http*}.test.mts packages/storage-driver/test/storage-driver*.test.mts
run_shared_tests apps/api/test/{qa-policy-*,frame-studio-policy,jm-transcription-policy,models-*}.test.mts

# 复跑写法合并两种截图目录重定向，sh-007 仅用于 Playwright 批次，避免覆盖其他工单和本票原图。
(
  export QA_OUT="$(mktemp -d)" QA_SHARED_WINDOWS=0 NEXT_TELEMETRY_DISABLED=1
  redirect='
    import path from "node:path"
    import { syncBuiltinESMExports } from "node:module"
    const resolve = path.resolve
    path.resolve = (...args) => {
      const target = resolve(...args)
      const marker = "/.scratch/delivery/evidence/"
      if (target.endsWith("/.cache/sh-007")) return resolve(process.env.QA_OUT, "sh-007")
      return target.includes(marker) ? resolve(process.env.QA_OUT, target.split(marker)[1]) : target
    }
    syncBuiltinESMExports()'
  export NODE_OPTIONS="--import=data:text/javascript,$(node -p 'encodeURIComponent(process.argv[1])' "$redirect")"
  run_shared_tests apps/web/test/qa-shared-{preview,worker}-browser.test.mts
  run_shared_tests apps/web/test/{cy-016-delivery,sh-002-preview}-browser.test.mts
  pnpm -C apps/web exec playwright test -c playwright.config.mts --reporter=list --output="$QA_OUT/pw-g" test/{delivery,drafts,ic-001b-canvas-archive,jm-004-transcription,frame-studio}.spec.mts
  pnpm -C apps/web exec playwright test -c playwright.config.mts --reporter=list --output="$QA_OUT/pw-h" test/{sh-004-models,sh-005-workflows}.spec.mts
)
```

| 按上方顺序 | 通过 | 秒 | 观察结果（各批退出 0，无跳过） |
|---|---:|---:|---|
| A 共享与授权 | 30/30 | 46.562 | 同名改名、IC 画布导入恢复、CY 片段与 JM 任务回收恢复、三种 JSON 下载摘要隔离。关闭 CY→IC 保留持有，重开命名空间更换，JM 仍有 2 项素材和 2 份归档。禁用 Agent 后三台直达模拟网关。离线草稿待确认不发布，授权过期停止播放下载 |
| B 后台任务 | 55/55 | 138.113 | 租约接管、并发去重、Outbox 释放、丢回执重绑、取消、重启、结算回滚与补偿 |
| C 导出与存储 | 83/83 | 98.141 | 画布 ZIP 导入导出、图书 PDF、MP4/SRT/工程 ZIP、清单摘要、授权续签、历史引用保护 |
| D 策略与模型 | 154/154 | 233.872 | 项目与角色拒绝、模型版本固定、跨用户缓存隔离、撤权失效与缓存损坏重建 |
| E 本票浏览器 | 2/2 | 28.738 | 双引擎合计 1 项，关页后独立 Worker 1 项 |
| F CY-016、SH-002 | 2/2 | 28.690 | 对自动剪辑与图书交接的下载件核对 H.264/AAC、字幕、工程包及历史摘要。另验变帧率、缺帧提示与代理清理 |
| G 交付与恢复 | 15/15 | 118.274 | 三台交付、离线引用重选、画布往返、转写校订与备份、分片中断续传 |
| H 模型与工作流 | 7/7 | 32.026 | 共享目录回退、只读限制、审批等待及按失败节点恢复 |

**原片与任务实测**　依次关闭 CY、JM 后仅 IC 可见，关闭入口返回 403。Chromium、WebKit 都能播放 404×720 代理，代理冒充原片申请授权返回 403。清理前后原片持有不变，授权回读 SHA-256 与合成原片一致。取帧关页前后均为 `accepted`，独立 Worker 接管后 `succeeded`，进度 100%，尝试 1 次。JPEG 1280×720，保存时间 0.042 秒，验图、登记、结算与终态事件各 1 次，新浏览器从历史重开可见。留存[Chromium 播放](qa-shared/f00bb911/chromium-01-preview-ready-original-protection.png)、[WebKit 清理](qa-shared/f00bb911/webkit-02-preview-cleanup-original-intact.png)、[重开任务](qa-shared/f00bb911/worker-01-reopened-job-succeeded.png)三张合成截图。

**补测首败与复核**　从 `apps/web` 用 `DOCKER_CONTEXT=colima-optisensus node --input-type=module` 标准输入执行一次性 Playwright 检查（限时 120 秒）。首轮退出 1（12.863 秒），我误用 `platform.uploads` 统计源片。检查 `apps/api/test/support/frame-studio-platform-execution.mts:209` 确认该数组只记执行输出。改查存储请求与工程素材，复跑退出 0（10.521 秒）。用 `startFrameStudioWebServices`、`blockExternal` 和 `openStudio` 打开取帧页，选择 `clipA` 后不上传即关闭 Chromium。全新浏览器重登时文件框为空、上传按钮禁用、项目素材和 `POST /v1/storage/uploads` 均为 0。用 `uploadSourceViaUi` 重选同片后两者均为 1，页面版本与素材 API 一致，摘要等于 `clipA.sha256`，取帧输出仍为 0，外联拦截列表为空。未改仓内断言或产品。

### 证据时效与签收

- 原 QA-SHARED 为 `e1fec823` 基线，历史截图随 `9c9cd9d9` 入库。[UI-001](UI-001.md) 记录 `6fcb2200` 加当时未提交修复，macOS、Windows 基线文件最后更新分别在 `93835897`、`c6494b57`。这些提交只定位历史材料。
- [QA-IC](QA-IC.md) 记录 `a6029d69` 加 `548e7044`、`05cf79a8`，中台 `254c672c`。[QA-FRAME](QA-FRAME.md) 为 `0ce638b7` 加 `49b8a22f`，中台 `254c672c`。[QA-CY](QA-CY.md) 基于 `986cd3a8` 加当时修复，中台记录 `a4883bf2`。两端画布、取帧和跨机续编均非本轮版本。仓内 `8be791ed` 增加 Windows 入口，未找到本轮对应的 Chrome/Edge 执行记录。未设置 `QA_SHARED_WINDOWS=1`，无两端无独显配置、硬件解码、驱动合成与字体差异实测。须在最终双仓版本上补真实联调和设备复验。
- ENG-OFF、QA-APP、QA-CY、QA-IC 为 `done`。[QA-JM](../issues/QA-JM.md) 是签收前置，仍为 `in-progress`。既有 [HappyWan 纯文本视频](QA-AI/happywan-smoke-20261226.json) 只覆盖一次非真人样例，口播、带看完整请求与参考传递、真人授权、音色和无水印条件待核。本轮未新增线上业务验收。

## 本轮最终设备矩阵复验（2026-12-26）

**版本**　Optisensus 工作树 `ebaf8361d679d013f49513653732cc93af91bf5f` 加本节 Windows 测试驱动修复；`git diff --name-only f00bb911..HEAD -- apps/api/src apps/web/app apps/web/lib packages infrastructure tools contracts` 为空，产品源码与 348/348 离线复验时一致。tc-agent-runtime 仍为 `b1dc0579cd4d68cb12eea756567163c2d623f570`，本轮只使用本机模拟器、临时 PostgreSQL 和既有契约。

### 设备矩阵

| 端 | 硬件与系统 | 浏览器 | 结果 |
|---|---|---|---|
| 本机 macOS | Mac mini Mac17,16，Apple M5 Pro 16 核集成显卡（无独显），64 GB，macOS 27.0 / Darwin 27.0.0 arm64，Node 26.14.0、pnpm 11.21.0 | Chromium 161.0.8219.4、缓存 WebKit 2388 | 关闭 CY/JM 后仅 IC 可见；4K 旋转/VFR 代理展示 404×720、可播放并推进时间；释放租约并清理代理后原片仍 ready、持有不变、摘要一致；代理版本冒充原片申请授权返回 403；外联拦截为空 |
| Windows `sunlan` | Lenovo 82SH，Intel Core i5-1240P，16 GB，Windows 11 Pro 10.0.26300.9974 x64，Intel Iris Xe Graphics 驱动 31.0.101.4255（1 GiB）加 GameViewer 虚拟显示适配器，无独显；Node v26.14.0、pnpm 11.21.0 | Chrome 160.0.8195.45、Edge 159.0.4402.78 | 两浏览器均断言 `navigator.platform=Win32`；完整通过关闭工作台、预览播放、原片保护、代理清理和权限拒绝；结束后浏览器进程 0、`qa-windows-*` 临时目录 0 |

Windows 编解码探针：Chrome 与 Edge 对 `video/mp4; codecs="avc1.42E01E"` 均返回 `canPlayType=probably`，`MediaCapabilities.decodingInfo` 返回 `supported=true`、`smooth=true`、`powerEfficient=false`。Chrome WebGL 返回 `ANGLE (Intel, Intel(R) Iris(R) Xe Graphics ... Direct3D11 ...)`；Edge 无头模式未返回 WebGL debug renderer。以上只证明该无独显物理机可预览播放与原片保护，不将 `powerEfficient=false` 或 Edge 无头模式写成硬件视频解码卸载。

### 复跑命令与结果

```sh
export DOCKER_CONTEXT=colima-optisensus NEXT_TELEMETRY_DISABLED=1 OPTISENSUS_TEST_REPORTER=spec
QA_SHARED_WINDOWS=1 node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 apps/web/test/qa-shared-preview-browser.test.mts
# 1/1 通过，13.37 秒；Chrome 160.0.8195.45 与 Edge 159.0.4402.78 各完成一遍完整流程
QA_SHARED_WINDOWS=0 node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 apps/web/test/qa-shared-preview-browser.test.mts
# 1/1 通过，9.06 秒；Chromium 161 与 WebKit 2388
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/qa-shared-isolation-http.test.mts apps/api/test/qa-shared-agent-gateway.test.mts apps/web/test/qa-shared-worker-browser.test.mts apps/web/test/qa-windows-browser.test.mts
# 13/13 通过，29.92 秒；含新增 Windows 驱动退出回归
```

定向 13/13 的实际输出核对：三类工作台同名改名/删除/恢复/导出互不影响；依次关闭 CY→IC 后持有保留，重新开通命名空间不同，JM 仍有 2 项素材与 2 份归档；禁用 Agent 探针 0 命中并直达模拟模型网关；真实浏览器提交取帧任务后立即关页，任务保持 `accepted`，独立业务 Worker 接管后到 `succeeded` 且新浏览器重开可见。

### 首败与根因修复

Windows 首次执行时 Chrome 的预览、播放、清理和原片保护全部通过，随后在 `withWindowsBrowser` 收尾报 `Windows chrome 清理会话失败`。根因是测试驱动把 CDP 正常关闭触发的浏览器 `exit(0)` 一律交给 `fail()` 退出 1；产品代码、浏览器清理和临时目录均正常。新增单测“模拟浏览器正常退出时按成功收口并清理临时目录”，将 `qa-windows-browser-driver.mts` 的退出处理改为退出码 0 调用 `stop(0)`、非 0 仍失败；定向 9 项及 Chrome/Edge 全流程复跑通过。未改产品行为、预期或门禁。

### 截图与结论

- Windows Chrome：[预览与保护](qa-shared/windows-chrome-01-preview-ready-original-protection.png)、[清理后原片保持](qa-shared/windows-chrome-02-preview-cleanup-original-intact.png)
- Windows Edge：[预览与保护](qa-shared/windows-edge-01-preview-ready-original-protection.png)、[清理后原片保持](qa-shared/windows-edge-02-preview-cleanup-original-intact.png)
- macOS 当前版本：[Chromium 预览](qa-shared/chromium-01-preview-ready-original-protection.png)、[WebKit 清理后原片](qa-shared/webkit-02-preview-cleanup-original-intact.png)、[关页后 Worker 重开](qa-shared/worker-01-reopened-job-succeeded.png)

QA-SHARED 的三项验收行为在当前产品代码和两端无独显设备上均已实测通过。仍保持 `in-progress`，原因只剩签收前置 [QA-JM](../issues/QA-JM.md)：真实视频接口、真人/音色授权与真实 COS 未闭环，本票不代替 QA-JM 签收。

## 未提交工作树定向复核

2026-12-26（洛杉矶），`/Users/tongchong/Desktop/optisensus`，`feature/sunwentong`，HEAD `b6b26f3aebd22fd8dbfcc1af18d8d51fb1b14055` 加未提交及未跟踪源码。**本轮去重 174/175 通过，IC 导航断言失败，QA-SHARED 保持 in-progress。** [QA-JM](../issues/QA-JM.md) 仍缺真实视频接口、真人及音色授权和真实 COS。

首轮构建后并行改动涉及 `task-cancel-attempts.ts`、`task-store.ts`，第二次重建后复跑取消、恢复及本票核心。第二次构建前后至复跑结束，以下 2405 个文件的合并 SHA-256 均为 `54f8ccfea291c16976d36b526158c2649c54168377664a1fe2f14f8101797ca4`。按 `git ls-files -co --exclude-standard -- apps/api/src apps/web/app apps/web/lib packages/database/src contracts` 取现存文件，路径字节排序去重，依次拼接路径、NUL 和内容 SHA-256 原始字节后取摘要。

### 执行与结果

按 pstack 行为测试原则和 verify-optisensus 公开入口复核。Node 26.14.0、pnpm 11.21.0，本机 Colima 临时 PostgreSQL、合成素材、本地网关及存储模拟、浏览器外联拦截。根目录 zsh，清空继承环境后保留 HOME、PATH、TMPDIR，每条经 `rtk proxy` 和 `perl -e 'alarm 295; exec @ARGV'` 限时。浏览器批次沿用上文「运行与耗时」的 redirect 和 NODE_OPTIONS，仅重定向截图，首轮 QA_OUT 为 `/tmp/qa-shared.e23aBas2`，复跑为其 `recheck` 子目录。日志与截图只作本机临时证据。

```sh
export DOCKER_CONTEXT=colima-optisensus NEXT_TELEMETRY_DISABLED=1 npm_config_offline=true OPTISENSUS_TEST_REPORTER=spec QA_SHARED_WINDOWS=0
pnpm run doctor  # 0
pnpm build:business  # 0
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/qa-shared-*.test.mts apps/api/test/drafts-http.test.mts apps/api/test/permissions-http.test.mts apps/api/test/preview-{domain,policy,http}.test.mts  # 0，30/30
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/worker-*.test.mts apps/api/test/{qa-runtime-deferred-lookup-http,tasks-policy-cancel-http,frame-jobs-recovery-http}.test.mts  # 0，67/67
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/{models-shared-catalog-c*,models-admin-boundary,models-generation,models-guards,qa-policy-*,frame-studio-policy,jm-transcription-policy}.test.mts  # 0，54/54
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/web/test/qa-shared-{preview,worker}-browser.test.mts  # 0，2/2
pnpm -C apps/web exec playwright test -c playwright.config.mts --reporter=list --output=/tmp/qa-shared.e23aBas2/pw test/{permissions,sh-004-models,sh-005-workflows,drafts,frame-studio}.spec.mts  # 1，17 通过，1 失败，4 未执行
pnpm build:business  # 0
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/{worker-tasks,worker-outbox,worker-recovery,qa-runtime-deferred-lookup-http,tasks-policy-cancel-http,frame-jobs-recovery-http}.test.mts  # 0，37/37
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/api/test/qa-shared-*.test.mts apps/web/test/qa-shared-{preview,worker}-browser.test.mts  # 0，5/5
pnpm -C apps/web exec playwright test -c playwright.config.mts --reporter=list --output=/tmp/qa-shared.e23aBas2/ic test/permissions.spec.mts -g 'ic 从总览'  # 1，最小复现，0/1
pnpm -C apps/web exec playwright test -c playwright.config.mts --reporter=list --output=/tmp/qa-shared.e23aBas2/rest test/permissions.spec.mts -g 'cy 从总览|jm 从总览|多工作台账号|PL-001'  # 0，补跑 4/4
```

- IC、CY、JM 同名改名、删除恢复及导出隔离通过。依次关闭 CY、IC 后持有保留，重开命名空间不同，JM 仍有 2 项素材和 2 份归档。禁用 Agent 后探针 0 命中，模拟 MP-005 收到 3 次生成。
- Chromium 与 WebKit 均播放 404×720 代理，清理后原片持有和回读摘要一致，代理冒充原片返回 403。复跑任务 `tsk_968e7da8-86fd-4e02-b342-aeb5a109c6e8` 关闭浏览器前后均为 accepted，独立 Worker PID 56083 推进到 succeeded，新浏览器重开可见，验图、登记、结算和终态各一次。
- 共享目录跨命名空间可用，调用、取消、幂等键与成员缓存隔离，角色降级拒绝复用。模型版本固定、普通成员越权拒绝、离线草稿授权过期停播停下载、缺失引用重选、只读限制及工作流恢复通过。

### 首败与组合复用

Web 首败及重建后单例复现均在 `apps/web/test/permissions.spec.mts:44`。IC 账号从总览进入项目，`apps/web/test/support/permissions-web-creation.mts:54` 校验 `detail-project-item` 下的 `details a`，预期 2、实际 3。Playwright trace 的页面快照含「Hypit 视频复刻」「脚本视频」「Popost 场景」。`apps/web/app/workbench/[workbench]/project-links.ts:13` 新增 hypit，测试第 20 行的 IC 目的地清单只列后两项。失败发生在逐入口导航前，IC 后续授权断言未执行。串行中断的 CY、JM、移动端和邀请撤权另跑均通过。保留原断言及产品代码。

首轮 Node 153/153，加补齐后的 Web 21/22。第二轮 37 和 5 项重验、IC 单例复现均去重。上文 `f00bb911` 的 348/348 复用 A、E、H 的覆盖设计，B、D、G 按影响选跑并增测取消补偿、延迟查单及权限。C、F 的完整导出存储与媒体交接、其余未复跑用例、未上传文件关页重选补测及后续 Windows 设备矩阵仅作历史证据。旧总数单列，本轮只覆盖本机定向范围。

## IC 导航回归修复与复验（2026-12-27）

首败根因保持原样记录：`apps/web/app/workbench/[workbench]/project-links.ts` 已为 IC 增加「Hypit 视频复刻」入口，权限用例仍按旧版只列「脚本视频」「Popost 场景」，导致 `apps/web/test/support/permissions-web-creation.mts` 对入口数的断言 `2` 与实际 `3` 不符。产品行为与 Hypit 页面正常，未改产品代码或放宽权限断言。

修复仅更新测试夹具中的公开页面验收：IC 入口预期纳入 Hypit；进入后验证 URL 中的工作台、项目和工作空间，验证项目名、`Hypit 视频复刻` 标题与可写「上传视频」控件，并通过页面可见的「返回工作台」链接回总览。既有 CY、JM、多工作台与邀请撤权流程继续运行。

```sh
pnpm -C apps/web exec playwright test -c playwright.config.mts test/permissions.spec.mts -g 'ic 从总览'
# 复跑 1/1 通过，13.3 秒，退出 0
pnpm -C apps/web exec playwright test -c playwright.config.mts test/permissions.spec.mts
# 完整权限套件 6/6 通过，30.2 秒，退出 0
pnpm fix apps/web/test/support/permissions-web-creation.mts
# Oxlint、Oxfmt 与 TS 7 检查通过，全工作区 JS/TS 4234 个、Python 10 个，退出 0
git diff --check
# 退出 0
```

本票当前可执行范围和浏览器权限回归均通过；[QA-JM](../issues/QA-JM.md) 仍因真实视频接口、真人/音色授权和真实 COS 未闭环保持 `in-progress`，因此 QA-SHARED 保持 `in-progress`，不以本轮本地结果替代外部签收。

## 2026-12-27 三台隔离与四浏览器复验

版本　业务 `a3e8c699` 增加 7 条跨工作台用例，`2a1d96bc` 修正测试启动失败的回收路径。预览组使用 `51b8b47e` 的产品代码并补入后者两份测试文件。设备为本机 macOS 和 sunlan 上的 Windows。账号、视频、订单和对象服务均为合成或本地模拟。

- 归档同名、个人素材、图书草稿、共享模板、审批、回收站恢复和模型原单 7/7 通过。跨台读写拒绝，降权后旧审批与恢复按钮均为 403。同空间、同模型、同键三台独立，停用一台不影响另两台。重开后旧单不可见。
- 预先取得的下载地址在有效期内仍能发起请求。两轮撤权后详情 403，旧地址能读到原 20 字节，过期后旧地址与续签均为 403。中台 `b55e6433` 的 `storage/config.ts` 默认读授权 30 秒，`storage/read-grants.ts` 发行及续签受 `MAX_GRANT_TTL_MS` 60 秒限制。验收边界为撤权后不再签发，旧链接最多保留 1 分钟，未承诺中止已开始的传输。
- Windows 首轮在浏览器启动前遇到临时 PostgreSQL 回环端口拒绝连接，三个已监听的本机模拟服务仍未退出。注入数据库启动失败稳定复现残留 3 个监听。现每取得一个资源即登记回收，失败路径残留为 0，保留原始异常。锁定测试文件复验，Chrome 160.0.8195.45 与 Edge 159.0.4402.78 组 2/2，Chromium 与 WebKit 组 2/2。每组各含同一条启动失败回归。关闭网页后台取帧及驱动组 10/10。[Edge 清理后原版本仍可用](qa-shared/r7/edge-cleanup.png)。

复跑　构建后在 `apps/web` 运行下列命令。Windows 命令依赖已授权的 sunlan 连接。使用临时浏览器配置目录和 CDP 管道，仅向本机回环服务转发请求。

```sh
node node_modules/@playwright/test/cli.js test -c playwright.config.mts qa-shared-focus --trace off
QA_SHARED_WINDOWS=1 node --test --test-concurrency=1 --test-timeout=300000 test/qa-shared-preview-browser.test.mts
QA_SHARED_WINDOWS=0 node --test --test-concurrency=1 --test-timeout=300000 test/qa-shared-preview-browser.test.mts
node --test --test-concurrency=1 --test-timeout=240000 test/qa-shared-worker-browser.test.mts test/qa-windows-browser.test.mts
```

结果　上述线下范围通过。真实参考视频、授权与存储仍随 QA-JM 和 ENG-COS 核验，不能据此关闭外部条件。

## 真实外部联调核对（2026-12-27）

版本　工作树 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-shared`，分支 `work/qa-shared-close-1227`，核对 HEAD `367a2c7c6d685139a3fa8efb1159b7bede64bf5a`。tc-agent-runtime 主树 HEAD `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`，本轮未修改该主树或 `/data/tc-ai/runtime`。

### 新增测试与辅助层

- `apps/api/test/qa-shared-real-external.test.mts` 只保留两条默认跳过的定向入口，场景按职责拆至 `apps/api/test/support/qa-shared-real-external-{common,fixtures,cleanup,cos,model}.mts`，单文件不超过 400 行，测试回调保持短小。`QA_SHARED_REAL_COS=1` 覆盖三工作台独立命名空间、同名项目与素材隔离、完整读取与 `206 Range`、viewer 只读、跨工作台与跨平台命名空间拒绝、关闭工作台后的拒绝与回退、CY 同资产第二版本原片保护。清理只取本轮登记的 `owner_namespace`、精确文件名、版本 ID 与对象键，释放精确版本持有、置为过期，调用独立 `storage-cleanup` 身份按登记对象逐项删除，再复查版本与 disposal 为零。未授权前缀批量删除。
- `QA_SHARED_REAL_MODEL=1` 使用临时 Ed25519 平台管理员公钥，经独立中台创建加密 Bailian 凭据与最小 `text.generate` 档案，每次调用重新签发防重放令牌。成功时要求一次合成文本调用、非零 usage 与不含凭据的响应和服务日志。`feeVerified=false`，不把供应商 usage 当作费用核销。
- `qa-load-environment-types.mts`、`qa-load-environment-support.mts`、`qa-load-environment.mts` 增加测试专用的平台入口、动态环境、附加服务身份与日志脱敏选项。身份公钥与测试进程私钥绑定同一密钥对，manifest 字段在合成批准备完成后注入。
- `infrastructure/database/support/qa-storage-cleanup-runtime-db.mts` 在测试边界内集中实现精确登记查询、异常上传分片登记、精确版本释放与零残留复查，测试本体不直接访问中台表。没有修改产品源码、默认出站策略或数据所有权边界。

### 真实 COS 失败与配置核对

本机配置路径为 `/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-cos.env`，文件模式核对为 `0600`。只记录变量名 `PLATFORM_COS_BUCKET`、`PLATFORM_COS_REGION`、`PLATFORM_COS_PREFIX`、`PLATFORM_COS_SECRET_ID`、`PLATFORM_COS_SECRET_KEY` 和 `PLATFORM_COS_READ_EXISTING`，未回显配置值。测试进程内核对 `PLATFORM_COS_PREFIX` 对应负责人批准的最终目录 `recordings/optisensus/`，运行隔离前缀为 `recordings/optisensus/qa-shared/<runId>/`。

独立路径 `/data/tc-ai/platform-api/config/platform-cos.env` 不在本机文件系统，本线程未直接访问远端正机；ENG-COS 已通过 SSH 只读核对该文件存在、权限为 `0600`，并将 `PLATFORM_COS_PREFIX` 同步为 `recordings/optisensus/`。本机不可直查不代表远端缺失。

执行命令如下，`node` 仅将环境文件加载到进程，未打印其内容。

```sh
QA_SHARED_REAL_COS=1 \
node --env-file=/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-cos.env \
  tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 \
  --test-name-pattern='真实 COS' apps/api/test/qa-shared-real-external.test.mts
```

结果　拆分后复跑仍退出 1。独立中台在 `verifyUnversioned` 启动探测阶段报 `storage_config_invalid` 与 `对象存储传输失败`，尚未创建上传意图或 COS 对象。两个根因分别核对如下：固定 COS 域名经本机 DNS 解析到特殊用途地址，默认出站守卫返回 `OUTBOUND_URL_BLOCKED` 分类 `special`；另行记录的只读诊断绕过守卫后得到 403 `AccessDenied`，说明 COS/CAM 权限也未确认。未放宽默认出站策略、未在正式测试中绕过平台客户端、未执行前缀删除，也没有可宣称的真实对象清理成功证据。

负责人随后确认：隔离测试对象删除失败可以接受，但每次必须放在 `recordings/optisensus/<purpose>/<唯一 runId>/` 下并登记实际对象键，不得重试删除或按前缀清理。主线程的独立真实探针已证明目标前缀 PUT/HEAD/GET 与 Range 可用、DELETE 403；完整平台路径仍被 `GetBucketVersioning`、CORS 查询权限和本机特殊地址出站策略阻断，因此本票不将真实 COS 记为通过。

### 真实模型：本机透明代理阶段失败

模型配置路径为 `/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-model.env`。只记录使用到的变量名 `PLATFORM_MODEL_CREDENTIAL_KEY`、`PLATFORM_BOOTSTRAP_BAILIAN_API_KEY`、`PLATFORM_BOOTSTRAP_BAILIAN_BASE_URL`、`PLATFORM_BOOTSTRAP_BAILIAN_CHAT_MODEL`，未回显配置值。

首败为管理员 JWT 被重复使用，中台防重放返回 401。修正为凭据、档案和发布各签发一次 JWT 后，真实调用已进入模型网关，但中台在供应商连接前返回 `OUTBOUND_URL_BLOCKED`。脱敏 DNS 诊断确认模型域名同样解析到特殊用途地址并分类为 `special`。因此没有请求触达获准模型接口，没有可记录的有效 usage，`feeVerified=false`，不能宣称真实模型联调成功。

```sh
QA_SHARED_REAL_MODEL=1 \
node \
  --env-file=/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-cos.env \
  --env-file=/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-model.env \
  tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 \
  --test-name-pattern='真实模型' apps/api/test/qa-shared-real-external.test.mts
```

结果　拆分后复跑退出 1，稳定错误码 `OUTBOUND_URL_BLOCKED`，错误发生于供应商连接前，没有请求触达获准模型接口，没有有效 usage 或费用证据。未修改默认出站策略，未伪造成功调用或用历史 HappyWan 视频调用替代本次文本模型证据。

**后续真实补充（2026-12-27 UTC）**　上述 `OUTBOUND_URL_BLOCKED special` 是本机透明代理环境的阶段性结果，不代表远端部署同样失败。远端 `14e58961` 已用合成输入完成 Chat、TTS、文件转写、OCR、实时 ASR `-002` 五类最小真实入口（5/5）；release `9aee`（当前部署祖先，provider 未变）另完成 MediaKit 深度、分离、VAD 与 HappyWan reference 四条真实调用。另一次真实 COS 前缀探针已证明 `recordings/optisensus/` 下 GetBucketLocation、PUT、HEAD、GET、Range 可用，但 `DeleteObject`、版本控制、CORS、ACL 查询仍为 403，浏览器真实 OPTIONS 返回 403 `PreflightMissingAllowOriginHeader`。真实模型的最小入口已部分关闭，真实 COS 完整生命周期、业务全链路、授权、费用与清理仍未关闭。

### 本地复验与签收

```sh
uv sync --locked --offline
# 退出 0；恢复本机此前缺失的 .venv Python 工具
pnpm check
# 退出 0；JS/TS 4430 个、Python 33 个、TS 7.0.2
pnpm typecheck
# 退出 0
pnpm --filter @optisensus/api typecheck
# 退出 0
pnpm --filter @optisensus/database typecheck
# 退出 0
pnpm fix apps/api/test/qa-shared-real-external.test.mts \
  apps/api/test/support/qa-shared-real-external-common.mts \
  apps/api/test/support/qa-shared-real-external-fixtures.mts \
  apps/api/test/support/qa-shared-real-external-cleanup.mts \
  apps/api/test/support/qa-shared-real-external-cos.mts \
  apps/api/test/support/qa-shared-real-external-model.mts \
  apps/api/test/support/qa-load-environment.mts \
  apps/api/test/support/qa-load-environment-support.mts \
  apps/api/test/support/qa-load-environment-types.mts \
  infrastructure/database/support/qa-storage-cleanup-runtime-db.mts
# 退出 0
pnpm architecture --fitness
# 退出 1；33 项架构测试和边界检查通过，newDebt=75，均为当前 HEAD 既有债务，本次新增及改动文件不在清单中
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 \
  apps/api/test/qa-shared-isolation-http.test.mts \
  apps/api/test/qa-shared-agent-gateway.test.mts \
  apps/web/test/qa-shared-preview-browser.test.mts \
  apps/web/test/qa-shared-worker-browser.test.mts
# 退出 0，6/6
OPTISENSUS_TEST_REPORTER=spec node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 \
  apps/api/test/qa-shared-real-external.test.mts
# 退出 0，0 通过、0 失败、2 跳过
git diff --check
# 退出 0
python3 -B docs/check.py
# 退出 0
```

此前本机缺 `.venv/bin/python` 与 `.venv/bin/lint-imports` 的临时环境问题已用锁文件离线恢复，`pnpm check` 与定向 `pnpm fix` 均已通过。`pnpm architecture --fitness` 的 33 项架构测试与边界检查通过，但当前 HEAD 仍有 75 项既有可维护性债务导致命令退出 1；本次仅拆分新增测试，新增文件不再出现在债务清单，未修改基线或无关文件。该项仍作为当前工作树的整体门禁阻塞如实保留。

本地可验证的三工作台隔离、关闭回退、能力关闭后固定流程、关闭浏览器后继续执行、权限与导出格式、预览和原片保护继续由既有本轮 6/6 与历史证据支撑。真实模型已通过远端 `14e58961` 五类最小入口和 `9aee` 四条 MediaKit/HappyWan 调用部分闭环；真实 COS 前缀可读写与 Range，但删除、版本控制、CORS、ACL 权限仍 403，完整生命周期未闭环。真实业务全链路、授权与费用条件仍缺，[QA-JM](../issues/QA-JM.md) 仍为 `in-progress`，因此 QA-SHARED 保持 `in-progress`，不能签收。未部署、未推送、未切换生产、未修改 SCRM 或生产对象。

## 逐台授权与审批降权（2026-12-28 UTC）

业务 `567243a7` 首跑 12/13。旧审批页收到 403 后自动导航，测试又立即手动刷新，两次均出现 ERR_ABORTED。在 `e873c54b` 重建仍能复现。`21f621e4` 只修改[浏览器用例](../../../apps/web/test/qa-shared-focus-workflow.spec.mts)。先等页面转为只读，再执行原来的手动刷新。前后均核对原运行编号、待确认状态、审批禁用与后继尝试为零。单例 1/1，工作流相关 5/5 与权限相关 8/8，合计去重 13/13。合入 `b3d3dbdc` 时再跑单例 1/1，见[手动刷新后实页](qa-shared/scoped-downgrade-1228.png)。

- 旧制和逐台授权探针均观察到一次自动导航。IC 和 JM 推进同一 CY 运行均返回 404，授权管理员才可继续。
- 逐台撤权后详情、清单、新签与旧页续签返回 403。已签地址在模拟的 2 秒有效期内仍可读，到期拒绝。其他工作台共六次取回字节一致。逐台关闭再开后没有继承旧角色，重新授权也不能读取旧归档。IC 同名个人素材仅导出本人正文，撤权后旧页面导出被拒。
- 在 `b3d3dbdc` 整合 CY-011 期间，macOS 两个浏览器测试文件 3/3。验证临时数据库失败释放监听、Chromium 和 WebKit 播放及清理预览后原件不变、关浏览器时已受理任务由独立 Worker 推进至成功且重开可见。保留既有历史截图。
- 使用本机临时库、正式 Web/API 和合成平台。此次没有 Windows 实机、真实 COS 或供应商联调。QA-JM 仍未签收。

复跑前构建业务服务并隔离截图目录。在业务仓根执行以下命令。逐台探针与日志另存于 ic011-tests-qa 工作树 `.cache/qa-shared-scoped-1228/` 的 summary.md 和 fix-summary.md 所列目录。

```sh
pnpm --dir apps/web exec playwright test -c playwright.config.mts \
  test/qa-shared-focus-workflow.spec.mts --workers=1 --global-timeout=210000 --update-snapshots=none
node --test --test-concurrency=1 --test-timeout=230000 \
  apps/web/test/qa-shared-preview-browser.test.mts apps/web/test/qa-shared-worker-browser.test.mts
```

## 独立中台联调

2026-12-28 UTC，业务 `520dcb2c`、独立测试中台 `0e29dc19`，专用 PG、TLS、合成素材。[IC 和 JM 真实模型](QA-AI.md#独立中台模型回执)均成功，费用待核。下列 CY 结果使用远端私有卷，未访问腾讯云桶。

- 早期 HTTP 探测失败，切到 HTTPS 后通过。随后业务读回失败，定位到探针误拦同源授权。仅允许指定同源授权的 GET、PUT 后复测。
- `rff319cadd87` 单次取帧成功，预览像素通过，跨空间查单、用量、授权分别 403、404、403。计量 172 ms，四笔流水。MP4 下载 200，三帧音画解码通过。07:00:51 两次写授权 415。
- 在独立 API 文件类型清单补入 application/x-subrip、application/zip。07:05:19 新批 `rf2526e98faf` 仅导出，三次写授权 201、写入 200。SRT 51 字节、ZIP 3250 字节，本人 200、匿名 401、非成员 403。中文时间码、摘要、三个成员 CRC、工程清单、字幕与原片均通过。已释放持有，清理待办 0，未证明物理删除。

**2026-12-28 COS 追加**　[真实代理留存](ENG-COS.md#三台真实代理留存)已由三台正式业务 API 验证。解除引用和撤权分开验证，三个版本仍可由受权只读客户端读回。

**2026-12-28 直传追加**　[三台浏览器实测](ENG-COS.md#三台正式浏览器直传)和[服务回退](ENG-COS.md#直传实例回退)已通过。首批正式入口各初始化一次，四次真实分片写入，重复确认均为同一版本。五项远端引用已释放。云端四个临时分片待清理，不能签收零残留。

**2026-12-28 续传补验**　[IC 和 JM 真实同单续传](ENG-COS.md#ic-和-jm-真实同单续传)在业务 `5f272e0c` 及独立中台 `51dd2866` 上通过。与 CY 分批验收，三台均已覆盖刷新后重选原文件并补缺片。八项测试持有全部释放，八个云分片仍待清理。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　b0a5cf9a、208e92d2、1cc8b7f2、02e361bd。

复跑　按归档运行 target、test、probe.mts 和 web，复核锁等待后的账本与版本。

结果　旧开通和等待期间降权原可定价 201 或冲正 200。修后均 403，合法定价从 v1 开始，拒绝冲正不增流水。临时 PostgreSQL 29/29、Chromium 7/7。保留历史外联失败，模拟回归未替代真实账单。QA-JM 视频计价签收前置尚未完成。

原始记录　归档 qa-shared-pricing-1228/qa-shared-pricing-1228/report.md、api-final.log、web.log，另见 [JM 夹具复验](QA-JM.md)。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

<a id="final-c074e3e5"></a>

## 2026-12-28 · QA-SHARED 开发签收

版本　业务 `6644368c` → `c074e3e5`，中台 `c337e501`。期间 `a87811a6` 补齐人工清单，`0eea33f0` 记录 MP-VAD 技术边界，`c6ab0106` 签收 QA-JM 与视频计价开发验证。IC-017 的 `f442ac3b` 补齐普通视频预算、报价和本人确认，`293ee240` 按任务类型核对分镜与视频重试次数，`c074e3e5` 保留具名工作流换版的错误码和重新核价提示。

复跑　先在业务仓运行 `pnpm build:business`，用 `node --test --test-concurrency=1 --test-timeout=240000` 分别执行 `apps/api/test/qa-icsv-workflow.test.mts` 和 `apps/api/test/ic-017-prompts.test.mts`，后者独立运行两次。再按前次共享矩阵复跑 S1～S3 和 IC-017 相关 API、Worker 与 Web。使用隔离 PostgreSQL 16.9、正式业务服务、合成中台和供应商、离线 Chromium 与 WebKit。中台按 `pnpm contract:compare` 核对 10 份契约。来源 t18q，工作树 `mp-vad-decision-1228` 的 `.cache/qa-shared-final-1228/` 保存分组命令、逐例结果、截图和临时库回收记录。

结果　首轮去重 421/422，复验后 422/422，包括仓内用例 420 项及两个离线探针。原共享矩阵 381/381（含 CY 故障探针），另验工作流 14/14、提示词两轮各 5/5（只计一次）、其余脚本视频 API 18/19 后复验 19/19、Web 2/2 和换版提示探针 1/1。未发现新增产品缺陷。[QA-JM](../issues/QA-JM.md) 前置已满足，三项开发验证通过。

- S1　三台同名工程改名和导出隔离。恢复分别验证 IC 画布包重导取得新 ID、CY 图鉴片段和 JM 回收任务。双引擎预览清理后原片摘要与持有未变。未验证三台顶层工程原 ID 恢复。
- S2　依次关闭 CY、IC 后持有保留，JM 仍可读写。CY 请求返回 503 时 IC、JM 结果不变，重放不增单。中台离线只保存文字与已持有引用，未确认时不发布或渲染。
- S3　禁用 Agent 后三台固定流程直连模拟网关。关页后已受理任务由独立 Worker 完成，重开可见。未上传文件重选、三台入口、策略、撤权、模型缓存和导出格式均通过。工作流换版后刷新仍显示 `MODEL_CONFIG_CHANGED`，模拟供应商调用为零。

本轮首败　`qa-icsv-recovery.test.mts:193` 按数组位置断言状态，首跑首两项为 stopped、failed。单例复跑 1/1，原组复跑 19/19。独立探针第 6 次复现同毫秒创建的分镜按随机 ID 排序，02 排在 01 前。按条目号核对，只有 01 有调用号且报回执未知，02 和两条视频均已停止。未发现后续误送单。保留该测试的顺序依赖风险，未改用例。见 `related.log`、`recoveryOne.jsonl`、`orderProbe.log`、`relatedRetry.log`。

历史首败　此前 `b97c1579` 提示词原文件 2/5。`6644368c` 工作流首跑 10/14，普通视频夹具修正后 13/14，余下具名工作流丢失换版原因。提示词曾因同毫秒创建的任务顺序不定出现 4/5。原始记录见同树 `.cache/qa-shared-lock-1228/` 和 `.cache/ic017-shared-close-1228/`。历史外联失败及各次复验沿用原版本记录。

人工边界　真实 COS、渠道账单与退款、Windows 无独显实机适用性及真实音色跨段连续性由[QA-SHARED 人工清单](../human-acceptance.md#qa-shared)汇总，分别对照 ENG-COS、MP-VIDEO-PRICE 与 QA-JM。此次未新增真实外联、付费或 Windows 实机测试。

<a id="s1-objects-1228"></a>

## 2026-12-28 · S1 同名项目和素材的隔离补验

**版本和判定**　业务基线 `64164a63`，专属测试 `dd636872`，中台版本 `c337e501`。正式业务 HTTP API 配本地合成素材、存储及服务替身，未调用真实渠道。按 [待办中的三台隔离要求](../../../docs/to-do-list.md#发布前回归与暂不纳入候选) 复核。历史第 1 节中“每一步”只涵盖当时抽查的字段和时点，旧版同名 JSON 为预制样本。此前图鉴片段和任务摘要不能证明 CY 工程历史及 JM 完整记录隔离。本节限定并补充 S1，保留历次记录。其余验收项沿用各自版本证据。

**公开入口**　`apps/api/test/qa-shared-isolation-http.test.mts` 第一例以同一账号、同一空间开通三台，各建“同名工程”和“同名素材”。项目 ID、命名空间、素材 ID 和三份源文件摘要分别互异。创建画布、完成两版剪辑及成片审批、生成口播历史轮次并导出后，再分别改名。项目保持 ID，版本从 1 到 2。素材保持 ID、当前版本和版本数。

| 工作台 | 同名 JSON 的实际内容 | 删除与找回的对象及结果 |
|---|---|---|
| IC | `canvases/export` 返回的画布包，交付类型 scene | 删除后旧版本加 1，活动列表隐藏，旧 ID 打开返回 404。用授权下载的交付字节重导，新 ID、v1，重开后核对文档、节点、边与媒体。仅 autoTitlePending 从 true 归一为 false。 |
| CY | `editor/exports` 返回的修订 1 工程快照，交付类型 project。另下载工程 ZIP 核对长度与摘要 | CY-008 截图与样片审批生成成片。按项目 `history/:historyId/recycle` 移入已删除，活动区为空，核对编辑器修订 0、1 与审批记录。restore 后 historyId、versionNo 1、输出版本、来源、字节数与 SHA-256 保持，重新下载核验。图鉴 clip 同 ID 恢复只作附加覆盖。 |
| JM | `jm/tasks/:taskId/edit-script` 的剪辑稿，交付类型 draft | 先重制产生 1 条历史轮次，当前含 2 个分段。确认删除，检查回收轨迹和活动列表隐藏。恢复同一 taskId，删除和恢复各加 1 版，回收站清空。比较完整任务、分段、轮次列表及历史记录正文。 |

三个文件均为 `同名导出.json`。逐份校验清单的工作台、项目、归档、版本持有和摘要，下载字节与公开接口返回对象的 JSON 序列化逐字节相等。另两台各请求外来清单和下载授权，六个方向共 12 次均返回 404 `DELIVERY_ARCHIVE_NOT_FOUND`。跨台项目读取另验 6 次 403。模块关闭用例仍独立使用合成交付夹具。

**素材与边界**　三台均删除改名后的项目素材，确认旧条目不可见，再同名重选不同字节。新素材 ID、新版本 ID、版本号 1、新摘要。未验证原素材原 ID 复活、顶层项目删除与恢复。CY 成片与编辑修订在同一项目分别生成，未宣称成片由该剪辑修订渲染。此次仅核对上述 HTTP 场景，未扩展到原版 CY 任务列表移除或新的实机联调。

**逐次回读**　从三台授权完成开始，对建项、上传登记及完成、创作写入、改名、导出、交付下载、删除后尚未恢复、恢复后等共 71 个检查点（IC 18、CY 35、JM 18）分别比较另外两台，共 142 次前后对比。未建项时核对列表。建项后回读项目、素材详情与各版本摘要、画布及完整活动文档、剪辑修订详情、审批和成片历史与下载摘要、任务详情及历史轮次、回收列表、归档清单及下载摘要。取证请求本身不递归计数。排除更新时间、签发及到期时间等易变字段和临时预览授权 URL，保留内容、版本及摘要。负控固定 ID 与版本，分别改写节点正文和历史摘要，均触发比较失败。

**命令与计数**　`.cache/qa-shared-s1-close-1228/` 的 `status` 保留逐项命令、退出码和耗时。用 `NODE_OPTIONS=--import=$G/pg.mjs`（G 为该目录绝对路径）替换测试容器启停，使用本机回环 PostgreSQL 16.9。`node --test --test-concurrency=1 --test-reporter=spec --test-timeout=245000` 串行执行。最终目标文件 3/3（含负控和关闭回退），项目、素材、画布、交付、剪辑、历史、回收和 QA-SHARED 相关回归 43/43，JM-015 轮次回归 8/8，合计 13 文件 54/54，无跳过。全轮含探针与复验共 16 库逐 ID 回收，残留目录 0。见 `final.log`、`related.log`、`rounds.log`、`pg.log`、`cleanupFinal.log`。

**首败和复验**　`red.log` 的只比较 ID 探针 0/1，未捕获同 ID 内容篡改。`initial.log` 2/3，CY 预览重新签发导致 URL 变化，限定排除临时地址后复验 3/3。`check1.log` 发现建项与导出支持文件循环依赖，已分开。`fitness.log` 首报两处函数长度与复杂度，提取跨台拒绝断言并显式校验版本存在后复验通过。业务构建、API 构建、typecheck、check、architecture --fitness（37 项，新增债务 0）、formal（96 状态、230 步）及测试提交正式钩子均退出 0。辅助 drift 因无基线退出 7，未改基线，未跑原版。真实 COS、账单、Windows 实机及音色连续性仍见[人工验收](../human-acceptance.md#qa-shared)。
