#!/bin/sh
set -eu

SHARED_ROOT=${OPTISENSUS_RENDER_DOCKER_SUITE_SHARED_ROOT:-/opt/render-sandbox-run}
IMAGE=${OPTISENSUS_RENDER_SANDBOX_IMAGE:-optisensus-render-sandbox:1}
BASE_PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN_DIR=$(mktemp -d "$SHARED_ROOT/optisensus-render-suite-XXXXXX")
chmod 700 "$RUN_DIR"
mkdir -p "$RUN_DIR/tmp" "$RUN_DIR/home" "$RUN_DIR/logs"
chmod 700 "$RUN_DIR/tmp" "$RUN_DIR/home"

WORKER_PID=''

stop_worker() {
  if [ -z "${WORKER_PID:-}" ]; then
    return 0
  fi
  if kill -0 "$WORKER_PID" 2>/dev/null; then
    kill -TERM "$WORKER_PID" 2>/dev/null || true
    count=0
    while kill -0 "$WORKER_PID" 2>/dev/null && [ "$count" -lt 60 ]; do
      sleep 0.1
      count=$((count + 1))
    done
    if kill -0 "$WORKER_PID" 2>/dev/null; then
      kill -KILL "$WORKER_PID" 2>/dev/null || true
    fi
  fi
  wait "$WORKER_PID" 2>/dev/null || true
  WORKER_PID=''
}

cleanup() {
  status=$?
  trap - EXIT INT TERM HUP
  stop_worker || true
  if [ "$status" -ne 0 ]; then
    for log in "$RUN_DIR"/logs/*.log; do
      [ -f "$log" ] && { echo "== $log ==" >&2; tail -80 "$log" >&2 || true; }
    done
  fi
  rm -rf "$RUN_DIR" || true
  exit "$status"
}
trap cleanup EXIT INT TERM HUP

start_worker() {
  phase=$1
  node_env=$2
  allow_shell=$3
  workroot="$RUN_DIR/work-$phase"
  socket="$RUN_DIR/$phase.sock"
  mkdir -p "$workroot/tmp"
  chmod 700 "$workroot" "$workroot/tmp"
  log="$RUN_DIR/logs/$phase-worker.log"
  if [ "$allow_shell" = "1" ]; then
    (
      cd /work
      env -i PATH="$BASE_PATH" HOME="$RUN_DIR/home" LANG=C.UTF-8 NODE_ENV="$node_env" \
        OPTISENSUS_RENDER_SANDBOX_DRIVER=docker \
        OPTISENSUS_RENDER_SANDBOX_IMAGE="$IMAGE" \
        OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN=docker \
        OPTISENSUS_RENDER_WORK_ROOT="$workroot" \
        OPTISENSUS_RENDER_WORKER_SOCKET="$socket" \
        OPTISENSUS_RENDER_WORKER_ALLOW_SHELL=1 \
        node /work/apps/api/src/render/worker-main.ts
    ) >"$log" 2>&1 &
  else
    (
      cd /work
      env -i PATH="$BASE_PATH" HOME="$RUN_DIR/home" LANG=C.UTF-8 NODE_ENV="$node_env" \
        OPTISENSUS_RENDER_SANDBOX_DRIVER=docker \
        OPTISENSUS_RENDER_SANDBOX_IMAGE="$IMAGE" \
        OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN=docker \
        OPTISENSUS_RENDER_WORK_ROOT="$workroot" \
        OPTISENSUS_RENDER_WORKER_SOCKET="$socket" \
        node /work/apps/api/src/render/worker-main.ts
    ) >"$log" 2>&1 &
  fi
  WORKER_PID=$!
  count=0
  while [ "$count" -lt 200 ]; do
    if grep -q '"event":"render-worker.ready"' "$log" 2>/dev/null; then
      CURRENT_SOCKET="$socket"
      CURRENT_WORKROOT="$workroot"
      return 0
    fi
    if ! kill -0 "$WORKER_PID" 2>/dev/null; then
      echo "独立 worker（$phase）启动失败：" >&2
      cat "$log" >&2 || true
      return 1
    fi
    sleep 0.1
    count=$((count + 1))
  done
  echo "独立 worker（$phase）就绪超时：" >&2
  cat "$log" >&2 || true
  return 1
}

run_tests() {
  phase=$1
  node_env=$2
  limit=$3
  shift 3
  echo "== 阶段 $phase：独立 worker NODE_ENV=$node_env =="
  cd /work
  timeout --signal=TERM --kill-after=15s "$limit" env -i \
    PATH="$BASE_PATH" \
    HOME="$RUN_DIR/home" \
    LANG=C.UTF-8 \
    NODE_ENV=production \
    OPTISENSUS_RENDER_SANDBOX_DRIVER=docker \
    OPTISENSUS_RENDER_SANDBOX_IMAGE="$IMAGE" \
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN=docker \
    OPTISENSUS_RENDER_WORK_ROOT="$CURRENT_WORKROOT" \
    OPTISENSUS_RENDER_WORKER_SOCKET="$CURRENT_SOCKET" \
    OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER=1 \
    OPTISENSUS_RENDER_SANDBOX_TEST_SHARED_ROOT="$RUN_DIR" \
    TMPDIR="$CURRENT_WORKROOT/tmp" \
    HYPIT_FFMPEG=ffmpeg \
    HYPIT_FFPROBE=ffprobe \
    node --test --test-concurrency=1 --test-timeout=300000 "$@"
}

start_worker production production 0
run_tests production production 900 \
  apps/api/test/render-sandbox-docker-render.test.mts \
  apps/api/test/render-sandbox-docker-consumers.test.mts \
  apps/api/test/render-sandbox-docker-hypit.test.mts \
  apps/api/test/render-worker-real-docker.test.mts
stop_worker

start_worker serial test 1
run_tests serial test 600 apps/api/test/render-sandbox-docker.test.mts
stop_worker

echo "真实 Docker + 独立 worker 套件完成"
