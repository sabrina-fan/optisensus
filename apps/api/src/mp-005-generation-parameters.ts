import type { ModelParameterFieldView } from './mp-005-views.js'

function validStringField(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function validNumericField(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'number') return false
  if (field.type === 'integer') {
    if (!Number.isSafeInteger(value)) return false
  } else if (!Number.isFinite(value)) {
    return false
  }
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function validParameterValue(field: ModelParameterFieldView, value: unknown): boolean {
  if (field.type === 'string') return validStringField(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return validNumericField(field, value)
}

export function normalizePreflightParameters(
  fields: Record<string, ModelParameterFieldView>,
  supplied: Record<string, unknown>,
): Record<string, unknown> | undefined {
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(fields, key)) return undefined
  }
  const normalized: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (Object.hasOwn(supplied, name)) {
      const value = supplied[name]
      if (!validParameterValue(field, value)) return undefined
      normalized[name] = value
    } else if (field.default !== undefined) {
      normalized[name] = field.default
    } else if (field.required) {
      return undefined
    }
  }
  return normalized
}
