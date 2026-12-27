export type Row = Record<string, unknown>

const HTTPS_URL = /^https:\/\/[^/?#\s]+\/[^\s]*$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']

export function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export function trimInterval(startMs: unknown, endMs: unknown) {
  if (!intInRange(startMs, 0) || !intInRange(endMs, 0) || endMs - startMs < 500) return
  return { startMs, endMs }
}

export function validDateText(value: unknown): boolean {
  return nonEmpty(value) && !Number.isNaN(Date.parse(value))
}

export function validHttpsUrl(value: unknown): boolean {
  return nonEmpty(value) && HTTPS_URL.test(value)
}

export function matchesSha(value: unknown): boolean {
  return typeof value === 'string' && SHA256_PATTERN.test(value)
}

export function allowedMime(value: unknown): value is 'image/jpeg' | 'image/png' {
  return value === 'image/jpeg' || value === 'image/png'
}

export function validContext(context: unknown): boolean {
  if (!isRecord(context)) return false
  if (Object.keys(context).length !== CONTEXT_KEYS.length) return false
  return CONTEXT_KEYS.every((key) => nonEmpty(context[key]))
}

export function hasExactKeys(
  value: Row,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = [...required, ...optional]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  )
}

export function validReadGrantTarget(grant: Row): boolean {
  if (grant.role !== 'source' || !validHttpsUrl(grant.url)) return false
  return validDateText(grant.expiresAt)
}

export function validReadGrantSource(grant: Row): boolean {
  if (!matchesSha(grant.sha256) || !intInRange(grant.byteSize, 1)) return false
  return nonEmpty(grant.objectVersion)
}

export function validWriteGrantTarget(write: Row): boolean {
  if (!validHttpsUrl(write.url) || !validDateText(write.expiresAt)) return false
  return intInRange(write.maxBytes, 1)
}
