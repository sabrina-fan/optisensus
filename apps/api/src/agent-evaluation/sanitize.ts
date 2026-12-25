const REDACTED = '[REDACTED]'

const SENSITIVE_KEY =
  /(?:authorization|cookie|password|passwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|credential|signature|(?:^|[_-])sig(?:$|[_-]))/iu

const MAX_DEPTH = 8
const MAX_ARRAY = 200

export function sanitizeText(value: string): string {
  let text = value
    .replace(/data:[^\s"'<>]+;base64,[A-Za-z0-9+/\s=_-]+/giu, '[REDACTED_DATA]')
    .replace(/https?:\/\/[^\s"'<>]+/giu, '[REDACTED_URL]')
    .replace(/\bBearer\s+(?!\[REDACTED\])[^\s,;]+/giu, 'Bearer [REDACTED]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{4,}/gu, 'Basic [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gu, '[REDACTED]')
    .replace(
      /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|secret|token|password|passwd|signature|sig|authorization|cookie)\s*[=:]\s*)(?!(?:Bearer|Basic)\s+\[REDACTED\])(?!\[REDACTED\])[^\s,;&]+/giu,
      `$1${REDACTED}`,
    )
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/gu, REDACTED)
  return text
}

function sanitizeArray(value: readonly unknown[], depth: number): unknown[] {
  return value.slice(0, MAX_ARRAY).map((entry) => sanitizeJson(entry, depth + 1))
}

function sanitizeObject(value: Record<string, unknown>, depth: number): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) {
      result[key] = REDACTED
      continue
    }
    result[key] = sanitizeJson(entry, depth + 1)
  }
  return result
}

export function sanitizeJson(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return sanitizeText(value)
  if (value === undefined) return null
  if (depth >= MAX_DEPTH) return '[TRUNCATED]'
  if (Array.isArray(value)) return sanitizeArray(value, depth)
  if (typeof value === 'object') return sanitizeObject(value as Record<string, unknown>, depth)
  return REDACTED
}

export function sanitizeRecordOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return sanitizeJson(value) as Record<string, unknown>
}
