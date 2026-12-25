import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createDraftWithAudio,
  creationBatchStatus,
  creationResponseBody,
  fetchCreationCatalog,
  freshAudioBytes,
  getCreationBatch,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

let harness: BookStudioApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness({
    apiEnv: {
      OPTISENSUS_CREATION_DISK_BUDGET_BYTES: '5000000',
      OPTISENSUS_CREATION_ADMISSION_WAIT_MS: '200',
    },
  })
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

type SchedulerView = {
  active: number
  queued: number
  reservedBytes: number
  rejected: number
  waitingAdmissions: number
  peakReservedBytes: number
  diskBudgetBytes: number
}

async function batchStatusOf(
  group: SyntheticGroup,
  bookId: string,
): Promise<{ scheduler: SchedulerView; cas: Record<string, number>; workTempFiles: number }> {
  const response = await creationBatchStatus(ctx, group, bookId)
  assert.equal(response.status, 200, response.text)
  return creationResponseBody(response, 200).batchStatus as {
    scheduler: SchedulerView
    cas: Record<string, number>
    workTempFiles: number
  }
}

async function waitForActive(group: SyntheticGroup, bookId: string): Promise<SchedulerView> {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const status = await batchStatusOf(group, bookId)
    if (status.scheduler.active >= 1 && status.scheduler.reservedBytes > 0) return status.scheduler
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
  throw new Error('等待并发占用超时')
}

async function assertQuotaRejection(
  group: SyntheticGroup,
  bookId: string,
  draftA: string,
  draftB: string,
): Promise<void> {
  const overBody = {
    batchId: 'quota-over',
    items: [
      { draftId: draftA, mode: 'pick', styleIds: ['STY-02'] },
      { draftId: draftB, mode: 'pick', styleIds: ['STY-02'] },
    ],
  }
  assertError(await batchCreation(ctx, group, bookId, overBody), 507, 'BOOK_CREATION_DISK_QUOTA')
  assertError(await getCreationBatch(ctx, group, bookId, 'quota-over'), 404, 'BOOK_CREATION_BATCH_NOT_FOUND')
  const afterReject = await batchStatusOf(group, bookId)
  assert.equal(afterReject.scheduler.reservedBytes, 0)
  assert.equal(afterReject.scheduler.rejected, 1)
  assert.ok(afterReject.scheduler.diskBudgetBytes === 5000000)
  assert.equal((await fetchCreationCatalog(ctx, group, bookId)).runs.length, 0)
}

async function assertConcurrentAdmission(
  group: SyntheticGroup,
  bookId: string,
  draftA: string,
  draftB: string,
): Promise<void> {
  const bodyA = {
    batchId: 'quota-a',
    items: [{ draftId: draftA, mode: 'pick', styleIds: ['STY-03'] }],
  }
  const inflightA = batchCreation(ctx, group, bookId, bodyA)
  const inflightASettled = inflightA.catch(() => undefined)
  const active = await waitForActive(group, bookId)
  assert.equal(active.active, 1)
  assert.ok(active.reservedBytes > 0 && active.reservedBytes <= 5000000)
  assert.ok(active.peakReservedBytes <= 5000000)

  const duplicateA = batchCreation(ctx, group, bookId, bodyA)
  const bodyB = {
    batchId: 'quota-b',
    items: [{ draftId: draftB, mode: 'pick', styleIds: ['STY-04'] }],
  }
  assertError(await batchCreation(ctx, group, bookId, bodyB), 503, 'BOOK_CREATION_QUEUE_TIMEOUT')
  assertError(await getCreationBatch(ctx, group, bookId, 'quota-b'), 404, 'BOOK_CREATION_BATCH_NOT_FOUND')
  const completedA = await inflightA
  await inflightASettled
  assert.equal(completedA.status, 200, completedA.text)
  const duplicateResult = await duplicateA
  assert.equal(duplicateResult.status, 200, duplicateResult.text)
  const batchA = batchOf(creationResponseBody(completedA, 200))
  const duplicateBatchA = batchOf(creationResponseBody(duplicateResult, 200))
  assert.equal(batchA.status, 'completed')
  assert.deepEqual(
    duplicateBatchA.items.map((item) => item.runId),
    batchA.items.map((item) => item.runId),
  )
  const catalogA = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalogA.runs.filter((run) => run.batchId === 'quota-a').length, 1)
  assert.equal(catalogA.runs.filter((run) => run.batchId === 'quota-b').length, 0)
  const bookA = creationResponseBody(completedA, 200).book as CreationBookDetail
  assert.equal(bookA.drafts.find((draft) => draft.id === draftA)!.exports.length, 1)
  assert.equal(bookA.drafts.find((draft) => draft.id === draftB)!.exports.length, 0)
  const afterRelease = await batchStatusOf(group, bookId)
  assert.equal(afterRelease.scheduler.active, 0)
  assert.equal(afterRelease.scheduler.queued, 0)
  assert.equal(afterRelease.scheduler.reservedBytes, 0)
  assert.equal(afterRelease.scheduler.waitingAdmissions, 0)
  assert.equal(afterRelease.scheduler.rejected, 2)
  assert.equal(afterRelease.workTempFiles, 0)
}

test(
  'CY-015 磁盘配额拒绝超量批次，并发占用等待超时无超卖，释放后可继续受理',
  { timeout: 600000 },
  async () => {
    const group = await cyGroup('batch-quota')
    const book = await importStudioBook(ctx, group, studioPdf())
    const draftA = await createDraftWithAudio(ctx, group, book.id)
    const draftB = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(5))
    await assertQuotaRejection(group, book.id, draftA.id, draftB.id)
    await assertConcurrentAdmission(group, book.id, draftA.id, draftB.id)

    const bodyC = {
      batchId: 'quota-c',
      items: [{ draftId: draftB.id, mode: 'pick', styleIds: ['STY-04'] }],
    }
    const resultC = await batchCreation(ctx, group, book.id, bodyC)
    assert.equal(resultC.status, 200, resultC.text)
    assert.equal(batchOf(creationResponseBody(resultC, 200)).status, 'completed')
    const finalCatalog = await fetchCreationCatalog(ctx, group, book.id)
    assert.equal(finalCatalog.runs.length, 2)
    assert.equal(finalCatalog.runs.filter((run) => run.batchId === 'quota-c').length, 1)
    const finalStatus = await batchStatusOf(group, book.id)
    assert.equal(finalStatus.scheduler.reservedBytes, 0)
    assert.equal(finalStatus.workTempFiles, 0)
  },
)
