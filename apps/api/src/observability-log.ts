import { currentTraceId } from './observability-context.js'

export type LogLevel = 'info' | 'warn' | 'error'

const REDACTED = '[REDACTED]'
const MAX_STRING = 300
const MAX_DEPTH = 4
const MAX_ARRAY = 20
const MAX_KEYS = 40
const SENSITIVE_KEY =
  /(?:authorization|cookie|token|secret|passw|signature|credential|api[_-]?key|private[_-]?key|session|jti|grant|snapshot|messages?|conversation|prompt|content|bytes|buffer|image|media|base64|payload|body|email|phone|(?:^|[_-])sig(?:$|[_-]))/iu

function sanitizeUrl(raw: string): string {
  try {
    const url = new URL(raw)
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return '[REDACTED_URL]'
  }
}

export function sanitizeLogString(value: string): string {
  let text = value
    .replace(/Bearer\s+[^\s,;]+/giu, `Bearer ${REDACTED}`)
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, '[REDACTED_JWT]')
    .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=]+/giu, '[REDACTED_DATA]')
    .replace(
      /([?&](?:sig|signature|token|access_token|key|secret|Authorization|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&#\s]*/giu,
      `$1${REDACTED}`,
    )
    .replace(/https?:\/\/[^\s"'<>]+/giu, (raw) => sanitizeUrl(raw))
  if (text.length > MAX_STRING) text = `${text.slice(0, 120)}[TRUNCATED]`
  return text
}

function sanitizeError(error: Error): Record<string, unknown> {
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && /^[A-Z0-9_.-]{1,80}$/u.test(code)
    ? { name: error.name, code }
    : { name: error.name }
}

function sanitizeScalar(value: unknown): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return sanitizeLogString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  return undefined
}

function sanitizeArray(value: readonly unknown[], depth: number, seen: WeakSet<object>): unknown[] {
  return value.slice(0, MAX_ARRAY).map((entry) => sanitizeValue(entry, depth + 1, seen))
}

function sanitizeObject(value: object, depth: number, seen: WeakSet<object>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value).slice(0, MAX_KEYS)) {
    if (key === 'byteSize') {
      if (typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 0) result[key] = entry
      continue
    }
    if (SENSITIVE_KEY.test(key) || key === 'stack') continue
    if (entry === undefined) continue
    result[key] = sanitizeValue(entry, depth + 1, seen)
  }
  return result
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value instanceof Error) return sanitizeError(value)
  if (typeof value !== 'object' || value === null) return sanitizeScalar(value)
  if (seen.has(value)) return '[CIRCULAR]'
  if (depth >= MAX_DEPTH) return '[TRUNCATED_OBJECT]'
  seen.add(value)
  try {
    return Array.isArray(value) ? sanitizeArray(value, depth, seen) : sanitizeObject(value, depth, seen)
  } finally {
    seen.delete(value)
  }
}

function sanitizeLogFields(fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const sanitized = sanitizeValue(fields, 0, new WeakSet())
  return sanitized !== null && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {}
}

export function logStructured(
  level: LogLevel,
  event: string,
  fields: Readonly<Record<string, unknown>> = {},
): void {
  const safe = sanitizeLogFields(fields)
  const entry: Record<string, unknown> = {
    ...safe,
    ts: new Date().toISOString(),
    level,
    service: 'optisensus-api',
    event,
  }
  if (entry.traceId === undefined) {
    const traceId = currentTraceId()
    if (traceId) entry.traceId = traceId
  }
  const line = JSON.stringify(entry)
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}
