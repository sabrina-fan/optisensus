export type PersonalAssetKind = 'text' | 'image' | 'video' | 'audio' | 'model'

export type PersonalAssetFileView = {
  assetVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
}

export type PersonalAssetReferenceView = {
  id: string
  entryId: string
  target: string
  state: string
  assetVersionId: string | null
  createdAt: string
  updatedAt: string
}

export type PersonalAssetEntryView = {
  id: string
  kind: PersonalAssetKind
  title: string
  content: string | null
  assetVersionId: string | null
  file: PersonalAssetFileView | null
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  references: PersonalAssetReferenceView[]
}

export type PersonalAssetReceiptView = {
  receiptId: string | null
  revision: number
  digest: string
  entryCount: number
  savedAt: string | null
}

export type PersonalAssetListResult = {
  entries: PersonalAssetEntryView[]
  receipt: PersonalAssetReceiptView
  count: number
  total: number
}

export type PersonalAssetReadGrant = {
  grantId: string
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
  entryId: string
}

type PersonalAssetExportFile = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256: string
}

export type PersonalAssetExportPackage = {
  fileName: string
  mimeType: string
  byteSize: number
  sha256: string
  contentBase64: string
  assets: Record<string, unknown>[]
  files: PersonalAssetExportFile[]
}

export type PersonalAssetMutationResult = {
  entries: PersonalAssetEntryView[]
  entry: PersonalAssetEntryView | null
  receipt: PersonalAssetReceiptView
  importedCount?: number
  outbox?: { drained: number; pending: number }
  edited?: string[]
  removed?: string[]
  missing?: Record<string, boolean>
}

export function personalAssetsBasePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/personal-assets`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function parseTagInput(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,，\s]+/u)
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0),
    ),
  ]
}

export type PersonalAssetsFilter = {
  kind: PersonalAssetKind | ''
  category: string
  tag: string
  keyword: string
}

function matchesCategory(entry: PersonalAssetEntryView, category: string): boolean {
  return category === '' || entry.category === category
}

function matchesTag(entry: PersonalAssetEntryView, tag: string): boolean {
  return tag === '' || entry.tags.includes(tag)
}

function matchesKeyword(entry: PersonalAssetEntryView, keyword: string): boolean {
  if (keyword.length === 0) return true
  const haystack = [
    entry.title,
    entry.content ?? '',
    entry.category ?? '',
    entry.source ?? '',
    entry.tags.join(' '),
  ]
    .join('\n')
    .toLowerCase()
  return haystack.includes(keyword)
}

function matchesFilter(
  entry: PersonalAssetEntryView,
  filter: PersonalAssetsFilter,
  keyword: string,
): boolean {
  if (filter.kind !== '' && entry.kind !== filter.kind) return false
  return (
    matchesCategory(entry, filter.category) && matchesTag(entry, filter.tag) && matchesKeyword(entry, keyword)
  )
}

export function filterPersonalEntries(
  entries: readonly PersonalAssetEntryView[],
  filter: PersonalAssetsFilter,
): PersonalAssetEntryView[] {
  const keyword = filter.keyword.trim().toLowerCase()
  return entries.filter((entry) => matchesFilter(entry, filter, keyword))
}
