import type {
  CoverSource,
  GalleryAuthorization,
  GalleryKind,
  GalleryLibrary,
  PreviewSource,
} from './types.ts'
import {
  allowedRecord,
  freeTextOf,
  invalid,
  isEntryKey,
  parseAuthorization,
  parseCoverSource,
  parseGalleryKind,
  parseLibraryValue,
  parsePreviewSource,
  queryRecord,
  textOf,
  type GalleryParseResult,
} from './policy-common.ts'

export type EntryListQuery = {
  mode: 'all' | 'reference' | 'style'
  library: GalleryLibrary | null
}

export type CreateEntryInput = {
  entryKey: string
  library: GalleryLibrary
  kind: GalleryKind
  name: string
  family: string
  note: string
  coverSource: CoverSource
  previewSource: PreviewSource | null
  authorization: GalleryAuthorization
}

function parseMode(value: unknown): 'all' | 'reference' | 'style' | undefined {
  if (value === undefined) return 'all'
  return value === 'all' || value === 'reference' || value === 'style' ? value : undefined
}

export function parseEntryListQuery(query: unknown): GalleryParseResult<EntryListQuery> {
  const allowed = queryRecord(query, ['mode', 'library'])
  if (!allowed.ok) return allowed
  const mode = parseMode(allowed.value.mode)
  if (mode === undefined) return invalid()
  let library: GalleryLibrary | null = null
  if (allowed.value.library !== undefined) {
    const parsed = parseLibraryValue(allowed.value.library)
    if (parsed === undefined) return invalid()
    library = parsed
  }
  return { ok: true, value: { mode, library } }
}

type EntryDetails = Omit<CreateEntryInput, 'entryKey'>

function parseEntryDetails(record: Record<string, unknown>): EntryDetails | undefined {
  const library = parseLibraryValue(record.library)
  const kind = parseGalleryKind(record.kind)
  const name = textOf(record.name, 120)
  const family = freeTextOf(record.family, 120)
  const note = freeTextOf(record.note, 500)
  const coverSource = parseCoverSource(record.coverSource)
  const previewSource = parsePreviewSource(record.previewSource)
  const authorization = parseAuthorization(record.authorization)
  if (
    library === undefined ||
    kind === undefined ||
    name === undefined ||
    family === undefined ||
    note === undefined ||
    coverSource === undefined ||
    previewSource === undefined ||
    authorization === undefined
  ) {
    return undefined
  }
  return { library, kind, name, family, note, coverSource, previewSource, authorization }
}

export function parseCreateEntryBody(body: unknown): GalleryParseResult<CreateEntryInput> {
  const allowed = allowedRecord(body, [
    'entryKey',
    'library',
    'kind',
    'name',
    'family',
    'note',
    'coverSource',
    'previewSource',
    'authorization',
  ])
  if (!allowed.ok) return allowed
  const record = allowed.value
  if (!isEntryKey(record.entryKey)) return invalid()
  const details = parseEntryDetails(record)
  if (!details) return invalid()
  return { ok: true, value: { entryKey: record.entryKey, ...details } }
}

export function parseMediaField(field: string): 'cover' | 'preview' | undefined {
  return field === 'cover' || field === 'preview' ? field : undefined
}
