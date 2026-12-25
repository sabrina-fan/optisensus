import {
  MP005_PATTERNS,
  hasExactKeys,
  isJsonValue,
  isRecord,
  matchesPattern,
} from './mp-005-contract-base.ts'
import {
  isIntInRange,
  parseGenerationConfigInput,
  type ModelGenerationConfigInput,
} from './mp-005-admin-generation.ts'

export type {
  ModelGenerationConfigInput,
  ModelGenerationKind,
  ModelGenerationRole,
  ModelGenerationWorkflowConfigInput,
} from './mp-005-admin-generation.ts'

type ModelParameterFieldType = 'string' | 'number' | 'integer' | 'boolean' | 'enum'

type ModelParameterFieldInput = {
  readonly type: ModelParameterFieldType
  readonly required: boolean
  readonly default?: unknown
  readonly min?: number
  readonly max?: number
  readonly minLength?: number
  readonly maxLength?: number
  readonly enum?: readonly string[]
}

type ModelRateLimitInput = { readonly maxRequests: number; readonly windowMs: number }

export type ModelProfileConfigInput = {
  readonly provider: string
  readonly modelId: string
  readonly credentialAlias: string
  readonly capabilities: readonly string[]
  readonly parameters: Readonly<Record<string, ModelParameterFieldInput>>
  readonly rateLimit: ModelRateLimitInput | null
  readonly providerOptions: Record<string, unknown>
  readonly generation?: ModelGenerationConfigInput
}

export type ModelProfileCreateInput = {
  readonly profileKey: string
  readonly purpose: string
  readonly displayName?: string
  readonly config: ModelProfileConfigInput
}

export type ModelProfileUpdateInput = { readonly config: ModelProfileConfigInput }
export type ModelPublishInput = { readonly changeSummary: string | null }
export type ModelRollbackInput = { readonly targetVersion: number; readonly changeSummary: string | null }
export type ModelAuthorizationInput = {
  readonly state: 'active' | 'revoked'
  readonly expiresAt: string | null
}

const CONFIG_KEYS = ['provider', 'modelId', 'credentialAlias', 'capabilities', 'parameters']

const CONFIG_ALLOWED = new Set([...CONFIG_KEYS, 'rateLimit', 'providerOptions', 'generation'])

const FIELD_ALLOWED = new Set(['type', 'required', 'default', 'min', 'max', 'minLength', 'maxLength', 'enum'])
const FIELD_TYPE_KEYS: Readonly<Record<ModelParameterFieldType, readonly string[]>> = {
  string: ['minLength', 'maxLength'],
  number: ['min', 'max'],
  integer: ['min', 'max'],
  boolean: [],
  enum: ['enum'],
}
const SENSITIVE_KEY =
  /(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|credential|authorization|cookie|signature)/iu
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u

function isFieldType(value: unknown): value is ModelParameterFieldType {
  return (
    value === 'string' || value === 'number' || value === 'integer' || value === 'boolean' || value === 'enum'
  )
}

function parseEnumValues(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 64) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0 || item.length > 128 || seen.has(item)) return undefined
    seen.add(item)
  }
  return value as string[]
}

function matchesStringField(field: ModelParameterFieldInput, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function matchesNumberField(field: ModelParameterFieldInput, value: unknown): boolean {
  if (typeof value !== 'number') return false
  const integer = field.type === 'integer'
  if (integer ? !Number.isSafeInteger(value) : !Number.isFinite(value)) return false
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function matchesField(field: ModelParameterFieldInput, value: unknown): boolean {
  if (field.type === 'string') return matchesStringField(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return matchesNumberField(field, value)
}

function isOptionalNonNegativeInt(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

function parseLengthBounds(value: Record<string, unknown>): Partial<ModelParameterFieldInput> | undefined {
  const { minLength, maxLength } = value
  if (!isOptionalNonNegativeInt(minLength) || !isOptionalNonNegativeInt(maxLength)) return undefined
  if (typeof minLength === 'number' && typeof maxLength === 'number' && minLength > maxLength) {
    return undefined
  }
  return {
    ...(typeof minLength === 'number' ? { minLength } : {}),
    ...(typeof maxLength === 'number' ? { maxLength } : {}),
  }
}

function isValidNumberBound(value: unknown, integer: boolean): boolean {
  if (value === undefined) return true
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  return !integer || Number.isSafeInteger(value)
}

function parseNumberBounds(
  value: Record<string, unknown>,
  integer: boolean,
): Partial<ModelParameterFieldInput> | undefined {
  const { min, max } = value
  if (!isValidNumberBound(min, integer) || !isValidNumberBound(max, integer)) return undefined
  if (typeof min === 'number' && typeof max === 'number' && min > max) return undefined
  return {
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof max === 'number' ? { max } : {}),
  }
}

function parseBounds(
  value: Record<string, unknown>,
  type: ModelParameterFieldType,
): Partial<ModelParameterFieldInput> | undefined {
  if (type === 'string') return parseLengthBounds(value)
  if (type === 'number' || type === 'integer') return parseNumberBounds(value, type === 'integer')
  return {}
}

function parseFieldType(value: unknown): ModelParameterFieldType | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => !FIELD_ALLOWED.has(key))) return undefined
  const type = value.type
  if (!isFieldType(type)) return undefined
  if (value.required !== undefined && typeof value.required !== 'boolean') return undefined
  const foreignKey = ['min', 'max', 'minLength', 'maxLength', 'enum'].some(
    (key) => Object.hasOwn(value, key) && !FIELD_TYPE_KEYS[type].includes(key),
  )
  return foreignKey ? undefined : type
}

function parseParameterFieldInput(value: unknown): ModelParameterFieldInput | undefined {
  const type = parseFieldType(value)
  if (type === undefined) return undefined
  const record = value as Record<string, unknown>
  const bounds = parseBounds(record, type)
  if (bounds === undefined) return undefined
  let enumValues: string[] | undefined
  if (type === 'enum') {
    enumValues = Object.hasOwn(record, 'enum') ? parseEnumValues(record.enum) : undefined
    if (enumValues === undefined) return undefined
  }
  const base: ModelParameterFieldInput = {
    type,
    required: record.required === true,
    ...bounds,
    ...(enumValues === undefined ? {} : { enum: enumValues }),
  }
  if (!Object.hasOwn(record, 'default')) return base
  if (!matchesField(base, record.default)) return undefined
  return { ...base, default: record.default }
}

function parseParameterInputs(value: unknown): Record<string, ModelParameterFieldInput> | undefined {
  if (!isRecord(value) || Object.keys(value).length > 32) return undefined
  const parameters: Record<string, ModelParameterFieldInput> = {}
  for (const name of Object.keys(value)) {
    if (!MP005_PATTERNS.parameterName.test(name)) return undefined
    const field = parseParameterFieldInput(value[name])
    if (field === undefined) return undefined
    parameters[name] = field
  }
  return parameters
}

function parseCapabilityInputs(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (!matchesPattern(item, MP005_PATTERNS.capability) || seen.has(item)) return undefined
    seen.add(item)
  }
  return value as string[]
}

function parseRateLimitInput(value: unknown): ModelRateLimitInput | null | undefined {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || !hasExactKeys(value, ['maxRequests', 'windowMs'])) return undefined
  const { maxRequests, windowMs } = value
  if (!isIntInRange(maxRequests, 1, 100_000)) return undefined
  if (!isIntInRange(windowMs, 1000, 3_600_000)) return undefined
  return { maxRequests, windowMs }
}

function hasSensitiveKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => hasSensitiveKey(item))
  if (!isRecord(value)) return false
  return Object.entries(value).some(([key, entry]) => SENSITIVE_KEY.test(key) || hasSensitiveKey(entry))
}

function parseProviderOptionsInput(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return {}
  if (!isRecord(value) || !isJsonValue(value) || Object.keys(value).length > 64) return undefined
  return hasSensitiveKey(value) ? undefined : value
}

function parseConfigRefs(value: Record<string, unknown>):
  | {
      provider: string
      modelId: string
      credentialAlias: string
    }
  | undefined {
  const { provider, modelId, credentialAlias } = value
  if (!matchesPattern(provider, MP005_PATTERNS.provider)) return undefined
  if (!matchesPattern(modelId, MP005_PATTERNS.modelId)) return undefined
  if (!matchesPattern(credentialAlias, MP005_PATTERNS.profileKey)) return undefined
  return { provider, modelId, credentialAlias }
}

type ProfileConfigCore = Pick<
  ModelProfileConfigInput,
  'capabilities' | 'parameters' | 'rateLimit' | 'providerOptions'
>

function parseConfigCore(value: Record<string, unknown>): ProfileConfigCore | undefined {
  const capabilities = parseCapabilityInputs(value.capabilities)
  const parameters = parseParameterInputs(value.parameters)
  if (capabilities === undefined || parameters === undefined) return undefined
  const rateLimit = parseRateLimitInput(value.rateLimit)
  const providerOptions = parseProviderOptionsInput(value.providerOptions)
  if (rateLimit === undefined || providerOptions === undefined) return undefined
  return { capabilities, parameters, rateLimit, providerOptions }
}

function parseOptionalGeneration(
  value: Record<string, unknown>,
): ModelGenerationConfigInput | null | undefined {
  if (value.generation === undefined) return null
  return parseGenerationConfigInput(value.generation)
}

export function parseProfileConfigInput(value: unknown): ModelProfileConfigInput | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => !CONFIG_ALLOWED.has(key))) return undefined
  if (CONFIG_KEYS.some((key) => !Object.hasOwn(value, key))) return undefined
  const refs = parseConfigRefs(value)
  if (refs === undefined) return undefined
  const core = parseConfigCore(value)
  if (core === undefined) return undefined
  const generation = parseOptionalGeneration(value)
  if (generation === undefined) return undefined
  return {
    ...refs,
    ...core,
    ...(generation === null ? {} : { generation }),
  }
}

function parseDisplayNameInput(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > 100 || hasControlCharacter(trimmed)) return undefined
  return trimmed
}

function parseChangeSummaryValue(record: Record<string, unknown>): string | null | undefined {
  if (!Object.hasOwn(record, 'changeSummary')) return null
  const raw = record.changeSummary
  if (raw === null) return null
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed.length > 500 || hasControlCharacter(trimmed)) return undefined
  return trimmed.length === 0 ? null : trimmed
}

export function parseProfileCreateBody(body: unknown): ModelProfileCreateInput | undefined {
  if (!isRecord(body)) return undefined
  const allowed = new Set(['profileKey', 'purpose', 'displayName', 'config'])
  if (Object.keys(body).some((key) => !allowed.has(key))) return undefined
  if (!['profileKey', 'purpose', 'config'].every((key) => Object.hasOwn(body, key))) return undefined
  if (!matchesPattern(body.profileKey, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(body.purpose, MP005_PATTERNS.purpose)) return undefined
  const config = parseProfileConfigInput(body.config)
  if (!config) return undefined
  if (!Object.hasOwn(body, 'displayName'))
    return { profileKey: body.profileKey, purpose: body.purpose, config }
  const displayName = parseDisplayNameInput(body.displayName)
  return displayName === undefined
    ? undefined
    : { profileKey: body.profileKey, purpose: body.purpose, displayName, config }
}

export function parseProfileUpdateBody(body: unknown): ModelProfileUpdateInput | undefined {
  if (!isRecord(body) || !hasExactKeys(body, ['config'])) return undefined
  const config = parseProfileConfigInput(body.config)
  return config === undefined ? undefined : { config }
}

export function parsePublishBody(body: unknown): ModelPublishInput | undefined {
  if (body === undefined) return { changeSummary: null }
  if (!isRecord(body) || Object.keys(body).some((key) => key !== 'changeSummary')) return undefined
  const changeSummary = parseChangeSummaryValue(body)
  return changeSummary === undefined ? undefined : { changeSummary }
}

export function parseRollbackBody(body: unknown): ModelRollbackInput | undefined {
  if (!isRecord(body)) return undefined
  if (Object.keys(body).some((key) => key !== 'targetVersion' && key !== 'changeSummary')) return undefined
  if (!Object.hasOwn(body, 'targetVersion')) return undefined
  const targetVersion = body.targetVersion
  if (typeof targetVersion !== 'number' || !Number.isSafeInteger(targetVersion) || targetVersion < 1) {
    return undefined
  }
  const changeSummary = parseChangeSummaryValue(body)
  return changeSummary === undefined ? undefined : { targetVersion, changeSummary }
}

function parseExpiresAt(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string' || !ISO_DATE_TIME.test(value)) return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

export function parseAuthorizationBody(body: unknown): ModelAuthorizationInput | undefined {
  if (!isRecord(body)) return undefined
  if (Object.keys(body).some((key) => key !== 'state' && key !== 'expiresAt')) return undefined
  const { state } = body
  if (state !== 'active' && state !== 'revoked') return undefined
  const expiresAt = parseExpiresAt(body.expiresAt)
  if (expiresAt === undefined) return undefined
  if (state === 'revoked' && expiresAt !== null) return undefined
  return { state, expiresAt }
}

export function isSensitiveConfigKey(key: string): boolean {
  return SENSITIVE_KEY.test(key)
}

export function parseProfileKeyParam(value: unknown): string | undefined {
  return matchesPattern(value, MP005_PATTERNS.profileKey) ? value : undefined
}

export type ModelCredentialCreateInput = {
  readonly alias: string
  readonly provider: string
  readonly mode: 'encrypted' | 'mock'
  readonly secret?: string
}

export type ModelCredentialRotateInput = {
  readonly mode: 'encrypted' | 'mock'
  readonly secret?: string
}

function parseCredentialSecret(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length < 8 || value.length > 4096 || hasControlCharacter(value)) {
    return undefined
  }
  return value
}

function parseCredentialModeAndSecret(
  record: Record<string, unknown>,
): ModelCredentialRotateInput | undefined {
  const mode = record.mode
  if (mode === 'mock') {
    return Object.hasOwn(record, 'secret') ? undefined : { mode: 'mock' }
  }
  if (mode !== 'encrypted') return undefined
  const secret = parseCredentialSecret(record.secret)
  return secret === undefined ? undefined : { mode: 'encrypted', secret }
}

export function parseAliasParam(value: unknown): string | undefined {
  return matchesPattern(value, MP005_PATTERNS.profileKey) ? value : undefined
}

export function parseCredentialCreateBody(body: unknown): ModelCredentialCreateInput | undefined {
  if (!isRecord(body)) return undefined
  const allowed = new Set(['alias', 'provider', 'mode', 'secret'])
  if (Object.keys(body).some((key) => !allowed.has(key))) return undefined
  if (!['alias', 'provider', 'mode'].every((key) => Object.hasOwn(body, key))) return undefined
  if (!matchesPattern(body.alias, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(body.provider, MP005_PATTERNS.provider)) return undefined
  const material = parseCredentialModeAndSecret(body)
  return material === undefined ? undefined : { alias: body.alias, provider: body.provider, ...material }
}

export function parseCredentialRotateBody(body: unknown): ModelCredentialRotateInput | undefined {
  if (!isRecord(body)) return undefined
  const allowed = new Set(['mode', 'secret'])
  if (Object.keys(body).some((key) => !allowed.has(key))) return undefined
  if (!Object.hasOwn(body, 'mode')) return undefined
  return parseCredentialModeAndSecret(body)
}
