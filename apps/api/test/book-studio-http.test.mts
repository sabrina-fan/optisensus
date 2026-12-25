import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { prepareDraft } from './support/book-studio-http-assert.mts'
import {
  assertInitialBook,
  assertDraftValidation,
  editValidDraft,
  generateAndSelectIdea,
  lockStep,
  uploadAudioStep,
} from './support/book-studio-http-step-setup.mts'
import {
  approveStep,
  assertOriginalPreserved,
  finalizeStep,
  generateLayoutsStep,
  oneClickStep,
  rebindLayoutStep,
  rebindLockStep,
  renderReboundStep,
  restartStep,
  reviseStep,
} from './support/book-studio-http-step-finalize.mts'
import { runAlignmentErrors, runEmptyAndAiCases } from './support/book-studio-http-errors.mts'
import { runAccessCases } from './support/book-studio-http-access.mts'
import { studioPdf } from './support/book-studio-fixture.mts'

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

test(
  'CY-011 分步确认：书页选稿、配音对齐锁快照、三套排版选一、确认后出可播放成片、换稿重绑失效旧审批',
  { timeout: 480000 },
  async () => {
    const group = await cyGroup('stepflow')
    const book = await importStudioBook(ctx, group, studioPdf())
    assertInitialBook(book)
    const { idea, draft } = await generateAndSelectIdea(ctx, group, book)
    await assertDraftValidation(ctx, group, book.id, draft.id)
    await editValidDraft(ctx, group, book.id, draft.id)
    const { wav, audio } = await uploadAudioStep(ctx, group, book.id, draft.id, harness)
    await lockStep(ctx, group, book.id, draft.id, { wav, audio })
    const layoutDraft = await generateLayoutsStep(ctx, group, book.id, draft.id, harness)
    await approveStep(ctx, group, book.id, draft.id, layoutDraft)
    const { firstExport, firstFilm } = await finalizeStep(ctx, group, book.id, draft.id, {
      layoutDraft,
      harness,
    })
    const restarted = await restartStep(harness, group, book.id, draft.id, firstExport)
    ctx = restarted.ctx
    const revisedDraft = await reviseStep(ctx, group, book.id, draft.id, {
      restoredRevision: restarted.restoredDraft.revision,
      audioVersionId: audio.versionId,
      firstExport,
    })
    await rebindLockStep(ctx, group, book.id, draft.id, revisedDraft.revision)
    await rebindLayoutStep(ctx, group, book.id, draft.id, layoutDraft.layoutVersion)
    await renderReboundStep(ctx, group, book.id, draft.id, {
      revisedRevision: revisedDraft.revision,
      firstExport,
      firstFilm,
    })
    await oneClickStep(ctx, group, book.id, idea.id, { draftId: draft.id, wav })
    await assertOriginalPreserved(ctx, group, book.id, draft.id)
  },
)

test('CY-011 差异拦截与空书页提示：配音不匹配、无锚点、无正文与 AI 出稿', { timeout: 180000 }, async () => {
  const group = await cyGroup('errors')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await prepareDraft(ctx, group, book)
  await runAlignmentErrors(ctx, group, book, draft)
  await runEmptyAndAiCases(harness, ctx, group, book.id)
})

test('CY-011 权限与篡改：未登录、只读成员、跨工作空间与活动草稿查询隔离', { timeout: 120000 }, async () => {
  const group = await cyGroup('access')
  const other = await cyGroup('other')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await prepareDraft(ctx, group, book)
  await runAccessCases(ctx, group, other, book, draft)
})
