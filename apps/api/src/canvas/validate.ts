import { fail } from './errors.ts'

export type Fail = (message: string) => never

export const failInput: Fail = (message) => fail('INVALID_CANVAS_INPUT', message)
export const failDocument: Fail = (message) => fail('INVALID_CANVAS_DOCUMENT', message)
export const failPackage: Fail = (message) => fail('INVALID_CANVAS_PACKAGE', message)

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const mimeTypePattern = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$/u
const sha256Pattern = /^[0-9a-f]{64}$/u
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u

export function assertInputObject(value: unknown, label: string): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    failInput(`${label}必须是对象`)
  }
}

export function plainRecord(value: unknown, label: string, failWith: Fail): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return failWith(`${label}必须是对象`)
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    return failWith(`${label}必须是纯 JSON 对象`)
  }
  return value as Record<string, unknown>
}

export function assertKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  label: string,
  failWith: Fail,
): void {
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) {
      failWith(`${label}包含未知字段 ${key}`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) failWith(`${label}缺少字段 ${key}`)
  }
}

export function stringValue(value: unknown, label: string, failWith: Fail, maxLength = 512): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    return failWith(`${label}必须是非空字符串`)
  }
  return value
}

export function nameValue(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || value.length > 200 || value.trim().length === 0) {
    return failWith(`${label}必须是 200 字以内的非空名称`)
  }
  return value
}

export function identifierValue(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || !identifierPattern.test(value)) {
    return failWith(`${label}格式无效`)
  }
  return value
}

export function storageKeyValue(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512 || value.trim().length === 0) {
    return failWith(`${label}格式无效`)
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return failWith(`${label}格式无效`)
  }
  return value
}

export function timestampValue(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || !timestampPattern.test(value) || !Number.isFinite(Date.parse(value))) {
    return failWith(`${label}必须是 ISO UTC 时间`)
  }
  return value
}

export function sha256Value(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || !sha256Pattern.test(value)) {
    return failWith(`${label}必须是 64 位小写十六进制摘要`)
  }
  return value
}

export function mimeTypeValue(value: unknown, label: string, failWith: Fail): string {
  if (typeof value !== 'string' || value.length > 128 || !mimeTypePattern.test(value)) {
    return failWith(`${label}必须是有效 MIME 类型`)
  }
  return value
}

export function relativePath(value: unknown, label: string, failWith: Fail): string {
  const path = stringValue(value, label, failWith, 512)
  if (path.startsWith('/') || path.includes('\\') || /^[A-Za-z]:/u.test(path)) {
    failWith(`${label}必须是安全相对路径`)
  }
  const unsafe = path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  if (unsafe) failWith(`${label}必须是安全相对路径`)
  return path
}

export function booleanValue(value: unknown, label: string, failWith: Fail): boolean {
  if (typeof value !== 'boolean') return failWith(`${label}必须是布尔值`)
  return value
}

export function finiteNumber(value: unknown, label: string, failWith: Fail): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return failWith(`${label}必须是有限数字`)
  return value
}

export function positiveFiniteNumber(value: unknown, label: string, failWith: Fail): number {
  const number = finiteNumber(value, label, failWith)
  if (number <= 0) failWith(`${label}必须大于 0`)
  return number
}

export function integerAtLeast(value: unknown, label: string, failWith: Fail, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    return failWith(`${label}必须是整数且不小于 ${min}`)
  }
  return value
}
