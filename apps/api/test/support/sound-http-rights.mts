import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertSoundError,
  createSoundFixture,
  exportSoundRevision,
  requestSound,
  saveSoundRevision,
  soundContextOf,
  soundExportOf,
  soundStateOf,
  type SoundExportView,
  type SoundStateView,
  type SoundTarget,
} from './sound-http-flow.mts'

type SoundFixture = Awaited<ReturnType<typeof createSoundFixture>>

function externalOf(
  fixture: SoundFixture,
  overrides: Partial<{
    actionId: string
    assetId: string
    versionId: string
    source: string
    license: string
    author: string
  }> = {},
) {
  return {
    actionId: overrides.actionId ?? 'act-0-1',
    assetId: overrides.assetId ?? fixture.audio.assetId,
    versionId: overrides.versionId ?? fixture.audio.versionId,
    source: overrides.source ?? '合成外部音效库',
    license: overrides.license ?? 'CC-BY-4.0',
    author: overrides.author ?? '测试作者',
  }
}

function assertExternalAction(
  snapshot: NonNullable<SoundStateView['active']>['snapshot'],
  fixture: SoundFixture,
  external: ReturnType<typeof externalOf>,
): void {
  const action = snapshot.actions.find((entry) => entry.id === 'act-0-1')
  assert.ok(action)
  assert.equal(action.builtin, false)
  assert.equal(action.source, external.source)
  assert.equal(action.license, 'CC-BY-4.0')
  assert.equal(action.author, external.author)
  assert.equal(action.catalogId, 'ext-act-0-1')
  assert.equal(action.asset?.assetId, fixture.audio.assetId)
  assert.equal(action.asset?.versionId, fixture.audio.versionId)
  assert.equal(action.asset?.sha256, fixture.audio.sha256)
  assert.equal(action.asset?.byteSize, fixture.audio.byteSize)
}

function assertExternalCatalog(
  snapshot: NonNullable<SoundStateView['active']>['snapshot'],
  fixture: SoundFixture,
  external: ReturnType<typeof externalOf>,
): void {
  const catalog = snapshot.catalog.find((entry) => entry.catalogId === 'ext-act-0-1')
  assert.ok(catalog)
  assert.equal(catalog.source, external.source)
  assert.equal(catalog.license, 'CC-BY-4.0')
  assert.equal(catalog.author, external.author)
  assert.equal(catalog.assetId, fixture.audio.assetId)
  assert.equal(catalog.versionId, fixture.audio.versionId)
  assert.equal(snapshot.externalSounds.length, 1)
  assert.equal(snapshot.externalSounds[0]?.license, 'CC-BY-4.0')
  const cue = snapshot.cues.find((entry) => entry.actionId === 'act-0-1')
  assert.ok(cue)
  assert.equal(cue.builtin, false)
  assert.equal(cue.source, external.source)
  assert.equal(cue.license, 'CC-BY-4.0')
  assert.equal(cue.asset?.versionId, fixture.audio.versionId)
}

function assertExternalSnapshot(
  saved: SoundStateView,
  fixture: SoundFixture,
  external: ReturnType<typeof externalOf>,
): void {
  const snapshot = saved.active?.snapshot
  assert.ok(snapshot)
  assertExternalAction(snapshot, fixture, external)
  assertExternalCatalog(snapshot, fixture, external)
}

function assertExternalExport(exported: SoundExportView, external: ReturnType<typeof externalOf>): void {
  assert.equal(exported.result.verification.ok, true)
  assert.equal(exported.result.verification.checks.licensesApproved, true)
  const applied = exported.result.mix.cues.find((entry) => entry.actionId === 'act-0-1')
  assert.ok(applied)
  assert.equal(applied.builtin, false)
  assert.equal(applied.source, external.source)
  assert.equal(applied.license, 'CC-BY-4.0')
  assert.ok(applied.renderedSamples > 0)
  assert.ok((exported.result.mix.shots[0]?.foley.rmsDb ?? -100) > -100)
}

async function assertLicenseRejections(
  ctx: ReturnType<typeof soundContextOf>,
  fixture: SoundFixture,
): Promise<void> {
  const rejections = [
    { license: 'UNLICENSED', status: 403, code: 'SOUND_LICENSE_REJECTED' },
    { license: 'CC-BY-NC-4.0', status: 403, code: 'SOUND_LICENSE_REJECTED' },
  ]
  for (const rejection of rejections) {
    const response = await saveSoundRevision(ctx, fixture.target, {
      expectedRevision: 1,
      editorRevision: 0,
      profile: 'natural',
      externalSounds: [externalOf(fixture, { license: rejection.license })],
    })
    assertSoundError(response, rejection.status, rejection.code)
    assert.match(JSON.stringify(response.body), /未获授权|授权/u)
  }
  const emptySource = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [externalOf(fixture, { source: '   ' })],
  })
  assertSoundError(emptySource, 400, 'SOUND_INVALID_INPUT')
}

async function assertAssetRejections(
  ctx: ReturnType<typeof soundContextOf>,
  fixture: SoundFixture,
): Promise<void> {
  const videoAsset = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [
      externalOf(fixture, { assetId: fixture.videoAssetId, versionId: fixture.videoVersionId }),
    ],
  })
  assertSoundError(videoAsset, 422, 'SOUND_ASSET_UNSUPPORTED')
  const missingAsset = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [externalOf(fixture, { assetId: 'ast_missing', versionId: 'av_missing' })],
  })
  assertSoundError(missingAsset, 404, 'SOUND_ASSET_UNAVAILABLE')
  const missingVersion = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [externalOf(fixture, { versionId: 'av_missing' })],
  })
  assertSoundError(missingVersion, 404, 'SOUND_ASSET_VERSION_UNAVAILABLE')
  const unknownAction = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [externalOf(fixture, { actionId: 'act-9-9' })],
  })
  assertSoundError(unknownAction, 422, 'SOUND_ASSET_INVALID')
  const duplicate = await saveSoundRevision(ctx, fixture.target, {
    expectedRevision: 1,
    editorRevision: 0,
    profile: 'natural',
    externalSounds: [externalOf(fixture), externalOf(fixture)],
  })
  assertSoundError(duplicate, 422, 'SOUND_ASSET_INVALID')
}

async function assertUnchangedState(
  env: ApiHttpTestEnvironment,
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  requestsBefore: number,
  beforeExports: number,
): Promise<void> {
  assert.equal(env.platform.requests.length, requestsBefore)
  const after = soundStateOf(await requestSound(ctx, target.group, target.project.id, ''))
  assert.equal(after.currentRevision, 1)
  assert.equal(after.revisions.length, 1)
  assert.equal(after.exports.length, beforeExports)
  assert.equal(JSON.stringify(after).includes('UNLICENSED'), false)
  assert.equal(after.active?.snapshot.cues[0]?.license, 'CC-BY-4.0')
}

export async function runSoundRightsScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const ctx = soundContextOf(env)
  const fixture = await createSoundFixture(ctx, 'soundrights')
  const target = fixture.target
  const external = externalOf(fixture)
  const saved = soundStateOf(
    await saveSoundRevision(ctx, target, {
      expectedRevision: 0,
      editorRevision: 0,
      profile: 'natural',
      externalSounds: [external],
    }),
    201,
  )
  assert.equal(saved.currentRevision, 1)
  assertExternalSnapshot(saved, fixture, external)
  const exported = soundExportOf(await exportSoundRevision(ctx, target, 1))
  assertExternalExport(exported, external)
  const beforeState = soundStateOf(await requestSound(ctx, target.group, target.project.id, ''))
  const requestsBefore = env.platform.requests.length
  const beforeExports = beforeState.exports.length
  await assertLicenseRejections(ctx, fixture)
  await assertAssetRejections(ctx, fixture)
  await assertUnchangedState(env, ctx, target, requestsBefore, beforeExports)
  const replayExport = soundExportOf(await exportSoundRevision(ctx, target, 1))
  assert.equal(replayExport.outputSha256, exported.outputSha256)
  assert.equal(replayExport.result.verification.checks.licensesApproved, true)
}
