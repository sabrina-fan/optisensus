import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { requestsOf, submitCurrent, tourBase } from './jm-010-generation-api-checks.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { extractWardrobe, segmentDeps, syntheticPng } from './jm-008-reference-http-flow.mts'
import {
  RATE_480,
  attemptOfAttempt,
  currentTask,
  extractTourWardrobe,
  generationOf,
  generationResponseOf,
  getGeneration,
  invocationSubmitBodies,
  readBudget,
  referenceBaseOf,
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
  removeJmReference,
  sendJmReferenceUpload,
} from './jm-010-generation-jm008-helpers.mts'
import {
  WARDROBE_CROP_A,
  WARDROBE_CROP_B,
  WARDROBE_CROP_C,
  assertTourStaleBlocked,
  generateFirstTourSegment,
  tourOutfits,
  uploadTourReferences,
  type TourReferenceSet,
  type TourWardrobeResult,
} from './jm-010-generation-jm008-tour-common.mts'

async function assertPendingAndLowQualityBlocked(
  base: GenerationBase,
  tour1: GenerationAttemptView,
): Promise<void> {
  await assertTourStaleBlocked(base, 2, 'jmg-jm008-tour-pending', /首段上衣参考|提取/u)
  const taskBefore = await currentTask(base)
  base.media.setFrameFixture(tour1.artifact!.platformVersionId, {
    bytes: syntheticPng(496, 864, [220, 220, 220]),
    width: 496,
    height: 864,
    contentType: 'image/png',
    fail: { code: 'LOW_QUALITY' },
  })
  const low = await extractWardrobe(referenceBaseOf(base), base.task.id, {
    expectedVersion: taskBefore.version,
    crop: WARDROBE_CROP_A,
  })
  assertJmError(low, base.group, 422, 'JM_WARDROBE_LOW_QUALITY')
  assert.match(errorMessage(low), /首段没有检测到足够清楚的单人上衣画面/u)
  assert.match(errorMessage(low), /重新选取/u)
  const afterLow = await currentTask(base)
  assert.equal(afterLow.version, taskBefore.version)
  const refs = await readJmReferences(base)
  const firstState = refs.first_segment_wardrobe
  assert.equal(firstState.ready, false)
  assert.equal(firstState.extraction, null)
  await assertTourStaleBlocked(base, 2, 'jmg-jm008-tour-after-low', /首段上衣参考|提取/u)
}

function assertInitialExtraction(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  result: TourWardrobeResult,
): void {
  assert.equal(result.cache_hit, false)
  assert.deepEqual(result.used_segment_indexes, [1])
  assert.deepEqual(result.frozen_affected_indexes, [])
  assert.deepEqual(result.stale_segment_indexes, [])
  assert.deepEqual(result.unchanged_segment_indexes, [0, 2])
  const extraction = result.extraction
  assert.equal(extraction.source_version_id, tour1.artifact!.platformVersionId)
  assert.equal(extraction.source_sha256, tour1.artifact!.digest)
  assert.deepEqual(extraction.crop_region, WARDROBE_CROP_A)
  assert.equal(extraction.width, 400)
  assert.equal(extraction.height, 400)
}

async function assertInitialExtractionState(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  result: TourWardrobeResult,
): Promise<void> {
  const task = await currentTask(base)
  assert.equal(task.version, result.task_version)
  const dep = segmentDeps(task, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, result.extraction.id)
  assert.equal(dep.source_sha256, tour1.artifact!.digest)
  assert.equal(dep.platform_version_id, result.extraction.platform_version_id)
  assert.equal(dep.stale, false)
  assert.equal(segmentDeps(task, 2).first_segment_wardrobe, undefined)
  const firstState = (await readJmReferences(base)).first_segment_wardrobe
  assert.equal(firstState.ready, true)
  assert.equal(firstState.stale, false)
  assert.equal((firstState.extraction as Record<string, unknown>).id, result.extraction.id)
  const usages = firstState.usages as Record<string, unknown>[]
  assert.equal(usages[0]!.uses_first_segment_wardrobe, true)
  assert.equal(usages[0]!.stale, false)
  assert.equal(usages[0]!.extraction_id, result.extraction.id)
  assert.equal(usages[1]!.same_outfit, false)
  assert.equal(usages[1]!.uses_first_segment_wardrobe, false)
  assert.equal(usages[1]!.extraction_id, null)
}

async function extractInitialWardrobe(
  base: GenerationBase,
  tour1: GenerationAttemptView,
): Promise<TourWardrobeResult> {
  const budgetBefore = await readBudget(base)
  const spentBefore = (await currentTask(base)).spent
  const result = await extractTourWardrobe(base, tour1.artifact!.platformVersionId, WARDROBE_CROP_A)
  assertInitialExtraction(base, tour1, result)
  await assertInitialExtractionState(base, tour1, result)
  assert.equal((await currentTask(base)).spent, spentBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  return result
}

async function changeCropAndReconfirm(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  extractionA: TourWardrobeResult,
): Promise<TourWardrobeResult> {
  const taskBefore = await currentTask(base)
  const budgetBefore = await readBudget(base)
  const attemptsBefore = generationOf(await getGeneration(base)).attempts.length
  const result = await extractTourWardrobe(base, tour1.artifact!.platformVersionId, WARDROBE_CROP_B)
  assert.equal(result.cache_hit, false)
  assert.equal(result.task_version, taskBefore.version + 1)
  assert.notEqual(result.extraction.id, extractionA.extraction.id)
  assert.notEqual(result.extraction.cache_key, extractionA.extraction.cache_key)
  assert.deepEqual(result.used_segment_indexes, [1])
  assert.deepEqual(result.stale_segment_indexes, [1])
  assert.deepEqual(result.unchanged_segment_indexes, [0, 2])
  assert.deepEqual([result.extraction.width, result.extraction.height], [360, 360])
  const staleTask = await currentTask(base)
  const staleDep = segmentDeps(staleTask, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(staleDep.extraction_id, result.extraction.id)
  assert.equal(staleDep.stale, true)
  assert.equal(staleDep.stale_reason, 'first_segment_wardrobe_changed')
  const stalePerson = segmentDeps(staleTask, 1).person as Record<string, unknown>
  const beforePerson = segmentDeps(taskBefore, 1).person as Record<string, unknown>
  assert.equal(stalePerson.revision, beforePerson.revision)
  assert.equal(staleTask.spent, taskBefore.spent)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, attemptsBefore)
  await assertTourStaleBlocked(base, 2, 'jmg-jm008-tour-crop-stale', /首段上衣参考.*重新确认/u)
  const versionBefore = staleTask.version
  const reconfirm = await reconfirmJmReferences(base)
  assert.equal(reconfirm.changed, true)
  assert.equal(reconfirm.task_version, versionBefore + 1)
  assert.deepEqual(reconfirm.confirmed_segment_indexes, [1])
  assert.deepEqual(reconfirm.unchanged_segment_indexes, [0, 2])
  const confirmedTask = await currentTask(base)
  assert.equal(confirmedTask.version, versionBefore + 1)
  const confirmedDep = segmentDeps(confirmedTask, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(confirmedDep.extraction_id, result.extraction.id)
  assert.equal(confirmedDep.platform_version_id, result.extraction.platform_version_id)
  assert.equal(confirmedDep.stale, false)
  assert.equal(confirmedDep.stale_reason, undefined)
  assert.equal(confirmedTask.spent, taskBefore.spent)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, attemptsBefore)
  const again = await reconfirmJmReferences(base)
  assert.equal(again.changed, false)
  assert.equal(again.task_version, confirmedTask.version)
  return result
}

function assertSecondTourReferences(
  attempt: GenerationAttemptView,
  refs: TourReferenceSet,
  tour1: GenerationAttemptView,
  wardrobe: TourWardrobeResult,
): void {
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.resolution, '480p')
  assert.equal(attempt.aspectRatio, '9:16')
  assert.equal(attempt.durationSec, 22)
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
  const firstWardrobe = attemptReference(attempt, 'first_segment_wardrobe')
  const extraction = wardrobe.extraction
  assert.equal(firstWardrobe.platformVersionId, extraction.platform_version_id)
  assert.equal(firstWardrobe.digest, extraction.image_sha256)
  assert.equal(firstWardrobe.mediaType, 'image/png')
  assert.equal(firstWardrobe.extractionId, extraction.id)
  assert.equal(firstWardrobe.holderId, `jm-wardrobe:${String(extraction.id)}`)
  assert.equal(firstWardrobe.sourceVersionId, tour1.artifact!.platformVersionId)
  assert.equal(firstWardrobe.cropVersion, extraction.crop_version)
  const previous = attemptReference(attempt, 'previous_segment')
  assert.equal(previous.platformVersionId, tour1.artifact!.platformVersionId)
  assert.equal(previous.digest, tour1.artifact!.digest)
  assert.equal(previous.mediaType, 'video/mp4')
  assert.equal(previous.segmentIndex, 1)
  assert.ok(attempt.continuity)
  assert.equal(attempt.continuity.sameOutfit, true)
  assert.equal(attempt.continuity.referenceIncluded, true)
  assert.equal(attempt.continuity.previousSegmentIndex, 1)
  assert.equal(attempt.continuity.previousVersionId, tour1.versionId)
}

function assertRequestMatchesAttempt(base: GenerationBase, attempt: GenerationAttemptView): void {
  const body = invocationSubmitBodies(base).at(-1)!
  const generation = (
    body.input as {
      generation: {
        resolution: string
        references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
      }
    }
  ).generation
  assert.equal(generation.resolution, '480p')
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

async function generateSecondTour(
  base: GenerationBase,
  refs: TourReferenceSet,
  tour1: GenerationAttemptView,
  wardrobe: TourWardrobeResult,
): Promise<GenerationAttemptView> {
  const response = generationResponseOf(await submitCurrent(base, 2, 'jmg-jm008-tour-second'))
  assert.equal(response.replayed, false)
  const attempt = response.attempt!
  assertSecondTourReferences(attempt, refs, tour1, wardrobe)
  assert.equal(attempt.references.length, 6)
  assertRequestMatchesAttempt(base, attempt)
  const task = await currentTask(base)
  const requestRefs = (
    invocationSubmitBodies(base).at(-1)!.input as {
      generation: { references: { sample: { assetVersionId: string; digest: string } }[] }
    }
  ).generation.references
  assert.equal(
    requestRefs.some((reference) => reference.sample.digest === base.task.media.person!.sha256),
    false,
  )
  assert.deepEqual(generationOf(await getGeneration(base)).attempts.at(-1)!.references, attempt.references)
  const dep = segmentDeps(task, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, wardrobe.extraction.id)
  assert.equal(dep.stale, false)
  assert.equal(segmentDeps(task, 2).first_segment_wardrobe, undefined)
  const budget = await readBudget(base)
  assert.equal(requestsOf(budget, 2).length, 1)
  assert.equal(budget.reconciliation.balanced, true)
  const seg2Request = requestsOf(budget, 2)[0]!
  assert.equal(seg2Request.status, 'settled')
  assert.equal(seg2Request.resolution, '480p')
  assert.equal(seg2Request.mode, 'draft')
  assert.equal(seg2Request.estimated_amount, RATE_480 * 22)
  assert.equal(seg2Request.settled_amount, 80)
  seedGeneratedArtifact(base, attempt)
  await reviewAndConfirmGenerated(base, 1, TOUR_SEGMENTS[1]!.text)
  return attempt
}

async function submitOutfitChangeTour(
  base: GenerationBase,
  refs: TourReferenceSet,
  tour2: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  const attempt = attemptOfAttempt(await submitCurrent(base, 3, 'jmg-jm008-tour-third'))
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.resolution, '480p')
  assert.equal(attempt.durationSec, 20)
  assert.deepEqual(
    attempt.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['reference', 'product'],
      ['audio_reference', 'voice'],
    ],
  )
  assertProcessedReference(attemptReference(attempt, 'person'), refs.person.processed, 1)
  assertProcessedReference(attemptReference(attempt, 'product'), refs.product.processed, 1)
  assert.equal(
    attempt.references.some((reference) => reference.label === 'wardrobe'),
    false,
  )
  assert.equal(
    attempt.references.some((reference) => reference.label === 'first_segment_wardrobe'),
    false,
  )
  assert.equal(
    attempt.references.some((reference) => reference.label === 'previous_segment'),
    false,
  )
  assert.ok(attempt.prompt.includes('【换装】'))
  assert.ok(attempt.prompt.includes('深蓝色工装'))
  assert.ok(attempt.continuity)
  assert.equal(attempt.continuity.sameOutfit, false)
  assert.equal(attempt.continuity.referenceIncluded, false)
  assert.equal(attempt.continuity.previousSegmentIndex, 2)
  assert.equal(attempt.continuity.previousVersionId, tour2.versionId)
  assert.equal(attempt.references.length, 3)
  assertRequestMatchesAttempt(base, attempt)
  const requestRefs = (
    invocationSubmitBodies(base).at(-1)!.input as {
      generation: { references: { sample: { assetVersionId: string; digest: string } }[] }
    }
  ).generation.references
  assert.equal(
    requestRefs.some(
      (reference) => reference.sample.assetVersionId === refs.wardrobe.processed.platform_version_id,
    ),
    false,
  )
  const budget = await readBudget(base)
  assert.equal(requestsOf(budget, 3).length, 1)
  assert.equal(requestsOf(budget, 3)[0]!.estimated_amount, RATE_480 * 20)
  assert.equal(requestsOf(budget, 3)[0]!.status, 'settled')
  assert.equal(budget.reconciliation.balanced, true)
  return attempt
}

async function assertFrozenWardrobeProtection(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  extractionB: TourWardrobeResult,
): Promise<void> {
  const taskBefore = await currentTask(base)
  const refsBefore = await readJmReferences(base)
  const budgetBefore = await readBudget(base)
  const generationBefore = generationOf(await getGeneration(base))
  const segmentStateBefore = await readSegmentState(segmentBaseOf(base))
  const submitsBefore = submitOperations(base)
  const blockedUpload = await sendJmReferenceUpload(base, 'wardrobe', {
    fileName: '服装C.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [120, 180, 40]),
    crop: WARDROBE_CROP_B,
  })
  assertJmError(blockedUpload, base.group, 409, 'JM_TASK_LOCKED')
  assert.match(errorMessage(blockedUpload), /在当前任务重新制作/u)
  const blockedRemove = await removeJmReference(base, 'wardrobe')
  assertJmError(blockedRemove, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal((await currentTask(base)).version, taskBefore.version)
  assert.deepEqual(await readJmReferences(base), refsBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.deepEqual(generationOf(await getGeneration(base)), generationBefore)
  assert.deepEqual(await readSegmentState(segmentBaseOf(base)), segmentStateBefore)
  assert.equal(submitOperations(base), submitsBefore)
  const executionsBefore = base.media.executions.size
  const frozenExtract = await extractTourWardrobe(base, tour1.artifact!.platformVersionId, WARDROBE_CROP_C)
  assert.equal(frozenExtract.cache_hit, false)
  assert.deepEqual(frozenExtract.used_segment_indexes, [])
  assert.deepEqual(frozenExtract.frozen_affected_indexes, [1])
  assert.deepEqual(frozenExtract.stale_segment_indexes, [])
  assert.deepEqual(frozenExtract.unchanged_segment_indexes, [0, 1, 2])
  assert.equal(frozenExtract.task_version, taskBefore.version)
  assert.equal(base.media.executions.size, executionsBefore)
  const afterFrozen = await currentTask(base)
  assert.equal(afterFrozen.version, taskBefore.version)
  assert.equal(afterFrozen.spent, taskBefore.spent)
  const dep = segmentDeps(afterFrozen, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(dep.extraction_id, extractionB.extraction.id)
  assert.equal(dep.stale, false)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.deepEqual(generationOf(await getGeneration(base)), generationBefore)
  assert.deepEqual(await readSegmentState(segmentBaseOf(base)), segmentStateBefore)
}

export async function runTourCropReferenceScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'jm008-tour-crop', { outfits: tourOutfits() })
  const refs = await uploadTourReferences(base)
  const tour1 = await generateFirstTourSegment(base)
  await assertPendingAndLowQualityBlocked(base, tour1)
  const extractionA = await extractInitialWardrobe(base, tour1)
  const extractionB = await changeCropAndReconfirm(base, tour1, extractionA)
  const tour2 = await generateSecondTour(base, refs, tour1, extractionB)
  await submitOutfitChangeTour(base, refs, tour2)
  await assertFrozenWardrobeProtection(base, tour1, extractionB)
}
