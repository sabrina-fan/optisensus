import assert from 'node:assert/strict'
import { assertError } from './book-studio-http-assert.mts'
import {
  batchCreation,
  batchOf,
  creationBatchStatus,
  creationResponseBody,
  fetchCreationCatalog,
  getCreationBatch,
  type CreationBatchStatusView,
  type CreationBookDetail,
} from './book-studio-creation-http-support.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { inspectBusinessCas } from './qa-load-cache.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { BookFixture, QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { waitFor } from './qa-load-queue-shared.mts'

async function batchStatusOf(
  ctx: FlowContext,
  env: QaLoadEnvironment,
  bookId: string,
): Promise<CreationBatchStatusView> {
  const response = await creationBatchStatus(ctx, env.groups.cy, bookId)
  assert.equal(response.status, 200, response.text.slice(0, 300))
  return creationResponseBody(response, 200).batchStatus as CreationBatchStatusView
}

async function waitForSchedulerActive(
  ctx: FlowContext,
  env: QaLoadEnvironment,
  bookId: string,
): Promise<CreationBatchStatusView> {
  return waitFor(
    '图书磁盘配额占用中',
    async () => {
      const status = await batchStatusOf(ctx, env, bookId)
      return (status.scheduler.active ?? 0) >= 1 && (status.scheduler.reservedBytes ?? 0) > 0
        ? status
        : undefined
    },
    30000,
    60,
  )
}

async function assertOverQuotaRejected(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  book: BookFixture,
  metrics: LoadMetrics,
) {
  const group = env.groups.cy
  const draftA = book.drafts[0]
  const draftB = book.drafts[1]
  assert.ok(draftA && draftB, '图书配额夹具需要两条草稿')
  const overBody = {
    batchId: 'qa-load-quota-over',
    items: [
      { draftId: draftA.id, mode: 'pick', styleIds: ['STY-02'] },
      { draftId: draftB.id, mode: 'pick', styleIds: ['STY-02'] },
    ],
  }
  const over = await metrics.timed('queue.book.quota', () =>
    batchCreation(qctx, group, book.bookId, overBody),
  )
  assertError(over, 507, 'BOOK_CREATION_DISK_QUOTA')
  const overGet = await getCreationBatch(qctx, group, book.bookId, 'qa-load-quota-over')
  assertError(overGet, 404, 'BOOK_CREATION_BATCH_NOT_FOUND')
  const afterReject = await batchStatusOf(qctx, env, book.bookId)
  assert.equal(afterReject.scheduler.reservedBytes, 0)
  assert.equal(afterReject.scheduler.rejected, 1)
  assert.equal(afterReject.scheduler.diskBudgetBytes, 5000000)
  assert.equal((await fetchCreationCatalog(qctx, group, book.bookId)).runs.length, 0)
  return { over, overGet, afterReject }
}

type QuotaAdmission = {
  draftA: NonNullable<BookFixture['drafts'][number]>
  draftB: NonNullable<BookFixture['drafts'][number]>
  inflightA: ReturnType<typeof batchCreation>
  inflightASettled: Promise<unknown>
  duplicateA: ReturnType<typeof batchCreation>
  active: CreationBatchStatusView
  rejectedB: Awaited<ReturnType<typeof batchCreation>>
}

async function startQuotaAdmission(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  book: BookFixture,
  metrics: LoadMetrics,
): Promise<QuotaAdmission> {
  const group = env.groups.cy
  const draftA = book.drafts[0]
  const draftB = book.drafts[1]
  assert.ok(draftA && draftB, '图书配额夹具需要两条草稿')
  const bodyA = {
    batchId: 'qa-load-quota-a',
    items: [{ draftId: draftA.id, mode: 'pick', styleIds: ['STY-03'] }],
  }
  const inflightA = batchCreation(qctx, group, book.bookId, bodyA)
  const inflightASettled = inflightA.catch(() => undefined)
  const active = await waitForSchedulerActive(qctx, env, book.bookId)
  assert.equal(active.scheduler.active, 1)
  assert.ok((active.scheduler.reservedBytes ?? 0) > 0 && (active.scheduler.reservedBytes ?? 0) <= 5000000)
  assert.ok((active.scheduler.peakReservedBytes ?? 0) <= 5000000)
  const duplicateA = batchCreation(qctx, group, book.bookId, bodyA)
  const bodyB = {
    batchId: 'qa-load-quota-b',
    items: [{ draftId: draftB.id, mode: 'pick', styleIds: ['STY-04'] }],
  }
  const rejectedB = await metrics.timed('queue.book.admissionTimeout', () =>
    batchCreation(qctx, group, book.bookId, bodyB),
  )
  assertError(rejectedB, 503, 'BOOK_CREATION_QUEUE_TIMEOUT')
  const rejectedBGet = await getCreationBatch(qctx, group, book.bookId, 'qa-load-quota-b')
  assertError(rejectedBGet, 404, 'BOOK_CREATION_BATCH_NOT_FOUND')
  return { draftA, draftB, inflightA, inflightASettled, duplicateA, active, rejectedB }
}

async function completeQuotaAdmission(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  book: BookFixture,
  admission: QuotaAdmission,
) {
  const group = env.groups.cy
  const completedA = await admission.inflightA
  await admission.inflightASettled
  assert.equal(completedA.status, 200, completedA.text.slice(0, 300))
  const duplicateResult = await admission.duplicateA
  assert.equal(duplicateResult.status, 200, duplicateResult.text.slice(0, 300))
  const batchA = batchOf(creationResponseBody(completedA, 200))
  const duplicateBatchA = batchOf(creationResponseBody(duplicateResult, 200))
  assert.equal(batchA.status, 'completed')
  assert.deepEqual(
    duplicateBatchA.items.map((item) => item.runId),
    batchA.items.map((item) => item.runId),
  )
  const catalogA = await fetchCreationCatalog(qctx, group, book.bookId)
  assert.equal(catalogA.runs.filter((run) => run.batchId === 'qa-load-quota-a').length, 1)
  assert.equal(catalogA.runs.filter((run) => run.batchId === 'qa-load-quota-b').length, 0)
  const bookA = creationResponseBody(completedA, 200).book as CreationBookDetail
  assert.equal(bookA.drafts.find((draft) => draft.id === admission.draftA.id)?.exports.length, 1)
  assert.equal(bookA.drafts.find((draft) => draft.id === admission.draftB.id)?.exports.length, 0)
  const afterRelease = await batchStatusOf(qctx, env, book.bookId)
  assert.equal(afterRelease.scheduler.active, 0)
  assert.equal(afterRelease.scheduler.queued, 0)
  assert.equal(afterRelease.scheduler.reservedBytes, 0)
  assert.equal(afterRelease.scheduler.waitingAdmissions, 0)
  assert.equal(afterRelease.scheduler.rejected, 2)
  assert.equal(afterRelease.workTempFiles, 0)
  return { batchA, catalogA, bookA, afterRelease }
}

async function runQuotaBatchC(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  book: BookFixture,
  metrics: LoadMetrics,
) {
  const group = env.groups.cy
  const draftB = book.drafts[1]
  assert.ok(draftB, '图书配额夹具需要第二条草稿')
  const bodyC = {
    batchId: 'qa-load-quota-c',
    items: [{ draftId: draftB.id, mode: 'pick', styleIds: ['STY-04'] }],
  }
  const resultC = await metrics.timed('queue.book.batch', () =>
    batchCreation(qctx, group, book.bookId, bodyC),
  )
  assert.equal(resultC.status, 200, resultC.text.slice(0, 300))
  assert.equal(batchOf(creationResponseBody(resultC, 200)).status, 'completed')
  const finalCatalog = await fetchCreationCatalog(qctx, group, book.bookId)
  assert.equal(finalCatalog.runs.length, 2)
  assert.equal(finalCatalog.runs.filter((run) => run.batchId === 'qa-load-quota-c').length, 1)
  const finalStatus = await batchStatusOf(qctx, env, book.bookId)
  assert.equal(finalStatus.scheduler.reservedBytes, 0)
  assert.equal(finalStatus.workTempFiles, 0)
  const cas = await inspectBusinessCas(env.dirs.cas)
  assert.equal(cas.tmpFiles, 0)
  assert.equal(cas.layoutValid, true)
  assert.equal(cas.objects, finalStatus.cas.entries ?? 0)
  assert.equal(cas.bytes, finalStatus.cas.bytes ?? 0)
  return { resultC, finalCatalog, finalStatus, cas }
}

export async function runBookQuotaScenario(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<Record<string, unknown>> {
  const book: BookFixture = fixtures.books.queue
  const rejected = await assertOverQuotaRejected(env, qctx, book, metrics)
  const admission = await startQuotaAdmission(env, qctx, book, metrics)
  const completed = await completeQuotaAdmission(env, qctx, book, admission)
  const batchC = await runQuotaBatchC(env, qctx, book, metrics)
  return {
    quotaRejection: {
      status: rejected.over.status,
      code: 'BOOK_CREATION_DISK_QUOTA',
      getStatus: rejected.overGet.status,
      scheduler: rejected.afterReject.scheduler,
      catalogRuns: 0,
    },
    concurrentAdmission: {
      activePeak: admission.active.scheduler.active,
      reservedBytes: admission.active.scheduler.reservedBytes,
      peakReservedBytes: admission.active.scheduler.peakReservedBytes,
      admissionTimeout: { status: admission.rejectedB.status, code: 'BOOK_CREATION_QUEUE_TIMEOUT' },
      batchAStatus: completed.batchA.status,
      items: completed.batchA.items.length,
      runIds: completed.batchA.items.map((item) => item.runId),
      duplicateRunIdsMatch: true,
      catalogA: {
        a: completed.catalogA.runs.filter((run) => run.batchId === 'qa-load-quota-a').length,
        b: completed.catalogA.runs.filter((run) => run.batchId === 'qa-load-quota-b').length,
      },
      exports: {
        a: completed.bookA.drafts.find((draft) => draft.id === admission.draftA.id)?.exports.length,
        b: completed.bookA.drafts.find((draft) => draft.id === admission.draftB.id)?.exports.length,
      },
      schedulerAfterRelease: completed.afterRelease.scheduler,
      workTempFiles: completed.afterRelease.workTempFiles,
    },
    batchC: {
      status: batchOf(creationResponseBody(batchC.resultC, 200)).status,
      catalogRuns: batchC.finalCatalog.runs.length,
    },
    finalStatus: batchC.finalStatus,
    cas: batchC.cas,
  }
}
