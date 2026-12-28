import { sha256Hex } from './canonical.js'
import { MAX_PACKAGE_BYTES } from './zip.js'
import { PersonalAssetError } from './errors.js'
import type {
  PersonalAssetEntryFilter,
  PersonalAssetEntryPatch,
  PersonalAssetKind,
  PersonalAssetPackageFile,
} from './types.js'

const MAX_MEDIA_BYTES = 512 * 1024
const MAX_TEXT_LENGTH = 20000
const KINDS: readonly PersonalAssetKind[] = ['text', 'image', 'video', 'audio', 'model']
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/u
const REFERENCE_TARGET_PATTERN = /^canvas:([A-Za-z0-9._:-]{1,128}):node:([A-Za-z0-9._:-]{1,128})$/u
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function invalid(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
}

function packageInvalid(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_INVALID')
}

export function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function isSafeId(value: string): boolean {
  return ID_PATTERN.test(value)
}

export function requireId(value: string): string {
  if (!isSafeId(value)) invalid()
  return value
}

function allowedKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) invalid()
  }
}

function textOf(value: unknown, max: number, min = 1): string {
  if (typeof value !== 'string') invalid()
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max || hasControl(trimmed)) invalid()
  return trimmed
}

function optionalText(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') invalid()
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > max || hasControl(trimmed)) invalid()
  return trimmed
}

function textContent(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) invalid()
  return value
}

function optionalInt(value: unknown, max: number): number | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) invalid()
  return value
}

export function parseKind(value: unknown): PersonalAssetKind {
  if (typeof value !== 'string' || !(KINDS as readonly string[]).includes(value)) invalid()
  return value as PersonalAssetKind
}

export function parseTags(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > 20) invalid()
  const result: string[] = []
  for (const item of value) {
    const tag = textOf(item, 40)
    if (!result.includes(tag)) result.push(tag)
  }
  return result
}

export function parseMetadata(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null
  const record = recordOf(value)
  if (!record) invalid()
  const encoded = JSON.stringify(record)
  if (encoded.length > 4096) invalid()
  return JSON.parse(encoded) as Record<string, unknown>
}

export function parseContentType(value: unknown): string {
  if (typeof value !== 'string') invalid()
  const normalized = value.trim().toLowerCase()
  if (normalized.length > 100 || !/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/u.test(normalized)) {
    invalid()
  }
  return normalized
}

function parseFileName(value: unknown): string {
  if (typeof value !== 'string') invalid()
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 200 || hasControl(trimmed) || /[\\/]/u.test(trimmed)) invalid()
  return trimmed
}

function decodeBase64(value: unknown, maxBytes: number, tooLarge?: () => never): Buffer {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0) invalid()
  if (!BASE64_PATTERN.test(value)) invalid()
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length === 0) invalid()
  if (bytes.length > maxBytes) (tooLarge ?? invalid)()
  if (bytes.toString('base64') !== value) invalid()
  return bytes
}

type BaseFields = {
  title: string
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
}

export type CreateEntryInput =
  | ({ kind: 'text'; content: string } & BaseFields)
  | ({ kind: 'image' | 'video' | 'audio' | 'model'; bytes: Buffer; sha256: string } & BaseFields & {
        fileName: string
        contentType: string
        width: number | null
        height: number | null
        durationMs: number | null
      })

function baseFields(body: Record<string, unknown>): BaseFields {
  return {
    title: textOf(body.title, 200),
    tags: parseTags(body.tags),
    category: optionalText(body.category, 60),
    source: optionalText(body.source, 120),
    metadata: parseMetadata(body.metadata),
  }
}

export function parseCreateEntryBody(raw: unknown): CreateEntryInput {
  const body = recordOf(raw)
  if (!body) invalid()
  const kind = parseKind(body.kind)
  if (kind === 'text') {
    allowedKeys(body, ['kind', 'title', 'content', 'tags', 'category', 'source', 'metadata'])
    return { kind, content: textContent(body.content), ...baseFields(body) }
  }
  allowedKeys(body, [
    'kind',
    'title',
    'fileName',
    'contentType',
    'contentBase64',
    'width',
    'height',
    'durationMs',
    'tags',
    'category',
    'source',
    'metadata',
  ])
  const bytes = decodeBase64(body.contentBase64, MAX_MEDIA_BYTES)
  return {
    kind,
    bytes,
    sha256: sha256Hex(bytes),
    fileName: parseFileName(body.fileName),
    contentType: parseContentType(body.contentType),
    width: optionalInt(body.width, 100000),
    height: optionalInt(body.height, 100000),
    durationMs: optionalInt(body.durationMs, 24 * 60 * 60 * 1000),
    ...baseFields(body),
  }
}

export function parseUpdatePatch(raw: unknown): PersonalAssetEntryPatch {
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['title', 'content', 'tags', 'category', 'source', 'metadata'])
  const patch: PersonalAssetEntryPatch = {}
  if (Object.hasOwn(body, 'title')) patch.title = textOf(body.title, 200)
  if (Object.hasOwn(body, 'content')) patch.content = textContent(body.content)
  if (Object.hasOwn(body, 'tags')) patch.tags = parseTags(body.tags)
  if (Object.hasOwn(body, 'category')) patch.category = optionalText(body.category, 60)
  if (Object.hasOwn(body, 'source')) patch.source = optionalText(body.source, 120)
  if (Object.hasOwn(body, 'metadata')) patch.metadata = parseMetadata(body.metadata)
  if (Object.keys(patch).length === 0) invalid()
  return patch
}

export type ImportPackageInput = {
  fileName: string
  archive: Buffer
  archiveSha256: string
  declaredSha256?: string
}

export function parseImportBody(raw: unknown): ImportPackageInput {
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['fileName', 'contentBase64', 'archiveSha256'])
  const archive = decodeBase64(body.contentBase64, MAX_PACKAGE_BYTES, () => {
    throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_TOO_LARGE')
  })
  let declaredSha256: string | undefined
  if (body.archiveSha256 !== undefined) {
    if (typeof body.archiveSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(body.archiveSha256)) invalid()
    declaredSha256 = body.archiveSha256
  }
  const fileName = body.fileName === undefined ? '我的素材.zip' : textOf(body.fileName, 120)
  return {
    fileName,
    archive,
    archiveSha256: sha256Hex(archive),
    ...(declaredSha256 === undefined ? {} : { declaredSha256 }),
  }
}

export function parseDeleteBody(raw: unknown): void {
  if (raw === undefined || raw === null) return
  const body = recordOf(raw)
  if (!body || Object.keys(body).length > 0) invalid()
}

export function parseReconcileBody(raw: unknown): void {
  parseDeleteBody(raw)
}

export type ExportPackageInput = { entryIds?: string[] }

function parseExportEntryIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1000) {
    throw new PersonalAssetError('PERSONAL_ASSET_EXPORT_EMPTY')
  }
  const entryIds: string[] = []
  for (const entryId of value) {
    if (typeof entryId !== 'string' || !isSafeId(entryId)) invalid()
    if (!entryIds.includes(entryId)) entryIds.push(entryId)
  }
  return entryIds
}

export function parseExportBody(raw: unknown): ExportPackageInput {
  if (raw === undefined || raw === null) return {}
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['entryIds'])
  if (body.entryIds === undefined) return {}
  return { entryIds: parseExportEntryIds(body.entryIds) }
}

export function parseGrantBody(raw: unknown): 'preview' | 'transfer' {
  if (raw === undefined || raw === null) return 'preview'
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['purpose'])
  if (body.purpose === undefined) return 'preview'
  if (body.purpose !== 'preview' && body.purpose !== 'transfer') invalid()
  return body.purpose
}

export type CanvasReferenceTarget = { target: string; canvasId: string; nodeId: string }

function referenceTargetOf(value: unknown): CanvasReferenceTarget {
  if (typeof value !== 'string' || value.length > 200) invalid()
  const match = REFERENCE_TARGET_PATTERN.exec(value)
  if (!match) invalid()
  return { target: value, canvasId: match[1]!, nodeId: match[2]! }
}

export function parseReferenceBody(raw: unknown): CanvasReferenceTarget {
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['target'])
  return referenceTargetOf(body.target)
}

export type SyncEditsInput = {
  removed: string[]
  edits: Array<{ entryId: string; patch: PersonalAssetEntryPatch }>
  reportMissing: boolean
}

function parseRemovedIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 200) invalid()
  const removed: string[] = []
  for (const entryId of value) {
    if (typeof entryId !== 'string' || !isSafeId(entryId)) invalid()
    if (!removed.includes(entryId)) removed.push(entryId)
  }
  return removed
}

function parseSyncEdits(value: unknown): SyncEditsInput['edits'] {
  const record = recordOf(value)
  if (!record) invalid()
  const keys = Object.keys(record)
  if (keys.length > 200) invalid()
  const edits: SyncEditsInput['edits'] = []
  for (const entryId of keys) {
    if (!isSafeId(entryId)) invalid()
    edits.push({ entryId, patch: parseUpdatePatch(record[entryId]) })
  }
  return edits
}

export function parseSyncBody(raw: unknown): SyncEditsInput {
  const body = recordOf(raw)
  if (!body) invalid()
  allowedKeys(body, ['removed', 'edits', 'reportMissing'])
  const removed = body.removed === undefined ? [] : parseRemovedIds(body.removed)
  const edits = body.edits === undefined ? [] : parseSyncEdits(body.edits)
  const reportMissing = body.reportMissing === undefined ? false : body.reportMissing
  if (typeof reportMissing !== 'boolean') invalid()
  return { removed, edits, reportMissing }
}

function scalarQuery(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') invalid()
  return value.trim()
}

export function parseEntryFilter(raw: unknown): PersonalAssetEntryFilter {
  const query = recordOf(raw) ?? {}
  const kindRaw = scalarQuery(query.kind)
  const category = scalarQuery(query.category)
  const tag = scalarQuery(query.tag)
  const keyword = scalarQuery(query.q)
  const filter: PersonalAssetEntryFilter = {}
  if (kindRaw !== undefined && kindRaw.length > 0) filter.kind = parseKind(kindRaw)
  if (category !== undefined && category.length > 0) filter.category = category.slice(0, 200)
  if (tag !== undefined && tag.length > 0) filter.tag = tag.slice(0, 200)
  if (keyword !== undefined && keyword.length > 0) filter.keyword = keyword.slice(0, 200)
  return filter
}

function isPackageStorageKey(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= 200 && /^[A-Za-z0-9:._-]+$/u.test(value)
  )
}

function isPackagePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 260 &&
    /^files\/[A-Za-z0-9._-]+$/u.test(value)
  )
}

function isPackageByteCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_MEDIA_BYTES
}

export function parsePackageFile(raw: unknown): PersonalAssetPackageFile {
  const record = recordOf(raw)
  if (!record) packageInvalid()
  allowedKeys(record, ['storageKey', 'path', 'mimeType', 'bytes'])
  if (!isPackageStorageKey(record.storageKey) || !isPackagePath(record.path)) packageInvalid()
  const mimeType = parseContentType(record.mimeType)
  if (!isPackageByteCount(record.bytes)) packageInvalid()
  return { storageKey: record.storageKey, path: record.path, mimeType, bytes: record.bytes }
}

export function parseTitle(value: unknown): string {
  return textOf(value, 200)
}

export function parseOptionalString(value: unknown, max: number): string | null {
  return optionalText(value, max)
}

export function parseTextContent(value: unknown): string {
  return textContent(value)
}

export function parseDimension(value: unknown, max = 100000): number | null {
  return optionalInt(value, max)
}
