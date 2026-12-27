import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha256Hex } from './support/assets-http-flow.mts'
import { assertJmError, fetchGrant, grantOf } from './support/jm-http-flow.mts'
import { extractionOf, processedOf } from './support/jm-008-reference-http-assert.mts'
import { startApiHttpTestEnvironment, createTestFlowContext } from './support/api-http-test-env.mts'
import {
  extractWardrobe,
  sourceVersionIdOf,
  syntheticVideo,
  uploadFirstSegmentBytes,
  wardrobeReadGrant,
  type ReferenceBase,
  referenceReadGrant,
  copyAppearance,
  removeReference,
  referenceBase,
  createTourWithOutfits,
  sendReferenceUpload,
  syntheticPng,
  referenceBodyOf,
} from './support/jm-008-reference-http-flow.mts'
import { deleteTask, restoreTask, purgeTask, trashEntryOf, purgeOf } from './support/jm-016-recycle-flow.mts'
import { setupSegmentBase } from './support/jm-013-segment-review-fixtures.mts'
import { readPurgeAudit, seedFailedPreviewHold } from './support/jm-016-outbox-fixture.mts'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import {
  composeFinalOk,
  readFinalBytes,
  taskVersionOf,
  uploadReviewedClip,
} from './support/jm-014-composition-fixtures.mts'
import { assertCompositionArchive, assertCompositionAsset } from './support/jm-014-composition-asserts.mts'
import { getTourTask } from './support/jm-007-tour-http-flow.mts'
import { databaseAdminUrl } from '@optisensus/database'
import { createParkTask, draftViewOf, jm015Base, readDraft, saveDraft } from './support/jm-015-flow.mts'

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

test('JM-016 成片永久清理只释放任务持有，交付归档与项目资产仍可读取', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '合成成片清理',
    models: true,
    partSizeBytes: 1_048_576,
  })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  assert.ok(env.modelsSimulator)
  const base = await setupSegmentBase(ctx, env.platform, env.modelsSimulator, 'jm-purge-final', {
    segments: [{ text: '今天天气很好，我们一起去公园散步' }],
  })
  const { group, project, task } = base
  await uploadReviewedClip(base, 0, syntheticClip({ color: 'red', seconds: 4 }), '合成.mp4')
  const { composition } = await composeFinalOk(base, {
    expectedVersion: await taskVersionOf(base),
    licenseAuthorized: true,
    watermarkErase: false,
  })
  const { bytes } = await readFinalBytes(base, composition.compositionId, 'transfer')
  const holds = () => env.platform.activeHolds(composition.output.versionId)
  const taskHold = `jm-final:${composition.compositionId}`
  const before = holds()
  assert.ok(before.includes(taskHold))
  trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  assert.deepEqual(holds(), before)
  const purge = () => purgeTask(ctx, group, project.id, task.id, { confirmed: true })
  env.platform.failNext('release')
  assertJmError(await purge(), group, 503, 'JM_TASK_PURGE_FAILED')
  assert.deepEqual(holds(), before)
  // 模拟历史释放单指向暂时不可用的版本。失败时不能丢失仍可恢复的成片持有。
  const admin = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const missing = 'av_unavailable_preview'
  await seedFailedPreviewHold(admin, {
    workspaceId: group.workspaceId,
    namespace: group.namespace,
    versionId: missing,
    holderId: `jm-task:${task.id}:preview`,
  })
  assertJmError(await purge(), group, 503, 'JM_TASK_PURGE_FAILED')
  assert.deepEqual(holds().sort(), [...before].sort())
  env.platform.seedUnregisteredVersion({
    ownerNamespace: group.namespace,
    versionId: missing,
    bytes: Buffer.from('preview'),
    contentType: 'video/mp4',
    fileName: 'preview.mp4',
    retentionClass: 'temp',
  })
  assert.equal(purgeOf(await purge()).alreadyPurged, false)
  assert.equal(purgeOf(await purge()).alreadyPurged, true)
  assert.deepEqual(
    holds(),
    before.filter((id) => id !== taskHold),
  )
  await assertCompositionAsset(base, composition)
  await assertCompositionArchive(base, composition, bytes)
})

async function withWardrobe(base: ReferenceBase, bytes: Buffer) {
  const task = await createTourWithOutfits(base)
  const uploaded = await uploadFirstSegmentBytes(base, task.id, {
    expectedVersion: task.version,
    fileName: '合成.mp4',
    bytes,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploaded.status, 200, uploaded.text)
  base.mediaSimulator.setFrameFixture(sourceVersionIdOf(base), {
    bytes: syntheticPng(720, 1280, [240, 240, 240]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const extract = async () =>
    extractionOf(
      await extractWardrobe(base, task.id, {
        expectedVersion: (await getTourTask(base, task.id)).version,
        crop: { x: 160, y: 320, width: 400, height: 400 },
      }),
    )
  const result = await extract()
  const version = result.extraction.platform_version_id
  assert.ok(typeof version === 'string')
  return { task, version, extract, result }
}

async function purgeWardrobePeers({ ctx, group, project }: ReferenceBase, ids: string[]) {
  for (const id of ids) trashEntryOf(await deleteTask(ctx, group, project.id, id, { confirmed: true }))
  await Promise.all(
    ids.map(async (id) => {
      const clean = () => purgeTask(ctx, group, project.id, id, { confirmed: true })
      const result = await clean()
      if (result.status === 503) {
        assertJmError(result, group, 503, 'JM_TASK_PURGE_FAILED')
        purgeOf(await clean())
      } else purgeOf(result)
    }),
  )
}

test('JM-016 同源上衣缓存保留至最后一个任务清理，其他任务的上衣仍可下载', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '合成上衣清理',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const base = await referenceBase(ctx, env, 'wardrobe-purge')
  const { group, project } = base
  const shared = syntheticVideo({ width: 720, height: 1280, seconds: 2, color: 'teal' })
  const first = await withWardrobe(base, shared)
  const second = await withWardrobe(base, shared)
  assert.equal(second.result.cache_hit, true)
  assert.equal(second.version, first.version)
  const other = await withWardrobe(
    base,
    syntheticVideo({ width: 720, height: 1280, seconds: 2, color: 'red' }),
  )
  assert.notEqual(other.version, first.version)
  const purge = async (id: string) => {
    trashEntryOf(await deleteTask(ctx, group, project.id, id, { confirmed: true }))
    return purgeOf(await purgeTask(ctx, group, project.id, id, { confirmed: true }))
  }
  const holds = () => env.platform.activeHolds(first.version)
  const before = holds()
  assert.deepEqual(before, [`jm-wardrobe:${first.result.extraction.id}`])
  const deleted = trashEntryOf(await deleteTask(ctx, group, project.id, second.task.id, { confirmed: true }))
  await purge(first.task.id)
  const restored = await restoreTask(ctx, group, project.id, second.task.id, {
    expectedVersion: deleted.version,
  })
  assert.equal(restored.status, 200, restored.text)
  const sharedGrant = grantOf(await wardrobeReadGrant(base, second.task.id))
  assert.equal(sharedGrant.versionId, first.version)
  assert.equal((await fetchGrant(sharedGrant)).status, 200)
  assert.deepEqual(holds(), before)
  assert.equal((await second.extract()).extraction.platform_version_id, first.version)
  await purge(second.task.id)
  assert.deepEqual(holds(), [])
  const fresh = await withWardrobe(base, shared)
  assert.equal(fresh.result.cache_hit, false)
  assert.notEqual(fresh.version, first.version)
  const peer = await withWardrobe(base, shared)
  assert.equal(peer.version, fresh.version)
  const ids = [fresh.task.id, peer.task.id]
  await purgeWardrobePeers(base, ids)
  assert.deepEqual(env.platform.activeHolds(fresh.version), [])
  const grant = grantOf(await wardrobeReadGrant(base, other.task.id))
  assert.equal(grant.versionId, other.version)
  assert.equal((await fetchGrant(grant)).status, 200)
  await purge(other.task.id)
  assert.deepEqual(env.platform.activeHolds(other.version), [])
})

test('JM-016 恢复保留草稿，永久清理只删除本任务草稿并保留删除追溯', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '合成草稿清理',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const base = await jm015Base(ctx, env, 'draft-purge')
  const { group, project, adminUrl } = base
  const create = async (name: string) => {
    const task = await createParkTask(base, { name })
    const draft = draftViewOf(
      await saveDraft(base, task.id, {
        task: task.id,
        version: 1,
        baseline: 'draft',
        snapshot: { script: name },
        checkpoint: 'one',
        edited_at: 5000,
        pending: true,
      }),
    )
    assert.ok(draft)
    return { task, draft }
  }
  const { task, draft } = await create('清理甲')
  const other = await create('保留乙')
  const remove = async () =>
    trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  const deleted = await remove()
  const restored = await restoreTask(ctx, group, project.id, task.id, { expectedVersion: deleted.version })
  assert.equal(restored.status, 200, restored.text)
  assert.deepEqual(draftViewOf(await readDraft(base, task.id)), draft)
  await remove()
  purgeOf(await purgeTask(ctx, group, project.id, task.id, { confirmed: true }))
  assert.deepEqual(draftViewOf(await readDraft(base, other.task.id)), other.draft)
  const rows = await readPurgeAudit(adminUrl, task.id)
  assert.deepEqual(rows, [{ state: 'purged', drafts: 0 }])
})
