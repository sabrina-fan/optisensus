import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { renderFixedRecipe } from '../src/render/engine.ts'
import type { FreeSandboxInput } from '../src/render/free-sandbox.ts'
import { syntheticSpeechWav } from './support/book-studio-fixture.mts'
import { ffprobeStreams } from './support/hypit-fixtures.mts'
import {
  assertCleanWorkspace,
  assertEnvKeys,
  assertVideoStream,
  cardRecipe,
  copyRenderInputs,
  renderTools,
  tempDir,
  transcodeRecipe,
} from './support/render-fixtures.mts'
import { requireDockerConfig, sandboxContainers } from './support/render-sandbox-docker-support.mts'

const dockerEnabled = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER === '1'
const dockerOptions = { skip: !dockerEnabled, timeout: 180_000 }

const VALID_FREE_SOURCE = `import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring} from 'remotion';
export const Creative = ({ media, f }) => {
  const progress = interpolate(Number(f), [0, 6], [0, 1]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#f3f0e8", color: "#183c32" }}>
      <div style={{ fontSize: "28px" }}>{String(Math.round(progress * 100))}</div>
      {media}
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#183c32", color: "#f3f0e8" }}>
    {children}
    <div style={{ fontSize: "20px" }}>{String(Math.round(t))}</div>
  </AbsoluteFill>
);`

type RenderFreeSandbox = (
  input: FreeSandboxInput,
  options?: { scratchRoot?: string; timeoutMs?: number },
) => Promise<{
  bytes: Buffer
  frames: number
  width: number
  height: number
  evidence: {
    chromium: { product: string }
    blockedRequests: number
    envKeys: string[]
    scratchCleaned: boolean
    publishableFiles: number
  }
}>

const { renderFreeSandbox } = (await import(
  new URL('../dist/render/free-sandbox.js', import.meta.url).href
)) as { renderFreeSandbox: RenderFreeSandbox }

function freeInput(): FreeSandboxInput {
  return {
    title: '容沙箱自由创作',
    concept: '验证自由创作在无网只读容器内完成渲染',
    source: VALID_FREE_SOURCE,
    captions: [{ from: 0, to: 1, text: '容器内自由创作字幕' }],
    frames: 6,
    fps: 6,
    width: 320,
    height: 180,
    audio: syntheticSpeechWav(1),
    audioContentType: 'audio/wav',
    audioFileName: 'docker-free.wav',
  }
}

test('容器沙箱：真实卡片渲染与工具版本证据', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'docker-card-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const outputPath = join(outDir, 'card.mp4')
  const secret = 'host-secret-token-for-card-probe'
  process.env.OPTISENSUS_HOST_SECRET_PROBE = secret
  t.after(() => {
    delete process.env.OPTISENSUS_HOST_SECRET_PROBE
  })
  const manifest = await renderFixedRecipe({
    recipe: cardRecipe(inputs),
    inputsRoot: inputs,
    outputPath,
    scratchRoot,
    tools: renderTools(),
  })
  assert.equal(manifest.ok, true)
  assert.equal(manifest.engine, 'chromium-static')
  assert.match(manifest.versions.chromium ?? '', /^HeadlessChrome\/161\.0\.8219\.4$/u)
  assert.match(manifest.versions.ffmpeg, /^ffmpeg version 8\.0\.1-3ubuntu2 /u)
  assert.match(manifest.versions.ffprobe, /^ffprobe version 8\.0\.1-3ubuntu2 /u)
  assert.equal(manifest.output.frames, 3)
  assert.equal(readFileSync(outputPath).length, manifest.output.bytes)
  assert.equal(JSON.stringify(manifest).includes(secret), false)
  assertEnvKeys(manifest)
  assert.deepEqual(manifest.sandbox.runtime.networkBlocked, [])
  assert.equal(manifest.sandbox.runtime.scratchCleaned, true)
  assert.equal(manifest.sandbox.runtime.stageCleaned, true)
  const streams = ffprobeStreams(outputPath) as Record<string, unknown>[]
  const video = streams.find((stream) => stream.codec_type === 'video')
  assert.ok(video !== undefined)
  assertVideoStream(video, { codec: 'h264', width: 320, height: 180, frames: 3, fps: '10/1' })
  assertCleanWorkspace(scratchRoot, outDir)
  assert.deepEqual(readdirSync(outDir), ['card.mp4'])
})

test('容器沙箱：真实转码渲染与静音路径', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'docker-transcode-')
  const outDir = join(work, 'out')
  const scratchRoot = join(work, 'scratch')
  const outputPath = join(outDir, 'source.mp4')
  const inputBefore = statSync(join(inputs, 'cuts.mp4')).mtimeMs
  const manifest = await renderFixedRecipe({
    recipe: transcodeRecipe(inputs),
    inputsRoot: inputs,
    outputPath,
    scratchRoot,
    tools: renderTools(),
  })
  assert.equal(manifest.engine, 'ffmpeg')
  assert.equal(manifest.versions.chromium, null)
  assert.match(manifest.versions.ffmpeg, /^ffmpeg version 8\.0\.1-3ubuntu2 /u)
  assert.match(manifest.versions.ffprobe, /^ffprobe version 8\.0\.1-3ubuntu2 /u)
  assert.equal(manifest.output.frames, 8)
  assert.equal(manifest.output.width, 320)
  assert.equal(manifest.output.height, 180)
  assert.equal(manifest.sandbox.runtime.scratchCleaned, true)
  assertEnvKeys(manifest)
  assert.equal(statSync(join(inputs, 'cuts.mp4')).mtimeMs, inputBefore)
  assertCleanWorkspace(scratchRoot, outDir)
  assert.equal(readFileSync(outputPath).length, manifest.output.bytes)
})

test('容器沙箱：真实自由创作渲染与清理', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const scratchRoot = await tempDir(t, 'docker-free-roots-')
  const input = freeInput()
  const output = await renderFreeSandbox(input, { scratchRoot })
  assert.equal(output.frames, input.frames)
  assert.equal(output.width, input.width)
  assert.equal(output.height, input.height)
  assert.ok(output.bytes.length > 0)
  assert.match(output.evidence.chromium.product, /^HeadlessChrome\/161\.0\.8219\.4$/u)
  assert.equal(output.evidence.blockedRequests, 0)
  assert.equal(output.evidence.scratchCleaned, true)
  assert.equal(output.evidence.publishableFiles, 0)
  for (const key of output.evidence.envKeys) {
    assert.ok(!key.includes('SECRET') && !key.includes('OPTISENSUS'), `非白名单环境键 ${key}`)
  }
  assert.deepEqual(readdirSync(scratchRoot), [])
  assert.deepEqual(sandboxContainers(config), [])
})

test('容器沙箱：book-studio 音频探测适配层', dockerOptions, async () => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const { BookStudioRenderer } = (await import(
    new URL('../dist/book-studio-renderer.js', import.meta.url).href
  )) as { BookStudioRenderer: new () => { probeAudio(bytes: Buffer): Promise<{ duration: number }> } }
  const probed = await new BookStudioRenderer().probeAudio(syntheticSpeechWav(1))
  assert.ok(probed.duration > 0.7 && probed.duration < 1.5, `异常音频时长 ${probed.duration}`)
  assert.deepEqual(sandboxContainers(config), [])
})
