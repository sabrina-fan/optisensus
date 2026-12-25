import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  generateIdeas,
  lockStudioDraft,
  selectIdea,
  studioDetailOf,
  updateStudioDraft,
  uploadStudioAudio,
  type StudioAudioView,
  type StudioBookDetail,
  type StudioDraftView,
  type StudioIdeaView,
} from './book-studio-http-client.mts'
import { activeDraft, assertError, draftOf, sha256 } from './book-studio-http-assert.mts'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { STUDIO_SCRIPT, syntheticSpeechWav } from './book-studio-fixture.mts'

export function assertInitialBook(book: StudioBookDetail): void {
  assert.deepEqual(book.ideas, [])
  assert.deepEqual(book.drafts, [])
  assert.equal(book.activeDraft, null)
  assert.equal(book.pages.length, 6)
}

export async function generateAndSelectIdea(
  ctx: FlowContext,
  group: SyntheticGroup,
  book: StudioBookDetail,
): Promise<{ idea: StudioIdeaView; draft: StudioDraftView }> {
  const ideaBook = studioDetailOf(await generateIdeas(ctx, group, book.id, { mode: 'local' }))
  assert.ok(ideaBook.ideas.length >= 3)
  assert.deepEqual(ideaBook.ideas.map((idea) => idea.pageRefs[0]).slice(0, 3), [4, 5, 6])
  assert.equal(ideaBook.ideas[0]?.generator, '根据书页生成的基础稿')
  assert.deepEqual(ideaBook.ideas[0]?.referenceIds, [])
  const idea = ideaBook.ideas[0]!
  const selected = studioDetailOf(await selectIdea(ctx, group, book.id, idea.id))
  assert.equal(selected.activeDraft, selected.drafts[0]?.id)
  const draft = activeDraft(selected)
  assert.equal(draft.ideaId, idea.id)
  assert.equal(draft.script, idea.script)
  assert.equal(draft.revision, 0)
  assert.equal(draft.stage, 'script')
  assert.equal(draft.audio, null)
  assert.equal(draft.locked, null)
  assert.equal(draft.referenceVideo, null)
  assert.deepEqual(draft.layouts, [])
  assert.deepEqual(draft.exports, [])
  return { idea, draft }
}

export async function assertDraftValidation(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
): Promise<void> {
  assertError(
    await updateStudioDraft(ctx, group, bookId, draftId, {
      revision: 99,
      script: '新的合成文案内容需要超过十个字。',
    }),
    409,
    'BOOK_DRAFT_REVISION_CONFLICT',
  )
  assertError(
    await updateStudioDraft(ctx, group, bookId, draftId, { revision: 0, script: '太短' }),
    400,
    'BOOK_SCRIPT_INVALID',
  )
  assertError(
    await updateStudioDraft(ctx, group, bookId, draftId, { revision: 0, category: 'unknown' }),
    400,
    'BOOK_CATEGORY_INVALID',
  )
  assertError(
    await updateStudioDraft(ctx, group, bookId, draftId, { revision: 0, workspaceId: group.workspaceId }),
    400,
    'INVALID_BOOK_INPUT',
  )
}

export async function editValidDraft(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
): Promise<void> {
  const edited = studioDetailOf(
    await updateStudioDraft(ctx, group, bookId, draftId, {
      revision: 0,
      script: STUDIO_SCRIPT,
      category: 'mixed',
    }),
  )
  assert.equal(activeDraft(edited).revision, 1)
  assert.equal(activeDraft(edited).script, STUDIO_SCRIPT)
  assert.equal(activeDraft(edited).category, 'mixed')
}

export async function uploadAudioStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  harness: BookStudioApiHarness,
): Promise<{ wav: Buffer; audio: StudioAudioView }> {
  const invalidAudio = await uploadStudioAudio(ctx, group, bookId, draftId, {
    revision: 1,
    bytes: Buffer.from('not audio'),
    contentType: 'audio/wav',
    fileName: 'broken.wav',
  })
  assertError(invalidAudio, 400, 'BOOK_AUDIO_INVALID')
  const shortAudio = await uploadStudioAudio(ctx, group, bookId, draftId, {
    revision: 1,
    bytes: syntheticSpeechWav(0.2),
    contentType: 'audio/wav',
    fileName: 'short.wav',
  })
  assertError(shortAudio, 400, 'BOOK_AUDIO_DURATION')
  const wav = syntheticSpeechWav()
  const uploaded = studioDetailOf(
    await uploadStudioAudio(ctx, group, bookId, draftId, {
      revision: 1,
      bytes: wav,
      contentType: 'audio/wav',
      fileName: 'synthetic-speech.wav',
    }),
  )
  const afterAudio = draftOf(uploaded, draftId)
  assert.equal(afterAudio.revision, 2)
  assert.equal(afterAudio.audio?.duration, 8.4)
  assert.equal(afterAudio.audio?.sha256, sha256(wav))
  assert.ok(afterAudio.alignmentNotice)
  assert.ok(harness.platform.version(afterAudio.audio!.versionId))
  return { wav, audio: afterAudio.audio! }
}

export async function lockStep(
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  input: { wav: Buffer; audio: StudioAudioView },
): Promise<StudioDraftView> {
  const lockedBook = studioDetailOf(await lockStudioDraft(ctx, group, bookId, draftId))
  assert.equal(draftOf(lockedBook, draftId).stage, 'layout')
  const lockedDraft = draftOf(lockedBook, draftId)
  const locked = lockedDraft.locked
  assert.ok(locked)
  assert.equal(locked.frames, 252)
  assert.equal(locked.fps, 30)
  assert.equal(locked.duration, 8.4)
  assert.equal(locked.match, 1)
  assert.equal(locked.revision, lockedDraft.revision)
  assert.equal(locked.scriptHash, sha256(Buffer.from(STUDIO_SCRIPT, 'utf8')))
  assert.equal(locked.audioHash, sha256(input.wav))
  assert.equal(locked.audio, input.audio.versionId)
  assert.equal(locked.captions.length, 2)
  assert.deepEqual(locked.captions[0], { from: 0, to: 180, text: '今天天气很好。' })
  assert.equal(locked.captions[1]?.to, 252)
  assert.equal(lockedDraft.alignmentNotice, null)
  return lockedDraft
}
