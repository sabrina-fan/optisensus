import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationBookOf,
  creationResponseBody,
  creationRunOf,
  fetchCreationCatalog,
  freshAudioBytes,
  getCreationBatch,
  seedFreeProfiles,
  type CreationBatchItemView,
  type CreationBookDetail,
  type CreationRunView,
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

function draftExports(book: CreationBookDetail, draftId: string) {
  const draft = book.drafts.find((entry) => entry.id === draftId)
  assert.ok(draft)
  return draft.exports
}

function exportOfItem(
  book: CreationBookDetail,
  item: CreationBatchItemView,
): CreationBookDetail['drafts'][number]['exports'][number] {
  const found = draftExports(book, item.draftId).find((entry) => entry.id === item.exportId)
  assert.ok(found, `未找到条目 ${item.index} 的导出 ${item.exportId}`)
  return found
}

type DraftExport = CreationBookDetail['drafts'][number]['exports'][number]
type DraftIds = { draft1: string; draft2: string; draft3: string }

async function runSingleModes(
  group: SyntheticGroup,
  bookId: string,
  draft1: string,
  draft2: string,
): Promise<{ smartRun: CreationRunView; randomRun: CreationRunView; smartExport: DraftExport }> {
  const singleSmart = await createCreation(ctx, group, bookId, draft1, { mode: 'smart' })
  assert.equal(singleSmart.status, 200, singleSmart.text)
  const smartRun = creationRunOf(creationResponseBody(singleSmart))
  assert.equal(smartRun.kind, 'single')
  assert.equal(smartRun.status, 'completed')
  assert.equal(smartRun.mode, 'smart')
  assert.equal(smartRun.batchId, null)
  assert.equal(smartRun.batchIndex, null)
  assert.ok(smartRun.styleId && smartRun.draftExportId)
  const smartExport = draftExports(creationBookOf(singleSmart), draft1).find(
    (entry) => entry.id === smartRun.draftExportId,
  )!
  assert.equal(smartExport.creation?.mode, 'smart')
  assert.equal(smartExport.creation?.styleId, smartRun.styleId)

  const singleRandom = await createCreation(ctx, group, bookId, draft2, { mode: 'random' })
  assert.equal(singleRandom.status, 200, singleRandom.text)
  const randomRun = creationRunOf(creationResponseBody(singleRandom))
  assert.equal(randomRun.kind, 'single')
  assert.equal(randomRun.status, 'completed')
  assert.equal(randomRun.mode, 'random')
  assert.ok(randomRun.styleId && randomRun.draftExportId)
  const randomExport = draftExports(creationBookOf(singleRandom), draft2).find(
    (entry) => entry.id === randomRun.draftExportId,
  )!
  assert.equal(randomExport.creation?.mode, 'random')
  return { smartRun, randomRun, smartExport }
}

function modesRequestBody(
  drafts: DraftIds,
  styleIds: string[],
  smartExportId: string,
): Record<string, unknown> {
  return {
    batchId: 'cy015-modes',
    items: [
      { draftId: drafts.draft1, mode: 'pick', styleIds },
      { draftId: drafts.draft1, mode: 'pick', styleIds },
      { draftId: drafts.draft1, mode: 'pick', styleIds },
      { draftId: drafts.draft1, mode: 'smart' },
      { draftId: drafts.draft2, mode: 'random' },
      { draftId: drafts.draft3, mode: 'follow', sourceExportId: smartExportId },
      {
        draftId: drafts.draft3,
        mode: 'free',
        brief: '批量自由创作确认模型与计费',
        profileKey: 'free-default',
      },
    ],
  }
}

function assertPreparedModes(
  batch: ReturnType<typeof batchOf>,
  body: Record<string, unknown>,
): CreationRunView {
  assert.equal(batch.status, 'awaiting-confirmation')
  assert.equal(batch.enroll, true)
  assert.deepEqual(
    batch.items.map((item) => [item.index, item.mode, item.status]),
    [
      [1, 'pick', 'completed'],
      [2, 'pick', 'completed'],
      [3, 'pick', 'completed'],
      [4, 'smart', 'completed'],
      [5, 'random', 'completed'],
      [6, 'follow', 'completed'],
      [7, 'free', 'awaiting-confirmation'],
    ],
  )
  assert.equal(batch.summary.total, 7)
  assert.equal(batch.summary.completed, 6)
  assert.equal(batch.summary.awaitingConfirmation, 1)
  assert.equal(batch.summary.enrolled, 6)
  assert.equal(batch.summary.failed, 0)
  const preparedRuns = body.creations as Record<string, unknown>[]
  assert.deepEqual(
    preparedRuns.map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
  const freeRun = preparedRuns[6] as unknown as CreationRunView
  assert.equal(freeRun.status, 'awaiting-confirmation')
  assert.equal(freeRun.mode, 'free')
  assert.ok(freeRun.confirmation)
  return freeRun
}

function assertPickRotation(
  batch: ReturnType<typeof batchOf>,
  book: CreationBookDetail,
  styleIds: string[],
): DraftExport[] {
  assert.deepEqual(
    batch.items.slice(0, 3).map((item) => [item.styleId, item.layoutOption]),
    [
      ['STY-02', 1],
      ['STY-03', 2],
      ['STY-01', 0],
    ],
  )
  for (const [offset, item] of batch.items.slice(0, 3).entries()) {
    const reason = String((item.plan as Record<string, unknown>).reason)
    assert.match(reason, new RegExp(`第 ${offset + 1}/3 款`, 'u'))
    assert.deepEqual(item.request, {
      mode: 'pick',
      styleIds,
      batchId: 'cy015-modes',
      batchIndex: offset + 1,
    })
    assert.equal(item.enroll?.status, 'enrolled')
  }
  const pickExports = batch.items.slice(0, 3).map((item) => exportOfItem(book, item))
  assert.deepEqual(
    pickExports.map((entry) => [entry.creation?.styleId, entry.creation?.layout]),
    [
      ['STY-02', 1],
      ['STY-03', 2],
      ['STY-01', 0],
    ],
  )
  assert.equal(new Set(pickExports.map((entry) => entry.sha256)).size, 3)
  assert.equal(new Set(pickExports.map((entry) => entry.filmVersionId)).size, 3)
  assert.equal(new Set(pickExports.map((entry) => entry.creation?.runId)).size, 3)
  return pickExports
}

function assertFollowBinding(
  batch: ReturnType<typeof batchOf>,
  book: CreationBookDetail,
  smartExport: DraftExport,
): void {
  const followExport = exportOfItem(book, batch.items[5]!)
  const follow = followExport.creation!
  const smart = smartExport.creation!
  assert.equal(follow.mode, 'follow')
  assert.equal(follow.styleId, smart.styleId)
  assert.equal(follow.layout, smart.layout)
  assert.deepEqual(follow.rhythm, smart.rhythm)
  assert.equal(follow.source?.exportId, smartExport.id)
  assert.equal(batch.items[3]!.enroll?.status, 'enrolled')
  assert.equal(batch.items[4]!.enroll?.status, 'enrolled')
}

async function confirmFree(
  group: SyntheticGroup,
  bookId: string,
  freeRun: CreationRunView,
): Promise<CreationRunView> {
  const confirmation = freeRun.confirmation as Record<string, unknown>
  const confirmed = await confirmCreation(ctx, group, bookId, freeRun.id, {
    confirmationId: confirmation.id,
    billingDigest: confirmation.digest,
    confirmed: true,
  })
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedRun = creationResponseBody(confirmed).creation as unknown as CreationRunView
  assert.equal(confirmedRun.status, 'completed')
  assert.ok(confirmedRun.draftExportId)
  return confirmedRun
}

function assertCompletedBatch(
  batch: ReturnType<typeof batchOf>,
  freeRun: CreationRunView,
  confirmedRun: CreationRunView,
): void {
  assert.equal(batch.status, 'completed')
  assert.deepEqual(
    batch.items.map((item) => item.status),
    ['completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed'],
  )
  const freeItem = batch.items[6]!
  assert.equal(freeItem.runId, freeRun.id)
  assert.equal(freeItem.exportId, confirmedRun.draftExportId)
  assert.equal(freeItem.enroll?.status, 'enrolled')
  assert.ok(freeItem.enroll?.projectId?.startsWith('prj_'))
  assert.equal(batch.summary.completed, 7)
  assert.equal(batch.summary.awaitingConfirmation, 0)
  assert.equal(batch.summary.enrolled, 7)
  assert.equal(batch.summary.failed, 0)
}

function assertCompletedBook(
  body: Record<string, unknown>,
  batch: ReturnType<typeof batchOf>,
  drafts: DraftIds,
  firstPick: DraftExport,
): void {
  assert.deepEqual(
    (body.creations as Record<string, unknown>[]).map((run) => run.id),
    batch.items.map((item) => item.runId),
  )
  const book = body.book as CreationBookDetail
  assert.equal(draftExports(book, drafts.draft1).length, 5)
  assert.equal(draftExports(book, drafts.draft2).length, 2)
  assert.equal(draftExports(book, drafts.draft3).length, 2)
  assert.equal(
    draftExports(book, drafts.draft1).find((entry) => entry.id === firstPick.id)?.sha256,
    firstPick.sha256,
  )
}

async function assertFinalCatalog(
  group: SyntheticGroup,
  bookId: string,
  ids: { smartRun: CreationRunView; randomRun: CreationRunView; confirmedRun: CreationRunView },
): Promise<void> {
  const catalog = await fetchCreationCatalog(ctx, group, bookId)
  assert.equal(catalog.runs.filter((run) => run.batchId === 'cy015-modes').length, 7)
  assert.ok(catalog.runs.some((run) => run.id === ids.smartRun.id))
  assert.ok(catalog.runs.some((run) => run.id === ids.randomRun.id))
  assert.ok(catalog.sources.some((entry) => entry.exportId === ids.confirmedRun.draftExportId))
}

test(
  'CY-015-B 一键与批量覆盖五种模式，指定风格按选择顺序轮换并绑定不同版式',
  { timeout: 900000 },
  async () => {
    const group = await cyGroup('batch-modes')
    seedFreeProfiles(harness, group.namespace)
    await createFreePricingRule(ctx, group)
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft1 = await createDraftWithAudio(ctx, group, book.id)
    const draft2 = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(3))
    const draft3 = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(4))
    const drafts = { draft1: draft1.id, draft2: draft2.id, draft3: draft3.id }
    const { smartRun, randomRun, smartExport } = await runSingleModes(
      group,
      book.id,
      drafts.draft1,
      drafts.draft2,
    )
    const styleIds = ['STY-02', 'STY-03', 'STY-01']
    const body = modesRequestBody(drafts, styleIds, smartExport.id)

    const prepared = await batchCreation(ctx, group, book.id, body)
    assert.equal(prepared.status, 200, prepared.text)
    const preparedBody = creationResponseBody(prepared, 200)
    const preparedBatch = batchOf(preparedBody)
    const freeRun = assertPreparedModes(preparedBatch, preparedBody)
    const preparedBook = preparedBody.book as CreationBookDetail
    const pickExports = assertPickRotation(preparedBatch, preparedBook, styleIds)
    assertFollowBinding(preparedBatch, preparedBook, smartExport)

    const confirmedRun = await confirmFree(group, book.id, freeRun)
    const fetched = await getCreationBatch(ctx, group, book.id, 'cy015-modes')
    assert.equal(fetched.status, 200, fetched.text)
    const fetchedBody = creationResponseBody(fetched, 200)
    const completedBatch = batchOf(fetchedBody)
    assertCompletedBatch(completedBatch, freeRun, confirmedRun)
    assertCompletedBook(fetchedBody, completedBatch, drafts, pickExports[0]!)
    await assertFinalCatalog(group, book.id, { smartRun, randomRun, confirmedRun })
  },
)
