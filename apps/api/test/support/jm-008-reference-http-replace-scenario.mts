import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage, getTourTask } from './jm-007-tour-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP, processedOf } from './jm-008-reference-http-assert.mts'
import {
  attachReference,
  createTourWithOutfits,
  freezeSegment,
  readReferences,
  referenceBodyOf,
  referenceReadGrant,
  referencesOf,
  removeReference,
  segmentDeps,
  sendReferenceUpload,
  syntheticPng,
  syntheticVideo,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'

type ReplaceSetup = {
  task: JmTaskView
  personA: Buffer
  personB: Buffer
  personVersion: unknown
  wardrobeB: Buffer
  wardrobeAProcessed: unknown
}

async function setupReplaceScenario(base: ReferenceBase): Promise<ReplaceSetup> {
  const task = await createTourWithOutfits(base)
  const personA = syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'olive' })
  const personB = syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'purple' })
  const personUpload = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 2,
    fileName: '人物A.mp4',
    contentType: 'video/mp4',
    bytes: personA,
    crop: PERSON_CROP,
  })
  const personRef = referenceBodyOf(personUpload.response, 200).reference as Record<string, unknown>
  const personVersion = processedOf(personRef).platform_version_id

  const wardrobeA = syntheticPng(400, 400, [180, 60, 40])
  const wardrobeB = syntheticPng(400, 400, [60, 80, 180])
  const wardrobeUpload = await sendReferenceUpload(base, task.id, 'wardrobe', {
    expectedVersion: 3,
    fileName: '服装A.png',
    contentType: 'image/png',
    bytes: wardrobeA,
    crop: WARDROBE_CROP,
  })
  const wardrobeRef = referenceBodyOf(wardrobeUpload.response, 200).reference as Record<string, unknown>
  const wardrobeAProcessed = processedOf(wardrobeRef).platform_version_id
  assert.equal(processedOf(wardrobeRef).width, 320)
  return { task, personA, personB, personVersion, wardrobeB, wardrobeAProcessed }
}

type ReplaceFrozen = ReplaceSetup & { frozenVersion: number }

async function freezeSecondSegment(base: ReferenceBase, setup: ReplaceSetup): Promise<ReplaceFrozen> {
  const beforeFreeze = await getTourTask(base, setup.task.id)
  assert.equal(beforeFreeze.version, 4)
  const frozen = await freezeSegment(base, beforeFreeze, 2)
  const frozenVersion = frozen.version
  assert.ok(frozenVersion > 4)
  return { ...setup, frozenVersion }
}

async function assertFrozenPersonBlocked(base: ReferenceBase, state: ReplaceFrozen): Promise<void> {
  const blockedPerson = await sendReferenceUpload(base, state.task.id, 'person', {
    expectedVersion: state.frozenVersion,
    fileName: '人物B.mp4',
    contentType: 'video/mp4',
    bytes: state.personB,
    crop: PERSON_CROP,
  })
  assertJmError(blockedPerson.response, base.group, 409, 'JM_TASK_LOCKED')
  assert.match(errorMessage(blockedPerson.response), /在当前任务重新制作/u)
  assert.match(errorMessage(blockedPerson.response), /原视频会保留/u)
  const afterBlocked = referencesOf(await readReferences(base, state.task.id))
  assert.equal(afterBlocked.task_version, state.frozenVersion)
  assert.equal(
    processedOf(afterBlocked.references.person as Record<string, unknown>).platform_version_id,
    state.personVersion,
  )
  assert.equal((afterBlocked.references.person as Record<string, unknown>).revision, 1)
}

type ReplaceState = ReplaceFrozen & { wardrobeBProcessed: unknown }

async function replaceWardrobeReference(base: ReferenceBase, state: ReplaceFrozen): Promise<ReplaceState> {
  const replaceWardrobe = await sendReferenceUpload(base, state.task.id, 'wardrobe', {
    expectedVersion: state.frozenVersion,
    fileName: '服装B.png',
    contentType: 'image/png',
    bytes: state.wardrobeB,
    crop: WARDROBE_CROP,
  })
  const replaceWardrobeBody = referenceBodyOf(replaceWardrobe.response, 200)
  assert.equal(replaceWardrobeBody.changed, true)
  assert.equal(replaceWardrobeBody.replaced, true)
  assert.equal(replaceWardrobeBody.task_version, state.frozenVersion + 1)
  assert.deepEqual(replaceWardrobeBody.stale_segment_indexes, [1])
  assert.deepEqual(replaceWardrobeBody.unchanged_segment_indexes, [0, 2])
  const wardrobeRef2 = replaceWardrobeBody.reference as Record<string, unknown>
  assert.equal(wardrobeRef2.revision, 2)
  const wardrobeBProcessed = processedOf(wardrobeRef2).platform_version_id
  assert.notEqual(wardrobeBProcessed, state.wardrobeAProcessed)
  const wardrobeHistory = wardrobeRef2.history as Record<string, unknown>[]
  assert.deepEqual(
    wardrobeHistory.map((entry) => entry.event),
    ['bound', 'replaced'],
  )
  assert.equal(wardrobeHistory[1]!.previous_revision, 1)
  assert.equal(wardrobeHistory[1]!.platform_version_id, wardrobeBProcessed)
  assert.deepEqual(wardrobeHistory[1]!.stale_segment_indexes, [1])
  return { ...state, wardrobeBProcessed }
}

async function assertWardrobeReplacementEffects(base: ReferenceBase, state: ReplaceState): Promise<void> {
  const afterReplace = await getTourTask(base, state.task.id)
  assert.equal(afterReplace.version, state.frozenVersion + 1)
  const seg1Wardrobe = segmentDeps(afterReplace, 1).wardrobe as Record<string, unknown>
  assert.equal(seg1Wardrobe.revision, 2)
  assert.equal(seg1Wardrobe.platform_version_id, state.wardrobeBProcessed)
  assert.equal(seg1Wardrobe.stale, true)
  assert.equal(seg1Wardrobe.stale_reason, 'reference_replaced')
  assert.equal(segmentDeps(afterReplace, 2).wardrobe, undefined)
  const seg2Person = segmentDeps(afterReplace, 2).person as Record<string, unknown>
  assert.equal(seg2Person.revision, 1)
  assert.equal(seg2Person.platform_version_id, state.personVersion)
  assert.equal(seg2Person.stale, false)
  assert.equal(afterReplace.budget, 300)
  assert.equal(afterReplace.spent, 0)
}

async function removeWardrobeReference(base: ReferenceBase, state: ReplaceState): Promise<void> {
  const removeWardrobe = await removeReference(base, state.task.id, 'wardrobe', {
    expectedVersion: state.frozenVersion + 1,
  })
  const removeBody = referenceBodyOf(removeWardrobe, 200)
  assert.equal(removeBody.changed, true)
  assert.equal(removeBody.task_version, state.frozenVersion + 2)
  assert.deepEqual(removeBody.stale_segment_indexes, [1])
  assert.deepEqual(removeBody.unchanged_segment_indexes, [0, 2])
  const removedRef = removeBody.reference as Record<string, unknown>
  assert.equal(removedRef.status, 'removed')
  assert.equal(removedRef.revision, 2)
  assert.deepEqual(
    (removedRef.history as Record<string, unknown>[]).map((entry) => entry.event),
    ['bound', 'replaced', 'removed'],
  )
}

async function assertWardrobeRemoved(base: ReferenceBase, state: ReplaceState): Promise<void> {
  const refsAfterRemove = referencesOf(await readReferences(base, state.task.id))
  assert.equal(refsAfterRemove.task_version, state.frozenVersion + 2)
  assert.equal((refsAfterRemove.references.wardrobe as Record<string, unknown>).status, 'removed')
  assertJmError(
    await referenceReadGrant(base, state.task.id, 'wardrobe'),
    base.group,
    404,
    'JM_REFERENCE_NOT_FOUND',
  )
  assertJmError(
    await removeReference(base, state.task.id, 'wardrobe', { expectedVersion: state.frozenVersion + 2 }),
    base.group,
    404,
    'JM_REFERENCE_NOT_FOUND',
  )
  const afterRemove = await getTourTask(base, state.task.id)
  const seg1Removed = segmentDeps(afterRemove, 1).wardrobe as Record<string, unknown>
  assert.equal(seg1Removed.stale, true)
  assert.equal(seg1Removed.stale_reason, 'reference_removed')
  assert.equal(seg1Removed.platform_version_id, state.wardrobeBProcessed)
  assert.equal(afterRemove.spent, 0)

  assertJmError(
    await removeReference(base, state.task.id, 'person', { expectedVersion: state.frozenVersion + 2 }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
}

type SecondTaskState = {
  task2: JmTaskView
  p2Processed: string
}

async function setupSecondReplaceTask(base: ReferenceBase, setup: ReplaceSetup): Promise<SecondTaskState> {
  const task2 = await createTourWithOutfits(base)
  const p1 = await sendReferenceUpload(base, task2.id, 'person', {
    expectedVersion: 2,
    fileName: '人物A.mp4',
    contentType: 'video/mp4',
    bytes: setup.personA,
    crop: PERSON_CROP,
  })
  assert.equal(referenceBodyOf(p1.response, 200).task_version, 3)
  const p2 = await sendReferenceUpload(base, task2.id, 'person', {
    expectedVersion: 3,
    fileName: '人物B.mp4',
    contentType: 'video/mp4',
    bytes: setup.personB,
    crop: PERSON_CROP,
  })
  const p2Body = referenceBodyOf(p2.response, 200)
  assert.equal(p2Body.task_version, 4)
  assert.equal(p2Body.replaced, true)
  assert.deepEqual(p2Body.stale_segment_indexes, [1, 2])
  assert.deepEqual(p2Body.unchanged_segment_indexes, [0])
  const p2Ref = p2Body.reference as Record<string, unknown>
  assert.equal(p2Ref.revision, 2)
  const p2Processed = processedOf(p2Ref).platform_version_id as string
  const t2AfterP2 = await getTourTask(base, task2.id)
  assert.equal((segmentDeps(t2AfterP2, 1).person as Record<string, unknown>).stale, true)
  assert.equal((segmentDeps(t2AfterP2, 2).person as Record<string, unknown>).stale, true)
  assert.equal(t2AfterP2.spent, 0)
  return { task2, p2Processed }
}

async function assertSecondTaskAttachAndRemoval(base: ReferenceBase, second: SecondTaskState): Promise<void> {
  const attachSame = await attachReference(base, second.task2.id, 'person', {
    expectedVersion: 4,
    platformVersionId: second.p2Processed,
  })
  const attachSameBody = referenceBodyOf(attachSame, 200)
  assert.equal(attachSameBody.changed, false)
  assert.equal(attachSameBody.replaced, false)
  assert.equal(attachSameBody.task_version, 4)
  assert.deepEqual(attachSameBody.stale_segment_indexes, [])
  assert.deepEqual(attachSameBody.unchanged_segment_indexes, [])

  const removedPerson = await removeReference(base, second.task2.id, 'person', { expectedVersion: 4 })
  const removedPersonBody = referenceBodyOf(removedPerson, 200)
  assert.equal(removedPersonBody.task_version, 5)
  assert.deepEqual(removedPersonBody.stale_segment_indexes, [1, 2])
  assert.deepEqual(removedPersonBody.unchanged_segment_indexes, [0])
  const removedPersonRef = removedPersonBody.reference as Record<string, unknown>
  assert.equal(removedPersonRef.status, 'removed')
  const removedPersonHistory = removedPersonRef.history as Record<string, unknown>[]
  assert.deepEqual(
    removedPersonHistory.map((entry) => entry.event),
    ['bound', 'replaced', 'removed'],
  )
  assert.equal(removedPersonHistory[1]!.platform_version_id, second.p2Processed)
  assertJmError(
    await removeReference(base, second.task2.id, 'person', { expectedVersion: 5 }),
    base.group,
    404,
    'JM_REFERENCE_NOT_FOUND',
  )
  const t2AfterRemove = await getTourTask(base, second.task2.id)
  assert.equal(
    (segmentDeps(t2AfterRemove, 1).person as Record<string, unknown>).stale_reason,
    'reference_removed',
  )
  assert.equal(
    (segmentDeps(t2AfterRemove, 2).person as Record<string, unknown>).stale_reason,
    'reference_removed',
  )
  assert.equal(t2AfterRemove.spent, 0)
}

export async function replaceReferenceScenario(base: ReferenceBase): Promise<void> {
  const setup = await setupReplaceScenario(base)
  const frozen = await freezeSecondSegment(base, setup)
  await assertFrozenPersonBlocked(base, frozen)
  const replaced = await replaceWardrobeReference(base, frozen)
  await assertWardrobeReplacementEffects(base, replaced)
  await removeWardrobeReference(base, replaced)
  await assertWardrobeRemoved(base, replaced)
  const second = await setupSecondReplaceTask(base, setup)
  await assertSecondTaskAttachAndRemoval(base, second)
}
