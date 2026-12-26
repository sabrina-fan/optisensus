import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { RenderManifest } from '../../src/render/engine-types.ts'
import { isRenderError, type RenderError } from '../../src/render/errors.ts'
import { SANDBOX_ENV_ALLOWLIST } from '../../src/render/sandbox-policy.ts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
  mediaTestLimits,
  fixturesDir,
  tempDir,
} from './hypit-fixtures.mts'

function checkRenderError(error: unknown, code: string, detail?: string | RegExp): RenderError {
  assert.ok(isRenderError(error), `预期 RenderError，实际 ${String(error)}`)
  assert.equal(error.code, code, `错误码不符：${error.code} ${error.detail ?? ''}`)
  if (typeof detail === 'string') assert.equal(error.detail, detail)
  if (detail instanceof RegExp) assert.match(`${error.message} ${error.detail ?? ''}`, detail)
  return error
}

export function expectRenderError(fn: () => unknown, code: string, detail?: string | RegExp): RenderError {
  try {
    fn()
  } catch (error) {
    return checkRenderError(error, code, detail)
  }
  assert.fail(`预期错误 ${code}，但未抛出`)
}

export async function expectRenderRejection(
  promise: Promise<unknown>,
  code: string,
  detail?: string | RegExp,
): Promise<RenderError> {
  try {
    await promise
  } catch (error) {
    return checkRenderError(error, code, detail)
  }
  assert.fail(`预期错误 ${code}，但未抛出`)
}

export const VALID_FRAGMENT = `import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring} from 'remotion';
export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;
`

export function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

export function inputSpec(
  inputsRoot: string,
  relativePath: string,
  kind: 'image' | 'video',
): { path: string; sha256: string; bytes: number; kind: 'image' | 'video' } {
  const data = readFileSync(join(inputsRoot, relativePath))
  return { path: relativePath, sha256: sha256(data), bytes: data.length, kind }
}

export function cardRecipe(
  inputsRoot: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    format: 'optisensus.render-recipe@1',
    version: 1,
    engine: 'chromium-static',
    template: { id: 'card', version: 1 },
    input: inputSpec(inputsRoot, 'project/rounded.png', 'image'),
    output: { width: 320, height: 180, fps: 10, frames: 3 },
    audio: { mode: 'silent' },
    timeoutMs: 45_000,
    font: { family: 'Noto Sans CJK SC' },
    title: '合成卡片',
    fragment: VALID_FRAGMENT,
  }
  return { ...base, ...overrides }
}

export function transcodeRecipe(
  inputsRoot: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    format: 'optisensus.render-recipe@1',
    version: 1,
    engine: 'ffmpeg',
    template: { id: 'transcode', version: 1 },
    input: inputSpec(inputsRoot, 'cuts.mp4', 'video'),
    output: { width: 320, height: 180, fps: 15, frames: 8 },
    audio: { mode: 'source' },
    timeoutMs: 30_000,
  }
  return { ...base, ...overrides }
}

export function remotionRecipe(
  inputsRoot: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    format: 'optisensus.render-recipe@1',
    version: 1,
    engine: 'remotion',
    template: { id: 'remotion-card', version: 1 },
    input: inputSpec(inputsRoot, 'project/rounded.png', 'image'),
    output: { width: 320, height: 180, fps: 10, frames: 3 },
    audio: { mode: 'silent' },
    timeoutMs: 30_000,
    font: { family: 'Noto Sans CJK SC' },
    title: 'Remotion 门禁',
    fragment: VALID_FRAGMENT,
  }
  return { ...base, ...overrides }
}

export function renderTools(overrides: Record<string, string> = {}): {
  ffmpegPath: string
  ffprobePath: string
  chromiumPath: string
} {
  return {
    ffmpegPath: ffmpegPathForTests(),
    ffprobePath: ffprobePathForTests(),
    chromiumPath: chromiumPathForTests(),
    ...overrides,
  }
}

export async function copyRenderInputs(
  t: { after(fn: () => Promise<void> | void): void },
  prefix = 'render-inputs-',
): Promise<string> {
  const dir = await tempDir(t, prefix)
  cpSync(join(fixturesDir, 'project'), join(dir, 'project'), { recursive: true })
  cpSync(join(fixturesDir, 'cuts.mp4'), join(dir, 'cuts.mp4'))
  return dir
}

export { fixturesDir, tempDir }

export function assertCleanWorkspace(scratchRoot: string, outputDir: string): void {
  if (existsSync(scratchRoot)) {
    assert.deepEqual(readdirSync(scratchRoot), [], '临时目录未清空')
  }
  if (existsSync(outputDir)) {
    const leftovers = readdirSync(outputDir).filter((name) => name.startsWith('.render-stage-'))
    assert.deepEqual(leftovers, [], '暂存目录未清理')
  }
}

export function assertEnvKeys(manifest: RenderManifest): void {
  const keys = manifest.sandbox.runtime.envKeys
  assert.deepEqual(
    keys,
    [...keys].sort((left, right) => left.localeCompare(right)),
  )
  for (const key of keys) {
    assert.ok((SANDBOX_ENV_ALLOWLIST as readonly string[]).includes(key), `非白名单环境键 ${key}`)
  }
  assert.ok(keys.includes('PATH') && keys.includes('TMPDIR') && keys.includes('HOME'))
  assert.equal(keys.includes('OPTISENSUS_RENDER_INPUT_ROOT'), false)
  assert.equal(keys.includes('AWS_SECRET_ACCESS_KEY'), false)
}

export function assertVideoStream(
  stream: Record<string, unknown>,
  expected: { codec: string; width: number; height: number; frames: number; fps: string },
): void {
  assert.equal(stream.codec_type, 'video')
  assert.equal(stream.codec_name, expected.codec)
  assert.equal(stream.width, expected.width)
  assert.equal(stream.height, expected.height)
  assert.equal(stream.nb_frames, String(expected.frames))
  assert.equal(stream.r_frame_rate, expected.fps)
}

export function assertAudioStream(stream: Record<string, unknown>): void {
  assert.equal(stream.codec_type, 'audio')
  assert.equal(stream.codec_name, 'aac')
  assert.equal(stream.sample_rate, '48000')
  assert.equal(stream.channels, 2)
}

export function noAudioVideoSpec(inputsRoot: string): {
  path: string
  sha256: string
  bytes: number
  kind: 'video'
} {
  const target = join(inputsRoot, 'no-audio.mp4')
  execFileSync(
    renderTools().ffmpegPath,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=160x90:rate=10:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      target,
    ],
    mediaTestLimits,
  )
  const video = inputSpec(inputsRoot, 'no-audio.mp4', 'video')
  return { ...video, kind: 'video' }
}
