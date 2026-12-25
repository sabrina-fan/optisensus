import type { JmJsonObject } from '../types.ts'

export function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function textOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function numberOr(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function truthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== '' && value !== 0
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, normalizeValue(entry)])
    return Object.fromEntries(entries)
  }
  return value
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(normalizeValue(value))
}

export function jsonObjectOf(value: unknown): JmJsonObject {
  return deepClone(value) as JmJsonObject
}
