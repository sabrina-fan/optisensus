import { BookError } from './books/errors.js'
import {
  localIdeas,
  randomHexId,
  validateAiIdeas,
  type StudioDraft,
  type StudioIdea,
} from './books/studio.js'
import type { BookPageRecord } from './books/types.js'

const NO_IDEAS_MESSAGE = '没有提取到足够正文，请先补充可提取文字的PDF。'

export function localIdeasOrThrow(title: string, pages: BookPageRecord[], now: Date): StudioIdea[] {
  const ideas = localIdeas(title, pages, now)
  if (ideas.length === 0) throw new BookError('BOOK_NO_IDEAS', NO_IDEAS_MESSAGE)
  return ideas
}

export function aiEvidencePages(pages: BookPageRecord[]): BookPageRecord[] {
  const tail = pages.filter((page, index) => index >= 3 && page.text.trim().length > 0)
  if (tail.length > 0) return tail
  return pages.filter((page) => page.text.trim().length > 0)
}

export function aiIdeaRequest(input: {
  profileKey: string
  idempotencyKey: string
  bookTitle: string
  pages: BookPageRecord[]
}): {
  allowedPages: Set<number>
  request: {
    profileKey: string
    idempotencyKey: string
    parameters: Record<string, unknown>
    input: Record<string, unknown>
  }
} {
  const allowedPages = new Set(input.pages.map((page) => page.page))
  return {
    allowedPages,
    request: {
      profileKey: input.profileKey,
      idempotencyKey: input.idempotencyKey,
      parameters: {},
      input: {
        bookTitle: input.bookTitle,
        pages: input.pages.map((page) => ({ page: page.page, text: page.text.slice(0, 800) })),
        allowedPageRefs: [...allowedPages],
        allowedReferenceIds: [],
      },
    },
  }
}

export function aiIdeasOrThrow(text: string, allowedPages: Set<number>, now: Date): StudioIdea[] {
  const validation = validateAiIdeas(text, allowedPages, new Set<string>())
  if (!validation.ok) throw new BookError('BOOK_AI_INVALID_OUTPUT', validation.message)
  const created = now.toISOString()
  return validation.value.map((entry) => ({
    id: randomHexId(),
    date: created.slice(0, 10),
    created,
    generator: 'AI 书页选稿',
    salesVerified: false,
    title: entry.title,
    category: entry.category,
    script: entry.script,
    pageRefs: entry.pageRefs,
    referenceIds: entry.referenceIds,
    adaptation: 'AI 按书页扩写；需人工校读并核对书页依据',
    tags: ['AI 选稿', '待校读'],
  }))
}

export function selectDraftFromIdea(idea: StudioIdea): StudioDraft {
  return {
    id: randomHexId(),
    ideaId: idea.id,
    title: idea.title,
    category: idea.category,
    script: idea.script,
    pageRefs: [...idea.pageRefs],
    referenceIds: [...idea.referenceIds],
    adaptation: idea.adaptation,
    tags: [...idea.tags],
    generator: idea.generator,
    date: idea.date,
    created: idea.created,
    revision: 0,
    stage: 'script',
    audio: null,
    locked: null,
    layoutVersion: null,
    scenes: [],
    layouts: [],
    approved: null,
    exports: [],
    styleIds: [],
    referenceVideo: null,
    alignmentNotice: null,
  }
}
