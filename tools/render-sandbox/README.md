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
```

`NODE_ENV=production` 时未配置镜像（或显式 `driver=local`）会直接 fail closed。
