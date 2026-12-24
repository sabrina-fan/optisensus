import { createHash } from 'node:crypto'
import { TemplateError } from './errors.ts'
import type { JsonValue } from './types.ts'

const MAX_DEPTH = 16

type WalkState = {
  active: Set<object>
}

type ParsedSnapshot = {
  snapshot: JsonValue
  snapshotHash: string
}

export function parseTemplateSnapshot(value: unknown): ParsedSnapshot {
  const snapshot = cloneJsonValue(value, { active: new Set() }, 0)
  const snapshotHash = createHash('sha256').update(canonicalSnapshot(snapshot)).digest('hex')
  return { snapshot, snapshotHash }
}

function invalidSnapshot(): never {
  throw new TemplateError('INVALID_TEMPLATE_SNAPSHOT', 'template snapshot must be finite JSON')
}

function cloneJsonValue(value: unknown, state: WalkState, depth: number): JsonValue {
  if (depth > MAX_DEPTH) return invalidSnapshot()
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : invalidSnapshot()
  if (Array.isArray(value)) return cloneArray(value, state, depth)
  if (typeof value === 'object' && value !== null) return cloneObject(value, state, depth)
  return invalidSnapshot()
}

function cloneArray(value: unknown[], state: WalkState, depth: number): JsonValue[] {
  if (state.active.has(value)) return invalidSnapshot()
  state.active.add(value)
  const result = value.map((item) => cloneJsonValue(item, state, depth + 1))
  state.active.delete(value)
  return result
}

function cloneObject(value: object, state: WalkState, depth: number): { [key: string]: JsonValue } {
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return invalidSnapshot()
  if (state.active.has(value)) return invalidSnapshot()
  state.active.add(value)
  const entries = Object.entries(value).map(([key, item]) => [key, cloneJsonValue(item, state, depth + 1)])
  state.active.delete(value)
  return Object.fromEntries(entries) as { [key: string]: JsonValue }
}

export function canonicalSnapshot(value: JsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalSnapshot).join(',')}]`
  const keys = Object.keys(value).sort()
  const entries = keys.map((key) => {
    const item = value[key] ?? null
    return `${JSON.stringify(key)}:${canonicalSnapshot(item)}`
  })
  return `{${entries.join(',')}}`
}
