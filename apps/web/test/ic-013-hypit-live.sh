#!/bin/bash
# 仓根先离线构建 database、api、web。MP_CORS=0 复现默认 MP-002 桩的浏览器下载失败。
set -euo pipefail
cd "$(dirname "$0")/../../.."
d=.cache/ic-build-live
mkdir -p "$d"
dc() { docker --context colima-optisensus "$@"; }
name="iclive-$(uuidgen | tr A-Z a-z)"
runner=optisensus-qa-runtime-r2:base-10725fd1
output=$(mktemp -d "$d/run.XXXXXXXX")
echo "$name $output"
cleanup() {
  local rc=$?
  dc cp "$name:/work/$d/out/." "$output/" || rc=1
  dc rm -fv "$name" >/dev/null || rc=1
  for child in $(dc ps -aq --filter "label=ic013.live=$name"); do
    dc rm -fv "$child"
  done
  dc rm -fv "$name-pg" >/dev/null || rc=1
  dc volume rm "$name"
  dc ps -aq --filter "label=ic013.live=$name" >"$output/remaining"
  dc ps -aq --filter "name=$name" >>"$output/remaining"
  dc volume ls -q --filter "name=$name" >>"$output/remaining"
  test ! -s "$output/remaining"
  echo "closed $name"
  exit "$rc"
}
dc volume create "$name"
trap cleanup EXIT
trap 'exit 124' TERM INT ALRM
dc run -d --network=none --pull=never --name "$name-pg" --memory=640m --pids-limit 180 \
  -e PGDATA=/tmp/data -e POSTGRES_HOST_AUTH_METHOD=trust --tmpfs /tmp:size=640m postgres:17-alpine
vol=$(dc volume inspect "$name" --format '{{.Mountpoint}}')
# Docker socket 仅用于控制器派生隔离的 MP-007 子容器。
COPYFILE_DISABLE=1 tar --no-xattrs --exclude=apps/web/.next/cache --exclude=apps/web/.next/dev -czf - \
  apps/api/src apps/api/package.json apps/api/dist apps/api/test apps/api/contracts \
  infrastructure/database/{dist,prisma,src,generated,support} tools/dev \
  apps/web/{.next,next.config.ts,test/support,test/ic-013-hypit-live.test.mts,scripts,public/ic-013/fixtures/project} |
  dc run --pull=never --name "$name" --network="container:$name-pg" --security-opt no-new-privileges \
    --pids-limit 400 --memory 3500m --cpus=2 -i --entrypoint /bin/sh \
    -v "$name:$vol" -v /var/run/docker.sock:/var/run/docker.sock \
    -e PRIVATE_VOLUME="$vol" -e TEST_NAME="$name" -e MP_CORS="${MP_CORS:-1}" "$runner" -c '
      set -eu
      cd /work
      tar -xzf -
      timeout 275 env -i PRIVATE_VOLUME="$PRIVATE_VOLUME" TEST_NAME="$TEST_NAME" MP_CORS="$MP_CORS" \
        PATH="$PATH" HOME=/tmp sh apps/web/test/support/ic-013-live-linux.sh'
