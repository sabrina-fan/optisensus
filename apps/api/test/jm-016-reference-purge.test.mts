import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha256Hex } from './support/assets-http-flow.mts'
import { assertJmError, fetchGrant, grantOf } from './support/jm-http-flow.mts'
import { processedOf } from './support/jm-008-reference-http-assert.mts'
import { startApiHttpTestEnvironment, createTestFlowContext } from './support/api-http-test-env.mts'
import {
  referenceReadGrant,
  copyAppearance,
  removeReference,
  referenceBase,
  createTourWithOutfits,
  sendReferenceUpload,
  syntheticPng,
  referenceBodyOf,
} from './support/jm-008-reference-http-flow.mts'
import { deleteTask, purgeTask, trashEntryOf, purgeOf } from './support/jm-016-recycle-flow.mts'

test('JM-016 永久清理只释放本任务的处理后参考，重试幂等', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '合成参考清理',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const base = await referenceBase(ctx, env, 'ref-purge')
  const { group, project } = base
  const task = await createTourWithOutfits(base)
  const { response } = await sendReferenceUpload(base, task.id, 'product', {
    expectedVersion: task.version,
    fileName: '合成.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [80, 40, 30]),
  })
  const ref = referenceBodyOf(response).reference as Record<string, unknown>
  const version = processedOf(ref).platform_version_id
  assert.ok(typeof version === 'string')
  const held = env.platform.activeHolds(version)
  assert.equal(held.length, 1)
  const copy = referenceBodyOf(
    await copyAppearance(base, task.id, { expectedVersion: task.version + 1, name: '合成副本' }),
    201,
  )
  const copied = copy.task as Record<string, unknown>
  assert.ok(typeof copied.id === 'string')
  const both = env.platform.activeHolds(version)
  assert.equal(both.length, 2)
  const copyHolds = both.filter((id) => !held.includes(id))
  assert.equal(copyHolds.length, 1)
  const deleted = trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  assert.deepEqual(env.platform.activeHolds(version), both)
  const purge = () =>
    purgeTask(ctx, group, project.id, task.id, { confirmed: true, expectedVersion: deleted.version })
  const result = purgeOf(await purge())
  assert.equal(result.alreadyPurged, false)
  assert.equal(purgeOf(await purge()).alreadyPurged, true)
  assert.deepEqual(env.platform.activeHolds(version), copyHolds)
  assert.equal(result.releasedHolds, 1)
  const id = copied.id
  const grant = grantOf(await referenceReadGrant(base, id, 'product'))
  assert.equal(grant.versionId, version)
  const read = await fetchGrant(grant)
  assert.equal(read.status, 200)
  assert.equal(sha256Hex(read.bytes), processedOf(ref).sha256)
  referenceBodyOf(await removeReference(base, id, 'product', { expectedVersion: copied.version }))
  trashEntryOf(await deleteTask(ctx, group, project.id, id, { confirmed: true }))
  const purgeCopy = () => purgeTask(ctx, group, project.id, id, { confirmed: true })
  env.platform.failNext('release')
  assertJmError(await purgeCopy(), group, 503, 'JM_TASK_PURGE_FAILED')
  assert.deepEqual(env.platform.activeHolds(version), copyHolds)
  assert.equal(purgeOf(await purgeCopy()).releasedHolds, 1)
  assert.deepEqual(env.platform.activeHolds(version), [])
})
