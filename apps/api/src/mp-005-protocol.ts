import type { ChatModes } from './mp-005-chat.ts'
import { isRecord } from './mp-005-contract-base.ts'

type Schema = Record<string, unknown>
type JsonProtocol = 'strict-json' | 'structured-json' | 'prompt-json'

function strictObject(node: Schema, visit: (child: unknown) => boolean) {
  const { properties, required } = node
  if (!isRecord(properties) || !Array.isArray(required) || node.additionalProperties !== false) return false
  const keys = Object.keys(properties)
  return (
    Object.keys(node).length === 4 &&
    keys.length <= 64 &&
    keys.length === required.length &&
    keys.every(
      (key) => key.length > 0 && key.length <= 128 && required.includes(key) && visit(properties[key]),
    )
  )
}

function strictScalar(node: Schema) {
  const { type, enum: choices } = node
  if (typeof type !== 'string' || !['string', 'boolean', 'number', 'integer', 'null'].includes(type))
    return false
  if (choices === undefined) return Object.keys(node).length === 1
  return (
    Object.keys(node).length === 2 &&
    Array.isArray(choices) &&
    choices.length > 0 &&
    choices.length <= 64 &&
    new Set(choices).size === choices.length &&
    choices.every((item) => {
      if (type === 'integer') return Number.isSafeInteger(item)
      if (type === 'null') return item === null
      if (type === 'number') return Number.isFinite(item)
      return typeof item === type
    })
  )
}

// 业务提供的结构必须整体符合 MP-005 严格子集，不能删除字段或约束。
function strictSubset(schema: Schema) {
  let nodes = 0
  function visit(value: unknown, depth: number): boolean {
    if (!isRecord(value) || depth > 16 || ++nodes > 256) return false
    if (value.type === 'object') return strictObject(value, (child) => visit(child, depth + 1))
    if (value.type === 'array') return Object.keys(value).length === 2 && visit(value.items, depth + 1)
    return strictScalar(value)
  }
  return schema.type === 'object' && visit(schema, 0)
}

export function jsonProtocolFor(modes: ChatModes | undefined, schema: Schema): JsonProtocol | undefined {
  if (!modes) return 'structured-json'
  if (modes.strictJsonSchema && strictSubset(schema)) return 'strict-json'
  if (modes.jsonSchema) return 'structured-json'
  if (modes.promptJson) return 'prompt-json'
  return undefined
}
