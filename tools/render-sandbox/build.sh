#!/bin/sh
# 构建生产渲染沙箱镜像。可通过环境变量覆盖 Docker 上下文、镜像标签与基础镜像。
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
context="${OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT:-colima-optisensus}"
image="${OPTISENSUS_RENDER_SANDBOX_IMAGE:-optisensus-render-sandbox:1}"
base="${OPTISENSUS_RENDER_SANDBOX_BASE_IMAGE:-optisensus-ci:node26.14.0-pw1.66.1-v4}"
exec docker --context "$context" build \
  --build-arg "BASE_IMAGE=$base" \
  -f "$root/tools/render-sandbox/Dockerfile" \
  -t "$image" \
  "$root/tools/render-sandbox" "$@"
