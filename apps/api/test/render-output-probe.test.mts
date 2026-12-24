import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertVideoInputUsable, verifyOutputProbe, type ProbedMedia } from '../src/render/media.ts'
import { parseRecipe } from '../src/render/recipe.ts'
import { assertSandboxEnv } from '../src/render/sandbox-policy.ts'
import { cardRecipe, expectRenderError, fixturesDir, transcodeRecipe } from './support/render-fixtures.mts'

function probeFixture(): {
  cardParsed: ReturnType<typeof parseRecipe>
  transcodeParsed: ReturnType<typeof parseRecipe>
  base: ProbedMedia
} {
  const cardParsed = parseRecipe(cardRecipe(fixturesDir))
  const transcodeParsed = parseRecipe(transcodeRecipe(fixturesDir))
  const recipe = cardParsed.output
  const base: ProbedMedia = {
    formatName: 'mov,mp4,m4a',
    durationSeconds: recipe.frames / recipe.fps,
    sizeBytes: 1000,
    video: {
      codec: 'h264',
      width: recipe.width,
      height: recipe.height,
      frameRate: recipe.fps,
      rational: `${recipe.fps}/1`,
      frameCount: recipe.frames,
      durationSeconds: recipe.frames / recipe.fps,
      pixelFormat: 'yuv420p',
    },
    audio: {
      codec: 'aac',
      sampleRate: 48000,
      channels: 2,
      durationSeconds: recipe.frames / recipe.fps,
    },
  }
  return { cardParsed, transcodeParsed, base }
}

test('输出校验拒绝帧数、编码、尺寸与时长偏差', () => {
  const { cardParsed, base } = probeFixture()
  const summary = verifyOutputProbe(base, cardParsed)
  assert.equal(summary.frames, 3)
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: { ...base.video!, frameCount: 2 } }, cardParsed),
    'RENDER_FRAME_MISMATCH',
    'FRAMES:2/3',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: { ...base.video!, pixelFormat: 'yuvj420p' } }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    'OUTPUT_PIX_FMT:yuvj420p',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: { ...base.video!, frameRate: 12 } }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    /OUTPUT_FPS:/u,
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: { ...base.video!, codec: 'hevc' } }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    'OUTPUT_CODEC:hevc',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: { ...base.video!, width: 640 } }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    /OUTPUT_SIZE:/u,
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, video: null }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    'OUTPUT:video-missing',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, durationSeconds: 1 }, cardParsed),
    'RENDER_OUTPUT_INVALID',
    /OUTPUT_DURATION:/u,
  )
})

test('输出校验拒绝音频缺失、编码、采样率、声道与时长偏差', () => {
  const { cardParsed, base } = probeFixture()
  expectRenderError(
    () => verifyOutputProbe({ ...base, audio: null }, cardParsed),
    'RENDER_AUDIO_INVALID',
    'OUTPUT:audio-missing',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, audio: { ...base.audio!, codec: 'mp3' } }, cardParsed),
    'RENDER_AUDIO_INVALID',
    'AUDIO_CODEC:mp3',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, audio: { ...base.audio!, sampleRate: 44100 } }, cardParsed),
    'RENDER_AUDIO_INVALID',
    'AUDIO_RATE:44100',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, audio: { ...base.audio!, channels: 1 } }, cardParsed),
    'RENDER_AUDIO_INVALID',
    'AUDIO_CHANNELS:1',
  )
  expectRenderError(
    () => verifyOutputProbe({ ...base, audio: { ...base.audio!, durationSeconds: 2 } }, cardParsed),
    'RENDER_AUDIO_INVALID',
    /AUDIO_DURATION:/u,
  )
})

test('输入媒体校验拒绝缺视频、过短与缺源音轨并接受合法输入', () => {
  const { cardParsed, transcodeParsed, base } = probeFixture()
  expectRenderError(
    () => assertVideoInputUsable({ ...base, video: null, durationSeconds: 3 }, cardParsed),
    'RENDER_INPUT_MISMATCH',
    'INPUT:video',
  )
  expectRenderError(
    () => assertVideoInputUsable({ ...base, durationSeconds: 0.2, audio: base.audio }, cardParsed),
    'RENDER_INPUT_TOO_SHORT',
    /INPUT_DURATION:/u,
  )
  expectRenderError(
    () => assertVideoInputUsable({ ...base, durationSeconds: 3, audio: null }, transcodeParsed),
    'RENDER_AUDIO_INVALID',
    'AUDIO:source-missing',
  )
  assert.doesNotThrow(() =>
    assertVideoInputUsable({ ...base, durationSeconds: 3, audio: base.audio }, transcodeParsed),
  )
  assert.doesNotThrow(() => assertSandboxEnv({ PATH: '/usr/bin:/bin' }))
})
