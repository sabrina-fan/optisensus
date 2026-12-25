import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  bodyOf,
  createPopostProject,
  createPopostTarget,
  errorOf,
  fetchGrantBytes,
  fetchPlaybackBytes,
  manifestOf,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  speechRequestsOf,
  type PopostCreateResult,
  type PopostDetail,
  type PopostRenderView,
  type PopostTarget,
} from './popost-http-flow.mts'
import { fileBytes, readZipEntries, sha256Hex } from './popost-fixtures.mts'

type RenderResult = { status: string; reused: boolean; render: PopostRenderView }
type RerenderTarget = {
  env: ApiHttpTestEnvironment
  ctx: PermissionContext
  target: PopostTarget
}

async function assertProjectReplayAndConflict(
  ctx: PermissionContext,
  target: PopostTarget,
  input: { requestKey: string; name: string; spec: unknown },
  popostId: string,
): Promise<void> {
  const replayResponse = await popostRequest(ctx, target, 'POST', '/projects', input)
  const replay = bodyOf<PopostCreateResult>(replayResponse, 200)
  assert.equal(replay.reused, true)
  assert.equal(replay.project.popostId, popostId)
  assert.equal(replay.version.version, 1)
  errorOf(
    await popostRequest(ctx, target, 'POST', '/projects', { ...input, name: '冲突名称工程' }),
    409,
    'POPOST_REQUEST_CONFLICT',
  )
}

async function renderVersion(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
  requestKey: string,
): Promise<PopostRenderView> {
  const response = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey,
  })
  assert.equal(response.status, 201, response.text)
  const render = (response.body as RenderResult).render
  assert.equal(render.status, 'succeeded')
  return render
}

async function assertOldArtifactIntact(
  runtime: RerenderTarget,
  popostId: string,
  first: PopostRenderView,
  firstBytes: Buffer,
): Promise<void> {
  const { env, ctx, target } = runtime
  const fetched = bodyOf<{ status: string; render: PopostRenderView }>(
    await popostRequest(ctx, target, 'GET', `/projects/${popostId}/renders/${first.renderId}`),
    200,
  )
  assert.equal(fetched.render.outputSha256, first.outputSha256)
  assert.equal(fetched.render.outputBytes, first.outputBytes)
  assert.deepEqual(fetched.render.manifest, first.manifest)
  assert.equal(sha256Hex(firstBytes), first.outputSha256)
  const entries = readZipEntries(firstBytes)
  assert.deepEqual(JSON.parse(fileBytes(entries, 'manifest.json').toString('utf8')), first.manifest)
  const playbackBytes = await fetchPlaybackBytes(fetched.render, 'application/zip')
  assert.equal(sha256Hex(playbackBytes), first.outputSha256)
  const grantResponse = await popostRequest(
    ctx,
    target,
    'POST',
    `/projects/${popostId}/renders/${first.renderId}/download-grants`,
    {},
  )
  assert.equal(grantResponse.status, 200, grantResponse.text)
  const grant = (grantResponse.body as { grant: { url: string; sha256: string } }).grant
  assert.equal(grant.sha256, first.outputSha256)
  const grantBytes = await fetchGrantBytes(grant)
  assert.deepEqual(grantBytes, firstBytes)
  const version = env.platform.version(String(first.outputVersionId))
  assert.ok(version)
  assert.equal(version.sha256, first.outputSha256)
  assert.ok(env.platform.activeHolds(String(first.outputVersionId)).includes(`popost:${first.renderId}`))
}

function patchBody(expectedVersion: number, spec: unknown): Record<string, unknown> {
  return { expectedVersion, spec }
}

async function assertStaleAndValidation(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
): Promise<void> {
  errorOf(
    await popostRequest(ctx, target, 'PATCH', `/projects/${popostId}`, {
      expectedVersion: 1,
      name: '过期更新',
    }),
    409,
    'POPOST_VERSION_CONFLICT',
  )
  errorOf(
    await popostRequest(ctx, target, 'PATCH', `/projects/${popostId}`, { expectedVersion: 2 }),
    400,
    'POPOST_INVALID_INPUT',
  )
  errorOf(
    await popostRequest(ctx, target, 'PATCH', `/projects/${popostId}`, {
      expectedVersion: 2,
      name: '带未知字段',
      extra: true,
    }),
    400,
    'POPOST_INVALID_INPUT',
  )
}

async function seedRerenderProject(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  media: ReturnType<typeof seedMixMedia>,
): Promise<{ popostId: string; firstDigest: string; first: PopostRenderView; firstBytes: Buffer }> {
  const createInput = {
    requestKey: 'rerender-project',
    name: '重渲染工程',
    spec: sampleSpec({
      visualVersionId: media.visualVersionId,
      uploadedAudioVersionId: media.uploadedAudioVersionId,
    }),
  }
  const created = await createPopostProject(ctx, target, createInput)
  const popostId = created.project.popostId
  const firstDigest = created.version.snapshotDigest
  await assertProjectReplayAndConflict(ctx, target, createInput, popostId)
  const first = await renderVersion(ctx, target, popostId, 'rerender-1')
  assert.equal(manifestOf(first).snapshotDigest, firstDigest)
  const firstBytes = await fetchPlaybackBytes(first, 'application/zip')
  return { popostId, firstDigest, first, firstBytes }
}

async function patchNarration(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
  media: ReturnType<typeof seedMixMedia>,
  newNarration: string,
): Promise<PopostDetail> {
  const patchedResponse = await popostRequest(
    ctx,
    target,
    'PATCH',
    `/projects/${popostId}`,
    patchBody(
      1,
      sampleSpec({
        visualVersionId: media.visualVersionId,
        uploadedAudioVersionId: media.uploadedAudioVersionId,
        scene2Narration: newNarration,
      }),
    ),
  )
  return bodyOf<PopostDetail>(patchedResponse, 200)
}

async function assertSecondRender(
  runtime: RerenderTarget,
  popostId: string,
  first: PopostRenderView,
  patched: PopostDetail,
  newNarration: string,
): Promise<void> {
  const { env, ctx, target } = runtime
  const simulator = env.modelsSimulator!
  const speechBefore = speechRequestsOf(simulator).length
  const second = await renderVersion(ctx, target, popostId, 'rerender-2')
  assert.equal(second.version, 2)
  assert.notEqual(second.outputSha256, first.outputSha256)
  const secondManifest = manifestOf(second)
  assert.equal(secondManifest.snapshotDigest, patched.version.snapshotDigest)
  assert.notEqual(secondManifest.snapshotDigest, manifestOf(first).snapshotDigest)
  assert.equal(secondManifest.scenes[1]?.audio?.text, newNarration)
  const added = speechRequestsOf(simulator).slice(speechBefore)
  assert.equal(added.length, 1)
  const synthesis = added[0]?.synthesis as { text: string; voice: string }
  assert.equal(synthesis.text, newNarration)
  assert.equal(synthesis.voice, 'authorized-voice-a')
}

export async function runPopostRerenderScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  const target = await createPopostTarget(ctx, label)
  seedSpeechProfile(simulator, target)
  const media = seedMixMedia(env, simulator, target, label)
  const seeded = await seedRerenderProject(env, ctx, target, media)
  const newNarration = '新的旁白内容，保留授权音色。'
  const runtime: RerenderTarget = { env, ctx, target }
  const patched = await patchNarration(ctx, target, seeded.popostId, media, newNarration)
  assert.equal(patched.project.latestVersion, 2)
  assert.equal(patched.version.version, 2)
  assert.notEqual(patched.version.snapshotDigest, seeded.firstDigest)
  assert.equal(patched.version.spec.scenes[1]?.narration, newNarration)
  assert.deepEqual(
    patched.versions.map((item) => item.version),
    [1, 2],
  )
  await assertSecondRender(runtime, seeded.popostId, seeded.first, patched, newNarration)
  await assertOldArtifactIntact(runtime, seeded.popostId, seeded.first, seeded.firstBytes)
  const renamed = bodyOf<PopostDetail>(
    await popostRequest(ctx, target, 'PATCH', `/projects/${seeded.popostId}`, {
      expectedVersion: 2,
      name: '改名后的重渲染工程',
    }),
    200,
  )
  assert.equal(renamed.project.name, '改名后的重渲染工程')
  assert.equal(renamed.project.latestVersion, 3)
  assert.equal(renamed.version.version, 3)
  assert.notEqual(renamed.version.snapshotDigest, patched.version.snapshotDigest)
  assert.equal(renamed.version.spec.scenes[1]?.narration, newNarration)
  await assertStaleAndValidation(ctx, target, seeded.popostId)
}
