import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertArtifact,
  assertLatestSettled,
  assertNormalizedGenerationParameters,
  assertSubmitBlocked,
  narrationBase,
  replaceCurrent,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import { readSegmentState, restoreSegment } from './jm-013-segment-review-fixtures.mts'
import {
  attemptOfAttempt,
  currentTask,
  extractGeneratedTail,
  GENERATION_ASYNC_PROFILE,
  generationResponseOf,
  invocationSubmitBodies,
  NARRATION_SEGMENTS,
  overridePrompt,
  RATE_480,
  readBudget,
  readTailFrame,
  refreshGeneration,
  replaceGeneration,
  reviewAndConfirmGenerated,
  segmentBaseOf,
  seedGeneratedArtifact,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
  type TailFrameView,
} from './jm-010-generation-fixtures.mts'

async function generateAndConfirmInitialSegments(
  base: GenerationBase,
): Promise<{ seg1: GenerationAttemptView; seg2: GenerationAttemptView; originalTail: TailFrameView }> {
  const seg1 = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-replace-seg1'))
  assert.equal(seg1.status, 'succeeded')
  assertNormalizedGenerationParameters(seg1.parameters, false)
  seedGeneratedArtifact(base, seg1)
  await reviewAndConfirmGenerated(base, 0, NARRATION_SEGMENTS[0]!.text)
  const originalTail = await extractGeneratedTail(base, seg1.artifact!.platformVersionId)
  assert.equal(originalTail.cache_ready, true)
  assert.ok(originalTail.cache)
  const seg2 = attemptOfAttempt(await submitCurrent(base, 2, 'jmg-replace-seg2'))
  assert.equal(seg2.status, 'succeeded')
  assert.equal(seg2.resolution, '480p')
  assertNormalizedGenerationParameters(seg2.parameters, true)
  seedGeneratedArtifact(base, seg2)
  await reviewAndConfirmGenerated(base, 1, NARRATION_SEGMENTS[1]!.text)
  assert.equal((await readSegmentState(segmentBaseOf(base))).segments[1]!.state, 'confirmed')
  return { seg1, seg2, originalTail }
}

async function replaceAndAssertSecondSegment(
  base: GenerationBase,
  seg2: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  await overridePrompt(base, 2, '合成替换第二段提示词')
  const replaceSeg2 = attemptOfAttempt(await replaceCurrent(base, 2, 'jmg-replace-two'))
  assert.equal(replaceSeg2.mode, 'replace')
  assert.equal(replaceSeg2.status, 'succeeded')
  assert.equal(replaceSeg2.prompt, '合成替换第二段提示词')
  assert.equal(replaceSeg2.resolution, '480p')
  assertNormalizedGenerationParameters(replaceSeg2.parameters, true)
  assert.notEqual(replaceSeg2.versionId, seg2.versionId)
  assert.equal(replaceSeg2.versionNumber, 2)
  assertArtifact(replaceSeg2, { width: 496, height: 864 })
  const stateAfterSeg2Replace = await readSegmentState(segmentBaseOf(base))
  const seg2Versions = stateAfterSeg2Replace.segments[1]!.versions
  assert.equal(seg2Versions.length, 2)
  assert.equal(stateAfterSeg2Replace.segments[1]!.activeVersionId, replaceSeg2.versionId)
  const oldSeg2 = seg2Versions.find((version) => version.versionId === seg2.versionId)
  const newSeg2 = seg2Versions.find((version) => version.versionId === replaceSeg2.versionId)
  assert.ok(oldSeg2 && newSeg2)
  assert.equal(oldSeg2.isActive, false)
  assert.ok(oldSeg2.confirmation, '旧版本确认记录应保留')
  assert.equal(newSeg2.isActive, true)
  const seg2Requests = requestsOf(await readBudget(base), 2)
  assert.equal(seg2Requests.length, 2)
  assert.ok(seg2Requests.every((request) => request.status === 'settled'))
  assert.equal((await readBudget(base)).reconciliation.balanced, true)
  return replaceSeg2
}

async function replaceAndAssertFirstSegment(
  base: GenerationBase,
  seg1: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  const submitsBeforeSeg1Replace = submitOperations(base)
  await overridePrompt(base, 1, '合成替换首段提示词')
  const replaceSeg1 = attemptOfAttempt(await replaceCurrent(base, 1, 'jmg-replace-one'))
  assert.equal(replaceSeg1.mode, 'replace')
  assert.equal(replaceSeg1.status, 'succeeded')
  assert.equal(replaceSeg1.resolution, '720p')
  assertNormalizedGenerationParameters(replaceSeg1.parameters, false)
  assert.equal(replaceSeg1.prompt, '合成替换首段提示词')
  assert.notEqual(replaceSeg1.versionId, seg1.versionId)
  assert.equal(replaceSeg1.versionNumber, 2)
  assert.notEqual(replaceSeg1.artifact!.platformVersionId, seg1.artifact!.platformVersionId)
  assert.notEqual(replaceSeg1.artifact!.digest, seg1.artifact!.digest)
  assertArtifact(replaceSeg1, { width: 720, height: 1280 })
  assert.equal(submitOperations(base), submitsBeforeSeg1Replace + 1)
  return replaceSeg1
}

async function assertFirstVersionAndTailInvalidated(
  base: GenerationBase,
  seg1: GenerationAttemptView,
  replaceSeg1: GenerationAttemptView,
): Promise<void> {
  const seg1State = await readSegmentState(segmentBaseOf(base))
  const seg1Versions = seg1State.segments[0]!.versions
  assert.equal(seg1Versions.length, 2)
  assert.equal(seg1State.segments[0]!.activeVersionId, replaceSeg1.versionId)
  const oldSeg1 = seg1Versions.find((version) => version.versionId === seg1.versionId)
  assert.ok(oldSeg1)
  assert.equal(oldSeg1.isActive, false)
  const invalidatedTail = await readTailFrame(base)
  assert.equal(invalidatedTail.cache_ready, false)
  assert.equal(invalidatedTail.cache, null)
  assert.ok(invalidatedTail.invalidated_at)
  assert.ok(invalidatedTail.invalidation_reason)
  assert.ok(invalidatedTail.source)
  assert.equal(invalidatedTail.source.sha256, replaceSeg1.artifact!.digest)
  assert.equal(invalidatedTail.source.width, 720)
  assert.equal(invalidatedTail.source.height, 1280)
  assert.ok(invalidatedTail.history.some((entry) => entry.event === 'source_replaced'))
  assert.ok(invalidatedTail.history.some((entry) => entry.event === 'cache_invalidated'))
}

async function assertReconfirmAndNewTail(
  base: GenerationBase,
  replaceSeg1: GenerationAttemptView,
  originalTail: TailFrameView,
  submitsBeforeSeg3: number,
): Promise<NonNullable<TailFrameView['cache']>> {
  await assertSubmitBlocked(base, 3, 'jmg-seg3-unconfirmed', 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.equal(submitOperations(base), submitsBeforeSeg3)
  seedGeneratedArtifact(base, replaceSeg1)
  await reviewAndConfirmGenerated(base, 0, NARRATION_SEGMENTS[0]!.text)
  await assertSubmitBlocked(base, 3, 'jmg-seg3-stale-tail', 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.equal(submitOperations(base), submitsBeforeSeg3)
  const newTail = await extractGeneratedTail(base, replaceSeg1.artifact!.platformVersionId)
  assert.equal(newTail.cache_ready, true)
  assert.ok(newTail.cache)
  assert.equal(newTail.cache.source_sha256, replaceSeg1.artifact!.digest)
  assert.notEqual(newTail.cache.image_sha256, originalTail.cache!.image_sha256)
  assert.equal(newTail.invalidated_at, null)
  assert.equal(newTail.invalidation_reason, null)
  return newTail.cache
}

async function assertThirdSegmentAfterReplace(
  base: GenerationBase,
  newTail: NonNullable<TailFrameView['cache']>,
  submitsBeforeSeg3: number,
): Promise<void> {
  const seg3 = attemptOfAttempt(await submitCurrent(base, 3, 'jmg-seg3-after-replace'))
  assert.equal(seg3.status, 'succeeded')
  assert.equal(seg3.resolution, '480p')
  assert.equal(seg3.durationSec, 4)
  assert.equal(seg3.versionNumber, 1)
  assert.match(seg3.prompt, /第3段/u)
  assert.ok(seg3.prompt.includes(NARRATION_SEGMENTS[2]!.text))
  assertArtifact(seg3, { width: 496, height: 864 })
  assertNormalizedGenerationParameters(seg3.parameters, true)
  assert.deepEqual(
    seg3.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
      ['reference', 'tail_frame'],
    ],
  )
  assert.equal(seg3.references[2]!.digest, newTail.image_sha256)
  assert.equal(submitOperations(base), submitsBeforeSeg3 + 1)
  const submitBody3 = invocationSubmitBodies(base).at(-1)!
  const generation3 = submitBody3.input as {
    generation: { resolution: string; references: { role: string; sample: { digest: string } }[] }
  }
  assert.equal(generation3.generation.resolution, '480p')
  assert.equal(generation3.generation.references.length, 3)
  assert.equal(generation3.generation.references[2]!.role, 'reference')
  assert.equal(generation3.generation.references[2]!.sample.digest, newTail.image_sha256)
  assert.equal(
    generation3.generation.references.some((reference) => reference.role === 'first_frame'),
    false,
  )
  assertLatestSettled(await readBudget(base), 3, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 4,
    measured: 80,
  })
}

export async function runReplaceFlowScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'replace-flow', { segments: NARRATION_SEGMENTS })
  const { seg1, seg2, originalTail } = await generateAndConfirmInitialSegments(base)
  const replaceSeg2 = await replaceAndAssertSecondSegment(base, seg2)
  seedGeneratedArtifact(base, replaceSeg2)
  await reviewAndConfirmGenerated(base, 1, NARRATION_SEGMENTS[1]!.text)
  const replaceSeg1 = await replaceAndAssertFirstSegment(base, seg1)
  await assertFirstVersionAndTailInvalidated(base, seg1, replaceSeg1)
  const submitsBeforeSeg3 = submitOperations(base)
  const newTail = await assertReconfirmAndNewTail(base, replaceSeg1, originalTail, submitsBeforeSeg3)
  await assertThirdSegmentAfterReplace(base, newTail, submitsBeforeSeg3)
}

async function generateAsyncV1AndV2(
  base: GenerationBase,
): Promise<{ v1: GenerationAttemptView; v2: GenerationAttemptView }> {
  const pending1 = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-stale-v1'))
  assert.equal(pending1.status, 'pending')
  const v1 = attemptOfAttempt(await refreshGeneration(base, { attemptId: pending1.attemptId }))
  assert.equal(v1.status, 'succeeded')
  assert.equal(v1.versionNumber, 1)
  assert.ok(v1.versionId)
  await overridePrompt(base, 1, '合成第一段第二版提示词')
  const pending2 = attemptOfAttempt(await replaceCurrent(base, 1, 'jmg-stale-v2'))
  assert.equal(pending2.status, 'pending')
  const v2 = attemptOfAttempt(await refreshGeneration(base, { attemptId: pending2.attemptId }))
  assert.equal(v2.status, 'succeeded')
  assert.equal(v2.versionNumber, 2)
  assert.ok(v2.versionId)
  return { v1, v2 }
}

async function startInflightReplaceAndSwitch(
  base: GenerationBase,
  versions: { v1: GenerationAttemptView; v2: GenerationAttemptView },
): Promise<{ inflight: GenerationAttemptView; submitsDuringFlight: number }> {
  const restored1 = await restoreSegment(segmentBaseOf(base), 0, versions.v1.versionId!)
  assert.equal(restored1.segments[0]!.activeVersionId, versions.v1.versionId)
  await overridePrompt(base, 1, '合成第一段第三版提示词')
  const inflight = attemptOfAttempt(await replaceCurrent(base, 1, 'jmg-stale-v3'))
  assert.equal(inflight.status, 'pending')
  assert.equal(inflight.mode, 'replace')
  const submitsDuringFlight = submitOperations(base)
  const restored2 = await restoreSegment(segmentBaseOf(base), 0, versions.v2.versionId!)
  assert.equal(restored2.segments[0]!.activeVersionId, versions.v2.versionId)
  return { inflight, submitsDuringFlight }
}

async function assertInflightSuperseded(
  base: GenerationBase,
  inflight: GenerationAttemptView,
  v2: GenerationAttemptView,
  submitsDuringFlight: number,
): Promise<void> {
  const refreshed = generationResponseOf(await refreshGeneration(base, { attemptId: inflight.attemptId }))
  const superseded = refreshed.attempt!
  assert.equal(superseded.attemptId, inflight.attemptId)
  assert.equal(superseded.status, 'superseded')
  assert.equal(superseded.errorCode, 'JM_GENERATION_CONFLICT')
  assert.ok(superseded.errorMessage && superseded.errorMessage.length > 0)
  assert.equal(superseded.versionId, null)
  assert.equal(superseded.versionNumber, null)
  assert.ok(superseded.artifact, '供应商结果应留存于生成记录')
  assert.ok(superseded.completedAt)
  assert.equal(refreshed.generation.activeAttemptId, null)
  assert.equal(submitOperations(base), submitsDuringFlight)
  const state = await readSegmentState(segmentBaseOf(base))
  assert.equal(state.segments[0]!.activeVersionId, v2.versionId)
  assert.equal(state.segments[0]!.versionNumber, 2)
  assert.equal(state.segments[0]!.versions.length, 2)
  assert.equal(state.segments[0]!.versions.filter((version) => version.isActive).length, 1)
  const budget = await readBudget(base)
  const seg1Requests = requestsOf(budget, 1)
  assert.equal(seg1Requests.length, 3)
  assert.ok(seg1Requests.every((request) => request.status === 'settled'))
  assert.equal(budget.reconciliation.balanced, true)
}

async function assertReplaySupersededIdempotent(base: GenerationBase, inflightId: string): Promise<void> {
  const submitsBeforeReplay = submitOperations(base)
  const replay = generationResponseOf(
    await replaceGeneration(base, {
      segmentIndex: 1,
      expectedVersion: (await currentTask(base)).version,
      idempotencyKey: 'jmg-stale-v3',
    }),
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, inflightId)
  assert.equal(replay.attempt!.status, 'superseded')
  assert.equal(submitOperations(base), submitsBeforeReplay)
}

export async function runStaleGuardScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'stale-guard', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: NARRATION_SEGMENTS.slice(0, 2),
  })
  const versions = await generateAsyncV1AndV2(base)
  const { inflight, submitsDuringFlight } = await startInflightReplaceAndSwitch(base, versions)
  await assertInflightSuperseded(base, inflight, versions.v2, submitsDuringFlight)
  await assertReplaySupersededIdempotent(base, inflight.attemptId)
}
