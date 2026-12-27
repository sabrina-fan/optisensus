import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { assertJmError, fetchGrant, createTask, taskOf, taskBody } from './jm-http-flow.mts'
import { getTourTask } from './jm-007-tour-http-flow.mts'
import { sha256Hex } from './assets-http-flow.mts'
import { processedOf } from './jm-008-reference-http-assert.mts'
import {
  copyAppearance,
  createReferenceUpload,
  createTourWithOutfits,
  freezeSegment,
  readReferences,
  referenceBodyOf,
  referenceReadGrant,
  referencesOf,
  removeReference,
  sendReferenceUpload,
  syntheticPng,
  type ReferenceBase,
  type ReferenceRole,
} from './jm-008-reference-http-flow.mts'

async function replaceTourSceneImage(base: ReferenceBase) {
  const task = await createTourWithOutfits(base)
  const read = async (id = task.id) => referencesOf(await readReferences(base, id))
  const upload = async (role: ReferenceRole, expectedVersion: number) =>
    referenceBodyOf(
      (
        await sendReferenceUpload(base, task.id, role, {
          expectedVersion,
          fileName: role + '.png',
          contentType: 'image/png',
          bytes: syntheticPng(400, 400, [20 * expectedVersion, 60, 100]),
        })
      ).response,
    )
  const first = await upload('scene_image', 2)
  assert.deepEqual(first.stale_segment_indexes, [])
  assert.equal((await read()).references.scene_image?.revision, 1)
  assert.equal(
    (
      await createReferenceUpload(base, task.id, 'scene_image', {
        fileName: 'v.mp4',
        contentType: 'video/mp4',
        byteSize: 1024,
      })
    ).status,
    400,
  )
  await upload('location', 3)
  await upload('product', 4)
  await upload('wardrobe', 5)
  const before = await read()
  const segments = (await getTourTask(base, task.id)).segments
  assert.doesNotMatch(JSON.stringify(segments), /scene_image/u)
  const changed = await upload('scene_image', 6)
  assert.deepEqual(changed.stale_segment_indexes, [])
  const current = await read()
  assert.equal(current.task_version, 7)
  assert.equal(current.references.scene_image?.revision, 2)
  const version = processedOf(current.references.scene_image!)
  assert.notEqual(
    version.platform_version_id,
    processedOf(before.references.scene_image!).platform_version_id,
  )
  return { task, read, before, segments, version }
}

export async function sceneImageScenario(base: ReferenceBase) {
  await narrationSceneImage(base)
  const { task, read, before, segments, version } = await replaceTourSceneImage(base)
  const copy = async (expectedVersion: number) =>
    (referenceBodyOf(await copyAppearance(base, task.id, { expectedVersion }), 201).task as { id: string }).id
  const id = await copy(7)
  const copied = (await read(id)).references.scene_image!
  assert.equal(copied.revision, 1)
  assert.equal(processedOf(copied).platform_version_id, version.platform_version_id)
  assertJmError(
    await removeReference(base, task.id, 'scene_image', { expectedVersion: 6 }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  const removed = referenceBodyOf(await removeReference(base, task.id, 'scene_image', { expectedVersion: 7 }))
  assert.deepEqual(removed.stale_segment_indexes, [])
  const after = await read()
  assert.equal(after.task_version, 8)
  assert.equal(after.references.scene_image?.status, 'removed')
  for (const role of ['location', 'product', 'wardrobe'] as const)
    assert.deepEqual(after.references[role], before.references[role])
  assert.deepEqual((await getTourTask(base, task.id)).segments, segments)
  assert.equal((await read(await copy(8))).references.scene_image, null)
  const grant = referenceBodyOf(await referenceReadGrant(base, id, 'scene_image')).grant as Parameters<
    typeof fetchGrant
  >[0]
  assert.equal(sha256Hex((await fetchGrant(grant)).bytes), version.sha256)
  const locked = await freezeSegment(base, await getTourTask(base, id), 2)
  assertJmError(
    await removeReference(base, id, 'scene_image', { expectedVersion: locked.version }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
  assertJmError(
    await createReferenceUpload(base, id, 'scene_image', {
      fileName: 'locked.png',
      contentType: 'image/png',
      byteSize: 1024,
    }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
}

async function narrationSceneImage(base: ReferenceBase) {
  const task = taskOf(await createTask(base.ctx, base.group, base.project.id, taskBody()), 201)
  const canvas = createCanvas(400, 400)
  canvas.getContext('2d').fillRect(0, 0, 400, 400)
  const upload = async (expectedVersion: number, contentType: string, bytes: Buffer) =>
    (
      await sendReferenceUpload(base, task.id, 'scene_image', {
        expectedVersion,
        contentType,
        fileName: 'sample.' + contentType.split('/')[1],
        bytes,
      })
    ).response
  const webp = canvas.toBuffer('image/webp')
  referenceBodyOf(await upload(1, 'image/webp', webp))
  referenceBodyOf(await upload(2, 'image/jpeg', canvas.toBuffer('image/jpeg')))
  const mismatch = await upload(3, 'image/webp', canvas.toBuffer('image/jpeg'))
  assertJmError(mismatch, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.equal(referencesOf(await readReferences(base, task.id)).task_version, 3)
}
