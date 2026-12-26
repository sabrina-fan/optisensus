# ENG-SANDBOX　生产渲染沙箱运行时适配

- 票号　ENG-SANDBOX
- 版本　work/sandbox-runtime（基线 0ead0127；首轮提交 242d584d + 本轮 fix(render) 提交）
- 复跑　见下方“复跑命令”
- 结果　本地定向与相关 API 回归通过；真实 Docker 容器沙箱集成 11/11 通过；生产 fail-closed 新用例通过；`pnpm check`、`pnpm architecture --fitness`、`git diff --check` 通过；`pnpm verify` 仅阻断于仓库既有 knip。

## 改动范围

- 新增 `apps/api/src/render/sandbox-config.ts`、`sandbox-types.ts`、`sandbox-job.ts`、`sandbox-capture.ts`、`sandbox-command.ts`、`sandbox-docker.ts`、`sandbox-stream.ts`、`sandbox-runtime.ts`、`chromium-launch.ts`，统一封装运行时选择、最小挂载、宿主路径映射、环境白名单、Docker 固定约束、硬超时与强制清理。
- `process.ts` 保留公开入口并转交适配层；生产环境 (`NODE_ENV=production`) 未配置 `OPTISENSUS_RENDER_SANDBOX_IMAGE`/`driver=docker` 时 `RENDER_SANDBOX_UNAVAILABLE` fail closed，禁止 `driver=local` 与宿主机自动回退。
- Docker 约束：`--network=none --read-only --cap-drop=ALL --security-opt no-new-privileges --pids-limit 256 --memory 1024m --memory-swap 1024m --cpus 1 --user 65534:65534 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --pull=never`；仅挂载任务 scratch（`/work/input`、`/work/frames` 只读，`/work/work`、`/work/output`、`/work/stage`、`/work/profile` 可写，渲染暂存额外 `/work/stage-out`）；容器环境固定白名单，Docker CLI 不转发宿主凭据环境；容器带标签 `optisensus.render.sandbox=1`、`optisensus.render.job=<job>`，退出/超时后 `docker rm -f` 并 inspect 确认清理。
- Chromium 改用 `--remote-debugging-pipe`（Docker 内经 `/bin/sh -c 'exec "$@" 3<&0 4>&1'` 映射 stdin/stdout），保留 `--host-resolver-rules=MAP * ~NOTFOUND`、后台外联关闭、CDP `Fetch` 外联拦截、`Browser.getVersion` 版本读取、启动超时和容器清理；不发布调试端口、不使用 `--network=host`。
- 真实调用方统一接入：`free-sandbox`、`book-studio-renderer`、`render-card`、`render-ffmpeg`、`popost media-run`/`renderer.service`/`scene-capture`/`video-encode`、`render-fixed`/`engine-support`/`preflight`、`remake-plan`、`editor-delivery`、`media.ts`；popost 拼接清单内路径也经 `job.mapPath` 映射。
- 生产接线补齐（统一 `SandboxJob` 语义）：
  - 音效：`sound-media-tools.ts` 以 `openMediaWorkspace`/`closeMediaWorkspace` 为每个临时工作区创建 scratch + `SandboxJob`，输入置于 `scratch.inputDir`（容器 `/work/input` 只读），工作文件置于 `scratch.workDir`（`/work/work` 可写），FFmpeg/FFprobe 命令携带 `job` 与 `toolRole`；`sound-media.service.ts` 的 `render`、`verifyStored`、`decodeOutputAudio` 均在 `finally` 清理工作区，生产未配置沙箱时转为 `SOUND_RENDER_FAILED`（消息带 `RENDER_SANDBOX_UNAVAILABLE`），不执行宿主机 FFmpeg。
  - JM：`reference-media-core.ts`、`reference-media-video.ts`、`review-media.ts`、`composition-media.ts` 均以 scratch/job 上下文传递输入与工作输出路径；下载媒体写入 `inputDir`，裁切/语音/合成输出写入 `workDir`，FFmpeg/FFprobe 及拼接清单路径全部经 `job` 映射；`RenderError` 按既有语义映射为参考流程/成片失败，工作区在 `finally` 清理。
  - Hypit：`media-core.ts` 的 `MediaDeps` 新增可选 `sandbox`，存在时所有 FFmpeg/FFprobe 经 `runSandboxCommand` 携带 `job`/`toolRole` 执行并映射错误码；缺失时保持原 `runProcess` 本地测试行为。`render.ts` 为每次渲染创建 scratch/job（额外只挂载暂存目录 `/work/stage-out`），Chromium 改经 `job.launchChromium` 管道 CDP，并复用 `render/chromium.ts` 完成页面加载、字体读取（`#hypit-caption`）、外联拦截（`blockedRequests` 非空即失败）、逐帧截图、超时与清理；输出仍经 `withStagedOutput` 原子发布并执行媒体探测/渲染规格校验。删除旧的宿主机 WebSocket 启动器 `hypit/chromium.ts`。
- 镜像入口：`tools/render-sandbox/Dockerfile`、`build.sh`、`README.md`。镜像基于仓库既有 CI 镜像 `optisensus-ci:node26.14.0-pw1.66.1-v4`（由 `tools/dev/ci.Dockerfile` 从固定摘要 Ubuntu 26.04 构建），构建期强制校验 FFmpeg/FFprobe `8.0.1-3ubuntu2`、`fonts-noto-cjk=1:20240730+repack1-1build1`、`Noto Sans CJK SC`、无头 Chromium `Google Chrome for Testing 161.0.8219.4` 与 `ca-certificates` 版本。
- 测试：新增 `render-runtime.test.mts`、`render-runtime-docker.test.mts`、`render-runtime-consumers.test.mts`、`render-sandbox-docker.test.mts`、`render-sandbox-docker-render.test.mts`、`render-sandbox-docker-consumers.test.mts`、`render-sandbox-docker-hypit.test.mts` 及 support 文件（含 `render-runtime-support.mts`、`render-sandbox-docker-support.mts`、`sandbox-consumer-fixtures.mts`）；API HTTP/图书测试 harness 显式使用 `NODE_ENV=test`（受控本机路径），生产 fail-closed 由 `render-runtime` 与 `render-runtime-consumers` 覆盖。

## 首败与修复

1. TDD 红阶段：`render-runtime.test.mts` 首次运行因 `sandbox-config.ts` 尚未实现报 `ERR_MODULE_NOT_FOUND`；实现配置与 job 基础后 3/3 通过。
2. 接入生产 fail-closed 后首次运行 `render-http.test.mts`：预检用例被生产无 Docker 配置拦截（`RENDER_SANDBOX_UNAVAILABLE / SANDBOX_DRIVER:production-requires-docker`）。测试 API harness 原本以 `NODE_ENV=production` 启动但仍在本机跑渲染；改为 `NODE_ENV=test` 后 5/5 通过，生产拦截仍由单测和容器模式覆盖。
3. 首次真实 Docker 集成（嵌套 runner）失败 4 项：
   - `/work` 挂载目录排序断言写错（实际按字母序 `frames,input,output,profile,stage,work`），修正断言。
   - Chromium 容器内 `Target.createTarget` 后 `Page.enable` 等 CDP 超时；复现看到 stderr `pthread_create: Resource temporarily unavailable (11)`，确认 `--pids-limit 64` 对无头 Chromium 线程数过低。将 PID 限额调整为 256 后，容器内 `Browser.getVersion`、`Page.enable`、`Page.navigate`、`Runtime.evaluate`、截图全链路通过，并同步固定约束单测。
4. 静态检查：首次 `pnpm architecture --fitness` 报类型循环（`sandbox-types` ↔ `chromium`）以及函数长度/参数/复杂度超限；拆分 `chromium-launch.ts`，移动 Chromium 类型到 `sandbox-types.ts`，拆小 `dockerFailure`/`runDockerCommand`、`versionLine`、`encodeFilm`、`renderLayoutPreviews`/`remake-plan` 辅助函数并拆分测试文件。首次 `pnpm check` 报 14 个文件格式与 TS `ProcessEnv`/`MediaContext` 类型问题，运行 `pnpm fix` 并修正配置入参类型后通过；同时清理新增未使用导出（`pnpm knip` 中本票文件已无告警）。
5. 新 Docker 调用方测试首跑 10/11：SoundMediaService 断言读取 `output.width`，实际探测结果嵌套于 `output.video`；修正断言字段后 11/11 通过。
6. `hypit/render.ts` 改写后 TypeScript `noImplicitReturns` 报 `captureProgramFrames`/`encodeFrames` catch 分支可能返回 undefined（TS2366）；改为 `return mapRenderFailure(error)` 后类型检查通过。
7. 接入新测试后 `pnpm check` 报 3 个新测试文件未格式化；运行 `pnpm fix apps/api/test/render-runtime-consumers.test.mts apps/api/test/render-sandbox-docker-consumers.test.mts apps/api/test/render-sandbox-docker-hypit.test.mts apps/api/test/support/sandbox-consumer-fixtures.mts` 后复跑通过。首次 `pnpm architecture --fitness` 报 `newDebt 2`（两个新测试函数 147/92 行超过 60 行上限），拆分测试辅助函数并使用表驱动断言、抽取 `sandbox-consumer-fixtures.mts` 后 `newDebt 0`（新增重复率 1.73%）。
8. `pnpm knip` 报本票新增未使用导出类型 `MediaSandbox`、`Tools`；移除导出关键字后本票文件无告警，仓库既有 `tools/dev/recovery/*`、`qa-load-*`、`qa-cy-*` 告警保持不动。

## 复跑命令与结果

### 本地定向与相关回归

```sh
pnpm --filter @optisensus/api build
node --test --test-concurrency=1 --test-timeout=240000 \
  apps/api/test/render-sandbox.test.mts apps/api/test/render-process.test.mts \
  apps/api/test/render-chromium.test.mts apps/api/test/render-runtime.test.mts \
  apps/api/test/render-runtime-docker.test.mts apps/api/test/render-engine-card.test.mts \
  apps/api/test/render-engine-preflight.test.mts apps/api/test/render-engine-transcode.test.mts \
  apps/api/test/render-cli.test.mts apps/api/test/render-http.test.mts \
  apps/api/test/render-sandbox-docker.test.mts apps/api/test/render-sandbox-docker-render.test.mts \
  apps/api/test/book-studio-creation-render.test.mts apps/api/test/book-studio-creation-free-domain.test.mts \
  apps/api/test/remake-plan-media.test.mts apps/api/test/editor-delivery-domain.test.mts
```

结果：60 项中 53 通过、7 项 Docker 集成用例按环境变量跳过、0 失败。

```sh
node --test --test-concurrency=1 --test-timeout=180000 \
  apps/api/test/render-runtime-consumers.test.mts \
  apps/api/test/render-sandbox-docker-consumers.test.mts \
  apps/api/test/render-sandbox-docker-hypit.test.mts
```

结果：5 项中 1 通过、4 项 Docker 集成用例按环境变量跳过、0 失败；`生产环境未配置真实沙箱时声音、JM 与 Hypit 调用方均拒绝宿主机执行` 通过（宿主机 wrapper 标记未生成、无输出、无沙箱容器）。

```sh
(cd apps/api && OPTISENSUS_TEST_REPORTER=spec node ../../tools/dev/node-test.mts \
  --test-concurrency=1 --test-timeout=180000 \
  test/render-runtime-consumers.test.mts test/render-runtime.test.mts \
  test/render-runtime-docker.test.mts test/render-sandbox-docker.test.mts \
  test/hypit-render-export.test.mts test/hypit-source-media.test.mts \
  test/hypit-svml-compile.test.mts test/sound-http.test.mts \
  test/jm-008-reference-domain.test.mts test/jm-008-reference-http.test.mts \
  test/jm-segment-review-domain.test.mts test/jm-segment-review-http.test.mts \
  test/jm-final-composition-domain.test.mts test/jm-final-composition-http.test.mts)
```

结果：67 项中 64 通过、3 项既有 Docker 测试按环境变量跳过、0 失败（覆盖音效 HTTP 回归、JM 参考媒体/审核/成片合成回归、Hypit 导出/源媒体/编译回归与生产 fail-closed）。

```sh
node --test --test-concurrency=1 --test-timeout=300000 \
  apps/api/test/popost-domain.test.mts \
  apps/api/test/book-studio-creation-single-http.test.mts \
  apps/api/test/popost-http.test.mts
```

结果：14/14 通过（含自由创作确认后沙箱渲染与恶意外联阻断、图书单条/批量 HTTP 回归、popost 许可/访问隔离与渲染回归；100.1s）。

```sh
node --test --test-concurrency=1 --test-timeout=240000 \
  apps/api/test/hypit-render-export.test.mts apps/api/test/render-output-probe.test.mts
```

结果：6/6 通过（既有 Hypit 导出与渲染输出探测回归保持通过）。

### 静态与工程检查

```sh
pnpm check
pnpm architecture --fitness
git diff --check
```

结果：`pnpm check` 通过（JS/TS 3493、Python 10、TS 7.0.2；Ruff、ty、Import Linter、Oxlint、Oxfmt、TS 通过）；`pnpm architecture --fitness` 通过（28 项架构测试通过、`newDebt 0`、可维护性提醒 0、新增重复率 1.73%；信息提示 `apps/api/src/hypit 出向依赖增长 1 → 2` 不构成新增债务）；`git diff --check` 通过。

### 镜像构建与实际 Docker 验证

```sh
tools/render-sandbox/build.sh
docker --context colima-optisensus image inspect optisensus-render-sandbox:1 --format '{{.Id}} {{.RepoTags}}'
docker --context colima-optisensus run --rm --network=none --read-only --cap-drop=ALL \
  --security-opt no-new-privileges --user 65534:65534 --entrypoint /bin/sh \
  optisensus-render-sandbox:1 -c \
  'ffmpeg -version | head -1; ffprobe -version | head -1; /opt/render-sandbox/bin/chromium --version; fc-match "Noto Sans CJK SC"; grep PRETTY_NAME /etc/os-release'
```

结果：镜像 `sha256:745a926950576d7c17a1d4146410434a418edc4022f74ab2703f51b4478c596e`（`optisensus-render-sandbox:1`）；Ubuntu 26.04.1 LTS、`ffmpeg version 8.0.1-3ubuntu2`、`ffprobe version 8.0.1-3ubuntu2`、`Google Chrome for Testing 161.0.8219.4`、`NotoSansCJK-Regular.ttc: "Noto Sans CJK SC"`。

本机 `colima-optisensus` 以 `--mount none` 运行，宿主目录无法直接 bind mount 到容器；实际验证在 `optisensus-qa-runtime-r2:base-10725fd1` 嵌套 runner 中执行，挂载共享 VM 目录 `/opt/render-sandbox-run` 与 `/var/run/docker.sock`，子容器与 runner 使用同一路径，走真实 Docker daemon、真实镜像、`NODE_ENV=production` 与 `OPTISENSUS_RENDER_SANDBOX_DRIVER=docker`：

```sh
COPYFILE_DISABLE=1 tar -czf - \
  apps/api/src apps/api/dist \
  apps/api/test/render-sandbox-docker.test.mts \
  apps/api/test/render-sandbox-docker-render.test.mts \
  apps/api/test/render-sandbox-docker-consumers.test.mts \
  apps/api/test/render-sandbox-docker-hypit.test.mts \
  apps/api/test/support/render-sandbox-docker-support.mts \
  apps/api/test/support/render-fixtures.mts \
  apps/api/test/support/hypit-fixtures.mts \
  apps/api/test/support/book-studio-fixture.mts \
  apps/api/test/support/sandbox-consumer-fixtures.mts \
  apps/api/test/support/jm-014-composition-media.mts \
  apps/api/test/support/sound-http-fixtures.mts \
  apps/web/public/ic-013/fixtures |
docker --context colima-optisensus run --rm -i \
  -v /opt/render-sandbox-run:/opt/render-sandbox-run \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e NODE_ENV=production \
  -e OPTISENSUS_RENDER_SANDBOX_DRIVER=docker \
  -e OPTISENSUS_RENDER_SANDBOX_IMAGE=optisensus-render-sandbox:1 \
  -e OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER=1 \
  -e TMPDIR=/opt/render-sandbox-run/tmp \
  -e HYPIT_FFMPEG=ffmpeg -e HYPIT_FFPROBE=ffprobe \
  --entrypoint /bin/sh optisensus-qa-runtime-r2:base-10725fd1 \
  -c 'mkdir -p /opt/render-sandbox-run/tmp && tar -xzf - -C /work && cd /work && \
      node --test --test-concurrency=1 --test-timeout=180000 \
      apps/api/test/render-sandbox-docker.test.mts \
      apps/api/test/render-sandbox-docker-render.test.mts \
      apps/api/test/render-sandbox-docker-consumers.test.mts \
      apps/api/test/render-sandbox-docker-hypit.test.mts'
```

结果：11/11 通过（11 项均为真实容器执行，0 skip、0 fail；执行后 `docker --context colima-optisensus ps -aq --filter label=optisensus.render.sandbox=1` 输出 0 项）：

- `容器沙箱：SoundMediaService 混音、存证校验与输出音轨解码`：真实 Docker 模式下 `SoundMediaService.render` 完成合成与输出探测（320x180、30fps、60 帧），`verifyStored` 通过，`decodeOutputAudio` 解码出完整 PCM 长度。
- `容器沙箱：JM 参考媒体视频裁切、语音解码与最终合成`：真实 Docker 模式下人物（`head-motion-v2-min-pixels`）与产品（`video-crop-v1`，360x640）参考视频裁切/探测成功；审核片段解码合法片段通过、损坏片段映射 `JM_SEGMENT_MEDIA_INVALID`，人声与音轨 PCM 解码成功；两段片段经本地 HTTP 授权下载后完成最终合成（720x1280、24fps、约 8s、h264/yuv420p/aac/mono/44100）。
- `容器沙箱：Hypit 管道 CDP 渲染、字体与渲染输出验证`：`buildSvrRun` 在真实容器内经管道 CDP 渲染 `one-clip.svrun`，输出 720x1280、30fps、150 帧、5s、h264 + aac，读取到 CJK 字体，输出字节与 sha256 匹配，仅发布 `one-clip.mp4`。
- `容器沙箱：Hypit 渲染超时清理且不发布残片`：5s 超时返回 `RENDER_TIMEOUT`，不产生输出或残片文件，无残留容器。
- `容器沙箱：FFmpeg 固定版本、硬约束与宿主凭据隔离`：uid/gid 65534、rootfs 只读、`/tmp` 可写、仅 `lo` 网络、输入只读/工作区可写、固定工具版本、容器内 FFmpeg 编码 + ffprobe 探测、宿主 `OPTISENSUS_HOST_SECRET_PROBE` 不可见。
- `容器沙箱：无头 Chromium 管道 CDP、外联阻断与超时强制清理`：`Browser.getVersion` 返回 `HeadlessChrome/161.0.8219.4`，页面 `fetch` 到宿主回环服务被 CDP 拦截且宿主服务 0 命中，`close()` 与 700ms 超时后无残留带标签容器。
- `容器沙箱：真实卡片渲染与工具版本证据`：`renderFixedRecipe` 卡片配方在容器内完成 Chromium 截图 + FFmpeg 编码 + ffprobe 校验，manifest 版本与输出字节一致、无宿主凭据、scratch/stage 清理。
- `容器沙箱：真实转码渲染与静音路径`：`renderFixedRecipe` ffmpeg 配方在容器内完成预检探测 + 转码 + 输出校验，源片未变、scratch 清理。
- `容器沙箱：真实自由创作渲染与清理`：`renderFreeSandbox` 在容器内完成 6 帧自由创作渲染、音频编码与清理，判定 `HeadlessChrome/161.0.8219.4`、无残留容器。
- `容器沙箱：popost FFmpeg 与媒体探测适配层`：`ffmpegRun` + `probeMedia` 经 Docker job 生成并探测音调 WAV。
- `容器沙箱：book-studio 音频探测适配层`：`BookStudioRenderer.probeAudio` 经 Docker job 完成音频探测。

## 剩余边界与阻断

- 容器内 Chromium 以 `--no-sandbox` 启动：Ubuntu 26.04 对非特权用户命名空间有 AppArmor 限制，容器内 uid 65534 无法启用 Chromium 自带沙箱；隔离边界由容器约束（无网、只读根、cap-drop、no-new-privileges、非 root、cgroup 限额）承担。本地宿主机仅在 root 或显式配置时加 `--no-sandbox`。
- `pnpm verify` 本轮复跑仍在 `knip` 阶段失败（`工作区检查通过，JS/TS 3493...` 后 `knip 失败 1`）：因仓库既有未使用文件/导出（`tools/dev/recovery/*`、`qa-load-*`、`qa-cy-*` 等，均非本票修改）；本票新增文件已清理到 `knip` 无告警，未改动这些无关文件或阈值。
- 本机 `colima-optisensus` 为 `--mount none`，因此 Docker 实测使用嵌套 runner + 共享 VM 目录；生产 Linux 宿主直接使用 Docker bind mount 同一适配层路径，无需 runner。镜像定义验证了 arm64 本机环境，x86_64 架构分支已写入 Dockerfile 但未在本机实测。
