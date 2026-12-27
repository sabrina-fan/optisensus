import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { copyProject, ffprobeStreams, tempDir } from './support/hypit-fixtures.mts'
import { requireDockerConfig, sandboxContainers } from './support/render-sandbox-docker-support.mts'
import { distModuleUrl, sha256Hex } from './support/sandbox-consumer-fixtures.mts'

import { privateSample } from './support/hypit-private.mts'
import {
  executePrivateBuild,
  preparePrivateBuild,
  privateBuildRuntimeReady,
} from '../src/hypit/private-build.ts'

const dockerEnabled = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER === '1'

type BuildOutput = {
  path: string
  sha256: string
  bytes: number
  width: number
  height: number
  frameRate: number
  frameCount: number
  durationSeconds: number
  hasAudio: boolean
  chineseFontFamily: string
  chineseFonts: string[]
}
type BuildOutcome = {
  ok: boolean
  diagnostic?: { code?: string; message?: string; detail?: string }
  output?: BuildOutput
}
type BuildApi = {
  buildSvrRun: (file: string, options: Record<string, unknown>) => Promise<BuildOutcome>
}
type BuildRun = {
  config: ReturnType<typeof requireDockerConfig>
  outDir: string
  outputPath: string
  outcome: BuildOutcome
}

async function runDockerHypit(
  t: { after(fn: () => Promise<void> | void): void },
  prefix: string,
  timeoutMs = 180_000,
): Promise<BuildRun> {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const { buildSvrRun } = (await import(distModuleUrl('hypit/build.js'))) as BuildApi
  const tmp = await tempDir(t, prefix)
  const projectDir = copyProject(join(tmp, 'project'))
  const outDir = join(tmp, 'out')
  const outputPath = join(outDir, 'one-clip.mp4')
  const outcome = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    projectDir,
    outputPath,
    chromiumPath: 'chromium',
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    timeoutMs,
  })
  return { config, outDir, outputPath, outcome }
}

function assertOutputSummary(output: BuildOutput, outputPath: string): void {
  assert.equal(output.path, outputPath)
  const expected: Record<string, unknown> = {
    width: 720,
    height: 1280,
    frameRate: 30,
    frameCount: 150,
    durationSeconds: 5,
    hasAudio: true,
  }
  for (const [key, value] of Object.entries(expected)) assert.equal(output[key as keyof BuildOutput], value)
  assert.ok(output.bytes > 1000)
  assert.ok(output.chineseFonts.length > 0)
  assert.match(output.chineseFontFamily, /Noto|CJK/u)
}

function assertOutputStreams(outputPath: string): void {
  const streams = ffprobeStreams(outputPath) as Record<string, unknown>[]
  const video = streams.find((stream) => stream.codec_type === 'video')
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  assert.ok(video !== undefined && audio !== undefined)
  const expectedVideo: Record<string, unknown> = {
    codec_name: 'h264',
    width: 720,
    height: 1280,
    avg_frame_rate: '30/1',
    nb_frames: '150',
  }
  for (const [key, value] of Object.entries(expectedVideo)) assert.equal(video[key], value)
  const expectedAudio: Record<string, unknown> = {
    codec_name: 'aac',
    sample_rate: '48000',
    channels: 2,
  }
  for (const [key, value] of Object.entries(expectedAudio)) assert.equal(audio[key], value)
}

test(
  '容器沙箱：Hypit 管道 CDP 渲染、字体与渲染输出验证',
  { skip: !dockerEnabled, timeout: 300_000 },
  async (t) => {
    const run = await runDockerHypit(t, 'docker-hypit-build-')
    assert.equal(run.outcome.ok, true, `Hypit 容器渲染失败：${run.outcome.diagnostic?.code ?? ''}`)
    const output = run.outcome.output
    assert.ok(output !== undefined)
    assertOutputSummary(output, run.outputPath)
    const bytes = readFileSync(run.outputPath)
    assert.equal(bytes.length, output.bytes)
    assert.equal(sha256Hex(bytes), output.sha256)
    assertOutputStreams(run.outputPath)
    assert.deepEqual(readdirSync(run.outDir), ['one-clip.mp4'])
    assert.deepEqual(sandboxContainers(run.config), [])
  },
)

test('容器沙箱：Hypit 渲染超时清理且不发布残片', { skip: !dockerEnabled, timeout: 180_000 }, async (t) => {
  const run = await runDockerHypit(t, 'docker-hypit-timeout-', 5_000)
  assert.equal(run.outcome.ok, false)
  assert.equal(run.outcome.diagnostic?.code, 'RENDER_TIMEOUT', JSON.stringify(run.outcome.diagnostic))
  assert.equal(existsSync(run.outputPath), false)
  assert.deepEqual(existsSync(run.outDir) ? readdirSync(run.outDir) : [], [])
  assert.deepEqual(sandboxContainers(run.config), [])
})

function jobs(root: string) {
  return readdirSync(root).filter(
    (name) => name.startsWith('render-job-') || name.startsWith('hypit-source-'),
  )
}

test(
  '容器沙箱：IC-013 私有 author 从冻结计划重建并交还可验证 MP4，不留目录',
  { skip: !dockerEnabled, timeout: 160000 },
  async (t) => {
    const config = requireDockerConfig()
    assert.ok(privateBuildRuntimeReady())
    const root = process.env.OPTISENSUS_RENDER_WORK_ROOT!
    const plan = await preparePrivateBuild(privateSample())
    const result = await executePrivateBuild(
      privateSample(),
      JSON.parse(JSON.stringify(plan)),
      new AbortController().signal,
    )
    const { bytes, proof } = result
    assert.equal(proof.projectVersion, 4)
    assert.equal(proof.outcome, 'succeeded')
    assert.equal(proof.outputCount, 1)
    assert.equal(proof.projectSha256, plan.projectSha256)
    assert.equal(proof.programSha256, plan.programSha256)
    assert.deepEqual(proof.targets, [plan.target])
    assert.equal(proof.video.sha256, sha256Hex(bytes))
    assert.equal(proof.video.bytes, bytes.length)
    assert.equal(proof.video.audioPolicy, 'silent-aac')
    assert.equal(proof.video.hasAudio, true)
    assert.match(proof.video.chineseFontFamily!, /Noto|CJK/u)
    assert.equal(JSON.stringify(proof).includes(root), false)
    const path = join(await tempDir(t), 'verified.mp4')
    writeFileSync(path, bytes)
    assertOutputStreams(path)
    assert.deepEqual(jobs(root), [])
    assert.deepEqual(sandboxContainers(config), [])
    t.diagnostic(JSON.stringify(proof))
  },
)

test(
  '容器沙箱：IC-013 私有执行在真实捕帧期间取消，等待回收且不交付',
  { skip: !dockerEnabled, timeout: 160000 },
  async () => {
    const config = requireDockerConfig()
    const root = process.env.OPTISENSUS_RENDER_WORK_ROOT!
    const input = privateSample('one-clip.svrun')
    const plan = await preparePrivateBuild(input)
    const controller = new AbortController()
    const watcher = watch(root, { recursive: true }, (_, name) => {
      if (name?.endsWith('.jpg')) controller.abort()
    })
    try {
      await assert.rejects(executePrivateBuild(input, plan, controller.signal), { code: 'RENDER_CANCELLED' })
      assert.ok(controller.signal.aborted)
    } finally {
      watcher.close()
    }
    assert.deepEqual(jobs(root), [])
    assert.deepEqual(sandboxContainers(config), [])
  },
)
