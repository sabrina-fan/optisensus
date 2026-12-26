import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { importBook } from './book-http-client.mts'
import { sixPagePdf } from './book-pdf-fixture.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import {
  generateIdeas,
  lockStudioDraft,
  studioDetailOf,
  updateStudioDraft,
  uploadStudioAudio,
  type StudioBookDetail,
  type StudioDraftView,
} from './book-studio-http-client.mts'
import { activeDraft, assertError, sha256 } from './book-studio-http-assert.mts'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { syntheticSpeechWav } from './book-studio-fixture.mts'

export async function runAlignmentErrors(
  ctx: FlowContext,
  group: SyntheticGroup,
  book: StudioBookDetail,
  draft: StudioDraftView,
): Promise<void> {
  const mismatchScript = '完全不同的一段口播文案内容用来核对配音差异。'
  const current = studioDetailOf(
    await updateStudioDraft(ctx, group, book.id, draft.id, {
      revision: 0,
      script: mismatchScript,
    }),
  )
  const edited = activeDraft(current)
  const uploaded = studioDetailOf(
    await uploadStudioAudio(ctx, group, book.id, draft.id, {
      revision: edited.revision,
      bytes: syntheticSpeechWav(),
      contentType: 'audio/wav',
      fileName: 'mismatch.wav',
    }),
  )
  const withAudio = activeDraft(uploaded)
  assertError(await lockStudioDraft(ctx, group, book.id, draft.id), 422, 'BOOK_ALIGNMENT_FAILED')
  const scatteredBook = studioDetailOf(
    await updateStudioDraft(ctx, group, book.id, draft.id, {
      revision: withAudio.revision,
      script: '今天天气很X今天天气很X',
    }),
  )
  const scattered = activeDraft(scatteredBook)
  const bound = activeDraft(studioDetailOf(await lockStudioDraft(ctx, group, book.id, scattered.id)))
  const locked = bound.locked
  assert.ok(locked)
  assert.equal(locked.match, 0.833)
  assert.equal(locked.audioHash, sha256(syntheticSpeechWav()))
  assert.equal(locked.audio, withAudio.audio?.versionId)
  assert.equal(locked.duration, 8.4)
  assert.equal(locked.frames, 252)
  assert.deepEqual(locked.captions, [{ from: 0, to: 252, text: '今天天气很X今天天气很X' }])

  // 同一音轨匹配前 10 字，相似度 20/31 达标，但 19 字稿至少需要 11 个锚点。
  const sparseBook = studioDetailOf(
    await updateStudioDraft(ctx, group, book.id, draft.id, {
      revision: bound.revision,
      script: '今天天气很好今天天气甲乙丙丁戊己庚辛壬',
    }),
  )
  const sparseDraft = activeDraft(sparseBook)
  assert.equal(sparseDraft.locked, null)
  assert.equal(sparseDraft.audio?.sha256, sha256(syntheticSpeechWav()))
  assertError(await lockStudioDraft(ctx, group, book.id, draft.id), 422, 'BOOK_ALIGNMENT_ANCHORS')
}

function seedBookIdeaProfile(
  harness: BookStudioApiHarness,
  namespace: string,
  input: { profileKey: string; modelId: string },
): void {
  seedLProfile(harness.simulator, namespace, {
    profileKey: input.profileKey,
    modelId: input.modelId,
    purpose: 'book.ideas',
    capabilities: ['book.ideas'],
    parameters: {},
  })
  harness.simulator.publish(namespace, input.profileKey, {})
}

export async function runEmptyAndAiCases(
  harness: BookStudioApiHarness,
  ctx: FlowContext,
  group: SyntheticGroup,
  bookId: string,
): Promise<void> {
  const emptyBook = await importBook(ctx, group, sixPagePdf(), 'no-ideas.pdf')
  assertError(await generateIdeas(ctx, group, emptyBook.id, { mode: 'local' }), 422, 'BOOK_NO_IDEAS')
  seedBookIdeaProfile(harness, group.namespace, {
    profileKey: 'book-ideas-default',
    modelId: 'synthetic-book-ideas',
  })
  const aiBook = studioDetailOf(
    await generateIdeas(ctx, group, bookId, {
      mode: 'ai',
      profileKey: 'book-ideas-default',
      idempotencyKey: 'cy011-ai-success-1',
    }),
  )
  const aiIdeas = aiBook.ideas.filter((idea) => idea.generator === 'AI 书页选稿')
  assert.ok(aiIdeas.length >= 3)
  assert.ok(aiIdeas.every((idea) => idea.pageRefs.every((page) => page >= 4 && page <= 6)))
  assert.ok(aiIdeas.every((idea) => idea.script.length >= 80))
  seedBookIdeaProfile(harness, group.namespace, {
    profileKey: 'book-ideas-invalid',
    modelId: 'synthetic-book-ideas-invalid',
  })
  assertError(
    await generateIdeas(ctx, group, bookId, {
      mode: 'ai',
      profileKey: 'book-ideas-invalid',
      idempotencyKey: 'cy011-ai-invalid-1',
    }),
    422,
    'BOOK_AI_INVALID_OUTPUT',
  )
}
