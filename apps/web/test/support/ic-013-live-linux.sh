#!/bin/sh
# 仅由 ic-013-hypit-live.sh 在独占、无网的 Linux 控制器内执行。
set -eu
test "$PWD" = /work
test "$PRIVATE_VOLUME" = "/var/lib/docker/volumes/$TEST_NAME/_data"
echo "$TEST_NAME" | grep -Eq '^iclive-[a-f0-9-]{36}$'
out=.cache/ic-build-live/out
mkdir -p "$out" /tmp/ic-live
# 仅设置容器内合成存储副本的现有选项，不拦截或改写浏览器响应。
if [ "$MP_CORS" = 1 ]; then
  sed -i '/readGrantTtlSeconds: 60,/a\      cors: true,' apps/api/test/support/remake-plan-simulators.mts
fi
uname -sm
node -v
export NODE_COMPILE_CACHE=/tmp/compile NEXT_TELEMETRY_DISABLED=1
timeout 45 node --conditions=production apps/api/dist/app.module.js
export OPTISENSUS_RENDER_SANDBOX_DRIVER=docker
export OPTISENSUS_RENDER_WORKER_SOCKET=/tmp/ic-live/worker.sock
export OPTISENSUS_RENDER_WORK_ROOT="$PRIVATE_VOLUME/work"
export OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN=/tmp/ic-live/docker-wrapper
OPTISENSUS_RENDER_SANDBOX_IMAGE=$(docker image inspect optisensus-render-sandbox:1 --format '{{.Id}}')
export OPTISENSUS_RENDER_SANDBOX_IMAGE
echo "Linux image $OPTISENSUS_RENDER_SANDBOX_IMAGE"
cat >"$OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN" <<WRAPPER
#!/bin/sh
set -eu
cmd="\$1"
shift
case "\$cmd" in
  run) echo "\$@" >> '/work/$out/calls.txt'; set -- --label 'ic013.live=$TEST_NAME' "\$@";;
  ps) set -- --filter 'label=ic013.live=$TEST_NAME' "\$@";;
  rm|kill|stop|inspect)
    for last do :; done
    docker inspect --format '{{index .Config.Labels "ic013.live"}}' "\$last" 2>/dev/null |
      grep -Fxq '$TEST_NAME' || exit 1;;
  *) exit 3;;
esac
exec docker "\$cmd" "\$@"
WRAPPER
chmod 700 "$OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN"
mkfifo /tmp/ic-live/ready
NODE_ENV=production node apps/api/dist/render/worker-main.js >/tmp/ic-live/ready &
worker=$!
trap 'kill "$worker" 2>/dev/null || true; wait "$worker" || true' EXIT
read -r event </tmp/ic-live/ready
echo "$event" | grep -F 'render-worker.ready'
export OPTISENSUS_TEST_POSTGRES_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres
export TMPDIR=/tmp/ic-live PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
IC013_LIVE_WEB=1 NODE_ENV=test timeout 220 node --test apps/web/test/ic-013-hypit-live.test.mts
test -s "$out/calls.txt"
for flag in --network=none --read-only --cap-drop=ALL --pull=never no-new-privileges '--user 65534:65534'; do
  if grep -Fvq -- "$flag" "$out/calls.txt"; then exit 1; fi
done
echo "sandbox calls $(wc -l < "$out/calls.txt") isolated"
