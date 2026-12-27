import assert from 'node:assert/strict'
import { submitCurrent } from './jm-010-generation-api-checks.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP, sourceOf } from './jm-008-reference-http-assert.mts'
import { segmentDeps, syntheticPng, syntheticVideo } from './jm-008-reference-http-flow.mts'
import {
  attemptOfAttempt,
  currentTask,
  extractTourWardrobe,
  generationOf,
  getGeneration,
  readBudget,
  readTailFrame,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import {
  assertProcessedReference,
  uploadJmReference,
  type UploadedReference,
} from './jm-010-generation-jm008-helpers.mts'

export type TourReferenceSet = {
  person: UploadedReference
  product: UploadedReference
  location: UploadedReference
  wardrobe: UploadedReference
}

export type TourWardrobeResult = Awaited<ReturnType<typeof extractTourWardrobe>>

export const WARDROBE_CROP_A = { x: 48, y: 220, width: 400, height: 400 }
export const WARDROBE_CROP_B = { x: 60, y: 200, width: 360, height: 360 }
export const WARDROBE_CROP_C = { x: 40, y: 240, width: 340, height: 340 }

export function tourOutfits(): { outfit_mode: string; outfit_custom?: string }[] {
  return [
    { outfit_mode: 'base' },
    { outfit_mode: 'base' },
    { outfit_mode: 'custom', outfit_custom: '深蓝色工装' },
  ]
}

export async function uploadTourReferences(base: GenerationBase): Promise<TourReferenceSet> {
  const person = await uploadJmReference(base, 'person', {
    fileName: '带看人物.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'olive' }),
    crop: PERSON_CROP,
    trim: { start: 0, duration: 2.5 },
  })
  const product = await uploadJmReference(base, 'product', {
    fileName: '带看产品.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [40, 120, 200]),
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
  const location = await uploadJmReference(base, 'location', {
    fileName: '带看场地.png',
    contentType: 'image/png',
    bytes: syntheticPng(640, 480, [72, 100, 179]),
    crop: { x: 30, y: 40, width: 320, height: 300 },
  })
  const wardrobe = await uploadJmReference(base, 'wardrobe', {
    fileName: '带看服装.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [180, 60, 40]),
    crop: WARDROBE_CROP,
  })
  const task = await currentTask(base)
  assert.deepEqual(Object.keys(segmentDeps(task, 0)).sort(), ['location', 'product'])
  for (const [index, role, entry] of [
    [0, 'product', product],
    [0, 'location', location],
    [1, 'location', location],
    [2, 'location', location],
    [1, 'person', person],
    [1, 'product', product],
    [1, 'wardrobe', wardrobe],
    [2, 'person', person],
    [2, 'product', product],
  ] as const) {
    const dep = segmentDeps(task, index)[role] as Record<string, unknown>
    assert.equal(dep.revision, 1)
    assert.equal(dep.platform_version_id, entry.processed.platform_version_id)
    assert.equal(dep.stale, false)
  }
  assert.equal(segmentDeps(task, 2).wardrobe, undefined)
  return { person, product, wardrobe, location }
}

export async function generateFirstTourSegment(
  base: GenerationBase,
  person: UploadedReference,
  key = 'jmg-jm008-tour-first',
): Promise<GenerationAttemptView> {
  const tour1 = attemptOfAttempt(await submitCurrent(base, 1, key))
  assert.equal(tour1.status, 'succeeded')
  assert.equal(tour1.resolution, '480p')
  assert.equal(tour1.durationSec, 24)
  assert.equal(tour1.aspectRatio, '9:16')
  assert.equal(tour1.continuity, null)
  assert.equal(tour1.artifact?.width, 496)
  assert.equal(tour1.artifact?.height, 864)
  assert.deepEqual(
    tour1.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
      ['reference', 'product'],
      ['reference', 'location'],
    ],
  )
  const task = await currentTask(base)
  const first = tour1.references[0]!
  assertProcessedReference(first, person.processed, 1)
  assert.equal(first.referenceRevision, person.reference.revision)
  assert.ok(base.platform.isHeld(first.platformVersionId, first.holderId!))
  assert.notEqual(first.digest, task.media.person!.sha256)
  assert.notEqual(first.digest, person.sha256)
  assert.notEqual(first.platformVersionId, sourceOf(person.reference).platform_version_id)
  for (const [index, role] of [
    [2, 'product'],
    [3, 'location'],
  ] as const) {
    const dep = segmentDeps(task, 0)[role] as Record<string, unknown>
    assert.equal(tour1.references[index]!.platformVersionId, dep.platform_version_id)
    assert.equal(tour1.references[index]!.referenceRevision, dep.revision)
  }
  assert.ok(tour1.prompt.includes('场地参考只用于实际布局、材质和光线；镜头不脱离人物。'))
  assert.ok(
    tour1.prompt.includes('产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。'),
  )
  assert.equal(submitOperations(base), 1)
  seedGeneratedArtifact(base, tour1)
  await reviewAndConfirmGenerated(base, 0, TOUR_SEGMENTS[0]!.text)
  const tail = await readTailFrame(base)
  assert.equal(tail.source?.sha256, tour1.artifact!.digest)
  assert.equal(tail.source?.width, 496)
  assert.equal(tail.source?.height, 864)
  assert.equal(tail.source?.content_type, 'video/mp4')
  assert.equal(tail.cache_ready, false)
  return tour1
}

export async function assertTourStaleBlocked(
  base: GenerationBase,
  segmentIndex: number,
  key: string,
  pattern: RegExp,
): Promise<void> {
  const before = {
    version: (await currentTask(base)).version,
    budget: await readBudget(base),
    submits: submitOperations(base),
    attempts: generationOf(await getGeneration(base)).attempts.length,
  }
  const response = await submitCurrent(base, segmentIndex, key)
  assertJmError(response, base.group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.match(errorMessage(response), pattern)
  assert.equal((await currentTask(base)).version, before.version)
  assert.deepEqual(await readBudget(base), before.budget)
  assert.equal(submitOperations(base), before.submits)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, before.attempts)
}

export function assertLibraryPortrait(base: GenerationBase, attempt: GenerationAttemptView) {
  const person = attempt.references[0]!
  const media = base.task.media.person!
  assert.equal(person.label, 'person')
  assert.equal(person.cropVersion, 'head-motion-face-v1')
  const holderId = 'jm-portrait:' + attempt.attemptId
  assert.ok(person.sourceVersionId)
  assert.equal(base.platform.version(person.sourceVersionId)?.sha256, media.sha256)
  assert.notEqual(person.platformVersionId, person.sourceVersionId)
  assert.notEqual(person.digest, media.sha256)
  const asset = base.platform.version(person.platformVersionId)
  assert.ok(asset)
  assert.equal(asset.sha256, person.digest)
  assert.equal(asset.contentType, person.mediaType)
  assert.equal(asset.ownerNamespace, base.group.namespace)
  assert.deepEqual(
    base.platform.holdEvents.filter((e) => e.holderId === holderId).map((e) => [e.action, e.versionId]),
    [
      ['acquire', person.platformVersionId],
      ['release', person.platformVersionId],
    ],
  )
  return asset.sha256
}
