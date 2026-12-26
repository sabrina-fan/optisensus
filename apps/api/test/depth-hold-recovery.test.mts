import { channel } from 'node:diagnostics_channel'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readDepthOutbox, seedDepthOutbox } from '../../../infrastructure/database/support/worker-probe.mts'
import { connectGeneratedClient } from '@optisensus/database'
import { createDepthArtifactForTest } from '../../../infrastructure/database/support/depth-artifact-probe.mts'
import type * as DepthModule from '../src/depth-store.ts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './support/worker-outbox-harness.mts'

let h: WorkerOutboxHarness
const workspaceId = 'ws-depth-recovery'

before(async () => {
  h = await startWorkerOutboxHarness()
})

after(async () => {
  await h?.close()
})

function seed(id: string, platformVersionId = 'version') {
  return seedDepthOutbox(h.adminUrl, {
    id,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId,
    holderId: id,
  })
}

test('IC-015｜队首释放失败让出单项窗口，旧候选不能抢跑，到期可重试', async (t) => {
  const mod = (await import(new URL('../dist/depth-store.js', import.meta.url).href)) as typeof DepthModule
  const store = await mod.connectDepthStore(h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  t.after(() => store.disconnect())
  await seed('a')
  await seed('b')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const claim = (id: string) => store.claimOutboxLease(id, 'worker', new Date(), new Date(Date.now() + 30000))
  const head = async () => (await store.claimableOutbox(new Date(), 1))[0]?.id
  assert.equal(await head(), 'a')
  const first = await claim('a')
  assert.ok(first?.leaseOwner)
  assert.equal(await store.markOutboxAttempt('a', new Date(), first.leaseOwner), true)
  assert.equal(await head(), 'b')
  const next = await claim('b')
  assert.ok(next?.leaseOwner)
  assert.equal(await store.markOutboxDone('b', new Date(), next.leaseOwner), true)
  for (const delay of [500, 1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]) {
    t.mock.timers.tick(delay - 1)
    assert.equal(await head(), undefined)
    assert.equal(await claim('a'), null)
    t.mock.timers.tick(1)
    assert.equal(await head(), 'a')
    const retry = await claim('a')
    assert.ok(retry?.leaseOwner)
    assert.equal(await store.markOutboxAttempt('a', new Date(), retry.leaseOwner), true)
  }
  t.mock.timers.tick(60000)
  const abandoned = await claim('a')
  assert.ok(abandoned?.leaseOwner)
  t.mock.timers.tick(30000)
  assert.equal(await head(), 'a')
  const recovered = await claim('a')
  assert.ok(recovered?.leaseOwner)
  assert.equal(await store.markOutboxAttempt('a', new Date(), abandoned.leaseOwner), false)
  assert.equal(await store.markOutboxDone('a', new Date(), recovered.leaseOwner), true)
  const done = await readDepthOutbox(h.adminUrl, 'a')
  assert.equal(done?.attempts, 10)
  assert.equal(done?.leaseOwner, null)
  assert.equal(done?.leaseExpiresAt, null)
  assert.equal(await head(), undefined)
})

test('IC-015｜已提交的深度产物保留原持有，同版本孤立持有仍可释放', async (t) => {
  const client = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  t.after(() => client.$disconnect())
  const mod = (await import(new URL('../dist/depth-store.js', import.meta.url).href)) as typeof DepthModule
  const store = await mod.connectDepthStore(h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  t.after(() => store.disconnect())
  const platformVersionId = 'shared-depth'
  await createDepthArtifactForTest(client, {
    id: 'artifact',
    jobId: 'job',
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    projectId: 'project',
    kind: 'depth_video',
    contentType: 'video/x-msvideo',
    bytes: 4,
    sha256: 'a'.repeat(64),
    frameCount: 3,
    frameIntervalMs: 100,
    width: 2,
    height: 2,
    platformVersionId,
    holderId: 'kept',
    timeBaseNumerator: 1,
    timeBaseDenominator: 10,
    createdAt: new Date(),
  })
  await seed('kept', platformVersionId)
  await seed('orphan', platformVersionId)
  const claim = (id: string) => store.claimOutboxLease(id, 'worker', new Date(), new Date(Date.now() + 30000))
  assert.equal(await claim('kept'), null)
  assert.equal((await readDepthOutbox(h.adminUrl, 'kept'))?.status, 'done')
  const orphan = await claim('orphan')
  assert.equal(orphan?.holderId, 'orphan')
  assert.ok(orphan?.leaseOwner)
  assert.equal(await store.markOutboxDone('orphan', new Date(), orphan.leaseOwner), true)
})

test('IC-015｜单项窗口遇到 503 后先清理下一项，再恢复失败项并记录告警', { timeout: 30000 }, async (t) => {
  const version = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-depth'),
    contentType: 'video/x-msvideo',
    fileName: 'depth.avi',
    retentionClass: 'result',
  })
  for (const id of ['first', 'second', 'retained']) {
    assert.ok(h.stub.seedHold(version, id))
    if (id !== 'retained') await seed(id, version)
  }
  h.stub.failNext('release', { status: 503 })
  const responses = channel('http.server.response.finish')
  const completed = new Promise<void>((resolve) => {
    const observe = () => {
      if (h.stub.holdEvents.filter((e) => e.versionId === version).length >= 3) resolve()
    }
    responses.subscribe(observe)
    t.after(() => {
      responses.unsubscribe(observe)
    })
  })
  const worker = await h.startWorker({ OPTISENSUS_WORKER_OUTBOX_LIMIT: '1' })
  try {
    await completed
  } finally {
    await h.stopWorker(worker)
  }
  assert.deepEqual(
    h.stub.holdEvents.filter((e) => e.versionId === version).map((e) => [e.holderId, e.outcome]),
    [
      ['first', 'fault'],
      ['second', 'released'],
      ['first', 'released'],
    ],
  )
  assert.equal(h.stub.isHeld(version, 'retained'), true)
  assert.equal((await readDepthOutbox(h.adminUrl, 'first'))?.status, 'done')
  assert.match(worker.output(), /worker\.depth_outbox_failed/u)
})
