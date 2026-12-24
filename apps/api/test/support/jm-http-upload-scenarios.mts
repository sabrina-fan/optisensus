import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { sha256Hex } from './assets-http-flow.mts'
import {
  assertJmError,
  completeUpload,
  completedOf,
  createLibrary,
  fetchGrant,
  getLibrary,
  grantOf,
  issueLibraryGrant,
  jmLibraryPath,
  jmSend,
  libraryBody,
  libraryOf,
  putUploadParts,
  renewUpload,
  renameLibrary,
  startUpload,
  uploadOf,
  uploadMedia,
  personBytes,
  voiceBytes,
} from './jm-http-flow.mts'
import type { JmLibraryView, JmUploadView } from './jm-http-types.mts'

type UploadScenario = {
  ctx: PermissionContext
  group: SyntheticGroup
  libraryId: string
  platform: AssetsPlatformStub
}

function uploadCase(
  role: string,
  fileName: string,
  contentType: string,
  byteSize: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { role, fileName, contentType, byteSize, ...extra }
}

async function assertUploadBodyRules(state: UploadScenario): Promise<void> {
  const { ctx, group, libraryId } = state
  const cases: [Record<string, unknown>, number, string][] = [
    [uploadCase('avatar', 'a.mp4', 'video/mp4', 4), 400, 'JM_UPLOAD_ROLE_INVALID'],
    [uploadCase('person', 'voice.mp3', 'audio/mpeg', 4), 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [uploadCase('person', 'clip', 'video/mp4', 4), 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [uploadCase('person', '.mp4', 'video/mp4', 4), 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [uploadCase('voice', 'notes.txt', 'audio/mpeg', 4), 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [uploadCase('person', '../clip.mp4', 'video/mp4', 4), 400, 'INVALID_JM_INPUT'],
    [uploadCase('person', 'clip\u0001.mp4', 'video/mp4', 4), 400, 'INVALID_JM_INPUT'],
    [uploadCase('person', 'a.mp4', 'video', 4), 400, 'INVALID_JM_INPUT'],
    [uploadCase('person', 'a.mp4', 'video/mp4', 0), 400, 'INVALID_JM_INPUT'],
    [uploadCase('person', 'a.mp4', 'video/mp4', 1.5), 400, 'INVALID_JM_INPUT'],
    [uploadCase('person', 'a.mp4', 'video/mp4', 2 * 1024 * 1024 * 1024 + 1), 413, 'JM_UPLOAD_TOO_LARGE'],
    [uploadCase('person', 'a.mp4', 'video/mp4', 4, { workspaceId: 'ws-forged' }), 400, 'INVALID_JM_INPUT'],
  ]
  for (const [body, status, code] of cases) {
    assertJmError(await startUpload(ctx, group, libraryId, body), group, status, code)
  }
  const missing = await startUpload(ctx, group, 'jml_missing', uploadCase('person', 'a.mp4', 'video/mp4', 4))
  assertJmError(missing, group, 404, 'JM_LIBRARY_NOT_FOUND')
}

async function startPersonUpload(
  ctx: PermissionContext,
  group: SyntheticGroup,
  libraryId: string,
  bytes: Buffer,
): Promise<JmUploadView> {
  const started = await startUpload(ctx, group, libraryId, {
    role: 'person',
    fileName: 'My Person Clip.MP4',
    contentType: ' video/mp4 ',
    byteSize: bytes.length,
  })
  return uploadOf(started, 201)
}

function assertTicketShape(upload: JmUploadView, libraryId: string, bytes: Buffer): void {
  assert.match(upload.uploadId, /^upl_/u)
  assert.equal(upload.libraryId, libraryId)
  assert.equal(upload.role, 'person')
  assert.equal(upload.status, 'pending')
  assert.equal(upload.fileName, '人物参考.mp4')
  assert.equal(upload.contentType, 'video/mp4')
  assert.equal(upload.byteSize, bytes.length)
  assert.equal(upload.retentionClass, 'original')
  assert.equal(upload.partSizeBytes, 8)
  assert.equal(upload.partCount, Math.ceil(bytes.length / 8))
  assert.deepEqual(upload.uploadedParts, [])
  assert.ok(Date.parse(upload.expiresAt) > Date.now())
  assert.ok(Date.parse(upload.graceUntil) > Date.parse(upload.expiresAt))
  assert.equal(upload.uploadGrant?.method, 'PUT')
  assert.equal(typeof upload.uploadGrant?.url, 'string')
}

async function assertRenewAndPendingErrors(
  state: UploadScenario,
  upload: JmUploadView,
  person: Buffer,
): Promise<void> {
  const { ctx, group, libraryId } = state
  const renewedResponse = await renewUpload(ctx, group, libraryId, upload.uploadId)
  const renewed = uploadOf(renewedResponse, 200)
  assert.equal(renewed.uploadId, upload.uploadId)
  assert.equal(renewed.uploadGrant?.method, 'PUT')
  const grantPath = `${jmLibraryPath(group)}/${libraryId}/uploads/${upload.uploadId}/grant`
  assertJmError(await jmSend(ctx, group, 'POST', grantPath, { userId: 'u' }), group, 400, 'INVALID_JM_INPUT')
  await putUploadParts(renewed, person)
  const digest = sha256Hex(person)
  assertJmError(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: 'a'.repeat(64) }),
    group,
    422,
    'JM_UPLOAD_DIGEST_MISMATCH',
  )
  assertJmError(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: 'abc' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: digest, byteSize: person.length }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assert.equal((await renewUpload(ctx, group, libraryId, upload.uploadId)).status, 200)
}

async function assertPersonCompleteAndIdempotency(
  state: UploadScenario,
  upload: JmUploadView,
  person: Buffer,
): Promise<JmLibraryView> {
  const { ctx, group, libraryId } = state
  const digest = sha256Hex(person)
  const completed = completedOf(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: digest }),
    201,
  )
  assert.equal(completed.upload.uploadId, upload.uploadId)
  assert.equal(completed.upload.libraryId, libraryId)
  assert.equal(completed.upload.role, 'person')
  assert.equal(completed.upload.status, 'registered')
  assert.equal(completed.upload.fileName, '人物参考.mp4')
  assert.equal(completed.upload.contentType, 'video/mp4')
  assert.equal(completed.upload.byteSize, person.length)
  assert.equal(completed.library.assetRevision, 1)
  assert.equal(completed.library.ready, false)
  assert.equal(completed.library.media.person?.sha256, digest)
  assert.equal(completed.library.media.voice, null)
  const repeated = completedOf(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: digest }),
    200,
  )
  assert.equal(repeated.library.assetRevision, 1)
  assert.equal(repeated.upload.status, 'registered')
  assertJmError(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: 'b'.repeat(64) }),
    group,
    422,
    'JM_UPLOAD_DIGEST_MISMATCH',
  )
  assertJmError(
    await renewUpload(ctx, group, libraryId, upload.uploadId),
    group,
    409,
    'JM_UPLOAD_NOT_PENDING',
  )
  assertJmError(
    await completeUpload(ctx, group, libraryId, 'upl_missing', { sha256: digest }),
    group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
  return completed.library
}

async function assertVoiceUploadAndReplacement(state: UploadScenario, library: JmLibraryView): Promise<void> {
  const { ctx, group, libraryId, platform } = state
  const voiceGrant = await issueLibraryGrant(ctx, group, libraryId, 'voice')
  assertJmError(voiceGrant, group, 404, 'JM_MEDIA_NOT_FOUND')
  const personGrant = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'person'))
  const personVersionId = personGrant.versionId
  const voice1 = voiceBytes(1)
  const uploaded = await uploadMedia(ctx, group, libraryId, {
    role: 'voice',
    fileName: '音色.WAV',
    contentType: 'audio/wav',
    bytes: voice1,
  })
  assert.equal(uploaded.ticket.fileName, '音色参考.wav')
  assert.equal(uploaded.record.status, 'registered')
  assert.equal(uploaded.library.assetRevision, library.assetRevision + 1)
  assert.equal(uploaded.library.ready, true)
  assert.equal(uploaded.library.media.voice?.sha256, sha256Hex(voice1))
  const grant1 = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice', { purpose: 'preview' }))
  assert.equal(grant1.purpose, 'preview')
  const fetched = await fetchGrant(grant1)
  assert.equal(fetched.status, 200)
  assert.deepEqual(fetched.bytes, voice1)
  const ranged = await fetchGrant(grant1, 'bytes=0-7')
  assert.equal(ranged.status, 206)
  assert.deepEqual(ranged.bytes, voice1.subarray(0, 8))
  const transfer = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice', { purpose: 'transfer' }))
  assert.equal(transfer.purpose, 'transfer')
  assert.deepEqual((await fetchGrant(transfer)).bytes, voice1)
  const voiceHolder = `jm-library:${libraryId}:voice`
  const personHolder = `jm-library:${libraryId}:person`
  assert.equal(platform.isHeld(grant1.versionId, voiceHolder), true)
  assert.equal(platform.isHeld(personVersionId, personHolder), true)

  const voice2 = voiceBytes(2, 28)
  const replaced = await uploadMedia(ctx, group, libraryId, {
    role: 'voice',
    fileName: '新音色.flac',
    contentType: 'audio/flac',
    bytes: voice2,
  })
  assert.equal(replaced.library.assetRevision, uploaded.library.assetRevision + 1)
  assert.equal(replaced.library.media.voice?.fileName, '音色参考.flac')
  assert.equal(replaced.library.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(replaced.library.media.person?.sha256, sha256Hex(personBytes(1)))
  const grant2 = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice'))
  assert.notEqual(grant2.versionId, grant1.versionId)
  assert.deepEqual((await fetchGrant(grant2)).bytes, voice2)
  assert.equal(platform.isHeld(grant1.versionId, voiceHolder), false)
  assert.equal(platform.isHeld(grant2.versionId, voiceHolder), true)
  assert.equal(platform.version(grant2.versionId)?.activeHolds.includes(voiceHolder), true)
  assert.equal(platform.version(grant1.versionId)?.activeHolds.includes(voiceHolder), false)
}

export async function runUploadRulesScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-upload-rules', 'jm')
  const library = await createLibrary(ctx, group, libraryBody())
  const state: UploadScenario = { ctx, group, libraryId: library.id, platform }
  await assertUploadBodyRules(state)
  const person = personBytes(1)
  const upload = await startPersonUpload(ctx, group, library.id, person)
  assertTicketShape(upload, library.id, person)
  await assertRenewAndPendingErrors(state, upload, person)
  const completedLibrary = await assertPersonCompleteAndIdempotency(state, upload, person)
  await assertVoiceUploadAndReplacement(state, completedLibrary)
  assertJmError(await issueLibraryGrant(ctx, group, library.id, 'avatar'), group, 400, 'INVALID_JM_INPUT')
  assertJmError(
    await issueLibraryGrant(ctx, group, library.id, 'person', { purpose: 'download' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await issueLibraryGrant(ctx, group, library.id, 'person', { purpose: 'preview', userId: 'u' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
}

async function startVoiceUpload(
  state: UploadScenario,
  bytes: Buffer,
  fileName: string,
  contentType: string,
): Promise<JmUploadView> {
  const started = await startUpload(state.ctx, state.group, state.libraryId, {
    role: 'voice',
    fileName,
    contentType,
    byteSize: bytes.length,
  })
  return uploadOf(started, 201)
}

async function assertCompleteFailureRecovers(state: UploadScenario): Promise<void> {
  const { ctx, group, libraryId, platform } = state
  const person = personBytes(2)
  const upload = await startPersonUpload(ctx, group, libraryId, person)
  await putUploadParts(upload, person)
  platform.failNext('complete')
  assertJmError(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: sha256Hex(person) }),
    group,
    503,
    'PLATFORM_UNAVAILABLE',
  )
  const recovered = completedOf(
    await completeUpload(ctx, group, libraryId, upload.uploadId, { sha256: sha256Hex(person) }),
    201,
  )
  assert.equal(recovered.library.assetRevision, 1)
  assert.equal(recovered.library.media.person?.sha256, sha256Hex(person))
}

async function assertHoldFailureRecovers(state: UploadScenario): Promise<void> {
  const { ctx, group, libraryId, platform } = state
  const voice = voiceBytes(3)
  const startedVoice = await startVoiceUpload(state, voice, 'v.mp3', 'audio/mpeg')
  await putUploadParts(startedVoice, voice)
  platform.failNext('hold')
  assertJmError(
    await completeUpload(ctx, group, libraryId, startedVoice.uploadId, { sha256: sha256Hex(voice) }),
    group,
    503,
    'PLATFORM_UNAVAILABLE',
  )
  const afterFailure = libraryOf(await getLibrary(ctx, group, libraryId))
  assert.equal(afterFailure.assetRevision, 1)
  assert.equal(afterFailure.ready, false)
  assert.equal(afterFailure.media.voice, null)
  assert.equal((await renewUpload(ctx, group, libraryId, startedVoice.uploadId)).status, 409)
  const voiceHolder = `jm-library:${libraryId}:voice`
  assert.ok(
    platform.holdEvents.some(
      (event) => event.holderId === voiceHolder && event.action === 'acquire' && event.outcome === 'fault',
    ),
  )
  const recovered = completedOf(
    await completeUpload(ctx, group, libraryId, startedVoice.uploadId, { sha256: sha256Hex(voice) }),
    201,
  )
  assert.equal(recovered.library.assetRevision, 2)
  assert.equal(recovered.library.ready, true)
  assert.equal(recovered.library.media.voice?.sha256, sha256Hex(voice))
}

async function assertReleaseFailureDrains(state: UploadScenario): Promise<void> {
  const { ctx, group, libraryId, platform } = state
  const oldVersionId = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice')).versionId
  const voiceHolder = `jm-library:${libraryId}:voice`
  const voice2 = voiceBytes(4, 30)
  const ticket = await startVoiceUpload(state, voice2, 'v2.ogg', 'audio/ogg')
  await putUploadParts(ticket, voice2)
  platform.failNext('release')
  const replaced = completedOf(
    await completeUpload(ctx, group, libraryId, ticket.uploadId, { sha256: sha256Hex(voice2) }),
    201,
  )
  assert.equal(replaced.library.assetRevision, 3)
  assert.equal(replaced.library.media.voice?.sha256, sha256Hex(voice2))
  assert.equal(platform.isHeld(oldVersionId, voiceHolder), true)
  assert.ok(hasReleaseEvent(platform, oldVersionId, voiceHolder, 'fault'))
  const newVersionId = grantOf(await issueLibraryGrant(ctx, group, libraryId, 'voice')).versionId
  assert.equal(platform.isHeld(newVersionId, voiceHolder), true)
  const renamed = libraryOf(await renameLibrary(ctx, group, libraryId, { name: '触发释放重试' }))
  assert.equal(renamed.name, '触发释放重试')
  assert.equal(platform.isHeld(oldVersionId, voiceHolder), false)
  assert.ok(hasReleaseEvent(platform, oldVersionId, voiceHolder, 'released'))
}

function hasReleaseEvent(
  platform: AssetsPlatformStub,
  versionId: string,
  holderId: string,
  outcome: string,
): boolean {
  return platform.holdEvents.some(
    (event) =>
      event.action === 'release' &&
      event.versionId === versionId &&
      event.holderId === holderId &&
      event.outcome === outcome,
  )
}

export async function runUploadFailureScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-upload-failure', 'jm')
  const library = await createLibrary(ctx, group, libraryBody())
  const state: UploadScenario = { ctx, group, libraryId: library.id, platform }
  await assertCompleteFailureRecovers(state)
  await assertHoldFailureRecovers(state)
  await assertReleaseFailureDrains(state)
}
