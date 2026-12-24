import type { CanvasJson, CanvasJsonObject } from './types.ts'
import { plainRecord, type Fail } from './validate.ts'

const MAX_DEPTH = 24

export function cloneJsonArray(value: unknown, label: string, failWith: Fail): CanvasJson[] {
  if (!Array.isArray(value)) return failWith(`${label}必须是数组`)
  return cloneArray(value, failWith, 0, new Set())
}

export function cloneJsonObject(value: unknown, failWith: Fail): CanvasJsonObject {
  const record = plainRecord(value, '节点元数据', failWith)
  return cloneRecord(record, failWith, 0, new Set())
}

function cloneValue(value: unknown, failWith: Fail, depth: number, active: Set<object>): CanvasJson {
  if (depth > MAX_DEPTH) failWith('节点元数据嵌套过深')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : failWith('节点元数据包含非有限数字')
  }
  if (Array.isArray(value)) return cloneArray(value, failWith, depth, active)
  if (typeof value === 'object') return cloneRecord(value, failWith, depth, active)
  return failWith('节点元数据必须是 JSON 值')
}

function cloneArray(value: unknown[], failWith: Fail, depth: number, active: Set<object>): CanvasJson[] {
  if (active.has(value)) failWith('节点元数据不能循环引用')
  active.add(value)
  const result = value.map((item) => cloneValue(item, failWith, depth + 1, active))
  active.delete(value)
  return result
}

function cloneRecord(value: object, failWith: Fail, depth: number, active: Set<object>): CanvasJsonObject {
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    failWith('节点元数据必须是纯 JSON 对象')
  }
  if (active.has(value)) failWith('节点元数据不能循环引用')
  active.add(value)
  const entries = Object.entries(value).map(
    ([key, item]) => [key, cloneValue(item, failWith, depth + 1, active)] as const,
  )
  active.delete(value)
  return Object.fromEntries(entries) as CanvasJsonObject
}
