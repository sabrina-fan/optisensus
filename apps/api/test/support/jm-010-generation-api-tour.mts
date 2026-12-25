import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertArtifact,
  assertLatestSettled,
  assertSubmitBlocked,
  submitCurrent,
  tourBase,
} from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  invocationSubmitBodies,
  RATE_480,
  readBudget,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

async function runTourFirstSegment(base: GenerationBase): Promise<GenerationAttemptView> {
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
  assert.deepEqual(
    tour1.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
  assert.equal(submitOperations(base), 1)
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
  return tour1
}

async function runTourSecondSegment(
  base: GenerationBase,
  tour1: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  const tour2 = attemptOfAttempt(await submitCurrent(base, 2, 'jmg-tour-two'))
  assert.equal(tour2.status, 'succeeded')
  assert.equal(tour2.resolution, '480p')
  assert.equal(tour2.durationSec, 22)
  assert.ok(tour2.prompt.includes(TOUR_SEGMENTS[1]!.text))
  assert.equal(tour2.prompt.includes('【换装】'), false)
  assertArtifact(tour2, { width: 496, height: 864 })
  assert.ok(tour2.continuity)
  assert.equal(tour2.continuity.outfitMode, 'base')
  assert.equal(tour2.continuity.outfitCustom, '')
  assert.equal(tour2.continuity.previousOutfitMode, 'base')
  assert.equal(tour2.continuity.previousOutfitCustom, '')
  assert.equal(tour2.continuity.sameOutfit, true)
  assert.equal(tour2.continuity.previousSegmentIndex, 1)
  assert.equal(tour2.continuity.previousVersionId, tour1.versionId)
  assert.equal(tour2.continuity.referenceIncluded, true)
  assert.deepEqual(
    tour2.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
      ['reference', 'previous_segment'],
    ],
  )
  const previousRef = tour2.references[2]!
  assert.equal(previousRef.platformVersionId, tour1.artifact!.platformVersionId)
  assert.equal(previousRef.digest, tour1.artifact!.digest)
  assert.equal(previousRef.mediaType, 'video/mp4')
  assert.equal(previousRef.segmentIndex, 1)
  assert.equal(submitOperations(base), 2)
  const submitBody2 = invocationSubmitBodies(base)[1]!
  const generation2 = submitBody2.input as {
    generation: {
      resolution: string
      references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
    }
  }
  assert.equal(generation2.generation.resolution, '480p')
  assert.equal(generation2.generation.references.length, 3)
  assert.equal(generation2.generation.references[2]!.role, 'reference')
  assert.equal(generation2.generation.references[2]!.sample.assetVersionId, tour1.artifact!.platformVersionId)
  assert.equal(generation2.generation.references[2]!.sample.digest, tour1.artifact!.digest)
  assertLatestSettled(await readBudget(base), 2, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 22,
    measured: 80,
  })
  seedGeneratedArtifact(base, tour2)
  await reviewAndConfirmGenerated(base, 1, TOUR_SEGMENTS[1]!.text)
  return tour2
}

async function runTourThirdSegment(base: GenerationBase, tour2: GenerationAttemptView): Promise<void> {
  const tour3 = attemptOfAttempt(await submitCurrent(base, 3, 'jmg-tour-three'))
  assert.equal(tour3.status, 'succeeded')
  assert.equal(tour3.resolution, '480p')
  assert.equal(tour3.durationSec, 20)
  assert.ok(tour3.prompt.includes(TOUR_SEGMENTS[2]!.text))
  assert.ok(tour3.prompt.includes('【换装】'))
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
  assert.equal(submitOperations(base), 3)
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

export async function runTourRouteScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'tour-route', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '深蓝色工装' },
    ],
  })
  assert.equal(base.task.kind, 'tour')
  assert.equal(base.task.segments.length, 3)
  const tour1 = await runTourFirstSegment(base)
  const tour2 = await runTourSecondSegment(base, tour1)
  await runTourThirdSegment(base, tour2)
}
