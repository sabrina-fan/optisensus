import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { renderFixedRecipe, type RenderManifest } from '../src/render/engine.ts'
import { SANDBOX_PROFILE } from '../src/render/sandbox-policy.ts'
import { ffprobeStreams } from './support/hypit-fixtures.mts'
import {
  assertAudioStream,
  assertCleanWorkspace,
  assertEnvKeys,
  assertVideoStream,
  cardRecipe,
  copyRenderInputs,
  expectRenderRejection,
  renderTools,
  sha256,
  tempDir,
  VALID_FRAGMENT,
} from './support/render-fixtures.mts'

function sortedListing(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort((left, right) =>
    left.localeCompare(right),
  )
}

function assertCardFont(font: RenderManifest['font']): void {
  assert.ok(font !== undefined)
  assert.equal(font.requested, 'Noto Sans CJK SC')
  assert.equal(font.approved, true)
  assert.equal(font.license, 'OFL-1.1')
  assert.ok(font.rendered.length > 0)
  assert.ok(font.matched || font.fallback)
  if (font.matched) assert.ok(font.rendered.includes('Noto Sans CJK SC'))
  if (font.fallback) assert.equal(process.platform, 'darwin')
}

function assertCardManifestBasics(manifest: RenderManifest, inputBytes: Buffer, outputPath: string): void {
  assert.equal(manifest.format, 'optisensus.render-manifest@1')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.ok, true)
  assert.match(manifest.recipeDigest, /^[0-9a-f]{64}$/u)
  assert.equal(manifest.engine, 'chromium-static')
  assert.equal(manifest.license.runtime.executed, false)
  assert.equal(manifest.license.runtime.executable, true)
  assert.deepEqual(manifest.template, { id: 'card', version: 1 })
  assert.equal(manifest.versions.recipe, 'optisensus.render-recipe@1')
  assert.equal(manifest.versions.template, 'card@1')
  assert.equal(manifest.versions.engine, 'chromium-static')
  assert.match(manifest.versions.chromium ?? '', /^HeadlessChrome\//u)
  assert.match(manifest.versions.ffmpeg, /^ffmpeg version /u)
  assert.match(manifest.versions.ffprobe, /^ffprobe version /u)
  assert.ok(manifest.versions.engineVersion.includes(manifest.versions.chromium ?? 'missing'))
  assert.equal(manifest.versions.node, process.version)
  assert.equal(manifest.versions.sandbox, SANDBOX_PROFILE)
  assert.equal(manifest.input.path, 'project/rounded.png')
  assert.equal(manifest.input.sha256, sha256(inputBytes))
  assert.equal(manifest.input.bytes, inputBytes.length)
  assert.equal(manifest.input.kind, 'image')
  assert.equal(manifest.input.unchanged, true)
  assert.equal(manifest.fragment?.sha256, sha256(VALID_FRAGMENT))
  assert.equal(manifest.fragment?.validated, true)
  assert.equal(manifest.fragment?.executed, false)
  assert.match(manifest.fragment?.fingerprint ?? '', /^[0-9a-f]{64}$/u)
  assertCardFont(manifest.font)
  assert.equal(manifest.output.fileName, 'card.mp4')
  const outputBytes = readFileSync(outputPath)
  assert.equal(manifest.output.bytes, outputBytes.length)
  assert.equal(manifest.output.sha256, sha256(outputBytes))
}

function assertCardOutput(manifest: RenderManifest, outputPath: string): void {
  assert.equal(manifest.output.width, 320)
  assert.equal(manifest.output.height, 180)
  assert.equal(manifest.output.fps, 10)
  assert.equal(manifest.output.frames, 3)
  assert.ok(Math.abs(manifest.output.durationSeconds - 0.3) < 0.05)
  assert.equal(manifest.output.videoCodec, 'h264')
  assert.equal(manifest.output.pixelFormat, 'yuv420p')
  assert.equal(manifest.output.audio.codec, 'aac')
  assert.equal(manifest.output.audio.sampleRate, 48000)
  assert.equal(manifest.output.audio.channels, 2)
  assert.equal(manifest.output.audio.mode, 'silent')
  assert.ok(manifest.output.audio.durationSeconds !== null)
  const streams = ffprobeStreams(outputPath) as Record<string, unknown>[]
  const videoStream = streams.find((stream) => stream.codec_type === 'video')
  const audioStream = streams.find((stream) => stream.codec_type === 'audio')
  assert.ok(videoStream !== undefined && audioStream !== undefined)
  assertVideoStream(videoStream, { codec: 'h264', width: 320, height: 180, frames: 3, fps: '10/1' })
  assertAudioStream(audioStream)
  assert.equal(videoStream.pix_fmt, 'yuv420p')
  assert.equal(manifest.sandbox.plan.profile, SANDBOX_PROFILE)
  assert.equal(manifest.sandbox.plan.network.mode, 'none')
  assert.equal(manifest.sandbox.plan.network.cdpRequestGuard, true)
  assert.deepEqual(manifest.sandbox.runtime.networkBlocked, [])
  assert.equal(manifest.sandbox.runtime.scratchCleaned, true)
  assert.equal(manifest.sandbox.runtime.stageCleaned, true)
  assert.equal(manifest.sandbox.runtime.originalUnchanged, true)
  assertEnvKeys(manifest)
  assert.deepEqual(manifest.checks, {
    recipeVersion: true,
    templateVersion: true,
    inputSha256: true,
    inputBytes: true,
    inputKind: true,
    originalUnchanged: true,
    font: true,
    fragment: true,
    frames: true,
    audio: true,
    duration: true,
    versions: true,
    tempFiles: true,
    networkBlocked: true,
  })
}

test('卡片合成：固定字体、帧数、音轨、版本、清理可重复且原片未变', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-card-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const target = join(inputs, 'project', 'rounded.png')
  const inputBefore = statSync(target)
  const inputBytesBefore = readFileSync(target)
  const inputListingBefore = sortedListing(inputs)
  const outputPath = join(outDir, 'card.mp4')
  const manifest = await renderFixedRecipe({
    recipe: cardRecipe(inputs),
    inputsRoot: inputs,
    outputPath,
    scratchRoot,
    tools: renderTools(),
  })
  assertCardManifestBasics(manifest, inputBytesBefore, outputPath)
  assertCardOutput(manifest, outputPath)
  const inputAfter = statSync(target)
  assert.equal(inputAfter.mtimeMs, inputBefore.mtimeMs)
  assert.equal(inputAfter.size, inputBefore.size)
  assert.equal(sha256(readFileSync(target)), sha256(inputBytesBefore))
  assert.deepEqual(sortedListing(inputs), inputListingBefore)
  assertCleanWorkspace(scratchRoot, outDir)
  assert.deepEqual(readdirSync(outDir), ['card.mp4'])
  const second = await renderFixedRecipe({
    recipe: cardRecipe(inputs),
    inputsRoot: inputs,
    outputPath: join(outDir, 'card-2.mp4'),
    scratchRoot,
    tools: renderTools(),
  })
  assert.equal(second.output.sha256, manifest.output.sha256)
  assert.equal(second.input.unchanged, true)
  assertCleanWorkspace(scratchRoot, outDir)
})

test('缺少 Chromium 与超时都清理临时目录且不产生输出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-clean-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const inputBefore = statSync(join(inputs, 'project', 'rounded.png'))
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: cardRecipe(inputs),
      inputsRoot: inputs,
      outputPath: join(outDir, 'missing.mp4'),
      scratchRoot,
      tools: { ...renderTools(), chromiumPath: join(work, 'missing-chromium') },
    }),
    'RENDER_DEPENDENCY_MISSING',
    /ENOENT/u,
  )
  assert.equal(existsSync(join(outDir, 'missing.mp4')), false)
  assertCleanWorkspace(scratchRoot, outDir)
  const started = Date.now()
  await expectRenderRejection(
    renderFixedRecipe({
      recipe: cardRecipe(inputs, { timeoutMs: 10 }),
      inputsRoot: inputs,
      outputPath: join(outDir, 'timeout.mp4'),
      scratchRoot,
      tools: renderTools(),
    }),
    'RENDER_TIMEOUT',
  )
  assert.ok(Date.now() - started < 8_000)
  assert.equal(existsSync(join(outDir, 'timeout.mp4')), false)
  assertCleanWorkspace(scratchRoot, outDir)
  const inputAfter = statSync(join(inputs, 'project', 'rounded.png'))
  assert.equal(inputAfter.mtimeMs, inputBefore.mtimeMs)
  assert.equal(inputAfter.size, inputBefore.size)
})

test('渲染期间原片变化会中止并清理，不发布输出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-mutate-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const target = join(inputs, 'project', 'rounded.png')
  const running = renderFixedRecipe({
    recipe: cardRecipe(inputs, { output: { width: 320, height: 180, fps: 10, frames: 12 } }),
    inputsRoot: inputs,
    outputPath: join(outDir, 'mutated.mp4'),
    scratchRoot,
    tools: renderTools(),
  })
  const scratchDeadline = Date.now() + 5_000
  let observed = false
  while (Date.now() < scratchDeadline) {
    if (existsSync(scratchRoot) && readdirSync(scratchRoot).some((name) => name.startsWith('render-job-'))) {
      observed = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  assert.equal(observed, true, '未观察到渲染临时目录')
  writeFileSync(target, Buffer.concat([readFileSync(target), Buffer.from('mutated')]))
  await expectRenderRejection(running, 'RENDER_INPUT_CHANGED', /输入|INPUT:mutated/u)
  assert.equal(existsSync(join(outDir, 'mutated.mp4')), false)
  assertCleanWorkspace(scratchRoot, outDir)
})
