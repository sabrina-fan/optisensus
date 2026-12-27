import { ideaReferences } from './book-studio-ideas-references.js'
import type { AccessResult } from './access-policy.js'
import { BookError } from './books/errors.js'
import { isStudioIdeaId, parseStudioIdeasBody, parseStudioSelectBody } from './books/studio-policy.js'
import { randomHexId, type StudioIdea } from './books/studio.js'
import {
  aiEvidencePages,
  aiIdeaRequest,
  aiIdeasOrThrow,
  localIdeasOrThrow,
  selectDraftFromIdea,
} from './book-studio-ideas-support.js'
import type { BookStudioRoute, BookStudioRuntime } from './book-studio-runtime.js'

export async function generateIdeasOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_ideas', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = runtime.input(parseStudioIdeasBody(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const now = new Date()
    const refs = ideaReferences(loaded.state, parsed.researchRun)
    let ideas: StudioIdea[]
    if (parsed.mode === 'local') {
      ideas = localIdeasOrThrow(loaded.detail.book.title, loaded.detail.pages, now, refs.latest)
    } else {
      const evidence = aiEvidencePages(loaded.detail.pages)
      if (evidence.length === 0) {
        throw new BookError('BOOK_NO_IDEAS', '没有提取到足够正文，请先补充可提取文字的PDF。')
      }
      const ai = aiIdeaRequest({
        profileKey: parsed.profileKey ?? 'book-ideas-default',
        idempotencyKey: parsed.idempotencyKey ?? `book-ideas-${bookId}-${randomHexId()}`,
        bookTitle: loaded.detail.book.title,
        pages: evidence,
        references: refs,
      })
      const result = await runtime.platform.generateIdeasText(scope, ai.request)
      ideas = aiIdeasOrThrow(result.text, ai.allowedPages, now, result.invocationId, refs)
      if (loaded.state.ideas.some((idea) => idea.id === ideas[0]!.id)) {
        runtime.audit(scope, 'book_studio_ideas', bookId, { mode: parsed.mode, count: 0, replayed: true })
        return runtime.respond(scope, loaded)
      }
    }
    const state = { ...loaded.state, ideas: [...ideas, ...loaded.state.ideas] }
    const saved = await runtime.save(store, scope, loaded, state, now)
    runtime.audit(scope, 'book_studio_ideas', bookId, { mode: parsed.mode, count: ideas.length })
    return runtime.respond(scope, saved)
  })
}

export async function selectIdeaOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  ideaId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_select', true, async (scope) => {
    runtime.requireBookId(bookId)
    runtime.input(parseStudioSelectBody(body, ideaId))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const idea = isStudioIdeaId(ideaId) ? loaded.state.ideas.find((entry) => entry.id === ideaId) : undefined
    if (!idea) throw new BookError('BOOK_IDEA_NOT_FOUND', '稿件不存在。')
    const draft = selectDraftFromIdea(idea)
    const state = {
      ...loaded.state,
      drafts: [draft, ...loaded.state.drafts],
      activeDraft: draft.id,
    }
    const saved = await runtime.save(store, scope, loaded, state, new Date())
    runtime.audit(scope, 'book_studio_select', bookId, { draftId: draft.id, ideaId })
    return runtime.respond(scope, saved)
  })
}
