import assert from 'node:assert/strict'
import { loadImage } from '@napi-rs/canvas'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { INTERNAL_LICENSE_NOTICE } from '../../src/popost/license.ts'
import {
  createPopostProject,
  createPopostTarget,
  fetchGrantBytes,
  fetchPlaybackBytes,
  manifestOf,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  speechRequestsOf,
  type PopostManifest,
  type PopostRenderView,
  type PopostTarget,
} from './popost-http-flow.mts'
import { fileBytes, probeMediaBytes, readZipEntries, sha256Hex } from './popost-fixtures.mts'

type RenderResult = { status: string; reused: boolean; render: PopostRenderView }

function assertPreviewRender(render: PopostRenderView): void {
  assert.equal(render.status, 'succeeded')
  assert.equal(render.kind, 'preview')
  assert.equal(render.engine, 'internal-popost')
  assert.equal(render.version, 1)
  assert.equal(render.attempt, 1)
  assert.equal(render.errorCode, null)
  assert.equal(render.contentType, 'image/jpeg')
  assert.equal(render.fileName, `popost-${render.renderId}-preview.jpg`)
  assert.match(String(render.outputSha256), /^[a-f0-9]{64}$/u)
  assert.ok(render.outputBytes && render.outputBytes > 0)
}

function assertInternalLicense(manifest: PopostManifest): void {
  assert.equal(manifest.tool.internalUseOnly, true)
  assert.equal(manifest.tool.licenseNotice, INTERNAL_LICENSE_NOTICE)
  assert.equal(manifest.license.approved, true)
  assert.equal(manifest.license.state, 'approved')
  assert.equal(manifest.license.internalOnly, true)
  assert.equal(manifest.license.approvedVersion, '4.6.28-compatible')
  assert.equal(manifest.license.licenseNotice, INTERNAL_LICENSE_NOTICE)
}

function assertInternalScenes(manifest: PopostManifest): void {
  assert.equal(manifest.frames, 76)
  assert.ok(Math.abs(manifest.durationSeconds - 76 / 30) < 0.002)
  assert.equal(manifest.scenes.length, 2)
  assert.equal(manifest.scenes[0]?.heading, '开场')
  assert.equal(manifest.scenes[1]?.heading, '收束')
  assert.equal(manifest.scenes[0]?.voiceSource, 'uploaded')
  assert.equal(manifest.scenes[1]?.voiceSource, 'synthesized')
  assert.equal(manifest.scenes[1]?.frames, 46)
  assert.equal(manifest.scenes[1]?.audio?.text, '收束。第二镜自动旁白')
  assert.ok(manifest.scenes.every((scene) => scene.font.approved && scene.font.license === 'OFL-1.1'))
}

function assertInternalRuntime(manifest: PopostManifest): void {
  assert.equal(manifest.versions.sandbox, 'optisensus-render-sandbox@1')
  assert.ok(manifest.versions.ffmpeg.length > 0)
  assert.ok(manifest.versions.chromium.length > 0)
  assert.equal(manifest.sandbox?.runtime?.scratchCleaned, true)
  assert.equal(manifest.sandbox?.runtime?.stageCleaned, true)
  assert.equal(manifest.sandbox?.runtime?.originalUnchanged, true)
  assert.deepEqual(manifest.sandbox?.runtime?.networkBlocked, [])
  assert.ok(Object.values(manifest.checks ?? {}).every((value) => value === true))
}

function assertInternalManifest(manifest: PopostManifest, kind: 'preview' | 'render'): void {
  assert.equal(
    manifest.format,
    kind === 'preview' ? 'optisensus.popost-preview@1' : 'optisensus.popost-export@1',
  )
  assert.equal(manifest.kind, kind)
  assert.equal(manifest.engine, 'internal-popost')
  assertInternalLicense(manifest)
  assertInternalScenes(manifest)
  assertInternalRuntime(manifest)
}

function sceneFields(manifest: PopostManifest): unknown[] {
  return manifest.scenes.map((scene) => ({
    id: scene.id,
    index: scene.index,
    heading: scene.heading,
    body: scene.body,
    narration: scene.narration,
    seconds: scene.seconds,
    frames: scene.frames,
    voiceSource: scene.voiceSource,
    audio: scene.audio,
    visual: scene.visual,
    font: scene.font,
  }))
}

function assertSameBetweenPreviewAndRender(preview: PopostManifest, render: PopostManifest): void {
  assert.deepEqual(sceneFields(render), sceneFields(preview))
  assert.deepEqual(render.fonts, preview.fonts)
  assert.deepEqual(render.versions, preview.versions)
  assert.equal(render.durationSeconds, preview.durationSeconds)
  assert.equal(render.frames, preview.frames)
  assert.equal(render.width, preview.width)
  assert.equal(render.height, preview.height)
  assert.equal(render.fps, preview.fps)
  assert.equal(render.snapshotDigest, preview.snapshotDigest)
  assert.deepEqual(render.spec, preview.spec)
  assert.deepEqual(render.license, preview.license)
  assert.deepEqual(render.tool, preview.tool)
  assert.deepEqual(render.template, preview.template)
}

async function assertPreviewOutput(env: ApiHttpTestEnvironment, render: PopostRenderView): Promise<void> {
  const bytes = await fetchPlaybackBytes(render, 'image/jpeg')
  assert.equal(sha256Hex(bytes), render.outputSha256)
  assert.equal(bytes.length, render.outputBytes)
  const image = await loadImage(bytes)
  assert.ok(image.width > 200 && image.height > 200)
  const version = env.platform.version(String(render.outputVersionId))
  assert.ok(version)
  assert.equal(version.contentType, 'image/jpeg')
  assert.equal(version.fileName, render.fileName)
  assert.equal(version.sha256, render.outputSha256)
  assert.ok(env.platform.activeHolds(String(render.outputVersionId)).includes(`popost:${render.renderId}`))
}

async function assertPreviewReplay(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
  preview: PopostRenderView,
): Promise<void> {
  const writesBefore = env.platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
  ).length
  const speechBefore = speechRequestsOf(env.modelsSimulator!).length
  const replayResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/previews`, {
    requestKey: 'preview-1',
    engine: 'internal-popost',
  })
  const replay = replayResponse.body as RenderResult
  assert.equal(replayResponse.status, 200, replayResponse.text)
  assert.equal(replay.reused, true)
  assert.equal(replay.render.renderId, preview.renderId)
  assert.equal(
    env.platform.requests.filter(
      (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
    ).length,
    writesBefore,
  )
  assert.equal(speechRequestsOf(env.modelsSimulator!).length, speechBefore)
  const conflict = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/previews`, {
    requestKey: 'preview-1',
    engine: 'self',
  })
  const body = conflict.body as { code?: string }
  assert.equal(conflict.status, 409, conflict.text)
  assert.equal(body.code, 'POPOST_RENDER_REQUEST_CONFLICT')
}

async function requestPreview(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
): Promise<PopostRenderView> {
  const previewResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/previews`, {
    requestKey: 'preview-1',
    engine: 'internal-popost',
  })
  assert.equal(previewResponse.status, 201, previewResponse.text)
  const preview = (previewResponse.body as RenderResult).render
  assertPreviewRender(preview)
  return preview
}

async function requestRender(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
): Promise<PopostRenderView> {
  const renderResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey: 'render-1',
    engine: 'internal-popost',
  })
  assert.equal(renderResponse.status, 201, renderResponse.text)
  const render = (renderResponse.body as RenderResult).render
  assert.equal(render.status, 'succeeded')
  assert.equal(render.kind, 'render')
  assert.equal(render.engine, 'internal-popost')
  assert.equal(render.contentType, 'application/zip')
  return render
}

async function downloadAndCheckZip(
  ctx: PermissionContext,
  target: PopostTarget,
  render: PopostRenderView,
): Promise<void> {
  const grantResponse = await popostRequest(
    ctx,
    target,
    'POST',
    `/projects/${render.popostId}/renders/${render.renderId}/download-grants`,
    {},
  )
  assert.equal(grantResponse.status, 200, grantResponse.text)
  const grant = (grantResponse.body as { grant: { url: string } }).grant
  const zip = await fetchGrantBytes(grant)
  assert.equal(sha256Hex(zip), render.outputSha256)
  const entries = readZipEntries(zip)
  assert.deepEqual(JSON.parse(fileBytes(entries, 'manifest.json').toString('utf8')), render.manifest)
  const movieProbe = probeMediaBytes(fileBytes(entries, 'movie.mp4'), 'mp4')
  assert.ok(Math.abs(movieProbe.durationSeconds - 76 / 30) < 0.1)
  const video = movieProbe.streams.find((stream) => stream.codec_type === 'video')
  assert.equal(video?.nb_read_frames, '76')
}

export async function runPopostPreviewScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  const target = await createPopostTarget(ctx, label)
  seedSpeechProfile(simulator, target)
  const media = seedMixMedia(env, simulator, target, label)
  const created = await createPopostProject(ctx, target, {
    requestKey: 'preview-project',
    name: '内部许可预览工程',
    spec: sampleSpec({
      visualVersionId: media.visualVersionId,
      uploadedAudioVersionId: media.uploadedAudioVersionId,
    }),
  })
  const popostId = created.project.popostId
  const beforeSpeech = speechRequestsOf(simulator).length
  const preview = await requestPreview(ctx, target, popostId)
  const previewManifest = manifestOf(preview)
  assertInternalManifest(previewManifest, 'preview')
  await assertPreviewOutput(env, preview)
  const render = await requestRender(ctx, target, popostId)
  const renderManifest = manifestOf(render)
  assertInternalManifest(renderManifest, 'render')
  assertSameBetweenPreviewAndRender(previewManifest, renderManifest)
  assert.equal(renderManifest.scenes[1]?.audio?.synthesisId, previewManifest.scenes[1]?.audio?.synthesisId)
  const added = speechRequestsOf(simulator).slice(beforeSpeech)
  assert.equal(added.length, 2)
  assert.equal(added[0]?.idempotencyKey, added[1]?.idempotencyKey)
  await downloadAndCheckZip(ctx, target, render)
  await assertPreviewReplay(env, ctx, target, popostId, preview)
}
