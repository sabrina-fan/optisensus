import { createHash } from 'node:crypto'
import { canonicalJson } from './manifest.ts'
import {
  DELIVERY_KINDS,
  type DeliveryItemInput,
  type DeliveryItemKind,
  type DeliveryWorkbench,
} from './types.ts'

type RecordValue = Record<string, unknown>

type FailureCode =
  | 'INVALID_DELIVERY_INPUT'
  | 'DELIVERY_LOCAL_PATH_FORBIDDEN'
  | 'DELIVERY_KIND_MISMATCH'
  | 'DELIVERY_DIGEST_MISMATCH'

export type DeliveryParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; tampered: boolean; code: FailureCode }

export type CreateArchiveInput = {
  archiveKey?: string
  archiveDate: string
  items: DeliveryItemInput[]
  requestHash: string
}

export type ListArchivesInput = { archiveDate?: string }

const MAX_ITEMS = 32
const MAX_ITEM_BYTES = 262_144
const MAX_TOTAL_BYTES = 524_288
const MAX_BASE64_LENGTH = 400_000
const IDENTIFIER = /^[A-Za-z0-9._:-]{1,128}$/u
const ITEM_KEY = /^[A-Za-z0-9._:-]{1,64}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const CONTENT_TYPE = /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/u
const ARCHIVE_DATE = /^\d{4}-\d{2}-\d{2}$/u
const identityFields = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
])
const localPathFields = new Set([
  'localPath',
  'localDirectory',
  'localDir',
  'outputDirectory',
  'outputDir',
  'savePath',
  'saveDirectory',
  'directory',
  'desktopPath',
  'downloadDirectory',
])

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function fail<T>(code: FailureCode = 'INVALID_DELIVERY_INPUT', tampered = false): DeliveryParseResult<T> {
  return { ok: false, tampered, code }
}

function allowedRecord(
  body: unknown,
  allowed: readonly string[],
): { ok: true; value: RecordValue } | { ok: false; result: DeliveryParseResult<never> } {
  const record = recordOf(body)
  if (!record) return { ok: false, result: fail() }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.some((key) => localPathFields.has(key))) {
    return { ok: false, result: fail('DELIVERY_LOCAL_PATH_FORBIDDEN') }
  }
  if (extra.length > 0) {
    return {
      ok: false,
      result: fail(
        'INVALID_DELIVERY_INPUT',
        extra.some((key) => identityFields.has(key)),
      ),
    }
  }
  return { ok: true, value: record }
}

export function validArchiveDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ARCHIVE_DATE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day!))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day
}

export function defaultArchiveDate(now: Date): string {
  return now.toISOString().slice(0, 10)
}

function unsafeFileNameCharacter(code: number): boolean {
  return code < 0x20 || code === 0x7f
}

function validFileName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 255) return false
  if (value.trim().length === 0 || value === '.' || value === '..') return false
  if (/[\\/:\0]/u.test(value)) return false
  for (let index = 0; index < value.length; index += 1) {
    if (unsafeFileNameCharacter(value.charCodeAt(index))) return false
  }
  return true
}

function decodeBase64(value: unknown): Buffer | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined
  if (value.length > MAX_BASE64_LENGTH || value.length % 4 !== 0 || !BASE64.test(value)) return undefined
  const bytes = Buffer.from(value, 'base64')
  return bytes.toString('base64') === value ? bytes : undefined
}

function isItemKey(value: unknown): value is string {
  return typeof value === 'string' && ITEM_KEY.test(value)
}

function isContentType(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 127 && CONTENT_TYPE.test(value.trim())
}

function isItemByteSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_ITEM_BYTES
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value)
}

type ItemHeader = {
  itemKey: string
  kind: DeliveryItemKind
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
}

function itemHeaderOf(item: RecordValue): ItemHeader | undefined {
  const { itemKey, kind, fileName, contentType, byteSize, sha256 } = item
  if (
    !isItemKey(itemKey) ||
    typeof kind !== 'string' ||
    !validFileName(fileName) ||
    !isContentType(contentType) ||
    !isItemByteSize(byteSize) ||
    !isSha256(sha256)
  ) {
    return undefined
  }
  return {
    itemKey,
    kind: kind as DeliveryItemKind,
    fileName,
    contentType: contentType.trim().toLowerCase(),
    byteSize,
    sha256,
  }
}

function parseItem(value: unknown, workbench: DeliveryWorkbench): DeliveryParseResult<DeliveryItemInput> {
  const allowed = allowedRecord(value, [
    'itemKey',
    'kind',
    'fileName',
    'contentType',
    'byteSize',
    'sha256',
    'contentBase64',
  ])
  if (!allowed.ok) return allowed.result
  const item = allowed.value
  const header = itemHeaderOf(item)
  if (!header) return fail()
  if (!DELIVERY_KINDS[workbench].includes(header.kind)) return fail('DELIVERY_KIND_MISMATCH')
  const content = decodeBase64(item.contentBase64)
  if (!content) return fail()
  const digest = createHash('sha256').update(content).digest('hex')
  if (content.length !== header.byteSize || digest !== header.sha256) return fail('DELIVERY_DIGEST_MISMATCH')
  return { ok: true, value: { ...header, content } }
}

export function requestHashOf(archiveDate: string, items: readonly DeliveryItemInput[]): string {
  const normalized = {
    archiveDate,
    items: items.map((item) => ({
      itemKey: item.itemKey,
      kind: item.kind,
      fileName: item.fileName,
      contentType: item.contentType,
      byteSize: item.byteSize,
      sha256: item.sha256,
    })),
  }
  return createHash('sha256').update(canonicalJson(normalized)).digest('hex')
}

function validArchiveKey(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value)
}

function parseArchiveItems(
  rawItems: unknown,
  workbench: DeliveryWorkbench,
): DeliveryParseResult<DeliveryItemInput[]> {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
    return fail()
  }
  const items: DeliveryItemInput[] = []
  const keys = new Set<string>()
  let totalBytes = 0
  for (const raw of rawItems) {
    const parsed = parseItem(raw, workbench)
    if (!parsed.ok) return parsed
    if (keys.has(parsed.value.itemKey)) return fail()
    keys.add(parsed.value.itemKey)
    totalBytes += parsed.value.content.length
    if (totalBytes > MAX_TOTAL_BYTES) return fail()
    items.push(parsed.value)
  }
  return { ok: true, value: items }
}

export function parseCreateArchiveBody(
  body: unknown,
  workbench: DeliveryWorkbench,
  now: Date,
): DeliveryParseResult<CreateArchiveInput> {
  const allowed = allowedRecord(body, ['archiveKey', 'archiveDate', 'items'])
  if (!allowed.ok) return allowed.result
  const record = allowed.value
  const archiveKey = record.archiveKey
  if (archiveKey !== undefined && !validArchiveKey(archiveKey)) return fail()
  const archiveDate = record.archiveDate === undefined ? defaultArchiveDate(now) : record.archiveDate
  if (!validArchiveDate(archiveDate)) return fail()
  const parsedItems = parseArchiveItems(record.items, workbench)
  if (!parsedItems.ok) return parsedItems
  const items = parsedItems.value
  return {
    ok: true,
    value: {
      ...(typeof archiveKey === 'string' ? { archiveKey } : {}),
      archiveDate,
      items,
      requestHash: requestHashOf(archiveDate, items),
    },
  }
}

export function parseListArchivesQuery(query: unknown): DeliveryParseResult<ListArchivesInput> {
  const allowed = allowedRecord(query ?? {}, ['date'])
  if (!allowed.ok) return allowed.result
  const date = allowed.value.date
  if (date === undefined) return { ok: true, value: {} }
  if (!validArchiveDate(date)) return fail()
  return { ok: true, value: { archiveDate: date } }
}

export function parseEmptyBody(body: unknown): DeliveryParseResult<Record<string, never>> {
  if (body === undefined) return { ok: true, value: {} }
  const allowed = allowedRecord(body, [])
  if (!allowed.ok) return allowed.result
  return { ok: true, value: {} }
}
