import assert from 'node:assert/strict'
import { connectGeneratedClient } from '@optisensus/database'
import type * as JmOutbox from '../src/jm-store-outbox.ts'
import { test } from 'node:test'
import {
  readJmOutboxRecovery,
  seedJmOutboxRecovery,
  setJmOutboxLeaseProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import {
  afterQuery,
  assertDeadLetter,
  assertLeaseFence,
  assertReleased,
  assertRequeued,
  useOutboxHarness,
} from './support/worker-outbox-recovery-checks.mts'

const getHarness = useOutboxHarness()

async function connectStore() {
  const mod = (await import(
    new URL('../dist/jm-store.js', import.meta.url).href
  )) as typeof import('../src/jm-store.js')
  return mod.connectJmStore(getHarness().space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL!)
}

async function seedJmTarget(outboxId: string, holderId: string, versionId: string) {
  const h = getHarness()
  await seedJmOutboxRecovery(h.adminUrl, {
    id: outboxId,
    workspaceId: 'ws-worker-outbox-recovery',
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'jm',
    maxAttempts: 3,
  })
}

test('jm outbox 失败退避、死信保留 hold 且人工重排后恢复', async () => {
  const h = getHarness()
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-dead'),
    contentType: 'audio/mpeg',
    fileName: 'jm-dead.mp3',
  })
  const holderId = 'jm-holder-dead-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-dead-1'
  await seedJmTarget(outboxId, holderId, versionId)
  const target = { outboxId, holderId, versionId, read: () => readJmOutboxRecovery(h.adminUrl, outboxId) }
  await assertDeadLetter(h, target)
  const store = await connectStore()
  try {
    assert.equal(await store.requeueOutbox(outboxId), true)
    assertRequeued(await target.read())
  } finally {
    await store.disconnect()
  }
  await assertReleased(h, target)
})

test('JM outbox 租约 token 围栏：过期续期不复活，旧 token 不覆盖新租约结果', async () => {
  const h = getHarness()
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-fence'),
    contentType: 'video/mp4',
    fileName: 'jm-fence.mp4',
  })
  const holderId = 'jm-holder-fence-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-fence-1'
  await seedJmTarget(outboxId, holderId, versionId)
  const store = await connectStore()
  try {
    await assertLeaseFence(store, outboxId, {
      read: () => readJmOutboxRecovery(h.adminUrl, outboxId),
      expire: (lease) => setJmOutboxLeaseProbe(h.adminUrl, outboxId, lease),
      release: (fence, now) => store.releaseOutboxLease(outboxId, fence.owner, now, fence.token),
      done: (fence, now) => store.markOutboxDone(outboxId, now, { fence }),
      attempt: (fence, now, errorCode) => store.markOutboxAttempt(outboxId, now, { errorCode, fence }),
    })
  } finally {
    await store.disconnect()
  }
})

for (const phase of ['claim', 'transfer'] as const) {
  test(`即梦素材释放 ${phase} 回执到达时已过期，不得交出操作权`, async (t) => {
    const id = `jm-expired-${phase}`
    const h = getHarness()
    await seedJmTarget(id, `jm-task:${id}:person`, `synthetic-version-${phase}`)
    const { outboxStoreOperations } = (await import(
      new URL('../dist/jm-store-outbox.js', import.meta.url).href
    )) as typeof JmOutbox
    const client = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL!)
    try {
      const now = new Date()
      const expiry = new Date(now.getTime() + 1_000)
      t.mock.timers.enable({ apis: ['Date'], now: now.getTime() })
      const store = outboxStoreOperations(client)
      const delayed = outboxStoreOperations(
        afterQuery(client, phase === 'claim' ? 'findFirst' : 'updateMany', () => {
          t.mock.timers.setTime(expiry.getTime())
        }),
      )
      if (phase === 'claim') {
        assert.equal(await delayed.claimOutboxLease(id, 'worker', now, expiry), null)
      } else {
        const claim = await store.claimOutboxLease(id, 'worker', now, expiry)
        assert.ok(claim?.leaseToken)
        assert.equal(await delayed.reserveTaskMediaRelease(id, claim), null)
        assert.equal((await readJmOutboxRecovery(h.adminUrl, id))?.leaseToken, claim.leaseToken)
      }
      const next = await store.claimOutboxLease(id, 'worker', new Date(), new Date(Date.now() + 60_000))
      assert.ok(next?.leaseToken)
      const permit = await store.reserveTaskMediaRelease(id, next)
      assert.ok(permit?.release)
      assert.equal(await store.markOutboxDone(id, new Date(), { fence: permit }), true)
    } finally {
      await client.$disconnect()
    }
  })
}
