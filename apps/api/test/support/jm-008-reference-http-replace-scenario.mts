import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage, getTourTask } from './jm-007-tour-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP, processedOf } from './jm-008-reference-http-assert.mts'
import {
  savePrompts,
  attachReference,
  createReferenceUpload,
  completeReferenceUpload,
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

type VersionedSetup = ReplaceSetup & { version: number }

async function freezeSecondSegment(base: ReferenceBase, setup: ReplaceSetup): Promise<VersionedSetup> {
  const beforeFreeze = await getTourTask(base, setup.task.id)
  assert.equal(beforeFreeze.version, 6)
  const frozen = await freezeSegment(base, beforeFreeze, 2)
  const version = frozen.version
  assert.ok(version > 6)
  return { ...setup, version }
}

async function assertFrozenPersonBlocked(base: ReferenceBase, state: VersionedSetup): Promise<void> {
  const blockedPerson = await createReferenceUpload(base, state.task.id, 'person', {
    fileName: '人物B.mp4',
    contentType: 'video/mp4',
    byteSize: state.personB.length,
  })
  assertJmError(blockedPerson, base.group, 409, 'JM_TASK_LOCKED')
  assert.match(errorMessage(blockedPerson), /在当前任务重新制作/u)
  assert.match(errorMessage(blockedPerson), /原视频会保留/u)
  const afterBlocked = referencesOf(await readReferences(base, state.task.id))
  assert.equal(afterBlocked.task_version, state.version)
  assert.equal(
    processedOf(afterBlocked.references.person as Record<string, unknown>).platform_version_id,
    state.personVersion,
  )
  assert.equal((afterBlocked.references.person as Record<string, unknown>).revision, 1)
}

type ReplaceState = VersionedSetup & { wardrobeBProcessed: unknown }

async function replaceWardrobeReference(base: ReferenceBase, state: VersionedSetup): Promise<ReplaceState> {
  const replaceWardrobe = await sendReferenceUpload(base, state.task.id, 'wardrobe', {
    expectedVersion: state.version,
    fileName: '服装B.png',
    contentType: 'image/png',
    bytes: state.wardrobeB,
    crop: WARDROBE_CROP,
  })
  const replaceWardrobeBody = referenceBodyOf(replaceWardrobe.response, 200)
  assert.equal(replaceWardrobeBody.changed, true)
  assert.equal(replaceWardrobeBody.replaced, true)
  assert.equal(replaceWardrobeBody.task_version, state.version + 1)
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
  assert.equal(afterReplace.version, state.version + 1)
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
    expectedVersion: state.version + 1,
  })
  const removeBody = referenceBodyOf(removeWardrobe, 200)
  assert.equal(removeBody.changed, true)
  assert.equal(removeBody.task_version, state.version + 2)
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
  assert.equal(refsAfterRemove.task_version, state.version + 2)
  assert.equal((refsAfterRemove.references.wardrobe as Record<string, unknown>).status, 'removed')
  assertJmError(
    await referenceReadGrant(base, state.task.id, 'wardrobe'),
    base.group,
    404,
    'JM_REFERENCE_NOT_FOUND',
  )
  assertJmError(
    await removeReference(base, state.task.id, 'wardrobe', { expectedVersion: state.version + 2 }),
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
}

async function assertLockedStyle(base: ReferenceBase, state: VersionedSetup) {
  const { task, version: expectedVersion } = state
  const current = await getTourTask(base, task.id)
  const sameStyle = {
    expectedVersion,
    wardrobe: current.wardrobe,
    shooting_mode: current.shooting_mode,
    edits: current.segments.map((segment, index) => ({
      index: index + 1,
      text: segment.prompt_override ?? '',
    })),
  }
  assert.equal((await savePrompts(base, task.id, sameStyle)).status, 200)
  for (const update of [
    { wardrobe: '新服装' },
    { shooting_mode: current.shooting_mode === 'tripod' ? 'selfie' : 'tripod' },
  ]) {
    assertJmError(
      await savePrompts(base, task.id, {
        ...sameStyle,
        ...update,
        edits: [{ index: 1, text: '不能部分写入' }],
      }),
      base.group,
      409,
      'JM_TASK_LOCKED',
    )
  }
}

async function assertLockedReferences(base: ReferenceBase, state: VersionedSetup, uploadId: string) {
  const { task, version: expectedVersion } = state
  const before = referencesOf(await readReferences(base, task.id))
  const holds = structuredClone(base.platform.holdEvents)
  await assertFrozenPersonBlocked(base, state)
  await assertLockedStyle(base, state)
  for (const role of ['person', 'product', 'wardrobe']) {
    assertJmError(
      await attachReference(base, task.id, role, {
        expectedVersion,
        platformVersionId: state.wardrobeAProcessed,
      }),
      base.group,
      409,
      'JM_TASK_LOCKED',
    )
  }
  assertJmError(
    await removeReference(base, task.id, 'person', { expectedVersion }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
  assertJmError(
    await completeReferenceUpload(base, task.id, 'product', uploadId, {
      expectedVersion,
      sha256: sha256Hex(state.wardrobeB),
    }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
  const same = referenceBodyOf(
    await attachReference(base, task.id, 'person', {
      expectedVersion,
      platformVersionId: state.personVersion,
    }),
    200,
  )
  assert.equal(same.changed, false)
  assert.deepEqual(referencesOf(await readReferences(base, task.id)), before)
  assert.deepEqual(base.platform.holdEvents, holds)
  assert.equal((await getTourTask(base, task.id)).version, expectedVersion)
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
  const replaced = await replaceWardrobeReference(base, { ...setup, version: 4 })
  await assertWardrobeReplacementEffects(base, replaced)
  await removeWardrobeReference(base, replaced)
  await assertWardrobeRemoved(base, replaced)
  const pending = await createReferenceUpload(base, setup.task.id, 'product', {
    fileName: '产品.png',
    contentType: 'image/png',
    byteSize: setup.wardrobeB.length,
  })
  assert.equal(pending.status, 201)
  const { upload } = pending.body as {
    upload: { uploadId: string; partSizeBytes: number; uploadGrant: { url: string } }
  }
  for (const [i, bytes] of splitParts(setup.wardrobeB, upload.partSizeBytes).entries()) {
    const put = await putPart(upload.uploadGrant.url, i + 1, bytes, 'image/png')
    assert.ok(put.status >= 200 && put.status < 300)
  }
  const frozen = await freezeSecondSegment(base, setup)
  await assertLockedReferences(base, frozen, upload.uploadId)
  const second = await setupSecondReplaceTask(base, setup)
  await assertSecondTaskAttachAndRemoval(base, second)
}
