import { PromptLibraryError, type PromptListQuery } from '../../../lib/prompt-library-client.ts'

type PromptNoticeTone = 'ok' | 'error'
export type PromptNotice = { tone: PromptNoticeTone; text: string }
export type PromptNoticeHandler = (tone: PromptNoticeTone, text: string) => void

export function promptErrorMessage(error: unknown, fallback: string): string {
  return error instanceof PromptLibraryError ? error.message : fallback
}

export const promptPageSize = 20

export type PromptListFilters = {
  keyword: string
  category: string | undefined
  tags: readonly string[]
}

function promptPageNumber(page: number): number {
  if (!Number.isSafeInteger(page) || page < 1) return 1
  return page
}

export function buildPromptListQuery(filters: PromptListFilters, page: number): PromptListQuery {
  const query: PromptListQuery = {
    tags: [...filters.tags],
    page: promptPageNumber(page),
    pageSize: promptPageSize,
  }
  const keyword = filters.keyword.trim()
  if (keyword.length > 0) query.keyword = keyword
  if (filters.category !== undefined) query.category = filters.category
  return query
}

export function promptPageWindow(
  page: number,
  total: number,
  pageSize: number,
): { page: number; pageCount: number; hasPrevious: boolean; hasNext: boolean } {
  const size = Number.isSafeInteger(pageSize) && pageSize >= 1 ? pageSize : promptPageSize
  const count = Number.isSafeInteger(total) && total > 0 ? total : 0
  const pageCount = Math.max(1, Math.ceil(count / size))
  const current = Math.min(promptPageNumber(page), pageCount)
  return {
    page: current,
    pageCount,
    hasPrevious: current > 1,
    hasNext: current < pageCount,
  }
}

export function promptCategoryDraftOnCatalogRefresh(
  editing: boolean,
  draft: string,
  fallback: string,
): string {
  if (editing || draft.length > 0) return draft
  return fallback
}

export function parseTagInput(value: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of value.split(/[,，\n]/u)) {
    const tag = part.trim()
    if (tag.length === 0 || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

export function formatParameters(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? '{}'
}
