import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { sanitizedEnv } from '@optisensus/database'
import { resolveTestDockerContext } from '../../../../infrastructure/database/support/container.mts'
import { closeResources } from './startup-cleanup.mts'
import { startWorker } from './render-worker-process.mts'
import { localGrant } from './mp-003-simulator-grants.mts'
import { startLive, type Live } from './ic-hypit-media-live.mts'

const image = 'optisensus-render-sandbox:1'
function docker(args: string[]) {
  return execFileSync('docker', args, { env: sanitizedEnv(), encoding: 'utf8', timeout: 8000 }).trim()
}

async function sandbox(t: TestContext) {
  const context = resolveTestDockerContext(
    process.platform,
    process.platform === 'darwin' ? undefined : docker(['context', 'show']),
  )
  const args = ['--context', context]
  const host = docker([...args, 'context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'])
  assert.match(host, /^unix:\/\//u)
  assert.equal(docker([...args, 'image', 'inspect', image, '--format', '{{.Os}}']), 'linux')
  const cache = fileURLToPath(new URL('../../../../.cache/', import.meta.url))
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, 'g-'))
  const tag = 'optisensus.grid=' + randomUUID()
  let worker: ReturnType<typeof startWorker> | undefined
  let staging: string | undefined
  let volumeName: string | undefined
  t.after(() =>
    closeResources([
      () => worker?.stop(),
      () => {
        if (staging) docker([...args, 'rm', '-v', staging])
      },
      () => {
        if (volumeName)
          assert.equal(docker([...args, 'volume', 'ls', '-q', '--filter', 'name=' + volumeName]), '')
      },
      () => assert.equal(docker([...args, 'ps', '-aq', '--filter', 'label=' + tag]), ''),
      () => rm(root, { recursive: true, force: true }),
    ]),
  )
  staging = stage(args, tag)
  volumeName = docker([...args, 'inspect', staging, '--format', '{{(index .Mounts 0).Name}}'])
  assert.match(volumeName, /^[a-f0-9]{64}$/u)
  const bin = await scopedDocker(root, tag, args, staging)
  worker = startWorker(
    root,
    bin,
    {
      DOCKER_HOST: host,
      OPTISENSUS_RENDER_SANDBOX_IMAGE: image,
      OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: undefined,
    },
    'w',
  )
  await worker.ready
  return {
    OPTISENSUS_RENDER_WORK_ROOT: root,
    OPTISENSUS_RENDER_WORKER_SOCKET: worker.socketPath,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: image,
  }
}

function stage(args: string[], tag: string) {
  // Colima 不共享宿主工作树。用未启动容器的匿名卷转运本批 scratch，保留原有挂载权限。
  const id = docker([
    ...args,
    'create',
    '--pull=never',
    '--network=none',
    '--label',
    tag,
    '--user',
    process.getuid!() + ':' + process.getgid!(),
    '-v',
    '/stage',
    image,
    'true',
  ])
  assert.match(id, /^[a-f0-9]{64}$/u)
  return id
}

async function scopedDocker(root: string, tag: string, args: string[], id: string) {
  const volume = docker([
    ...args,
    'inspect',
    id,
    '--format',
    '{{range .Mounts}}{{if eq .Destination "/stage"}}{{.Source}}{{end}}{{end}}',
  ])
  assert.match(volume, /^\/[a-zA-Z0-9_./-]+\/_data$/u)
  const bin = join(root, 'scoped-docker')
  // 给 worker 孤儿扫描附加批次过滤。仅转运正式 worker 指定的本批目录，容器命令原样透传。
  await writeFile(
    bin,
    `#!/bin/sh
set -eu
case "$1" in
  ps) shift; exec docker ps --filter label=${tag} "$@" ;;
  run) shift ;;
  *) exec docker "$@" ;;
esac
root=$(dirname "$0")
for arg do
  shift
  case "$arg" in
    "$root"/render-job-*/*:/work/*)
      src=\${arg%%:*}
      job=$(dirname "$src")
      test "$(dirname "$job")" = "$root"
      dest=/stage/$(basename "$job")
      if [ -z "\${copied:-}" ]; then
        docker cp -a "$job" "${id}:$dest"
        copied="$job"
      fi
      test "$copied" = "$job"
      arg="${volume}/$(basename "$job")/$(basename "$src"):\${arg#*:}"
      ;;
  esac
  set -- "$@" "$arg"
done
test -n "\${copied:-}"
exec docker run --label ${tag} "$@"
`,
    { mode: 0o700 },
  )
  return bin
}

function tool(name: string, args: string[], input?: Buffer) {
  return execFileSync(name, ['-v', 'error', ...args], { timeout: 8000, input, env: sanitizedEnv() })
}
const timeBase = { timeBaseNumerator: 1, timeBaseDenominator: 1000 }
async function source(root: string) {
  const path = join(root, 'source.mp4')
  tool('ffmpeg', [
    '-nostdin',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=320x180:r=5:d=2',
    '-vf',
    "drawbox=color=red:t=fill:enable='eq(n,0)'",
    '-c:v',
    'libx264',
    '-bf',
    '0',
    '-video_track_timescale',
    '1000',
    '-output_ts_offset',
    '0.1',
    path,
  ])
  const pts = tool('ffprobe', [
    '-select_streams',
    'v:0',
    '-show_entries',
    'packet=pts',
    '-of',
    'csv=p=0',
    path,
  ])
    .toString()
    .trim()
    .split('\n')
    .map(Number)
  assert.deepEqual(
    pts,
    Array.from({ length: 10 }, (_, i) => 100 + i * 200),
  )
  return readFile(path)
}
export async function gridLive(t: TestContext) {
  const env = await sandbox(t)
  const video = await source(env.OPTISENSUS_RENDER_WORK_ROOT)
  const f = await startLive(t, { env, video })
  f.sim.setProbe(f.versionId, {
    width: 320,
    height: 180,
    codedWidth: 320,
    codedHeight: 180,
    firstPts: 100,
    durationPts: 2000,
    ...timeBase,
    frameRateNumerator: 5,
    frameRateDenominator: 1,
    endConfirmed: true,
  })
  f.sim.setFrameFixture(f.versionId, { hold: true })
  return f
}
function grant(f: Live, raw: string) {
  const url = localGrant(raw)
  assert.equal(new URL(url).origin, f.h.platform.url)
  return url
}
export async function finishFrame(f: Live, index: number) {
  const job = [...f.sim.executions.values()][index]
  assert.ok(job)
  const { request } = job
  assert.equal(request.assetVersionId, f.versionId)
  assert.equal(request.operation, 'media.frame')
  assert.deepEqual(request.selection, { strategy: 'timestamp', point: { pts: index * 200, ...timeBase } })
  const { readGrants, writeGrant } = request.transfer
  const bytes = await decodeFrame(grant(f, readGrants[0].url), index)
  const put = await fetch(grant(f, writeGrant.url), {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(bytes),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  assert.ok(put.ok)
  const { writeId, sha256, byteSize } = (await put.json()) as {
    writeId: string
    sha256: string
    byteSize: number
  }
  assert.equal(sha256, createHash('sha256').update(bytes).digest('hex'))
  const pts = 100 + index * 200
  f.sim.complete(job.executionId, {
    objectVersion: writeId,
    sourceObjectVersion: f.versionId,
    contentType: 'image/jpeg',
    width: 160,
    height: 90,
    sha256,
    byteSize,
    actual: { pts, ...timeBase },
    frameInterval: { firstPts: 100, index, endPts: pts + 200 },
  })
  f.sim.setUsageTotals(job.executionId, [
    { unit: 'compute_ms', measured: 3 + index, estimated: null, unknownCount: 0 },
  ])
  return job
}

export function verifyPixels(bytes: Buffer, page: number) {
  const rgb = tool(
    'ffmpeg',
    ['-f', 'mjpeg', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    bytes,
  )
  assert.equal(rgb.length, 320 * 123 * 3)
  for (const x of [80, 240]) {
    const i = (45 * 320 + x) * 3
    const red = page === 1 && x === 80
    assert.ok(rgb[i + (red ? 0 : 2)]! > 200 && rgb[i + (red ? 2 : 0)]! < 40)
  }
  assert.ok(rgb.subarray(320 * 90 * 3).some((v) => v > 200))
}

async function decodeFrame(url: string, index: number) {
  const src = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  assert.ok(src.ok)
  return tool(
    'ffmpeg',
    [
      '-i',
      'pipe:0',
      '-vf',
      'select=eq(n\\,' + index + '),scale=160:90',
      '-frames:v',
      '1',
      '-c:v',
      'mjpeg',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    Buffer.from(await src.arrayBuffer()),
  )
}
