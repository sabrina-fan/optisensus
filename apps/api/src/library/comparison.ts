import { MAX_LIBRARY_BYTES } from './categories.ts'
import { LibraryError } from './errors.ts'
import { libraryPathKey, matchPathGroup, mediaTypeOf, normalizeRelativePath } from './path.ts'
import type { LocalLibraryFile } from './policy.ts'
import type { LibraryItemRecord } from './types.ts'

type ComparisonChange = 'added' | 'changed' | 'unchanged' | 'removed'
type IgnoredReason = 'hidden' | 'unsupported' | 'oversize' | 'empty'

type RemoteSummary = {
  id: string
  category: string
  purpose: string
  bookId: string | null
  size: number
  sha256: string
  corrupt: boolean
}

type ComparisonFile = {
  relativePath: string
  change: ComparisonChange
  uploadRequired: boolean
  kind: string | null
  contentType: string | null
  local: { size: number; sha256: string } | null
  remote: RemoteSummary | null
}

type IgnoredFile = { relativePath: string; reason: IgnoredReason }

export type LibraryComparison = {
  counts: {
    added: number
    changed: number
    unchanged: number
    removed: number
    ignored: number
  }
  files: ComparisonFile[]
  ignored: IgnoredFile[]
}

function remoteSummary(item: LibraryItemRecord): RemoteSummary {
  return {
    id: item.id,
    category: item.category,
    purpose: item.purpose,
    bookId: item.bookId,
    size: item.byteSize,
    sha256: item.sha256,
    corrupt: item.corrupt,
  }
}

type Classified =
  | { kind: 'ignored'; entry: IgnoredFile }
  | { kind: 'valid'; path: string; kindName: string; contentType: string; file: LocalLibraryFile }

function classify(file: LocalLibraryFile): Classified {
  const normalized = normalizeRelativePath(file.relativePath)
  if (!normalized.ok) {
    if (normalized.reason === 'hidden' || file.hidden) {
      return { kind: 'ignored', entry: { relativePath: file.relativePath, reason: 'hidden' } }
    }
    throw new LibraryError('INVALID_LIBRARY_INPUT', '文件路径不合法')
  }
  if (file.hidden) {
    return { kind: 'ignored', entry: { relativePath: normalized.path, reason: 'hidden' } }
  }
  if (file.size === 0) {
    return { kind: 'ignored', entry: { relativePath: normalized.path, reason: 'empty' } }
  }
  if (file.size > MAX_LIBRARY_BYTES) {
    return { kind: 'ignored', entry: { relativePath: normalized.path, reason: 'oversize' } }
  }
  const media = mediaTypeOf(normalized.fileName)
  if (!media) {
    return { kind: 'ignored', entry: { relativePath: normalized.path, reason: 'unsupported' } }
  }
  return { kind: 'valid', path: normalized.path, kindName: media.kind, contentType: media.contentType, file }
}

function changeFor(existing: LibraryItemRecord | undefined, file: LocalLibraryFile): ComparisonChange {
  if (!existing) return 'added'
  if (existing.sha256 === file.sha256 && existing.byteSize === file.size) return 'unchanged'
  return 'changed'
}

function fileEntry(
  classified: Extract<Classified, { kind: 'valid' }>,
  existing: LibraryItemRecord | undefined,
): ComparisonFile {
  const change = changeFor(existing, classified.file)
  return {
    relativePath: classified.path,
    change,
    uploadRequired: change === 'added' || change === 'changed',
    kind: classified.kindName,
    contentType: classified.contentType,
    local: { size: classified.file.size, sha256: classified.file.sha256 },
    remote: existing ? remoteSummary(existing) : null,
  }
}

function countChanges(files: readonly ComparisonFile[]): LibraryComparison['counts'] {
  const counts = { added: 0, changed: 0, unchanged: 0, removed: 0, ignored: 0 }
  for (const file of files) counts[file.change] += 1
  return counts
}

function remoteIndex(items: readonly LibraryItemRecord[]): Map<string, LibraryItemRecord[]> {
  const index = new Map<string, LibraryItemRecord[]>()
  for (const item of items) {
    const key = libraryPathKey(item.relativePath)
    const group = index.get(key)
    if (group) group.push(item)
    else index.set(key, [item])
  }
  return index
}

function compareEntries(
  files: readonly LocalLibraryFile[],
  remoteByKey: Map<string, LibraryItemRecord[]>,
): { entries: ComparisonFile[]; ignored: IgnoredFile[]; matched: Set<string> } {
  const entries: ComparisonFile[] = []
  const ignored: IgnoredFile[] = []
  const matched = new Set<string>()
  const seen = new Set<string>()
  for (const file of files) {
    const classified = classify(file)
    if (classified.kind === 'ignored') {
      ignored.push(classified.entry)
      continue
    }
    const key = libraryPathKey(classified.path)
    if (seen.has(key)) {
      throw new LibraryError('INVALID_LIBRARY_INPUT', '文件列表包含重复路径')
    }
    seen.add(key)
    const existing = matchPathGroup(remoteByKey.get(key) ?? [], classified.path)
    if (existing) matched.add(existing.id)
    entries.push(fileEntry(classified, existing))
  }
  return { entries, ignored, matched }
}

export function buildComparison(
  files: readonly LocalLibraryFile[],
  remoteItems: readonly LibraryItemRecord[],
): LibraryComparison {
  const remoteByKey = remoteIndex(remoteItems)
  const { entries, ignored, matched } = compareEntries(files, remoteByKey)
  for (const item of remoteItems) {
    if (matched.has(item.id)) continue
    entries.push({
      relativePath: item.relativePath,
      change: 'removed',
      uploadRequired: false,
      kind: item.kind,
      contentType: item.contentType,
      local: null,
      remote: remoteSummary(item),
    })
  }
  entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  ignored.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  const counts = countChanges(entries)
  counts.ignored = ignored.length
  return { counts, files: entries, ignored }
}
