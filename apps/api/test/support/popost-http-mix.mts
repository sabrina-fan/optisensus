import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createPopostProject,
  createPopostTarget,
  errorOf,
  fetchGrantBytes,
  fetchPlaybackBytes,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  speechRequestsOf,
  type PopostRenderView,
  type PopostTarget,
} from './popost-http-flow.mts'
import { fileBytes, readZipEntries, sha256Hex } from './popost-fixtures.mts'
import { assertManifestOutput, assertMixManifest, assertMixZip } from './popost-http-mix-zip.mts'

function assertSpeechSubmit(requests: Record<string, unknown>[], before: number, expectedText: string): void {
  const added = requests.slice(before)
  assert.equal(added.length, 1, '只应为无上传配音的镜头提交一次合成')
  const body = added[0]!
  assert.equal(typeof body.idempotencyKey, 'string')
  assert.match(String(body.idempotencyKey), /^[A-Za-z0-9._:-]{1,128}$/u)
  assert.deepEqual(body.synthesis, { text: expectedText, voice: 'authorized-voice-a' })
  assert.deepEqual(body.model, {
    purpose: 'speech.synthesize',
    profileKey: 'synthesis-default',
    parameters: { style: 'calm' },
  })
}

function assertRenderBasics(render: PopostRenderView): void {
  assert.equal(render.status, 'succeeded')
  assert.equal(render.kind, 'render')
  assert.equal(render.engine, 'self')
  assert.equal(render.version, 1)
  assert.equal(render.attempt, 1)
  assert.equal(render.errorCode, null)
  assert.match(String(render.outputVersionId), /^av_/u)
  assert.equal(render.fileName, `popost-${render.renderId}.zip`)
  assert.equal(render.contentType, 'application/zip')
  assert.match(String(render.outputSha256), /^[a-f0-9]{64}$/u)
  assert.match(render.snapshotDigest, /^[a-f0-9]{64}$/u)
  assert.match(render.planDigest, /^[a-f0-9]{64}$/u)
  assert.ok(render.outputBytes && render.outputBytes > 0)
}

async function assertGrantAndPlayback(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  render: PopostRenderView,
  zip: Buffer,
): Promise<void> {
  const playback = await fetchPlaybackBytes(render, 'application/zip')
  assert.equal(sha256Hex(playback), render.outputSha256)
  assert.equal(playback.length, render.outputBytes)
  const grantResult = await popostRequest(
    ctx,
    target,
    'POST',
    `/projects/${render.popostId}/renders/${render.renderId}/download-grants`,
    {},
  )
  const body = grantResult
  assert.equal(body.status, 200, body.text)
  const payload = body.body as {
    status: string
    grant: {
      url: string
      method: string
      purpose: string
      versionId: string
      expiresAt: string
      fileName: string
      sha256: string
      bytes: number
      contentType: string
    }
  }
  assert.equal(payload.status, 'ok')
  assert.equal(payload.grant.method, 'GET')
  assert.equal(payload.grant.purpose, 'transfer')
  assert.equal(payload.grant.versionId, render.outputVersionId)
  assert.equal(payload.grant.fileName, render.fileName)
  assert.equal(payload.grant.sha256, render.outputSha256)
  assert.equal(payload.grant.bytes, render.outputBytes)
  assert.equal(payload.grant.contentType, 'application/zip')
  assert.ok(!Number.isNaN(Date.parse(payload.grant.expiresAt)))
  const fetched = await fetchGrantBytes(payload.grant)
  assert.equal(sha256Hex(fetched), sha256Hex(zip))
  const version = env.platform.version(String(render.outputVersionId))
  assert.ok(version)
  assert.equal(version.sha256, render.outputSha256)
  assert.equal(version.byteSize, render.outputBytes)
  assert.equal(version.contentType, 'application/zip')
  assert.equal(version.fileName, render.fileName)
  assert.ok(env.platform.activeHolds(String(render.outputVersionId)).includes(`popost:${render.renderId}`))
  const detail = await popostRequest(ctx, target, 'GET', `/projects/${render.popostId}`)
  const detailBody = detail.body as { renders: PopostRenderView[] }
  const listed = detailBody.renders.find((item) => item.renderId === render.renderId)
  assert.ok(listed?.playback)
  assert.notEqual(listed.playback.url, render.playback?.url)
}

export async function runPopostMixScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const simulator = env.modelsSimulator
  assert.ok(simulator, '需要模型模拟器')
  const target = await createPopostTarget(ctx, label)
  seedSpeechProfile(simulator, target)
  const media = seedMixMedia(env, simulator, target, label)
  const created = await createPopostProject(ctx, target, {
    requestKey: 'mix-project',
    name: '混合旁白工程',
    spec: sampleSpec({
      visualVersionId: media.visualVersionId,
      uploadedAudioVersionId: media.uploadedAudioVersionId,
    }),
  })
  assert.equal(created.reused, false)
  assert.equal(created.project.latestVersion, 1)
  assert.equal(created.versions.length, 1)
  assert.deepEqual(created.renders, [])
  const beforeSpeech = speechRequestsOf(simulator).length
  const rendered = await popostRequest(ctx, target, 'POST', `/projects/${created.project.popostId}/renders`, {
    requestKey: 'mix-render-1',
  })
  assert.equal(rendered.status, 201, rendered.text)
  const render = (rendered.body as { reused: boolean; render: PopostRenderView }).render
  assert.equal((rendered.body as { reused: boolean }).reused, false)
  assertRenderBasics(render)
  const speechRequests = speechRequestsOf(simulator)
  assertSpeechSubmit(speechRequests, beforeSpeech, '收束。第二镜自动旁白')
  const zip = await fetchPlaybackBytes(render, 'application/zip')
  const entries = readZipEntries(zip)
  assert.deepEqual(JSON.parse(fileBytes(entries, 'manifest.json').toString('utf8')), render.manifest)
  await assertMixZip(entries)
  assertMixManifest(render, media)
  assertManifestOutput(render, entries)
  await assertGrantAndPlayback(env, ctx, target, render, zip)
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      `/projects/${created.project.popostId}/renders/${render.renderId}/retry`,
      {},
    ),
    409,
    'POPOST_RENDER_NOT_RETRYABLE',
  )
}
