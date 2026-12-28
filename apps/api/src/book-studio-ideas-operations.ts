import { isDeepStrictEqual } from 'node:util'
import { ideaReferences } from './book-studio-ideas-references.js'
import { currentVideo } from './book-studio-reference-access.js'
import type { AccessResult } from './access-policy.js'
import { BookError } from './books/errors.js'
import { isStudioIdeaId, parseStudioIdeasBody, parseStudioSelectBody } from './books/studio-policy.js'
import { randomHexId, type StudioIdea, type StudioState } from './books/studio.js'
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
      const selection = await runtime.selections.selectedFor(scope, 'book.ideas')
      const profileKey = parsed.profileKey ?? selection?.profileKey ?? 'book-ideas-default'
      const ai = aiIdeaRequest({
        profileKey,
        parameters: selection?.profileKey === profileKey ? selection.defaultParameters : {},
        idempotencyKey: parsed.idempotencyKey ?? `book-ideas-${bookId}-${randomHexId()}`,
        bookTitle: loaded.detail.book.title,
        pages: evidence,
        references: refs,
      })
      const result = await runtime.platform.generateIdeasText(scope, ai.request)
      ideas = aiIdeasOrThrow(result.text, ai.allowedPages, now, result.invocationId, refs)
    }
    const saved = await runtime.saveChanges(store, scope, loaded, now, (state) => {
      if (state.ideas.some((entry) => entry.id === ideas[0]!.id)) return state
      return { ...state, ideas: [...ideas, ...state.ideas] }
    })
    const replayed = !saved.written
    runtime.audit(scope, 'book_studio_ideas', bookId, {
      mode: parsed.mode,
      count: replayed ? 0 : ideas.length,
      replayed,
    })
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
    const videoFor = (state: StudioState) =>
      state.references?.find((ref) => ref.referenceVideo && idea.referenceIds.includes(ref.id))
        ?.referenceVideo
    const video = videoFor(loaded.state)
    if (video) {
      await currentVideo(runtime, scope, video)
      draft.referenceVideo = video
      draft.referenceProjectId = video.projectId
    }
    const saved = await runtime.saveChanges(store, scope, loaded, new Date(), (state) => {
      if (!isDeepStrictEqual(video, videoFor(state))) {
        throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '选题的参考视频已更换，请刷新后再选稿。')
      }
      return { ...state, drafts: [draft, ...state.drafts], activeDraft: draft.id }
    })
    runtime.audit(scope, 'book_studio_select', bookId, { draftId: draft.id, ideaId })
    return runtime.respond(scope, saved)
  })
}
