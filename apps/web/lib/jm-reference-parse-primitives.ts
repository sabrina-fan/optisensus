import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isPositiveInt,
  isText,
} from './narration-parse-primitives.ts'
import type { ReferenceCrop, ReferenceMediaKind, ReferenceRole, ReferenceTrim } from './jm-reference-types.ts'

const ROLE_VALUES: readonly ReferenceRole[] = ['person', 'product', 'location', 'wardrobe', 'scene_image']
export const MEDIA_KINDS: readonly ReferenceMediaKind[] = ['image', 'video']

export function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : undefined
}

export function parseReferenceRole(value: unknown): ReferenceRole | undefined {
  return oneOf(ROLE_VALUES, value)
}

export function parseIndexList(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  const indexes: number[] = []
  for (const entry of value) {
    if (!isNonNegativeInt(entry)) return undefined
    indexes.push(entry)
  }
  return indexes
}

export function parseNullablePositiveInt(value: unknown): number | null | undefined {
  if (value === null) return null
  return isPositiveInt(value) ? value : undefined
}

export function parseNullableBoolean(value: unknown): boolean | null | undefined {
  if (value === null) return null
  return typeof value === 'boolean' ? value : undefined
}

export function parseNullableText(value: unknown, max: number): string | null | undefined {
  if (value === null) return null
  return isText(value, max) ? value : undefined
}

export function parseCrop(value: unknown): ReferenceCrop | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const offset = parseNonNegativeIntFields(record, ['x', 'y'] as const)
  const size = parsePositiveIntFields(record, ['width', 'height'] as const)
  if (!offset || !size) return undefined
  return { x: offset.x, y: offset.y, width: size.width, height: size.height }
}

export function parseTrim(value: unknown): ReferenceTrim | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const start = record.start
  const duration = record.duration
  if (!isNonNegativeNumber(start) || !isFiniteNumber(duration) || duration <= 0) return undefined
  return { start, duration }
}

export function parseList<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    result.push(parsed)
  }
  return result
}

function parseFields<const K extends string, V>(
  record: JsonRecord,
  keys: readonly K[],
  parse: (value: unknown) => V | undefined,
): Record<K, V> | undefined {
  const result = {} as Record<K, V>
  for (const key of keys) {
    const parsed = parse(record[key])
    if (parsed === undefined) return undefined
    result[key] = parsed
  }
  return result
}

function parseTextSpecFields<const K extends string>(
  record: JsonRecord,
  specs: readonly (readonly [K, number])[],
  check: (value: unknown, max: number) => value is string,
): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const [key, max] of specs) {
    const value = record[key]
    if (!check(value, max)) return undefined
    result[key] = value
  }
  return result
}

function positiveIntValue(value: unknown): number | undefined {
  return isPositiveInt(value) ? value : undefined
}

function nonNegativeIntValue(value: unknown): number | undefined {
  return isNonNegativeInt(value) ? value : undefined
}

function nonNegativeNumberValue(value: unknown): number | undefined {
  return isNonNegativeNumber(value) ? value : undefined
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function parseNonEmptyTextFields<const K extends string>(
  record: JsonRecord,
  specs: readonly (readonly [K, number])[],
): Record<K, string> | undefined {
  return parseTextSpecFields(record, specs, isNonEmptyText)
}

export function parseTextFields<const K extends string>(
  record: JsonRecord,
  specs: readonly (readonly [K, number])[],
): Record<K, string> | undefined {
  return parseTextSpecFields(record, specs, isText)
}

export function parsePositiveIntFields<const K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, number> | undefined {
  return parseFields(record, keys, positiveIntValue)
}

export function parseNonNegativeIntFields<const K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, number> | undefined {
  return parseFields(record, keys, nonNegativeIntValue)
}

export function parseBooleanFields<const K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, boolean> | undefined {
  return parseFields(record, keys, booleanValue)
}

export function parseNonNegativeNumberFields<const K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, number> | undefined {
  return parseFields(record, keys, nonNegativeNumberValue)
}

export function parseIndexListFields<const K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, number[]> | undefined {
  return parseFields(record, keys, parseIndexList)
}
