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
  assert.ok(draft, `未找到制作任务 ${draftId}`)
  return draft.exports.length
}

function assertSubmittedBatch(
  batch: ReturnType<typeof batchOf>,
  firstBody: Record<string, unknown>,
  ids: { bookId: string; draft1: string; draft2: string },
): void {
  assert.equal(batch.id, 'cy015-lifecycle')
  assert.equal(batch.bookId, ids.bookId)
  assert.equal(batch.status, 'completed')
  assert.equal(batch.enroll, true)
  assert.equal(batch.items.length, 4)
  assert.deepEqual(
    batch.items.map((item) => [item.index, item.draftId, item.mode, item.status]),
    [
      [1, ids.draft1, 'smart', 'completed'],
      [2, ids.draft1, 'random', 'completed'],
      [3, ids.draft1, 'pick', 'completed'],
      [4, ids.draft2, 'pick', 'completed'],
    ],
  )
  assert.equal(batch.items[2]!.styleId, 'STY-07')
  assert.equal(batch.items[3]!.styleId, 'STY-10')
  for (const item of batch.items) {
    assert.ok(item.runId?.startsWith('bcr_'))
    assert.ok(item.exportId?.startsWith('final-'))
    assert.equal(item.attempts, 1)
    assert.equal(item.enroll?.status, 'enrolled')
    assert.ok(item.enroll?.projectId?.startsWith('prj_'))
    assert.ok(item.enroll?.handoffId?.startsWith('hof_'))
  }
  assert.equal(batch.summary.total, 4)
  assert.equal(batch.summary.completed, 4)
  assert.equal(batch.summary.failed, 0)
  assert.equal(batch.summary.enrolled, 4)
  assert.equal(batch.summary.pending, 0)
  assert.equal(batch.summary.running, 0)
  const creations = firstBody.creations as Record<string, unknown>[]
  assert.equal(creations.length, 4)
  assert.deepEqual(
    creations.map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
  const afterBook = firstBody.book as CreationBookDetail
  assert.equal(draftExportsOf(afterBook, ids.draft1), 3)
  assert.equal(draftExportsOf(afterBook, ids.draft2), 1)
}

async function assertDuplicateAndConflict(
  group: SyntheticGroup,
  bookId: string,
  body: Record<string, unknown>,
  batch: ReturnType<typeof batchOf>,
  draft1: string,
): Promise<void> {
  const duplicate = await batchCreation(ctx, group, bookId, body)
  assert.equal(duplicate.status, 200, duplicate.text)
  const duplicateBody = creationResponseBody(duplicate, 200)
  assert.equal(batchOf(duplicateBody).id, 'cy015-lifecycle')
  assert.deepEqual(
    (duplicateBody.creations as Record<string, unknown>[]).map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
  const catalogAfterDuplicate = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalogAfterDuplicate.runs.filter((run) => run.batchId === 'cy015-lifecycle').length, 4)
  const conflict = await batchCreation(ctx, group, bookId, {
    batchId: 'cy015-lifecycle',
    items: [{ draftId: draft1, mode: 'random' }],
  })
  assertError(conflict, 409, 'BOOK_CREATION_BATCH_CONFLICT')
}

async function assertFetchedAndStatus(
  group: SyntheticGroup,
  bookId: string,
  batch: ReturnType<typeof batchOf>,
): Promise<void> {
  const fetched = await getCreationBatch(ctx, group, bookId, 'cy015-lifecycle')
  assert.equal(fetched.status, 200, fetched.text)
  const fetchedBatch = batchOf(creationResponseBody(fetched, 200))
  assert.equal(fetchedBatch.id, 'cy015-lifecycle')
  assert.deepEqual(
    fetchedBatch.items.map((item) => item.runId),
    batch.items.map((item) => item.runId),
  )
  const status = await creationBatchStatus(ctx, group, bookId)
  assert.equal(status.status, 200, status.text)
  const statusBody = creationResponseBody(status, 200)
  const batchStatus = statusBody.batchStatus as Record<string, unknown>
  assert.equal(typeof batchStatus.scheduler, 'object')
  assert.equal(typeof batchStatus.cas, 'object')
  assert.equal(typeof batchStatus.workRoot, 'string')
  assert.equal(batchStatus.workTempFiles, 0)
}

test('CY-015 批量执行返回摘要与条目，重复提交幂等，不同请求冲突且状态可查', { timeout: 600000 }, async () => {
  const group = await cyGroup('batch-exec')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft1 = await createDraftWithAudio(ctx, group, book.id)
  const draft2 = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(7))
  const body = {
    batchId: 'cy015-lifecycle',
    items: [
      { draftId: draft1.id, mode: 'smart' },
      { draftId: draft1.id, mode: 'random' },
      { draftId: draft1.id, mode: 'pick', styleIds: ['STY-07', 'STY-10'] },
      { draftId: draft2.id, mode: 'pick', styleIds: ['STY-07', 'STY-10'] },
    ],
  }
  const submitted = await batchCreation(ctx, group, book.id, body)
  assert.equal(submitted.status, 200, submitted.text)
  const firstBody = creationResponseBody(submitted, 200)
  const batch = batchOf(firstBody)
  assertSubmittedBatch(batch, firstBody, { bookId: book.id, draft1: draft1.id, draft2: draft2.id })
  await assertDuplicateAndConflict(group, book.id, body, batch, draft1.id)
  await assertFetchedAndStatus(group, book.id, batch)
})
