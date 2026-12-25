import { isJsonValue, isRecord } from './mp-005-contract.ts'

export type SpeechErrorView = { code: string; retryable: boolean }

const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u

export function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function matches(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

export function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

export function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function parseDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !dateTimePattern.test(value)) return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

export function parseNullableDate(value: unknown): string | null | undefined {
  if (value === null) return null
  return parseDate(value)
}

export function parseNullable<T>(
  value: unknown,
  parse: (raw: unknown) => T | undefined,
): T | null | undefined {
  if (value === null) return null
  return parse(value)
}

export function defined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((item) => item !== undefined)
}

export function parseError(value: unknown): SpeechErrorView | undefined {
  if (!isRecord(value)) return undefined
  const code = nonEmptyText(value.code)
  const retryable = parseBoolean(value.retryable)
  return code === undefined || retryable === undefined ? undefined : { code, retryable }
}

export function parseParameters(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) && isJsonValue(value) ? value : undefined
}

function parseBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}
