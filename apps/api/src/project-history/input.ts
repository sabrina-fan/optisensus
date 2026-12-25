type RecordValue = Record<string, unknown>

const KEY_LIMIT = 128
const HOLDER_LIMIT = 256
const QUERY_LIMIT = 160
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100

export type HistoryListQuery = {
  query: string
  version: number | undefined
  deleted: boolean
  offset: number
  limit: number
}

export type HistoryAccessBody = { purpose: 'preview' | 'download' }

export type HistoryRecycleBody = { confirmed: boolean }

export type HistoryReferenceBody = { holderId: string | null }

export type HistoryPurgeBody = { limit: number }

function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function allowedKeys(record: RecordValue, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key))
}

function positiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return null
  return value
}

function nonNegativeInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null
  return value
}

function queryText(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string' || value.length > QUERY_LIMIT) return null
  return value.trim()
}

function queryBoolean(value: unknown): boolean | null {
  if (value === undefined || value === null || value === '' || value === '0' || value === false) {
    return false
  }
  if (value === '1' || value === 'true' || value === true) return true
  return null
}

function optionalVersion(value: unknown): number | null | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return positiveInteger(Number(value))
}

function queryInteger(value: unknown, fallback: number): number | null {
  return nonNegativeInteger(value === undefined || value === '' ? fallback : Number(value))
}

export function parseHistoryListQuery(raw: RecordValue): HistoryListQuery | null {
  const query = queryText(raw.q)
  const deleted = queryBoolean(raw.deleted)
  const version = optionalVersion(raw.version)
  const offset = queryInteger(raw.offset, 0)
  const limit = queryInteger(raw.limit, DEFAULT_LIMIT)
  if (query === null || deleted === null || version === null || offset === null || limit === null) {
    return null
  }
  if (limit < 1) return null
  return { query, version, deleted, offset, limit: Math.min(limit, MAX_LIMIT) }
}

export function parseHistoryAccessBody(body: unknown): HistoryAccessBody | null {
  if (body === undefined || body === null) return { purpose: 'preview' }
  if (!isObject(body) || !allowedKeys(body, ['purpose'])) return null
  if (body.purpose === undefined) return { purpose: 'preview' }
  if (body.purpose === 'preview' || body.purpose === 'download') return { purpose: body.purpose }
  return null
}

export function parseHistoryRecycleBody(body: unknown): HistoryRecycleBody | null {
  if (!isObject(body) || !allowedKeys(body, ['confirmed'])) return null
  if (typeof body.confirmed !== 'boolean') return null
  return { confirmed: body.confirmed }
}

function holderValue(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > HOLDER_LIMIT) return undefined
  return trimmed
}

export function parseHistoryReferenceBody(body: unknown): HistoryReferenceBody | null {
  const record = body === undefined || body === null ? {} : body
  if (!isObject(record) || !allowedKeys(record, ['holderId'])) return null
  const holderId = holderValue(record.holderId)
  if (holderId === undefined) return null
  return { holderId }
}

export function parseHistoryPurgeBody(body: unknown): HistoryPurgeBody {
  if (!isObject(body) || !allowedKeys(body, ['limit'])) return { limit: MAX_LIMIT }
  const limit = body.limit === undefined ? MAX_LIMIT : positiveInteger(body.limit)
  return { limit: Math.min(limit ?? MAX_LIMIT, MAX_LIMIT) }
}

export function parseHistoryEmptyBody(body: unknown): boolean {
  if (body === undefined || body === null) return true
  return isObject(body) && Object.keys(body).length === 0
}

export function parseHistoryTextId(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > KEY_LIMIT) return null
  return trimmed
}
