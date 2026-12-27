import assert from 'node:assert/strict'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { oneClickStudioDraft, studioDetailOf } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { creationDraftOf, type CreationExport } from './support/book-studio-creation-evidence-assert.mts'
import {
  createCreation,
  createDraftWithAudio,
  fetchCreationCatalog,
  freshAudioBytes,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'
type BookEnv = { group: SyntheticGroup; bookId: string }
type DraftRef = Awaited<ReturnType<typeof createDraftWithAudio>>
export async function buildLegacyDraft(
  ctx: FlowContext,
  env: BookEnv,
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

export async function verifyFollowSources(
  ctx: FlowContext,
  env: BookEnv,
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
