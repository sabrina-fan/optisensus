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

## 7. 2026-12-27 独立只读复验与待修阻断

独立复验覆盖当前 `feature/sunwentong` 工作树与 `tc-agent-runtime` 当前工作树，未修改代码、文档或证据。契约 `pnpm contract:compare ../tc-agent-runtime/platform` 为 6/6 一致；业务 MP-003/MP-005/MP-006 契约测试 88/88、语音 HTTP 39 项、语音恢复 Vitest 23/23；中台 API 26 文件 277 项、媒体 Worker 121/121、数据库 66/66、SDK 17/17 以及边界、发布工具、`verify.mjs` 和类型检查通过。首次语音恢复测试误用 `node --test`，在 NestJS decorator 处失败；改用 Vitest 后通过，属于测试入口选择错误。

本轮发现以下 3 项真实阻断，均已通过临时测试/临时 PostgreSQL/本地模拟供应商复现，修复与复测完成前 QA-RUNTIME 不得签收：

1. **业务任务自动重试绕过请求策略**：`apps/api/src/task-dispatch.ts`、`task-lookup.ts`、`task-lookup-retry.ts`、`task-reconcile.ts`、`task-worker.service.ts`。首次提交超时后，即使请求 `maxAttempts=1`、`retryOn=[]`，submit outbox 仍写入可重试 `pending`；权威查单返回 `204` 后 Worker 继续同键补交，`localAttempts` 达到 2。3 项临时复现用例均重现。
2. **取消补偿失败后无限重试**：`apps/api/src/task-execution.ts`、`task-worker-policy.ts`、`task-reconcile.ts`。`recordCancelDeferred` 未同步任务取消状态，`cancelIfRequested` 未读取 cancel outbox 的 `blocked/attempts/maxAttempts`；outbox 已 `status=blocked, attempts=3, maxAttempts=2` 时 Worker 仍继续调用取消网关，任务保持 `cancelState=requested`。持续 403、鉴权异常、持续 5xx 与畸形响应均可触发；正常 202 路径不受影响。
3. **中台异步视频调用崩溃后永久 `pending`**：`tc-agent-runtime/platform/api/src/models/service.ts`。调用先持久化 `pending`，供应商受理后才写 `providerRequestId`；在二者之间发生崩溃会留下无单号 `pending`，`#checkSubmission` 只处理 `http` provider，Seedance 与 HappyWan 不会转为 `unknown`。临时 PostgreSQL + 模拟供应商 + 子进程 `SIGKILL` 后推进时钟 10 分钟，`getInvocation`、幂等查单、同键重放仍返回无单号 `pending`，取消返回 `MODEL_INVOCATION_NOT_CANCELLABLE`。

已知边界按历史架构审查保留：执行 Grant 只在当前中台进程内存中，重启后需业务侧用相同幂等键与摘要重绑；Worker 租约心跳丢失后依赖数据库 fencing 和远端幂等键保护；实时语音活跃流依赖单实例粘性路由。真实 COS、真实 Seedance/HappyWan、身份、深度、VAD、Langfuse/OTLP、Hypit/Popost/Remotion 与商业字体/真人授权仍未闭环。

## 8. 2026-12-27 最终本地复验与三项阻断关闭

**结论**　当前两仓工作树的本地可执行门禁通过，R4/R5 三项本地可复现阻断均已修复并复测。QA-RUNTIME 继续保留 `in-progress`，原因是外部环境、真实模型、远端容量和授权尚未闭环，不代表本地回归失败。

### 8.1 三项阻断关闭

1. **任务自动重试绕过请求策略**　`task-dispatch.ts` 在提交超时或断连后按请求的 `maxAttempts`、`retryOn` 决定能否重试，权威 `204` 不会越过策略强制补交。`tasks-policy-http.test.mts` 覆盖允许 `TIMEOUT`、重复超时、允许 `UNAVAILABLE`、禁止重试、断连和双实例场景，均通过。
2. **取消补偿失败后无限重试**　取消发送尝试由独立状态记录并在发送前条件占用，并发明确取消和对账不能重复占用次数。持续 403、503、畸形响应到达补偿上限后停止自动发送，但保留权威终态同步，新的明确取消请求才开启新一轮。相关 API 与 Worker 回归通过。
3. **中台异步视频调用崩溃后永久 pending**　调用状态在创建后可将无供应商单号的陈旧 `pending` 转为 `unknown`，幂等查单、重放与取消不再把它当成可无限等待的新请求。`platform/api/src/models/invocation-state.test.ts`、`execution-recovery.test.ts`、`usage.test.ts` 与完整 `platform:verify` 通过。

### 8.2 中台最终回归

- `pnpm --dir ../tc-agent-runtime platform:verify` 退出 0。平台脚本 29、SDK 18、数据库 66、API 878、媒体 Worker 136，共 **1,127** 项通过，生产构建、TS 7 严格类型检查、Oxlint、Oxfmt、边界与出站策略同步均通过。
- 额外确认并修复两项媒体真实缺陷：`24000/1001` fps 的 `500.5 ms` 帧因整数路径舍入落到 `500`，现先按十进制秒换为毫秒再取整。VFR 密集帧因编码时间基与平均帧率设置只保留部分 JPEG，现编码沿用源时间基并使用 passthrough，实际选择 10 帧即可输出 10 帧。
- 上述两项均先以真实 FFmpeg 生成样片复现失败，再修复并复测通过。腾讯云 COS 和百炼仍使用本机协议模拟，未把模拟结果写成云端实测。

### 8.3 业务最终门禁

| 检查 | 结果 |
| --- | --- |
| `pnpm verify` | 通过，28.3 秒 |
| `pnpm affected` | 全量验证，通过，28.2 秒 |
| `pnpm check` | 通过，JS/TS 4234 个、Python 10 个、TS 7.0.2 |
| `pnpm architecture --fitness` | 33 项架构测试通过，`newDebt=0`，新增重复率 4.51% 为建议阈值提醒 |
| `pnpm formal` | Vitest 5/5，TLC 96 状态、230 步、8 项规则成立，Lean Clean，Z3 sat/unsat/sat |
| `pnpm test` | 通过 |
| `pnpm test:containers` | PostgreSQL 三模块隔离与 30 次越权拒绝、Redis 队列读写及清理通过 |
| `pnpm contract:compare ../tc-agent-runtime/platform` | 7/7 契约一致 |
| `pnpm migration:gate MP-004` | 退出 0，11/11 样例零差异 |
| `pnpm migration:gate IC-013` | 退出 0，9/9 样例零差异 |
| 运行时定向回归 | 60/60 通过，118.8 秒 |
| Hypit 正式流程 Playwright | 3/3 通过，19.8 秒 |
| 权限浏览器套件 | 6/6 通过，30.2 秒 |
| `python3 -B docs/check.py` | 通过，145 项归属唯一、106 张工单、78 个编号 |
| `git diff --check` | 通过 |

本轮中间版 MP-004 样例遇到持续权威 `204` 时保持 `submissionUnknown` 与 `dispatching`，继续核对。后续复查发现授权到期、撤权应保留原有 `authorization_blocked`，已在第 10 节纠正。样例显式声明原提交失败为 `SUBMIT_TIMEOUT`，与迁移策略中的 `TIMEOUT` 重试一致，生产默认值未为旧夹具让步。

### 8.4 仍阻断签收的外部条件

真实腾讯云 COS、CAM 最小权限、CORS、浏览器原生直传与断点续传、真实撤权和清理仍由 [ENG-COS](ENG-COS.md) 跟踪。真实身份、权限、远端队列、模型与语音质量、独立深度/VAD、Langfuse/OTLP、远端容量未连接。真实 Seedance/HappyWan 档案、音色、真人数据、费用与水印权益，上游 Hypit、Popost、Remotion、商业字体许可仍未放行。以上条件满足前不将 QA-RUNTIME 或 QA-FINAL 签收为 `done`。

## 9. R6 双仓独立复验（2026-12-26 PST，12-27 UTC）

**in-progress**。两仓均为 feature/sunwentong 的未提交工作树。业务 b6b26f3aebd22fd8dbfcc1af18d8d51fb1b14055，中台 b1dc0579cd4d68cb12eea756567163c2d623f570。Node 26.14.0、pnpm 11.21.0。业务 task-dispatch、task-media.gateway、task-lookup、task-reconcile、task-worker-policy、qa-runtime-deferred-lookup-http.test 与中台 execution-repository 的 SHA-256 前缀依次为 a6ac231c91f4、e7e1d8cf4ab9、84fb4237a06f、6581bc2bd563、5af73db8396d、db7553dd3f6e、b07d2596592d。原始日志暂存于 /tmp/qar6.MitRRe。无提交或推送。

### 新发现与修复

- MP-003 / MP-004。A 发单在落库前暂停，策略 maxAttempts=2、retryOn=[UNAVAILABLE]。B 立即对账查到 204。发送中尚无错误码，原来 submitFailureCode 默认视为断连，B 直接补交并先受理。双 API 探针 red 与公开 HTTP 回归 redtest 均为 2 !== 1。证实多发 POST 和消耗重试额度，未观察到重复扣费。
- HTTP 发送随任务条件认领写入出箱接管时间。按读、写授权、可选探测、提交四次请求超时之和加 5 秒。未结束的发送允许查回原单，未查到时保留原请求的写回机会，取消仍独立待核。已知超时、断连按实际结果与原策略处理。Worker 派发沿用可续期租约。接管时间只控制重试，不据此取消任务或释放预算。
- 复跑 peerfinal 为 dispatching、1 次尝试，放行首请求后 accepted，共 1 POST。新增回归验证重复对账后两项 reserve、两项 settle、零 release。另用独立测试 API 在 POST 落库前强制退出，期限前不补交，到期后权威 204 允许同键补交，随后放行首请求，2 次请求仅产生 1 个执行并成功。见临时探针 repro、crash 与 crashlog。
- 采用 pstack 的 principle-fix-root-causes、principle-make-operations-idempotent（含崩溃恢复）、principle-prove-it-works，按 Matt tdd 先失败再通过，并按 verify-optisensus、verify-optisensus-formal 核对 HTTP、账本和单键模型。模型不区分在途网络包和请求超时，无法单靠 NoResubmit 证明 HTTP 次数。

### 原合同与故障复验

- 业务首轮 93/93。最终构建定向复跑 54/54，113.913 秒，无跳过，含旧租约回执拒绝、并发核销、结算故障回滚和接管。R4 双 API 交替 8 路和 12 路取消，各重启前 1 次，重启对账后均为 blocked / blocked、2/2、实际 2 次，原单随后成功。R4 迟到受理探针按 R5 将旧期限替换为当前时间加 9000 ms。立即及延迟放行分别对账、取消，四组均仅 1 POST，重启找回相同执行号。成功各 2 预留和 2 核销，取消各 2 预留和 2 释放。R5 持续 204 退避、事件合并、原因变化和迟到取消通过。
- 重试策略矩阵、取消补偿耗尽和明确重开通过。中台 80/80，含 Seedance / HappyWan 本地模拟无号崩溃转 unknown、查单重放不重发、迟到费用、同键提交与查单串行化、租约恢复、取消竞争和重复回执。SDK 初用 Vitest 误载根配置失败，改包内脚本 18/18。契约比较 7/7，业务契约及联调工具 105/105（含服务关闭失败仍清理其他资源），MP-003 消费端 41/41。
- 联调首轮 qar6mitrre 预检与 MP-004 门禁失败。独立复跑契约脚本 290/291，文档检查把本票的中台命令当成业务仓脚本。仅在本票两处写明中台目录，文档、契约预检、MP-004 复跑均通过。MP-004 为 11 项 matched、零差异，整体地图另有 4 项待定。
- qar6mitrr2 本地双仓联调 34.166 秒，浏览器选择 IC 同名第二版，任务 tsk_aa863d27-3942-4e01-80c3-f95398aba8ff 成功。账本 4 条，算力 1200 ms、模拟费用 360 微元，预留归零。8/8 拒绝，A/B 隔离，重复清理无问题，10 个服务停止，两批 compose down。两库已删除，执行、平台记录、存储行、文件与 Redis 键残留均为 0，对照数据保留。详见 /tmp/qar6.MitRRe/proof2/integration-evidence.json 和同目录 base-008-integration-succeeded.png。
- 双仓类型检查与类型感知 lint、业务六文件格式检查通过。formal 退出 0，输入复算 18/18，TLC 96 状态 230 步 8 项规则成立，Lean gateSound 通过，Z3 sat / unsat / sat，重复发送与撤权反例保留。仅本机合成样例，第 8.4 节真实环境、授权与容量阻断不变。

### 复跑命令

各组串行，常规命令以 perl alarm 限时 60～300 秒，首轮 93 项上限 480 秒。业务先比对临时编译的 task 模块与实际 dist，修复后重建 API。中台使用本地已有构建和当前源码测试。

```sh
pnpm run doctor
pnpm contract:compare ../tc-agent-runtime/platform
node node_modules/vitest/vitest.mjs run --maxWorkers=1 contracts tools/dev/integration
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/mp003-*.test.mts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/{tasks-*,worker-*,qa-runtime-deferred-*}.test.mts
pnpm --dir apps/api build
node --test --test-name-pattern='在途提交尚未失败' apps/api/test/qa-runtime-deferred-lookup-http.test.mts
node --test --test-concurrency=1 --test-timeout=150000 apps/api/test/{tasks-policy-*,tasks-http,tasks-usage-http,worker-recovery,worker-tasks,worker-lease-fence,worker-settlement-fairness,qa-runtime-deferred-*}.test.mts
pnpm typecheck
pnpm exec oxlint --type-aware --deny-warnings apps/api/src/task-*.ts apps/api/test/{tasks-*,worker-*,qa-runtime-deferred-*}.test.mts
env UV_OFFLINE=1 pnpm formal
pnpm migration:gate MP-004
node tools/dev/integration.mts run --runtime-root ../tc-agent-runtime --run-id qar6mitrr2 --evidence-dir /tmp/qar6.MitRRe/proof2 --workdir /tmp/qar6.MitRRe/run2
cd ../tc-agent-runtime
pnpm exec tsc --noEmit -p platform/tsconfig.json
pnpm exec oxlint --type-aware --deny-warnings platform/api/src/execution* platform/api/src/{usage,models/invocation-state}.test.ts platform/database/src/execution-repository.ts
pnpm --dir platform/sdk test
cd platform/api
node node_modules/vitest/vitest.mjs run --reporter=verbose --maxWorkers=1 src/{models/invocation-state,models/late-fee-usage,execution,execution-media.e2e,execution-recovery,execution-inline-usage,contract-version-compatibility,usage}.test.ts
```

## 10. 本机双仓与独立执行器复核

版本　按每轮被测文件记录。三台取帧为业务 `2213577c`、中台 `f607cb8d`，成品回收为 `a7782996` 与 `2287249f`。Linux 按业务 `a7782996` 隔离检出，追加挂载复验用 `51b8b47e`。双实例集成 `q51b8b` 使用业务 `51b8b47e` 的产品实现、中台 `b55e6433` 对应源码和随后 `031324c3` 的契约断言。后续变更须按实际输入重新判定。

### 取帧、存储与计量

两次全新临时库分别 4/4，调用本机业务 API、受信测试 TLS、中台 API、媒体 Worker、PostgreSQL 与本地存储。模型和复核为合成夹具。测试驱动推进队列，不代替常驻调度。样片编码 1280×720，旋转后 720×1280，4 秒 16 帧，时基 1/16384。[三台取回的末帧](qa-runtime/r7/frames.png)从左到右为 IC、CY、JM，以四角颜色和白色中心校验索引 15，两轮摘要一致。

| 入口 | 期望与结果 |
|---|---|
| IC-015 | 90°，4 秒端点拒绝 422。3.875 秒请求 63488，展示帧 61440，PNG 5609 字节 |
| CY-007 | 270°，首帧 40960，业务请求 104448，回执 102400，展示区间结束 106496，JPEG 8230 字节 |
| JM 首段及 JM-012 | 270°，尾帧 61440，PNG 5612 字节，重复取回使用缓存 |

三单各有一份结算回执与两项计量，供应商费为 0，IC 和 CY 预留归零。JM 只核对中台帧单，不能推出视频费用。三个命名空间互换均拒绝 403。最初发现 IC 结果无主动持有，进一步用同摘要临时对象和到期时钟核对。未登记的空写入可回收，已上传成品仍可登记；清理只选到期临时版本，正式结果保留。无需伪造持有关系。

### Linux 与双实例

- 干净 Linux 三类引擎合计 141/141，逐帧核对 10 份成片，含中文字体、声音、审批快照和 Hypit 输出。另测同版整片重渲，视频帧摘要一致，个别编码音轨 16 位 PCM 相差 1～2 个整数单位，未认定所有容器字节完全相同。附加 Worker 在 root 环境可修正属主，旧断言误判。分开验证可修正与降权拒绝，macOS 14/14，断网 Linux root 与非 root 各 14/14，回收完成。
- 首轮集成被合成档案版本窗口的旧断言拦截。按双仓实际版本修复后，单仓契约 292/292，七份契约一致，MP-006 为 0.5.1。两批本机服务复跑 37.871 秒，拒绝 8 项异常请求，重新建账无重复记录。同一素材 v2 为当前引用，合成账本 4 条，算时 1200 毫秒、费用 360 微元，预留为零。回查测试库、对象、Redis、进程和端口完成。[业务页与账本](qa-runtime/r7/two-stacks.png)。
- 中台 `b55e6433` 对应改动的 `pnpm --dir ../tc-agent-runtime platform:verify` 通过，SDK 20、数据库 66、API 926、媒体 Worker 136 和 11 项演练。首轮百炼转写受理了被忽略的参数，修正后新配置、回滚和新调用拒绝，旧单仍可查。

复跑　在两仓分别构建，业务执行 `pnpm contract:compare`、`pnpm test:contract`、`pnpm test:integration`。中台执行 `pnpm --dir ../tc-agent-runtime platform:verify`。合成供应商仅核对调用链，另见 [QA-RECOVERY](QA-RECOVERY.md) 的重启和清理证据。

结果　本机双仓核对通过。真实服务器身份、远端队列、云端凭据、授权与真实供应商回执仍需按对应工单核验。

## 11. 当前 HEAD 本地确定性复验（2026-12-27）

版本　业务 `367a2c7c6d685139a3fa8efb1159b7bede64bf5a`，中台自有只读核验工作树 `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`。沿用当前 HEAD 与 R2～R6 已通过证据，本轮只处理可本地复现的确定性缺口，未访问远端服务、真实供应商、SCRM 或生产凭据。

首败与修复　

- MediaKit 回环夹具曾把 `OPTISENSUS_DEPTH_PYTHON` 默认固定为系统 `python3`，覆盖产品默认仓库 `.venv`，干净环境返回 `503 DEPTH_ARTIFACT_RENDER_FAILED`。夹具改为默认 `.venv/bin/python` 或 Windows `.venv/Scripts/python.exe`，保留外部显式覆盖，复跑 1/1。
- 两个深度网页 Playwright 用例直接调用 `node_modules/.bin/vite`，但 Vite 原先是 Vitest 的传递依赖，干净安装没有对应可执行文件。根开发依赖显式登记 Vite `8.4.5`，深度网页套件复跑 23/23。
- Knip 无法从 Node 子进程的字符串路径静态识别 `apps/api/test/support/depth-precision.mts`，现将该真实 CLI 入口登记到 `apps/api.entry`。同类检查另移除三个仅内部使用的导出关键字，未删除测试夹具或放宽规则。

结果　`pnpm contract:compare /Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-runtime-platform/platform` 7/7 一致，MP-003 V3.1 为 `0.3.1`、MP-005 为 `0.8.0`、MP-006 为 `0.5.1`。`pnpm --dir apps/api test ...` 已有本机回归涵盖任务、取消、恢复、迟到查单、双实例、媒体时间、旋转、尾帧、无网渲染与清理。本轮复跑 `pnpm knip`、`pnpm check`、MediaKit 回环 1/1、深度网页 23/23 全部通过，中台 API 与媒体 Worker 生产构建通过，渲染沙箱无遗留容器。

门禁说明　`UV_OFFLINE=1 pnpm verify` 在 `python:types` 阶段阻断。当前 HEAD 的 `[tool.pyright]` 开启 strict，检查器默认采用系统 Python 3.9 时报告 372 条既有问题，显式切换 Python 3.12 后仍有 285 条既有 strict 债，涉及本票未修改的 `tools/bundle_release`、`tools/bundle_scan` 等文件。`pnpm check` 使用的现行 `ty` 检查通过。本轮未关闭或放宽类型检查，也未修改范围外历史债。

结论　本轮可本地闭环的凭证解释器、依赖声明、动态入口与未使用导出缺口已修复并复验。真实身份与权限、远端队列、真实模型与语音质量、独立深度/VAD、Langfuse/OTLP、远端容量、真实 COS 及供应商授权费用仍未闭环。QA-RUNTIME 保持 `in-progress`，不签收，不进入 QA-FINAL。

## 12. 远端只读与同版隔离复验（2026-12-27）

业务分支 `work/qa-runtime-real-1227` 基线 `b1cccf382975b07b41fafd6a6dac53ae16b740a4`。线上 API、媒体 Worker 与本机中台基线均为 `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`。中台独立工作树提交 `7a962951def01cf0079947faa9d5b0319131f196` 仅改测试，未部署。

### 线上只读

通过 SSH 执行 `systemctl show`、`readlink`、`ss`、`journalctl` 过滤汇总，HTTPS 探测入口 `https://airesp.tongchongpet.cn/platform-api`。数据库以 `psql -X -A -t -p 15437 -d tc_platform` 设置 `default_transaction_read_only=on` 后核对元数据和汇总。首次 SQL 迁移表 schema 错误、purpose 列歧义，改用 `public._prisma_migrations` 和 `p.purpose` 后完成。未改配置、重启服务、创建线上对象或执行清理，未调用付费模型。

- 两个服务 active/running，版本 dirty=false。API 内网 4000，Worker 和 PostgreSQL 分别只监听回环 4100、15437。外部 TCP 探测对任意端口均报告连接，主机自连公网端口超时或不可达，公网防火墙仍待独立验证。
- API 的 /health、/version、/ready 均 200，workerReady=true，合法 trace 原值回显，非法 trace 400，POST ready 405。身份探针匿名及无效合成令牌均 401，匿名能力目录、无效令牌档案、匿名提交上传及模型调用均 401。缺上下文查单 400、错误执行路径 404、GET 上传 405 不计鉴权通过。Worker 本机控制面缺令牌及错令牌 401，服务端内存注入有效令牌后三项探针均 200，trace 回显。
- Worker 日志在 UTC 13:04:38～13:05:01 有 8 条 config_invalid，临时与缓存合计超默认 402653184 字节，NRestarts=7。13:05:03.792 开始监听，13:05:09.392 就绪 200。当前临时 2 GiB、缓存 1 GiB、总预算 3 GiB。此为历史恢复记录，本轮未注入线上故障。
- API / Worker 的 MemoryMax 为 1536 MiB / 2 GiB，执行超时 600000 ms，探针 1500 ms，inline 分派。未配置 PLATFORM_CAPACITY_POLICY，execution/service.ts 默认 unlimitedCapacityPolicy。进程内存上限无法证明应用、提供方和全局队列并发受限，线上容量验收阻断。
- PostgreSQL 16.16 迁移 22/22，platform_runtime 非超级用户，无继承、建库、建角色或绕过 RLS 权限，持有对象 0。schema 允许 USAGE、拒绝 CREATE，数据库拒绝 CREATE/TEMP。platform 的 26 表均未开启 RLS，空间隔离依赖应用授权。
- API 只加载 platform.env，当前本地驱动，目录权限 700，分片 5 MiB、对象上限 128 MiB。未加载 platform-cos.env。按主线程反馈，真实 COS 联调缺 CAM 的 GetBucketVersioning 和 DeleteObject 权限，本轮未验证真实 COS 读写、版本或清理。
- 只读目录共 6 个启用档案、11 个版本。该快照早于后续 `14e58961` 五类真实冒烟与 `9aee` 四条 MediaKit/HappyWan 调用；当时未见百炼生图、HappyWan 或 MediaKit。历史模型调用成功 15、失败 2、未知 1，未重试。

|档案|版本|模型|
|---|---|---|
|bailian-chat-default|1|qwen-plus|
|bailian-file-transcription|2|qwen-audio-3.0-asr-flash|
|bailian-ocr-default|2|qwen-vl-ocr-2025-11-20|
|bailian-tts-default|2|qwen-audio-3.1-tts-flash|
|volcengine-realtime-asr-default|1|bigmodel|
|volcengine-seedance-2-5-default|3|doubao-seedance-2-5-260628|

历史媒体执行 356 个终态，成功 330、失败 21、取消 5，尝试状态一致，队列 356 released，内存和临时盘预留归零，用量 330 settled、26 released。审计中受理 202 共 357 次，查单命中 6 次，取消 202、查询 403、幂等冲突 409 各 5 次。以上为历史汇总，不能证明本版新任务的受理、恢复或限流行为。

### 本机隔离

在业务根目录及中台独立工作树分别执行，使用临时测试数据库、合成请求与本地供应商模拟。业务侧 MP-003 模拟器和中台服务套件分开验证。

```sh
pnpm contract:compare /Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-runtime-platform/platform
pnpm --filter @optisensus/database build
pnpm --filter @optisensus/api build
node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/{platform-readiness,identity-http,permissions-http,tasks-policy-http,tasks-policy-cancel-http,tasks-http,worker-recovery,worker-lease-fence,worker-concurrency,models-shared-catalog-c-http,models-publish,models-cancel,models-fault,qa-runtime-deferred-lookup-http}.test.mts
pnpm run doctor
UV_OFFLINE=1 pnpm verify

# 中台工作树
pnpm --dir platform/api exec vitest run --maxWorkers=1 src/models-i.test.ts
pnpm --dir /Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-runtime-platform platform:verify
```

契约 7/7 字节一致，MP-002 0.1.0、MP-003 0.1.0 / 0.2.0 / 0.3.0 / 0.3.1、MP-005 0.8.0、MP-006 0.5.1。

中台首次全量 API 1007/1008，单进程定向 6/7。主分支独立复现相同失败。追溯 c06e555e，BailianModelProviderAdapter 已声明 generation.image，validateBailianImageProfile 在发布时检查模型、提示词、结果源及比例等。旧夹具把 generic media.generate 配给百炼，期待发布 201 后调用 422，实际已在发布返回 400。按现行契约改为断言草稿 201、发布 400 且 MODEL_CONFIG_INVALID，保留供应商请求数、落库数和其他非法组合断言。models/bailian-image.test.ts 同时覆盖合法发布、异步查单、双执行者与重启后单次提交。生产约束未改。

定向复跑 7/7，全量退出 0，SDK 20、数据库 66、API 1008、Worker 138 全通过，进程演练 11/11，覆盖停启恢复、故障降级、回退、预算与错令牌。类型、格式、边界、lint、构建通过。

业务首次直接跑 14 文件为 10 通过、68 失败（含清理钩子），缺 generated/auth/client.ts。构建数据库包后仍有 API 启动失败，补建 API 再原样运行 75/75，跳过 0，退出 0。覆盖服务身份、角色权限、共享目录跨空间隔离与限流、网关发布回退及故障、在途跨实例查单、取消补偿、迟到回执、租约失效和单次结算。

doctor 首次缺 .venv/bin/python，验证环境准备后复跑通过。业务总门禁退出 1，运行 ID `ca183e361fc64a98b857ee7a5b40f989`，`python:types` 报 381 条错误，涉及 tools/bundle_scan 等本票未改文件。未调整检查配置。按 pstack 根因、边界、行为验证、幂等和共享状态隔离原则核对，按 verify-optisensus 记录复验，按 real-world-testing 复核 HTTP 发布边界与相邻合法路径。

本轮无可用业务测试 JWT 签发材料，线上正向身份、跨空间授权、新单受理与查单、跨实例故障接管、取消及迟到回执均待验。远端容量、真实 COS、付费供应商及第 11 节其他未闭环项保留。QA-RUNTIME 维持 in-progress，不放行 QA-FINAL。

## 13. 真实调用补充（2026-12-27 UTC）

- **模型入口**：当前部署 `platform-api 14e58961` 完成 Chat、TTS、文件转写、OCR、实时 ASR `-002` 五类最小真实调用，均成功；实时 ASR `-001` 为验收客户端等待器缺陷，已用新固定键 `-002` 通过。四个真实视频/媒体能力调用发生在祖先 release `9aee77e81c74`：MediaKit 深度、人声分离、VAD、HappyWan reference（视频+音频参考）均成功，详见 [QA-AI 真实汇总](QA-AI/real-20261227/SUMMARY.md) 与 [MediaKit 远端统计](mediakit-20261227/remote-9aee-verification.json)。
- **计量与费用**：上述真实调用用量均 `state=unknown`，不能推断为零费用或已结清；Seedance 在 `14e58961` 单次返回 `MODEL_PROVIDER_REJECTED`、无任务号与产物，未重投。
- **COS**：真实桶 `recordings/optisensus/` 前缀已验证 GetBucketLocation、PUT、HEAD、GET 与 Range；`DeleteObject`、版本控制、CORS、ACL 查询仍 403，浏览器 OPTIONS 返回 403 `PreflightMissingAllowOriginHeader`。完整上传生命周期与清理未闭环。
- **仍阻断项**：远端正身份、跨空间授权、真实新单受理/查单、跨实例故障接管、取消与迟到回执、远端队列容量、生产容量策略、真实 COS 全生命周期、供应商费用与授权仍是阻断。QA-RUNTIME 保持 `in-progress`，不签收。

## 14. 断网渲染与双仓复验

版本　业务 f5eaca11，测试套件修复 8172b694，合入 6edaf82c。双仓本机回环采用业务 e5697679、中台 e818e38d。真实环境仍按前述证据分别判定。

复跑　在隔离的 colima-optisensus 上下文确认本地有 optisensus-qa-runtime-r2:base-10725fd1 与 optisensus-render-sandbox:1。使用禁拉取的 Docker 入口并设置 OPTISENSUS_RENDER_DOCKER_SUITE_TIMEOUT_MS=240000，执行 `pnpm --filter @optisensus/api test:render-docker` 及 `pnpm --filter @optisensus/api test:hypit-grid`。

结果　预置运行镜像使用了旧数据库入口，缺少 replaceIcSkills，混音测试在导入阶段失败，首轮 10/11。将本版数据库包描述和源码与 API 一同打包，保留原检查。隔离容器 production 11/11、串行 3/3，整合树复跑相同。另验宫格 1/1、断网 Linux 探针 10/10 及 8 个文件 42/42。本机 macOS 审批和 Popost HTTP 17/17。没有使用真实供应商或生产环境。

- Linux arm64 实测卡片为 320×180、10 fps、3 帧，中文可读。转码 320×180、15 fps、8 帧，AAC 双声道 48 kHz，视频和音频相差约 0.33 ms。两片均完整解码。
- 自研 Hypit 兼容渲染中，同轨双片段共窗拒绝且无产物。单片段和分轨分别输出 720×1280、30 fps、150 帧、5 秒。保留同轨差异。未获许可的执行仍拒绝。
- 双仓使用 `pnpm test:integration run --target local-synthetic`，本机批次 cny-1228-a05 的 integration-evidence.json 为 ok，耗时约 50 秒，失败列表为空。该结果只覆盖本机双批隔离与清理。
- 未覆盖生产 Linux 全流程、真实 COS、商业授权与音画主观容差，QA-RUNTIME 继续保留待验。

## 15. Linux arm64 单段重做（2026-12-28 UTC）

业务 `5ac47e09`。JM-012 在 `473131a4` 的初次断网回归因缺少 OpenCV 返回 502，补齐缓存后通过。本轮按当前预算实现复跑。第一次临时解释器路径检查未通过，改用容器内绝对路径后执行原 HTTP 测试，1/1 通过，13.115 秒。

使用 Node 26.14.0、Python 3.14.4、FFmpeg 8.0.1 和临时 PostgreSQL 17.12。按 uv.lock 校验本地 NumPy 2.5.5 与 opencv-python-headless 4.14.0.94，容器内复核摘要。观察到测试期间实际读取人脸脚本和级联文件。仅第二段新增一次提交与一次结算，保留旧版下载摘要，首尾段的状态与原始字节不变。

应用使用 UID 10001，仅有回环网络。两批资源均已清理。中台和存储使用替身。镜像未持久安装依赖，复跑仍需缓存。私有复跑入口为 ic011-import-qa 工作树的 `.cache/linux-jm012/run.py`，对应 `run2.log` 和 `SHA256SUMS`。本项只覆盖指定段重做。

## 16. 媒体取消与缓存（2026-12-28 UTC）

中台 `e818e38d` 首次独立全量运行，API 1055/1056。execution-media.e2e.test.ts 第 913 行断言存储未写入，实际已写。单跑取消和续签时可以观察到慢速读取，先探测同源媒体后，取消场景在 5 秒内没有发起预期的读取。读取缓存按作用域和内容摘要复用，单改 URL 无法制造慢速下载。

中台 `2a2aa682` 仅修改测试和 HTTPS 模拟存储。为测试用 MP4 增加独立 free box，音视频内容不变。等存储实际收到慢速 GET，再核对任务处于 running，然后取消或续签。继续要求取消后没有产物、零写回、释放预留、计算量为正、费用为零、重复取消只有一张回执。媒体文件全套 20/20。先探测和转码再执行取消与续签，四项连续 20 轮通过。

独立热缓存实验证明取消与写入需要分开核对。合成输入预热后 100 次均未再次 GET，20 次正常发布，80 次取消均无公开产物、用量释放且单一回执。早取消 20 次无 PUT。输出探测结束发起取消的 20 次在 API 收到取消后、响应前发出 PUT。另有 20 次在取消前写入等待应答，20 次在取消前收齐字节、202 后才模拟提交存储。后一组没有在 202 后新发请求。本次限于模拟存储，未证明真实存储可即时删除已传输对象。详见独立中台工作树 20261228-cny-cancel-qa 的 `.cache/mp003/report.md`、repeat.jsonl 与 checked.txt。

中台干净树 `2a2aa682` 的 `platform:verify` 全套检查 通过。平台脚本、边界、类型、格式、lint、构建均通过。SDK 27、数据库 74、API 1056、媒体 Worker 162，合计 1319 项。另有 11 项启停、异常、降级和切换回退演练通过。

### 取消后未登记的写入

业务 `e62e258c` 与中台 `e818e38d` 分段复验。业务取帧和派生均签发 result。API 重启后同键重放 409，原画布未变，用户尝试读取、登记及撤权访问均 403。业务定向 6 项和重启探针 1 项通过。中台正式存储、API、Worker、FFmpeg 和临时 PostgreSQL 配合模拟桶，分别在取消前返回存储成功、在取消 202 后才传完最后一段。两单终态均为 cancelled，输出为空，回执唯一。

两件上传结果在私有暂存卷分别占 34512 和 34737 字节，没有提升到模拟桶。用模拟时钟推进到第 31 天，两件仍为 uploaded。同域具有 storage.write 的服务用原 writeId 及摘要补登返回 201，重放 200，版本一致，取消的执行仍未发布。普通用户无此权限。未登记 temp 到期已清理，持有版本受保护，重复清理无额外删除。中台存储回归 6 项通过。

MP-002 允许补登记。不能将所有已上传 result 当作 24 小时到期的临时文件。尚缺能区分确定取消和待补登记写入的回收依据，部署侧外部卷策略也未核验。夹具销毁不计为自动清理。业务证据在 ic011-tests-qa 的 `.cache/late-object/report.md`，中台证据在 20261228-cny-cancel-qa 的 `.cache/late/{split,grant}.jsonl`。

## 17. 中台调用与权限矩阵（2026-12-28 UTC）

业务 `73df22a6`，中台 `e818e38d`。首跑探针误判幂等重放应返回 201，另有同步子进程阻塞回环请求。按重放 200 和异步启动复测，双仓回环 1/1，十个文件定向 35/35。ic011-import-qa 的 `.cache/qa-runtime-map/` 保存 report.md、pins.log、sdk2.log、speech.log 与 targeted.log。业务客户端按锁定声明使用 HTTP，另以中台编译后的 SDK 验互操作。

| 编号 | 提供方与调用方 | 实测范围 |
| --- | --- | --- |
| MP-001 | service-auth 与业务身份探测 | 合法 200，非法声明 401，已认证越界 403 |
| MP-002 | 存储 0.2.0 与资产客户端 | 上传、签读、原空间读取成功，跨空间 403 |
| MP-003 | 媒体 SDK 0.3.2 与业务媒体客户端 | H264 探测 480×270，v2 省略编码，v3 返回 h264，旧版不支持的裁切发前拒绝 |
| MP-004 | 平台执行服务与业务调度 | 仅权威 204 按策略允许补交，404 和未知状态不自动重发 |
| MP-005 | 模型服务 0.8.0 与业务网关 | IC、CY 同用户共享目录、限流与撤权，同键各自独立。跨域查单、取消、用量和追踪均拒绝，上游仅两单 |
| MP-006 | 语音服务 0.5.1 与语音网关 | 旧无锁和新版匹配通过，五种错误声明被拒。实时语音业务接入仍缺 |
| MP-007 | 业务渲染沙箱和平台存储、媒体 | 容量或用户组不匹配拒启并释放，匹配时启动一次 |
| MP-008 | 深度及 OCR 适配器和业务视觉流程 | 乱序恢复、越界拒绝、缺接缝不出轨迹、AVI 可解码 |
| MP-009 | 共享执行限制与业务执行器 | 并发、内存、临时盘超限拒启 |
| MP-010 | MP-COST 0.8.0、MP-CNY 1.0.0 与预算客户端 | 错主体拒绝，未知费用保留待核，未实扣 |
| MP-011 | 模型计量与即梦编排 | JM-010 八项含失联只查原单、租约恢复和一次结算 |
| MP-012 | 平台追踪与业务观测 | 同空间查到调用号且不含合成提示词，跨空间 404，普通及只读成员拒绝 |

本机模拟未覆盖远端身份、真实 COS 与模型、生产容量、外部追踪和干净 Linux 的逐引擎交付。

## 18. 三台取帧联验（2026-12-28 UTC）

业务 `e62e258c` 上新增 `ab25fb74` 四个测试文件，中台 `2a2aa682`。原树连续两轮通过，整合树 `2ba44097` 首次登记检查只缺 qa-frame-pair.test.mts。将其纳入 API 的 test:qa 后，登记 3/3、取帧 4/4（含父项）通过。两仓先构建，设置 OPTISENSUS_RUNTIME_ROOT 指向同版中台，业务根运行 `node --test --test-timeout=200000 apps/api/test/qa-frame-pair.test.mts`。正式业务 API 触发对账，使用双仓临时库、Redis、本地存储与正式媒体 Worker。首轮夹具把 CY 附件相对时间当作绝对值，另有跨任务计量混算，已按附件时间基准和相应用途核对。

| 用途 | 输入时间与结果 | 边界 |
| --- | --- | --- |
| IC-015 | 90°，PTS 63488 取到 61440 | 4 秒终点返回 422 |
| CY-007 | 270°，首帧 40960，PTS 104448 取到 102400 | 终点 106496，业务已登记输出 |
| JM-006、JM-012 | 270°，首段尾帧 61440，重复请求命中缓存 | 预览和传输下载相同，发布用途返回 400 |

时基 1/16384，旋转后 720×1280，核对四角、中心、内容摘要和 SDK 记录。跨空间及无读权限均为 403，每台一单，计量结算且供应商费为零。模型和语音复核是模拟。首段与分段分别上传相同内容、版本不同，重提尾帧仍命中原缓存，重做第二段返回 409 且没有新增模型单。此反例证明版本保护，恢复路径仍需复验。首败、两次复跑、清理记录在 ic011-tests-qa 的 `.cache/frame-pair/`。

## 19. JM-006 与 JM-012 尾帧换版恢复（2026-12-28 UTC）

业务 `b124abae`，中台 `2a2aa682`。首次登记检查仅缺 qa-jm-frame-bind.test.mts，加入 test:qa 后登记 3/3。执行 `node --test --test-timeout=205000 --test-concurrency=1 apps/api/test/{qa-jm-frame-bind,qa-frame-pair,qa-jm-cny-runtime}.test.mts`，与 IC-010 两个测试文件同批共 36/36，含父测试。

- 首段正式生成后取帧，仅重做第二段，首段版本与摘要保持。手动再上传相同字节会产生新版本，仅重新提取仍会取旧绑定。旧帧重做拒绝。使用当前分段原上传编号与摘要完成首段绑定后，提取新帧、重做第二段和重放均通过。
- 首败还包括同段回执待核时预览可用、提交却返回 409。修正后预览与提交均阻断，核对模拟账单后可恢复。使用正式业务与中台服务、本机视频和语音替身。以上验证 HTTP 恢复，未验证过期上传编号和用户从网页直接重绑。

## 20. 取消与补登记共用写入授权（2026-12-28 UTC）

中台 `2a2aa682`，本机临时 PostgreSQL、模拟 COS，MP-003 v3 裁切与 MP-002 写入。首轮假设一份授权只服务一个执行，实际出现两个执行号。复测[20 个独立批次](qa-final-1228/cancel-reuse-2a2aa682.json)，每批同一写入授权和相同内容分别对应已取消、已成功的执行。40 个取消单都没有发布，释放数量为零，每单一笔回执。存储时钟推进至第 31 天，两件未登记结果仍存在。跨实例清理与补登记并发时登记返回 201，重放 200。复制后登记中断时保留待补登状态，随后可恢复。

依据中台 `platform/contracts/mp-002/README.md` 的清理互斥与流式发布约定，不能单凭某次取消判定整份 result 可删除。旧授权继续保留补登记语义。若要自动回收此类写入，需先明确专用写入的独占关系和废弃条件，并与续签、写入、提升和补登记互斥。未调整线上策略。每批临时库和测试目录均已回收，不能据此推定外部暂存卷的实际留存期限。

## 21. 已部署中台与 CY 跨机取帧（2026-12-28 UTC）

本机业务 `9d424897` 使用临时 PostgreSQL、合成用户和合成片，连接已部署的 `platform-api 14e58961`。API 和 Worker 均就绪。每批使用新的命名空间，分别创建一次任务，未重投。此路径使用远端中台本地存储，不涉及真实腾讯云 COS 或外部模型。

首批 `rf675408dbc0` 取帧成功，附加查单探针遗漏租户、命名空间和主体请求头，返回 400。读取时误用 Worker 的写入标识，本人和异空间均为 403。首批未证明跨空间隔离。改用正式业务登记版本号，并补齐查单头后运行第二批 `rf7305338c02`。

| 第二批检查 | 原命名空间 | 同主体另一命名空间 |
| --- | --- | --- |
| 签名身份探针 | 200，字段一致 | 200，字段一致 |
| 执行 | 创建 201，running → succeeded，尝试 1 次，进度 100% | 查单 403 |
| 用量 | 200，唯一关联已结算，数量 1 | 404 |
| 登记版本预览 | 授权 201，下载 200 | 403 |

输入 H.264 为 4 fps 的 0.75 秒合成片。请求 0.625 秒，命中第 3 帧，起点为 8192/16384 秒。[远端返回的 JPEG](qa-final-1228/cy-remote-14e58961.jpg) 为 1280×720，6522 字节。Worker、业务登记和下载摘要均为 `3c6aa8723b6ca29ed7152468f6512491611b10612e34ea302b5906679794946a`。独立 FFmpeg 解码为 RGB24，在 y=360、x 分别为 100、640、1100 处读得 (254,0,0)、(0,254,0)、(1,0,254)。

临时账户计算量和供应商费用两项预留均清零，共四条流水。计算量结算 196 ms，余额 99804 ms。供应商计量 0 微元，未查询实扣账单。两批均释放本批素材引用并删除业务素材，待处理记录为零。临时库、网络、卷和端口回收，未证实远端物理文件清除。跨实例接管、容量和真实 COS 仍待验。另见[当前业务与旧部署的真实调用及历史用量复查](QA-FINAL.md#9d424897-回归与真实环境复查2026-12-28-utc)。

## 22. 三台取帧与旧客户端回查（2026-12-28 UTC）

业务 `d7a37e0a`，中台 `2a2aa682`。两仓提交分别包含 `ab25fb74`、`336d1c14` 和 `a184047c`、`1105ba99`、`d85e353d`。本机正式 HTTP、SDK、Worker、临时 PostgreSQL 和 Redis。合成 4 秒源片，4 fps，时基 1/16384。三台实际命中序号 15，按四角颜色验证方向，白色中心只出现于末帧。见[从左至右 IC、CY、JM](qa-final-1228/frames-3.png)。

| 工作台 | 旋转 | 目标 → 实际 PTS | 输出 | 本机计量 |
| --- | --- | --- | --- | --- |
| IC-015 | 90° | 63488 → 61440 | PNG 5609 字节 | 250 ms |
| CY-007 | 270° | 104448 → 102400 | JPEG 8230 字节 | 153 ms |
| JM-006 / JM-012 | 270° | 尾帧 → 61440 | PNG 5612 字节 | 172 ms |

IC 源片终点 422。CY 源偏移 2.5 秒，附件时间仍为相对 3.875 秒。JM 重查命中缓存，同摘要换版拒用旧帧，重新绑定后仅重做第二段。本人预览授权 201、读取 200，跨空间及探测权限调用执行均 403。三笔逐单核对执行号和用量号，各结算一次，供应商计量为 0，未推算实扣。语音、视频生成和账单使用替身。

在业务仓指定本机中台根路径 `OPTISENSUS_RUNTIME_ROOT`，运行 `node --test --test-concurrency=1 --test-timeout=205000 apps/api/test/{qa-frame-pair,qa-jm-frame-bind}.test.mts`。本轮增加只读 SDK 查单后 6/6 通过。另批 v1 读取 v2 原单 4/4 通过，摘要一致，仅旧版输出字段可用，未用旧版推断时间。首次将 Vitest 文件交给 Node，修正运行器后业务 33、Vitest 32、中台 SDK 19 项通过。

十份契约一致，MP-003 的 0.1.0、0.2.0、0.3.0、0.3.1、0.3.2 五份声明及 SDK 类型检查通过。对照各版原始 schema 校验 37 个请求、82 个成功响应、164 个错误响应。合计 283 个通过，保留 Ajv 的 10 条类型提示。仅权威 204 按策略允许补交，404、超时、5xx 不盲投。独立树 `ic011-import-qa/.cache/frames-final/` 保存复跑脚本、首败和日志。三批回收完成。跨机结果单列于第 21 节。

## 23. 同机隔离联验与逐引擎复验

版本　业务 `d7a37e0a`，中台 `2a2aa682`。宿主运行正式业务 API，Colima 内以只读根目录、独立网络、临时 PostgreSQL 17 和 Redis 运行 Linux arm64 API 与媒体 Worker。三个成功批次均从两项运行服务读回同一中台提交，工作树无改动。就绪检查 200，追踪号原样返回。此处测试环境与宿主共用一台机器。第 21 节异机测试使用较早部署。

复跑　在 ic011-import-qa 的 `.cache/linux-pair` 用 `zsh .cache/linux-pair/runner.zsh` 依次传入 model、task、cost，核对该目录 23 份摘要及 `.cache/mp-all-matrix/report.md`。业务端可用 `node --test --test-concurrency=1 --test-timeout=240000 apps/api/test/{qa-frame-pair,qa-model-cost-runtime}.test.mts` 复跑原测试。独立 Linux 适配器另核对追踪及跨空间反例。渲染分组入口在 ic-mcp-1228 的 `.cache/linux-final/replay.sh`，原始结果为 core3、http2、extra 及 render 四组日志。独立树缓存不随仓库分发。

结果　MP-005-C 1/1，三台任务 4/4（含父项），费用 1/1。供应商和账单为替身。以下按 MP 编号记录提供方、调用方与实测边界。

| 编号 | 提供方和业务入口 | 核验结果 |
| --- | --- | --- |
| 001、002 | 服务鉴权与存储授权 → 身份探测、业务上传与读取 | 错签名、过期、夹带管理权限均 401，业务身份访问管理 403。原空间读 200，跨空间 403。真实 COS 另验。 |
| 003、004 | 执行 API 和媒体 Worker → MP-003 客户端及任务恢复 | SDK 0.3.2 回查与任务、用量一致，三台末帧索引 15。旧空键 404，新版 204。仅权威 204 按策略补交。 |
| 005、006 | 模型和语音服务 → 工作台模型网关及转写客户端 | 共享档案下 IC、CY 同键各自成单，重放 200，跨空间读及取消 404，限流 429，撤权 403 且账本不变。文件及实时语音在本机复验，未签网页麦克风。 |
| 007、008 | 业务渲染沙箱与深度网关 → 专属执行器和模型适配器 | 逐引擎结果见下。深度、VAD 和分离沿用本机回环及历史原单，未重新购买。 |
| 009、010 | 资源限额和用量服务 → 执行策略、预算与核价客户端 | 临时盘不足拒启。5 万 token 计算 3.25 元，模拟确认 3.10 元并发重交只计一次，冲突退回待核，旧价新单 409。 |
| 011、012 | JM 分段生成与追踪服务 → 生成重做、两仓追踪查询 | 错版首段拒绝重做，无新增发单。CY 同号同执行，业务 12 条、中台 16 条且仅 1 个执行。异空间两端 404。未向外部追踪服务发送。 |

首轮启动适配遗漏 API 重启入口。补齐后 Worker 因临时盘余量 463945728 字节低于 469762048 字节拒启。仅将测试容器临时盘上限从 512 MiB 提至 1 GiB。三个成功批次结束后回收独立环境。

### QA-RENDER

从业务提交取源码，在预置依赖的无网 Linux 容器内重建数据库包、API 和 Python 执行器。根目录只读，非 root，无宿主挂载和 Docker 套接字。首次 Chromium 内层沙箱不可用，测试启动器使用 `--no-sandbox`，外层仍隔离。临时 PostgreSQL 的初始化和两处测试启动入口改由隔离环境提供。补充 HTTP 首轮 11/16，剩余 5 项修正测试启动环境后 5/5。共离线 124、HTTP 19+11+5，去重 159 项通过。另有探针 10/10，七批容器、网络和卷均清零。

- Chromium [中文卡片](qa-final-1228/linux-card.png)命中 Noto Sans CJK SC，3 帧 300 ms。FFmpeg 转码 8 帧，视频与音轨相差 0.333 ms。
- 自研 Hypit 单片段与[双轨](qa-final-1228/linux-two-tracks.png)均 150 帧、5 秒。同轨共窗仍拒绝且无残片。Remotion 保持许可阻断。
- 自研 Popost 整片 30+46 帧，换旁白产生新摘要，旧版 ZIP 保持。审批撤销与换版后原快照不再放行。四组样片与成片分别逐字节相同，含上述引擎样片共 12 份视频另行完整解码。

签收覆盖本机与同机独立 Linux 测试环境。生产 Worker 沙箱、上游许可、异机同版部署、真实实扣及容量不在本项结论内。

<a id="frame-lock-20261228"></a>

## 24. 2026-12-28 · JM 尾帧与跨版本重做锁版复验

**首败**　业务 `525def23` × 中台 `c337e501` 的 API `test:qa` 退出 1，85 通过、2 失败、2 跳过。失败计入 JM-006 / JM-012 子例及其父例。单跑 `qa-frame-pair.test.mts` 和仅跑 JM 均在预算 PUT 前报“测试场景未记录开通号”。预置身份没有经过动态建台，测试夹具却从动态建台的进程内记录读取开通号，尚未进入尾帧业务。

**修复**　源提交 `c594213d` 与合入版 `f6f32cbb` 同父同树，仅改 5 个测试文件（+15/-9）。API 和 Web 夹具按本批空间、工作台与命名空间取得预置开通号，预算和定价共用该号，动态建台仍走原路径。Web 撤权前另遇固定引导凭据 401，改用本批测试上下文。保留撤权 403、尾帧缓存、异版本重做 409 和零新增派单断言。未改产品代码。

**修复树复验**　PG 16.9 和仓库默认 PG 17 均先复现、再各通过 4/4，JM 输出 PNG 摘要一致。PG 16.9 另有 7 文件 36/36、Web 2/2，共 42/42（含父例）。清理核对 27 个实例、16 个运行标识，服务与工作区残留均为 0。

**合入后复验**　`f6f32cbb × c337e501` 在 `apps/api` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 test/qa-frame-pair.test.mts`，IC、CY、JM 及父例 4/4。仓根执行 `pnpm --filter @optisensus/api test:qa`，21 文件 89 条，87 通过、0 失败、0 取消，真实 COS 与真实模型按开关跳过 2 条。两次命令均退出 0，单文件与整组重叠。该轮全部门禁的 62 个隔离 PG 16.9 实例和 14 个 Compose 项目零残留。夹具首败关闭。

原始记录按同级工作树定位。首轮见 `mp-vad-decision-1228/.cache/final-gate-1228/` 下的 `first-failure.md`、`qa.log`、`frame1.log`、`frame-min.log`。修复树见 `qa-ai-final-1228/.cache/qa-frame-fixture-1228/` 下的 `report.md`、`red16.log`、`red.log`、`final16.log`、`final17.log`、`web-red.log`、`web-final.log`、`web-pass.log`、`regression16.log` 与 `cleanup.log`。合入后见[锁版门禁与资源记录](QA-FINAL.md#final-lock-20261228)。
