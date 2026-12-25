import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createDraftWithAudio,
  creationBatchStatus,
  creationBookOf,
  creationResponseBody,
  fetchCreationCatalog,
  freshAudioBytes,
  getCreationBatch,
  retryCreationBatch,
  type CreationBatchView,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

let harness: BookStudioApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

function draftExportsOf(book: CreationBookDetail, draftId: string): number {
  const draft = book.drafts.find((entry) => entry.id === draftId)
  assert.ok(draft)
  return draft.exports.length
}

async function waitForBatch(
  group: SyntheticGroup,
  bookId: string,
  batchId: string,
  predicate: (batch: CreationBatchView) => boolean,
  timeoutMs = 60000,
): Promise<CreationBatchView> {
  const deadline = Date.now() + timeoutMs
  let last: CreationBatchView | null = null
  while (Date.now() < deadline) {
    const response = await getCreationBatch(ctx, group, bookId, batchId)
    if (response.status === 200) {
      const batch = batchOf(creationResponseBody(response, 200))
      last = batch
      if (predicate(batch)) return batch
    }
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  throw new Error(`等待批次 ${batchId} 状态超时：${JSON.stringify(last?.items.map((item) => item.status))}`)
}

function othersSnapshot(
  body: Record<string, unknown>,
  items: readonly CreationBatchView['items'][number][],
): string {
  const runIds = new Set(items.map((item) => item.runId))
  return JSON.stringify({
    others: items.map((item) => ({
      index: item.index,
      runId: item.runId,
      styleId: item.styleId,
      layoutOption: item.layoutOption,
      exportId: item.exportId,
      attempts: item.attempts,
      enroll: item.enroll,
      plan: item.plan,
    })),
    creations: (body.creations as Record<string, unknown>[])
      .filter((run) => typeof run.id === 'string' && runIds.has(run.id))
      .map((run) => run.id),
  })
}

function assertPartialBatch(
  partial: CreationBatchView,
  firstBody: Record<string, unknown>,
  book: CreationBookDetail,
  draftId: string,
): CreationBatchView['items'][number] {
  assert.equal(partial.status, 'partial')
  assert.deepEqual(
    partial.items.map((item) => item.status),
    ['failed', 'completed', 'completed'],
  )
  const failedItem = partial.items[0]!
  assert.ok(failedItem.errorCode)
  assert.equal(failedItem.enroll, null)
  assert.equal(partial.items[1]!.styleId, 'STY-03')
  assert.equal(partial.items[2]!.styleId, 'STY-09')
  assert.equal(partial.summary.completed, 2)
  assert.equal(partial.summary.failed, 1)
  assert.equal(partial.summary.enrolled, 2)
  assert.equal(partial.summary.retried, 0)
  assert.equal(draftExportsOf(firstBody.book as CreationBookDetail, draftId), 2)
  assert.equal(draftExportsOf(book, draftId), 2)
  return failedItem
}

async function assertRetryRejections(group: SyntheticGroup, bookId: string): Promise<void> {
  assertError(
    await retryCreationBatch(ctx, group, bookId, 'cy015-retry', { body: { items: [1, 1] } }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await retryCreationBatch(ctx, group, bookId, 'cy015-retry', { body: { items: [9] } }),
    400,
    'INVALID_BOOK_INPUT',
  )
  const noTargets = await retryCreationBatch(ctx, group, bookId, 'cy015-retry', { body: { items: [2] } })
  assert.equal(noTargets.status, 200, noTargets.text)
  assert.deepEqual(
    batchOf(creationResponseBody(noTargets, 200)).items.map((item) => item.status),
    ['failed', 'completed', 'completed'],
  )
}

async function assertRetriedBatch(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  failedItem: CreationBatchView['items'][number],
  beforeRetry: string,
): Promise<void> {
  const retried = await retryCreationBatch(ctx, group, bookId, 'cy015-retry', { body: { items: [1] } })
  assert.equal(retried.status, 200, retried.text)
  const retriedBody = creationResponseBody(retried, 200)
  const batch = batchOf(retriedBody)
  assert.equal(batch.status, 'completed')
  assert.deepEqual(
    batch.items.map((item) => [item.index, item.status, item.styleId]),
    [
      [1, 'completed', failedItem.styleId],
      [2, 'completed', 'STY-03'],
      [3, 'completed', 'STY-09'],
    ],
  )
  const retriedItem = batch.items[0]!
  assert.equal(retriedItem.attempts, 2)
  assert.notEqual(retriedItem.runId, failedItem.runId)
  assert.ok(retriedItem.runId?.startsWith('bcr_'))
  assert.ok(retriedItem.exportId?.startsWith('final-'))
  assert.equal(retriedItem.enroll?.status, 'enrolled')
  assert.equal(retriedItem.errorCode, null)
  assert.equal(retriedItem.index, failedItem.index)
  assert.equal(retriedItem.styleId, failedItem.styleId)
  assert.equal(batch.summary.completed, 3)
  assert.equal(batch.summary.failed, 0)
  assert.equal(batch.summary.enrolled, 3)
  assert.equal(batch.summary.retried, 1)
  assert.equal(othersSnapshot(retriedBody, batch.items.slice(1)), beforeRetry)
  assert.deepEqual(
    (retriedBody.creations as Record<string, unknown>[]).map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
  const afterBook = retriedBody.book as CreationBookDetail
  assert.equal(draftExportsOf(afterBook, draftId), 3)
  const catalog = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalog.runs.filter((run) => run.batchId === 'cy015-retry').length, 4)
  assert.equal(catalog.runs.filter((run) => run.id === failedItem.runId).length, 1)
  const status = await creationBatchStatus(ctx, group, bookId)
  assert.equal(status.status, 200)
  const batchStatus = creationResponseBody(status, 200).batchStatus as Record<string, unknown>
  assert.equal(batchStatus.workTempFiles, 0)
  assert.ok(((batchStatus.cas as Record<string, number>).hits ?? 0) >= 2)
}

function stableItemOf(item: CreationBatchView['items'][number]) {
  return {
    runId: item.runId,
    exportId: item.exportId,
    attempts: item.attempts,
    startedAt: item.startedAt,
    finishedAt: item.finishedAt,
    enroll: item.enroll,
  }
}

function assertRecoveredBatch(batch: CreationBatchView, doneItem: CreationBatchView['items'][number]): void {
  assert.equal(batch.status, 'completed')
  assert.deepEqual(
    batch.items.map((item) => [item.index, item.status, item.styleId]),
    [
      [1, 'completed', 'STY-04'],
      [2, 'completed', 'STY-06'],
      [3, 'completed', 'STY-08'],
    ],
  )
  assert.deepEqual(stableItemOf(batch.items[0]!), stableItemOf(doneItem))
  assert.equal(new Set(batch.items.map((item) => item.runId)).size, 3)
  assert.equal(batch.summary.completed, 3)
  assert.equal(batch.summary.enrolled, 3)
}

test(
  'CY-015 单条失败只补交失败项，其他条目的风格、序号与入工程结果保持不变',
  { timeout: 900000 },
  async () => {
    const group = await cyGroup('batch-retry')
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft1 = await createDraftWithAudio(ctx, group, book.id)
    const body = {
      batchId: 'cy015-retry',
      items: [
        { draftId: draft1.id, mode: 'smart' },
        { draftId: draft1.id, mode: 'pick', styleIds: ['STY-03'] },
        { draftId: draft1.id, mode: 'pick', styleIds: ['STY-09'] },
      ],
    }
    harness.platform.failNext('writeComplete')
    const submitted = await batchCreation(ctx, group, book.id, body)
    assert.equal(submitted.status, 200, submitted.text)
    const firstBody = creationResponseBody(submitted, 200)
    const partial = batchOf(firstBody)
    const partialBook = creationBookOf(await snapshotStudio(ctx, group, book.id))
    const failedItem = assertPartialBatch(partial, firstBody, partialBook, draft1.id)
    const beforeRetry = othersSnapshot(firstBody, partial.items.slice(1))
    await assertRetryRejections(group, book.id)
    await assertRetriedBatch(group, book.id, draft1.id, failedItem, beforeRetry)
  },
)

test(
  'CY-015 运行中重试被拒绝，进程中断后重复提交续作且不重复渲染已完成条目',
  { timeout: 900000 },
  async () => {
    const group = await cyGroup('batch-recover')
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft1 = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(11))
    const body = {
      batchId: 'cy015-recover',
      items: [
        { draftId: draft1.id, mode: 'pick', styleIds: ['STY-04'] },
        { draftId: draft1.id, mode: 'pick', styleIds: ['STY-06'] },
        { draftId: draft1.id, mode: 'pick', styleIds: ['STY-08'] },
      ],
    }
    const inflight = batchCreation(ctx, group, book.id, body)
    const inflightSettled = inflight.catch(() => undefined)
    const running = await waitForBatch(
      group,
      book.id,
      'cy015-recover',
      (batch) =>
        batch.items[0]?.status === 'completed' &&
        batch.items[1]?.status === 'running' &&
        batch.status === 'running',
    )
    const doneItem = running.items[0]!
    const beforeKill = creationResponseBody(await getCreationBatch(ctx, group, book.id, 'cy015-recover'), 200)
    assert.equal(draftExportsOf(beforeKill.book as CreationBookDetail, draft1.id), 1)
    assertError(
      await retryCreationBatch(ctx, group, book.id, 'cy015-recover', {}),
      409,
      'BOOK_CREATION_BATCH_RUNNING',
    )
    ctx = await harness.restart()
    await inflightSettled
    const resumed = await batchCreation(ctx, group, book.id, body)
    assert.equal(resumed.status, 200, resumed.text)
    const resumedBody = creationResponseBody(resumed, 200)
    const batch = batchOf(resumedBody)
    assertRecoveredBatch(batch, doneItem)
    assert.equal(draftExportsOf(resumedBody.book as CreationBookDetail, draft1.id), 3)
    const duplicate = await batchCreation(ctx, group, book.id, body)
    assert.equal(duplicate.status, 200, duplicate.text)
    assert.deepEqual(
      batchOf(creationResponseBody(duplicate, 200)).items.map((item) => item.runId),
      batch.items.map((item) => item.runId),
    )
    const catalog = await fetchCreationCatalog(ctx, group, book.id)
    assert.equal(catalog.runs.filter((run) => run.batchId === 'cy015-recover').length, 3)
    const status = await creationBatchStatus(ctx, group, book.id)
    const batchStatus = creationResponseBody(status, 200).batchStatus as Record<string, unknown>
    assert.equal(batchStatus.workTempFiles, 0)
  },
)
