import type { StyleTemplateSnapshot } from './types.ts'
import {
  allowedRecord,
  invalid,
  isEntryKey,
  parseAuthorization,
  parseCover,
  parsePreview,
  parseStyle,
  positiveInteger,
  queryRecord,
  textOf,
  type FieldRecord,
  type GalleryParseResult,
} from './policy-common.ts'

export type TemplateSnapshotSource =
  | { kind: 'entry'; entryId: string }
  | { kind: 'snapshot'; snapshot: StyleTemplateSnapshot }

export type CreateTemplateInput = {
  name: string
  source: TemplateSnapshotSource
}

export type UpdateTemplateInput = {
  expectedVersion: number
  source: TemplateSnapshotSource
}

export type ListTemplatesQuery = { includeRetired: boolean }

export type ReadTemplateQuery = {
  version: number | null
  purpose: 'historical' | 'new-run'
}

export type RetireTemplateInput = { expectedVersion: number }

function hasSourcePart(record: FieldRecord): boolean {
  return ['style', 'cover', 'preview', 'authorization'].some((key) => Object.hasOwn(record, key))
}

function parseEntrySource(record: FieldRecord): TemplateSnapshotSource | undefined {
  if (hasSourcePart(record) || !isEntryKey(record.entryId)) return undefined
  return { kind: 'entry', entryId: record.entryId }
}

function parseSnapshotPart(record: FieldRecord): StyleTemplateSnapshot | undefined {
  if (!Object.hasOwn(record, 'style') || !Object.hasOwn(record, 'cover')) return undefined
  if (!Object.hasOwn(record, 'authorization')) return undefined
  const style = parseStyle(record.style)
  const cover = parseCover(record.cover)
  const preview = parsePreview(record.preview ?? null)
  const authorization = parseAuthorization(record.authorization)
  if (style === undefined || cover === undefined || preview === undefined || authorization === undefined) {
    return undefined
  }
  return { style, cover, preview, authorization }
}

function parseSnapshotSource(record: FieldRecord): TemplateSnapshotSource | undefined {
  if (Object.hasOwn(record, 'entryId') && record.entryId !== undefined) {
    return parseEntrySource(record)
  }
  const snapshot = parseSnapshotPart(record)
  return snapshot ? { kind: 'snapshot', snapshot } : undefined
}

function parseBodyWithSource<T>(
  body: unknown,
  keys: readonly string[],
  build: (record: FieldRecord, source: TemplateSnapshotSource) => T | undefined,
): GalleryParseResult<T> {
  const allowed = allowedRecord(body, keys)
  if (!allowed.ok) return allowed
  const source = parseSnapshotSource(allowed.value)
  if (source === undefined) return invalid()
  const value = build(allowed.value, source)
  return value === undefined ? invalid() : { ok: true, value }
}

export function parseCreateTemplateBody(body: unknown): GalleryParseResult<CreateTemplateInput> {
  return parseBodyWithSource(
    body,
    ['name', 'entryId', 'style', 'cover', 'preview', 'authorization'],
    (record, source) => {
      const name = textOf(record.name, 120)
      return name === undefined ? undefined : { name, source }
    },
  )
}

export function parseUpdateTemplateBody(body: unknown): GalleryParseResult<UpdateTemplateInput> {
  return parseBodyWithSource(
    body,
    ['expectedVersion', 'entryId', 'style', 'cover', 'preview', 'authorization'],
    (record, source) => {
      const expectedVersion = positiveInteger(record.expectedVersion)
      return expectedVersion === undefined ? undefined : { expectedVersion, source }
    },
  )
}

export function parseListTemplatesQuery(query: unknown): GalleryParseResult<ListTemplatesQuery> {
  const allowed = queryRecord(query, ['includeRetired'])
  if (!allowed.ok) return allowed
  const raw = allowed.value.includeRetired
  if (raw === undefined) return { ok: true, value: { includeRetired: false } }
  if (raw === 'true') return { ok: true, value: { includeRetired: true } }
  if (raw === 'false') return { ok: true, value: { includeRetired: false } }
  return invalid()
}

export function parseReadTemplateQuery(query: unknown): GalleryParseResult<ReadTemplateQuery> {
  const allowed = queryRecord(query, ['version', 'purpose'])
  if (!allowed.ok) return allowed
  let version: number | null = null
  const rawVersion = allowed.value.version
  if (rawVersion !== undefined) {
    if (typeof rawVersion !== 'string' || !/^\d{1,7}$/u.test(rawVersion)) return invalid()
    const parsed = Number(rawVersion)
    if (!Number.isSafeInteger(parsed) || parsed < 1) return invalid()
    version = parsed
  }
  let purpose: ReadTemplateQuery['purpose'] = 'historical'
  const rawPurpose = allowed.value.purpose
  if (rawPurpose !== undefined) {
    if (rawPurpose !== 'historical' && rawPurpose !== 'new-run') return invalid()
    purpose = rawPurpose
  }
  return { ok: true, value: { version, purpose } }
}

export function parseRetireTemplateBody(body: unknown): GalleryParseResult<RetireTemplateInput> {
  const allowed = allowedRecord(body, ['expectedVersion'])
  if (!allowed.ok) return allowed
  const expectedVersion = positiveInteger(allowed.value.expectedVersion)
  if (expectedVersion === undefined) return invalid()
  return { ok: true, value: { expectedVersion } }
}
