import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { openSandboxPage, evaluatePage, type SandboxChromium } from '../src/render/chromium.ts'
import { probeMediaFile } from '../src/render/media.ts'
import { runSandboxCommand } from '../src/render/process.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import type { SandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { expectRenderRejection } from './support/render-fixtures.mts'
import {
  externalFetchScript,
  leftoverContainers,
  requireDockerConfig,
  sandboxEnvOf,
  startLeakServer,
  trackJob,
  type CleanupContext,
  type TestJob,
} from './support/render-sandbox-docker-support.mts'

const dockerEnabled = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER === '1'
const dockerOptions = { skip: !dockerEnabled, timeout: 180_000 }

const PROBE_SCRIPT = [
  'set -eu',
  'echo "uid=$(id -u) gid=$(id -g)"',
  'echo "work=$(ls /work | sort | tr "\\n" ",")"',
  'touch /tmp/container-tmp-ok && echo "tmp=writable"',
  'if touch /readonly-probe 2>/dev/null; then echo "rootfs=writable"; else echo "rootfs=readonly"; fi',
  'if touch /work/input/probe 2>/dev/null; then echo "input=writable"; else echo "input=readonly"; fi',
  'touch /work/work/container-work-ok && echo "work=writable"',
  'echo "nonlo=$(awk -F: \'NR>2 && $1 !~ /lo/ {print $1}\' /proc/net/dev | wc -l)"',
  'echo "secret=$(env | grep -c OPTISENSUS_HOST_SECRET_PROBE || true)"',
].join('; ')

function assertHardConstraints(out: string, secret: string, config: SandboxRuntimeConfig): void {
  assert.match(out, new RegExp(`uid=${config.uid} gid=${config.gid}`, 'u'))
  assert.ok(config.uid > 0 && config.gid > 0)
  assert.match(out, /work=frames,input,output,profile,stage,work,/u)
  assert.match(out, /tmp=writable/u)
  assert.match(out, /rootfs=readonly/u)
  assert.match(out, /input=readonly/u)
  assert.match(out, /work=writable/u)
  assert.match(out, /nonlo=0/u)
  assert.match(out, /secret=0/u)
  assert.equal(out.includes(secret), false)
}

async function runShellProbe(job: TestJob, env: NodeJS.ProcessEnv): Promise<string> {
  const result = await runSandboxCommand({
    job,
    toolRole: 'shell',
    command: '/bin/sh',
    args: ['-c', PROBE_SCRIPT],
    env,
    timeoutMs: 30_000,
    label: '容器硬约束探针',
  })
  assert.equal(result.stderr.includes('host-secret'), false)
  return result.stdout.toString('utf8')
}

async function versionOf(job: TestJob, role: 'ffmpeg' | 'ffprobe', env: NodeJS.ProcessEnv): Promise<string> {
  const result = await runSandboxCommand({
    job,
    toolRole: role,
    command: role,
    args: ['-version'],
    env,
    timeoutMs: 30_000,
    label: `${role} 版本`,
  })
  return result.stdout.toString('utf8')
}

function containerEncodeArgs(outputPath: string): string[] {
  return [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x90:rate=10',
    '-frames:v',
    '4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    outputPath,
  ]
}

async function assertContainerEncode(job: TestJob, outputDir: string, env: NodeJS.ProcessEnv): Promise<void> {
  const outputPath = join(outputDir, 'container-probe.mp4')
  await runSandboxCommand({
    job,
    toolRole: 'ffmpeg',
    command: 'ffmpeg',
    args: containerEncodeArgs(outputPath),
    env,
    timeoutMs: 30_000,
    label: '容器内 FFmpeg 编码',
  })
  assert.ok(existsSync(outputPath))
  const probed = await probeMediaFile({
    path: outputPath,
    job,
    deps: { ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' },
    env,
    timeoutMs: 30_000,
    countFrames: true,
  })
  assert.equal(probed.video?.codec, 'h264')
  assert.equal(probed.video?.width, 160)
  assert.equal(probed.video?.height, 90)
  assert.equal(probed.video?.frameCount, 4)
}

test('容器沙箱：FFmpeg 固定版本、硬约束与宿主凭据隔离', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  const { scratch, job } = await trackJob(t, config)
  const env = sandboxEnvOf(scratch)
  const secret = 'host-secret-token-for-container-probe'
  process.env.OPTISENSUS_HOST_SECRET_PROBE = secret
  t.after(() => {
    delete process.env.OPTISENSUS_HOST_SECRET_PROBE
  })
  const out = await runShellProbe(job, env)
  assertHardConstraints(out, secret, config)
  assert.match(await versionOf(job, 'ffmpeg', env), /^ffmpeg version 8\.0\.1-3ubuntu2 /u)
  assert.match(await versionOf(job, 'ffprobe', env), /^ffprobe version 8\.0\.1-3ubuntu2 /u)
  await assertContainerEncode(job, scratch.outputDir, env)
  assert.deepEqual(leftoverContainers(config, job.id), [])
})

async function assertChromiumBlocked(
  config: ReturnType<typeof requireDockerConfig>,
  job: TestJob,
  scratch: Awaited<ReturnType<typeof createSandboxScratch>>,
  env: NodeJS.ProcessEnv,
  t: CleanupContext,
): Promise<void> {
  const leak = await startLeakServer(t)
  let chromium: SandboxChromium | undefined
  try {
    chromium = await job.launchChromium({
      chromiumPath: 'chromium',
      profileDir: scratch.profileDir,
      env,
      width: 640,
      height: 360,
      timeoutMs: 45_000,
    })
    assert.match(chromium.version.product, /^HeadlessChrome\/161\.0\.8219\.4$/u)
    assert.match(chromium.version.protocolVersion, /^1\.3$/u)
    const page = await openSandboxPage(chromium, {
      html: '<!doctype html><html><body><div id="ok">容器管道</div></body></html>',
      width: 640,
      height: 360,
      deadline: Date.now() + 30_000,
    })
    const fetched = await evaluatePage(
      chromium,
      page.sessionId,
      externalFetchScript(leak.port),
      Date.now() + 30_000,
    )
    assert.ok(Array.isArray(fetched) && fetched.length === 2)
    for (const result of fetched) assert.match(String(result), /^blocked/u)
    assert.deepEqual(leak.hits, [])
    assert.ok(chromium.blockedRequests.length >= 2)
    assert.ok(chromium.blockedRequests.some((entry) => entry.url.includes(`127.0.0.1:${leak.port}`)))
  } finally {
    if (chromium !== undefined) await chromium.close()
  }
  assert.deepEqual(leftoverContainers(config, job.id), [])
}

async function assertTimeoutCleanup(
  config: ReturnType<typeof requireDockerConfig>,
  t: CleanupContext,
): Promise<void> {
  const scratch = await createSandboxScratch()
  t.after(async () => {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  })
  const job = createSandboxJob(scratch)
  const started = Date.now()
  await expectRenderRejection(
    runSandboxCommand({
      job,
      toolRole: 'shell',
      command: '/bin/sh',
      args: ['-c', 'sleep 30'],
      env: sandboxEnvOf(scratch),
      timeoutMs: 700,
      label: '容器超时清理探针',
    }),
    'RENDER_TIMEOUT',
  )
  assert.ok(Date.now() - started < 15_000)
  assert.deepEqual(leftoverContainers(config, job.id), [])
}

test('容器沙箱：无头 Chromium 管道 CDP、外联阻断与超时强制清理', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  const { scratch, job } = await trackJob(t, config)
  const env = sandboxEnvOf(scratch)
  await assertChromiumBlocked(config, job, scratch, env, t)
  await cleanupSandboxScratch(scratch)
  assert.equal(existsSync(scratch.root), false)
  await assertTimeoutCleanup(config, t)
})

test('容器沙箱：popost FFmpeg 与媒体探测适配层', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  const { scratch, job } = await trackJob(t, config)
  const env = sandboxEnvOf(scratch)
  const { ffmpegRun, probeMedia } = await import('../src/popost/media-run.ts')
  const ctx = {
    deps: { ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' },
    env,
    deadline: Date.now() + 60_000,
    job,
  }
  const audioPath = join(scratch.workDir, 'tone.wav')
  await ffmpegRun(
    ctx,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=0.5',
      '-c:a',
      'pcm_s16le',
      audioPath,
    ],
    '容器内音调生成',
  )
  const probed = await probeMedia(ctx, audioPath, false)
  assert.equal(probed.audio?.codec, 'pcm_s16le')
  assert.ok(probed.durationSeconds > 0.3 && probed.durationSeconds < 1.5)
  assert.deepEqual(leftoverContainers(config, job.id), [])
})
