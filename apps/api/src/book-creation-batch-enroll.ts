import type { BatchEnrollView } from './books/creation-batch-types.js'
import type { BookHandoffMetadata } from './editor-delivery/types.js'
import { enrollCreationExport } from './book-creation-enroll.js'
import type { BookStudioRuntime, LoadedStudio, ServiceScope } from './book-studio-runtime.js'

export function skippedEnroll(): BatchEnrollView {
  return {
    status: 'skipped',
    projectId: null,
    handoffId: null,
    note: '批次未启用自动入工程。',
    reused: false,
  }
}

export function failedEnroll(note: string): BatchEnrollView {
  return {
    status: 'failed',
    projectId: null,
    handoffId: null,
    note: note.slice(0, 300),
    reused: false,
  }
}

function metadataOf(loaded: LoadedStudio): BookHandoffMetadata {
  const book = loaded.detail.book
  return {
    bookId: book.id,
    title: book.title,
    version: book.version,
    pageCount: book.pageCount,
    coverPage: book.coverPage,
  }
}

export async function enrollBatchItem(input: {
  runtime: BookStudioRuntime
  scope: ServiceScope
  loaded: LoadedStudio
  draftId: string
  exportId: string
  enrollEnabled: boolean
}): Promise<BatchEnrollView> {
  if (!input.enrollEnabled) return skippedEnroll()
  const draft = input.loaded.state.drafts.find((entry) => entry.id === input.draftId)
  const exported = draft?.exports.find((entry) => entry.id === input.exportId)
  if (draft === undefined || exported === undefined) return failedEnroll('未找到可入工程的成片导出。')
  return enrollCreationExport({
    runtime: input.runtime,
    scope: input.scope,
    book: metadataOf(input.loaded),
    draft,
    exported,
  })
}
