import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { preflightFixedRecipe, renderFixedRecipe } from '../src/render/engine.ts'
import { parseRenderApprovals } from '../src/render/license.ts'
import { SANDBOX_PROFILE } from '../src/render/sandbox-policy.ts'
import {
  cardRecipe,
  copyRenderInputs,
  expectRenderRejection,
  inputSpec,
  noAudioVideoSpec,
  renderTools,
  remotionRecipe,
  sha256,
  tempDir,
  transcodeRecipe,
  VALID_FRAGMENT,
} from './support/render-fixtures.mts'

const FAKE_TOOLS = {
  ffmpegPath: '/nonexistent/ffmpeg',
  ffprobePath: '/nonexistent/ffprobe',
  chromiumPath: '/nonexistent/chromium',
}

type CardPreflight = Awaited<ReturnType<typeof preflightFixedRecipe>>

function assertCardPreflight(card: CardPreflight): void {
  assert.equal(card.status, 'allowed')
  assert.equal(card.engine, 'chromium-static')
  assert.match(card.recipeDigest, /^[0-9a-f]{64}$/u)
  assert.equal(card.license.license.state, 'approved')
  assert.equal(card.license.runtime.executable, true)
  assert.equal(card.license.runtime.executed, false)
  assert.equal(card.template.id, 'card')
  assert.equal(card.template.version, 1)
  assert.equal(card.template.label, 'card@1')
  assert.ok(card.template.description.length > 0)
  assert.equal(card.versions.recipe, 'optisensus.render-recipe@1')
  assert.equal(card.versions.template, 'card@1')
  assert.equal(card.versions.engine, 'chromium-static')
  assert.equal(card.versions.sandbox, SANDBOX_PROFILE)
  assert.equal(card.input.path, 'project/rounded.png')
  assert.equal(card.input.kind, 'image')
  assert.ok(card.input.bytes > 0)
  assert.match(card.input.sha256, /^[0-9a-f]{64}$/u)
  assert.deepEqual(card.output, {
    width: 320,
    height: 180,
    fps: 10,
    frames: 3,
    durationSeconds: 0.3,
    video: { codec: 'h264', pixelFormat: 'yuv420p' },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, mode: 'silent' },
  })
  assert.deepEqual(card.font, { family: 'Noto Sans CJK SC', license: 'OFL-1.1', approved: true })
  assert.equal(card.fragment?.validated, true)
  assert.equal(card.fragment?.executed, false)
  assert.equal(card.fragment?.sha256, sha256(VALID_FRAGMENT))
  assert.equal(card.sandbox.network.mode, 'none')
  assert.equal(card.sandbox.limits.timeoutMs, 45_000)
  assert.deepEqual(card.checks, {
    recipeVersion: true,
    templateVersion: true,
    inputSha256: true,
    inputBytes: true,
    inputKind: true,
    license: true,
    font: true,
    fragment: true,
    audio: true,
    frames: true,
    duration: true,
    sandboxPolicy: true,
  })
}

test('预检固定卡片：允许且检查清单完整，默认补齐超时与片段', async (t) => {
  const inputs = await copyRenderInputs(t)
  const card = await preflightFixedRecipe({
    recipe: cardRecipe(inputs),
    inputsRoot: inputs,
    tools: FAKE_TOOLS,
  })
  assertCardPreflight(card)
  const minimal = await preflightFixedRecipe({
    recipe: cardRecipe(inputs, { fragment: undefined, timeoutMs: undefined }),
    inputsRoot: inputs,
    tools: FAKE_TOOLS,
  })
  assert.equal(minimal.fragment, undefined)
  assert.equal(minimal.sandbox.limits.timeoutMs, 30_000)
})

test('预检固定转码：检查输入媒体规格与静音音轨', async (t) => {
  const inputs = await copyRenderInputs(t)
  const transcode = await preflightFixedRecipe({
    recipe: transcodeRecipe(inputs),
    inputsRoot: inputs,
    tools: renderTools(),
  })
  assert.equal(transcode.engine, 'ffmpeg')
  assert.equal(transcode.license.runtime.executable, true)
  assert.equal(transcode.font, undefined)
  assert.equal(transcode.fragment, undefined)
  assert.ok(transcode.inputMedia !== undefined)
  assert.equal(transcode.inputMedia.durationSeconds, 3)
  assert.deepEqual(transcode.inputMedia.video, {
    codec: 'h264',
    width: 480,
    height: 270,
    frameRate: 30,
  })
  assert.deepEqual(transcode.inputMedia.audio, { codec: 'aac', sampleRate: 16000, channels: 1 })
  const silent = await preflightFixedRecipe({
    recipe: transcodeRecipe(inputs, { audio: { mode: 'silent' } }),
    inputsRoot: inputs,
    tools: renderTools(),
  })
  assert.equal(silent.output.audio.mode, 'silent')
})

test('预检拒绝摘要不符、越界路径与过短输入', async (t) => {
  const inputs = await copyRenderInputs(t)
  await expectRenderRejection(
    preflightFixedRecipe({
      recipe: transcodeRecipe(inputs, {
        input: { ...inputSpec(inputs, 'cuts.mp4', 'video'), sha256: '0'.repeat(64) },
      }),
      inputsRoot: inputs,
      tools: renderTools(),
    }),
    'RENDER_INPUT_MISMATCH',
    'INPUT:sha256',
  )
  await expectRenderRejection(
    preflightFixedRecipe({
      recipe: transcodeRecipe(inputs, {
        input: { ...inputSpec(inputs, 'cuts.mp4', 'video'), path: '../cuts.mp4' },
      }),
      inputsRoot: inputs,
      tools: renderTools(),
    }),
    'RENDER_PATH_FORBIDDEN',
    'PATH:input.path',
  )
  await expectRenderRejection(
    preflightFixedRecipe({
      recipe: transcodeRecipe(inputs, {
        output: { width: 320, height: 180, fps: 10, frames: 100 },
      }),
      inputsRoot: inputs,
      tools: renderTools(),
    }),
    'RENDER_INPUT_TOO_SHORT',
    'INPUT_DURATION:3',
  )
})

test('预检拒绝缺失源音轨并允许静音音频输入', async (t) => {
  const inputs = await copyRenderInputs(t)
  const noAudio = noAudioVideoSpec(inputs)
  await expectRenderRejection(
    preflightFixedRecipe({
      recipe: transcodeRecipe(inputs, { input: noAudio, audio: { mode: 'source' } }),
      inputsRoot: inputs,
      tools: renderTools(),
    }),
    'RENDER_AUDIO_INVALID',
    'AUDIO:source-missing',
  )
  const silentNoAudio = await preflightFixedRecipe({
    recipe: transcodeRecipe(inputs, {
      input: noAudio,
      audio: { mode: 'silent' },
      output: { width: 320, height: 180, fps: 10, frames: 10 },
    }),
    inputsRoot: inputs,
    tools: renderTools(),
  })
  assert.equal(silentNoAudio.inputMedia?.audio, null)
})

test('许可门禁：默认阻断 Remotion，预检与渲染均不产出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const remotion = remotionRecipe(inputs)
  const blocked = await expectRenderRejection(
    preflightFixedRecipe({ recipe: remotion, inputsRoot: inputs, tools: FAKE_TOOLS }),
    'RENDER_LICENSE_BLOCKED',
    /remotion:ENG-RIGHTS#04:license-blocked/u,
  )
  assert.equal(blocked.status, 403)
  const work = await tempDir(t, 'render-remotion-')
  const out = join(work, 'remotion.mp4')
  const scratchRoot = join(work, 'scratch')
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: remotion,
      inputsRoot: inputs,
      outputPath: out,
      scratchRoot,
      tools: FAKE_TOOLS,
    }),
    'RENDER_LICENSE_BLOCKED',
  )
  assert.equal(existsSync(out), false)
  assert.equal(existsSync(scratchRoot), false)
})

test('许可门禁：注入批准仍禁止执行，停用 FFmpeg 阻断', async (t) => {
  const inputs = await copyRenderInputs(t)
  const remotion = remotionRecipe(inputs)
  const injected = parseRenderApprovals(
    JSON.stringify({
      remotion: {
        approved: true,
        basis: '测试注入书面放行假设',
        evidenceRef: 'TEST#inject',
        approvedVersion: '4.0.484',
        telemetry: 'not-required',
      },
    }),
  )
  const unavailable = await expectRenderRejection(
    preflightFixedRecipe({
      recipe: remotion,
      inputsRoot: inputs,
      approvals: injected,
      tools: FAKE_TOOLS,
    }),
    'RENDER_ENGINE_UNAVAILABLE',
    'remotion:runtime-unavailable',
  )
  assert.equal(unavailable.status, 422)
  const work = await tempDir(t, 'render-remotion-')
  const out = join(work, 'remotion.mp4')
  const scratchRoot = join(work, 'scratch')
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: remotion,
      inputsRoot: inputs,
      outputPath: out,
      scratchRoot,
      approvals: injected,
      tools: FAKE_TOOLS,
    }),
    'RENDER_ENGINE_UNAVAILABLE',
  )
  assert.equal(existsSync(out), false)
  assert.equal(existsSync(scratchRoot), false)
  const denied = parseRenderApprovals(
    JSON.stringify({ ffmpeg: { approved: false, basis: '测试停用', evidenceRef: 'TEST#ffmpeg' } }),
  )
  await expectRenderRejection(
    preflightFixedRecipe({
      recipe: transcodeRecipe(inputs),
      inputsRoot: inputs,
      approvals: denied,
      tools: renderTools(),
    }),
    'RENDER_LICENSE_BLOCKED',
    /ffmpeg:TEST#ffmpeg:license-blocked/u,
  )
})

test('预检与渲染在启动引擎前拒绝非白名单 AST 片段', async (t) => {
  const inputs = await copyRenderInputs(t)
  const recipe = cardRecipe(inputs, {
    fragment: VALID_FRAGMENT.replace('String(f)', 'String(fetch("https://evil.test"))'),
  })
  await expectRenderRejection(
    preflightFixedRecipe({ recipe, inputsRoot: inputs, tools: FAKE_TOOLS }),
    'RENDER_AST_REJECTED',
    /BLOCKED_IDENTIFIER:fetch/u,
  )
  const work = await tempDir(t, 'render-ast-')
  const out = join(work, 'out.mp4')
  const scratchRoot = join(work, 'scratch')
  await expectRenderRejection(
    renderFixedRecipe({
      recipe,
      inputsRoot: inputs,
      outputPath: out,
      scratchRoot,
      tools: FAKE_TOOLS,
    }),
    'RENDER_AST_REJECTED',
    /BLOCKED_IDENTIFIER:fetch/u,
  )
  assert.equal(existsSync(out), false)
  assert.equal(existsSync(scratchRoot), false)
})
