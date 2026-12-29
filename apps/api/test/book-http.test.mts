import { seedAssetOutboxRecovery } from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { assertBookFailure, assertHeldSource } from './support/book-http-assertions.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createPrivateKey } from 'node:crypto'
import { identityConfig, privatePem, type FlowContext } from './support/identity-http-fixtures.mts'
import { startBookApiHarness, type BookApiHarness } from './support/book-http-setup.mts'
import { cyGroup, verifyBookImportAndImages, verifyStaleConflict } from './support/book-http-lifecycle.mts'
import {
  verifyBookRestored,
  verifyImageRejections,
  verifySeparateCoverChange,
  verifySettingsAndConflicts,
} from './support/book-http-versions.mts'
import {
  verifyImportFailuresAndCompensation,
  verifySourceVersionUnavailable,
} from './support/book-http-failures.mts'
import {
  verifyCrossWorkspaceDenial,
  verifyTamperedInputs,
  verifyUnauthenticated,
  verifyViewerReadOnly,
  verifyWorkbenchAndEntitlementDenial,
} from './support/book-http-isolation.mts'
import { importBook, importBookRaw, listCatalog } from './support/book-http-client.mts'
import { buildPdfFixture, sixPagePdf } from './support/book-pdf-fixture.mts'

let harness: BookApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

test('CY-010 书架、六页导入、按需封面书页、重复导入、改封面、版本与重启恢复', async () => {
  const group = await cyGroup(ctx, 'life')
  const state = await verifyBookImportAndImages(ctx, harness.platform, group)
  const changed = await verifySeparateCoverChange(ctx, harness.platform, state)
  const book1Updated = await verifySettingsAndConflicts(ctx, harness.platform, state, changed.book2Updated)
  await verifyImageRejections(ctx, harness.platform, state, changed.book2Updated, state.page5)
  ctx = await harness.restart()
  await verifyBookRestored(ctx, harness.platform, {
    group,
    book1: book1Updated,
    book2: changed.book2Updated,
    book1Cover: state.book1Cover,
    book2Cover: changed.cover5,
    page5: state.page5,
  })
  const catalog = await listCatalog(ctx, group)
  assert.equal(catalog.books.length, 2)
  const restoredFirst = catalog.books.find((entry) => entry.id === state.book1.id)
  const restoredSecond = catalog.books.find((entry) => entry.id === state.book2.id)
  assert.equal(restoredFirst?.title, '新书名')
  assert.equal(restoredFirst?.version, 2)
  assert.equal(restoredFirst?.coverPage, 1)
  assert.equal(restoredSecond?.version, 3)
  assert.equal(restoredSecond?.coverPage, 5)
  await verifyStaleConflict(ctx, group, state.book1.id, 1)
})

test('CY-010 损坏、加密、坏页、超页与平台失败不留下半本书且旧书可读', async () => {
  const group = await cyGroup(ctx, 'fail')
  await verifyImportFailuresAndCompensation(ctx, harness.platform, group)
  const sourceGroup = await cyGroup(ctx, 'source')
  await verifySourceVersionUnavailable(ctx, harness.platform, sourceGroup)
})

test('CY-010 权限隔离、工作台限制、命名空间轮换、viewer 只读与篡改输入', async () => {
  const group = await cyGroup(ctx, 'access')
  const book = await importBook(ctx, group, sixPagePdf(), 'access.pdf')
  await verifyUnauthenticated(ctx, group, book)
  await verifyCrossWorkspaceDenial(ctx)
  await verifyWorkbenchAndEntitlementDenial(ctx, harness.platform)
  await verifyViewerReadOnly(ctx, harness.platform, group)
  await verifyTamperedInputs(ctx, group)
})

async function openAssets() {
  const { connectAssetStore } = (await import(
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.js')
  return connectAssetStore(harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}

async function failBookWrites(group: Awaited<ReturnType<typeof cyGroup>>, ...names: string[]) {
  // PDF 元数据可含 NUL，PostgreSQL 的 text 列拒绝写入。
  const bytes = buildPdfFixture({ author: 'Synthetic\u0000Author' })
  const results = await Promise.all(names.map((fileName) => importBookRaw(ctx, group, { bytes, fileName })))
  for (const result of results) assertBookFailure(result, { status: 500, code: 'BOOK_IMPORT_FAILED' })
}

test('CY-010 写入图书失败只补偿本书，不消费他单的获取和释放', async () => {
  const { platform, space } = harness
  const group = await cyGroup(ctx, 'outbox')
  const book = await importBook(ctx, group, sixPagePdf(), 'existing.pdf')
  const { source } = book
  const db = space.migrationEnv.OPTISENSUS_BUSINESS_MIGRATION_URL!
  const store = await openAssets()
  try {
    const { workspaceId, namespace: ownerNamespace } = group
    const active = await store.referenceFor(book.id, source.assetId, workspaceId, ownerNamespace)
    assert.ok(active)
    await seedAssetOutboxRecovery(db, {
      id: 'old-release',
      workspaceId,
      ownerNamespace,
      platformVersionId: source.versionId,
      holderId: active.holderId,
    })
    const pending = await store.createPendingReference({
      ...active,
      id: 'other-ref',
      holderId: 'ref:other-ref',
      projectId: 'other-project',
      outboxId: 'other-acquire',
      state: 'pending_hold',
    })
    const before = await store.pendingOutbox(workspaceId, ownerNamespace)
    assert.deepEqual(before.map((row) => row.operation).sort(), ['acquire', 'release'])
    const offset = platform.holdEvents.length
    await failBookWrites(group, 'failed.pdf')
    assert.deepEqual(
      (await listCatalog(ctx, group)).books.map((entry) => entry.id),
      [book.id],
    )
    const events = platform.holdEvents.slice(offset)
    assert.deepEqual(
      events.filter((event) => event.versionId === source.versionId),
      [],
    )
    assertHeldSource(platform, source)
    assert.deepEqual(await store.pendingOutbox(workspaceId, ownerNamespace), before)
    assert.deepEqual(await store.referenceByHolder(pending.holderId, workspaceId, ownerNamespace), pending)
    const acquired = assertCompensations(events, 2)
    for (const event of acquired) assert.deepEqual(platform.activeHolds(event.versionId), [])
  } finally {
    await store.disconnect()
  }
})

test('CY-010 并发导入回滚时单次释放失败可由一个租约持有者接续', async () => {
  const { platform } = harness
  const group = await cyGroup(ctx, 'retry')
  const { workspaceId, namespace: ownerNamespace } = group
  const store = await openAssets()
  try {
    const offset = platform.holdEvents.length
    platform.failNext('release')
    await failBookWrites(group, 'a.pdf', 'b.pdf')
    assert.deepEqual((await listCatalog(ctx, group)).books, [])
    const events = platform.holdEvents.slice(offset)
    const acquired = assertCompensations(events, 4)
    assert.equal(new Set(acquired.map((event) => event.versionId)).size, 2)
    const failed = events.find((event) => event.outcome === 'fault')
    assert.ok(failed)
    assert.ok(platform.isHeld(failed.versionId, failed.holderId))
    const rows = await store.pendingOutbox(workspaceId, ownerNamespace)
    assert.equal(rows.length, 1)
    const [row] = rows
    assert.ok(row?.nextAttemptAt)
    assert.equal(row.attempts, 1)
    assert.equal(row.leaseOwner, null)
    assert.equal(row.holderId, failed.holderId)
    const now = new Date(Math.max(Date.now(), Date.parse(row.nextAttemptAt)))
    const claims = await Promise.all(
      ['worker-a', 'worker-b'].map((owner) =>
        store.claimOutboxLease(row.id, owner, now, new Date(now.getTime() + 30000)),
      ),
    )
    const winner = claims.find((claim) => claim !== null)
    assert.ok(winner?.leaseToken)
    assert.equal(claims.filter(Boolean).length, 1)
    assert.equal(await store.markOutboxDone(row.id), false)
    await retryRelease(store, winner)
    assert.deepEqual(await store.pendingOutbox(workspaceId, ownerNamespace), [])
    for (const event of acquired) assert.deepEqual(platform.activeHolds(event.versionId), [])
    assert.equal(platform.holdEvents.length - offset, 9)
  } finally {
    await store.disconnect()
  }
})

async function retryRelease(
  store: Awaited<ReturnType<typeof openAssets>>,
  winner: import('../src/asset-records.js').HoldOutboxRecord,
) {
  const { workspaceId, ownerNamespace } = winner
  const { drainAssetOutboxRow } = (await import(
    new URL('../dist/asset-outbox-drain.js', import.meta.url).href
  )) as typeof import('../src/asset-outbox-drain.js')
  const { PlatformAssetsClient } = (await import(
    new URL('../dist/platform-assets.client.js', import.meta.url).href
  )) as typeof import('../src/platform-assets.client.js')
  const client = new PlatformAssetsClient(
    { baseUrl: harness.platform.url, timeoutMs: 3000 },
    { ...identityConfig, environment: 'test', privateKey: createPrivateKey(privatePem), ttlSeconds: 30 },
  )
  assert.equal(
    await drainAssetOutboxRow(
      {
        assetStore: store,
        platform: client,
        caller: { ownerNamespace, actorId: 'worker' },
        workspaceId,
        ownerNamespace,
        workbench: 'cy',
      },
      winner,
    ),
    'done',
  )
}

function assertCompensations(events: BookApiHarness['platform']['holdEvents'], count: number) {
  const acquired = events.filter((event) => event.action === 'acquire')
  assert.equal(acquired.length, count)
  assert.deepEqual(
    events
      .filter((event) => event.action === 'release')
      .map((event) => event.holderId)
      .sort(),
    acquired.map((event) => event.holderId).sort(),
  )
  return acquired
}
