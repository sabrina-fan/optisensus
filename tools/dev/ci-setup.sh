#!/bin/sh
# 仅在 GitLab 的临时 Ubuntu 容器里准备系统依赖。
set -eu
test "${CI:-}" = true && test "$(id -u)" = 0 || exit 1
apt-get -qq update
apt-get -qq install -y --no-install-recommends ca-certificates curl git python3 ffmpeg xz-utils fonts-noto-cjk
case "$(uname -m)" in
  aarch64) arch=arm64; sha=99064162db575e6a4cf77a6c34ea278b41d535808078766ec6ebd833915e872b ;;
  x86_64) arch=x64; sha=9d71dc178e15eb59247e7acfc863b1ad501d0c8feffbec81ff775d43cfb0e8f1 ;;
  *) exit 1 ;;
esac
version=$(cat .node-version)
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
curl -fsSL --retry 2 --max-time 120 "https://nodejs.org/dist/v$version/node-v$version-linux-$arch.tar.xz" -o "$archive"
echo "$sha  $archive" | sha256sum --check -
tar -xJf "$archive" -C /usr/local --strip-components=1
npm install --global --no-fund --no-audit --ignore-scripts "$(node -p 'require("./package.json").packageManager')"
