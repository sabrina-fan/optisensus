import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { segmentDeps } from './jm-008-reference-http-flow.mts'
import {
  assertArtifact,
  assertLatestSettled,
  assertNormalizedGenerationParameters,
  assertSubmitBlocked,
  submitCurrent,
  tourBase,
} from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  currentTask,
  extractTourWardrobe,
  invocationSubmitBodies,
  GENERATION_PROFILE,
  RATE_480,
  readBudget,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

type TourWardrobe = Awaited<ReturnType<typeof extractTourWardrobe>>

function assertTourInvocation(base: GenerationBase, index: number): void {
  const body = invocationSubmitBodies(base)[index]!
  assertNormalizedGenerationParameters(body.parameters as Record<string, unknown>, true)
  const generation = (
    body.input as {
      generation: { resolution: string; references: { role: string }[] }
    }
  ).generation
  assert.equal(generation.resolution, '480p')
  assert.equal(
    generation.references.some((reference) => reference.role === 'first_frame'),
    false,
  )
}

function assertFirstSegmentReferences(tour1: GenerationAttemptView): void {
  assert.deepEqual(
    tour1.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
}

async function prepareFirstTourSegment(
  base: GenerationBase,
): Promise<{ tour1: GenerationAttemptView; wardrobe: TourWardrobe }> {
  await assertSubmitBlocked(base, 2, 'jmg-tour-early', 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.equal(submitOperations(base), 0)
  const tour1 = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-tour-one'))
  assert.equal(tour1.status, 'succeeded')
  assert.equal(tour1.resolution, '480p')
  assert.equal(tour1.aspectRatio, '9:16')
  assert.equal(tour1.durationSec, 24)
  assert.equal(tour1.continuity, null)
  assert.equal(tour1.prompt, base.task.segments[0]!.prompt)
  assert.ok(tour1.prompt.includes(TOUR_SEGMENTS[0]!.text))
  assert.equal(tour1.prompt.includes('【换装】'), false)
  assertArtifact(tour1, { width: 496, height: 864 })
  assertFirstSegmentReferences(tour1)
  assertNormalizedGenerationParameters(tour1.parameters, true)
  assert.equal(submitOperations(base), 1)
  assertTourInvocation(base, 0)
  assertLatestSettled(await readBudget(base), 1, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 24,
    measured: 80,
  })
  await assertSubmitBlocked(base, 2, 'jmg-tour-two-unconfirmed', 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.equal(submitOperations(base), 1)
  seedGeneratedArtifact(base, tour1)
  await reviewAndConfirmGenerated(base, 0, TOUR_SEGMENTS[0]!.text)
  const wardrobe = await extractTourWardrobe(base, tour1.artifact!.platformVersionId)
  assert.equal(wardrobe.cache_hit, false)
  assert.deepEqual(wardrobe.used_segment_indexes, [1])
  assert.deepEqual(wardrobe.stale_segment_indexes, [])
  return { tour1, wardrobe }
}

function assertFirstWardrobeDependency(
  base: GenerationBase,
  tour2: GenerationAttemptView,
  tour1: GenerationAttemptView,
  wardrobe: TourWardrobe,
): void {
  const extraction = wardrobe.extraction
  const firstWardrobe = tour2.references[2]!
  assert.equal(firstWardrobe.role, 'reference')
  assert.equal(firstWardrobe.label, 'first_segment_wardrobe')
  assert.equal(firstWardrobe.platformVersionId, extraction.platform_version_id)
  assert.equal(firstWardrobe.digest, extraction.image_sha256)
  assert.equal(firstWardrobe.mediaType, 'image/png')
  assert.equal(firstWardrobe.extractionId, extraction.id)
  assert.equal(firstWardrobe.holderId, `jm-wardrobe:${String(extraction.id)}`)
  assert.equal(firstWardrobe.sourceVersionId, tour1.artifact!.platformVersionId)
  assert.equal(firstWardrobe.cropVersion, extraction.crop_version)
}

function assertSecondTourContinuity(tour2: GenerationAttemptView, tour1: GenerationAttemptView): void {
  assert.ok(tour2.continuity)
  assert.equal(tour2.continuity.outfitMode, 'base')
  assert.equal(tour2.continuity.outfitCustom, '')
  assert.equal(tour2.continuity.previousOutfitMode, 'base')
  assert.equal(tour2.continuity.previousOutfitCustom, '')
  assert.equal(tour2.continuity.sameOutfit, true)
  assert.equal(tour2.continuity.previousSegmentIndex, 1)
  assert.equal(tour2.continuity.previousVersionId, tour1.versionId)
  assert.equal(tour2.continuity.referenceIncluded, false)
  assert.deepEqual(
    tour2.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
      ['reference', 'first_segment_wardrobe'],
    ],
  )
  assert.ok(!tour2.references.some((r) => r.platformVersionId === tour1.artifact!.platformVersionId))
  assert.ok(tour2.prompt.includes('【跨段服装】本段沿用第一段同一套实体衣服。'))
}

function assertSecondTourRequest(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  wardrobe: TourWardrobe,
): void {
  assert.equal(submitOperations(base), 2)
  assertTourInvocation(base, 1)
  const submitBody2 = invocationSubmitBodies(base)[1]!
  const generation2 = submitBody2.input as {
    generation: {
      resolution: string
      references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
    }
  }
  assert.equal(generation2.generation.resolution, '480p')
  assert.equal(generation2.generation.references.length, 3)
  assert.deepEqual(
    generation2.generation.references.map((reference) => reference.role),
    ['reference', 'audio_reference', 'reference'],
  )
  assert.equal(generation2.generation.references[2]!.role, 'reference')
  assert.equal(
    generation2.generation.references[2]!.sample.assetVersionId,
    wardrobe.extraction.platform_version_id,
  )
  assert.equal(generation2.generation.references[2]!.sample.digest, wardrobe.extraction.image_sha256)
  assert.equal(generation2.generation.references[2]!.sample.mediaType, 'image/png')
  assert.ok(
    !generation2.generation.references.some(
      (r) => r.sample.assetVersionId === tour1.artifact!.platformVersionId,
    ),
  )
}

async function prepareSecondTourSegment(
  base: GenerationBase,
  tour1: GenerationAttemptView,
  wardrobe: TourWardrobe,
): Promise<GenerationAttemptView> {
  const tour2 = attemptOfAttempt(await submitCurrent(base, 2, 'jmg-tour-two'))
  assert.equal(tour2.status, 'succeeded')
  assert.equal(tour2.resolution, '480p')
  assert.equal(tour2.durationSec, 22)
  assert.ok(tour2.prompt.includes(TOUR_SEGMENTS[1]!.text))
  assert.equal(tour2.prompt.includes('【换装】'), false)
  assertArtifact(tour2, { width: 496, height: 864 })
  assertSecondTourContinuity(tour2, tour1)
  assertFirstWardrobeDependency(base, tour2, tour1, wardrobe)
  assertSecondTourRequest(base, tour1, wardrobe)
  assertLatestSettled(await readBudget(base), 2, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 22,
    measured: 80,
  })
  const afterSecond = await currentTask(base)
  assert.equal(
    (segmentDeps(afterSecond, 1).first_segment_wardrobe as Record<string, unknown>)['extraction_id'],
    wardrobe.extraction.id,
  )
  assert.equal(segmentDeps(afterSecond, 2).first_segment_wardrobe, undefined)
  seedGeneratedArtifact(base, tour2)
  await reviewAndConfirmGenerated(base, 1, TOUR_SEGMENTS[1]!.text)
  return tour2
}

async function runThirdTourSegment(base: GenerationBase, tour2: GenerationAttemptView): Promise<void> {
  const tour3 = attemptOfAttempt(await submitCurrent(base, 3, 'jmg-tour-three'))
  assert.equal(tour3.status, 'succeeded')
  assert.equal(tour3.resolution, '480p')
  assert.equal(tour3.durationSec, 20)
  assert.ok(tour3.prompt.includes(TOUR_SEGMENTS[2]!.text))
  assert.ok(tour3.prompt.includes('本段唯一服装：深蓝色工装。'))
  assert.ok(!tour3.prompt.includes('【跨段服装】'))
  assert.ok(tour3.prompt.includes('深蓝色工装'))
  assertArtifact(tour3, { width: 496, height: 864 })
  assert.ok(tour3.continuity)
  assert.equal(tour3.continuity.outfitMode, 'custom')
  assert.equal(tour3.continuity.outfitCustom, '深蓝色工装')
  assert.equal(tour3.continuity.previousOutfitMode, 'base')
  assert.equal(tour3.continuity.previousOutfitCustom, '')
  assert.equal(tour3.continuity.sameOutfit, false)
  assert.equal(tour3.continuity.previousSegmentIndex, 2)
  assert.equal(tour3.continuity.previousVersionId, tour2.versionId)
  assert.equal(tour3.continuity.referenceIncluded, false)
  assert.deepEqual(
    tour3.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
  assert.equal(
    tour3.references.some((reference) => reference.label === 'first_segment_wardrobe'),
    false,
  )
  assert.equal(submitOperations(base), 3)
  assertNormalizedGenerationParameters(tour3.parameters, true)
  assertTourInvocation(base, 2)
  const submitBody3 = invocationSubmitBodies(base)[2]!
  const generation3 = submitBody3.input as {
    generation: { resolution: string; references: unknown[] }
  }
  assert.equal(generation3.generation.resolution, '480p')
  assert.equal(generation3.generation.references.length, 2)
  assertLatestSettled(await readBudget(base), 3, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 20,
    measured: 80,
  })
  assert.equal((await readBudget(base)).reconciliation.balanced, true)
}

export async function rejectShortTourProfile(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'tour-short-profile', { profileKey: GENERATION_PROFILE })
  const before = await readBudget(base)
  assert.ok(String(base.task.segments[0]!.prompt).length > 4000)
  await assertSubmitBlocked(base, 1, 'jmg-tour-short', 400, 'JM_MODEL_PARAMETERS_INVALID')
  assert.equal(submitOperations(base), 0)
  assert.deepEqual(await readBudget(base), before)
}

export async function runTourRouteScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'tour-route', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '深蓝色工装' },
    ],
    modelParameters: { draft: false, omniReferenceTaskType: 'auto' },
  })
  assert.equal(base.task.kind, 'tour')
  assert.equal(base.task.segments.length, 3)
  const { tour1, wardrobe } = await prepareFirstTourSegment(base)
  const tour2 = await prepareSecondTourSegment(base, tour1, wardrobe)
  await runThirdTourSegment(base, tour2)
}
