import { createHash } from 'node:crypto'

export type JsonRecord = Record<string, unknown>

export function sha256(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (!isRecord(value)) return value
  const sorted: JsonRecord = {}
  for (const key of Object.keys(value).sort()) sorted[key] = sortValue(value[key])
  return sorted
}

export function digestJson(value: unknown): string {
  return sha256(canonicalJson(value))
}

export function shortDigest(value: string): string {
  return value.slice(0, 24)
}

export function sourceKeyOf(kind: string, relativePath: string): string {
  return `src_${shortDigest(sha256(`${kind}\u0000${relativePath.replaceAll('\\', '/')}`))}`
}

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/u

export function safeFieldPath(path: string): string {
  if (SAFE_KEY.test(path)) return path
  return `field_${shortDigest(sha256(path))}`
}

const SENSITIVE_PARTS = new Set([
  'password',
  'passwords',
  'passwd',
  'passphrase',
  'secret',
  'secrets',
  'cookie',
  'cookies',
  'token',
  'authorization',
  'oauth',
  'bearer',
  'dpapi',
  'credential',
  'credentials',
])

const SENSITIVE_PAIRS = new Set([
  'password_hash',
  'access_token',
  'refresh_token',
  'api_key',
  'api_secret',
  'access_key',
  'secret_key',
  'private_key',
  'client_secret',
  'session_id',
])

const SENSITIVE_FILE =
  /(?:^|[._\-\s])(?:cookies?|login\s*data|credentials?|secrets?|tokens?|auth|oauth|dpapi)(?:$|[._\-\s])|\.(?:pem|key|p12|pfx)$/iu

export function isSensitiveKey(key: string): boolean {
  const parts = key
    .replace(/([a-z0-9])([A-Z])/gu, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
  if (parts.some((part) => SENSITIVE_PARTS.has(part))) return true
  for (let index = 0; index < parts.length - 1; index += 1) {
    if (SENSITIVE_PAIRS.has(`${parts[index]}_${parts[index + 1]}`)) return true
  }
  return false
}

export function isSensitiveFileName(name: string): boolean {
  return SENSITIVE_FILE.test(name) || isSensitiveKey(name) || name === '.env' || name.startsWith('.env.')
}

export type SanitizedResult = {
  readonly value: unknown
  readonly excludedFields: readonly string[]
  readonly credentialBearing: boolean
}

type SanitizeState = {
  excluded: string[]
  credentialBearing: boolean
}

function sanitizeArray(value: unknown[], path: string, state: SanitizeState): unknown[] {
  return value.map((item, index) => sanitizeNested(item, `${path}[${index}]`, state))
}

function sanitizeObject(value: JsonRecord, path: string, state: SanitizeState): JsonRecord {
  const result: JsonRecord = {}
  for (const [key, child] of Object.entries(value)) {
    const childPath = path.length === 0 ? key : `${path}.${key}`
    if (isSensitiveKey(key)) {
      state.credentialBearing = true
      state.excluded.push(safeFieldPath(childPath))
      continue
    }
    result[key] = sanitizeNested(child, childPath, state)
  }
  return result
}

function sanitizeNested(value: unknown, path: string, state: SanitizeState): unknown {
  if (Array.isArray(value)) return sanitizeArray(value, path, state)
  if (isRecord(value)) return sanitizeObject(value, path, state)
  return value
}

export function sanitizeValue(value: unknown): SanitizedResult {
  const state: SanitizeState = { excluded: [], credentialBearing: false }
  return {
    value: sanitizeNested(value, '', state),
    excludedFields: [...new Set(state.excluded)].sort(),
    credentialBearing: state.credentialBearing,
  }
}

export function finitePositive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

export function finiteNonNegative(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

export function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function dateOr(value: unknown, fallback: Date): Date {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const numeric = new Date(value)
    if (!Number.isNaN(numeric.getTime())) return numeric
  }
  if (typeof value === 'string' && value.length > 0) {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return fallback
}

export function safeExtension(fileName: string): string {
  const index = fileName.lastIndexOf('.')
  if (index < 0) return 'none'
  const extension = fileName.slice(index + 1).toLowerCase()
  return /^[a-z0-9]{1,12}$/u.test(extension) ? extension : 'other'
}

export function deterministicId(prefix: string, sourceDigest: string, length = 20): string {
  return `${prefix}_${sourceDigest.slice(0, length)}`
}

export function stableRecord(value: unknown): JsonRecord | null {
  return isRecord(value) ? value : null
}

export function recordArray(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

export function positiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback
}
