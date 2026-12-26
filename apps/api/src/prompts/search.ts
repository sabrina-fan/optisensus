import type { PromptCategory, PromptEntry, PromptListQuery, PromptListResult } from './types.ts'

export type PromptSearchInput = {
  entries: readonly PromptEntry[]
  categories: readonly PromptCategory[]
  query: PromptListQuery
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function matchesKeyword(entry: PromptEntry, needle: string): boolean {
  if (needle.length === 0) return true
  return entry.title.toLowerCase().includes(needle) || entry.promptText.toLowerCase().includes(needle)
}

function distinctTags(entries: readonly PromptEntry[]): string[] {
  const tags = new Set<string>()
  for (const entry of entries) {
    for (const tag of entry.tags) {
      if (tag !== '') tags.add(tag)
    }
  }
  return [...tags]
}

function compareEntries(left: PromptEntry, right: PromptEntry): number {
  const byUpdated = right.updatedAt.localeCompare(left.updatedAt)
  return byUpdated !== 0 ? byUpdated : compareText(left.id, right.id)
}

function categoryFiltered(
  entries: readonly PromptEntry[],
  enabledCodes: ReadonlySet<string>,
  excluded: ReadonlySet<string>,
  query: PromptListQuery,
): PromptEntry[] {
  const needle = query.keyword?.trim().toLowerCase() ?? ''
  return entries.filter(
    (entry) =>
      enabledCodes.has(entry.categoryCode) &&
      !excluded.has(entry.categoryCode) &&
      (query.category === undefined || entry.categoryCode === query.category) &&
      matchesKeyword(entry, needle),
  )
}

function tagFiltered(entries: readonly PromptEntry[], tags: readonly string[]): readonly PromptEntry[] {
  if (tags.length === 0) return entries
  const selected = new Set(tags)
  return entries.filter((entry) => entry.tags.some((tag) => selected.has(tag)))
}

export function searchPromptLibrary(input: PromptSearchInput): PromptListResult {
  const { entries, categories, query } = input
  const enabledCodes = new Set(
    categories.filter((category) => category.enabled).map((category) => category.code),
  )
  const excluded = new Set(query.excludeCategories)
  const categoryCodes = [...enabledCodes].filter((code) => !excluded.has(code)).sort(compareText)
  const base = categoryFiltered(entries, enabledCodes, excluded, query).sort(compareEntries)
  const filtered = tagFiltered(base, query.tags)
  const start = (query.page - 1) * query.pageSize
  return {
    items: filtered.slice(start, start + query.pageSize),
    tags: distinctTags(base),
    categories: categoryCodes,
    total: filtered.length,
    page: query.page,
    pageSize: query.pageSize,
  }
}
