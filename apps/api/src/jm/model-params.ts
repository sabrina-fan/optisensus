import type { ModelParameterFieldView } from '../mp-005-views.ts'
import { JM_MAX_MODEL_PARAMETERS_BYTES } from './values.ts'
import type { JmJsonObject, JmJsonValue } from './types.ts'

export type ModelParameterNormalization = { ok: true; value: JmJsonObject } | { ok: false; message: string }

function byteLength(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8')
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

function validateNumber(name: string, field: ModelParameterFieldView, value: JmJsonValue): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return `参数 ${name} 必须为数字`
  if (field.type === 'integer' && !Number.isSafeInteger(value)) return `参数 ${name} 必须为整数`
  if (field.min !== undefined && value < field.min) return `参数 ${name} 不能小于 ${field.min}`
  if (field.max !== undefined && value > field.max) return `参数 ${name} 不能大于 ${field.max}`
  return null
}

function validateText(name: string, field: ModelParameterFieldView, value: JmJsonValue): string | null {
  if (typeof value !== 'string') return `参数 ${name} 必须为文本`
  if (field.type === 'enum' && field.enum !== undefined && !field.enum.includes(value)) {
    return `参数 ${name} 不在允许的选项内`
  }
  if (field.minLength !== undefined && value.length < field.minLength) {
    return `参数 ${name} 长度不能少于 ${field.minLength}`
  }
  if (field.maxLength !== undefined && value.length > field.maxLength) {
    return `参数 ${name} 长度不能超过 ${field.maxLength}`
  }
  return null
}

function validateValue(name: string, field: ModelParameterFieldView, value: JmJsonValue): string | null {
  if (field.type === 'boolean') {
    return typeof value === 'boolean' ? null : `参数 ${name} 必须为布尔值`
  }
  if (field.type === 'number' || field.type === 'integer') return validateNumber(name, field, value)
  return validateText(name, field, value)
}

function presentValue(
  name: string,
  field: ModelParameterFieldView,
  raw: JmJsonObject,
  result: JmJsonObject,
): string | null {
  if (Object.hasOwn(raw, name)) {
    const value = raw[name]!
    const error = validateValue(name, field, value)
    if (error !== null) return error
    result[name] = value
    return null
  }
  if (field.required) return `请填写参数 ${name}`
  if (!Object.hasOwn(field, 'default')) return null
  const fallback = field.default
  const error = validateValue(name, field, fallback as JmJsonValue)
  if (error !== null) return `参数 ${name} 的默认值不合法`
  result[name] = fallback as JmJsonValue
  return null
}

export function normalizeModelParameters(
  fields: Record<string, ModelParameterFieldView>,
  raw: JmJsonObject,
): ModelParameterNormalization {
  for (const name of Object.keys(raw)) {
    if (!Object.hasOwn(fields, name)) {
      return { ok: false, message: `参数 ${name} 不在模型定义内` }
    }
  }
  const result: JmJsonObject = {}
  for (const [name, field] of Object.entries(fields)) {
    const error = presentValue(name, field, raw, result)
    if (error !== null) return { ok: false, message: error }
  }
  if (byteLength(result) > JM_MAX_MODEL_PARAMETERS_BYTES) {
    return { ok: false, message: '模型参数超过长度限制' }
  }
  return { ok: true, value: result }
}
