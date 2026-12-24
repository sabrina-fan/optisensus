export const MP005_PATTERNS = {
  purpose: /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
  profileKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  provider: /^[a-z][a-z0-9-]{0,31}$/u,
  modelId: /^[A-Za-z0-9._:/@-]{1,128}$/u,
  capability: /^[a-z][a-z0-9._-]{0,63}$/u,
  parameterName: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u,
  digest: /^[0-9a-f]{64}$/u,
  traceId: /^[A-Za-z0-9._:-]{1,64}$/u,
} as const

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function primitiveJson(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

export function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 64) return false
  if (primitiveJson(value)) return true
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1))
  if (!isRecord(value)) return false
  return Object.values(value).every((item) => isJsonValue(item, depth + 1))
}

export function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
}

export function matchesPattern(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}
