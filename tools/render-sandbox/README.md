# 渲染沙箱镜像

`Dockerfile` 定义生产渲染容器沙箱镜像，基础镜像为仓库 CI 镜像
`optisensus-ci:node26.14.0-pw1.66.1-v4`（Ubuntu 26.04.1，由 `tools/dev/ci.Dockerfile`
从固定摘要的 Ubuntu 镜像构建），并在构建期强制校验：

- FFmpeg / FFprobe `8.0.1-3ubuntu2`（`ffmpeg=7:8.0.1-3ubuntu2`）
- 中文字体 `fonts-noto-cjk=1:20240730+repack1-1build1`（`Noto Sans CJK SC`）
- 无头 Chromium `Google Chrome for Testing 161.0.8219.4`（Playwright 1.66.1 headless shell）
- `ca-certificates=20261130ubuntu0.26.04.1`

Chromium 固定链接到 `/opt/render-sandbox/bin/chromium`，作为容器内默认路径。

## 构建

```sh
tools/render-sandbox/build.sh
# 等价于：
docker --context colima-optisensus build \
  --build-arg BASE_IMAGE=optisensus-ci:node26.14.0-pw1.66.1-v4 \
  -f tools/render-sandbox/Dockerfile -t optisensus-render-sandbox:1 tools/render-sandbox
```

可通过 `OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT`、`OPTISENSUS_RENDER_SANDBOX_IMAGE`、
`OPTISENSUS_RENDER_SANDBOX_BASE_IMAGE` 覆盖上下文、目标标签与基础镜像。

## 运行时配置

```sh
OPTISENSUS_RENDER_SANDBOX_DRIVER=docker
OPTISENSUS_RENDER_SANDBOX_IMAGE=optisensus-render-sandbox:1
OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT=colima-optisensus
# 可选：非 root 容器身份，默认取宿主进程 UID/GID（无法取得时回退 65534）
OPTISENSUS_RENDER_SANDBOX_UID=10001
OPTISENSUS_RENDER_SANDBOX_GID=10001
```

只有显式设置 `OPTISENSUS_RENDER_SANDBOX_DRIVER=docker` 或配置镜像时才使用 Docker；
`OPTISENSUS_RENDER_SANDBOX_DRIVER=local` 仅限非生产显式选择。`NODE_ENV=production` 下禁止 `local`，
未配置驱动的生产/测试进程均 fail closed，不再隐式回退宿主机。使用自定义 UID/GID 时，宿主暂存目录需由部署
保证归属该身份，`prepareDockerMounts` 只收敛权限（目录 0700、文件属主读写、跳过符号链接），不会改变属主。

## 运行时边界

- 容器固定非 root、`--network=none`、只读 rootfs、`--cap-drop=ALL`、`no-new-privileges`；`/tmp` 为 512MiB
  tmpfs（`SANDBOX_LIMITS.tmpfsBytes`）。
- 宿主可写挂载根在执行前检查可用空间，执行中按 `SANDBOX_LIMITS.diskCheckIntervalMs`（默认 250ms）采样目录总
  字节，达到 `tempDiskBytes`（1GiB）或采样异常即终止容器并返回 `RENDER_FAILED`/`TEMP_DISK_INSUFFICIENT`。
  这是宿主侧轮询保护，不是内核磁盘硬配额；容器 `/tmp` 的硬上限来自 tmpfs。
- `reapOrphanSandboxContainers` 通过可注入 Docker CLI 扫描带 `optisensus.render.sandbox=1` 与 job 标签的容器，
  跳过当前进程活跃登记或未超过宽限期（默认 10 分钟）的运行容器，清理已退出或失去活跃执行的容器；启动和每次
  命令/流结束后非阻塞调度。活跃登记只在当前 `apps/api` 进程内有效。
- **尚未拆分**：Docker 控制仍在 `apps/api` 进程内；独立 `render-worker` 进程、队列、部署边界、跨进程活跃登记与
  内核级磁盘配额仍待后续实现。
