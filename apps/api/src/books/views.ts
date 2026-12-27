import { nextRunAt } from './schedule.ts'
import type { BookDetailRecord, BookRecord, BookSourceRecord } from './types.ts'

const BOOK_CATEGORIES = {
  code: '纯代码动画',
  mixed: '代码动画＋实拍',
  live: '纯实拍',
  pages: '配音＋书页展示',
} as const

const BOOK_TIMEZONE = 'Asia/Shanghai'
const DEFAULT_DAILY_TIME = '08:00'

function bookSourceView(source: BookSourceRecord): Record<string, unknown> {
  return {
    assetId: source.assetId,
    versionId: source.versionId,
    referenceId: source.referenceId,
    sha256: source.sha256,
    byteSize: source.byteSize,
    contentType: source.contentType,
    fileName: source.fileName,
    state: 'active',
    publishable: true,
  }
}

function nextRunFor(book: BookRecord, now: Date): string | null {
  return nextRunAt(
    {
      dailyEnabled: book.dailyEnabled,
      dailyTime: book.dailyTime,
      dailyAnchor: book.dailyAnchor,
      createdAt: book.createdAt,
    },
    now,
  )
}

function bookSummaryView(book: BookRecord, now: Date = new Date()): Record<string, unknown> {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    version: book.version,
    pageCount: book.pageCount,
    created: book.createdAt,
    updated: book.updatedAt,
    dailyEnabled: book.dailyEnabled,
    busy: book.busy,
    error: book.error,
    coverPage: book.coverPage,
    dailyTime: book.dailyTime,
    nextRunAt: nextRunFor(book, now),
  }
}

export type BookStudioDetailView = {
  references?: readonly unknown[]
  ideas: readonly unknown[]
  drafts: readonly unknown[]
  activeDraft: string | null
}

export function bookDetailView(
  detail: BookDetailRecord,
  now: Date = new Date(),
  studio?: BookStudioDetailView,
): Record<string, unknown> {
  const { book, pages } = detail
  return {
    ...bookSummaryView(book, now),
    originalName: book.originalName,
    dailyAnchor: book.dailyAnchor,
    timezone: BOOK_TIMEZONE,
    keywords: [...book.keywords],
    stage: book.stage,
    references: studio?.references ?? [],
    runs: [],
    ideas: studio?.ideas ?? [],
    drafts: studio?.drafts ?? [],
    activeDraft: studio?.activeDraft ?? null,
    pages: pages.map((page) => ({
      page: page.page,
      excerpt: page.text.slice(0, 170),
      rotation: page.rotation,
      orientation: page.orientation,
      width: page.width,
      height: page.height,
    })),
    source: bookSourceView(book.source),
  }
}

export function bookCatalogView(
  books: readonly BookRecord[],
  now: Date = new Date(),
): Record<string, unknown> {
  return {
    status: 'ok',
    books: books.map((book) => bookSummaryView(book, now)),
    categories: BOOK_CATEGORIES,
    dailyTime: DEFAULT_DAILY_TIME,
    timezone: BOOK_TIMEZONE,
  }
}
