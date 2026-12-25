import type { JsonRecord } from './identity-client.ts'
import {
  MODEL_SENSITIVE_KEY,
  type ModelAdminProfile,
  type ModelAuthorization,
  type ModelCapability,
  type ModelConfig,
  type ModelCredential,
  type ModelInvocation,
  type ModelParameterField,
  type ModelParameterType,
  type ModelRateLimit,
  type ModelVersion,
} from './model-settings-types.ts'

const PARAMETER_TYPES: readonly ModelParameterType[] = ['string', 'number', 'integer', 'boolean', 'enum']

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSafeInt(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function sanitizeArray(value: readonly unknown[], depth: number): unknown[] {
  const result: unknown[] = []
  for (const item of value.slice(0, 128)) {
    const clean = safeJson(item, depth + 1)
    if (clean !== undefined) result.push(clean)
  }
  return result
}

function sanitizeRecord(value: JsonRecord, depth: number): JsonRecord {
  const result: JsonRecord = {}
  for (const key of Object.keys(value).slice(0, 64)) {
    if (MODEL_SENSITIVE_KEY.test(key)) continue
    const entry = safeJson(value[key], depth + 1)
    if (entry !== undefined) result[key] = entry
  }
  return result
}

function safeJson(value: unknown, depth = 0): unknown {
  if (depth > 16) return undefined
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) return sanitizeArray(value, depth)
  if (!isRecord(value)) return undefined
  return sanitizeRecord(value, depth)
}

export function safeRecord(value: unknown): Record<string, unknown> | undefined {
  const sanitized = safeJson(value)
  return isRecord(sanitized) ? sanitized : undefined
}

function parseString(value: unknown, max = 200): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 || trimmed.length > max ? undefined : trimmed
}

function parseNullableString(value: unknown, max = 200): string | null | undefined {
  if (value === null || value === undefined) return null
  return parseString(value, max)
}

function parseStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: string[] = []
  for (const item of value) {
    const text = parseString(item, 128)
    if (!text) return undefined
    items.push(text)
  }
  return items
}

function parseRateLimit(value: unknown): ModelRateLimit | null | undefined {
  if (value === null || value === undefined) return null
  if (!isRecord(value)) return undefined
  if (!isSafeInt(value.maxRequests, 1) || !isSafeInt(value.windowMs, 1000)) return undefined
  return { maxRequests: value.maxRequests, windowMs: value.windowMs }
}

function parseNumericBounds(value: JsonRecord): Partial<ModelParameterField> {
  const bounds: Partial<ModelParameterField> = {}
  const keys = ['min', 'max', 'minLength', 'maxLength'] as const
  for (const key of keys) {
    const raw = value[key]
    if (Object.hasOwn(value, key) && typeof raw === 'number' && Number.isFinite(raw)) {
      bounds[key] = raw
    }
  }
  return bounds
}

function parseParameterField(value: unknown): ModelParameterField | undefined {
  if (!isRecord(value) || !PARAMETER_TYPES.includes(value.type as ModelParameterType)) {
    return undefined
  }
  if (typeof value.required !== 'boolean') return undefined
  const type = value.type as ModelParameterType
  const field: ModelParameterField = {
    type,
    required: value.required,
    ...parseNumericBounds(value),
  }
  if (Object.hasOwn(value, 'default')) field.default = safeJson(value.default)
  if (type === 'enum') {
    if (!Array.isArray(value.enum) || value.enum.some((item) => typeof item !== 'string')) {
      return undefined
    }
    field.enum = value.enum as string[]
  }
  return field
}

const TOKEN_COUNT_PARAMETER =
  /^(?:(?:max|min|total|prompt|completion|input|output)_?)?tokens?(?:[_-]?(?:max|min|limit|count))?$/iu

function isSensitiveParameterName(name: string): boolean {
  return MODEL_SENSITIVE_KEY.test(name) && !TOKEN_COUNT_PARAMETER.test(name)
}

function parseConfigParameters(value: unknown): Record<string, ModelParameterField> | undefined {
  if (!isRecord(value)) return undefined
  const parameters: Record<string, ModelParameterField> = {}
  for (const name of Object.keys(value)) {
    if (isSensitiveParameterName(name)) return undefined
    const field = parseParameterField(value[name])
    if (!field) return undefined
    parameters[name] = field
  }
  return parameters
}

export function parseModelConfig(value: unknown): ModelConfig | undefined {
  if (!isRecord(value)) return undefined
  const provider = parseString(value.provider, 64)
  const modelId = parseString(value.modelId, 128)
  const credentialAlias = parseString(value.credentialAlias, 128)
  const capabilities = parseStringList(value.capabilities)
  const rateLimit = parseRateLimit(value.rateLimit)
  const providerOptions = safeRecord(value.providerOptions ?? {})
  const parameters = parseConfigParameters(value.parameters)
  if (!provider || !modelId || !credentialAlias || !capabilities) return undefined
  if (rateLimit === undefined || !providerOptions || !parameters) return undefined
  return { provider, modelId, credentialAlias, capabilities, parameters, rateLimit, providerOptions }
}

function parseAuthorization(value: unknown): ModelAuthorization | undefined {
  if (!isRecord(value)) return undefined
  const state = value.state === 'active' || value.state === 'revoked' ? value.state : undefined
  if (!state || typeof value.authorized !== 'boolean') return undefined
  const expiresAt = parseNullableString(value.expiresAt, 64)
  if (expiresAt === undefined) return undefined
  return { state, authorized: value.authorized, expiresAt }
}

function parsePositiveInt(value: unknown): number | undefined {
  return isSafeInt(value, 1) ? value : undefined
}

function parseProfileMeta(
  value: JsonRecord,
):
  | Pick<ModelAdminProfile, 'draftUpdatedBy' | 'draftUpdatedAt' | 'createdBy' | 'createdAt' | 'updatedAt'>
  | undefined {
  const draftUpdatedBy = parseString(value.draftUpdatedBy, 128)
  const draftUpdatedAt = parseString(value.draftUpdatedAt, 64)
  const createdBy = parseString(value.createdBy, 128)
  const createdAt = parseString(value.createdAt, 64)
  const updatedAt = parseString(value.updatedAt, 64)
  if (!draftUpdatedBy || !draftUpdatedAt || !createdBy || !createdAt || !updatedAt) {
    return undefined
  }
  return { draftUpdatedBy, draftUpdatedAt, createdBy, createdAt, updatedAt }
}

function parseProfileCore(
  value: JsonRecord,
): Pick<ModelAdminProfile, 'profileKey' | 'purpose' | 'displayName' | 'draft'> | undefined {
  const profileKey = parseString(value.profileKey, 128)
  const purpose = parseString(value.purpose, 64)
  const displayName = parseString(value.displayName, 100)
  const draft = parseModelConfig(value.draft)
  if (!profileKey || !purpose || !displayName || !draft) return undefined
  return { profileKey, purpose, displayName, draft }
}

function parseProfileState(
  value: JsonRecord,
): Pick<ModelAdminProfile, 'publishedVersion' | 'enabled' | 'authorization'> | undefined {
  const publishedVersion = value.publishedVersion === null ? null : parsePositiveInt(value.publishedVersion)
  const authorization = parseAuthorization(value.authorization)
  if (publishedVersion === undefined || typeof value.enabled !== 'boolean' || !authorization) {
    return undefined
  }
  return { publishedVersion, enabled: value.enabled, authorization }
}

export function parseAdminProfile(value: unknown): ModelAdminProfile | undefined {
  if (!isRecord(value)) return undefined
  const core = parseProfileCore(value)
  const state = parseProfileState(value)
  const meta = parseProfileMeta(value)
  if (!core || !state || !meta) return undefined
  return { ...core, ...state, ...meta }
}

function parseVersionMeta(value: JsonRecord):
  | (Pick<ModelVersion, 'purpose' | 'displayName' | 'changeSummary' | 'actorId' | 'createdAt'> & {
      config: ModelConfig
    })
  | undefined {
  const purpose = parseString(value.purpose, 64)
  const displayName = parseString(value.displayName, 100)
  const config = parseModelConfig(value.config)
  const changeSummary = parseNullableString(value.changeSummary, 500)
  const actorId = parseString(value.actorId, 128)
  const createdAt = parseString(value.createdAt, 64)
  if (!purpose || !displayName || !config || changeSummary === undefined) return undefined
  if (!actorId || !createdAt) return undefined
  return { purpose, displayName, config, changeSummary, actorId, createdAt }
}

export function parseModelVersion(value: unknown): ModelVersion | undefined {
  if (!isRecord(value)) return undefined
  const version = parsePositiveInt(value.version)
  const action = value.action === 'publish' || value.action === 'rollback' ? value.action : undefined
  const sourceVersion = value.sourceVersion === null ? null : parsePositiveInt(value.sourceVersion)
  const meta = parseVersionMeta(value)
  if (!version || !action || sourceVersion === undefined || !meta) return undefined
  return { version, action, sourceVersion, ...meta }
}

function parseCredentialAudit(
  value: JsonRecord,
): Pick<ModelCredential, 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'> | undefined {
  const createdBy = parseString(value.createdBy, 128)
  const updatedBy = parseString(value.updatedBy, 128)
  const createdAt = parseString(value.createdAt, 64)
  const updatedAt = parseString(value.updatedAt, 64)
  if (!createdBy || !updatedBy || !createdAt || !updatedAt) return undefined
  return { createdBy, updatedBy, createdAt, updatedAt }
}

export function parseModelCredential(value: unknown): ModelCredential | undefined {
  if (!isRecord(value)) return undefined
  const alias = parseString(value.alias, 128)
  const provider = parseString(value.provider, 64)
  const mode = parseString(value.mode, 32)
  const status = parseString(value.status, 32)
  const keyId = parseNullableString(value.keyId, 128)
  const fingerprint = parseString(value.fingerprint, 128)
  const audit = parseCredentialAudit(value)
  if (!alias || !provider || !mode || !status || keyId === undefined || !fingerprint) {
    return undefined
  }
  if (!audit) return undefined
  return { alias, provider, mode, status, keyId, fingerprint, ...audit }
}

function parseCapabilityCore(
  value: JsonRecord,
):
  | Pick<
      ModelCapability,
      'profileKey' | 'purpose' | 'displayName' | 'provider' | 'modelId' | 'capabilities' | 'configVersion'
    >
  | undefined {
  const profileKey = parseString(value.profileKey, 128)
  const purpose = parseString(value.purpose, 64)
  const displayName = parseString(value.displayName, 100)
  const provider = parseString(value.provider, 64)
  const modelId = parseString(value.modelId, 128)
  const capabilities = parseStringList(value.capabilities)
  const configVersion = parsePositiveInt(value.configVersion)
  if (!profileKey || !purpose || !displayName || !provider || !modelId || !capabilities) {
    return undefined
  }
  if (!configVersion) return undefined
  return { profileKey, purpose, displayName, provider, modelId, capabilities, configVersion }
}

export function parseModelCapability(value: unknown): ModelCapability | undefined {
  if (!isRecord(value)) return undefined
  const core = parseCapabilityCore(value)
  const parameters = parseConfigParameters(value.parameters)
  const rateLimit = parseRateLimit(value.rateLimit)
  const authorization = parseAuthorization(value.authorization)
  const unavailableReason = parseNullableString(value.unavailableReason, 64)
  if (!core || !parameters || rateLimit === undefined || !authorization) return undefined
  if (typeof value.available !== 'boolean' || unavailableReason === undefined) return undefined
  return {
    ...core,
    parameters,
    rateLimit,
    available: value.available,
    unavailableReason,
    authorization,
  }
}

function parseUsage(value: unknown): ModelInvocation['usage'] | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const keys = ['inputTokens', 'outputTokens', 'totalTokens', 'providerFeeMicros'] as const
  for (const key of keys) {
    if (!isSafeInt(value[key], 0)) return undefined
  }
  return {
    inputTokens: value.inputTokens as number,
    outputTokens: value.outputTokens as number,
    totalTokens: value.totalTokens as number,
    providerFeeMicros: value.providerFeeMicros as number,
  }
}

function parseInvocationError(value: unknown): ModelInvocation['error'] | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const code = parseString(value.code, 64)
  if (!code || typeof value.retryable !== 'boolean') return undefined
  return { code, retryable: value.retryable }
}

function parseInvocationCore(
  value: JsonRecord,
):
  | Pick<
      ModelInvocation,
      | 'invocationId'
      | 'status'
      | 'purpose'
      | 'profileKey'
      | 'configVersion'
      | 'provider'
      | 'modelId'
      | 'credentialAlias'
      | 'inputDigest'
    >
  | undefined {
  const invocationId = parseString(value.invocationId, 128)
  const status = parseString(value.status, 32)
  const purpose = parseString(value.purpose, 64)
  const profileKey = parseString(value.profileKey, 128)
  const configVersion = parsePositiveInt(value.configVersion)
  const provider = parseString(value.provider, 64)
  const modelId = parseString(value.modelId, 128)
  const credentialAlias = parseString(value.credentialAlias, 128)
  const inputDigest = parseString(value.inputDigest, 128)
  if (!invocationId || !status || !purpose || !profileKey || !configVersion) return undefined
  if (!provider || !modelId || !credentialAlias || !inputDigest) return undefined
  return {
    invocationId,
    status,
    purpose,
    profileKey,
    configVersion,
    provider,
    modelId,
    credentialAlias,
    inputDigest,
  }
}

function parseInvocationTail(
  value: JsonRecord,
):
  | (Pick<
      ModelInvocation,
      | 'parameters'
      | 'providerRequestId'
      | 'cancelRequested'
      | 'error'
      | 'usage'
      | 'createdAt'
      | 'updatedAt'
      | 'completedAt'
    > & { output: unknown })
  | undefined {
  const providerRequestId = parseNullableString(value.providerRequestId, 128)
  const parameters = safeRecord(value.parameters)
  const usage = parseUsage(value.usage)
  const error = parseInvocationError(value.error)
  const createdAt = parseString(value.createdAt, 64)
  const updatedAt = parseString(value.updatedAt, 64)
  const completedAt = parseNullableString(value.completedAt, 64)
  if (providerRequestId === undefined || !parameters || typeof value.cancelRequested !== 'boolean') {
    return undefined
  }
  if (usage === undefined || error === undefined || !createdAt || !updatedAt) return undefined
  if (completedAt === undefined) return undefined
  return {
    parameters,
    providerRequestId,
    cancelRequested: value.cancelRequested,
    output: safeJson(value.output),
    error,
    usage,
    createdAt,
    updatedAt,
    completedAt,
  }
}

export function parseModelInvocation(value: unknown): ModelInvocation | undefined {
  if (!isRecord(value)) return undefined
  const core = parseInvocationCore(value)
  const tail = parseInvocationTail(value)
  if (!core || !tail) return undefined
  return { ...core, ...tail }
}
