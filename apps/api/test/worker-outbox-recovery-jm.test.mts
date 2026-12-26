import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  readJmOutboxRecovery,
  seedJmOutboxRecovery,
  setJmOutboxLeaseProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import {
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
