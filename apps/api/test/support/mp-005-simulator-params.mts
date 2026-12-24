import { createHash } from 'node:crypto'
import type { SimParameterField } from './mp-005-simulator-types.mts'

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex')
}

function matchesString(field: SimParameterField, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function matchesNumber(field: SimParameterField, value: unknown): boolean {
  if (field.type === 'integer') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return false
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    return false
  }
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function matchesField(field: SimParameterField, value: unknown): boolean {
  if (field.type === 'string') return matchesString(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return matchesNumber(field, value)
}

export function normalizeParameters(
  fields: Record<string, SimParameterField>,
  supplied: Record<string, unknown>,
): Record<string, unknown> | undefined {
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(fields, key)) return undefined
  }
  const normalized: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (Object.hasOwn(supplied, name)) {
      const value = supplied[name]
      if (!matchesField(field, value)) return undefined
      normalized[name] = value
    } else if (field.default !== undefined) {
      normalized[name] = field.default
    } else if (field.required === true) {
      return undefined
    }
  }
  return normalized
}
