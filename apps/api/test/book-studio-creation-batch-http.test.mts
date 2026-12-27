import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { assertError, draftOf, verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  fetchCreationCatalog,
  freshAudioBytes,
  planCreation,
  seedFreeProfiles,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

let harness: BookStudioApiHarness | undefined
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness?.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

function confirmBodyOf(confirmation: unknown): {
  confirmationId: string
  billingDigest: string
  confirmed: true
} {
  assert.ok(typeof confirmation === 'object' && confirmation !== null)
  const record = confirmation as Record<string, unknown>
  return {
    confirmationId: String(record.id),
    billingDigest: String(record.digest),
    confirmed: true,
  }
}

type CreationDraft = CreationBookDetail['drafts'][number]
type CreationExport = CreationDraft['exports'][number]

type BatchEnv = {
  group: SyntheticGroup
  bookId: string
  draft1: Awaited<ReturnType<typeof createDraftWithAudio>>
  draft2: Awaited<ReturnType<typeof createDraftWithAudio>>
}

type PickSource = {
  export: CreationExport
  creation: NonNullable<CreationExport['creation']>
  layout: 0 | 1 | 2
}

function creationDraftOf(book: CreationBookDetail, draftId: string): CreationDraft {
  return draftOf(book as unknown as Parameters<typeof draftOf>[0], draftId) as CreationDraft
}

async function verifySmartAndRandom(env: BatchEnv): Promise<void> {
  const smart = creationResponseBody(
    await createCreation(ctx, env.group, env.bookId, env.draft1.id, { mode: 'smart' }),
  )
  const smartRun = smart.creation as Record<string, unknown>
  assert.equal(smartRun.status, 'completed')
  assert.equal(smartRun.mode, 'smart')
  assert.equal(smartRun.kind, 'single')
  assert.deepEqual(smartRun.request, { mode: 'smart' })
  const smartPlan = smartRun.plan as Record<string, unknown>
  assert.deepEqual(smartPlan.request, { mode: 'smart' })
  assert.equal((smartPlan.ranking as unknown[]).length, 34)
  assert.match(String(smartPlan.seed), /^[0-9a-f]{16}$/u)
  const smartDraft = creationDraftOf(smart.book as CreationBookDetail, env.draft1.id)
  const smartExport = smartDraft.exports.find((entry) => entry.id === smartRun.draftExportId)!
  assert.ok(smartExport.creation)
  assert.equal(smartExport.creation.mode, 'smart')
  assert.equal(smartExport.creation.styleId, smartRun.styleId)
  assert.equal(smartExport.creation.layout, smartRun.layoutOption)
  assert.equal(smartExport.creation.summary.sha256, smartExport.sha256)
  await verifyPlayableFilm(smartExport, env.draft1.revision, smartExport.creation.layout)

  const random = creationResponseBody(
    await createCreation(ctx, env.group, env.bookId, env.draft1.id, { mode: 'random' }),
  )
  const randomRun = random.creation as Record<string, unknown>
  assert.equal(randomRun.status, 'completed')
  assert.equal(randomRun.mode, 'random')
  assert.deepEqual(randomRun.request, { mode: 'random' })
  const randomPlan = randomRun.plan as Record<string, unknown>
  assert.deepEqual(randomPlan.request, { mode: 'random' })
  assert.equal((randomPlan.ranking as unknown[]).length, 34)
  const randomDraft = creationDraftOf(random.book as CreationBookDetail, env.draft1.id)
  const randomExport = randomDraft.exports.find((entry) => entry.id === randomRun.draftExportId)!
  assert.ok(randomExport.creation)
  assert.equal(randomExport.creation.mode, 'random')
  assert.equal(randomExport.creation.styleId, randomRun.styleId)
  const replayed = await planCreation(ctx, env.group, env.bookId, env.draft1.id, { mode: 'random' })
  assert.equal(replayed.status, 200, replayed.text)
  const replayedPlan = (creationResponseBody(replayed) as { plan: Record<string, unknown> }).plan
  assert.deepEqual(replayedPlan.ranking, randomPlan.ranking)
  assert.equal(replayedPlan.styleId, randomPlan.styleId)
  assert.equal(replayedPlan.seed, randomPlan.seed)
}

async function createPickSource(env: BatchEnv): Promise<PickSource> {
  const sourcePick = creationResponseBody(
    await createCreation(ctx, env.group, env.bookId, env.draft1.id, {
      mode: 'pick',
      styleIds: ['STY-03', 'STY-05'],
    }),
  )
  const sourceRun = sourcePick.creation as Record<string, unknown>
  const sourceBook = sourcePick.book as CreationBookDetail
  const sourceDraft = creationDraftOf(sourceBook, env.draft1.id)
  const sourceExport = sourceDraft.exports.find((entry) => entry.id === sourceRun.draftExportId)!
  assert.ok(sourceExport.creation)
  return { export: sourceExport, creation: sourceExport.creation, layout: sourceExport.creation.layout }
}

async function rejectInvalidBatchItems(env: BatchEnv): Promise<string> {
  const batchId = 'cy012-batch-1'
  const beforeBatch = await fetchCreationCatalog(ctx, env.group, env.bookId)
  const beforeRuns = beforeBatch.runs.length
  const badBatch = await batchCreation(ctx, env.group, env.bookId, {
    batchId: 'cy012-bad-batch',
    items: [{ draftId: env.draft1.id, mode: 'pick', styleIds: [] }],
  })
  assertError(badBatch, 400, 'BOOK_CREATION_STYLE_INVALID')
  assertError(
    await batchCreation(ctx, env.group, env.bookId, {
      batchId: 'cy012-bad-batch',
      items: [{ draftId: env.draft1.id, mode: 'follow' }],
    }),
    400,
    'BOOK_CREATION_SOURCE_INVALID',
  )
  const afterBad = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(afterBad.runs.length, beforeRuns)
  return batchId
}

async function submitBatch(
  env: BatchEnv,
  source: PickSource,
  batchId: string,
): Promise<{
  batchBody: { book: CreationBookDetail; creations: Record<string, unknown>[] }
  runs: Record<string, unknown>[]
}> {
  const batchResponse = await batchCreation(ctx, env.group, env.bookId, {
    batchId,
    items: [
      { draftId: env.draft1.id, mode: 'smart' },
      { draftId: env.draft1.id, mode: 'random' },
      { draftId: env.draft1.id, mode: 'pick', styleIds: ['STY-07', 'STY-10'] },
      { draftId: env.draft1.id, mode: 'pick', styleIds: ['STY-07', 'STY-10'] },
      { draftId: env.draft2.id, mode: 'follow', sourceExportId: source.export.id },
      {
        draftId: env.draft2.id,
        mode: 'free',
        brief: '批量自由创作确认模型与计费',
        profileKey: 'free-default',
      },
    ],
  })
  assert.equal(batchResponse.status, 200, batchResponse.text)
  const batchBody = batchResponse.body as {
    status: string
    book: CreationBookDetail
    creations: Record<string, unknown>[]
  }
  assert.equal(batchBody.status, 'ok')
  assert.equal(batchBody.creations.length, 6)
  const runs = batchBody.creations
  for (const [index, run] of runs.entries()) {
    assert.equal(run.kind, 'batch')
    assert.equal(run.batchId, batchId)
    assert.equal(run.batchIndex, index + 1)
  }
  assert.deepEqual(
    runs.map((run) => run.mode),
    ['smart', 'random', 'pick', 'pick', 'follow', 'free'],
  )
  return { batchBody, runs }
}

function verifyBatchRunList(runs: Record<string, unknown>[], batchId: string, source: PickSource): void {
  const pickFirst = runs[2]!
  const pickSecond = runs[3]!
  assert.equal(pickFirst.status, 'completed')
  assert.equal(pickFirst.styleId, 'STY-07')
  assert.equal(pickSecond.styleId, 'STY-10')
  assert.equal((pickFirst.plan as Record<string, unknown>).batchIndex, 3)
  assert.deepEqual((pickFirst.plan as Record<string, unknown>).request, {
    mode: 'pick',
    styleIds: ['STY-07', 'STY-10'],
    batchId,
    batchIndex: 3,
  })
  assert.match(String((pickFirst.plan as Record<string, unknown>).reason), /第 1\/2 款/u)
  assert.match(String((pickSecond.plan as Record<string, unknown>).reason), /第 2\/2 款/u)
  const smartBatchRun = runs[0]!
  const randomBatchRun = runs[1]!
  assert.equal(smartBatchRun.status, 'completed')
  assert.equal(randomBatchRun.status, 'completed')
  assert.notEqual(smartBatchRun.styleId, randomBatchRun.styleId)
  const followBatchRun = runs[4]!
  assert.equal(followBatchRun.status, 'completed')
  assert.equal(followBatchRun.styleId, source.creation.styleId)
  assert.equal(followBatchRun.layoutOption, source.layout)
  assert.equal(followBatchRun.sourceExportId, source.export.id)
  const freeBatchRun = runs[5]!
  assert.equal(freeBatchRun.status, 'awaiting-confirmation')
  assert.equal(freeBatchRun.render, null)
  assert.equal(freeBatchRun.draftExportId, null)
  assert.ok(freeBatchRun.confirmation)
}

function verifyBatchDraftOneExports(
  book: CreationBookDetail,
  env: BatchEnv,
  runs: Record<string, unknown>[],
  batchId: string,
): void {
  const finalDraft1 = creationDraftOf(book, env.draft1.id)
  const pickFirst = runs[2]!
  const pickSecond = runs[3]!
  const pickFirstExport = finalDraft1.exports.find((entry) => entry.id === pickFirst.draftExportId)!
  assert.ok(pickFirstExport.creation)
  assert.equal(pickFirstExport.creation.batchId, batchId)
  assert.equal(pickFirstExport.creation.batchIndex, 3)
  assert.equal(pickFirstExport.creation.styleId, 'STY-07')
  const pickSecondExport = finalDraft1.exports.find((entry) => entry.id === pickSecond.draftExportId)!
  assert.ok(pickSecondExport.creation)
  assert.equal(pickSecondExport.creation.styleId, 'STY-10')
  assert.equal(pickSecondExport.creation.batchIndex, 4)
  const smartBatchRun = runs[0]!
  const randomBatchRun = runs[1]!
  const smartBatchExport = finalDraft1.exports.find((entry) => entry.id === smartBatchRun.draftExportId)!
  assert.ok(smartBatchExport.creation)
  assert.equal(smartBatchExport.creation.batchId, batchId)
  assert.equal(smartBatchExport.creation.batchIndex, 1)
  assert.equal(smartBatchExport.creation.mode, 'smart')
  assert.deepEqual((smartBatchRun.plan as Record<string, unknown>).request, {
    mode: 'smart',
    batchId,
    batchIndex: 1,
  })
  const randomBatchExport = finalDraft1.exports.find((entry) => entry.id === randomBatchRun.draftExportId)!
  assert.ok(randomBatchExport.creation)
  assert.equal(randomBatchExport.creation.mode, 'random')
  assert.deepEqual((randomBatchRun.plan as Record<string, unknown>).request, {
    mode: 'random',
    batchId,
    batchIndex: 2,
  })
}

async function verifyFollowBatchExport(
  book: CreationBookDetail,
  env: BatchEnv,
  followRun: Record<string, unknown>,
  source: PickSource,
): Promise<CreationExport> {
  const finalDraft2 = creationDraftOf(book, env.draft2.id)
  assert.equal(finalDraft2.exports.length, 1)
  const followBatchExport = finalDraft2.exports.find((entry) => entry.id === followRun.draftExportId)!
  assert.ok(followBatchExport.creation)
  assert.equal(followBatchExport.creation.mode, 'follow')
  assert.equal(followBatchExport.creation.batchId, followRun.batchId)
  assert.equal(followBatchExport.creation.batchIndex, 5)
  assert.equal(followBatchExport.creation.styleId, source.creation.styleId)
  assert.equal(followBatchExport.creation.layout, source.layout)
  assert.deepEqual(followBatchExport.creation.rhythm, source.creation.rhythm)
  assert.equal(followBatchExport.creation.source?.exportId, source.export.id)
  assert.equal(followBatchExport.creation.source?.draftId, env.draft1.id)
  assert.equal(followBatchExport.source, env.draft2.audio?.versionId)
  assert.notEqual(followBatchExport.source, source.export.source)
  await verifyPlayableFilm(followBatchExport, env.draft2.revision, source.layout)
  return followBatchExport
}

async function confirmBatchFree(
  env: BatchEnv,
  freeBatchRun: Record<string, unknown>,
  batchId: string,
): Promise<CreationExport> {
  const afterPrepare = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(afterPrepare.runs.find((run) => run.id === freeBatchRun.id)?.status, 'awaiting-confirmation')
  const confirmed = await confirmCreation(
    ctx,
    env.group,
    env.bookId,
    String(freeBatchRun.id),
    confirmBodyOf(freeBatchRun.confirmation),
  )
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedBody = confirmed.body as {
    status: string
    book: CreationBookDetail
    creation: Record<string, unknown>
  }
  assert.equal(confirmedBody.status, 'ok')
  const confirmedRun = confirmedBody.creation
  assert.equal(confirmedRun.status, 'completed')
  assert.equal(confirmedRun.kind, 'batch')
  assert.equal(confirmedRun.batchId, batchId)
  assert.equal(confirmedRun.batchIndex, 6)
  const confirmedDraft2 = creationDraftOf(confirmedBody.book, env.draft2.id)
  const freeBatchExport = confirmedDraft2.exports.find((entry) => entry.id === confirmedRun.draftExportId)!
  assert.ok(freeBatchExport.creation)
  assert.equal(freeBatchExport.creation.mode, 'free')
  assert.equal(freeBatchExport.creation.batchId, batchId)
  assert.equal(freeBatchExport.creation.batchIndex, 6)
  const freeMeta = freeBatchExport.creation.free as Record<string, unknown>
  const sandbox = freeMeta.sandbox as Record<string, unknown>
  assert.equal(sandbox.frames, 252)
  assert.equal(sandbox.scratchCleaned, true)
  assert.equal(sandbox.publishableFiles, 0)
  await verifyPlayableFilm(freeBatchExport, env.draft2.revision, 0)
  return freeBatchExport
}

async function verifyBatchPersistence(
  env: BatchEnv,
  batchId: string,
  freeBatchRun: Record<string, unknown>,
  freeBatchExport: CreationExport,
): Promise<void> {
  const finalCatalog = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(finalCatalog.runs.filter((run) => run.batchId === batchId).length, 6)
  assert.equal(
    finalCatalog.runs.every((run) => run.status !== 'awaiting-confirmation'),
    true,
  )
  assert.ok(finalCatalog.sources.some((entry) => entry.exportId === freeBatchExport.id))
  assert.ok(harness)
  const restartedCtx = await harness.restart()
  ctx = restartedCtx
  const persisted = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(persisted.runs.filter((run) => run.batchId === batchId).length, 6)
  assert.equal(persisted.runs.find((run) => run.id === freeBatchRun.id)?.status, 'completed')
}

test(
  'CY-012 智能匹配、全库随机与批量五种模式：按选择顺序轮换并保留原始请求值',
  { timeout: 900000 },
  async () => {
    const group = await cyGroup('batch')
    assert.ok(harness)
    seedFreeProfiles(harness, group.namespace)
    await createFreePricingRule(ctx, group)
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft1 = await createDraftWithAudio(ctx, group, book.id)
    const draft2 = await createDraftWithAudio(ctx, group, book.id, freshAudioBytes(9))
    assert.notEqual(draft1.audio?.sha256, draft2.audio?.sha256)
    const env: BatchEnv = { group, bookId: book.id, draft1, draft2 }
    await verifySmartAndRandom(env)
    const source = await createPickSource(env)
    const batchId = await rejectInvalidBatchItems(env)
    const { batchBody, runs } = await submitBatch(env, source, batchId)
    verifyBatchRunList(runs, batchId, source)
    verifyBatchDraftOneExports(batchBody.book, env, runs, batchId)
    await verifyFollowBatchExport(batchBody.book, env, runs[4]!, source)
    const freeBatchExport = await confirmBatchFree(env, runs[5]!, batchId)
    await verifyBatchPersistence(env, batchId, runs[5]!, freeBatchExport)
  },
)
