import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, requestStudio } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import {
  batchCreation,
  batchOf,
  createDraftWithAudio,
  creationBatchStatus,
  creationResponseBody,
  fetchCreationCatalog,
  freshAudioBytes,
  getCreationBatch,
  retryCreationBatch,
  type CreationBatchStatusView,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

const DRAFT_COUNT = 6
const ITEMS_PER_DRAFT = 5
const STYLE_CYCLE = ['STY-02', 'STY-03', 'STY-04', 'STY-02', 'STY-03'] as const
const ITEM_ESTIMATE_BYTES = 2 * 1024 * 1024 + 268844 * 2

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

async function statusOf(
  group: SyntheticGroup,
  bookId: string,
  cookie?: string,
): Promise<CreationBatchStatusView> {
  const response = await creationBatchStatus(ctx, group, bookId, cookie)
  assert.equal(response.status, 200, response.text)
  return creationResponseBody(response, 200).batchStatus as CreationBatchStatusView
}

function thirtyRequest(draftIds: string[]) {
  const items = draftIds.flatMap((draftId) =>
    STYLE_CYCLE.map((styleId) => ({ draftId, mode: 'pick', styleIds: [styleId] })),
  )
  assert.equal(items.length, 30)
  return { items, requestBody: { batchId: 'cy015-thirty', items } }
}

function assertThirtyItems(batch: ReturnType<typeof batchOf>): void {
  assert.equal(batch.status, 'completed')
  assert.equal(batch.items.length, 30)
  assert.deepEqual(
    batch.items.map((item) => item.index),
    Array.from({ length: 30 }, (_, index) => index + 1),
  )
  assert.ok(batch.items.every((item) => item.status === 'completed'))
  assert.ok(batch.items.every((item) => item.enroll?.status === 'enrolled'))
  assert.ok(batch.items.every((item) => item.attempts === 1))
  assert.equal(new Set(batch.items.map((item) => item.runId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.exportId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.enroll?.projectId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.enroll?.handoffId)).size, 30)
  assert.equal(batch.summary.total, 30)
  assert.equal(batch.summary.completed, 30)
  assert.equal(batch.summary.failed, 0)
  assert.equal(batch.summary.pending, 0)
  assert.equal(batch.summary.running, 0)
  assert.equal(batch.summary.enrolled, 30)
  assert.equal(batch.summary.enrollFailed, 0)
  assert.equal(batch.summary.concurrency.maxParallel, 4)
  assert.ok(batch.summary.concurrency.peakActive >= 2)
  assert.ok(batch.summary.concurrency.peakActive <= 4)
  assert.ok(batch.summary.concurrency.peakQueued >= 1)
  assert.equal(batch.summary.concurrency.peakReservedBytes, 30 * ITEM_ESTIMATE_BYTES)
  assert.equal(batch.summary.concurrency.diskBudgetBytes, 64 * 1024 * 1024 * 1024)
  assert.ok(batch.summary.cas)
  assert.ok((batch.summary.cas.hits ?? 0) >= 12, JSON.stringify(batch.summary.cas))
  assert.ok((batch.summary.cas.misses ?? 0) >= 1)
  assert.ok((batch.summary.cas.writes ?? 0) >= 1)
  assert.ok((batch.summary.cas.bytes ?? 0) > 0)
}

function assertThirtyCreations(body: Record<string, unknown>, batch: ReturnType<typeof batchOf>): void {
  const creations = body.creations as Record<string, unknown>[]
  assert.deepEqual(
    creations.map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
}

function assertThirtyExports(body: Record<string, unknown>, draftIds: string[]): void {
  const book = body.book as CreationBookDetail
  for (const draftId of draftIds) {
    const draft = book.drafts.find((entry) => entry.id === draftId)!
    assert.equal(draft.exports.length, ITEMS_PER_DRAFT)
    const creationExports = draft.exports.map((entry) => entry.creation!)
    assert.deepEqual(
      creationExports.map((entry) => entry.styleId),
      [...STYLE_CYCLE],
    )
    assert.ok(creationExports.every((entry) => entry.batchId === 'cy015-thirty'))
    assert.equal(new Set(creationExports.map((entry) => entry.runId)).size, ITEMS_PER_DRAFT)
    assert.equal(new Set(draft.exports.map((entry) => entry.id)).size, ITEMS_PER_DRAFT)
  }
}

async function verifyThirtyBatch(
  group: SyntheticGroup,
  bookId: string,
  draftIds: string[],
): Promise<{
  body: Record<string, unknown>
  batchId: string
  items: ReturnType<typeof batchOf>['items']
  requestBody: Record<string, unknown>
}> {
  const { requestBody } = thirtyRequest(draftIds)
  const submitted = await batchCreation(ctx, group, bookId, requestBody)
  assert.equal(submitted.status, 200, submitted.text)
  const body = creationResponseBody(submitted, 200)
  const batch = batchOf(body)
  assertThirtyItems(batch)
  assertThirtyCreations(body, batch)
  assertThirtyExports(body, draftIds)
  return { body, batchId: 'cy015-thirty', items: batch.items, requestBody }
}

async function verifyDuplicateAndRetryAreNoOps(
  group: SyntheticGroup,
  bookId: string,
  result: Awaited<ReturnType<typeof verifyThirtyBatch>>,
): Promise<void> {
  const before = await statusOf(group, bookId)
  assert.equal(before.scheduler.active, 0)
  assert.equal(before.scheduler.queued, 0)
  assert.equal(before.scheduler.reservedBytes, 0)
  assert.equal(before.scheduler.rejected, 0)
  assert.equal(before.scheduler.waitingAdmissions, 0)
  assert.ok((before.scheduler.completed ?? 0) >= 30)
  assert.equal(before.scheduler.peakActive, 4)
  assert.equal(before.scheduler.peakQueued, 2)
  assert.equal(before.scheduler.peakReservedBytes, 30 * ITEM_ESTIMATE_BYTES)
  assert.equal(before.workTempFiles, 0)

  const duplicate = await batchCreation(ctx, group, bookId, result.requestBody)
  assert.equal(duplicate.status, 200, duplicate.text)
  const duplicateBatch = batchOf(creationResponseBody(duplicate, 200))
  assert.deepEqual(
    duplicateBatch.items.map((item) => item.runId),
    result.items.map((item) => item.runId),
  )
  const noop = await retryCreationBatch(ctx, group, bookId, result.batchId, { body: { items: [1] } })
  assert.equal(noop.status, 200, noop.text)
  const noopBatch = batchOf(creationResponseBody(noop, 200))
  assert.deepEqual(
    noopBatch.items.map((item) => [item.status, item.runId, item.exportId]),
    result.items.map((item) => [item.status, item.runId, item.exportId]),
  )
  assertError(
    await retryCreationBatch(ctx, group, bookId, result.batchId, { body: { items: [31] } }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await retryCreationBatch(ctx, group, bookId, result.batchId, { body: { items: [0] } }),
    400,
    'INVALID_BOOK_INPUT',
  )
  const catalog = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalog.runs.filter((run) => run.batchId === result.batchId).length, 30)
  const after = await statusOf(group, bookId)
  assert.deepEqual(after.cas, before.cas)
  assert.equal(after.scheduler.completed, before.scheduler.completed)
  assert.equal(after.workTempFiles, 0)
}

async function verifyAccessAndIsolation(
  group: SyntheticGroup,
  bookId: string,
  result: Awaited<ReturnType<typeof verifyThirtyBatch>>,
): Promise<void> {
  const email = 'cy015-thirty-viewer@example.test'
  const viewer = await createActiveAccount(ctx, email, 'CY-015 只读成员')
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewed = await getCreationBatch(ctx, group, bookId, result.batchId, viewer.cookie)
  assert.equal(viewed.status, 200, viewed.text)
  assert.equal(batchOf(creationResponseBody(viewed, 200)).items.length, 30)
  const viewerStatus = await creationBatchStatus(ctx, group, bookId, viewer.cookie)
  assert.equal(viewerStatus.status, 200, viewerStatus.text)
  const viewerBody = {
    batchId: 'viewer-batch',
    items: [{ draftId: result.items[0]!.draftId, mode: 'smart' }],
  }
  assertError(await batchCreation(ctx, group, bookId, viewerBody, viewer.cookie), 403, 'ROLE_FORBIDDEN')
  assertError(
    await retryCreationBatch(ctx, group, bookId, result.batchId, { cookie: viewer.cookie }),
    403,
    'ROLE_FORBIDDEN',
  )
  const anonymousCreate = await requestStudio(ctx, group, bookId, {
    method: 'POST',
    suffix: '/creation/batch',
    body: viewerBody,
    cookie: '',
  })
  assert.equal(anonymousCreate.status, 401)
  const anonymousStatus = await requestStudio(ctx, group, bookId, {
    method: 'GET',
    suffix: '/creation/batch/status',
    cookie: '',
  })
  assert.equal(anonymousStatus.status, 401)

  const other = await cyGroup('batch-thirty-other')
  assertError(
    await batchCreation(ctx, other, bookId, { ...viewerBody, batchId: 'other-batch' }),
    404,
    'BOOK_NOT_FOUND',
  )
  assertError(
    await getCreationBatch(ctx, other, bookId, result.batchId),
    404,
    'BOOK_CREATION_BATCH_NOT_FOUND',
  )
  assertError(await creationBatchStatus(ctx, other, bookId), 404, 'BOOK_NOT_FOUND')
  assertError(
    await retryCreationBatch(ctx, other, bookId, result.batchId, {}),
    404,
    'BOOK_CREATION_BATCH_NOT_FOUND',
  )
  const catalog = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalog.runs.filter((run) => run.batchId === 'viewer-batch').length, 0)
  assert.equal(catalog.runs.filter((run) => run.batchId === 'other-batch').length, 0)
}

test(
  'CY-015 满 30 条批量：CAS 复用、并发上限、重复提交无重复渲染与权限隔离',
  { timeout: 900000 },
  async () => {
    const group = await cyGroup('batch-thirty')
    const book = await importStudioBook(ctx, group, studioPdf())
    const draftIds: string[] = []
    for (let index = 0; index < DRAFT_COUNT; index += 1) {
      const draft = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(index + 1))
      draftIds.push(draft.id)
    }
    const result = await verifyThirtyBatch(group, book.id, draftIds)
    await verifyDuplicateAndRetryAreNoOps(group, book.id, result)
    await verifyAccessAndIsolation(group, book.id, result)
  },
)
