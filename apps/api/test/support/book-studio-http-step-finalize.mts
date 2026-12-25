import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  approveStudioDraft,
  fetchBytes,
  finalizeStudioDraft,
  generateStudioLayouts,
  lockStudioDraft,
  oneClickStudioDraft,
  selectIdea,
  snapshotStudio,
  studioDetailOf,
  updateStudioDraft,
  uploadStudioAudio,
  type StudioDraftView,
  type StudioExportView,
  type StudioLayoutView,
} from './book-studio-http-client.mts'
import { activeDraft, assertError, draftOf, sha256, verifyPlayableFilm } from './book-studio-http-assert.mts'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { STUDIO_REVISED_SCRIPT, STUDIO_SCRIPT } from './book-studio-fixture.mts'

export async function generateLayoutsStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  harness: BookStudioApiHarness,
): Promise<StudioDraftView> {
  const layoutBook = studioDetailOf(await generateStudioLayouts(ctx, group, bookId, draftId))
  const layoutDraft = draftOf(layoutBook, draftId)
  assert.equal(layoutDraft.stage, 'review')
  assert.equal(layoutDraft.approved, null)
  assert.equal(layoutDraft.layouts.length, 3)
  assert.deepEqual(
    layoutDraft.layouts.map((layout) => layout.label),
    ['纸感编辑排版', '深色知识排版', '清爽图解排版'],
  )
  assert.equal(layoutDraft.scenes.length, 2)
  assert.deepEqual(
    layoutDraft.scenes.map((scene) => scene.motion),
    ['type-reveal', 'book-close'],
  )
  assert.equal(new Set(layoutDraft.scenes.map((scene) => scene.motion)).size, 2)
  assert.deepEqual(
    layoutDraft.scenes.map((scene) => scene.page),
    [4, 4],
  )
  for (const layout of layoutDraft.layouts) await verifyLayoutPreview(layout, bookId, layoutDraft, harness)
  return layoutDraft
}

async function verifyLayoutPreview(
  layout: StudioLayoutView,
  bookId: string,
  draft: StudioDraftView,
  harness: BookStudioApiHarness,
): Promise<void> {
  assert.ok(layout.previewUrl)
  const preview = await fetchBytes(layout.previewUrl!)
  assert.match(preview.contentType, /image\/jpeg/u)
  assert.equal(preview.bytes[0], 0xff)
  assert.equal(preview.bytes[1], 0xd8)
  assert.equal(sha256(preview.bytes), layout.previewSha256)
  assert.ok(
    harness.platform.isHeld(
      layout.previewVersionId,
      `book-layout:${bookId}:${draft.layoutVersion}:${layout.option}`,
    ),
  )
}

export async function approveStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  layoutDraft: StudioDraftView,
): Promise<StudioDraftView> {
  assertError(await finalizeStudioDraft(ctx, group, bookId, draftId), 409, 'BOOK_APPROVAL_REQUIRED')
  const unapproved = studioDetailOf(await snapshotStudio(ctx, group, bookId))
  assert.equal(draftOf(unapproved, draftId).exports.length, 0)
  assertError(
    await approveStudioDraft(ctx, group, bookId, draftId, {
      revision: layoutDraft.revision,
      option: 9,
    }),
    400,
    'BOOK_APPROVAL_INVALID',
  )
  const approvedBook = studioDetailOf(
    await approveStudioDraft(ctx, group, bookId, draftId, {
      revision: layoutDraft.revision,
      option: 1,
    }),
  )
  const approvedDraft = draftOf(approvedBook, draftId)
  assert.equal(approvedDraft.approved?.option, 1)
  assert.equal(approvedDraft.approved?.revision, layoutDraft.revision)
  assert.equal(approvedDraft.approved?.layoutVersion, layoutDraft.layoutVersion)
  assert.equal(approvedDraft.exports.length, 0, '确认排版不得直接发布成片')
  return approvedDraft
}

export async function finalizeStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: { layoutDraft: StudioDraftView; harness: BookStudioApiHarness },
): Promise<{ firstExport: StudioExportView; firstFilm: Buffer }> {
  const finalBook = studioDetailOf(await finalizeStudioDraft(ctx, group, bookId, draftId))
  const finalDraft = draftOf(finalBook, draftId)
  assert.equal(finalDraft.stage, 'done')
  assert.equal(finalDraft.exports.length, 1)
  const firstExport = finalDraft.exports[0]!
  const firstFilm = await verifyPlayableFilm(firstExport, input.layoutDraft.revision, 1)
  assert.ok(
    input.harness.platform.isHeld(
      firstExport.filmVersionId,
      `book-film:${bookId}:${draftId}:${firstExport.id}`,
    ),
  )
  return { firstExport, firstFilm }
}

export async function restartStep(
  harness: BookStudioApiHarness,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  firstExport: StudioExportView,
): Promise<{ ctx: FlowContext; restoredDraft: StudioDraftView }> {
  const restarted = await harness.restart()
  const restoredBook = studioDetailOf(await snapshotStudio(restarted, group, bookId))
  const restoredDraft = draftOf(restoredBook, draftId)
  assert.equal(restoredDraft.stage, 'done')
  assert.equal(restoredDraft.exports.length, 1)
  assert.equal(restoredDraft.locked?.captions.length, 2)
  assert.equal(restoredDraft.exports[0]?.id, firstExport.id)
  const restoredFilm = await fetchBytes(restoredDraft.exports[0]!.playbackUrl!)
  assert.equal(sha256(restoredFilm.bytes), firstExport.sha256)
  return { ctx: restarted, restoredDraft }
}

export async function reviseStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: { restoredRevision: number; audioVersionId: string; firstExport: StudioExportView },
): Promise<StudioDraftView> {
  const revisedBook = studioDetailOf(
    await updateStudioDraft(ctx, group, bookId, draftId, {
      revision: input.restoredRevision,
      script: STUDIO_REVISED_SCRIPT,
    }),
  )
  const revisedDraft = draftOf(revisedBook, draftId)
  assert.equal(revisedDraft.revision, input.restoredRevision + 1)
  assert.equal(revisedDraft.stage, 'script')
  assert.equal(revisedDraft.locked, null)
  assert.deepEqual(revisedDraft.layouts, [])
  assert.equal(revisedDraft.approved, null)
  assert.equal(revisedDraft.layoutVersion, null)
  assert.equal(revisedDraft.audio?.versionId, input.audioVersionId, '换稿后原音频应保留')
  assert.equal(revisedDraft.audio?.duration, 8.4)
  assert.ok(revisedDraft.alignmentNotice)
  assert.match(revisedDraft.alignmentNotice!, /对齐/u)
  assert.match(revisedDraft.alignmentNotice!, /失效/u)
  assert.equal(revisedDraft.exports.length, 1)
  assert.equal(revisedDraft.exports[0]?.id, input.firstExport.id)
  await assertOldFilmPreserved(revisedDraft.exports[0]!, input.firstExport.sha256)
  assertError(await finalizeStudioDraft(ctx, group, bookId, draftId), 409, 'BOOK_APPROVAL_REQUIRED')
  assertError(
    await approveStudioDraft(ctx, group, bookId, draftId, {
      revision: input.restoredRevision,
      option: 2,
    }),
    409,
    'BOOK_LAYOUT_STALE',
  )
  return revisedDraft
}

async function assertOldFilmPreserved(exported: StudioExportView, expectedSha: string): Promise<void> {
  const oldFilm = await fetchBytes(exported.playbackUrl!)
  assert.equal(sha256(oldFilm.bytes), expectedSha)
}

export async function rebindLockStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  revisedRevision: number,
): Promise<void> {
  const reboundLock = studioDetailOf(await lockStudioDraft(ctx, group, bookId, draftId))
  const reboundLocked = draftOf(reboundLock, draftId)
  assert.equal(reboundLocked.locked?.revision, revisedRevision)
  assert.equal(reboundLocked.locked?.match, 1)
  assert.equal(reboundLocked.locked?.frames, 252)
  assert.equal(reboundLocked.locked?.captions.length, 2)
  assert.equal(reboundLocked.alignmentNotice, null)
}

export async function rebindLayoutStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  previousLayoutVersion: string | null,
): Promise<void> {
  const reboundLayout = studioDetailOf(await generateStudioLayouts(ctx, group, bookId, draftId))
  const reboundLayoutDraft = draftOf(reboundLayout, draftId)
  assert.equal(reboundLayoutDraft.layouts.length, 3)
  assert.notEqual(reboundLayoutDraft.layoutVersion, previousLayoutVersion)
  studioDetailOf(
    await approveStudioDraft(ctx, group, bookId, draftId, {
      revision: reboundLayoutDraft.revision,
      option: 2,
    }),
  )
}

export async function renderReboundStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: { revisedRevision: number; firstExport: StudioExportView; firstFilm: Buffer },
): Promise<void> {
  const reboundFinal = studioDetailOf(await finalizeStudioDraft(ctx, group, bookId, draftId))
  const reboundDraft = draftOf(reboundFinal, draftId)
  assert.equal(reboundDraft.exports.length, 2)
  const firstAfter = reboundDraft.exports.find((entry) => entry.id === input.firstExport.id)
  assert.ok(firstAfter)
  assert.equal(firstAfter.sha256, input.firstExport.sha256)
  const secondExport = reboundDraft.exports.find((entry) => entry.id !== input.firstExport.id)!
  assert.equal(secondExport.revision, input.revisedRevision)
  assert.equal(secondExport.motionCheck.palette, 2)
  const secondFilm = await verifyPlayableFilm(secondExport, input.revisedRevision, 2)
  assert.notEqual(sha256(secondFilm), sha256(input.firstFilm))
  const oldFilmAfter = await fetchBytes(firstAfter.playbackUrl!)
  assert.equal(sha256(oldFilmAfter.bytes), input.firstExport.sha256)
  const srt2 = await fetchBytes(secondExport.srtUrl!)
  assert.match(srt2.bytes.toString('utf8'), /今天天气很好！/u)
}

export async function oneClickStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  ideaId: string,
  input: { draftId: string; wav: Buffer },
): Promise<void> {
  const oneClickSelected = studioDetailOf(await selectIdea(ctx, group, bookId, ideaId))
  const oneDraft = activeDraft(oneClickSelected)
  assert.notEqual(oneDraft.id, input.draftId)
  assert.equal(oneDraft.revision, 0)
  const oneEdited = studioDetailOf(
    await updateStudioDraft(ctx, group, bookId, oneDraft.id, {
      revision: 0,
      script: STUDIO_SCRIPT,
    }),
  )
  assert.equal(activeDraft(oneEdited).revision, 1)
  const oneUploaded = studioDetailOf(
    await uploadStudioAudio(ctx, group, bookId, oneDraft.id, {
      revision: 1,
      bytes: input.wav,
      contentType: 'audio/wav',
      fileName: 'one-click.wav',
    }),
  )
  assert.equal(activeDraft(oneUploaded).revision, 2)
  const oneBook = studioDetailOf(await oneClickStudioDraft(ctx, group, bookId, oneDraft.id))
  const oneDone = draftOf(oneBook, oneDraft.id)
  assert.equal(oneDone.stage, 'done')
  assert.equal(oneDone.layouts.length, 3)
  assert.equal(oneDone.approved?.option, 0)
  assert.equal(oneDone.exports.length, 1)
  await verifyPlayableFilm(oneDone.exports[0]!, 2, 0)
}

export async function assertOriginalPreserved(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
): Promise<void> {
  const originalBook = studioDetailOf(await snapshotStudio(ctx, group, bookId))
  assert.equal(draftOf(originalBook, draftId).exports.length, 2)
}
