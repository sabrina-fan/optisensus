import type { ConfigureBookPatch, PageOrientation } from './types.ts'

type RecordValue = Record<string, unknown>

export type BookParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

const identityFields = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'project_id',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
  'createdByUserId',
  'created_by_user_id',
])

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function allowedRecord(value: unknown, allowed: readonly string[]): BookParseResult<RecordValue> {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length > 0) return { ok: false, tampered: extra.some((key) => identityFields.has(key)) }
  return { ok: true, value: record }
}

export function isBookId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{16}$/u.test(value)
}

export function parsePageParam(raw: string): number | undefined {
  if (!/^\d+$/u.test(raw)) return undefined
  const value = Number(raw)
  return Number.isSafeInteger(value) ? value : undefined
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return undefined
  return value
}

function parseKeywords(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return undefined
  const keywords: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' && typeof entry !== 'number') return undefined
    const cleaned = String(entry).trim().slice(0, 100)
    if (cleaned.length > 0) keywords.push(cleaned)
  }
  return keywords.length > 0 ? keywords : undefined
}

function parseTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const title = value.trim().slice(0, 180)
  return title.length > 0 ? title : undefined
}

function parseDailyTime(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u.test(value) ? value : undefined
}

function parseBooleanStrict(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function setIfPresent<T>(
  record: RecordValue,
  key: string,
  parse: (value: unknown) => T | undefined,
  apply: (value: T) => void,
): boolean {
  if (!Object.hasOwn(record, key)) return true
  const value = parse(record[key])
  if (value === undefined) return false
  apply(value)
  return true
}

export type ConfigureBookInput = ConfigureBookPatch & { expectedVersion: number }

export function parseConfigureBookBody(body: unknown): BookParseResult<ConfigureBookInput> {
  const parsed = allowedRecord(body, [
    'expectedVersion',
    'title',
    'dailyEnabled',
    'dailyTime',
    'keywords',
    'coverPage',
  ])
  if (!parsed.ok) return parsed
  const record = parsed.value
  const expectedVersion = positiveInt(record.expectedVersion)
  if (expectedVersion === undefined) return { ok: false, tampered: false }
  const patch: ConfigureBookPatch = {}
  const valid =
    setIfPresent(record, 'title', parseTitle, (value) => {
      patch.title = value
    }) &&
    setIfPresent(record, 'dailyEnabled', parseBooleanStrict, (value) => {
      patch.dailyEnabled = value
    }) &&
    setIfPresent(record, 'dailyTime', parseDailyTime, (value) => {
      patch.dailyTime = value
    }) &&
    setIfPresent(record, 'keywords', parseKeywords, (value) => {
      patch.keywords = value
    }) &&
    setIfPresent(record, 'coverPage', positiveInt, (value) => {
      patch.coverPage = value
    })
  if (!valid) return { ok: false, tampered: false }
  return { ok: true, value: { ...patch, expectedVersion } }
}

export type BookImageQuery = {
  version?: number
  orientation?: PageOrientation
  rotation?: number
}

const orientations: readonly string[] = ['portrait', 'landscape', 'square']
const rotations: readonly number[] = [0, 90, 180, 270]

function queryText(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  return undefined
}

function parseVersionField(value: unknown): number | undefined | 'invalid' {
  if (value === undefined) return undefined
  const text = queryText(value)
  if (text === undefined || !/^\d+$/u.test(text)) return 'invalid'
  const number = Number(text)
  if (!Number.isSafeInteger(number) || number < 1) return 'invalid'
  return number
}

function parseOrientationField(value: unknown): PageOrientation | undefined | 'invalid' {
  if (value === undefined) return undefined
  const text = queryText(value)
  if (text === undefined) return 'invalid'
  return orientations.includes(text) ? (text as PageOrientation) : 'invalid'
}

function parseRotationField(value: unknown): number | undefined | 'invalid' {
  if (value === undefined) return undefined
  const text = queryText(value)
  if (text === undefined || !/^-?\d+$/u.test(text)) return 'invalid'
  const rotation = Number(text)
  return rotations.includes(rotation) ? rotation : 'invalid'
}

function versionPartOf(record: RecordValue): Pick<BookImageQuery, 'version'> | 'invalid' {
  const version = parseVersionField(record.version)
  const expected = parseVersionField(record.expectedVersion)
  if (version === 'invalid' || expected === 'invalid') return 'invalid'
  if (version !== undefined && expected !== undefined && version !== expected) return 'invalid'
  const resolved = version ?? expected
  return resolved === undefined ? {} : { version: resolved }
}

export function parseBookImageQuery(query: unknown): BookParseResult<BookImageQuery> {
  const parsed = allowedRecord(query ?? {}, ['version', 'expectedVersion', 'orientation', 'rotation'])
  if (!parsed.ok) return parsed
  const versionPart = versionPartOf(parsed.value)
  if (versionPart === 'invalid') return { ok: false, tampered: false }
  const orientation = parseOrientationField(parsed.value.orientation)
  const rotation = parseRotationField(parsed.value.rotation)
  if (orientation === 'invalid' || rotation === 'invalid') return { ok: false, tampered: false }
  const value: BookImageQuery = { ...versionPart }
  if (orientation !== undefined) value.orientation = orientation
  if (rotation !== undefined) value.rotation = rotation
  return { ok: true, value }
}

export function parseEmptyQuery(query: unknown): BookParseResult<Record<string, never>> {
  const parsed = allowedRecord(query ?? {}, [])
  if (!parsed.ok) return parsed
  return { ok: true, value: {} }
}

export function parseBookFileName(header: string | undefined): string {
  const raw = header?.trim() ?? ''
  if (raw.length === 0) return 'book.pdf'
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    decoded = raw
  }
  const cleaned = Array.from(decoded)
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
  const base = cleaned.split(/[\\/]/u).at(-1)?.trim() ?? ''
  if (base.length === 0) return 'book.pdf'
  return base.length <= 255 ? base : base.slice(base.length - 255)
}
