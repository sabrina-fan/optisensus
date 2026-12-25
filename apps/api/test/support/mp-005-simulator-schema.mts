import { isRecord } from './mp-005-simulator-shared.mts'

function schemaProperties(schema: Record<string, unknown>): Record<string, unknown> {
  return isRecord(schema.properties) ? schema.properties : {}
}

function matchesRequired(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  if (!Array.isArray(schema.required)) return true
  for (const key of schema.required) {
    if (typeof key === 'string' && !Object.hasOwn(value, key)) return false
  }
  return true
}

function matchesAdditional(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  if (schema.additionalProperties !== false) return true
  const properties = schemaProperties(schema)
  return Object.keys(value).every((key) => Object.hasOwn(properties, key))
}

function matchesProperties(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  const properties = schemaProperties(schema)
  return Object.entries(value).every(
    ([key, item]) => !Object.hasOwn(properties, key) || matchesSchema(properties[key], item),
  )
}

function matchesObject(schema: Record<string, unknown>, value: unknown): boolean {
  if (!isRecord(value)) return false
  return (
    matchesRequired(schema, value) && matchesAdditional(schema, value) && matchesProperties(schema, value)
  )
}

function matchesArray(schema: Record<string, unknown>, value: unknown): boolean {
  if (!Array.isArray(value)) return false
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) return false
  return schema.items === undefined || value.every((item) => matchesSchema(schema.items, item))
}

function matchesStringSchema(schema: Record<string, unknown>, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (typeof schema.minLength === 'number' && value.length < schema.minLength) return false
  return typeof schema.maxLength !== 'number' || value.length <= schema.maxLength
}

function matchesNumberType(type: unknown, value: unknown): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  return type !== 'integer' || Number.isSafeInteger(value)
}

function matchesPrimitiveType(type: unknown, value: unknown): boolean {
  if (type === 'integer' || type === 'number') return matchesNumberType(type, value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'null') return value === null
  return true
}

function matchesEnum(schema: Record<string, unknown>, value: unknown): boolean {
  return !Array.isArray(schema.enum) || schema.enum.includes(value)
}

function matchesNumberConstraints(schema: Record<string, unknown>, value: number): boolean {
  if (typeof schema.minimum === 'number' && value < schema.minimum) return false
  if (typeof schema.maximum === 'number' && value > schema.maximum) return false
  return matchesEnum(schema, value)
}

function matchesPrimitive(schema: Record<string, unknown>, value: unknown): boolean {
  if (!matchesPrimitiveType(schema.type, value)) return false
  if (typeof value === 'number') return matchesNumberConstraints(schema, value)
  return matchesEnum(schema, value)
}

export function matchesSchema(schema: unknown, value: unknown): boolean {
  if (!isRecord(schema)) return true
  if (schema.type === 'object') return matchesObject(schema, value)
  if (schema.type === 'array') return matchesArray(schema, value)
  if (schema.type === 'string') return matchesStringSchema(schema, value)
  return matchesPrimitive(schema, value)
}

export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
