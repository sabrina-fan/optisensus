import type { ExtensionExecutionContext } from './access.mts'
import { ExtensionError } from './errors.mts'
import {
  isExtensionKind,
  isResourceClass,
  isWorkbenchKind,
  isValidExtensionName,
  isValidFeatureId,
  isValidIoType,
  isValidPermission,
  type ExtensionKind,
  type ResourceClass,
  type WorkbenchKind,
} from './kinds.mts'
import { schemaSpecIssues } from './schema-validation.mts'
import { type Schema, type SchemaSpec } from './schema.mts'
import { isValidVersion } from './semver.mts'

export type ExtensionPort<T> = {
  readonly types: readonly string[]
  readonly schema: Schema<T, false>
}

export type ExtensionPortDescriptor = {
  readonly types: readonly string[]
  readonly schema: SchemaSpec
}

export type ExtensionDefinitionSpec<I, O> = {
  readonly kind: ExtensionKind
  readonly name: string
  readonly version: string
  readonly featureId: string
  readonly title: string
  readonly workbenches: readonly WorkbenchKind[]
  readonly permissions: readonly string[]
  readonly resourceClass: ResourceClass
  readonly input: ExtensionPort<I>
  readonly output: ExtensionPort<O>
  readonly execute: (input: I, context: ExtensionExecutionContext) => Promise<O> | O
}

export type ExtensionDefinition = {
  readonly kind: ExtensionKind
  readonly name: string
  readonly version: string
  readonly featureId: string
  readonly title: string
  readonly workbenches: readonly WorkbenchKind[]
  readonly permissions: readonly string[]
  readonly resourceClass: ResourceClass
  readonly input: ExtensionPort<unknown>
  readonly output: ExtensionPort<unknown>
  readonly execute: (input: unknown, context: ExtensionExecutionContext) => unknown
}

export type ExtensionDescriptor = {
  readonly kind: ExtensionKind
  readonly name: string
  readonly version: string
  readonly featureId: string
  readonly title: string
  readonly workbenches: readonly WorkbenchKind[]
  readonly permissions: readonly string[]
  readonly resourceClass: ResourceClass
  readonly input: ExtensionPortDescriptor
  readonly output: ExtensionPortDescriptor
}

export function defineExtension<I, O>(spec: ExtensionDefinitionSpec<I, O>): ExtensionDefinition {
  return spec as unknown as ExtensionDefinition
}

type UnknownRecord = Record<string, unknown>

function invalid(field: string, reason: string): never {
  throw new ExtensionError('EXTENSION_DEFINITION_INVALID', `扩展定义无效：${field} ${reason}`, { field })
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireRecord(value: unknown, field: string): UnknownRecord {
  if (!isRecord(value)) invalid(field, '须为对象')
  return value
}

function normalizeWorkbenches(value: unknown): readonly WorkbenchKind[] {
  if (!Array.isArray(value) || value.length === 0) invalid('workbenches', '须为非空数组')
  const items: readonly unknown[] = value
  const result: WorkbenchKind[] = []
  for (const item of items) {
    if (!isWorkbenchKind(item)) invalid('workbenches', '包含无效工作台')
    if (result.includes(item)) invalid('workbenches', '包含重复工作台')
    result.push(item)
  }
  return Object.freeze(result)
}

function normalizePermissions(value: unknown): readonly string[] {
  if (!Array.isArray(value)) invalid('permissions', '须为数组')
  const items: readonly unknown[] = value
  const result: string[] = []
  for (const item of items) {
    if (!isValidPermission(item)) invalid('permissions', '包含无效权限')
    if (result.includes(item)) invalid('permissions', '包含重复权限')
    result.push(item)
  }
  return Object.freeze(result)
}

function normalizeTypes(value: unknown, field: string): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) invalid(`${field}.types`, '须为非空数组')
  const items: readonly unknown[] = value
  const result: string[] = []
  for (const item of items) {
    if (!isValidIoType(item)) invalid(`${field}.types`, '包含无效输入输出类型')
    if (result.includes(item)) invalid(`${field}.types`, '包含重复类型')
    result.push(item)
  }
  return Object.freeze(result)
}

function freezeSpec(spec: SchemaSpec): SchemaSpec {
  if (spec.type === 'object') {
    const properties: Record<string, SchemaSpec> = {}
    for (const [key, child] of Object.entries(spec.properties)) properties[key] = freezeSpec(child)
    return Object.freeze({
      ...spec,
      properties: Object.freeze(properties),
      required: Object.freeze([...spec.required]),
    })
  }
  if (spec.type === 'array') return Object.freeze({ ...spec, items: freezeSpec(spec.items) })
  if (spec.type === 'enum') return Object.freeze({ ...spec, values: Object.freeze([...spec.values]) })
  return Object.freeze({ ...spec })
}

function normalizePort(value: unknown, field: 'input' | 'output'): ExtensionPort<unknown> {
  const port = requireRecord(value, field)
  const types = normalizeTypes(port.types, field)
  const schemaRecord = requireRecord(port.schema, `${field}.schema`)
  if (schemaRecord.isOptional !== false) invalid(`${field}.schema`, '根模式不能为可选')
  const issues = schemaSpecIssues(schemaRecord.spec, `${field}.schema`)
  if (issues.length > 0) invalid(`${field}.schema`, issues[0] ?? '模式无效')
  const schema: Schema<unknown, false> = {
    spec: freezeSpec(schemaRecord.spec as SchemaSpec),
    isOptional: false,
  }
  return Object.freeze({ types, schema })
}

function requireKind(value: unknown): ExtensionKind {
  if (!isExtensionKind(value)) invalid('kind', '须为 node、provider、effect 或 exporter')
  return value
}

function requireName(value: unknown): string {
  if (!isValidExtensionName(value)) invalid('name', '须为小写标识符')
  return value
}

function requireVersionField(value: unknown): string {
  if (typeof value !== 'string' || !isValidVersion(value)) {
    invalid('version', '须为 x.y.z 语义版本')
  }
  return value
}

function requireFeatureId(value: unknown): string {
  if (!isValidFeatureId(value)) invalid('featureId', '须为功能编号')
  return value
}

function requireTitle(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 200) {
    invalid('title', '须为不超过 200 字的非空文本')
  }
  return value.trim()
}

function requireResourceClass(value: unknown): ResourceClass {
  if (!isResourceClass(value)) invalid('resourceClass', '须为 general、render、vision 或 generation')
  return value
}

function requireExecute(value: unknown): ExtensionDefinition['execute'] {
  if (typeof value !== 'function') invalid('execute', '须为函数')
  return value as ExtensionDefinition['execute']
}

export function normalizeDefinition(candidate: unknown): ExtensionDefinition {
  const record = requireRecord(candidate, 'definition')
  return Object.freeze({
    kind: requireKind(record.kind),
    name: requireName(record.name),
    version: requireVersionField(record.version),
    featureId: requireFeatureId(record.featureId),
    title: requireTitle(record.title),
    workbenches: normalizeWorkbenches(record.workbenches),
    permissions: normalizePermissions(record.permissions),
    resourceClass: requireResourceClass(record.resourceClass),
    input: normalizePort(record.input, 'input'),
    output: normalizePort(record.output, 'output'),
    execute: requireExecute(record.execute),
  })
}

export function descriptorOf(definition: ExtensionDefinition): ExtensionDescriptor {
  return Object.freeze({
    kind: definition.kind,
    name: definition.name,
    version: definition.version,
    featureId: definition.featureId,
    title: definition.title,
    workbenches: definition.workbenches,
    permissions: definition.permissions,
    resourceClass: definition.resourceClass,
    input: Object.freeze({
      types: definition.input.types,
      schema: definition.input.schema.spec,
    }),
    output: Object.freeze({
      types: definition.output.types,
      schema: definition.output.schema.spec,
    }),
  })
}
