import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import {
  importStudioBook,
  oneClickStudioDraft,
  requestStudio,
  studioDetailOf,
} from './support/book-studio-http-client.mts'
import { assertError, verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  assertFreeBindings,
  assertFreeFragmentAndSandbox,
  confirmationOf,
  creationDraftOf,
  type CreationExport,
} from './support/book-studio-creation-evidence-assert.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationBookOf,
  creationResponseBody,
  creationRunOf,
  fetchCreationCatalog,
  freshAudioBytes,
  seedFreeProfiles,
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

function freeSubmitCount(modelId: string): number {
  return harness.simulator.operations.filter((entry) => entry.kind === 'submit' && entry.modelId === modelId)
    .length
}

type DraftRef = Awaited<ReturnType<typeof createDraftWithAudio>>
type SingleEnv = { group: SyntheticGroup; bookId: string; rule: { id: string; version: number } }
type ConfirmBody = { confirmationId: unknown; billingDigest: unknown; confirmed: boolean }

async function verifyPickCreation(env: SingleEnv, draft1: DraftRef): Promise<CreationExport> {
  const pickResponse = await createCreation(ctx, env.group, env.bookId, draft1.id, {
    mode: 'pick',
    styleIds: ['STY-02'],
  })
  const pickRun = creationRunOf(creationResponseBody(pickResponse))
  const pickBook = creationBookOf(pickResponse)
  assert.equal(pickRun.status, 'completed')
  assert.equal(pickRun.mode, 'pick')
  assert.equal(pickRun.styleId, 'STY-02')
  assert.equal(pickRun.layoutOption, 1)
  assert.ok(pickRun.draftExportId)
  const pickDraft = creationDraftOf(pickBook, draft1.id)
  const pickExport = pickDraft.exports[pickDraft.exports.length - 1]!
  assert.equal(pickExport.id, pickRun.draftExportId)
  assert.ok(pickExport.creation)
  assert.equal(pickExport.creation.mode, 'pick')
  assert.equal(pickExport.creation.styleId, 'STY-02')
  assert.equal(pickExport.creation.layout, 1)
  assert.equal(pickExport.creation.summary.sha256, pickExport.sha256)
  assert.equal(pickExport.creation.summary.scenes, pickExport.motionCheck.scenes)
  assert.equal(pickExport.creation.summary.frames, 252)
  assert.equal(pickExport.creation.summary.duration, 8.4)
  assert.equal(pickExport.creation.seed, pickRun.plan.seed)
  assert.ok(pickExport.creation.rhythm.length >= 1)
  await verifyPlayableFilm(pickExport, draft1.revision, 1)
  return pickExport
}

async function buildLegacyDraft(
  env: SingleEnv,
  draft1: DraftRef,
): Promise<{ draft2: DraftRef; legacyExport: CreationExport }> {
  const draft2 = await createDraftWithAudio(ctx, env.group, env.bookId, freshAudioBytes(5))
  assert.notEqual(draft2.audio?.sha256, draft1.audio?.sha256)
  const legacyBook = studioDetailOf(
    await oneClickStudioDraft(ctx, env.group, env.bookId, draft2.id),
  ) as unknown as CreationBookDetail
  const legacyDraft = creationDraftOf(legacyBook, draft2.id)
  const legacyExport = legacyDraft.exports[0]!
  assert.equal(legacyExport.creation, undefined)
  return { draft2, legacyExport }
}

async function verifyFollowSources(
  env: SingleEnv,
  draft2: DraftRef,
  pickExport: CreationExport,
  legacyExport: CreationExport,
): Promise<void> {
  const catalog = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.ok(catalog.sources.some((entry) => entry.exportId === pickExport.id && entry.styleId === 'STY-02'))
  assert.ok(
    catalog.unavailableSources.some(
      (entry) => entry.exportId === legacyExport.id && String(entry.reason).includes('缺少可用分镜'),
    ),
  )
  assert.ok(!catalog.sources.some((entry) => entry.exportId === legacyExport.id))
  assertError(
    await createCreation(ctx, env.group, env.bookId, draft2.id, {
      mode: 'follow',
      sourceExportId: legacyExport.id,
    }),
    409,
    'BOOK_CREATION_SOURCE_UNAVAILABLE',
  )
  const afterUnavailable = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(afterUnavailable.runs.filter((run) => run.mode === 'follow').length, 0)
}

async function verifyFollowCreation(
  env: SingleEnv,
  draft1: DraftRef,
  draft2: DraftRef,
  pickExport: CreationExport,
  legacyExport: CreationExport,
): Promise<void> {
  const followResponse = await createCreation(ctx, env.group, env.bookId, draft2.id, {
    mode: 'follow',
    sourceExportId: pickExport.id,
  })
  const followRun = creationRunOf(creationResponseBody(followResponse))
  const followBook = creationBookOf(followResponse)
  assert.equal(followRun.status, 'completed')
  assert.equal(followRun.mode, 'follow')
  assert.equal(followRun.styleId, 'STY-02')
  assert.equal(followRun.layoutOption, 1)
  assert.equal(followRun.sourceExportId, pickExport.id)
  assert.ok(followRun.draftExportId)
  assert.notEqual(followRun.draftExportId, legacyExport.id)
  const followDraft = creationDraftOf(followBook, draft2.id)
  const followExport = followDraft.exports.find((entry) => entry.id === followRun.draftExportId)!
  assert.ok(followExport.creation)
  assert.equal(followExport.creation.mode, 'follow')
  assert.equal(followExport.creation.styleId, pickExport.creation!.styleId)
  assert.equal(followExport.creation.layout, pickExport.creation!.layout)
  assert.deepEqual(followExport.creation.rhythm, pickExport.creation!.rhythm)
  assert.deepEqual(followExport.creation.source, {
    exportId: pickExport.id,
    draftId: draft1.id,
    title: pickExport.creation!.summary.title,
    styleId: pickExport.creation!.styleId,
    styleName: pickExport.creation!.styleName,
    layout: pickExport.creation!.layout,
    layoutName: pickExport.creation!.layoutName,
    rhythm: pickExport.creation!.rhythm,
    summary: pickExport.creation!.summary,
  })
  assert.notEqual(followExport.creation.source?.draftId, draft2.id)
  assert.notEqual(followExport.source, pickExport.source)
  assert.equal(followExport.source, draft2.audio?.versionId)
  assert.notEqual(followExport.sha256, pickExport.sha256)
  assert.notEqual(followExport.filmVersionId, pickExport.filmVersionId)
  assert.equal(followExport.creation.summary.scenes, pickExport.creation!.summary.scenes)
  await verifyPlayableFilm(followExport, draft2.revision, 1)
}

async function prepareFreeRun(
  env: SingleEnv,
  draft1: DraftRef,
): Promise<{
  freeRun: ReturnType<typeof creationRunOf>
  confirmation: Record<string, unknown>
  confirmBody: ConfirmBody
}> {
  const beforeFreeCatalog = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.ok(beforeFreeCatalog.runs.some((run) => run.mode === 'follow'))
  const freeResponse = await createCreation(ctx, env.group, env.bookId, draft1.id, {
    mode: 'free',
    brief: '  做一张讲晨间习惯的自由画面  ',
    profileKey: 'free-default',
  })
  const freeRun = creationRunOf(creationResponseBody(freeResponse))
  assert.equal(freeRun.status, 'awaiting-confirmation')
  assert.equal(freeRun.mode, 'free')
  assert.equal(freeRun.render, null)
  assert.equal(freeRun.draftExportId, null)
  assert.equal(freeRun.model?.profileKey, 'free-default')
  assert.equal(freeRun.billing?.pricingRuleId, env.rule.id)
  assert.match(String(freeRun.billing?.digest), /^[0-9a-f]{64}$/u)
  const confirmation = freeRun.confirmation as Record<string, unknown>
  assert.match(String(confirmation.id), /^bcf_[0-9a-f]{16}$/u)
  assert.equal(confirmation.confirmedAt, null)
  assert.equal(freeSubmitCount('synthetic-book-free'), 0)
  const preparedBook = creationBookOf(freeResponse)
  const draft1Prepared = creationDraftOf(preparedBook, draft1.id)
  assert.equal(draft1Prepared.exports.length, 1)
  const confirmBody = {
    confirmationId: confirmation.id,
    billingDigest: confirmation.digest,
    confirmed: true,
  }
  return { freeRun, confirmation, confirmBody }
}

async function verifyConfirmRejections(
  env: SingleEnv,
  freeRun: ReturnType<typeof creationRunOf>,
  confirmBody: ConfirmBody,
): Promise<void> {
  assertError(
    await confirmCreation(ctx, env.group, env.bookId, freeRun.id, { ...confirmBody, confirmed: false }),
    409,
    'BOOK_CREATION_CONFIRMATION_REQUIRED',
  )
  assertError(
    await confirmCreation(ctx, env.group, env.bookId, freeRun.id, {
      ...confirmBody,
      confirmationId: 'bcf_0000000000000000',
    }),
    409,
    'BOOK_CREATION_CONFIRMATION_INVALID',
  )
  assertError(
    await confirmCreation(ctx, env.group, env.bookId, freeRun.id, {
      ...confirmBody,
      billingDigest: '0'.repeat(64),
    }),
    409,
    'BOOK_CREATION_CONFIRMATION_INVALID',
  )
  assertError(
    await confirmCreation(ctx, env.group, env.bookId, freeRun.id, { ...confirmBody, actorId: 'x' }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await confirmCreation(ctx, env.group, env.bookId, 'bcr_missing', confirmBody),
    404,
    'BOOK_CREATION_RUN_NOT_FOUND',
  )
  const stillPrepared = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(stillPrepared.runs.find((run) => run.id === freeRun.id)?.status, 'awaiting-confirmation')
  assert.equal(freeSubmitCount('synthetic-book-free'), 0)
}

async function executeFreeConfirm(
  env: SingleEnv,
  draft1: DraftRef,
  freeRun: ReturnType<typeof creationRunOf>,
  confirmBody: ConfirmBody,
): Promise<{ confirmedRun: ReturnType<typeof creationRunOf>; freeExport: CreationExport }> {
  const confirmedResponse = await confirmCreation(ctx, env.group, env.bookId, freeRun.id, confirmBody)
  const confirmedRun = creationRunOf(creationResponseBody(confirmedResponse))
  const confirmedBook = creationBookOf(confirmedResponse)
  assert.equal(confirmedRun.status, 'completed')
  assert.ok(confirmedRun.draftExportId)
  const confirmedDraft = creationDraftOf(confirmedBook, draft1.id)
  const freeExport = confirmedDraft.exports.find((entry) => entry.id === confirmedRun.draftExportId)!
  assert.ok(freeExport.creation)
  assert.equal(freeExport.creation.mode, 'free')
  assert.equal(freeExport.creation.layout, 0)
  await verifyPlayableFilm(freeExport, draft1.revision, 0)
  return { confirmedRun, freeExport }
}

async function verifyIdempotentConfirm(
  env: SingleEnv,
  draft1: DraftRef,
  freeRun: ReturnType<typeof creationRunOf>,
  confirmedRun: ReturnType<typeof creationRunOf>,
  confirmBody: ConfirmBody,
): Promise<void> {
  const idempotent = await confirmCreation(ctx, env.group, env.bookId, freeRun.id, confirmBody)
  const idempotentRun = creationRunOf(creationResponseBody(idempotent))
  assert.equal(idempotentRun.id, freeRun.id)
  assert.equal(idempotentRun.draftExportId, confirmedRun.draftExportId)
  const idempotentBook = creationBookOf(idempotent)
  const idempotentDraft = creationDraftOf(idempotentBook, draft1.id)
  assert.equal(idempotentDraft.exports.length, 2)
}

async function verifyDuplicateRejected(env: SingleEnv, draft1: DraftRef): Promise<void> {
  const duplicatePrep = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, env.group, env.bookId, draft1.id, {
        mode: 'free',
        brief: '做一张讲晨间习惯的自由画面',
        profileKey: 'free-default',
      }),
    ),
  )
  const dupConfirm = await confirmCreation(
    ctx,
    env.group,
    env.bookId,
    duplicatePrep.id,
    confirmationOf(duplicatePrep),
  )
  assertError(dupConfirm, 409, 'BOOK_CREATION_FINGERPRINT_DUPLICATE')
  const afterDup = await fetchCreationCatalog(ctx, env.group, env.bookId)
  const dupRun = afterDup.runs.find((run) => run.id === duplicatePrep.id)
  assert.equal(dupRun?.status, 'failed')
  assert.equal(dupRun?.errorCode, 'BOOK_CREATION_FINGERPRINT_DUPLICATE')
  const afterDupBook = studioDetailOf(
    await requestStudio(ctx, env.group, env.bookId, { method: 'GET', suffix: '' }),
  ) as unknown as CreationBookDetail
  assert.equal(creationDraftOf(afterDupBook, draft1.id).exports.length, 2)
}

async function verifyMaliciousAndInvalidRejected(env: SingleEnv, draft1: DraftRef): Promise<string> {
  const evilPrep = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, env.group, env.bookId, draft1.id, {
        mode: 'free',
        brief: '尝试读取宿主文件与任意模块',
        profileKey: 'free-evil',
      }),
    ),
  )
  const evilConfirm = await confirmCreation(ctx, env.group, env.bookId, evilPrep.id, confirmationOf(evilPrep))
  assertError(evilConfirm, 422, 'BOOK_CREATION_AST_REJECTED')
  const invalidPrep = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, env.group, env.bookId, draft1.id, {
        mode: 'free',
        brief: '返回无效格式',
        profileKey: 'free-invalid',
      }),
    ),
  )
  const invalidConfirm = await confirmCreation(
    ctx,
    env.group,
    env.bookId,
    invalidPrep.id,
    confirmationOf(invalidPrep),
  )
  assertError(invalidConfirm, 422, 'BOOK_AI_INVALID_OUTPUT')
  const afterEvil = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.equal(afterEvil.runs.find((run) => run.id === evilPrep.id)?.errorCode, 'BOOK_CREATION_AST_REJECTED')
  assert.equal(afterEvil.runs.find((run) => run.id === invalidPrep.id)?.errorCode, 'BOOK_AI_INVALID_OUTPUT')
  const afterEvilBook = studioDetailOf(
    await requestStudio(ctx, env.group, env.bookId, { method: 'GET', suffix: '' }),
  ) as unknown as CreationBookDetail
  assert.equal(creationDraftOf(afterEvilBook, draft1.id).exports.length, 2)
  return evilPrep.id
}

async function verifyModelUnavailableAndRestart(
  env: SingleEnv,
  draft1: DraftRef,
  freeRun: ReturnType<typeof creationRunOf>,
  evilId: string,
): Promise<void> {
  assertError(
    await createCreation(ctx, env.group, env.bookId, draft1.id, {
      mode: 'free',
      brief: '使用不可用模型',
      profileKey: 'missing-model',
    }),
    422,
    'BOOK_CREATION_MODEL_UNAVAILABLE',
  )
  ctx = await harness.restart()
  const persisted = await fetchCreationCatalog(ctx, env.group, env.bookId)
  assert.ok(persisted.runs.some((run) => run.id === freeRun.id && run.status === 'completed'))
  assert.ok(persisted.runs.some((run) => run.id === evilId && run.status === 'failed'))
  assert.equal(persisted.sources.length, 3)
}

test(
  'CY-012 单条创作：指定风格与爆款延续沿用版式节奏并换新配音素材，自由创作确认后沙箱渲染且恶意阻断',
  { timeout: 600000 },
  async () => {
    const group = await cyGroup('single')
    seedFreeProfiles(harness, group.namespace)
    const rule = await createFreePricingRule(ctx, group)
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft1 = await createDraftWithAudio(ctx, group, book.id)
    const env: SingleEnv = { group, bookId: book.id, rule }
    const pickExport = await verifyPickCreation(env, draft1)
    const { draft2, legacyExport } = await buildLegacyDraft(env, draft1)
    await verifyFollowSources(env, draft2, pickExport, legacyExport)
    await verifyFollowCreation(env, draft1, draft2, pickExport, legacyExport)
    const { freeRun, confirmation, confirmBody } = await prepareFreeRun(env, draft1)
    await verifyConfirmRejections(env, freeRun, confirmBody)
    const { confirmedRun, freeExport } = await executeFreeConfirm(env, draft1, freeRun, confirmBody)
    assertFreeFragmentAndSandbox(freeExport)
    assertFreeBindings(freeExport, confirmedRun, env, freeRun, confirmation)
    await verifyIdempotentConfirm(env, draft1, freeRun, confirmedRun, confirmBody)
    await verifyDuplicateRejected(env, draft1)
    const evilId = await verifyMaliciousAndInvalidRejected(env, draft1)
    await verifyModelUnavailableAndRestart(env, draft1, freeRun, evilId)
  },
)

test('CY-012 同槽位不同版式实际生成不同成片，历史延续沿用版式', { timeout: 160000 }, async () => {
  const group = await cyGroup('layout')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const pick = async (id: string) => {
    const result = await createCreation(ctx, group, book.id, draft.id, { mode: 'pick', styleIds: [id] })
    const run = creationRunOf(creationResponseBody(result))
    assert.equal(run.status, 'completed')
    const exported = creationDraftOf(creationBookOf(result), draft.id).exports.find(
      (e) => e.id === run.draftExportId,
    )!
    assert.equal(exported.creation?.styleId, id)
    await verifyPlayableFilm(exported, draft.revision, 0)
    return exported
  }
  const paper = await pick('STY-01')
  const archive = await pick('STY-04')
  assert.notEqual(archive.sha256, paper.sha256)
  assert.equal(paper.creation?.layoutName, '手写批注')
  assert.equal(archive.creation?.layoutName, '档案索引')
  const catalog = await fetchCreationCatalog(ctx, group, book.id)
  assert.equal(catalog.sources.find((s) => s.exportId === archive.id)?.layoutName, '档案索引')
})
