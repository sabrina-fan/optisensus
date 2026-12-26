import type * as AssetOutbox from '../src/asset-store-outbox.ts'
import { connectGeneratedClient } from '@optisensus/database'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  readAssetOutboxRecovery,
  seedAssetOutboxRecovery,
  setAssetOutboxLeaseProbe,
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
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.js')
  return mod.connectAssetStore(getHarness().space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}

async function seedAssetTarget(outboxId: string, holderId: string, versionId: string) {
  const h = getHarness()
  await seedAssetOutboxRecovery(h.adminUrl, {
    id: outboxId,
    workspaceId: 'ws-worker-outbox-recovery',
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'ic',
    maxAttempts: 3,
  })
}

test('asset outbox 失败退避、重试上限进入死信并保留 hold，人工重排后恢复释放', async () => {
  const h = getHarness()
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-asset-dead'),
    contentType: 'image/png',
    fileName: 'asset-dead.png',
  })
  const holderId = 'holder-asset-dead-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-dead-1'
  await seedAssetTarget(outboxId, holderId, versionId)
  const target = { outboxId, holderId, versionId, read: () => readAssetOutboxRecovery(h.adminUrl, outboxId) }
  await assertDeadLetter(h, target)
  const store = await connectStore()
  try {
    assert.equal(await store.requeueOutbox(outboxId, new Date()), true)
    assertRequeued(await target.read())
  } finally {
    await store.disconnect()
  }
  await assertReleased(h, target)
})

test('asset outbox 租约 token 围栏：过期续期不复活，旧 token 不覆盖新租约结果', async () => {
  const h = getHarness()
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-asset-fence'),
    contentType: 'image/png',
    fileName: 'asset-fence.png',
  })
  const holderId = 'holder-asset-fence-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-fence-1'
  await seedAssetTarget(outboxId, holderId, versionId)
  const store = await connectStore()
  try {
    await assertLeaseFence(store, outboxId, {
      read: () => readAssetOutboxRecovery(h.adminUrl, outboxId),
      expire: (lease) => setAssetOutboxLeaseProbe(h.adminUrl, outboxId, lease),
      release: (fence) => store.releaseOutboxLease(outboxId, fence.owner, fence.token),
      done: (fence) => store.markOutboxDone(outboxId, { fence }),
      attempt: (fence, _now, errorCode) => store.markOutboxAttempt(outboxId, { errorCode, fence }),
    })
  } finally {
    await store.disconnect()
  }
})

test('认领回执迟到且租约已过期时，不能向执行者交出待补偿的素材', async (t) => {
  const h = getHarness()
  const id = 'expired-before-claim-reply'
  await seedAssetOutboxRecovery(h.adminUrl, {
    id,
    workspaceId: 'ws-fence',
    ownerNamespace: 'ns-fence',
    platformVersionId: 'v-fence',
    holderId: id,
  })
  const client = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    const { outboxStoreOperations } = (await import(
      new URL('../dist/asset-store-outbox.js', import.meta.url).href
    )) as typeof AssetOutbox
    const now = new Date()
    const expiry = new Date(now.getTime() + 60000)
    t.mock.timers.enable({ apis: ['Date'], now: now.getTime() })
    const delayed = afterQuery(client, 'updateMany', () => t.mock.timers.setTime(expiry.getTime()))
    const store = outboxStoreOperations(delayed)
    assert.equal(await store.claimOutboxLease(id, 'earlier-worker', now, expiry), null)
    const recovery = outboxStoreOperations(client)
    const fresh = await recovery.claimOutboxLease(id, 'another-worker', expiry, new Date(Date.now() + 60000))
    assert.ok(fresh?.leaseToken)
  } finally {
    await client.$disconnect()
  }
})

test('出箱记录读取后租约到期，旧执行者不能计入失败或推迟重试', async (t) => {
  const h = getHarness()
  const id = 'expired-on-mark-attempt'
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 60000)
  const fence = { owner: 'earlier-worker', token: 'earlier-token' }
  await seedAssetOutboxRecovery(h.adminUrl, {
    id,
    workspaceId: 'ws-fence',
    ownerNamespace: 'ns-fence',
    platformVersionId: 'v-fence',
    holderId: id,
    leaseOwner: fence.owner,
    leaseToken: fence.token,
    leaseExpiresAt: expiresAt,
  })
  const client = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    const { outboxStoreOperations } = (await import(
      new URL('../dist/asset-store-outbox.js', import.meta.url).href
    )) as typeof AssetOutbox
    t.mock.timers.enable({ apis: ['Date'], now: now.getTime() })
    const store = outboxStoreOperations(
      afterQuery(client, 'findFirst', () => {
        t.mock.timers.setTime(expiresAt.getTime())
      }),
    )
    assert.equal(await store.markOutboxAttempt(id, { fence, now }), false)
    const row = await readAssetOutboxRecovery(h.adminUrl, id)
    assert.equal(row?.attempts, 0)
    assert.equal(row?.nextAttemptAt, null)
    assert.equal(row?.leaseToken, fence.token)
  } finally {
    await client.$disconnect()
  }
})
