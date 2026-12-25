export function isText(value: unknown, max = 200): value is string {
  return typeof value === 'string' && value.length <= max
}

export function isNonEmptyText(value: unknown, max = 200): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

export function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function parseOptionalText(value: unknown, max: number): string | null | undefined {
  return value === null ? null : isText(value, max) ? value : undefined
}

export function parseOptionalVersion(value: unknown): number | null | undefined {
  return value === null ? null : isPositiveInt(value) ? value : undefined
}
