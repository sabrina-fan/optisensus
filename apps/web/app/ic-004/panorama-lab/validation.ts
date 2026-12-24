export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string }

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record)
  if (actual.length !== keys.length) return false
  return keys.every((key) => Object.hasOwn(record, key))
}

export function hasAllowedKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
): boolean {
  const actual = Object.keys(record)
  const allowed = new Set([...required, ...optional])
  if (!actual.every((key) => allowed.has(key))) return false
  return required.every((key) => Object.hasOwn(record, key))
}
