import { isRecord, type JsonRecord } from './safety.mts'

export function nestedRecord(value: unknown, key: string): JsonRecord | undefined {
  if (!isRecord(value)) return undefined
  const inner = value[key]
  return isRecord(inner) ? inner : undefined
}

export function fieldOf(record: JsonRecord | undefined, key: string): unknown {
  return record ? record[key] : undefined
}

export function listOf(record: JsonRecord, key: string): unknown[] {
  const value = record[key]
  return Array.isArray(value) ? value : []
}

export function numberField(record: JsonRecord, key: string): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
