# 生产渲染沙箱镜像。基于仓库 CI 基础镜像（Ubuntu 26.04.1 + 固定版本 FFmpeg/字体/Playwright Chromium）。
# 构建命令见 tools/render-sandbox/build.sh 与 README.md。
ARG BASE_IMAGE=optisensus-ci:node26.14.0-pw1.66.1-v4
FROM ${BASE_IMAGE}

# 构建期强制校验干净 Linux 工具、字体与 Chromium 版本，版本漂移立即失败。
RUN set -eu; \
    grep -q '^VERSION_ID="26.04"$' /etc/os-release; \
    test "$(dpkg-query -W -f='${Version}' ffmpeg)" = "7:8.0.1-3ubuntu2"; \
    test "$(dpkg-query -W -f='${Version}' fonts-noto-cjk)" = "1:20240730+repack1-1build1"; \
    test "$(dpkg-query -W -f='${Version}' ca-certificates)" = "20261130ubuntu0.26.04.1"; \
    test "$(ffmpeg -version | head -n1)" = "ffmpeg version 8.0.1-3ubuntu2 Copyright (c) 2000-2025 the FFmpeg developers"; \
    test "$(ffprobe -version | head -n1)" = "ffprobe version 8.0.1-3ubuntu2 Copyright (c) 2007-2025 the FFmpeg developers"; \
    fc-match "Noto Sans CJK SC" | grep -q 'NotoSansCJK'; \
    case "$(uname -m)" in \
      aarch64) arch=arm64 ;; \
      x86_64) arch=x64 ;; \
      *) echo "unsupported arch $(uname -m)" >&2; exit 1 ;; \
    esac; \
    chrome="/opt/playwright/chromium_headless_shell-1260/chrome-headless-shell-linux-$arch/chrome-headless-shell"; \
    test -x "$chrome"; \
    test "$("$chrome" --version)" = "Google Chrome for Testing 161.0.8219.4"; \
    mkdir -p /opt/render-sandbox/bin; \
    ln -sf "$chrome" /opt/render-sandbox/bin/chromium; \
    rm -rf /var/lib/apt/lists/*

ENV PATH=/usr/bin:/bin \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    HOME=/tmp \
    TMPDIR=/tmp \
    XDG_CONFIG_HOME=/tmp \
    XDG_CACHE_HOME=/tmp
USER 65534:65534
WORKDIR /tmp
