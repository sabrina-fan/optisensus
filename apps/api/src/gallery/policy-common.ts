import type {
  AuthorizationStatus,
  CoverSource,
  GalleryAuthorization,
  GalleryCover,
  GalleryKind,
  GalleryLibrary,
  GalleryPreview,
  PreviewSource,
  StyleSnapshot,
  StyleTemplateSnapshot,
} from './types.ts'

export type GalleryParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }
export type ParseFailure = { ok: false; tampered: boolean }
export type FieldRecord = Record<string, unknown>

const LIBRARIES: readonly GalleryLibrary[] = [
  'local',
  'opus',
  'hat9',
  'showreel',
  'studio',
  'shotcraft',
  'prompts',
  'hyperframes',
  'code',
  'juzu',
  'hub',
  'catalog',
]
const GALLERY_KINDS: readonly GalleryKind[] = ['style', 'effect', 'reference', 'engine']
const COVER_SOURCES: readonly CoverSource[] = ['illustration', 'source', 'catalog', 'hub-example']
const PREVIEW_SOURCES: readonly PreviewSource[] = [
  'adapted',
  'hub-example',
  'source',
  'native',
  'official',
  'catalog',
]
const AUTHORIZATION_STATUSES: readonly AuthorizationStatus[] = ['authorized', 'unauthorized', 'expired']

const IDENTITY_KEYS = new Set([
  'workspaceId',
  'workspace_id',
  'ownerNamespace',
  'owner_namespace',
  'workbench',
  'role',
  'userId',
  'user_id',
  'createdByUserId',
  'created_by_user_id',
  'projectId',
  'project_id',
])

export function invalid(): ParseFailure {
  return { ok: false, tampered: false }
}

export function recordOf(value: unknown): FieldRecord | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as FieldRecord
}

export function allowedRecord(
  value: unknown,
  allowed: readonly string[],
): { ok: true; value: FieldRecord } | ParseFailure {
  const record = recordOf(value)
  if (!record) return invalid()
  const allowedKeys = new Set(allowed)
  const extra = Object.keys(record).filter((key) => !allowedKeys.has(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => IDENTITY_KEYS.has(key)) }
  return { ok: true, value: record }
}

export function queryRecord(
  query: unknown,
  allowed: readonly string[],
): { ok: true; value: FieldRecord } | ParseFailure {
  return allowedRecord(query ?? {}, allowed)
}

export function textOf(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return undefined
  return trimmed
}

export function freeTextOf(value: unknown, max: number, fallback = ''): string | undefined {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || value.length > max) return undefined
  return value.trim()
}

export function positiveInteger(value: unknown, max = 1_000_000): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return undefined
  return value >= 1 && value <= max ? value : undefined
}

export function isEntryKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(value)
}

export function isGalleryIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

export function isItemKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,64}$/u.test(value)
}

export function parseLibraryValue(value: unknown): GalleryLibrary | undefined {
  return typeof value === 'string' && (LIBRARIES as readonly string[]).includes(value)
    ? (value as GalleryLibrary)
    : undefined
}

export function parseGalleryKind(value: unknown): GalleryKind | undefined {
  return typeof value === 'string' && (GALLERY_KINDS as readonly string[]).includes(value)
    ? (value as GalleryKind)
    : undefined
}

export function parseCoverSource(value: unknown): CoverSource | undefined {
  return typeof value === 'string' && (COVER_SOURCES as readonly string[]).includes(value)
    ? (value as CoverSource)
    : undefined
}

export function parsePreviewSource(value: unknown): PreviewSource | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value === 'string' && (PREVIEW_SOURCES as readonly string[]).includes(value)) {
    return value as PreviewSource
  }
  return undefined
}

function parseAuthorizationStatus(value: unknown): AuthorizationStatus | undefined {
  if (typeof value !== 'string' || !(AUTHORIZATION_STATUSES as readonly string[]).includes(value)) {
    return undefined
  }
  return value as AuthorizationStatus
}

function parseNullableLicenseId(value: unknown): { ok: true; value: string | null } | ParseFailure {
  if (value === undefined || value === null) return { ok: true, value: null }
  const parsed = textOf(value, 128)
  return parsed === undefined ? invalid() : { ok: true, value: parsed }
}

function parseNullableExpiresAt(value: unknown): { ok: true; value: string | null } | ParseFailure {
  if (value === undefined || value === null) return { ok: true, value: null }
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return invalid()
  return { ok: true, value: new Date(value).toISOString() }
}

export function parseAuthorization(value: unknown): GalleryAuthorization | undefined {
  const allowed = allowedRecord(value, ['status', 'scope', 'licenseId', 'expiresAt'])
  if (!allowed.ok) return undefined
  const record = allowed.value
  const status = parseAuthorizationStatus(record.status)
  const scope = textOf(record.scope, 120)
  if (status === undefined || scope === undefined) return undefined
  const licenseId = parseNullableLicenseId(record.licenseId)
  const expiresAt = parseNullableExpiresAt(record.expiresAt)
  if (!licenseId.ok || !expiresAt.ok) return undefined
  if (status === 'authorized' && licenseId.value === null) return undefined
  return { status, scope, licenseId: licenseId.value, expiresAt: expiresAt.value }
}

export function parseCover(value: unknown): GalleryCover | undefined {
  const allowed = allowedRecord(value, ['source', 'label'])
  if (!allowed.ok) return undefined
  const source = parseCoverSource(allowed.value.source)
  const label = textOf(allowed.value.label, 120)
  if (source === undefined || label === undefined) return undefined
  return { source, label }
}

export function parsePreview(value: unknown): GalleryPreview | null | undefined {
  if (value === null) return null
  const allowed = allowedRecord(value, ['source', 'label'])
  if (!allowed.ok) return undefined
  const source = parsePreviewSource(allowed.value.source)
  const label = textOf(allowed.value.label, 120)
  if (source === undefined || source === null || label === undefined) return undefined
  return { source, label }
}

export function parseStyle(value: unknown): StyleSnapshot | undefined {
  const allowed = allowedRecord(value, ['entryId', 'library', 'kind', 'name', 'family', 'note'])
  if (!allowed.ok) return undefined
  const record = allowed.value
  const library = parseLibraryValue(record.library)
  const kind = parseGalleryKind(record.kind)
  const name = textOf(record.name, 120)
  const family = freeTextOf(record.family, 120)
  const note = freeTextOf(record.note, 524)
  if (library === undefined || kind === undefined || name === undefined) return undefined
  if (family === undefined || note === undefined) return undefined
  let entryId: string | null = null
  if (record.entryId !== undefined && record.entryId !== null) {
    if (!isEntryKey(record.entryId)) return undefined
    entryId = record.entryId
  }
  return { entryId, library, kind, name, family, note }
}

export function parseStyleTemplateSnapshotValue(value: unknown): StyleTemplateSnapshot | undefined {
  const allowed = allowedRecord(value, ['style', 'cover', 'preview', 'authorization'])
  if (!allowed.ok) return undefined
  const record = allowed.value
  if (!Object.hasOwn(record, 'style') || !Object.hasOwn(record, 'cover')) return undefined
  if (!Object.hasOwn(record, 'preview') || !Object.hasOwn(record, 'authorization')) return undefined
  const style = parseStyle(record.style)
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview)
  const authorization = parseAuthorization(record.authorization)
  if (style === undefined || cover === undefined || preview === undefined || authorization === undefined) {
    return undefined
  }
  return { style, cover, preview, authorization }
}
