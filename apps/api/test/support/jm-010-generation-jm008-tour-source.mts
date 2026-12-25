import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertLatestSettled,
  replaceCurrent,
  requestsOf,
  submitCurrent,
  tourBase,
} from './jm-010-generation-api-checks.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { segmentDeps } from './jm-008-reference-http-flow.mts'
import {
  RATE_480,
  attemptOfAttempt,
  currentTask,
  extractTourWardrobe,
  generationOf,
  generationResponseOf,
  getGeneration,
  invocationSubmitBodies,
  overridePrompt,
  readBudget,
  readTailFrame,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  segmentBaseOf,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import {
  assertProcessedReference,
  attemptReference,
  readJmReferences,
  reconfirmJmReferences,
  sendReconfirmJmReferences,
} from './jm-010-generation-jm008-helpers.mts'
import {
  WARDROBE_CROP_A,
  WARDROBE_CROP_C,
  assertTourStaleBlocked,
  generateFirstTourSegment,
  tourOutfits,
  uploadTourReferences,
  type TourReferenceSet,
  type TourWardrobeResult,
} from './jm-010-generation-jm008-tour-common.mts'

async function extractInitialTourWardrobe(
  base: GenerationBase,
  tour1: GenerationAttemptView,
): Promise<TourWardrobeResult> {
  const result = await extractTourWardrobe(base, tour1.artifact!.platformVersionId, WARDROBE_CROP_A)
  assert.equal(result.cache_hit, false)
  assert.deepEqual(result.used_segment_indexes, [1])
  assert.equal(result.extraction.source_version_id, tour1.artifact!.platformVersionId)
  assert.equal(result.extraction.source_sha256, tour1.artifact!.digest)
  const task = await currentTask(base)
  const dep = segmentDeps(task, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, result.extraction.id)
  assert.equal(dep.stale, false)
  return result
}

async function replaceFirstTourSegment(
  base: GenerationBase,
  tour1: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  await overridePrompt(base, 1, '合成替换带看首段提示')
  const replaceAttempt = attemptOfAttempt(await replaceCurrent(base, 1, 'jmg-jm008-tour-replace'))
  assert.equal(replaceAttempt.mode, 'replace')
  assert.equal(replaceAttempt.status, 'succeeded')
  assert.equal(replaceAttempt.resolution, '480p')
  assert.equal(replaceAttempt.durationSec, 24)
  assert.equal(replaceAttempt.prompt, '合成替换带看首段提示')
  assert.notEqual(replaceAttempt.versionId, tour1.versionId)
  assert.equal(replaceAttempt.versionNumber, 2)
  assert.notEqual(replaceAttempt.artifact!.platformVersionId, tour1.artifact!.platformVersionId)
  assert.notEqual(replaceAttempt.artifact!.digest, tour1.artifact!.digest)
  assert.equal(replaceAttempt.artifact!.width, 496)
  assert.equal(replaceAttempt.artifact!.height, 864)
  assert.deepEqual(
    replaceAttempt.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
  assert.equal(submitOperations(base), 2)
  assertLatestSettled(await readBudget(base), 1, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 24,
    measured: 80,
  })
  const budget = await readBudget(base)
  const segmentRequests = requestsOf(budget, 1)
  assert.equal(segmentRequests.length, 2)
  assert.ok(segmentRequests.every((request) => request.status === 'settled'))
  assert.equal(budget.reconciliation.balanced, true)
  return replaceAttempt
}

async function assertReplacedTailAndReferenceState(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  replaceAttempt: GenerationAttemptView,
  oldExtraction: TourWardrobeResult,
): Promise<void> {
  const tail = await readTailFrame(base)
  assert.equal(tail.source?.sha256, replaceAttempt.artifact!.digest)
  assert.equal(tail.source?.width, 496)
  assert.equal(tail.source?.height, 864)
  assert.equal(tail.cache_ready, false)
  assert.ok(tail.history.some((entry) => entry.event === 'source_replaced'))
  assert.notEqual(tail.source?.sha256, tour1.artifact!.digest)
  const references = await readJmReferences(base)
  const wardrobeState = references.first_segment_wardrobe
  assert.equal(wardrobeState.ready, false)
  assert.equal(wardrobeState.stale, true)
  assert.equal(wardrobeState.stale_reason, 'first_segment_changed')
  assert.equal(wardrobeState.extraction, null)
  assert.equal((wardrobeState.source as Record<string, unknown>).sha256, replaceAttempt.artifact!.digest)
  const usages = wardrobeState.usages as Record<string, unknown>[]
  assert.equal(usages[0]!.extraction_id, oldExtraction.extraction.id)
  assert.equal(usages[0]!.same_outfit, true)
  assert.equal(usages[1]!.same_outfit, false)
  const segments = await readSegmentState(segmentBaseOf(base))
  const versions = segments.segments[0]!.versions
  assert.equal(versions.length, 2)
  const oldVersion = versions.find((version) => version.versionId === tour1.versionId)
  const newVersion = versions.find((version) => version.versionId === replaceAttempt.versionId)
  assert.ok(oldVersion && newVersion)
  assert.equal(oldVersion.isActive, false)
  assert.ok(oldVersion.confirmation)
  assert.equal(newVersion.isActive, true)
  assert.equal(segments.segments[0]!.activeVersionId, replaceAttempt.versionId)
}

async function assertUnconfirmedAndStaleAfterReplace(
  base: GenerationBase,
  replaceAttempt: GenerationAttemptView,
): Promise<void> {
  const submitsBefore = submitOperations(base)
  const blockedReview = await submitCurrent(base, 2, 'jmg-jm008-tour-new-first-unconfirmed')
  assertJmError(blockedReview, base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.equal(submitOperations(base), submitsBefore)
  seedGeneratedArtifact(base, replaceAttempt)
  await reviewAndConfirmGenerated(base, 0, TOUR_SEGMENTS[0]!.text)
  await assertTourStaleBlocked(base, 2, 'jmg-jm008-tour-stale-source', /首段|重新提取|上衣参考/u)
  const task = await currentTask(base)
  const reconfirm = await sendReconfirmJmReferences(base, task.version)
  assertJmError(reconfirm, base.group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.match(errorMessage(reconfirm), /上衣参考.*提取/u)
  assert.equal((await currentTask(base)).version, task.version)
}

async function reextractWardrobeForNewSource(
  base: GenerationBase,
  replaceAttempt: GenerationAttemptView,
  oldExtraction: TourWardrobeResult,
): Promise<TourWardrobeResult> {
  const result = await extractTourWardrobe(base, replaceAttempt.artifact!.platformVersionId, WARDROBE_CROP_C)
  assert.equal(result.cache_hit, false)
  assert.notEqual(result.extraction.id, oldExtraction.extraction.id)
  assert.notEqual(result.extraction.cache_key, oldExtraction.extraction.cache_key)
  assert.equal(result.extraction.source_version_id, replaceAttempt.artifact!.platformVersionId)
  assert.equal(result.extraction.source_sha256, replaceAttempt.artifact!.digest)
  assert.deepEqual(result.extraction.crop_region, WARDROBE_CROP_C)
  assert.equal(result.extraction.width, 340)
  assert.equal(result.extraction.height, 340)
  assert.deepEqual(result.used_segment_indexes, [1])
  assert.deepEqual(result.stale_segment_indexes, [1])
  assert.deepEqual(result.unchanged_segment_indexes, [0, 2])
  const task = await currentTask(base)
  const dep = segmentDeps(task, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, result.extraction.id)
  assert.equal(dep.source_sha256, replaceAttempt.artifact!.digest)
  assert.equal(dep.stale, true)
  assert.equal(dep.stale_reason, 'first_segment_wardrobe_changed')
  assert.equal(segmentDeps(task, 2).first_segment_wardrobe, undefined)
  return result
}

async function reconfirmNewSourceWardrobe(
  base: GenerationBase,
  newExtraction: TourWardrobeResult,
): Promise<void> {
  await assertTourStaleBlocked(base, 2, 'jmg-jm008-tour-stale-reextract', /首段上衣参考.*重新确认/u)
  const taskBefore = await currentTask(base)
  const budgetBefore = await readBudget(base)
  const attemptsBefore = generationOf(await getGeneration(base)).attempts.length
  const reconfirm = await reconfirmJmReferences(base)
  assert.equal(reconfirm.changed, true)
  assert.equal(reconfirm.task_version, taskBefore.version + 1)
  assert.deepEqual(reconfirm.confirmed_segment_indexes, [1])
  assert.deepEqual(reconfirm.unchanged_segment_indexes, [0, 2])
  const taskAfter = await currentTask(base)
  assert.equal(taskAfter.version, taskBefore.version + 1)
  const dep = segmentDeps(taskAfter, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, newExtraction.extraction.id)
  assert.equal(dep.platform_version_id, newExtraction.extraction.platform_version_id)
  assert.equal(dep.stale, false)
  assert.equal(dep.stale_reason, undefined)
  assert.equal(taskAfter.spent, taskBefore.spent)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, attemptsBefore)
}

function assertFinalTourReferences(
  attempt: GenerationAttemptView,
  refs: TourReferenceSet,
  replaceAttempt: GenerationAttemptView,
  newExtraction: TourWardrobeResult,
): void {
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.durationSec, 22)
  assert.equal(attempt.resolution, '480p')
  assert.deepEqual(
    attempt.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['reference', 'product'],
      ['reference', 'wardrobe'],
      ['audio_reference', 'voice'],
      ['reference', 'first_segment_wardrobe'],
      ['reference', 'previous_segment'],
    ],
  )
  assertProcessedReference(attemptReference(attempt, 'person'), refs.person.processed, 1)
  assertProcessedReference(attemptReference(attempt, 'product'), refs.product.processed, 1)
  assertProcessedReference(attemptReference(attempt, 'wardrobe'), refs.wardrobe.processed, 1)
  const extraction = newExtraction.extraction
  const firstWardrobe = attemptReference(attempt, 'first_segment_wardrobe')
  assert.equal(firstWardrobe.platformVersionId, extraction.platform_version_id)
  assert.equal(firstWardrobe.digest, extraction.image_sha256)
  assert.equal(firstWardrobe.mediaType, 'image/png')
  assert.equal(firstWardrobe.extractionId, extraction.id)
  assert.equal(firstWardrobe.holderId, `jm-wardrobe:${String(extraction.id)}`)
  assert.equal(firstWardrobe.sourceVersionId, replaceAttempt.artifact!.platformVersionId)
  assert.equal(firstWardrobe.cropVersion, extraction.crop_version)
  const previous = attemptReference(attempt, 'previous_segment')
  assert.equal(previous.platformVersionId, replaceAttempt.artifact!.platformVersionId)
  assert.equal(previous.digest, replaceAttempt.artifact!.digest)
  assert.equal(previous.mediaType, 'video/mp4')
  assert.equal(previous.segmentIndex, 1)
  assert.ok(attempt.continuity)
  assert.equal(attempt.continuity.sameOutfit, true)
  assert.equal(attempt.continuity.referenceIncluded, true)
  assert.equal(attempt.continuity.previousVersionId, replaceAttempt.versionId)
}

function assertFinalRequestMatches(base: GenerationBase, attempt: GenerationAttemptView): void {
  const submission = invocationSubmitBodies(base).at(-1)!
  const generation = (
    submission.input as {
      generation: {
        resolution: string
        references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
      }
    }
  ).generation
  assert.equal(generation.resolution, '480p')
  assert.equal(generation.references.length, 6)
  assert.deepEqual(
    generation.references,
    attempt.references.map((reference) => ({
      role: reference.role,
      sample: {
        assetVersionId: reference.platformVersionId,
        digest: reference.digest,
        mediaType: reference.mediaType,
      },
    })),
  )
}

async function assertFinalPersistence(
  base: GenerationBase,
  attempt: GenerationAttemptView,
  newExtraction: TourWardrobeResult,
  tour1: GenerationAttemptView,
  replaceAttempt: GenerationAttemptView,
): Promise<void> {
  const persisted = generationOf(await getGeneration(base)).attempts.find(
    (item) => item.attemptId === attempt.attemptId,
  )
  assert.ok(persisted)
  assert.deepEqual(persisted.references, attempt.references)
  assertLatestSettled(await readBudget(base), 2, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 22,
    measured: 80,
  })
  const budget = await readBudget(base)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(requestsOf(budget, 1).length, 2)
  assert.ok(requestsOf(budget, 1).every((request) => request.status === 'settled'))
  assert.equal(requestsOf(budget, 2).length, 1)
  const task = await currentTask(base)
  const dep = segmentDeps(task, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, newExtraction.extraction.id)
  assert.equal(dep.stale, false)
  assert.equal(segmentDeps(task, 2).first_segment_wardrobe, undefined)
  const segmentState = await readSegmentState(segmentBaseOf(base))
  const versions = segmentState.segments[0]!.versions
  assert.equal(versions.length, 2)
  const oldVersion = versions.find((version) => version.versionId === tour1.versionId)
  const newVersion = versions.find((version) => version.versionId === replaceAttempt.versionId)
  assert.ok(oldVersion && newVersion)
  assert.equal(oldVersion.isActive, false)
  assert.ok(oldVersion.confirmation)
  assert.equal(newVersion.isActive, true)
  assert.equal(segmentState.segments[0]!.activeVersionId, replaceAttempt.versionId)
}

export async function runTourSourceChangeScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'jm008-tour-source', { outfits: tourOutfits() })
  const refs = await uploadTourReferences(base)
  const tour1 = await generateFirstTourSegment(base, 'jmg-jm008-tour-source-first')
  const oldExtraction = await extractInitialTourWardrobe(base, tour1)
  const replaceAttempt = await replaceFirstTourSegment(base, tour1)
  await assertReplacedTailAndReferenceState(base, tour1, replaceAttempt, oldExtraction)
  await assertUnconfirmedAndStaleAfterReplace(base, replaceAttempt)
  const newExtraction = await reextractWardrobeForNewSource(base, replaceAttempt, oldExtraction)
  await reconfirmNewSourceWardrobe(base, newExtraction)
  const response = generationResponseOf(await submitCurrent(base, 2, 'jmg-jm008-tour-source-second'))
  assert.equal(response.replayed, false)
  const attempt = response.attempt!
  assertFinalTourReferences(attempt, refs, replaceAttempt, newExtraction)
  assertFinalRequestMatches(base, attempt)
  await assertFinalPersistence(base, attempt, newExtraction, tour1, replaceAttempt)
}
