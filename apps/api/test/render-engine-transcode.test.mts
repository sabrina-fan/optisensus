import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { renderFixedRecipe, type RenderManifest } from '../src/render/engine.ts'
import { ffprobeStreams } from './support/hypit-fixtures.mts'
import {
  assertAudioStream,
  assertCleanWorkspace,
  assertEnvKeys,
  assertVideoStream,
  copyRenderInputs,
  expectRenderRejection,
  noAudioVideoSpec,
  renderTools,
  sha256,
  tempDir,
  transcodeRecipe,
} from './support/render-fixtures.mts'

const FAKE_TOOLS = {
  ffmpegPath: '/nonexistent/ffmpeg',
  ffprobePath: '/nonexistent/ffprobe',
  chromiumPath: '/nonexistent/chromium',
}

function assertTranscodeSource(source: RenderManifest, outputPath: string): void {
  assert.equal(source.engine, 'ffmpeg')
  assert.equal(source.versions.chromium, null)
  assert.equal(source.font, undefined)
  assert.equal(source.fragment, undefined)
  assert.match(source.versions.engineVersion, /^ffmpeg version /u)
  assert.equal(source.output.width, 320)
  assert.equal(source.output.height, 180)
  assert.equal(source.output.fps, 15)
  assert.equal(source.output.frames, 8)
  assert.equal(source.output.videoCodec, 'h264')
  assert.equal(source.output.pixelFormat, 'yuv420p')
  assert.equal(source.output.audio.codec, 'aac')
  assert.equal(source.output.audio.sampleRate, 48000)
  assert.equal(source.output.audio.channels, 2)
  assert.equal(source.output.audio.mode, 'source')
  assert.deepEqual(source.sandbox.runtime.networkBlocked, [])
  assertEnvKeys(source)
  const streams = ffprobeStreams(outputPath) as Record<string, unknown>[]
  assertVideoStream(streams.find((stream) => stream.codec_type === 'video') ?? {}, {
    codec: 'h264',
    width: 320,
    height: 180,
    frames: 8,
    fps: '15/1',
  })
  assertAudioStream(streams.find((stream) => stream.codec_type === 'audio') ?? {})
}

test('转码合成：源音轨与静音两条路径及原片校验', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-transcode-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const inputPath = join(inputs, 'cuts.mp4')
  const inputBytes = readFileSync(inputPath)
  const inputMtime = statSync(inputPath).mtimeMs
  const sourcePath = join(outDir, 'source.mp4')
  const source = await renderFixedRecipe({
    recipe: transcodeRecipe(inputs),
    inputsRoot: inputs,
    outputPath: sourcePath,
    scratchRoot,
    tools: renderTools(),
  })
  assertTranscodeSource(source, sourcePath)
  assert.equal(statSync(inputPath).mtimeMs, inputMtime)
  assert.equal(sha256(readFileSync(inputPath)), sha256(inputBytes))

  const silent = await renderFixedRecipe({
    recipe: transcodeRecipe(inputs, { audio: { mode: 'silent' } }),
    inputsRoot: inputs,
    outputPath: join(outDir, 'silent.mp4'),
    scratchRoot,
    tools: renderTools(),
  })
  assert.equal(silent.output.audio.mode, 'silent')
  assert.equal(silent.output.frames, 8)
  assert.equal(silent.input.unchanged, true)
  const silentStreams = ffprobeStreams(join(outDir, 'silent.mp4')) as Record<string, unknown>[]
  assertAudioStream(silentStreams.find((stream) => stream.codec_type === 'audio') ?? {})
  assert.equal(statSync(inputPath).mtimeMs, inputMtime)
  assertCleanWorkspace(scratchRoot, outDir)
  assert.deepEqual(
    readdirSync(outDir).sort((left, right) => left.localeCompare(right)),
    ['silent.mp4', 'source.mp4'],
  )
})

test('转码拒绝过短输入，失败后清理且不留输出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-fail-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: transcodeRecipe(inputs, {
        output: { width: 320, height: 180, fps: 10, frames: 100 },
      }),
      inputsRoot: inputs,
      outputPath: join(outDir, 'short.mp4'),
      scratchRoot,
      tools: renderTools(),
    }),
    'RENDER_INPUT_TOO_SHORT',
    'INPUT_DURATION:3',
  )
  assert.equal(existsSync(join(outDir, 'short.mp4')), false)
  assertCleanWorkspace(scratchRoot, outDir)
})

test('转码拒绝缺失源音轨并允许静音输出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-fail-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const noAudio = noAudioVideoSpec(inputs)
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: transcodeRecipe(inputs, { input: noAudio, audio: { mode: 'source' } }),
      inputsRoot: inputs,
      outputPath: join(outDir, 'no-audio.mp4'),
      scratchRoot,
      tools: renderTools(),
    }),
    'RENDER_AUDIO_INVALID',
    'AUDIO:source-missing',
  )
  assert.equal(existsSync(join(outDir, 'no-audio.mp4')), false)
  assertCleanWorkspace(scratchRoot, outDir)
  const silent = await renderFixedRecipe({
    recipe: transcodeRecipe(inputs, {
      input: noAudio,
      audio: { mode: 'silent' },
      output: { width: 320, height: 180, fps: 10, frames: 10 },
    }),
    inputsRoot: inputs,
    outputPath: join(outDir, 'silent-no-audio.mp4'),
    scratchRoot,
    tools: renderTools(),
  })
  assert.equal(silent.output.audio.mode, 'silent')
  assert.equal(silent.output.frames, 10)
  assertCleanWorkspace(scratchRoot, outDir)
})

test('输出路径保护拒绝写入输入或临时目录且不启动引擎', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-paths-')
  const scratchRoot = join(work, 'scratch')
  const inputBefore = sha256(readFileSync(join(inputs, 'cuts.mp4')))
  for (const outputPath of [join(inputs, 'out.mp4'), join(scratchRoot, 'out.mp4'), 'relative.mp4']) {
    await expectRenderRejection(
      renderFixedRecipe({
        recipe: transcodeRecipe(inputs),
        inputsRoot: inputs,
        outputPath,
        scratchRoot,
        tools: FAKE_TOOLS,
      }),
      'RENDER_PATH_FORBIDDEN',
      /PATH:output/u,
    )
  }
  assert.equal(existsSync(join(inputs, 'out.mp4')), false)
  assert.equal(existsSync(scratchRoot), false)
  assert.equal(sha256(readFileSync(join(inputs, 'cuts.mp4'))), inputBefore)
})
