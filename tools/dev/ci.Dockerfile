FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd

WORKDIR /opt/ci
# 更新项目清单时复用系统依赖和 Node 层。
COPY .node-version tools/dev/ci-setup.sh ./
RUN CI=true DEBIAN_FRONTEND=noninteractive sh ci-setup.sh

COPY package.json ./
RUN npm install --global --no-fund --no-audit --ignore-scripts "$(node -p 'require("./package.json").packageManager')"

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tools/contract-gen/package.json tools/contract-gen/
RUN <<'BUILD'
set -eu
export CI=true DEBIAN_FRONTEND=noninteractive
pnpm install --frozen-lockfile --ignore-scripts --store-dir /pnpm/store
pnpm exec playwright install --with-deps --only-shell chromium
rm -rf node_modules tools/contract-gen/node_modules /var/lib/apt/lists/* /root/.npm
BUILD

COPY --from=ghcr.io/astral-sh/uv:0.13.15@sha256:9e1afff0fa28872489c48436636abdb8b81f1a7cb4ad2052e73cb28b834f0027 /uv /usr/local/bin/uv
COPY pyproject.toml uv.lock ./
ENV UV_LINK_MODE=copy
RUN uv sync --locked --no-python-downloads && rm -rf .venv
WORKDIR /
