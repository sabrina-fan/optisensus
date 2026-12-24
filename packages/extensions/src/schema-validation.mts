import type { Schema, SchemaIssue, SchemaSpec, SchemaValidation } from './schema.mts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function addIssue(issues: SchemaIssue[], path: string, message: string): void {
  issues.push({ path, message })
}

function checkString(
  spec: Extract<SchemaSpec, { type: 'string' }>,
  value: unknown,
  path: string,
  issues: SchemaIssue[],
): void {
  if (typeof value !== 'string') {
    addIssue(issues, path, '须为字符串')
    return
  }
  if (spec.minLength !== undefined && value.length < spec.minLength) {
    addIssue(issues, path, `长度不能小于 ${spec.minLength}`)
  }
  if (spec.maxLength !== undefined && value.length > spec.maxLength) {
    addIssue(issues, path, `长度不能大于 ${spec.maxLength}`)
  }
  if (spec.pattern !== undefined && !spec.pattern.test(value)) {
    addIssue(issues, path, '格式不匹配')
  }
}

function checkNumber(
  spec: Extract<SchemaSpec, { type: 'number' }>,
  value: unknown,
  path: string,
  issues: SchemaIssue[],
): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    addIssue(issues, path, '须为有限数值')
    return
  }
  if (spec.integer && !Number.isInteger(value)) addIssue(issues, path, '须为整数')
  if (spec.minimum !== undefined && value < spec.minimum) {
    addIssue(issues, path, `不能小于 ${spec.minimum}`)
  }
  if (spec.maximum !== undefined && value > spec.maximum) {
    addIssue(issues, path, `不能大于 ${spec.maximum}`)
  }
}

function checkArray(
  spec: Extract<SchemaSpec, { type: 'array' }>,
  value: unknown,
  path: string,
  issues: SchemaIssue[],
): void {
  if (!Array.isArray(value)) {
    addIssue(issues, path, '须为数组')
    return
  }
  if (spec.minItems !== undefined && value.length < spec.minItems) {
    addIssue(issues, path, `元素不能少于 ${spec.minItems}`)
  }
  if (spec.maxItems !== undefined && value.length > spec.maxItems) {
    addIssue(issues, path, `元素不能多于 ${spec.maxItems}`)
  }
  const items: readonly unknown[] = value
  for (const [index, item] of items.entries()) {
    checkSpec(spec.items, item, `${path}[${index}]`, issues)
  }
}

type ObjectSpec = Extract<SchemaSpec, { type: 'object' }>

function checkRequiredFields(
  spec: ObjectSpec,
  value: Record<string, unknown>,
  path: string,
  issues: SchemaIssue[],
): void {
  for (const key of spec.required) {
    if (!Object.hasOwn(value, key) || value[key] === undefined) {
      addIssue(issues, `${path}.${key}`, '缺少必需字段')
    }
  }
}

function checkObjectProperties(
  spec: ObjectSpec,
  value: Record<string, unknown>,
  path: string,
  issues: SchemaIssue[],
): void {
  for (const [key, child] of Object.entries(spec.properties)) {
    if (!Object.hasOwn(value, key)) continue
    const item = value[key]
    if (item !== undefined) checkSpec(child, item, `${path}.${key}`, issues)
  }
}

function checkAdditionalProperties(
  spec: ObjectSpec,
  value: Record<string, unknown>,
  path: string,
  issues: SchemaIssue[],
): void {
  if (spec.additionalProperties) return
  for (const [key, item] of Object.entries(value)) {
    if (!Object.hasOwn(spec.properties, key) && item !== undefined) {
      addIssue(issues, `${path}.${key}`, '不允许的字段')
    }
  }
}

function checkObject(spec: ObjectSpec, value: unknown, path: string, issues: SchemaIssue[]): void {
  if (!isRecord(value)) {
    addIssue(issues, path, '须为对象')
    return
  }
  checkRequiredFields(spec, value, path, issues)
  checkObjectProperties(spec, value, path, issues)
  checkAdditionalProperties(spec, value, path, issues)
}

type PrimitiveSpec = Extract<SchemaSpec, { type: 'string' | 'number' | 'boolean' | 'literal' | 'enum' }>

function checkPrimitive(spec: PrimitiveSpec, value: unknown, path: string, issues: SchemaIssue[]): void {
  switch (spec.type) {
    case 'string':
      checkString(spec, value, path, issues)
      return
    case 'number':
      checkNumber(spec, value, path, issues)
      return
    case 'boolean':
      if (typeof value !== 'boolean') addIssue(issues, path, '须为布尔值')
      return
    case 'literal':
      if (value !== spec.value) addIssue(issues, path, `须等于 ${String(spec.value)}`)
      return
    case 'enum':
      if (typeof value !== 'string' || !spec.values.includes(value)) {
        addIssue(issues, path, '取值不在允许范围')
      }
      return
  }
}

function checkSpec(spec: SchemaSpec, value: unknown, path: string, issues: SchemaIssue[]): void {
  if (spec.type === 'array') {
    checkArray(spec, value, path, issues)
    return
  }
  if (spec.type === 'object') {
    checkObject(spec, value, path, issues)
    return
  }
  checkPrimitive(spec, value, path, issues)
}

export function validateSchema<T>(schema: Schema<T, boolean>, value: unknown): SchemaValidation<T> {
  const issues: SchemaIssue[] = []
  checkSpec(schema.spec, value, '$', issues)
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: value as T }
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function boundIssues(spec: Record<string, unknown>, lower: string, upper: string, path: string): string[] {
  const issues: string[] = []
  for (const key of [lower, upper]) {
    const bound = spec[key]
    if (bound !== undefined && !isNonNegativeInteger(bound)) {
      issues.push(`${path}.${key} 须为非负整数`)
    }
  }
  const min = spec[lower]
  const max = spec[upper]
  if (isNonNegativeInteger(min) && isNonNegativeInteger(max) && min > max) {
    issues.push(`${path}.${lower} 不能大于 ${upper}`)
  }
  return issues
}

function numericBoundIssues(spec: Record<string, unknown>, path: string): string[] {
  const issues: string[] = []
  for (const key of ['minimum', 'maximum']) {
    const bound = spec[key]
    if (bound !== undefined && !isFiniteNumber(bound)) issues.push(`${path}.${key} 须为有限数值`)
  }
  const min = spec.minimum
  const max = spec.maximum
  if (isFiniteNumber(min) && isFiniteNumber(max) && min > max) {
    issues.push(`${path}.minimum 不能大于 maximum`)
  }
  return issues
}

function stringSpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const issues = boundIssues(spec, 'minLength', 'maxLength', path)
  if (spec.pattern !== undefined && !(spec.pattern instanceof RegExp)) {
    issues.push(`${path}.pattern 须为正则表达式`)
  }
  return issues
}

function numberSpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const issues = numericBoundIssues(spec, path)
  if (spec.integer !== undefined && typeof spec.integer !== 'boolean') {
    issues.push(`${path}.integer 须为布尔值`)
  }
  return issues
}

function arraySpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const issues = boundIssues(spec, 'minItems', 'maxItems', path)
  issues.push(...schemaSpecIssues(spec.items, `${path}.items`))
  return issues
}

function objectSpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const issues: string[] = []
  if (!isRecord(spec.properties)) return [`${path}.properties 须为对象`]
  if (!Array.isArray(spec.required)) return [`${path}.required 须为数组`]
  if (typeof spec.additionalProperties !== 'boolean') {
    issues.push(`${path}.additionalProperties 须为布尔值`)
  }
  const required: readonly unknown[] = spec.required
  for (const key of required) {
    if (typeof key !== 'string' || !Object.hasOwn(spec.properties, key)) {
      issues.push(`${path}.required 引用了不存在的字段`)
    }
  }
  for (const [key, child] of Object.entries(spec.properties)) {
    issues.push(...schemaSpecIssues(child, `${path}.${key}`))
  }
  return issues
}

function literalSpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const value = spec.value
  const valid = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
  return valid ? [] : [`${path}.value 须为字符串、数值或布尔值`]
}

function enumSpecIssues(spec: Record<string, unknown>, path: string): string[] {
  const valid =
    Array.isArray(spec.values) &&
    spec.values.length > 0 &&
    spec.values.every((item) => typeof item === 'string')
  return valid ? [] : [`${path}.values 须为非空字符串数组`]
}

function typedSpecIssues(type: string, value: Record<string, unknown>, path: string): readonly string[] {
  switch (type) {
    case 'string':
      return stringSpecIssues(value, path)
    case 'number':
      return numberSpecIssues(value, path)
    case 'boolean':
      return []
    case 'literal':
      return literalSpecIssues(value, path)
    case 'enum':
      return enumSpecIssues(value, path)
    case 'array':
      return arraySpecIssues(value, path)
    case 'object':
      return objectSpecIssues(value, path)
    default:
      return [`${path} 不支持的模式 ${type}`]
  }
}

export function schemaSpecIssues(value: unknown, path = '$'): readonly string[] {
  if (!isRecord(value)) return [`${path} 模式须为对象`]
  const type = value.type
  if (typeof type !== 'string') return [`${path} 缺少模式类型`]
  return typedSpecIssues(type, value, path)
}
