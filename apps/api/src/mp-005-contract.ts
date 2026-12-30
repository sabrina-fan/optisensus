import { randomUUID } from 'node:crypto'
import { validChatInput, type ModelResponseFormat } from './mp-005-chat.ts'
import {
  MP005_GENERATION_ASPECT_RATIO,
  MP005_GENERATION_ASSET_URI,
  MP005_GENERATION_KINDS,
  MP005_GENERATION_LIMITS,
  MP005_GENERATION_RESOLUTION,
  MP005_GENERATION_ROLES,
  MP005_PATTERNS,
  acceptsWorkspaceInput,
  hasExactKeys,
  isRecord,
  matchesPattern,
} from './mp-005-contract-base.ts'

export {
  MP005_GENERATION_KINDS,
  MP005_GENERATION_LIMITS,
  MP005_GENERATION_ROLES,
  MP005_MEDIA_TYPE,
  MP005_PATTERNS,
  isJsonValue,
  isRecord,
} from './mp-005-contract-base.ts'
export {
  isSensitiveConfigKey,
  parseAliasParam,
  parseAuthorizationBody,
  parseCredentialCreateBody,
  parseCredentialRotateBody,
  parseProfileConfigInput,
  parseProfileCreateBody,
  parseProfileKeyParam,
  parseProfileUpdateBody,
  parsePublishBody,
  parseRollbackBody,
} from './mp-005-admin-contract.ts'
export type {
  ModelAuthorizationInput,
  ModelCredentialCreateInput,
  ModelCredentialRotateInput,
  ModelProfileCreateInput,
  ModelProfileUpdateInput,
  ModelPublishInput,
  ModelRollbackInput,
} from './mp-005-admin-contract.ts'

export const MP005_CONTRACT = {
  version: '0.8.0',
  sha256: 'b90566be3743c58bab2111b3e910cd19733cfb4484849f11126cf84ba386d6c4',
} as const

export const MP005_CATALOG_ACCEPT = 'application/vnd.mp005.chat+json, application/json'

export const MP005_PATHS = {
  capabilities: '/v1/models/capabilities',
  costPrices: '/v1/models/cost/prices',
  costQuote: '/v1/models/cost/quote',
  invocations: '/v1/models/invocations',
  stream: '/v1/models/invocations/stream',
  invocationLookup: '/v1/models/invocations/lookup',
  invocation: (invocationId: string) => `/v1/models/invocations/${encodeURIComponent(invocationId)}`,
  cancel: (invocationId: string) => `/v1/models/invocations/${encodeURIComponent(invocationId)}/cancel`,
  profiles: '/v1/models/profiles',
  profile: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}`,
  profilePublish: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}/publish`,
  profileRollback: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}/rollback`,
  profileEnable: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}/enable`,
  profileDisable: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}/disable`,
  profileAuthorization: (profileKey: string) =>
    `/v1/models/profiles/${encodeURIComponent(profileKey)}/authorization`,
  profileVersions: (profileKey: string) => `/v1/models/profiles/${encodeURIComponent(profileKey)}/versions`,
  credentials: '/v1/models/credentials',
  credentialRotate: (alias: string) => `/v1/models/credentials/${encodeURIComponent(alias)}/rotate`,
  credentialRevoke: (alias: string) => `/v1/models/credentials/${encodeURIComponent(alias)}/revoke`,
} as const

export function platformTraceId(candidate: string | undefined): string {
  return candidate !== undefined && MP005_PATTERNS.traceId.test(candidate) ? candidate : randomUUID()
}

export type ModelInvocationInput = {
  readonly expectedPriceVersion?: string
  readonly expectedModel?: { readonly modelId: string; readonly configVersion: number }
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly input: Record<string, unknown> & { readonly responseFormat?: ModelResponseFormat }
}

export type PinnedModelInput = ModelInvocationInput & Required<Pick<ModelInvocationInput, 'expectedModel'>>

export type ModelOcrSubmission = {
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly assetId: string
  readonly versionId: string
  readonly frameTimeMs: number
  readonly minConfidence: number
}

export type ModelDepthSubmission = {
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly assetId: string
  readonly versionId: string
  readonly frameCount: number
  readonly frameIntervalMs: number
}

export type ModelGenerationKind = 'image' | 'video' | 'workflow'

export type ModelGenerationReferenceRole = (typeof MP005_GENERATION_ROLES)[number]

type ModelGenerationReferenceInput = {
  readonly role: ModelGenerationReferenceRole
  readonly assetId: string
  readonly versionId: string
  readonly realPerson?: boolean
  readonly assetUri?: string
}

export type ModelGenerationWorkflowInput = {
  readonly key: string
  readonly version: string
}

export type ModelGenerationSubmission = Pick<ModelInvocationInput, 'expectedModel'> & {
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly kind: ModelGenerationKind
  readonly references: readonly ModelGenerationReferenceInput[]
  readonly aspectRatio?: string
  readonly resolution?: string
  readonly count?: number
  readonly workflow?: ModelGenerationWorkflowInput
}

export const MP005_DEPTH_LIMITS = {
  maxFrames: 1000,
  maxFrameIntervalMs: 60_000,
  maxDimension: 4096,
  maxPixels: 65_536,
} as const

export type ModelCapabilitiesQuery = { readonly purpose?: string }

export function parseCapabilitiesQuery(query: unknown): ModelCapabilitiesQuery | undefined {
  if (!isRecord(query)) return undefined
  const keys = Object.keys(query)
  if (keys.some((key) => key !== 'purpose')) return undefined
  if (!Object.hasOwn(query, 'purpose')) return {}
  const purpose = query.purpose
  if (typeof purpose !== 'string' || !MP005_PATTERNS.purpose.test(purpose)) return undefined
  return { purpose }
}

const INVOCATION_KEYS = ['purpose', 'profileKey', 'idempotencyKey', 'parameters', 'input'] as const

export function parseExpectedModel(value: unknown) {
  if (!isRecord(value) || !hasExactKeys(value, ['modelId', 'configVersion'])) return undefined
  const { modelId, configVersion } = value
  if (!matchesPattern(modelId, MP005_PATTERNS.modelId)) return undefined
  if (!validBoundedInteger(configVersion, 1, Number.MAX_SAFE_INTEGER)) return undefined
  return { modelId, configVersion }
}

function parseInvocationIdentity(
  body: Record<string, unknown>,
): Omit<ModelInvocationInput, 'input'> | undefined {
  const { purpose, profileKey, idempotencyKey, parameters } = body
  if (purpose === 'speech.enroll' || !matchesPattern(purpose, MP005_PATTERNS.purpose)) return undefined
  if (!matchesPattern(profileKey, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(idempotencyKey, MP005_PATTERNS.profileKey)) return undefined
  if (!isRecord(parameters)) return undefined
  const identity = { purpose, profileKey, idempotencyKey, parameters }
  if (!Object.hasOwn(body, 'expectedModel')) return identity
  const expectedModel = parseExpectedModel(body.expectedModel)
  return expectedModel && { ...identity, expectedModel }
}

function streamFlagOf(input: Record<string, unknown>): boolean | undefined {
  if (!Object.hasOwn(input, 'stream')) return false
  return typeof input.stream === 'boolean' ? input.stream : undefined
}

function parseInvocationWithStream(body: unknown, streaming: boolean): ModelInvocationInput | undefined {
  if (!isRecord(body)) return undefined
  const pinned = !streaming && Object.hasOwn(body, 'expectedModel')
  if (!hasExactKeys(body, pinned ? [...INVOCATION_KEYS, 'expectedModel'] : INVOCATION_KEYS)) return undefined
  const identity = parseInvocationIdentity(body)
  const { input } = body
  if (!identity || !isRecord(input) || !acceptsWorkspaceInput(input) || !validChatInput(input))
    return undefined
  return streamFlagOf(input) === streaming ? { ...identity, input } : undefined
}

export function parseInvocationBody(body: unknown): ModelInvocationInput | undefined {
  return parseInvocationWithStream(body, false)
}

export function parseStreamingInvocationBody(body: unknown): ModelInvocationInput | undefined {
  return parseInvocationWithStream(body, true)
}

const OCR_KEYS = [
  'purpose',
  'profileKey',
  'idempotencyKey',
  'parameters',
  'assetId',
  'versionId',
  'frameTimeMs',
  'minConfidence',
] as const

function validOcrInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 86_400_000
}

type SampleIdentity = Pick<
  ModelOcrSubmission,
  'purpose' | 'profileKey' | 'idempotencyKey' | 'assetId' | 'versionId'
>

function parseSampleIdentity(body: Record<string, unknown>): SampleIdentity | undefined {
  const { purpose, profileKey, idempotencyKey, assetId, versionId } = body
  if (!matchesPattern(purpose, MP005_PATTERNS.purpose)) return undefined
  if (!matchesPattern(profileKey, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(idempotencyKey, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(assetId, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(versionId, MP005_PATTERNS.profileKey)) return undefined
  return { purpose, profileKey, idempotencyKey, assetId, versionId }
}

function validConfidence(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  return value >= 0 && value <= 1
}

export function parseOcrBody(body: unknown): ModelOcrSubmission | undefined {
  if (!isRecord(body) || !hasExactKeys(body, OCR_KEYS)) return undefined
  const identity = parseSampleIdentity(body)
  if (identity === undefined) return undefined
  if (!isRecord(body.parameters) || !validOcrInteger(body.frameTimeMs)) return undefined
  if (!validConfidence(body.minConfidence)) return undefined
  return {
    ...identity,
    parameters: body.parameters,
    frameTimeMs: body.frameTimeMs,
    minConfidence: body.minConfidence,
  }
}

const DEPTH_KEYS = [
  'purpose',
  'profileKey',
  'idempotencyKey',
  'parameters',
  'assetId',
  'versionId',
  'frameCount',
  'frameIntervalMs',
] as const

function validBoundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export function parseDepthBody(body: unknown): ModelDepthSubmission | undefined {
  if (!isRecord(body) || !hasExactKeys(body, DEPTH_KEYS)) return undefined
  const identity = parseSampleIdentity(body)
  if (identity === undefined) return undefined
  if (!isRecord(body.parameters)) return undefined
  const frameCount = body.frameCount
  const frameIntervalMs = body.frameIntervalMs
  if (!validBoundedInteger(frameCount, 1, MP005_DEPTH_LIMITS.maxFrames)) return undefined
  if (!validBoundedInteger(frameIntervalMs, 1, MP005_DEPTH_LIMITS.maxFrameIntervalMs)) return undefined
  return { ...identity, parameters: body.parameters, frameCount, frameIntervalMs }
}

export function parseInvocationId(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_PATTERNS.profileKey.test(value) ? value : undefined
}

export function isEmptyActionBody(body: unknown): boolean {
  return body === undefined || (isRecord(body) && Object.keys(body).length === 0)
}

const GENERATION_REQUIRED = ['purpose', 'profileKey', 'idempotencyKey', 'parameters', 'kind'] as const
const GENERATION_ALLOWED = new Set([
  ...GENERATION_REQUIRED,
  'expectedModel',
  'references',
  'aspectRatio',
  'resolution',
  'count',
  'workflow',
])
const GENERATION_REFERENCE_REQUIRED = ['role', 'assetId', 'versionId'] as const
const GENERATION_REFERENCE_ALLOWED = new Set([...GENERATION_REFERENCE_REQUIRED, 'realPerson', 'assetUri'])

function isGenerationKind(value: unknown): value is ModelGenerationKind {
  return (MP005_GENERATION_KINDS as readonly unknown[]).includes(value)
}

function isGenerationRole(value: unknown): value is ModelGenerationReferenceRole {
  return (MP005_GENERATION_ROLES as readonly unknown[]).includes(value)
}

function parseGenerationReferenceMeta(
  value: Record<string, unknown>,
): Pick<ModelGenerationReferenceInput, 'realPerson' | 'assetUri'> | undefined {
  if (value.realPerson !== undefined && typeof value.realPerson !== 'boolean') return undefined
  if (value.assetUri !== undefined && !matchesPattern(value.assetUri, MP005_GENERATION_ASSET_URI)) {
    return undefined
  }
  return {
    ...(typeof value.realPerson === 'boolean' ? { realPerson: value.realPerson } : {}),
    ...(value.assetUri === undefined ? {} : { assetUri: value.assetUri }),
  }
}

function parseGenerationReference(value: unknown): ModelGenerationReferenceInput | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => !GENERATION_REFERENCE_ALLOWED.has(key)) ||
    GENERATION_REFERENCE_REQUIRED.some((key) => !Object.hasOwn(value, key))
  ) {
    return undefined
  }
  const { role, assetId, versionId } = value
  if (
    !isGenerationRole(role) ||
    !matchesPattern(assetId, MP005_PATTERNS.profileKey) ||
    !matchesPattern(versionId, MP005_PATTERNS.profileKey)
  ) {
    return undefined
  }
  const meta = parseGenerationReferenceMeta(value)
  if (meta === undefined) return undefined
  return { role, assetId, versionId, ...meta }
}

function parseGenerationReferences(
  value: unknown,
  video: boolean,
): ModelGenerationReferenceInput[] | undefined {
  if (!Array.isArray(value) || value.length > (video ? 12 : MP005_GENERATION_LIMITS.maxReferences))
    return undefined
  const references: ModelGenerationReferenceInput[] = []
  for (const item of value) {
    const parsed = parseGenerationReference(item)
    if (parsed === undefined) return undefined
    references.push(parsed)
  }
  return references
}

function parseGenerationWorkflow(value: unknown): ModelGenerationWorkflowInput | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['key', 'version'])) return undefined
  if (!matchesPattern(value.key, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(value.version, MP005_PATTERNS.profileKey)) return undefined
  return { key: value.key, version: value.version }
}

function hasGenerationBodyKeys(body: Record<string, unknown>): boolean {
  return (
    GENERATION_REQUIRED.every((key) => Object.hasOwn(body, key)) &&
    Object.keys(body).every((key) => GENERATION_ALLOWED.has(key))
  )
}

function parseOptionalOption<T>(
  value: unknown,
  parse: (raw: unknown) => T | undefined,
): T | null | undefined {
  return value === undefined ? null : parse(value)
}

function parseAspectRatio(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_GENERATION_ASPECT_RATIO.test(value) ? value : undefined
}

function parseResolution(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_GENERATION_RESOLUTION.test(value) ? value : undefined
}

function parseCount(value: unknown): number | undefined {
  return validBoundedInteger(value, 1, MP005_GENERATION_LIMITS.maxCount) ? value : undefined
}

function parseGenerationCore(body: Record<string, unknown>) {
  const references =
    body.references === undefined ? [] : parseGenerationReferences(body.references, body.kind === 'video')
  const aspectRatio = parseOptionalOption(body.aspectRatio, parseAspectRatio)
  const resolution = parseOptionalOption(body.resolution, parseResolution)
  if (references === undefined || aspectRatio === undefined || resolution === undefined) return undefined
  return {
    references,
    ...(aspectRatio === null ? {} : { aspectRatio }),
    ...(resolution === null ? {} : { resolution }),
  }
}

function parseGenerationOptions(body: Record<string, unknown>) {
  const core = parseGenerationCore(body)
  const count = parseOptionalOption(body.count, parseCount)
  const workflow = parseOptionalOption(body.workflow, parseGenerationWorkflow)
  if (core === undefined || count === undefined || workflow === undefined) return undefined
  return {
    ...core,
    ...(count === null ? {} : { count }),
    ...(workflow === null ? {} : { workflow }),
  }
}

export function parseGenerationBody(body: unknown): ModelGenerationSubmission | undefined {
  if (!isRecord(body) || !hasGenerationBodyKeys(body)) return undefined
  const identity = parseInvocationIdentity(body)
  if (identity === undefined || !isGenerationKind(body.kind)) return undefined
  const options = parseGenerationOptions(body)
  if (options === undefined) return undefined
  return { ...identity, kind: body.kind, ...options }
}

export type ModelGenerationCollectQuery = {
  readonly kind?: ModelGenerationKind
  readonly count?: number
}

function validCollectCount(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[1-9]|10)$/u.test(value)
}

export function parseGenerationCollectQuery(query: unknown): ModelGenerationCollectQuery | undefined {
  if (!isRecord(query)) return undefined
  const keys = Object.keys(query)
  if (keys.length === 0) return {}
  if (keys.some((key) => key !== 'kind' && key !== 'count')) return undefined
  if (!Object.hasOwn(query, 'kind') || !Object.hasOwn(query, 'count')) return undefined
  if (!isGenerationKind(query.kind) || !validCollectCount(query.count)) return undefined
  return { kind: query.kind, count: Number(query.count) }
}
