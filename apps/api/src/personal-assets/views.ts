import type {
  PersonalAssetEntryFilter,
  PersonalAssetFileRecord,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetReferenceRecord,
} from './types.js'

type PersonalAssetFileView = {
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
  kind: PersonalAssetRecord['kind']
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

function fileView(file: PersonalAssetFileRecord | null): PersonalAssetFileView | null {
  if (!file) return null
  return {
    assetVersionId: file.assetVersionId,
    fileName: file.fileName,
    contentType: file.contentType,
    byteSize: file.byteSize,
    sha256: file.sha256,
    width: file.width,
    height: file.height,
    durationMs: file.durationMs,
  }
}

export function referenceView(reference: PersonalAssetReferenceRecord): PersonalAssetReferenceView {
  return {
    id: reference.id,
    entryId: reference.entryId,
    target: reference.target,
    state: reference.state,
    assetVersionId: reference.assetVersionId,
    createdAt: reference.createdAt,
    updatedAt: reference.updatedAt,
  }
}

export function entryView(entry: PersonalAssetRecord): PersonalAssetEntryView {
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    content: entry.content,
    assetVersionId: entry.assetVersionId,
    file: fileView(entry.file),
    tags: entry.tags,
    category: entry.category,
    source: entry.source,
    metadata: entry.metadata,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    references: entry.references.filter((reference) => reference.state === 'active').map(referenceView),
  }
}

export function receiptView(receipt: PersonalAssetReceipt): PersonalAssetReceipt {
  return {
    receiptId: receipt.receiptId,
    revision: receipt.revision,
    digest: receipt.digest,
    entryCount: receipt.entryCount,
    savedAt: receipt.savedAt,
  }
}

function searchable(entry: PersonalAssetRecord): string {
  return [entry.title, entry.content ?? '', entry.category ?? '', entry.source ?? '', entry.tags.join(' ')]
    .join('\n')
    .toLowerCase()
}

export function filterEntries(
  entries: readonly PersonalAssetRecord[],
  filter: PersonalAssetEntryFilter,
): PersonalAssetRecord[] {
  const keyword = filter.keyword?.toLowerCase()
  return entries.filter((entry) => {
    if (filter.kind !== undefined && entry.kind !== filter.kind) return false
    if (filter.category !== undefined && entry.category !== filter.category) return false
    if (filter.tag !== undefined && !entry.tags.includes(filter.tag)) return false
    if (keyword !== undefined && keyword.length > 0 && !searchable(entry).includes(keyword)) return false
    return true
  })
}
