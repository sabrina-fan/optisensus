FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd

WORKDIR /opt/ci
COPY .node-version package.json tools/dev/ci-setup.sh ./
RUN CI=true DEBIAN_FRONTEND=noninteractive sh ci-setup.sh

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

WORKDIR /
