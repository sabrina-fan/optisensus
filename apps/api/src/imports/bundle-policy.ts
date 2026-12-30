import { accessFail } from '../access-policy.ts'
import { createImportContext } from './context.ts'
import { sanitizeValue, scanStructuredLocalPaths } from './security.ts'
import { isRecord, isSha256Hex, isIdentifierValue } from './util.ts'

type BundleVisibility = 'shared' | 'personal'
export type BundleAsset = {
  key: string
  contentType: string
  sha256: string
  bytes: number
  visibility: BundleVisibility
}
export type BundleItem = {
  key: string
  title: string
  kind: string
  payload: Record<string, unknown>
  visibility: BundleVisibility | 'hold' | 'excluded'
  reason: string
  sources: string[]
  media: BundleAsset[]
}
type BundleSource = 'ic' | 'cy' | 'cy-cc0' | 'jm' | 'tutorial'
export type Manifest = {
  source: BundleSource
  sourceSha256: string
  version: number
  targetUserId: string | null
  items: BundleItem[]
}

export function invalidBundle(): never {
  accessFail('BUNDLE_INVALID', '随包清单或请求格式无效', 400, 'invalid_release')
}
export function conflictBundle(): never {
  accessFail('BUNDLE_CONFLICT', '来源、绑定或版本有变化，请重新核对', 409, 'bundle_conflict')
}
export function missingBundle(): never {
  accessFail('BUNDLE_UNAVAILABLE', '资源不存在、已下架或不可访问', 404, 'bundle_unavailable')
}

export function bundleFields(value: unknown, keys: readonly string[]) {
  if (!isRecord(value) || Object.keys(value).some((k) => !keys.includes(k))) invalidBundle()
  return value
}

function keyOf(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-][\w.-]{0,127}$/u.test(value)) invalidBundle()
  return value
}

export function bundleHash(value: unknown) {
  if (typeof value !== 'string' || !isSha256Hex(value)) invalidBundle()
  return value
}
export function bundleVersion(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 2147483647)
    invalidBundle()
  return value
}
export function bundleTitle(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 512 || value.includes('\0'))
    invalidBundle()
  return value
}
function visibilityOf(value: unknown): BundleVisibility {
  if (value !== 'shared' && value !== 'personal') invalidBundle()
  return value
}
const mediaTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'video/mp4',
  'audio/mpeg',
  'audio/wav',
  'model/gltf-binary',
])
function parseAsset(value: unknown): BundleAsset {
  const data = bundleFields(value, ['key', 'sha256', 'contentType', 'bytes', 'visibility'])
  const { contentType } = data
  if (typeof contentType !== 'string' || !mediaTypes.has(contentType)) invalidBundle()
  return {
    key: keyOf(data.key),
    sha256: bundleHash(data.sha256),
    contentType,
    bytes: bundleVersion(data.bytes),
    visibility: visibilityOf(data.visibility),
  }
}

function uniqueRows<T extends { key: string }>(value: unknown, max: number, parse: (entry: unknown) => T) {
  if (!Array.isArray(value) || value.length > max) invalidBundle()
  const entries = value.map(parse)
  if (new Set(entries.map((r) => r.key.toLowerCase())).size !== entries.length) invalidBundle()
  return entries
}
export function bundleMedia(value: unknown) {
  return uniqueRows(value, 256, parseAsset)
}
function sourceIds(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 2048) invalidBundle()
  const ids = value.map(bundleHash)
  if (new Set(ids).size !== ids.length) invalidBundle()
  return ids
}
function parseItem(value: unknown): BundleItem {
  const row = bundleFields(value, [
    'key',
    'kind',
    'title',
    'payload',
    'visibility',
    'reason',
    'media',
    'sources',
  ])
  const { visibility, payload } = row
  if (!isRecord(payload)) invalidBundle()
  const held = visibility === 'hold' || visibility === 'excluded'
  return {
    key: keyOf(row.key),
    kind: keyOf(row.kind),
    title: bundleTitle(row.title),
    payload,
    visibility: held ? visibility : visibilityOf(visibility),
    reason: held ? keyOf(row.reason) : 'approved',
    sources: sourceIds(row.sources),
    media: bundleMedia(row.media),
  }
}

function targetOf(value: unknown) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || !isIdentifierValue(value)) invalidBundle()
  return value
}
export function parseBundle(value: unknown): Manifest {
  const record = bundleFields(value, ['source', 'sourceSha256', 'version', 'targetUserId', 'items'])
  const { source } = record
  if (source !== 'ic' && source !== 'cy' && source !== 'jm' && source !== 'tutorial') invalidBundle()
  const items = uniqueRows(record.items, 10000, parseItem)
  if (!items.length) invalidBundle()
  return {
    source,
    sourceSha256: bundleHash(record.sourceSha256),
    version: bundleVersion(record.version),
    targetUserId: targetOf(record.targetUserId),
    items,
  }
}

const secret =
  /(?:\b(?:bearer\s+\S+|sk-[\w-]{10,})|(?:cookie|password|authorization|api[_-]?key)\s*[:=]|-----BEGIN [A-Z ]*PRIVATE KEY-----|<\s*(?:script|iframe|object|embed)\b|(?:javascript|data):|[\0])/iu
function unsafe(value: unknown, depth = 0): boolean {
  if (depth > 40) return true
  if (typeof value === 'string') return secret.test(value)
  if (Array.isArray(value)) return value.some((entry) => unsafe(entry, depth + 1))
  if (!isRecord(value)) return false
  for (const [k, v] of Object.entries(value)) {
    if (['__proto__', 'constructor', 'prototype'].includes(k) || secret.test(k) || unsafe(v, depth + 1))
      return true
  }
  return false
}
export function unsafeContent(value: unknown) {
  if (unsafe(value)) return true
  const ctx = createImportContext(new Map(), false)
  sanitizeValue(value, ctx, 'bundle')
  scanStructuredLocalPaths(value, ctx, 'bundle')
  return Boolean(ctx.accountEntries.length || ctx.localPaths.length)
}
