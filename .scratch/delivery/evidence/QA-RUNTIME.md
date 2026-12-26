# QA-RUNTIME 验收证据 · 跨仓契约与执行器验收

## R3 最新锁版洁净 Linux 复验（2026-12-26）

版本　Optisensus `a6b264aaa518f52b91ac9ea9d50d8336ac4257f7`，tc-agent-runtime `b1dc0579cd4d68cb12eea756567163c2d623f570`；两仓均在 `feature/sunwentong`，工作区干净，只有主工作树。洁净 Linux 镜像 `optisensus-qa-runtime-r3:a6b264aa`（ID `sha256:a6d5fd8cc8afe776ca7dad896ac92c14e5671870522f6b0b3e85bec9bd8bb438`，2,052,846,161 bytes），由 `git archive HEAD -- . ':!references'` 从业务 `a6b264aa` 构建；镜像内 `references=0`、无 `.git`。环境为 Ubuntu 26.04.1 LTS / Linux 6.8.0-117-generic aarch64、Node v26.14.0、FFmpeg/ffprobe 8.0.1-3ubuntu2、Chrome for Testing 161.0.8219.4 headless shell、Noto Sans CJK SC。

复跑　在 `--network none` 的隔离容器内运行 R3 探针：

```sh
docker --context colima-optisensus run -i --init --name qa-runtime-r3-probe-final \
  --network none -w /work \
  -e EVID=/tmp/r3-evidence \
  -e HYPIT_CHROMIUM_PATH=/opt/playwright/chromium_headless_shell-1260/chrome-headless-shell-linux-arm64/chrome-headless-shell \
  optisensus-qa-runtime-r3:a6b264aa sh -s \
  < .scratch/delivery/evidence/qa-runtime/r3/clean-linux-probe.sh
```

离线套件同镜像以 `--network none --init` 运行 20 个渲染/Hypit/Popost/审批文件；HTTP 四组以 `--network host --init` 运行，并挂载 Colima VM 的 Docker socket、Docker CLI 与 Compose 插件（`/var/run/docker.sock`、`/usr/bin/docker:ro`、`/usr/libexec/docker:ro`），用于启动临时 PostgreSQL；业务应用仍只使用本地模拟供应商和本地 COS 模拟器。未连接外部网络、真实 COS、真实模型/Seedance、生产数据库或 SCRM，全部使用合成账号与合成素材。

首败与关闭　

- 探针首败：旧 R2 脚本在 R3 新代码上未显式传驱动，退出 `RENDER_SANDBOX_UNAVAILABLE` / `SANDBOX_DRIVER:explicit-driver-required`（[首败日志](./qa-runtime/r3/clean-linux-probe-first-fail.txt)）。R3 脚本仅在已经 `--network none` 的验证容器内显式设置 `NODE_ENV=test`、`OPTISENSUS_RENDER_SANDBOX_DRIVER=local`；生产仍由既有规则拒绝缺省驱动与生产本地驱动，未放宽产品边界。
- 离线套件首败：91/92，`render-process` 报“子进程在超时后仍存活”（[首败日志](./qa-runtime/r3/clean-linux-offline-tests-first-fail.txt)）。独立复现读取 `/proc/<pid>/status` 为 `main=14 state=gone`、`child=21 state=Z (zombie)`（[诊断](./qa-runtime/r3/clean-linux-zombie-diagnosis.txt)），确认产品已向整个进程组发送 SIGKILL，遗留来自未启用 init 的验证容器 PID 1 未回收孤儿僵尸。验证容器加 `--init` 后 92/92 通过，未修改或放宽产品代码/断言。
- HTTP 首败：已挂载 Docker socket，但验证镜像内无 Docker CLI，`spawnSync docker ENOENT`（[首败日志](./qa-runtime/r3/clean-linux-popost-license-http-first-fail.txt)）。补齐 Colima VM Docker CLI/Compose 插件只读挂载后通过；该项是验证环境补齐，不是产品缺陷。

结果　**洁净 Linux 120 项测试全部通过**：离线套件 **92/92**（36.6s）；HTTP 四组 **28/28**，其中 `popost-license-http` 1/1、`popost-http` 5/5、`render-http + edit-approval-http` 12/12、`edit-approval-http-reference + edit-approval-pause-http` 10/10。探针 10/10 检查项通过：

- 卡片输出 `320×180`、10fps、3 帧、0.3s、H.264 yuv420p + AAC 48000Hz 双声道，`HeadlessChrome/161.0.8219.4`、`ffmpeg/ffprobe 8.0.1-3ubuntu2`；中文字体实际命中 `Noto Sans CJK SC`，`matched=true`、`fallback=false`、`license=OFL-1.1`。
- 转码输出 `320×180`、15fps、8 帧、0.533333s、H.264 yuv420p + AAC 48k 双声道源音轨；输入原片前后 SHA-256 不变，临时目录与暂存输出清理无残留。
- `network.mode=none`、外联白名单仅 `data:/about:`、CDP 请求守卫开启、运行时环境仅 8 个白名单键且 `networkBlocked=[]`；Remotion 按 `RENDER_LICENSE_BLOCKED` 阻断，非法配方按 `RENDER_RECIPE_INVALID` 拒绝且均不产出文件。
- 完整产物见 [R3 证据目录](./qa-runtime/r3/)，探针摘要见 [clean-linux-summary.json](./qa-runtime/r3/clean-linux-summary.json)，离线套件日志见 [clean-linux-offline-tests.txt](./qa-runtime/r3/clean-linux-offline-tests.txt)。

![R3 洁净 Linux 卡片渲染首帧](./qa-runtime/r3/clean-linux-card-frame.png)

契约　在当前锁版重新执行 `pnpm contract:compare ../tc-agent-runtime/platform`，六份契约 **6/6 一致**：MP-002 `0.1.0`、MP-003 `0.1.0`、MP-003-V2 `0.2.0`、MP-003-V3 `0.3.0`、MP-005 `0.7.0`（`ff0e03b8…d73e8`）、MP-006 `0.5.0`（`c9ba1668…185b2`），详见 [contract-compare.txt](./qa-runtime/r3/contract-compare.txt)。`a6b264aa` 相对上一复验点 `1c944b88` 仅追加 QA 文档，不改变产品源码、测试或契约。

结论　R3 关闭了当前代码在洁净 Linux 上的引擎、字体、帧数、时长、音轨、沙箱隔离、清理、审批、Hypit 兼容、自研 Popost 与跨仓契约复验。真实腾讯云 COS、真实 Seedance/视频供应商全链路、上游许可与最终设备矩阵仍未闭环，因此 QA-RUNTIME 保持 `in-progress`，不宣称全部验收通过，也不能进入 QA-FINAL。

## R2/主线历史工作树复验

版本　两仓分支均为 `feature/sunwentong`，开始时工作区干净。Optisensus `f00bb911fdc9230b9722fb49f487787f8bc2df2f`，tc-agent-runtime `b1dc0579cd4d68cb12eea756567163c2d623f570`。Node 26.14.0、pnpm 11.21.0、Vitest 4.1.12，`pnpm run doctor` 退出 0。

交付复核　业务 HEAD 推进至 `0503a9663ccc1b02b636ce93de537552845e5c4b`，中台仍为 `b1dc0579`。`git diff --name-status f00bb911 0503a966` 仅含 QA-SHARED 工单、证据及三张截图。下列定向测试对应 `f00bb911`，代码、测试和契约无变化。在 `0503a966` 复跑契约比较和独立摘要，结果一致。后续 `72b3ac93`、`1c944b88` 仅修订 QA-AI 旧测试/测试替身与证据，未改 `apps/api/src`、中台代码或契约；在业务 `1c944b88` 与中台 `b1dc0579` 再次执行 `pnpm contract:compare ../tc-agent-runtime/platform`，6/6 一致。

复跑　业务仓执行 `pnpm contract:compare ../tc-agent-runtime/platform` 和 `shasum -a 256 {.,../tc-agent-runtime/platform}/contracts/mp-00{5,6}/openapi.json`。另对两仓相应 HEAD 执行 `git show HEAD:<路径> | shasum -a 256` 并核对两份 pin 和业务侧 `apps/api/src/mp-00{5,6}-contract.ts`。

结果　六份契约版本、请求与响应版本约束及文件摘要比对通过。下表列出两仓一致的 SHA-256 和最近更新 pin 的提交。请求兼容上一版，响应声明当前版。

| 契约 | 当前 / 上一版 | SHA-256 | 业务 / 平台 pin 提交 |
| --- | --- | --- | --- |
| MP-005 | 0.7.0 / 0.6.0 | `ff0e03b89edb6932429ddefc75d7a2ec8788e298184c0e8c84cf5efe810d73e8` | `395ce942` / `c84f8233` |
| MP-006 | 0.5.0 / 0.4.0 | `c9ba1668bbe990032ec15ab4ce463f1b6384789364224f8556300805f7e185b2` | `2ac9a33f` / `04c47be6` |

### 本机定向复测

默认 Docker 套接字不可用。指定已有的 `DOCKER_CONTEXT=colima-optisensus` 后引擎可用，未切换全局配置。业务仓依次执行 `pnpm --filter @optisensus/database build` 和 `pnpm --filter @optisensus/api build`。下表 Node 各组单独运行 `node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/<组名>-*.test.mts`。

| 入口 | 结果 | 覆盖范围 |
| --- | --- | --- |
| 业务仓 `pnpm exec vitest run contracts/mp-005 contracts/mp-006` | 6 文件，70/70 | 模型与语音契约 |
| 平台 `platform/api` 下 `pnpm exec vitest run --maxWorkers=1 src/{contract-version-compatibility,models-c,models-i,speech-lookup.e2e,speech-realtime.e2e}.test.ts` | 5 文件，39/39 | 版本兼容、共享目录、scope 白名单、命名空间隔离、生成、语音查单与实时转写 |
| `models` | 28 文件，121/121 | 目录、模型选择、生成、OCR、拒绝与回执 |
| `speech` | 8 文件，44/44 | 转写、分析、合成与查单恢复 |
| `qa-policy` | 7 文件，21/21 | 策略变化、隔离、撤权与损坏回源 |
| `qa-runtime` | 1 文件，3/3 | JM-006 旋转 90°/270° 尾帧及 JM-012 仅重做第二段，前后段和历史资产仍可下载 |

以上各组首轮均退出 0。业务提交 `58eb1687` 已引入 `apps/api/src/policy-fingerprint.ts`。素材预览、图书时间轴与成片、即梦尾帧与服装缓存使用策略指纹，Popost 语音将其纳入幂等键。`4ecae947` 补齐尾帧视图校验，旧缓存缺少 `policyVersion=1` 或有效指纹即失效。模型配置或音色变化产生新键，撤权后拒绝复用。详见 [QA-AI §10](QA-AI.md)。本轮使用合成数据、本地模拟与临时 PostgreSQL，未进行真实外联或付费调用。

按 pstack 的 `principle-prove-it-works` 对照文件、提交和实际测试结果，按 `verify-optisensus` 区分验证范围。只读核对原版 `references/即梦自动生成工作台/app/speech_review.py:14` 的繁简转换、`references/InfiniteCanvas/portable/desktop/popost/voice.ps1:2-3` 的系统语音及 `references/CY-Studio/app/book_batch.py:38` 的内存检查。未运行原版，未重建 R2 镜像。当前阻塞见 §6。

### 工程验证

`python3 docs/check_tickets.py`、`git diff --check` 通过。`pnpm affected --plan` 选择全量。`pnpm verify` 首轮 `8a1d797d641541f5b41942e443d26bca` 和复跑 `2ad114e495244f94a9ffccd65853094c` 的子检查均退出 0。两次运行期间分别有其他工单和证据写入，验证器均返回 `stale`（退出 7），`verify drift` 无有效基线。这两轮不计为全量通过。

输入稳定后，`pnpm verify replay 2ad114e495244f94a9ffccd65853094c` 第三轮退出 0，`previousStatus=stale`、`status=passed`，随即执行 `verify drift` 得到 `changed=[]`。原版回放 16 条通过，新版 74/78 项一致、4 项待定。运行记录 `.cache/verify/da29989528ef459a8c45b655ed032274/summary.json` 对应补录本段前的工作树。

## R2 历史基线与复跑记录

以下至 §4 均为 R2 历史结果。§4.1 的 MP-003 V2、V3 摘要尾码已按平台提交 `254c672c` 的原文件校正。

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-runtime-r2`（分支 `work/qa-runtime-r2`，基线/HEAD `10725fd1fd21bb6f208081a666c9be05f1affc90`，本轮无业务源码改动；提交 `59fbe9a9` 已由主线合入为 `c9e0d0cf`）；tc-agent-runtime 只读基线 `/Users/tongchong/Desktop/tc-agent-runtime`（R2 平台 HEAD `a4883bf21dbd18b2693d3eb3331c909805aa4ad6`，工作区干净，未修改；更早复跑点 `254c672c5bb1bb00791f7261e974fc44765d6327`）。洁净 Linux 镜像 `optisensus-qa-runtime-r2:base-10725fd1`（镜像 ID `sha256:591b2998ce2af398cf54a2f00c2f8434615f4363b36751e80aa3004d9adc265e`，arm64 Linux），基于 `optisensus-ci:node26.14.0-pw1.66.1-v4`（Ubuntu 26.04.1 LTS，内核 `6.8.0-117-generic aarch64`，Node v26.14.0，FFmpeg/ffprobe `8.0.1-3ubuntu2`，Chrome for Testing `161.0.8219.4` headless shell，字体 `Noto Sans CJK SC`（`NotoSansCJK-Regular.ttc`）），由基线 `10725fd1` 的 `git archive HEAD -- . ':!references'` 构建（5010 个文件，`references/` 为 0；镜像内未安装/复制/运行原版快照）。主线合入 `c9e0d0cf` 后，在主线复跑 `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` 6/6 一致（含 MP-005 `61be3527…26baf8`）；洁净 Linux 镜像仍对应基线 `10725fd1`，其差异仅为后续 MP-005 契约 pin 同步与文档/测试入口声明，不改变引擎实测结论。Docker 上下文 `colima-optisensus`（aarch64、2 CPU/4 GiB；镜像安装阶段因 4 GiB 内存不足曾临时启用 4 GiB swap；未修改中台服务器）。macOS 业务环境：Node v26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12。仅使用合成样片、合成账号、临时 PostgreSQL 17/Redis 容器、本机模拟供应商与本地 COS 文件系统模拟器；未连接真实腾讯云 COS、真实模型/Seedance 供应商、付费任务、生产数据库或 SCRM；`references/` 全程只读；未 push、未部署、未发 PR。

复跑　洁净 Linux 探针：`docker --context colima-optisensus run -i --name qa-r2-evidence --network none -w /work -e HYPIT_CHROMIUM_PATH=/opt/playwright/chromium_headless_shell-1260/chrome-headless-shell-linux-arm64/chrome-headless-shell optisensus-qa-runtime-r2:base-10725fd1 sh -s < .scratch/delivery/evidence/qa-runtime/r2/clean-linux-probe.sh`；洁净 Linux 离线套件：`docker --context colima-optisensus run --rm --network none -w /work -e HYPIT_CHROMIUM_PATH=… sh -c 'node --test --test-concurrency=1 --test-timeout=240000 apps/api/test/{render-ast,render-chromium,render-cli,render-engine-card,render-engine-preflight,render-engine-transcode,render-inputs,render-license,render-output-probe,render-process,render-recipe,render-sandbox,hypit-source-media,hypit-svml-compile,hypit-render-export,popost-domain,edit-approval-domain,edit-approval-domain-reference,edit-approval-domain-rechoose,book-studio-creation-render}.test.mts'`；洁净 Linux HTTP 组：`docker --context colima-optisensus run --rm --network host -v /var/run/docker.sock:/var/run/docker.sock -w /work -e HYPIT_CHROMIUM_PATH=… optisensus-qa-runtime-r2:base-10725fd1 node --test --test-concurrency=1 --test-timeout=240000 apps/api/test/{popost-license-http,popost-http,render-http,edit-approval-http,edit-approval-http-reference,edit-approval-pause-http}.test.mts`（按组分别运行并保存完整日志）；跨仓与平台只读复跑：`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`、tc-agent-runtime `platform/scripts`（`boundary.test.mjs`、`write-release.test.mjs`、`boundary.mjs`、`verify.mjs`）、`platform/sdk`（`node --test test/*.test.mjs`）、`platform/workers/media`（`pnpm exec vitest run`）、`platform/database`（`pnpm exec vitest run --maxWorkers=1`）、`platform/api`（`pnpm exec vitest run --maxWorkers=1`）、四个 `pnpm exec tsc --noEmit -p tsconfig.json`；业务复跑：`pnpm --filter @optisensus/database build`、`pnpm --filter @optisensus/api build`、`pnpm check`、`pnpm architecture --fitness`、`pnpm test:contract`、`pnpm test:python`、`pnpm test:containers`、`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{identity-config,identity-http,permissions-http,asset-contract,assets-http}.test.mts`、`{mp003-consumer,mp003-legacy,mp003-preview,mp003-composition,mp003-v3-contract,mp003-v3-consumer,mp003-v3-compose,mp003-v3-lifecycle,canvas-frame-domain,canvas-frame-http}.test.mts`、`{frame-studio-policy,frame-studio-http,frame-studio-access-http,frame-studio-lifecycle-http,remake-domain,remake-http,remake-plan-domain,remake-plan-http,remake-plan-media}.test.mts`、`{tasks-http,tasks-policy-http,tasks-history-http,tasks-usage-http,tasks-usage-ledger-http,executor-policy,executor-http,observability-http,frame-jobs-submit-http,frame-jobs-recovery-http,frame-jobs-events-http,frame-jobs-settlement-http}.test.mts`、`models-*.test.mts`、`speech-*.test.mts`、`{depth-domain,depth-http,depth-http-failures,depth-http-auth,jm-009-budget-http,jm-010-generation-http,jm-011-recovery-http,jm-011-remake-http}.test.mts`、`git diff --check`。完整脱敏日志、探针输出与截图见 `.scratch/delivery/evidence/qa-runtime/r2/`（`clean-linux-*.txt`、`clean-linux-summary.json`、`clean-linux-card-frame.png`、`platform-results-a4883bf2.txt`、`business-targeted-macos.txt`、`gates-macos.txt`）。

结果　**洁净 Linux 洁净室/自研引擎实测通过**：探针 10/10 检查项通过；离线套件 20 文件 **89/89**（35.1s）；HTTP 组 `popost-license-http` **1/1**、`popost-http` **5/5**、`render-http + edit-approval-http` **12/12**、`edit-approval-http-reference + edit-approval-pause-http` **10/10** 全部通过。平台只读复跑：SDK 13/13、脚本 14/14、boundary 退出 0、verify 10/10、media 66/66、database 49/49、API 314/314、类型检查 4/4 退出 0；业务定向组 338/338、`test:contract` 205/205、`test:python` 22/22、`test:containers` 通过、`pnpm check` 通过、`pnpm architecture --fitness` 通过（28 项、`newDebt=0`）、`git diff --check` 通过。R2 合入主线后，`contract:compare` 6/6 一致（MP-005 SHA-256 `61be352796ef7f14de2fcb00eec9ed8a5c938c3f5bb2073df35abba58426baf8`）。上游 Hypit 0.3.8、上游 Popost 4.6.28、Remotion Player 4.0.484、Remotion 自动渲染 4.0.484、商业字体仍保持阻断且未运行；无真实 COS/Seedance/付费任务；当时尚未验证业务策略指纹。故 QA-RUNTIME 保持 `in-progress`，只勾选已完成且无外部阻塞的边界项（见工单），不宣称全部通过、不具备直接进入 QA-FINAL 的条件。

## 1. R2 验收范围与当时的许可及授权边界

| 对象 | 分类与准确边界 | R2 洁净 Linux 实测/核对 | 结论 |
| --- | --- | --- | --- |
| FFmpeg / FFprobe | 洁净室渲染封装调用系统媒体工具；`apps/api/src/render/license.ts` 允许 `ffmpeg`（`chromium-static` 的媒体编码/探测亦使用） | 探针与离线套件在 Ubuntu 26.04.1 实际运行 `ffmpeg/ffprobe 8.0.1-3ubuntu2`：卡片 320×180/10fps/3 帧/0.3s、H.264 yuv420p + AAC 48000Hz 双声道；转码 320×180/15fps/8 帧/0.533s、源音轨；输出摘要与输入原片未变校验通过 | 可验证，已通过 |
| 受控 Chromium | CI 镜像内受控 `chrome-headless-shell`；CDP 网络守卫仅允许 `data:`/`about:`，无外链资源；启动参数保留沙箱并关闭后台外联 | 探针实际渲染中文 `Noto Sans CJK SC`（`matched: true`、`fallback: false`、`license: OFL-1.1`、`rendered: ["Noto Sans CJK SC"]`），`HeadlessChrome/161.0.8219.4`；`chromium` 测试覆盖参数白名单与 CDP 阻断外联 | 可验证，已通过 |
| Hypit 洁净室兼容实现 | `apps/api/src/hypit` 自研兼容实现，非上游 `@hypit/hypit` 运行时；`internalUseOnly: true`，导出清单声明 `@hypit/hypit 0.3.8 CLI surface` 与 Hypit.AI 许可提示；不得用于多租户/SaaS/转售 | 洁净 Linux 离线：单片段 `one-clip.svrun` 与双轨 `two-tracks.svrun` 均 720×1280/30fps/150 帧/5s、h264+aac 48000 双声道、中文字体 `Noto` 匹配、A/B 下方卡片区灰度差异（A stddev<5，B stddev>15）；同轨共用时间窗构建失败返回诊断 `SVML_BUILD_FAILED`（`Visual Track showcase already contains speech.`）且不发布残片；0.750s 命中帧 19（画布帧 18），0.760 同为 19、0.720 为 18；ZIP 含成片、项目源、`manifest.json`，`format=hypit.export@1`、`internalUseOnly=true` | 洁净室兼容实现可验证，已通过；上游二进制未运行 |
| 自研 `self` Popost 引擎 | 业务自研引擎，始终许可放行（多租户能力）；非上游 Popost | 洁净 Linux HTTP：同一工程一镜上传配音一镜自动旁白（保留上传音轨、仅缺配音镜头合成）、内部许可范围预览与整片重渲染（中文/镜头/时长/版本）、缺字体/坏素材/短视频/音色/平台异常不发布错误成片并可重试、换旁白重渲染新版本生效且旧成片摘要/下载不可变、访问隔离与权限（5/5 通过） | 可验证，已通过 |
| `internal-popost` 兼容适配器 | 洁净室兼容适配器，**默认阻断**；仅当 `OPTISENSUS_POPOST_APPROVAL` 显式批准且 `approved/singleOrganization/internalOnly` 均满足时放行；不是上游 Popost 运行时，不代表取得生产/多租户授权 | `popost-license-http` 1/1：默认环境阻断 `internal-popost`（403 `POPOST_LICENSE_BLOCKED`），`self` 引擎仍可用；`popost-http` 5/5 使用测试内合成批准验证内部预览/整片与失败/访问隔离，仅证明门控逻辑，不构成书面许可 | 默认阻断；门控测试通过，生产授权未放行 |
| 上游 Hypit 0.3.8 | Apache 修改版 + Hypit.AI 条件；仅内部单组织在满足保留名称/LOGO/版权等条件时可评估；多租户/SaaS/转售需书面授权；未取得书面授权，未运行上游运行时 | 仅运行洁净室兼容实现；无上游包/原版快照导入或执行 | **阻断**；责任人：无限画布业务仓 + 项目负责人（采购/法务具名负责人待定） |
| 上游 Popost 4.6.28 | Apache 2.0 + CLIPCAT；内部单组织范围有限使用，需保留名称/LOGO/版权及第三方声明（含 GSAP）；外部多租户/SaaS/转售需书面授权；未取得书面授权，未运行上游运行时 | 仅运行自研 `self` 与门控 `internal-popost` 适配器测试；未运行上游 Popost | **阻断**；责任人：无限画布业务仓 + 项目负责人（具名负责人待定） |
| Remotion Player 4.0.484 | 免费仅限个人/≤3 员工/非营利/评估等资格，否则需 Company License（$25/user/月等）或更高档；当前无授权/资格确认 | 仅核对引擎清单与默认许可状态，未嵌入、未运行 | **阻断**；具名责任人待定（无限画布业务仓 + 项目负责人协调采购/法务） |
| Remotion 自动渲染 4.0.484 | 同一 Remotion 许可体系（含 Automators 计费）；遥测/用量义务未解决，运行时未实现；`render/license.ts` 默认阻断 `remotion:ENG-RIGHTS#04:license-blocked` | 洁净 Linux CLI/探针：未注入批准时退出 1 `RENDER_LICENSE_BLOCKED`；`render-cli` 测试注入批准仍为 `RENDER_ENGINE_UNAVAILABLE`（`remotion:runtime-unavailable`），不产生输出 | **阻断**；具名责任人待定 |
| 商业字体 | Popost 41 个 OFL-1.1 字体族/系统 `Noto Sans CJK SC`（OFL-1.1）可用；Microsoft YaHei、SimSun、Consolas 等 CY 模板商业字体未获授权，预检/渲染拒绝 `RENDER_FONT_FORBIDDEN`/字体清单外字体 | 洁净 Linux 中文实际渲染与字体匹配见探针；`render-http` 阻断 `FONT:Microsoft YaHei`；未使用商业字体文件 | **阻断**商业字体；责任人：各工作台/镜像负责人 + 项目负责人（具名待定） |
| 即梦/Seedance 真实接口 | 未获书面授权/未开通，无合同、计费与生产凭据；真实调用与付费任务不得执行 | 业务守卫与模拟测试通过；未连接真实供应商/未发起付费任务 | **阻断**真实调用；责任人：JM 工作台 + MP-005/MP-010 + 项目负责人 |
| 真人资料 | 只能合成样例，禁止私人素材/生产凭据 | 全部测试使用合成素材；未读取真人素材 | **阻断**真实使用；责任人：JM-002/JM-008 + 项目负责人/法务 |
| 真实腾讯云 COS | 当前无真实 COS 环境/凭据；仅本地 COS 文件系统模拟器 | 未连接真实 COS，未把本地模拟写成真实 COS 已验证 | **缺口**；需平台存储与项目负责人提供隔离测试环境后另行验收 |

## 2. 洁净 Linux 隔离环境建立（首败与复跑）

1. **镜像构建**：以 CI 镜像 `optisensus-ci:node26.14.0-pw1.66.1-v4` 为基础，将基线 `10725fd1` 业务仓打包为 `/work`（仅安装依赖、构建 `@optisensus/database` 与 `@optisensus/api`、安装 Docker CLI 29.10.2 与 Compose v5.8.1 以便 HTTP 测试启动临时 Postgres 容器）。镜像最终 `optisensus-qa-runtime-r2:base-10725fd1`，`references/` 路径数量 0。
   - **首败（环境）**：首次 `git archive` 未排除 `references/`（曾出现 7312/11988 文件）；立即删除该构建容器，未保存为镜像，改用 `git archive HEAD -- . ':!references'` 重建并核对 0 个 `references` 路径（5010 个业务文件）；后续测试镜像与日志均不含原版快照。
   - **首败（环境）**：在 4 GiB Colima VM 内离线安装依赖（`pnpm` 的 `install` 子命令）两次被内存终止（同时存在其他会话容器与 22 个 `optisensus-base002-*` 残留，未删除他人容器）；临时在 VM 增加 4 GiB swap 后改用 `--prefer-offline --store-dir /pnpm/store --child-concurrency=1` 于 35.7s 成功，随后离线验证通过。此失败属于环境内存限制，不是代码/测试失败。
2. **环境探针**：`uname -srm` → `Linux 6.8.0-117-generic aarch64`；`/etc/os-release` → `Ubuntu 26.04.1 LTS`；`node --version` → `v26.14.0`；`ffmpeg -version`/`ffprobe -version` → `8.0.1-3ubuntu2`；`fc-match 'Noto Sans CJK SC'` → `NotoSansCJK-Regular.ttc: "Noto Sans CJK SC" "Regular"`；Chromium `--version` → `Google Chrome for Testing 161.0.8219.4`；探针以 `--network none` 运行（无路由、无外网）。
3. **探针复跑**：首次执行 `docker run ... sh -s` 未加 `-i` 导致标准输入为空（退出 0、无输出），加 `-i` 后脚本完整执行并生成 `clean-linux-probe.txt`/`clean-linux-summary.json`。这属于命令调用修正，不是引擎失败。

## 3. 洁净 Linux 实际验证结果

### 3.1 引擎、字体、帧数、时长、音轨与清理（`clean-linux-probe.sh`）

- 脚本：`.scratch/delivery/evidence/qa-runtime/r2/clean-linux-probe.sh`；输出：`clean-linux-probe.txt`、`clean-linux-summary.json`、`clean-linux-card.json`、`clean-linux-transcode.json`、`clean-linux-card-frame.png`。
- 10 项检查全部 `true`：`cardOutput`、`cardAudio`、`cardFont`、`transcodeOutput`、`inputsUnchanged`、`scratchCleaned`、`sandboxNoNetwork`、`sandboxEnvAllowlist`、`remotionBlocked`、`illegalRecipeRejected`。
- 卡片（`chromium-static` + FFmpeg）：输出 `320×180`、`10fps`、`3 帧`、`0.3s`、`h264/yuv420p`，AAC `48000Hz` 双声道 `silent`，sha256 `130d67d9f6422a390bd15a31e7d7abe0673446c9097fef8270c3e8b7a1c00047`、7123 bytes；清单版本 `optisensus.render-recipe@1`/`card@1`/`chromium-static`，`HeadlessChrome/161.0.8219.4`，`ffmpeg/ffprobe 8.0.1-3ubuntu2`，沙箱 `optisensus-render-sandbox@1`；字体 `requested: Noto Sans CJK SC`、`matched: true`、`fallback: false`、`license: OFL-1.1`。14 项清单 `checks` 全为 `true`。
- 转码（`ffmpeg`，源音轨）：输出 `320×180`、`15fps`、`8 帧`、`0.533333s`、`h264/yuv420p`，AAC `48000Hz` 双声道 `source`，sha256 `60663aaa3fe24a514558d39f327af2070ab62513482670f3afe64c187ba8ddfc`、11417 bytes。
- 沙箱与隔离：`network.mode: none`、`allowlist: [data:, about:]`、`blockAllExternal: true`、`cdpRequestGuard: true`、`runtime.networkBlocked: []`；`envKeys` 仅 8 个允许键（`HOME/LANG/LC_ALL/NODE_ENV/PATH/TMPDIR/XDG_CACHE_HOME/XDG_CONFIG_HOME`）；`scratchCleaned: true`、`stageCleaned: true`、`originalUnchanged: true`；`scratchLeft: []`、`outStagingLeft: []`；输入 `rounded.png` 前后 sha256 相同、`cuts.mp4` 未变。没有真实凭据，CLI 子进程环境白名单校验通过。
- 阻断与拒绝：Remotion 配方退出 1，错误 `RENDER_LICENSE_BLOCKED`，`detail: remotion:ENG-RIGHTS#04:license-blocked`，不产生输出/清单；非法配方（缺少标题）退出 1，错误 `RENDER_RECIPE_INVALID`、`detail: MISSING:title`，不产生输出。
- 截图（本次洁净 Linux 实际渲染首帧，卡片中文字体）：![洁净 Linux 卡片渲染首帧](./qa-runtime/r2/clean-linux-card-frame.png)

### 3.2 洁净 Linux 离线测试套件（`--network none`）

- 命令：在镜像内 `node --test --test-concurrency=1 --test-timeout=240000` 运行 20 个文件（`render-ast`、`render-chromium`、`render-cli`、`render-engine-card`、`render-engine-preflight`、`render-engine-transcode`、`render-inputs`、`render-license`、`render-output-probe`、`render-process`、`render-recipe`、`render-sandbox`、`hypit-source-media`、`hypit-svml-compile`、`hypit-render-export`、`popost-domain`、`edit-approval-domain`、`edit-approval-domain-reference`、`edit-approval-domain-rechoose`、`book-studio-creation-render`）。
- 结果：**测试 89，通过 89，失败 0，耗时 35123ms**（日志 `clean-linux-offline-tests.txt`）。覆盖：
  - 渲染：非法配方/越界路径/坏批准拒绝；默认阻断 Remotion、注入批准仍不可用；无网/零凭据/环境白名单/只读挂载/超时终止进程组与清理；卡片/转码帧数、时长、音轨、原片未变、原子发布；输出规格校验；缺少 Chromium 与超时清理；渲染期间原片变化中止；CLI 与预检。
  - Hypit 兼容：来源校验/模拟下载/媒体探测、切点与剪段拼图、0.750s 帧选择差异、SVML/SVS/SVRun 构建、单片段与双轨 A/B、同轨冲突诊断、导出包与内部许可声明、缺依赖/超时/失败不发布残片。
  - 审批与自由创作：审批快照绑定与分步确认、撤销/换版/驳回使旧确认失效；参考模式三关键帧区间校验；CY-012 自由创作沙箱超时清理临时目录且不返回可发布文件。
- 其中 Hypit 结果明细：单片段 `one-clip` 与双轨 `two-tracks` 均 `720×1280`、30fps、150 帧、5 秒、H.264 + AAC 48k 双声道，Linux 中文字体族匹配 `Noto/CJK`；A/B 下方卡片区 `stddev` 差异满足 A<5、B>15；同轨共用时间窗构建 `SVML_BUILD_FAILED`（`Visual Track showcase already contains speech.`）；0.750s 命中帧 19，画布帧 18；`0.760→19`、`0.720→18`；ZIP 导出成员含 `manifest.json`、`output/final.mp4`、`project/*`，清单兼容字段 `@hypit/hypit 0.3.8 CLI surface`、`internalUseOnly: true`、Hypit.AI 许可提示。未运行上游 Hypit 包，未复制/导入原版快照。

### 3.3 洁净 Linux HTTP 端到端组（临时 Postgres + 本地 COS 模拟器）

说明：HTTP 组使用 `--network host` 与只读 Docker socket，目的是让镜像内测试进程访问由本机 Docker 启动的临时 PostgreSQL 回环端口（`compose.test.yaml`，无 bind mount）；业务应用仍使用本地模拟供应商/COS 模拟器，未访问外部网络或真实服务。所有测试均为合成数据。

| 组 | 命令（镜像内） | 结果 | 覆盖摘要 | 完整日志 |
| --- | --- | --- | --- | --- |
| `popost-license-http` | `node --test --test-concurrency=1 --test-timeout=240000 apps/api/test/popost-license-http.test.mts` | **1/1 通过**（7.4s） | 默认阻断 `internal-popost`（403 `POPOST_LICENSE_BLOCKED`）；`self` 引擎可用并产出 ZIP；非法引擎/访问边界拒绝 | `clean-linux-popost-license-http.txt` |
| `popost-http` | 同上，`popost-http.test.mts` | **5/5 通过**（41.7s） | `self` 混合同一工程上传配音/自动旁白；内部许可预览与整片重渲染（中文/镜头/时长/版本）；缺字体/损坏素材/过短视频/音色不可用/平台异常不发布并重试；换旁白重渲染旧成片不可变；访问隔离/权限/校验 | `clean-linux-popost-http.txt` |
| `render-http + edit-approval-http` | 同上，`render-http.test.mts edit-approval-http.test.mts` | **12/12 通过**（18.8s） | 渲染接口授权/引擎清单（默认标记 Remotion 阻断且从不执行）/AST 检查/预检（固定卡片/转码/非法 AST/禁用字体/规格）；审批快照选项/排版三套/换套拒绝/退回失效/撤销旧确认失效/换版旧确认失效/路由权限；审批快照生成成片 | `clean-linux-render-approval-http.txt` |
| `edit-approval-http-reference + edit-approval-pause-http` | 同上，`edit-approval-http-reference.test.mts edit-approval-pause-http.test.mts` | **10/10 通过**（21.8s） | 参考模式三关键帧同区间确认、换套；审批前/后暂停与恢复幂等、重做未完成步骤；无效目标/版本过期/只读/未登录/跨项目拒绝；失效检查点恢复拒绝 | `clean-linux-approval-ref-pause-http.txt` |

**审批与旧审批结论**：`edit-approval` 域/HTTP 测试实际覆盖撤销后旧确认全部失效、换版后旧确认不能放行、驳回失效、版本过期暂停/恢复拒绝、旧检查点失效拒绝；`render-http` 覆盖越界/过期/非法配方和禁用字体拒绝；探针覆盖非法配方与默认许可阻断。无“旧审批放行”通过路径。

## 4. R2 的 MP-001～012 跨仓矩阵与平台只读复跑

### 4.1 契约对照（历史失配已解除）

- 在平台 `254c672c5bb1bb00791f7261e974fc44765d6327` 上首次执行 `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`：**6/6 一致**（MP-002 `0.1.0` `a516…8367`、MP-003 `0.1.0` `1d94…512`、MP-003-V2 `0.2.0` `9746…7a0c`、MP-003-V3 `0.3.0` `63b0…e6b6`、MP-005 `0.6.0` `013a…fe5d`、MP-006 `0.4.0` `2f16…2465`）。
- 平台随后推进到只读 HEAD `a4883bf21dbd18b2693d3eb3331c909805aa4ad6`（其中 `e21e5cf28f75e71282fdb9f8a8b7a7e76f524c66` 更新 MP-005 契约）；在 R2 基线 `10725fd1` 上首次复跑时，MP-005 实际 SHA-256 `61be352796ef7f14de2fcb00eec9ed8a5c938c3f5bb2073df35abba58426baf8` 与旧业务 pin `013a86fb60e54cd35df42db878b3e1124596e2b4564f4d49166550637c3afe5d` 不一致。该失配按验收边界未由 R2 擅改，已如实记录并交主线处理。
- 主线后续在 `cc9c1028` 同步 MP-005 契约，R2 提交 `c9e0d0cf` 合入主线后，于主线复跑同一命令：**6/6 一致**（含 MP-005 `0.6.0` `61be352796ef7f14de2fcb00eec9ed8a5c938c3f5bb2073df35abba58426baf8`、MP-006 `0.4.0` `2f1652b376cf8330d286b6fac1ea57371adad46ab63c7f0173077dd1a5ab2465`）。旧失配日志保留为问题发现与关闭依据，不再列为当前阻断。

### 4.2 平台只读测试（HEAD `a4883bf2`）

| 层 | 命令 | 结果 |
| --- | --- | --- |
| 边界/发布脚本 | `node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs` | **14/14 通过** |
| 边界检查 | `node platform/scripts/boundary.mjs` | 退出 0，无输出 |
| 运行验证 | `node platform/scripts/verify.mjs` | **10/10 通过**（含 `/ready` traceId 原值回显、Worker/API 单独停止与恢复、错误令牌 503 且日志不含 token、构建目录切换回退） |
| SDK | `cd platform/sdk && node --test test/*.test.mjs` | **13/13 通过** |
| media worker | `cd platform/workers/media && pnpm exec vitest run` | **8 文件 66/66 通过**（2.51s） |
| database | `cd platform/database && pnpm exec vitest run --maxWorkers=1` | **7 文件 49/49 通过**（7.29s） |
| platform API | `cd platform/api && pnpm exec vitest run --maxWorkers=1` | **39 文件 314/314 通过**（67.27s；有非致命 `MaxListenersExceededWarning`） |
| 类型检查 | 四个目录 `pnpm exec tsc --noEmit -p tsconfig.json` | `platform/api`、`platform/workers/media`、`platform/database`、`platform/tsconfig.json` 全部退出 0 |

平台工作区 `git status --short` 为空；未修改平台源码、dist 或契约。历史平台修复（`ab3aa290` 超时中止原因映射、`f233b745` inline usage/WebM、`254c672c` UTC 会话）在 R2 平台版本的复跑中均通过；本轮未发现需要记录的新平台代码缺陷。R2 首次复跑所见 MP-005 契约失配已由主线同步并复测通过（见 4.1）。

### 4.3 业务定向测试与本地门禁

| 范围 | 命令/文件 | 结果 |
| --- | --- | --- |
| 编译 | `pnpm --filter @optisensus/database build`、`pnpm --filter @optisensus/api build` | 退出 0（`apps/api/dist/render/run.js`、`free-sandbox.js` 生成） |
| 门禁 | `pnpm check` | 退出 0（Contracts 3 kept、格式 3386 文件、工作区检查通过） |
| 架构 | `pnpm architecture --fitness` | 退出 0（28 项通过、`newDebt=0`、可维护性提醒 0、重复片段对 1968；仍输出既有非阻断提示） |
| 契约/文档 | `pnpm test:contract`；`pnpm test:python` | **27 文件 205/205**；**22/22** |
| 数据库权限 | `pnpm test:containers` | 通过：PostgreSQL 三模块读写、30 次越权操作均拒绝；Redis 入队/出队与 PostgreSQL 事务通过 |
| 身份/素材 | `node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{identity-config,identity-http,permissions-http,asset-contract,assets-http}.test.mts` | **16/16**（22.6s） |
| MP-003 契约/查单/画布帧 | `…/{mp003-consumer,mp003-legacy,mp003-preview,mp003-composition,mp003-v3-contract,mp003-v3-consumer,mp003-v3-compose,mp003-v3-lifecycle,canvas-frame-domain,canvas-frame-http}.test.mts` | **38/38**（7.5s） |
| 取帧/重做/版式 | `…/{frame-studio-policy,frame-studio-http,frame-studio-access-http,frame-studio-lifecycle-http,remake-domain,remake-http,remake-plan-domain,remake-plan-http,remake-plan-media}.test.mts` | **44/44**（82.4s） |
| 任务/执行器/观测/帧任务 | `…/{tasks-http,tasks-policy-http,tasks-history-http,tasks-usage-http,tasks-usage-ledger-http,executor-policy,executor-http,observability-http,frame-jobs-submit-http,frame-jobs-recovery-http,frame-jobs-events-http,frame-jobs-settlement-http}.test.mts` | **36/36**（70.5s） |
| 模型（MP-005） | `…/models-*.test.mts`（27 文件，含 Seedance 守卫/回执、共享目录 C、深度/OCR、生成） | **114/114**（133.9s） |
| 语音（MP-006） | `…/speech-*.test.mts`（7 文件） | **42/42**（29.6s） |
| 深度/JM（MP-008/011/012） | `…/{depth-domain,depth-http,depth-http-failures,depth-http-auth,jm-009-budget-http,jm-010-generation-http,jm-011-recovery-http,jm-011-remake-http}.test.mts` | **48/48**（74.4s） |
| 洁净 Linux 渲染/Hypit/Popost/审批 | 见第 3 节（离线 89/89 + HTTP 1/1、5/5、12/12、10/10） | 全部通过 |
| Diff 检查 | `git diff --check` | 退出 0（无输出；提交前再次执行） |

说明：以上 macOS 定向组与洁净 Linux 组互为补充；未用 macOS 结果冒充 Linux。`pnpm test:contract` 的 205/205 验证的是业务仓内契约生成与业务类型测试，**不能替代** 4.1 的跨仓 `contract:compare`；后者在主线同步 MP-005 契约后已 6/6 通过。没有修改业务源码或测试预期，没有降低断言/基线。

### 4.4 MP-001～012 逐项结论（R2 视角）

| 编号 | R2 复核结论 | 证据/缺口 |
| --- | --- | --- |
| MP-001 身份权限 | 业务身份/工作台/权限测试 16/16；平台 API 含 service/resource auth 全部通过；未连真实身份供应商 | 第 4.3 节；真实身份未连 |
| MP-002 文件存储 | 素材/契约测试通过；平台 API 与边界测试通过；仅本地 COS 模拟器 | 真实腾讯云 COS 另见 ENG-COS |
| MP-003 媒体处理 | 业务 38/38 + 取帧/重做 44/44；平台 media worker 66/66；旧版本/失配/时间点/旋转/尾帧由测试覆盖 | 真实解码产物人工审片未做；无真实 COS |
| MP-004 任务调度 | 任务/执行器/帧任务/观测 36/36；平台 API 通过；本轮未重跑旧跨仓 HTTP 联调 | 仅 mock 供应商；旧联调为历史记录 |
| MP-005 模型与共享目录 | 业务 models 114/114、平台 API 314/314 覆盖共享目录/命名空间/scope/Seedance 守卫；主线同步后跨仓 MP-005 契约 6/6 一致 | 真实 Seedance/付费未进行 |
| MP-006 语音处理 | 业务 speech 42/42、平台 API 通过；MP-006 契约字节哈希一致 | 真实供应商语音未连 |
| MP-007 视频渲染 | 洁净 Linux FFmpeg/Chromium/Hypit 兼容/`self` Popost 实测通过；合法/非法配方、旧审批、无网/零凭据/超时清理、字体、帧数/时长/音轨、审批快照已验证；Remotion 与上游受许可以外引擎保持阻断 | 上游 Hypit/Popost、Remotion Player/自动渲染、商业字体授权未取得 |
| MP-008 视觉算法 | depth 测试 48/48 组内通过，models depth/OCR 在 114/114 内通过 | 真实深度模型/VAD 未连 |
| MP-009 计算资源与容量 | executor/容器隔离测试通过；平台 API 通过；`pnpm test:containers` 通过 | 未做真实远程队列容量压测 |
| MP-010 用量计量 | tasks usage/ledger 36/36、JM 预算 48/48 组内通过；平台 API usage 测试通过 | 真实供应商账单/计费未验 |
| MP-011 即梦分段编排 | JM 生成/恢复/重做/预算 48/48；Seedance 守卫/回执在 114/114 内通过 | 真实 Seedance/即梦未调用（外部授权/凭据阻塞） |
| MP-012 日志与监控 | observability 36/36 组内通过；平台 verify 10/10（日志不含 token、traceId 回显）；平台 API 测试通过 | 未接真实 Langfuse/OTLP 外部服务 |
| QA-RUNTIME / QA-RENDER | R2 洁净 Linux 可用引擎、许可门禁、沙箱与审批通过；主线同步后六份跨仓契约全部一致；真实 COS/Seedance 与上游授权未完成 | 保持 `in-progress`，不具备进入 QA-FINAL 条件 |

## 5. 历史记录的适用范围

- 平台 `ab3aa290` 修复媒体 Worker 的超时与取消竞态。§4 的 media 66/66、API 314/314 均来自平台 `a4883bf2`。早期跨仓 HTTP 记录对应业务 `e0cd4f8a`、平台 `9a150439`。[QA-FRAME](QA-FRAME.md) 的跨机取帧使用平台 `254c672c`。这些记录均需按最终锁版复验。
- [ENG-ENV](ENG-ENV.md) 留存了平台 `21c80b2a` 的百炼文本、TTS、文件转写、OCR 和火山实时 ASR 合成样片实测。业务侧实时转写接入仍待验证。
- [视频回执](QA-AI/happywan-smoke-20261226.json) 记录了 Seedance 预检被拦截且未提交，另一次在平台 `1cb06e44` 提交返回 403。平台 `15b296d7` 经明确选择 HappyWan 后完成一次无参考、带水印的纯文本视频生成，回读一致且已清理。用量为 `unknown`，`feeVerified=false`。带参考生成、最终费用和 Seedance 成功回片均无此项证据。

## 6. 当前缺口与阻塞

1. **最终版本复验**　按同一对版本复跑 MP-001～012 提供方与调用方、测试环境 HTTP 联调、身份和作用域、计量与追踪。IC-015、CY-007、JM-012 仍需逐样片核对时间点、旋转、尾帧与产物。隔离 Linux 需逐引擎复核音画、字体、整片重渲染、审批快照和人工审片。
2. **外部服务**　[ENG-COS](ENG-COS.md) 已有驱动与回环测试，真实桶、三台浏览器上传、续传、授权回退和清理仍待独立验收。本轮仅用本地模拟。真实身份、深度模型、独立 VAD、Langfuse/OTLP、远程队列容量及远端模型、音色、授权切换均未在本版复测。
3. **授权**　按 [ENG-RIGHTS](ENG-RIGHTS.md) 保留上游 Hypit、Popost、Remotion Player 与自动渲染、商业字体及真人资料的独立门禁。模拟批准不授予实际使用权。Seedance 需核对接口权限、授权范围和费用后再测。
4. **签收**　保持 `in-progress`，尚不能签收 QA-RUNTIME 或进入 QA-FINAL。历史首败、旧版契约和 R2 产物保留供追溯。
