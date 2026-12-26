import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { copyProject, ffprobeStreams, tempDir } from './support/hypit-fixtures.mts'
import { requireDockerConfig, sandboxContainers } from './support/render-sandbox-docker-support.mts'
import { distModuleUrl, sha256Hex } from './support/sandbox-consumer-fixtures.mts'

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
