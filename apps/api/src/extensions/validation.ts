import {
  EXTENSION_KINDS,
  RESOURCE_CLASSES,
  type ExtensionKind,
  type ExtensionLock,
  type ExtensionQuery,
  type ResourceClass,
} from '@optisensus/extensions'
import { accessFail, isIdentifier } from '../access-policy.ts'

const QUERY_KEYS = [
  'kind',
  'name',
  'version',
  'compatibleWith',
  'inputType',
  'outputType',
  'resourceClass',
] as const
const TARGET_KEYS = ['kind', 'name', 'version'] as const
const INVOKE_KEYS = ['target', 'input', 'inputType', 'outputType', 'taskId', 'attemptId'] as const
const UPGRADE_KEYS = ['lock', 'targetVersion'] as const

type RecordValue = Record<string, unknown>

export type ParsedExtensionInvoke = {
  readonly target: ExtensionLock
  readonly input: unknown
  readonly inputType?: string
  readonly outputType?: string
  readonly taskId?: string
  readonly attemptId?: string
}

export type ParsedExtensionUpgrade = {
  readonly lock: ExtensionLock
  readonly targetVersion: string
}

function invalid(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ensureOnlyKeys(record: RecordValue, allowed: readonly string[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) invalid()
  }
}

function ensureRequiredKeys(record: RecordValue, required: readonly string[]): void {
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) invalid()
  }
}

function optionalString(record: RecordValue, key: string): string | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) invalid()
  return value
}

function optionalKind(record: RecordValue): ExtensionKind | undefined {
  const value = optionalString(record, 'kind')
  if (value === undefined) return undefined
  if (!(EXTENSION_KINDS as readonly string[]).includes(value)) invalid()
  return value as ExtensionKind
}

function optionalResourceClass(record: RecordValue): ResourceClass | undefined {
  const value = optionalString(record, 'resourceClass')
  if (value === undefined) return undefined
  if (!(RESOURCE_CLASSES as readonly string[]).includes(value)) invalid()
  return value as ResourceClass
}

function optionalType(record: RecordValue, key: string): string | undefined {
  const value = optionalString(record, key)
  if (value !== undefined && value.length > 80) invalid()
  return value
}

function optionalIdentifier(record: RecordValue, key: string): string | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (!isIdentifier(value)) invalid()
  return value
}

export function parseExtensionQuery(input: unknown): ExtensionQuery {
  if (input === undefined) return {}
  if (!isRecord(input)) invalid()
  ensureOnlyKeys(input, QUERY_KEYS)
  const kind = optionalKind(input)
  const resourceClass = optionalResourceClass(input)
  const name = optionalString(input, 'name')
  const version = optionalString(input, 'version')
  const compatibleWith = optionalString(input, 'compatibleWith')
  const inputType = optionalType(input, 'inputType')
  const outputType = optionalType(input, 'outputType')
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(name === undefined ? {} : { name }),
    ...(version === undefined ? {} : { version }),
    ...(compatibleWith === undefined ? {} : { compatibleWith }),
    ...(inputType === undefined ? {} : { inputType }),
    ...(outputType === undefined ? {} : { outputType }),
    ...(resourceClass === undefined ? {} : { resourceClass }),
  }
}

function parseTarget(input: unknown): ExtensionLock {
  if (!isRecord(input)) invalid()
  ensureOnlyKeys(input, TARGET_KEYS)
  ensureRequiredKeys(input, TARGET_KEYS)
  const kind = optionalKind(input)
  if (kind === undefined) invalid()
  const name = input.name
  const version = input.version
  if (typeof name !== 'string' || name.length === 0 || name.length > 120) invalid()
  if (typeof version !== 'string' || version.length === 0) invalid()
  return Object.freeze({ kind, name, version })
}

export function parseInvokeBody(body: unknown): ParsedExtensionInvoke {
  if (!isRecord(body)) invalid()
  ensureOnlyKeys(body, INVOKE_KEYS)
  ensureRequiredKeys(body, ['target', 'input'])
  const target = parseTarget(body.target)
  const inputType = optionalType(body, 'inputType')
  const outputType = optionalType(body, 'outputType')
  const taskId = optionalIdentifier(body, 'taskId')
  const attemptId = optionalIdentifier(body, 'attemptId')
  return {
    target,
    input: body.input,
    ...(inputType === undefined ? {} : { inputType }),
    ...(outputType === undefined ? {} : { outputType }),
    ...(taskId === undefined ? {} : { taskId }),
    ...(attemptId === undefined ? {} : { attemptId }),
  }
}

export function parseUpgradeBody(body: unknown): ParsedExtensionUpgrade {
  if (!isRecord(body)) invalid()
  ensureOnlyKeys(body, UPGRADE_KEYS)
  ensureRequiredKeys(body, UPGRADE_KEYS)
  const lock = parseTarget(body.lock)
  const targetVersion = optionalString(body, 'targetVersion')
  if (targetVersion === undefined) invalid()
  return { lock, targetVersion }
}
