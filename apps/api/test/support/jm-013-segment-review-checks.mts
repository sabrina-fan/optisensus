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
  gateSegment,
  readSegmentState,
  resetReviewScenarios,
  reviewSegment,
  setReviewScenarios,
  setupSegmentBase,
  uploadSegment,
  wavBytes,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { checkOf, reasonsOf, reviewedOf, segmentOf } from './jm-013-segment-review-core.mts'

function assertPitchClose(
  check: Record<string, unknown>,
  key: 'median_pitch_hz' | 'reference_pitch_hz',
  expected: number,
): void {
  const value = check[key]
  assert.equal(typeof value, 'number')
  assert.ok(Math.abs((value as number) - expected) <= 8)
}

async function assertFailedSpeechScenario(base: SegmentBase, simulator: Mp005Simulator): Promise<string> {
  setReviewScenarios(simulator, LINE, {
    durationMs: 2400,
    speechFailure: { status: 503, code: 'SPEECH_UNAVAILABLE' },
  })
  const failed = reviewedOf(await reviewSegment(base, 0), 'review')
  const failureCheck = checkOf(failed.review)
  assert.match(String((failureCheck.reasons as string[])[0]), /^本地口播检查未完成，请试听确认：/u)
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  return failed.review.versionId
}

async function assertSilenceRejected(
  base: SegmentBase,
  simulator: Mp005Simulator,
  scenario: {
    evidenceSilence?: { noiseDb: number; minDurationMs: number }
    echoSilence?: { noiseDb: number; minDurationMs: number }
  },
): Promise<void> {
  setReviewScenarios(simulator, LINE, {
    durationMs: 2400,
    silenceIntervals: [],
    ...scenario,
  })
  const mismatch = reviewedOf(await reviewSegment(base, 0), 'review')
  const reasons = reasonsOf(checkOf(mismatch.review))
  assert.ok(reasons.some((reason) => reason.includes('本地口播检查未完成') && reason.includes('静音阈值')))
}

async function assertThresholdScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const cy = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-cy-threshold', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(cy, 0, wavBytes(180, 2.4))
  await assertSilenceRejected(cy, simulator, {
    evidenceSilence: { noiseDb: -45, minDurationMs: 620 },
  })
  await assertSilenceRejected(cy, simulator, {
    echoSilence: { noiseDb: -45, minDurationMs: 620 },
  })
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const passed = reviewedOf(await reviewSegment(cy, 0), 'passed')
  assert.equal(passed.review.status, 'passed')
  assert.equal((await gateSegment(cy)).status, 200)
}

async function assertSilentClipScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const silent = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-silent-clip', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(silent, 0, wavBytes(0, 2.4))
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const silentReview = reviewedOf(await reviewSegment(silent, 0), 'passed')
  const check = checkOf(silentReview.review)
  assert.equal(check.median_pitch_hz, null)
  assert.equal(Object.hasOwn(check, 'voice_notice'), false)
}

export async function runReviewFailureAndThresholdScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-failure', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  const versionId = await assertFailedSpeechScenario(base, simulator)
  resetReviewScenarios(simulator)
  const confirmed = await confirmSegment(base, 0, versionId)
  assert.equal(segmentOf(confirmed).state, 'confirmed')
  assert.equal((await gateSegment(base)).status, 200)
  await assertThresholdScenario(ctx, platform, simulator)
  await assertSilentClipScenario(ctx, platform, simulator)
  resetReviewScenarios(simulator)
}

async function passedCheckOf(
  base: SegmentBase,
  index: number,
  body: unknown = REVIEW_BODY,
): Promise<Record<string, unknown>> {
  const reviewed = reviewedOf(await reviewSegment(base, index, body), 'passed')
  return checkOf(reviewed.review)
}

async function assertPitchReferenceAndLow(base: SegmentBase, simulator: Mp005Simulator): Promise<void> {
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const firstCheck = await passedCheckOf(base, 0)
  assertPitchClose(firstCheck, 'median_pitch_hz', 180)
  assertPitchClose(firstCheck, 'reference_pitch_hz', 180)
  assert.equal(firstCheck.voice_notice, '')
  await uploadSegment(base, 1, wavBytes(125, 2.4))
  const lowCheck = await passedCheckOf(base, 1)
  assertPitchClose(lowCheck, 'median_pitch_hz', 125)
  assertPitchClose(lowCheck, 'reference_pitch_hz', 180)
  assert.equal(lowCheck.voice_notice, '本段常用音区较参考音频明显偏低，建议对比试听音色。')
  const lowTask = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(lowTask.spent, 0)
}

async function assertPitchHighAndHistory(base: SegmentBase): Promise<void> {
  await uploadSegment(base, 1, wavBytes(240, 2.4))
  const highCheck = await passedCheckOf(base, 1, REVIEW_BODY)
  assertPitchClose(highCheck, 'median_pitch_hz', 240)
  assert.equal(highCheck.voice_notice, '本段常用音区较参考音频明显偏高，建议对比试听音色。')
  const state = await readSegmentState(base)
  const segment = segmentOf(state, 1)
  assert.equal(segment.versions.length, 2)
  const firstVersion = segment.versions[0]
  assert.ok(firstVersion)
  const firstReview = firstVersion.reviews[0]
  assert.ok(firstReview)
  assert.ok(firstReview.check)
  assert.equal(String((firstReview.check as Record<string, unknown>).voice_notice).includes('偏低'), true)
}

async function assertPitchNearMatches(base: SegmentBase): Promise<void> {
  await uploadSegment(base, 1, wavBytes(180, 2.4))
  const equal = await passedCheckOf(base, 1)
  assert.equal(equal.voice_notice, '')
  await uploadSegment(base, 1, wavBytes(210, 2.4))
  const close = await passedCheckOf(base, 1)
  assert.equal(close.voice_notice, '')
}

async function assertBrokenVoiceFallback(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const brokenVoice = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-broken-voice', {
    segments: [{ text: LINE }],
    voiceBytes: Buffer.from('not-a-decodable-voice', 'utf8'),
  })
  await uploadSegment(brokenVoice, 0, wavBytes(180, 2.4))
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const fallback = reviewedOf(await reviewSegment(brokenVoice, 0), 'passed')
  const check = checkOf(fallback.review)
  assert.equal(check.voice_notice, '本次未能测量参考音区，可播放片段与音色对比。')
  assert.equal(Object.hasOwn(check, 'reference_pitch_hz'), false)
}

async function assertNoVoiceScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const noVoice = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-no-voice', {
    segments: [{ text: LINE }],
  })
  await uploadSegment(noVoice, 0, wavBytes(125, 2.4))
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const plain = reviewedOf(await reviewSegment(noVoice, 0), 'passed')
  const check = checkOf(plain.review)
  assertPitchClose(check, 'median_pitch_hz', 125)
  assert.equal(Object.hasOwn(check, 'voice_notice'), false)
}

export async function runPitchScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-pitch', {
    segments: [{ text: LINE }, { text: LINE }],
    voiceHz: 180,
  })
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  await assertPitchReferenceAndLow(base, simulator)
  await assertPitchHighAndHistory(base)
  await assertPitchNearMatches(base)
  await assertBrokenVoiceFallback(ctx, platform, simulator)
  await assertNoVoiceScenario(ctx, platform, simulator)
  resetReviewScenarios(simulator)
}
