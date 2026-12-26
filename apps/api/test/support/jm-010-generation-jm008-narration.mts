import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertLatestSettled,
  assertNormalizedGenerationParameters,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP } from './jm-008-reference-http-assert.mts'
import { segmentDeps, syntheticPng, syntheticVideo } from './jm-008-reference-http-flow.mts'
import {
  attemptOfAttempt,
  currentTask,
  extractGeneratedTail,
  generationOf,
  generationResponseOf,
  getGeneration,
  NARRATION_SEGMENTS,
  RATE_480,
  readBudget,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
  type TailFrameView,
} from './jm-010-generation-fixtures.mts'
import {
  assertProcessedReference,
  assertSecondRequestMatches,
  attemptReference,
  reconfirmJmReferences,
  removeJmReference,
  sendReconfirmJmReferences,
  uploadJmReference,
  type UploadedReference,
} from './jm-010-generation-jm008-helpers.mts'
import {
  assertFrozenReferenceProtection,
  assertConfirmationBoundary,
  assertRestartEditable,
  assertReconfirmIsolation,
  assertStaleSubmitBlocked,
} from './jm-010-generation-jm008-narration-isolation.mts'

type ReferenceSet = {
  person: UploadedReference
  product: UploadedReference
  wardrobe: UploadedReference
}

type TaskSnapshot = Awaited<ReturnType<typeof currentTask>>

function assertDependencyVersion(
  task: TaskSnapshot,
  index: number,
  role: string,
  processed: Record<string, unknown>,
  revision: number,
): void {
  const dep = segmentDeps(task, index)[role] as Record<string, unknown>
  assert.equal(dep.revision, revision)
  assert.equal(dep.platform_version_id, processed.platform_version_id)
  assert.equal(dep.stale, false)
  assert.equal(dep.stale_reason, undefined)
}

async function uploadInitialReferences(base: GenerationBase): Promise<ReferenceSet> {
  const person = await uploadJmReference(base, 'person', {
    fileName: '人物A.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'olive' }),
    crop: PERSON_CROP,
    trim: { start: 0, duration: 2.5 },
  })
  const product = await uploadJmReference(base, 'product', {
    fileName: '产品A.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [40, 120, 200]),
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
  const wardrobe = await uploadJmReference(base, 'wardrobe', {
    fileName: '服装A.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [180, 60, 40]),
    crop: WARDROBE_CROP,
  })
  const task = await currentTask(base)
  assert.deepEqual(segmentDeps(task, 0), {})
  for (const index of [1, 2]) {
    assertDependencyVersion(task, index, 'person', person.processed, 1)
    assertDependencyVersion(task, index, 'product', product.processed, 1)
    assertDependencyVersion(task, index, 'wardrobe', wardrobe.processed, 1)
  }
  return { person, product, wardrobe }
}

async function generateAndConfirmFirstNarration(
  base: GenerationBase,
  refs: ReferenceSet,
): Promise<{ attempt: GenerationAttemptView; tail: TailFrameView }> {
  const seg1 = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-jm008-seg1'))
  assert.equal(seg1.status, 'succeeded')
  assert.equal(seg1.resolution, '720p')
  assertNormalizedGenerationParameters(seg1.parameters, false)
  assert.deepEqual(
    seg1.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['audio_reference', 'voice'],
    ],
  )
  const task = await currentTask(base)
  assert.equal(seg1.references[0]!.digest, task.media.person!.sha256)
  assert.notEqual(seg1.references[0]!.platformVersionId, refs.person.processed.platform_version_id)
  assert.equal(
    seg1.references.some((reference) => reference.label === 'product'),
    false,
  )
  assert.equal(
    seg1.references.some((reference) => reference.label === 'wardrobe'),
    false,
  )
  assert.equal(submitOperations(base), 1)
  seedGeneratedArtifact(base, seg1)
  await reviewAndConfirmGenerated(base, 0, NARRATION_SEGMENTS[0]!.text)
  const tail = await extractGeneratedTail(base, seg1.artifact!.platformVersionId)
  assert.equal(tail.cache_ready, true)
  return { attempt: seg1, tail }
}

async function replacePersonAndReconfirm(
  base: GenerationBase,
  initial: UploadedReference,
): Promise<UploadedReference> {
  const budgetBefore = await readBudget(base)
  const spentBefore = (await currentTask(base)).spent
  const personB = await uploadJmReference(base, 'person', {
    fileName: '人物B.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'teal' }),
    crop: PERSON_CROP,
    trim: { start: 0.2, duration: 2.2 },
  })
  assert.equal(personB.body.replaced, true)
  assert.equal(personB.body.changed, true)
  assert.equal(personB.reference.revision, 2)
  assert.deepEqual(personB.body.stale_segment_indexes, [1, 2])
  assert.deepEqual(personB.body.unchanged_segment_indexes, [0])
  assert.notEqual(personB.processed.platform_version_id, initial.processed.platform_version_id)
  const staleTask = await currentTask(base)
  for (const index of [1, 2]) {
    const dep = segmentDeps(staleTask, index).person as Record<string, unknown>
    assert.equal(dep.revision, 2)
    assert.equal(dep.platform_version_id, personB.processed.platform_version_id)
    assert.equal(dep.stale, true)
    assert.equal(dep.stale_reason, 'reference_replaced')
  }
  assert.deepEqual(segmentDeps(staleTask, 0), {})
  const versionBefore = staleTask.version
  const reconfirm = await reconfirmJmReferences(base)
  assert.equal(reconfirm.changed, true)
  assert.equal(reconfirm.task_version, versionBefore + 1)
  assert.deepEqual(reconfirm.confirmed_segment_indexes, [1, 2])
  assert.deepEqual(reconfirm.unchanged_segment_indexes, [0])
  const confirmedTask = await currentTask(base)
  assert.equal(confirmedTask.version, versionBefore + 1)
  for (const index of [1, 2]) {
    assertDependencyVersion(confirmedTask, index, 'person', personB.processed, 2)
  }
  assert.equal(confirmedTask.spent, spentBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  const again = await reconfirmJmReferences(base)
  assert.equal(again.changed, false)
  assert.equal(again.task_version, confirmedTask.version)
  return personB
}

function assertWardrobeRemovalDeps(
  afterRemove: TaskSnapshot,
  initial: UploadedReference,
  taskVersion: number,
): void {
  assert.equal(afterRemove.version, taskVersion + 1)
  for (const index of [1, 2]) {
    const dep = segmentDeps(afterRemove, index).wardrobe as Record<string, unknown>
    assert.equal(dep.stale, true)
    assert.equal(dep.stale_reason, 'reference_removed')
    assert.equal(dep.platform_version_id, initial.processed.platform_version_id)
  }
}

async function assertReconfirmRejectedWhileRemoved(base: GenerationBase, version: number): Promise<void> {
  const rejected = await sendReconfirmJmReferences(base, version)
  assertJmError(rejected, base.group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.match(errorMessage(rejected), /移除|重新绑定/u)
  const afterRejected = await currentTask(base)
  assert.equal(afterRejected.version, version)
  assert.equal(
    (segmentDeps(afterRejected, 1).wardrobe as Record<string, unknown>).stale_reason,
    'reference_removed',
  )
}

async function removeAndRebindWardrobe(
  base: GenerationBase,
  initial: UploadedReference,
): Promise<UploadedReference> {
  const budgetBefore = await readBudget(base)
  const spentBefore = (await currentTask(base)).spent
  const taskBefore = await currentTask(base)
  const removedResponse = await removeJmReference(base, 'wardrobe')
  assert.equal(removedResponse.status, 200, removedResponse.text)
  const removedBody = removedResponse.body as Record<string, unknown>
  assert.equal(removedBody.changed, true)
  assert.deepEqual(removedBody.stale_segment_indexes, [1, 2])
  assert.deepEqual(removedBody.unchanged_segment_indexes, [0])
  const removedRef = removedBody.reference as Record<string, unknown>
  assert.equal(removedRef.status, 'removed')
  assert.deepEqual(
    (removedRef.history as Record<string, unknown>[]).map((entry) => entry.event),
    ['bound', 'removed'],
  )
  const afterRemove = await currentTask(base)
  assertWardrobeRemovalDeps(afterRemove, initial, taskBefore.version)
  assert.equal(afterRemove.spent, spentBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  await assertReconfirmRejectedWhileRemoved(base, afterRemove.version)
  const wardrobeB = await uploadJmReference(base, 'wardrobe', {
    fileName: '服装B.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [40, 80, 180]),
    crop: WARDROBE_CROP,
  })
  assert.equal(wardrobeB.body.changed, true)
  assert.equal(wardrobeB.body.replaced, false)
  assert.equal(wardrobeB.reference.revision, 2)
  assert.deepEqual(wardrobeB.body.stale_segment_indexes, [])
  assert.deepEqual(wardrobeB.body.unchanged_segment_indexes, [0, 1, 2])
  assert.notEqual(wardrobeB.processed.platform_version_id, initial.processed.platform_version_id)
  const afterRebind = await currentTask(base)
  for (const index of [1, 2]) {
    assertDependencyVersion(afterRebind, index, 'wardrobe', wardrobeB.processed, 2)
    const dep = segmentDeps(afterRebind, index).wardrobe as Record<string, unknown>
    assert.equal('stale_reason' in dep, false)
  }
  assert.equal(afterRebind.spent, spentBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  const cleanReconfirm = await reconfirmJmReferences(base)
  assert.equal(cleanReconfirm.changed, false)
  assert.equal(cleanReconfirm.task_version, afterRebind.version)
  return wardrobeB
}

async function replaceProductAndReconfirm(
  base: GenerationBase,
  initial: UploadedReference,
): Promise<UploadedReference> {
  const budgetBefore = await readBudget(base)
  const spentBefore = (await currentTask(base)).spent
  const productB = await uploadJmReference(base, 'product', {
    fileName: '产品B.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [20, 170, 110]),
    crop: { x: 40, y: 30, width: 300, height: 220 },
  })
  assert.equal(productB.body.replaced, true)
  assert.equal(productB.reference.revision, 2)
  assert.deepEqual(productB.body.stale_segment_indexes, [1, 2])
  assert.notEqual(productB.processed.platform_version_id, initial.processed.platform_version_id)
  const staleTask = await currentTask(base)
  for (const index of [1, 2]) {
    const dep = segmentDeps(staleTask, index).product as Record<string, unknown>
    assert.equal(dep.revision, 2)
    assert.equal(dep.stale, true)
    assert.equal(dep.stale_reason, 'reference_replaced')
  }
  assert.equal(spentBefore, staleTask.spent)
  assert.deepEqual(await readBudget(base), budgetBefore)
  const reconfirm = await reconfirmJmReferences(base)
  assert.equal(reconfirm.changed, true)
  assert.deepEqual(reconfirm.confirmed_segment_indexes, [1, 2])
  const confirmedTask = await currentTask(base)
  for (const index of [1, 2]) {
    assertDependencyVersion(confirmedTask, index, 'product', productB.processed, 2)
  }
  assert.equal(confirmedTask.spent, spentBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  return productB
}

function assertSecondAttemptReferences(
  attempt: GenerationAttemptView,
  refs: ReferenceSet,
  tail: TailFrameView,
): void {
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.resolution, '480p')
  assert.equal(attempt.aspectRatio, '9:16')
  assert.equal(attempt.durationSec, 6)
  assertNormalizedGenerationParameters(attempt.parameters, true)
  assert.deepEqual(
    attempt.references.map((reference) => [reference.role, reference.label]),
    [
      ['reference', 'person'],
      ['reference', 'tail_frame'],
      ['audio_reference', 'voice'],
      ['reference', 'product'],
      ['reference', 'wardrobe'],
    ],
  )
  assertProcessedReference(attemptReference(attempt, 'person'), refs.person.processed, 2)
  assertProcessedReference(attemptReference(attempt, 'product'), refs.product.processed, 2)
  assertProcessedReference(attemptReference(attempt, 'wardrobe'), refs.wardrobe.processed, 2)
  const tailRef = attemptReference(attempt, 'tail_frame')
  assert.equal(tailRef.role, 'reference')
  assert.equal(tailRef.digest, tail.cache!.image_sha256)
  assert.equal(tailRef.mediaType, 'image/png')
  assert.ok(tailRef.platformVersionId.length > 0)
}

async function assertSecondPersistence(
  base: GenerationBase,
  attempt: GenerationAttemptView,
  refs: ReferenceSet,
): Promise<void> {
  assertLatestSettled(await readBudget(base), 2, {
    resolution: '480p',
    mode: 'draft',
    estimated: RATE_480 * 6,
    measured: 80,
  })
  const budget = await readBudget(base)
  assert.equal(requestsOf(budget, 2).length, 1)
  assert.equal(budget.reconciliation.balanced, true)
  const task = await currentTask(base)
  assert.deepEqual(segmentDeps(task, 0), {})
  assertDependencyVersion(task, 1, 'person', refs.person.processed, 2)
  assertDependencyVersion(task, 1, 'product', refs.product.processed, 2)
  assertDependencyVersion(task, 1, 'wardrobe', refs.wardrobe.processed, 2)
  assert.equal(segmentDeps(task, 1).first_segment_wardrobe, undefined)
  assert.ok(task.spent > 0)
  const readBack = generationOf(await getGeneration(base))
  assert.equal(readBack.attempts.length, 2)
  const persisted = readBack.attempts.find((item) => item.attemptId === attempt.attemptId)
  assert.ok(persisted)
  assert.deepEqual(persisted.references, attempt.references)
}

async function generateSecondNarration(
  base: GenerationBase,
  refs: ReferenceSet,
  tail: TailFrameView,
): Promise<GenerationAttemptView> {
  const response = generationResponseOf(await submitCurrent(base, 2, 'jmg-jm008-seg2'))
  assert.equal(response.replayed, false)
  const attempt = response.attempt!
  assertSecondAttemptReferences(attempt, refs, tail)
  assertSecondRequestMatches(base, attempt)
  await assertSecondPersistence(base, attempt, refs)
  return attempt
}

export async function runNarrationReferenceScenario(env: ApiHttpTestEnvironment): Promise<void> {
  for (const role of ['person', 'product', 'wardrobe'] as const) await staleBeforeFirst(env, role)
  const base = await narrationBase(env, 'jm008-narr-refs', { segments: NARRATION_SEGMENTS })
  const initial = await uploadInitialReferences(base)
  const person = await replacePersonAndReconfirm(base, initial.person)
  const wardrobe = await removeAndRebindWardrobe(base, initial.wardrobe)
  const product = await replaceProductAndReconfirm(base, initial.product)
  const refs: ReferenceSet = { person, product, wardrobe }
  const { tail } = await generateAndConfirmFirstNarration(base, refs)
  await assertFrozenReferenceProtection(base, 1)
  await generateSecondNarration(base, refs, tail)
  await assertFrozenReferenceProtection(base)
  await assertReconfirmIsolation(base)
  await assertRestartEditable(base, env)
}

async function staleBeforeFirst(env: ApiHttpTestEnvironment, role: 'person' | 'product' | 'wardrobe') {
  const base = await narrationBase(env, 'jm008-stale-' + role, { segments: NARRATION_SEGMENTS })
  const refs = await uploadInitialReferences(base)
  if (role === 'wardrobe') {
    assert.equal((await removeJmReference(base, role)).status, 200)
  } else if (role === 'person') {
    await uploadJmReference(base, role, {
      fileName: '人物B.mp4',
      contentType: 'video/mp4',
      bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'teal' }),
      crop: PERSON_CROP,
    })
  } else {
    await uploadJmReference(base, role, {
      fileName: '产品B.png',
      contentType: 'image/png',
      bytes: syntheticPng(800, 600, [20, 170, 110]),
      crop: { x: 40, y: 30, width: 300, height: 220 },
    })
  }
  await generateAndConfirmFirstNarration(base, refs)
  if (role === 'person') await assertStaleSubmitBlocked(base, 'jmg-jm008-stale-person', /人物.*重新确认/u)
  if (role === 'product') await assertStaleSubmitBlocked(base, 'jmg-jm008-stale-product', /产品.*重新确认/u)
  if (role === 'wardrobe') await assertStaleSubmitBlocked(base, 'jmg-jm008-stale-removed', /移除|重新绑定/u)
  else await assertConfirmationBoundary(base, env, role, refs[role].processed.platform_version_id)
}
