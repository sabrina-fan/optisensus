import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { once } from 'node:events'
import { databaseAdminUrl } from '@optisensus/database'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertJmError } from './support/jm-http-flow.mts'
import { processedOf } from './support/jm-008-reference-http-assert.mts'
import {
  referenceBase,
  createTourWithOutfits,
  sendReferenceUpload,
  referenceBodyOf,
  syntheticPng,
} from './support/jm-008-reference-http-flow.mts'
import {
  deleteTask,
  restoreTask,
  purgeTask,
  trashEntryOf,
  purgeOf,
  listTaskTrash,
  taskTrashOf,
} from './support/jm-016-recycle-flow.mts'
import {
  seedFailedPreviewHold,
  readPurgeProgress,
  expirePurgeLease,
} from './support/jm-016-outbox-fixture.mts'

async function fixture(t: TestContext) {
  const env = await startApiHttpTestEnvironment({ batch: 'jm', label: '清理补偿', media: true, models: true })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const base = await referenceBase(ctx, env, 'rollback')
  const { group, project } = base
  const task = await createTourWithOutfits(base)
  const { response } = await sendReferenceUpload(base, task.id, 'product', {
    expectedVersion: task.version,
    fileName: '商品.png',
    contentType: 'image/png',
    bytes: syntheticPng(400, 400, [50, 80, 110]),
  })
  const version = processedOf(
    referenceBodyOf(response).reference as Record<string, unknown>,
  ).platform_version_id
  assert.ok(typeof version === 'string')
  const { platform } = env
  const [holder] = platform.activeHolds(version)
  assert.ok(holder)
  const shared = 'jm-task:other:product'
  platform.seedHold(version, shared)
  const args = () => [createTestFlowContext(env), group, project.id, task.id] as const
  const deleted = trashEntryOf(await deleteTask(...args(), { confirmed: true }))
  const admin = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const preview = 'av_rollback_preview'
  const releaseOnly = 'jm-task:' + task.id + ':preview'
  await seedFailedPreviewHold(admin, {
    workspaceId: group.workspaceId,
    namespace: group.namespace,
    versionId: preview,
    holderId: releaseOnly,
  })
  const purge = (expectedVersion = deleted.version) =>
    purgeTask(...args(), { confirmed: true, expectedVersion })
  const audit = () => readPurgeProgress(admin, task.id)
  return {
    args,
    deleted,
    admin,
    env,
    group,
    platform,
    holder,
    version,
    shared,
    releaseOnly,
    preview,
    purge,
    audit,
  }
}

test('JM-016 释放后历史单失败且补偿失败，隔离任务，重启后按原版本并发续清一次', async (t) => {
  const f = await fixture(t)
  const { env, platform, group, holder, shared, version, preview, purge, audit } = f
  const start = platform.holdEvents.length
  platform.failNext('hold')
  const failure = await purge()
  assertJmError(failure, group, 503, 'JM_TASK_PURGE_FAILED')
  assert.match(failure.text, /引用待核对/u)
  assert.deepEqual(
    platform.requestsFor(preview).map((r) => r.method),
    ['DELETE'],
  )
  assert.deepEqual(
    platform.holdEvents.slice(start).map((x) => [x.holderId, x.outcome]),
    [
      [holder, 'released'],
      [holder, 'fault'],
    ],
  )
  assert.deepEqual(platform.activeHolds(version), [shared])
  assert.deepEqual(await audit(), { state: 'purging', actions: ['deleted'], refs: 1 })
  await env.restart()
  const [ctx, , project] = f.args()
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project)), [])
  assertJmError(await restoreTask(...f.args(), {}), group, 409, 'JM_STATE_INCONSISTENT')
  assertJmError(await purge(f.deleted.version - 1), group, 409, 'JM_TASK_CONFLICT')
  platform.seedUnregisteredVersion({
    ownerNamespace: group.namespace,
    versionId: preview,
    bytes: Buffer.from('sample'),
    contentType: 'video/mp4',
    fileName: 'preview.mp4',
    retentionClass: 'temp',
  })
  const resumed = platform.holdEvents.length
  const results = await Promise.all([purge(), purge()])
  assert.deepEqual(
    platform.holdEvents.slice(resumed).map((x) => [x.holderId, x.action]),
    [
      [holder, 'release'],
      [f.releaseOnly, 'release'],
    ],
  )
  assert.deepEqual(
    results.map((x) => purgeOf(x).alreadyPurged).sort((a, b) => Number(a) - Number(b)),
    [false, true],
  )
  assert.deepEqual(await audit(), { state: 'purged', actions: ['deleted', 'purged'], refs: 0 })
  assert.deepEqual(platform.activeHolds(version), [shared])
  assert.ok(!platform.holdEvents.some((x) => x.holderId === f.releaseOnly && x.action === 'acquire'))
  const count = platform.holdEvents.length
  assert.equal(purgeOf(await purge()).alreadyPurged, true)
  assert.equal(platform.holdEvents.length, count)
})

test('JM-016 补偿时进程中断，过期执行权可接手，补足所有持有后才允许恢复', async (t) => {
  const f = await fixture(t)
  const { env, platform, group, holder, shared, version, purge, audit } = f
  const gate = platform.pauseNextHold()
  const pending = assert.rejects(purge())
  try {
    await Promise.race([gate.started, pending.then(() => assert.fail('未进入补偿'))])
    assert.deepEqual(platform.activeHolds(version), [shared])
    assertJmError(await restoreTask(...f.args(), {}), group, 409, 'JM_STATE_INCONSISTENT')
    const child = env.running.child
    const stopped = once(child, 'exit', { signal: AbortSignal.timeout(5000) })
    assert.ok(child.kill('SIGKILL'))
    await stopped
    await pending
  } finally {
    gate.release()
  }
  await env.restart()
  assert.deepEqual(await audit(), { state: 'purging', actions: ['deleted'], refs: 1 })
  const id = f.args()[3]
  await expirePurgeLease(f.admin, id)
  const before = platform.holdEvents.length
  // 旧释放单仍不可用。接手者需要重新核实全部任务持有才能退回可恢复状态。
  assertJmError(await purge(), group, 503, 'JM_TASK_PURGE_FAILED')
  assert.deepEqual(
    platform.holdEvents.slice(before).map((x) => [x.holderId, x.action]),
    [
      [holder, 'release'],
      [holder, 'acquire'],
    ],
  )
  assert.deepEqual(await audit(), { state: 'deleted', actions: ['deleted'], refs: 1 })
  assert.ok(platform.isHeld(version, holder))
  assert.ok(platform.isHeld(version, shared))
  assert.equal((await restoreTask(...f.args(), { expectedVersion: f.deleted.version })).status, 200)
  assert.deepEqual(await audit(), { state: 'restored', actions: ['deleted', 'restored'], refs: 1 })
})
