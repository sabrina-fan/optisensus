import { legacyFields, validPromotionReceipt } from './mp-005-video-controls.ts'
import { validTextDetails, type TextDetails } from './mp-005-text-usage.ts'
import { parseCredits, type CreditObservation } from './jimeng-credits.ts'
import { chatFields, type ChatModes } from './mp-005-chat.ts'
import { formatCny, type Cny } from './cny.ts'
import { legacyMicros } from './budget-cny.ts'
import { parseGenerationConfigView, type ModelGenerationConfigView } from './mp-005-generation-view.ts'
import { MP005_CONTRACT, MP005_LEGACY, MP005_PATTERNS, isJsonValue, isRecord } from './mp-005-contract.js'

export type ModelAuthorizationView = {
  state: 'active' | 'revoked'
  authorized: boolean
  expiresAt: string | null
}

export type ModelRateLimitView = { maxRequests: number; windowMs: number }

export type ModelParameterFieldView = {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum'
  required: boolean
  default?: unknown
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  enum?: string[]
}

export type ModelCapabilityView = {
  readonly chatModes?: ChatModes
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  capabilities: string[]
  configVersion: number
  generation?: ModelGenerationConfigView
  parameters: Record<string, ModelParameterFieldView>
  rateLimit: ModelRateLimitView | null
  available: boolean
  unavailableReason:
    | 'MODEL_PROFILE_DISABLED'
    | 'MODEL_AUTHORIZATION_REVOKED'
    | 'MODEL_AUTHORIZATION_EXPIRED'
    | null
  authorization: ModelAuthorizationView
}

type ModelInvocationStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'unknown'
  | 'interrupted'

type ModelStreamState = { complete: boolean; chunkCount: number }

type ModelInvocationErrorView = { code: string; retryable: boolean; reason?: string }

export type ModelUsageView = CreditObservation & {
  textDetails?: TextDetails
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  audioMs?: number
  providerFeeMicros?: number
  providerFeeCny?: Cny | null
}

export type ModelInvocationView = {
  invocationId: string
  usageId: string | null
  status: ModelInvocationStatus
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  credentialAlias: string
  parameters: Record<string, unknown>
  inputDigest: string
  providerRequestId: string | null
  cancelRequested: boolean
  output: unknown
  error: ModelInvocationErrorView | null
  usage: ModelUsageView | null
  stream: ModelStreamState | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type ModelInvocationSubmitResult = {
  replayed: boolean
  invocation: ModelInvocationView
}

const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u
const fieldBoundKeys = ['min', 'max', 'minLength', 'maxLength'] as const

export function defined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((item) => item !== undefined)
}

export function parsePattern(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

export function parseString(value: unknown, min: number, max: number): string | undefined {
  return typeof value === 'string' && value.length >= min && value.length <= max ? value : undefined
}

function parseBoundedInt(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined
}

export function parsePositiveInt(value: unknown): number | undefined {
  return parseBoundedInt(value, 1, Number.MAX_SAFE_INTEGER)
}

function parseNonNegativeInt(value: unknown): number | undefined {
  return parseBoundedInt(value, 0, Number.MAX_SAFE_INTEGER)
}

export function parseDate(value: unknown): string | undefined {
  return typeof value === 'string' && dateTimePattern.test(value) && !Number.isNaN(Date.parse(value))
    ? value
    : undefined
}

export function parseNullable<T>(
  value: unknown,
  parse: (raw: unknown) => T | undefined,
): T | null | undefined {
  return value === null ? null : parse(value)
}

export function parseBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function parseJsonField(value: unknown): unknown {
  return isJsonValue(value) ? value : undefined
}

function parseJsonRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) && isJsonValue(value) ? value : undefined
}

function parseFieldType(value: unknown): ModelParameterFieldView['type'] | undefined {
  const types: readonly ModelParameterFieldView['type'][] = ['string', 'number', 'integer', 'boolean', 'enum']
  return types.find((type) => type === value)
}

function parseEnumValues(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 64) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0 || item.length > 128 || seen.has(item)) {
      return undefined
    }
    seen.add(item)
  }
  return value as string[]
}

function assignBound(
  field: ModelParameterFieldView,
  source: Record<string, unknown>,
  key: (typeof fieldBoundKeys)[number],
): boolean {
  if (!Object.hasOwn(source, key)) return true
  const raw = source[key]
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return false
  if ((key === 'minLength' || key === 'maxLength') && (!Number.isSafeInteger(raw) || raw < 0)) {
    return false
  }
  field[key] = raw
  return true
}

function assignParameterExtras(field: ModelParameterFieldView, source: Record<string, unknown>): boolean {
  for (const key of fieldBoundKeys) {
    if (!assignBound(field, source, key)) return false
  }
  if (!Object.hasOwn(source, 'enum')) return true
  const values = parseEnumValues(source.enum)
  if (values === undefined) return false
  field.enum = values
  return true
}

function parseParameterField(value: unknown): ModelParameterFieldView | undefined {
  if (!isRecord(value)) return undefined
  const type = parseFieldType(value.type)
  if (type === undefined) return undefined
  if (value.required !== undefined && typeof value.required !== 'boolean') return undefined
  const field: ModelParameterFieldView = { type, required: value.required === true }
  if (Object.hasOwn(value, 'default')) {
    if (!isJsonValue(value.default)) return undefined
    field.default = value.default
  }
  return assignParameterExtras(field, value) ? field : undefined
}

export function parseParameters(value: unknown): Record<string, ModelParameterFieldView> | undefined {
  if (!isRecord(value)) return undefined
  const names = Object.keys(value)
  if (names.length > 32) return undefined
  const result: Record<string, ModelParameterFieldView> = {}
  for (const name of names) {
    if (!MP005_PATTERNS.parameterName.test(name)) return undefined
    const field = parseParameterField(value[name])
    if (field === undefined) return undefined
    result[name] = field
  }
  return result
}

export function parseCapabilitiesList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) return undefined
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || !MP005_PATTERNS.capability.test(item) || seen.has(item)) {
      return undefined
    }
    seen.add(item)
  }
  return value as string[]
}

export function parseRateLimit(value: unknown): ModelRateLimitView | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const fields = {
    maxRequests: parseBoundedInt(value.maxRequests, 1, 100_000),
    windowMs: parseBoundedInt(value.windowMs, 1000, 3_600_000),
  }
  return defined(fields) ? fields : undefined
}

function parseAuthState(value: unknown): ModelAuthorizationView['state'] | undefined {
  return value === 'active' || value === 'revoked' ? value : undefined
}

export function parseAuthorization(value: unknown): ModelAuthorizationView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    state: parseAuthState(value.state),
    authorized: parseBoolean(value.authorized),
    expiresAt: parseNullable(value.expiresAt, parseDate),
  }
  return defined(fields) ? fields : undefined
}

function parseUnavailableReason(value: unknown): ModelCapabilityView['unavailableReason'] | undefined {
  if (value === null) return null
  const reasons: readonly NonNullable<ModelCapabilityView['unavailableReason']>[] = [
    'MODEL_PROFILE_DISABLED',
    'MODEL_AUTHORIZATION_REVOKED',
    'MODEL_AUTHORIZATION_EXPIRED',
  ]
  return reasons.find((reason) => reason === value)
}

export function parseProfileFeatures(
  value: Record<string, unknown>,
): Pick<ModelCapabilityView, 'chatModes' | 'generation'> | undefined {
  const chat = chatFields(value)
  if (!chat || value.generation === undefined) return chat
  const generation = parseGenerationConfigView(value.generation, value.provider)
  return generation && { generation }
}

function parseCapability(value: unknown): ModelCapabilityView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    profileKey: parsePattern(value.profileKey, MP005_PATTERNS.profileKey),
    purpose: parsePattern(value.purpose, MP005_PATTERNS.purpose),
    displayName: parseString(value.displayName, 1, 100),
    provider: parsePattern(value.provider, MP005_PATTERNS.provider),
    modelId: parsePattern(value.modelId, MP005_PATTERNS.modelId),
    capabilities: parseCapabilitiesList(value.capabilities),
    configVersion: parsePositiveInt(value.configVersion),
    parameters: parseParameters(value.parameters),
    rateLimit: parseRateLimit(value.rateLimit),
    available: parseBoolean(value.available),
    unavailableReason: parseUnavailableReason(value.unavailableReason),
    authorization: parseAuthorization(value.authorization),
  }
  if (!defined(fields)) return undefined
  const features = parseProfileFeatures(value)
  return features && { ...fields, ...features }
}

function parseInvocationStatus(value: unknown): ModelInvocationStatus | undefined {
  const statuses: readonly ModelInvocationStatus[] = [
    'pending',
    'running',
    'succeeded',
    'failed',
    'cancelled',
    'unknown',
    'interrupted',
  ]
  return statuses.find((status) => status === value)
}

function parseStreamState(value: unknown): ModelStreamState | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const complete = parseBoolean(value.complete)
  const chunkCount = parseNonNegativeInt(value.chunkCount)
  return complete === undefined || chunkCount === undefined ? undefined : { complete, chunkCount }
}

function parseErrorView(value: unknown): ModelInvocationErrorView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    code: parseString(value.code, 1, 128),
    retryable: parseBoolean(value.retryable),
    ...(value.reason === undefined ? {} : { reason: parseString(value.reason, 0, 160) }),
  }
  return defined(fields) ? fields : undefined
}

const usageKeys = ['inputTokens', 'outputTokens', 'totalTokens', 'audioMs', 'providerFeeMicros'] as const

const allowedUsageKeys = new Set<string>([
  ...usageKeys,
  'textDetails',
  'providerFeeCny',
  'creditCount',
  'creditSource',
  'creditToProviderFeeMicros',
])

function parseUsageView(value: unknown): ModelUsageView | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => !allowedUsageKeys.has(key))) return undefined
  const usage: ModelUsageView | undefined = parseCredits(value)
  if (!usage) return undefined
  for (const key of usageKeys) {
    if (!Object.hasOwn(value, key)) continue
    const parsed = parseNonNegativeInt(value[key])
    if (parsed === undefined) return undefined
    usage[key] = parsed
  }
  if (Object.hasOwn(value, 'textDetails')) {
    if (!validTextDetails(value.textDetails, usage)) return undefined
    usage.textDetails = value.textDetails
  }
  if (!Object.hasOwn(value, 'providerFeeCny')) return usage
  return withProviderFee(usage, value.providerFeeCny)
}

function withProviderFee(usage: ModelUsageView, fee: unknown): ModelUsageView | undefined {
  try {
    const micros = legacyMicros(fee, usage.providerFeeMicros)
    if (micros !== null) usage.providerFeeMicros = micros
    usage.providerFeeCny = micros === null ? null : formatCny(BigInt(micros))
  } catch (error) {
    if (error instanceof RangeError) return undefined
    throw error
  }
  return usage
}

export function parseInvocationView(value: unknown): ModelInvocationView | undefined {
  if (!isRecord(value) || !validPromotionReceipt(value)) return undefined
  const fields = {
    invocationId: parseString(value.invocationId, 1, 128),
    usageId: parseNullable(value.usageId, (raw) => parsePattern(raw, MP005_PATTERNS.usageId)),
    status: parseInvocationStatus(value.status),
    purpose: parsePattern(value.purpose, MP005_PATTERNS.purpose),
    profileKey: parsePattern(value.profileKey, MP005_PATTERNS.profileKey),
    configVersion: parsePositiveInt(value.configVersion),
    provider: parsePattern(value.provider, MP005_PATTERNS.provider),
    modelId: parsePattern(value.modelId, MP005_PATTERNS.modelId),
    credentialAlias: parsePattern(value.credentialAlias, MP005_PATTERNS.profileKey),
    parameters: parseJsonRecord(value.parameters),
    inputDigest: parsePattern(value.inputDigest, MP005_PATTERNS.digest),
    providerRequestId: parseNullable(value.providerRequestId, (raw) => parseString(raw, 1, 128)),
    cancelRequested: parseBoolean(value.cancelRequested),
    output: parseJsonField(value.output),
    error: parseNullable(value.error, parseErrorView),
    usage: parseNullable(value.usage, parseUsageView),
    stream: parseStreamState(value.stream),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
    completedAt: parseNullable(value.completedAt, parseDate),
  }
  return defined(fields) ? fields : undefined
}

export function parseEnvelope(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return
  if (value.contractVersion === MP005_LEGACY.version) {
    if (legacyFields(value)) return
  } else if (value.contractVersion !== MP005_CONTRACT.version) return
  return parseString(value.traceId, 1, 128) === undefined ? undefined : value
}

export function parseCapabilitiesResponse(value: unknown): ModelCapabilityView[] | undefined {
  const envelope = parseEnvelope(value)
  if (envelope === undefined || !Array.isArray(envelope.profiles)) return undefined
  const profiles: ModelCapabilityView[] = []
  for (const item of envelope.profiles) {
    const profile = parseCapability(item)
    if (profile === undefined) return undefined
    profiles.push(profile)
  }
  return profiles
}

export function parseInvocationResponse(value: unknown): ModelInvocationView | undefined {
  const envelope = parseEnvelope(value)
  return envelope === undefined ? undefined : parseInvocationView(envelope.invocation)
}

export function parseInvocationSubmitResponse(
  value: unknown,
  httpStatus: number,
): ModelInvocationSubmitResult | undefined {
  const envelope = parseEnvelope(value)
  if (envelope === undefined || typeof envelope.replayed !== 'boolean') return undefined
  const invocation = parseInvocationView(envelope.invocation)
  if (invocation === undefined) return undefined
  return httpStatus === (envelope.replayed ? 200 : 202)
    ? { replayed: envelope.replayed, invocation }
    : undefined
}

export function invocationMoneyView(invocation: unknown, header: unknown): unknown {
  if (!isRecord(invocation) || !isRecord(invocation.usage)) return invocation
  const { providerFeeCny, ...legacy } = invocation.usage
  const usage = header === 'CNY' ? { ...legacy, providerFeeCny: providerFeeCny ?? null } : legacy
  return { ...invocation, usage }
}
