import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
import {
  LINE,
  REVIEW_BODY,
  assertJmError,
  confirmSegment,
  ctxRequest,
  fetchGrant,
  gateSegment,
  issueSegmentGrant,
  putSegmentParts,
  readSegmentState,
  resetReviewScenarios,
  restoreSegment,
  reviewSegment,
  segmentPath,
  setReviewScenarios,
  setupSegmentBase,
  sha256Hex,
  startSegmentUpload,
  uploadSegment,
  wavBytes,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { reviewedOf, segmentOf, uploadStateOf } from './jm-013-segment-review-core.mts'

function completePath(base: SegmentBase, index: number, uploadId: string): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/${index}/uploads/${uploadId}/complete`
}

function renewPath(base: SegmentBase, index: number, uploadId: string): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/${index}/uploads/${uploadId}/grant`
}

function grantsPath(base: SegmentBase, index: number): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/${index}/read-grants`
}

function confirmPath(base: SegmentBase, index: number): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/${index}/confirm`
}

type ConfirmedHistoryBase = {
  base: SegmentBase
  firstBytes: Buffer
  originalVersionId: string
  originalConfirmedAt: string
  seg1VersionId: string
}

async function confirmedHistoryBase(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<ConfirmedHistoryBase> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-history', {
    segments: [{ text: LINE }, { text: LINE }],
    voiceHz: 180,
  })
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const firstBytes = wavBytes(180, 2.4)
  const firstUpload = await uploadSegment(base, 0, firstBytes, { fileName: '原片段.mp4' })
  assert.equal(segmentOf(uploadStateOf(firstUpload)).versionNumber, 1)
  const reviewed0 = reviewedOf(await reviewSegment(base, 0), 'passed')
  await uploadSegment(base, 1, firstBytes, { fileName: '第二段.mp4' })
  const reviewed1 = reviewedOf(await reviewSegment(base, 1), 'passed')
  const confirmed0 = await confirmSegment(base, 0, reviewed0.review.versionId)
  const confirmed1 = await confirmSegment(base, 1, reviewed1.review.versionId)
  assert.equal(confirmed1.ready, true)
  assert.equal(confirmed1.taskStatus, 'complete')
  const segment0 = segmentOf(confirmed0)
  const originalVersionId = segment0.activeVersionId
  assert.ok(originalVersionId)
  assert.ok(segment0.confirmation)
  const originalConfirmedAt = segment0.confirmation.confirmedAt
  const seg1VersionId = segmentOf(confirmed0, 1).activeVersionId
  assert.ok(seg1VersionId)
  return { base, firstBytes, originalVersionId, originalConfirmedAt, seg1VersionId }
}

async function assertCorruptReplacement(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  versionId: string,
  confirmedAt: string,
): Promise<void> {
  const corruptBytes = Buffer.from('synthetic-corrupt-fragment-not-video', 'utf8')
  const corruptUpload = await startSegmentUpload(base, 0, corruptBytes)
  await putSegmentParts(base, corruptUpload, corruptBytes)
  const holdsBefore = platform.holdEvents.length
  const corruptResponse = await ctxRequest(base, 'POST', completePath(base, 0, corruptUpload.uploadId), {
    sha256: sha256Hex(corruptBytes),
  })
  assertJmError(corruptResponse, base.group, 400, 'JM_SEGMENT_MEDIA_INVALID')
  assert.equal(platform.holdEvents.length, holdsBefore)
  const afterCorrupt = await readSegmentState(base)
  const segment = segmentOf(afterCorrupt)
  assert.equal(segment.activeVersionId, versionId)
  assert.equal(segment.versionNumber, 1)
  assert.equal(segment.versions.length, 1)
  assert.equal(segment.state, 'confirmed')
  assert.ok(segment.confirmation)
  assert.equal(segment.confirmation.confirmedAt, confirmedAt)
  assert.equal(afterCorrupt.ready, true)
}

async function assertDigestAndRenewBoundaries(base: SegmentBase, firstBytes: Buffer): Promise<void> {
  const digestUpload = await startSegmentUpload(base, 0, firstBytes)
  await putSegmentParts(base, digestUpload, firstBytes)
  assertJmError(
    await ctxRequest(base, 'POST', completePath(base, 0, digestUpload.uploadId), {
      sha256: '0'.repeat(64),
    }),
    base.group,
    422,
    'JM_UPLOAD_DIGEST_MISMATCH',
  )
  assertJmError(
    await ctxRequest(base, 'POST', completePath(base, 0, digestUpload.uploadId), {
      sha256: sha256Hex(firstBytes),
      role: 'person',
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', renewPath(base, 0, digestUpload.uploadId), { extra: true }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  const renewOk = await ctxRequest(base, 'POST', renewPath(base, 0, digestUpload.uploadId), {})
  assert.equal(renewOk.status, 200, renewOk.text)
  assertJmError(
    await ctxRequest(base, 'POST', completePath(base, 1, digestUpload.uploadId), {
      sha256: sha256Hex(firstBytes),
    }),
    base.group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
}

async function assertMirroredReplacementFile(base: SegmentBase): Promise<void> {
  const mirrored = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  const segment = mirrored.segments[0] as Record<string, unknown>
  assert.equal(segment.file, '替换片段.mp4')
  assert.equal(Object.hasOwn(segment, 'speech_check'), false)
}

async function replaceSegmentAndVerify(
  base: SegmentBase,
  originalVersionId: string,
  originalConfirmedAt: string,
  seg1VersionId: string,
): Promise<{ replacementVersionId: string; replacementBytes: Buffer }> {
  const replacementBytes = wavBytes(240, 2.4)
  const replacement = await uploadSegment(base, 0, replacementBytes, { fileName: '替换片段.mp4' })
  const state = uploadStateOf(replacement)
  const segment = segmentOf(state)
  assert.equal(segment.versionNumber, 2)
  const replacementVersionId = segment.activeVersionId
  assert.ok(replacementVersionId)
  assert.notEqual(replacementVersionId, originalVersionId)
  assert.equal(segment.state, 'unreviewed')
  assert.equal(segment.confirmation, null)
  assert.equal(segment.versions.length, 2)
  const oldVersion = segment.versions.find((version) => version.versionId === originalVersionId)
  assert.ok(oldVersion)
  assert.equal(oldVersion.isActive, false)
  assert.ok(oldVersion.confirmation)
  assert.equal(oldVersion.confirmation.confirmedAt, originalConfirmedAt)
  assert.equal(oldVersion.reviews.length, 1)
  const seg1 = segmentOf(state, 1)
  assert.equal(seg1.state, 'confirmed')
  assert.ok(seg1.confirmation)
  assert.equal(seg1.confirmation.versionId, seg1VersionId)
  assert.equal(state.ready, false)
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assertJmError(
    await ctxRequest(base, 'POST', confirmPath(base, 0), {
      confirmed: true,
      versionId: replacementVersionId,
    }),
    base.group,
    409,
    'JM_SEGMENT_REVIEW_REQUIRED',
  )
  await assertMirroredReplacementFile(base)
  const reviewedReplacement = reviewedOf(await reviewSegment(base, 0, REVIEW_BODY), 'passed')
  assert.ok(reviewedReplacement.review.check)
  const check = reviewedReplacement.review.check as Record<string, unknown>
  assert.ok(Math.abs((check.median_pitch_hz as number) - 240) <= 8)
  assert.equal(check.voice_notice, '本段常用音区较参考音频明显偏高，建议对比试听音色。')
  assert.equal(check.status, 'passed')
  assert.equal((await gateSegment(base)).status, 200)
  return { replacementVersionId, replacementBytes }
}

async function assertMirroredOldFile(base: SegmentBase): Promise<void> {
  const mirrored = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  const segment = mirrored.segments[0] as Record<string, unknown>
  assert.equal(segment.file, '原片段.mp4')
  const speechCheck = segment.speech_check as Record<string, unknown> | undefined
  assert.ok(speechCheck)
  assert.equal(speechCheck.status, 'confirmed')
}

async function assertRestoredOldVersion(
  base: SegmentBase,
  originalVersionId: string,
  originalConfirmedAt: string,
  replacementVersionId: string,
): Promise<void> {
  const restoredOld = await restoreSegment(base, 0, originalVersionId)
  const segment = segmentOf(restoredOld)
  assert.equal(segment.activeVersionId, originalVersionId)
  assert.equal(segment.versionNumber, 1)
  assert.equal(segment.state, 'confirmed')
  assert.ok(segment.confirmation)
  assert.equal(segment.confirmation.confirmedAt, originalConfirmedAt)
  assert.equal(segment.versions.length, 2)
  const inactiveReplacement = segment.versions.find((version) => version.versionId === replacementVersionId)
  assert.ok(inactiveReplacement)
  assert.equal(inactiveReplacement.isActive, false)
  assert.equal(inactiveReplacement.reviews.length, 1)
  assert.equal(inactiveReplacement.confirmation, null)
  await assertMirroredOldFile(base)
  assert.equal((await gateSegment(base)).status, 200)
}

async function assertRestoredReplacementAndSeg1(
  base: SegmentBase,
  replacementVersionId: string,
  seg1VersionId: string,
): Promise<void> {
  const restoredNew = await restoreSegment(base, 0, replacementVersionId)
  const restoredSegment = segmentOf(restoredNew)
  assert.equal(restoredSegment.activeVersionId, replacementVersionId)
  assert.equal(restoredSegment.state, 'passed')
  assert.equal(restoredSegment.confirmation, null)
  assert.equal((await gateSegment(base)).status, 200)
  const rebound = await confirmSegment(base, 0, replacementVersionId)
  const reboundSegment = segmentOf(rebound)
  assert.equal(reboundSegment.state, 'confirmed')
  assert.ok(reboundSegment.confirmation)
  assert.equal(reboundSegment.confirmation.versionId, replacementVersionId)
  const seg1Replacement = await uploadSegment(base, 1, wavBytes(200, 2.4), {
    fileName: '第二段替换.mp4',
  })
  const state = uploadStateOf(seg1Replacement)
  const seg0 = segmentOf(state)
  assert.equal(seg0.state, 'confirmed')
  assert.ok(seg0.confirmation)
  assert.equal(seg0.confirmation.versionId, replacementVersionId)
  const seg1 = segmentOf(state, 1)
  assert.equal(seg1.state, 'unreviewed')
  assert.equal(state.ready, false)
  const seg1Restored = await restoreSegment(base, 1, seg1VersionId)
  const restored1 = segmentOf(seg1Restored, 1)
  assert.equal(restored1.state, 'confirmed')
  assert.ok(restored1.confirmation)
  assert.equal(restored1.confirmation.versionId, seg1VersionId)
  assert.equal(seg1Restored.ready, true)
}

async function assertGrantBounds(
  base: SegmentBase,
  firstBytes: Buffer,
  replacementBytes: Buffer,
  originalVersionId: string,
): Promise<void> {
  const activeGrant = await issueSegmentGrant(base, 0, { purpose: 'preview' })
  assert.equal(activeGrant.purpose, 'preview')
  assert.equal(activeGrant.method, 'GET')
  assert.deepEqual((await fetchGrant(activeGrant)).bytes, replacementBytes)
  const oldGrant = await issueSegmentGrant(base, 0)
  const oldBytes = await fetchGrant(
    await issueSegmentGrant(base, 0, { purpose: 'preview', versionId: originalVersionId }),
  )
  assert.equal((await fetchGrant(activeGrant)).status, 200)
  assert.deepEqual(oldBytes.bytes, firstBytes)
  assert.ok(oldGrant.versionId.length > 0)
}

async function assertInvalidGrantBodies(base: SegmentBase, seg1VersionId: string): Promise<void> {
  const path = grantsPath(base, 0)
  assertJmError(
    await ctxRequest(base, 'POST', path, { purpose: 'download' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', path, { purpose: 'preview', userId: 'u-forged' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', path, { purpose: 'preview', versionId: seg1VersionId }),
    base.group,
    404,
    'JM_SEGMENT_VERSION_NOT_FOUND',
  )
}

export async function runVersionHistoryScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const history = await confirmedHistoryBase(ctx, platform, simulator)
  const { base, firstBytes, originalVersionId, originalConfirmedAt, seg1VersionId } = history
  await assertCorruptReplacement(base, platform, originalVersionId, originalConfirmedAt)
  await assertDigestAndRenewBoundaries(base, firstBytes)
  const { replacementVersionId, replacementBytes } = await replaceSegmentAndVerify(
    base,
    originalVersionId,
    originalConfirmedAt,
    seg1VersionId,
  )
  await assertRestoredOldVersion(base, originalVersionId, originalConfirmedAt, replacementVersionId)
  await assertRestoredReplacementAndSeg1(base, replacementVersionId, seg1VersionId)
  await assertGrantBounds(base, firstBytes, replacementBytes, originalVersionId)
  await assertInvalidGrantBodies(base, seg1VersionId)
  resetReviewScenarios(simulator)
}

export async function runStaleConfirmationScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-confirm-race', {
    segments: [{ text: LINE }],
  })
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  const first = reviewedOf(await reviewSegment(base, 0), 'passed').review.versionId
  await uploadSegment(base, 0, wavBytes(220, 2.4))
  const second = reviewedOf(await reviewSegment(base, 0), 'passed').review.versionId
  assert.notEqual(first, second)
  const before = await readSegmentState(base)
  const task = () => getTask(ctx, base.group, base.project.id, base.task.id).then((r) => taskOf(r, 200))
  const version = (await task()).version
  const submit = (body: unknown) => ctxRequest(base, 'POST', confirmPath(base, 0), body)
  assertJmError(await submit({ confirmed: true }), base.group, 400, 'JM_REVIEW_CONFIRM_REQUIRED')
  assertJmError(await submit({ confirmed: true, versionId: first }), base.group, 409, 'JM_TASK_CONFLICT')
  assert.deepEqual(await readSegmentState(base), before)
  assert.equal((await task()).version, version)
  const accepted = await submit({ confirmed: true, versionId: second })
  assert.equal(accepted.status, 200)
  const after = segmentOf(await readSegmentState(base))
  assert.equal(after.confirmation?.versionId, second)
  assert.equal(after.versions.find((item) => item.versionId === first)?.confirmation, null)
}
