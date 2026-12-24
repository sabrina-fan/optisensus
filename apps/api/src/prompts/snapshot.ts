import { createHash } from 'node:crypto'
import { failPrompt } from './errors.ts'
import type { JsonValue } from './types.ts'

const MAX_DEPTH = 16

export type ParsedPromptParameters = {
  parameters: JsonValue
  parametersHash: string
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function invalidParameters(): never {
  return failPrompt('INVALID_PROMPT_PARAMETERS', '生成参数必须是有限 JSON 对象')
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function cloneArray(value: unknown[], active: Set<object>, depth: number): JsonValue[] {
  if (active.has(value)) return invalidParameters()
  active.add(value)
  const result = value.map((item) => cloneValue(item, active, depth + 1))
  active.delete(value)
  return result
}

function cloneRecord(
  value: Record<string, unknown>,
  active: Set<object>,
  depth: number,
): { [key: string]: JsonValue } {
  if (active.has(value)) return invalidParameters()
  active.add(value)
  const entries = Object.entries(value).map(([key, item]): [string, JsonValue] => [
    key,
    cloneValue(item, active, depth + 1),
  ])
  active.delete(value)
  return Object.fromEntries(entries)
}

function cloneValue(value: unknown, active: Set<object>, depth: number): JsonValue {
  if (depth > MAX_DEPTH) return invalidParameters()
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : invalidParameters()
  if (Array.isArray(value)) return cloneArray(value, active, depth)
  if (isPlainRecord(value)) return cloneRecord(value, active, depth)
  return invalidParameters()
}

function canonicalPromptJson(value: JsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalPromptJson).join(',')}]`
  const keys = Object.keys(value).sort()
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalPromptJson(value[key] ?? null)}`)
  return `{${entries.join(',')}}`
}

export function parsePromptParameters(value: unknown): ParsedPromptParameters {
  if (!isPlainRecord(value)) return invalidParameters()
  const parameters = cloneRecord(value, new Set(), 0) as JsonValue
  const parametersHash = sha256Text(canonicalPromptJson(parameters))
  return { parameters, parametersHash }
}
