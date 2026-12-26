import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { assertJmError } from './jm-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import {
  assertArtifact,
  assertLatestSettled,
  assertNormalizedGenerationParameters,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import {
  attemptFor,
  currentTask,
  extractGeneratedTail,
  GENERATION_MODEL_ID,
  GENERATION_PROFILE,
  generationOf,
  generationResponseOf,
  getGeneration,
  invocationSubmitBodies,
  NARRATION_SEGMENTS,
  RATE_480,
  RATE_720,
  readBudget,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  segmentBaseOf,
  stopGeneration,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
  type GenerationView,
  type TailFrameView,
} from './jm-010-generation-fixtures.mts'

function assertInitialNarrationState(initial: GenerationView, base: GenerationBase): void {
  assert.equal(initial.taskId, base.task.id)
  assert.equal(initial.stopped, false)
  assert.equal(initial.stoppedAt, null)
  assert.equal(initial.activeAttemptId, null)
  assert.deepEqual(initial.attempts, [])
}

function assertFirstAttempt(
  attempt1: GenerationAttemptView,
  personDigest: string,
  voiceDigest: string,
): void {
  assert.equal(attempt1.segmentIndex, 1)
  assert.equal(attempt1.mode, 'generate')
  assert.equal(attempt1.status, 'succeeded')
  assert.equal(attempt1.resolution, '720p')
  assert.equal(attempt1.aspectRatio, '9:16')
  assert.equal(attempt1.profileKey, GENERATION_PROFILE)
  assert.equal(attempt1.modelId, GENERATION_MODEL_ID)
  assert.equal(attempt1.durationSec, 5)
  assert.equal(attempt1.idempotencyKey, 'jmg-narr-one')
  assert.equal(attempt1.stopRequested, false)
  assert.equal(attempt1.errorCode, null)
  assert.ok(attempt1.invocationId && attempt1.invocationId.length > 0)
  assert.ok(attempt1.providerRequestId && attempt1.providerRequestId.length > 0)
  assert.ok(attempt1.versionId && attempt1.versionId.length > 0)
  assert.equal(attempt1.versionNumber, 1)
  assert.ok(attempt1.completedAt)
  assert.equal(attempt1.parameters.prompt, attempt1.prompt)
  assert.equal(attempt1.parameters.durationSec, 5)
  assertNormalizedGenerationParameters(attempt1.parameters, false)
  assert.match(attempt1.prompt, /第1段/u)
  assert.ok(attempt1.prompt.includes(NARRATION_SEGMENTS[0]!.text))
  assert.equal(attempt1.continuity, null)
  assertArtifact(attempt1, { width: 720, height: 1280 })
  assert.deepEqual(
    attempt1.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
  assert.equal(attempt1.references[0]!.digest, personDigest)
  assert.equal(attempt1.references[0]!.mediaType, 'video/mp4')
  assert.equal(attempt1.references[1]!.digest, voiceDigest)
  assert.equal(attempt1.references[1]!.mediaType, 'audio/mpeg')
  assert.ok(attempt1.references.every((reference) => reference.platformVersionId.length > 0))
}

function assertFirstInvocation(
  base: GenerationBase,
  attempt1: GenerationAttemptView,
  personDigest: string,
  voiceDigest: string,
): void {
  assert.equal(submitOperations(base), 1)
  const submitBody1 = invocationSubmitBodies(base)[0]!
  assert.equal(submitBody1.profileKey, GENERATION_PROFILE)
  assert.equal(submitBody1.purpose, 'video.generate')
  assert.deepEqual(submitBody1.parameters, attempt1.parameters)
  assertNormalizedGenerationParameters(submitBody1.parameters as Record<string, unknown>, false)
  const generation1 = submitBody1.input as {
    generation: {
      kind: string
      aspectRatio: string
      resolution: string
      count: number
      references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
    }
  }
  assert.equal(generation1.generation.kind, 'video')
  assert.equal(generation1.generation.aspectRatio, '9:16')
  assert.equal(generation1.generation.resolution, '720p')
  assert.equal(generation1.generation.count, 1)
  assert.equal(generation1.generation.references.length, 2)
  assert.equal(generation1.generation.references[0]!.sample.digest, personDigest)
  assert.equal(generation1.generation.references[1]!.sample.digest, voiceDigest)
  assert.equal(
    generation1.generation.references.some((reference) => reference.role === 'first_frame'),
    false,
  )
}

async function assertFirstBudgetAndSegments(
  base: GenerationBase,
  attempt1: GenerationAttemptView,
  initialVersion: number,
): Promise<void> {
  const budget1 = await readBudget(base)
  const request1 = assertLatestSettled(budget1, 1, {
    resolution: '720p',
    mode: 'standard',
    estimated: RATE_720 * 5,
    measured: 80,
  })
  assert.ok(request1.idempotency_key.length > 0)
  assert.ok(
    budget1.ledger_entries.some((entry) => entry.reserved_delta > 0 || entry.settled_delta > 0),
    '预算账本应记录预留或结算',
  )
  const segments1 = await readSegmentState(segmentBaseOf(base))
  assert.equal(segments1.segments[0]!.activeVersionId, attempt1.versionId)
  assert.equal(segments1.segments[0]!.versionNumber, 1)
  assert.equal(segments1.segments[0]!.state, 'unreviewed')
  const afterSegment1 = await currentTask(base)
  assert.ok(afterSegment1.version > initialVersion)
}

async function submitFirstNarration(
  base: GenerationBase,
  personDigest: string,
  voiceDigest: string,
  initialVersion: number,
): Promise<GenerationAttemptView> {
  const submitted1 = generationResponseOf(await submitCurrent(base, 1, 'jmg-narr-one'))
  assert.equal(submitted1.replayed, false)
  const attempt1 = submitted1.attempt!
  assertFirstAttempt(attempt1, personDigest, voiceDigest)
  assertFirstInvocation(base, attempt1, personDigest, voiceDigest)
  await assertFirstBudgetAndSegments(base, attempt1, initialVersion)
  return attempt1
}

async function prepareSecondSegment(
  base: GenerationBase,
  attempt1: GenerationAttemptView,
): Promise<TailFrameView> {
  assertJmError(
    await submitCurrent(base, 2, 'jmg-narr-two-early'),
    base.group,
    409,
    'JM_SEGMENT_REVIEW_REQUIRED',
  )
  assert.equal(submitOperations(base), 1)
  seedGeneratedArtifact(base, attempt1)
  await reviewAndConfirmGenerated(base, 0, NARRATION_SEGMENTS[0]!.text)
  const confirmedState = await readSegmentState(segmentBaseOf(base))
  assert.equal(confirmedState.segments[0]!.state, 'confirmed')
  assertJmError(
    await submitCurrent(base, 2, 'jmg-narr-two-notail'),
    base.group,
    409,
    'JM_TAIL_FRAME_REQUIRED',
  )
  assert.equal(submitOperations(base), 1)
  const budgetAfterBlocked = await readBudget(base)
  assert.equal(requestsOf(budgetAfterBlocked, 2).length, 0)
  const tail = await extractGeneratedTail(base, attempt1.artifact!.platformVersionId)
  assert.equal(tail.cache_ready, true)
  assert.ok(tail.source)
  assert.equal(tail.source.sha256, attempt1.artifact!.digest)
  assert.equal(tail.source.content_type, 'video/mp4')
  assert.equal(tail.source.byte_size, attempt1.artifact!.byteSize)
  assert.equal(tail.source.width, 720)
  assert.equal(tail.source.height, 1280)
  assert.ok(tail.cache)
  assert.equal(tail.cache.source_sha256, attempt1.artifact!.digest)
  assert.equal(tail.cache.image_sha256.length, 64)
  assert.equal(tail.cache.width, 720)
  assert.equal(tail.cache.height, 1280)
  assert.ok(tail.history.some((entry) => entry.event === 'source_bound'))
  assert.ok(tail.history.some((entry) => entry.event === 'extracted'))
  return tail
}

function assertSecondAttempt(attempt2: GenerationAttemptView, tail: TailFrameView): void {
  assert.equal(attempt2.segmentIndex, 2)
  assert.equal(attempt2.status, 'succeeded')
  assert.equal(attempt2.resolution, '480p')
  assert.equal(attempt2.aspectRatio, '9:16')
  assert.equal(attempt2.durationSec, 6)
  assert.equal(attempt2.versionNumber, 1)
  assert.equal(attempt2.continuity, null)
  assertNormalizedGenerationParameters(attempt2.parameters, true)
  assert.match(attempt2.prompt, /第2段/u)
  assert.ok(attempt2.prompt.includes(NARRATION_SEGMENTS[1]!.text))
  assertArtifact(attempt2, { width: 496, height: 864 })
  assert.deepEqual(
    attempt2.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['reference', 'tail_frame'],
      ['audio_reference', 'voice'],
    ],
  )
  const tailRef = attempt2.references[1]!
  assert.equal(tailRef.digest, tail.cache!.image_sha256)
  assert.equal(tailRef.mediaType, 'image/png')
  assert.ok(tailRef.platformVersionId.length > 0)
}

function assertSecondInvocation(
  base: GenerationBase,
  tail: TailFrameView,
  attempt2: GenerationAttemptView,
): void {
  assert.equal(submitOperations(base), 2)
  const submitBody2 = invocationSubmitBodies(base)[1]!
  assert.equal(submitBody2.profileKey, GENERATION_PROFILE)
  assertNormalizedGenerationParameters(submitBody2.parameters as Record<string, unknown>, true)
  const generation2 = submitBody2.input as {
    generation: {
      resolution: string
      references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
    }
  }
  assert.equal(generation2.generation.resolution, '480p')
  assert.equal(generation2.generation.references.length, 3)
  assert.equal(generation2.generation.references[1]!.role, 'reference')
  assert.equal(generation2.generation.references[2]!.role, 'audio_reference')
  assert.equal(generation2.generation.references[2]!.sample.digest, attempt2.references[2]!.digest)
  assert.equal(generation2.generation.references[1]!.sample.digest, tail.cache!.image_sha256)
  assert.equal(generation2.generation.references[1]!.sample.mediaType, 'image/png')
  assert.equal(
    generation2.generation.references.some((reference) => reference.role === 'first_frame'),
    false,
  )
}

async function submitSecondNarration(
  base: GenerationBase,
  tail: TailFrameView,
): Promise<GenerationAttemptView> {
  const submitted2 = generationResponseOf(await submitCurrent(base, 2, 'jmg-narr-two'))
  assert.equal(submitted2.replayed, false)
  const attempt2 = submitted2.attempt!
  assertSecondAttempt(attempt2, tail)
  assertSecondInvocation(base, tail, attempt2)
  const budget2 = await readBudget(base)
  assertLatestSettled(budget2, 2, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 6,
    measured: 80,
  })
  seedGeneratedArtifact(base, attempt2)
  await reviewAndConfirmGenerated(base, 1, NARRATION_SEGMENTS[1]!.text)
  return attempt2
}

async function stopNarrationFlow(
  base: GenerationBase,
  attempt1: GenerationAttemptView,
  attempt2: GenerationAttemptView,
): Promise<void> {
  const stoppedResponse = generationResponseOf(await stopGeneration(base, { reason: '合成收工' }))
  const stopped = stoppedResponse.generation
  assert.equal(stopped.stopped, true)
  assert.ok(stopped.stoppedAt)
  assert.equal(stopped.stopReason, '合成收工')
  assert.equal(stopped.activeAttemptId, null)
  assert.equal(stoppedResponse.attempt, null)
  assertJmError(await submitCurrent(base, 3, 'jmg-narr-three'), base.group, 409, 'JM_GENERATION_STOPPED')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(submitOperations(base), 2)
  const persisted = generationOf(await getGeneration(base))
  assert.equal(persisted.stopped, true)
  assert.equal(persisted.stoppedAt, stopped.stoppedAt)
  assert.equal(persisted.stopReason, '合成收工')
  assert.equal(persisted.attempts.length, 2)
  assert.deepEqual(
    persisted.attempts.map((attempt) => attempt.segmentIndex),
    [1, 2],
  )
  assert.equal(attemptFor(persisted, attempt1.attemptId).status, 'succeeded')
  assert.equal(attemptFor(persisted, attempt2.attemptId).versionId, attempt2.versionId)
  assert.deepEqual(attemptFor(persisted, attempt1.attemptId).parameters, attempt1.parameters)
  assert.deepEqual(attemptFor(persisted, attempt2.attemptId).parameters, attempt2.parameters)
  const taskAfterStop = await currentTask(base)
  assert.ok(taskAfterStop.version >= persisted.taskVersion)
}

export async function runNarrationTwoSegmentFlow(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'narr-two', {
    segments: NARRATION_SEGMENTS,
    modelParameters: { draft: true, omniReferenceTaskType: 'edit' },
  })
  const initialVersion = base.task.version
  const personDigest = base.task.media.person!.sha256
  const voiceDigest = base.task.media.voice!.sha256
  const initial = generationOf(await getGeneration(base))
  assertInitialNarrationState(initial, base)
  const attempt1 = await submitFirstNarration(base, personDigest, voiceDigest, initialVersion)
  const tail = await prepareSecondSegment(base, attempt1)
  const attempt2 = await submitSecondNarration(base, tail)
  await stopNarrationFlow(base, attempt1, attempt2)
}
