import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFile, rm, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { ffprobeStreams } from './hypit-fixtures.mts'
import {
  bodyOf,
  scriptVideoRequest,
  type ScriptDetail,
  type ScriptRenderView,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'

export type ArchiveItem = {
  id: string
  itemKey: string
  kind: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  status: string
  versionId: string
}

export type ArchiveView = {
  id: string
  projectId: string
  workbench: string
  archiveKey: string
  status: string
  manifestSha256: string | null
  itemCount: number
  uploadedCount: number
  manifest: {
    schema: string
    archiveId: string
    workbench: string
    projectId: string
    items: {
      itemKey: string
      kind: string
      fileName: string
      byteSize: number
      sha256: string
      versionId: string
    }[]
  } | null
  items: ArchiveItem[]
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function createRenderCopy(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  input: { requestKey: string; name: string; scriptsText?: string; rowSettings?: unknown[] },
): Promise<ScriptDetail> {
  return bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: input.requestKey,
      name: input.name,
      ...(input.scriptsText === undefined
        ? { sourceExampleId: 'pet-four-scripts' }
        : { scriptsText: input.scriptsText }),
      ...(input.rowSettings === undefined ? {} : { rowSettings: input.rowSettings }),
      settings: { aiStoryboard: false, autoGenerate: false },
    }),
    201,
  )
}

export function assertRenderManifest(
  render: ScriptRenderView,
  expected: { width: number; height: number; frames: number },
) {
  const manifest = render.manifest as {
    format: string
    ok: boolean
    recipeDigest: string
    engine: string
    template: { id: string; version: number }
    output: {
      sha256: string
      bytes: number
      width: number
      height: number
      fps: number
      frames: number
      videoCodec: string
      audio: { codec: string }
    }
    sandbox: {
      runtime: {
        scratchCleaned: boolean
        stageCleaned: boolean
        originalUnchanged: boolean
        networkBlocked: string[]
      }
    }
    checks: Record<string, boolean>
  }
  assert.equal(manifest.format, 'optisensus.render-manifest@1')
  assert.equal(manifest.ok, true)
  assert.equal(manifest.recipeDigest, render.recipeDigest)
  assert.equal(manifest.engine, 'chromium-static')
  assert.deepEqual(manifest.template, { id: 'card', version: 1 })
  assert.equal(manifest.output.sha256, render.outputSha256)
  assert.equal(manifest.output.bytes, render.outputBytes)
  assert.equal(manifest.output.width, expected.width)
  assert.equal(manifest.output.height, expected.height)
  assert.equal(manifest.output.fps, 2)
  assert.equal(manifest.output.frames, expected.frames)
  assert.equal(manifest.output.videoCodec, 'h264')
  assert.equal(manifest.output.audio.codec, 'aac')
  assert.equal(manifest.sandbox.runtime.scratchCleaned, true)
  assert.equal(manifest.sandbox.runtime.stageCleaned, true)
  assert.equal(manifest.sandbox.runtime.originalUnchanged, true)
  assert.deepEqual(manifest.sandbox.runtime.networkBlocked, [])
  assert.ok(Object.values(manifest.checks).every((value) => value === true))
}

export async function fetchPlayback(render: ScriptRenderView): Promise<Buffer> {
  assert.ok(render.playback)
  assert.match(render.playback.url, /^http:\/\/127\.0\.0\.1:/u)
  assert.equal(render.playback.method, 'GET')
  assert.equal(render.playback.purpose, 'preview')
  assert.equal(render.playback.versionId, render.outputVersionId)
  assert.ok(!Number.isNaN(Date.parse(render.playback.expiresAt)))
  const response = await fetch(render.playback.url)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^video\/mp4/u)
  return Buffer.from(await response.arrayBuffer())
}

export async function probeVideo(bytes: Buffer, expected: { width: number; height: number }): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'optisensus-sv-probe-'))
  const file = join(dir, 'output.mp4')
  try {
    await writeFile(file, bytes)
    const streams = ffprobeStreams(file)
    const video = streams.find((stream) => stream.codec_type === 'video')
    const audio = streams.find((stream) => stream.codec_type === 'audio')
    assert.ok(video)
    assert.equal(video.codec_name, 'h264')
    assert.equal(video.width, expected.width)
    assert.equal(video.height, expected.height)
    assert.ok(audio)
    assert.equal(audio.codec_name, 'aac')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function assertSuccessfulRender(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  render: ScriptRenderView,
): Promise<Buffer> {
  assert.equal(render.status, 'succeeded')
  assert.equal(render.version, 1)
  assert.equal(render.attempt, 1)
  assert.equal(render.errorCode, null)
  assert.match(render.recipeDigest, /^[a-f0-9]{64}$/u)
  assert.match(String(render.outputVersionId), /^av_/u)
  assert.equal(render.fileName, `script-video-${render.renderId}.mp4`)
  assert.equal(render.archiveId, null)
  assertRenderManifest(render, { width: 90, height: 160, frames: 16 })
  const bytes = await fetchPlayback(render)
  assert.equal(bytes.length, render.outputBytes)
  assert.equal(sha256Hex(bytes), render.outputSha256)
  await probeVideo(bytes, { width: 90, height: 160 })
  const version = env.platform.version(String(render.outputVersionId))
  assert.ok(version)
  assert.equal(version.sha256, render.outputSha256)
  assert.equal(version.byteSize, render.outputBytes)
  assert.equal(version.contentType, 'video/mp4')
  assert.equal(version.fileName, render.fileName)
  assert.ok(
    env.platform.activeHolds(String(render.outputVersionId)).includes(`script-video:${render.renderId}`),
  )
  const firstDetail = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', `/${copyId}`), 200)
  const listedRender = firstDetail.renders.find((item) => item.renderId === render.renderId)
  assert.ok(listedRender?.playback)
  const secondDetail = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', `/${copyId}`), 200)
  const secondRender = secondDetail.renders.find((item) => item.renderId === render.renderId)
  assert.ok(secondRender?.playback)
  assert.notEqual(secondRender.playback.url, listedRender.playback.url)
  const fetchedAgain = bodyOf<{ render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/${render.renderId}`),
    200,
  ).render
  assert.equal(fetchedAgain.outputSha256, render.outputSha256)
  assert.ok(fetchedAgain.playback?.url)
  const list = bodyOf<{ renders: ScriptRenderView[] }>(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders`),
    200,
  )
  assert.ok(list.renders.some((item) => item.renderId === render.renderId))
  return bytes
}
