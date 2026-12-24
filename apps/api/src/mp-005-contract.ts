import { randomUUID } from 'node:crypto'

export const MP005_CONTRACT = {
  version: '0.3.0',
  sha256: 'a927747f4a261260cf49ed06af43b1d5e4424bfcec71c6f76d6537119789bcec',
} as const

export const MP005_PATHS = {
  capabilities: '/v1/models/capabilities',
  invocations: '/v1/models/invocations',
  stream: '/v1/models/invocations/stream',
  invocation: (invocationId: string) => `/v1/models/invocations/${encodeURIComponent(invocationId)}`,
  cancel: (invocationId: string) => `/v1/models/invocations/${encodeURIComponent(invocationId)}/cancel`,
} as const

export const MP005_PATTERNS = {
  purpose: /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
  profileKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  provider: /^[a-z][a-z0-9-]{0,31}$/u,
  modelId: /^[A-Za-z0-9._:/@-]{1,128}$/u,
  capability: /^[a-z][a-z0-9._-]{0,63}$/u,
  parameterName: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u,
  digest: /^[0-9a-f]{64}$/u,
  traceId: /^[A-Za-z0-9._:-]{1,64}$/u,
} as const

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function primitiveJson(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

export function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 64) return false
  if (primitiveJson(value)) return true
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1))
  if (!isRecord(value)) return false
  return Object.values(value).every((item) => isJsonValue(item, depth + 1))
}

export function platformTraceId(candidate: string | undefined): string {
  return candidate !== undefined && MP005_PATTERNS.traceId.test(candidate) ? candidate : randomUUID()
}

export type ModelInvocationInput = {
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly parameters: Record<string, unknown>
  readonly input: Record<string, unknown>
}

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

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
}

function matchesPattern(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function parseInvocationFields(record: Record<string, unknown>): ModelInvocationInput | undefined {
  const { purpose, profileKey, idempotencyKey, parameters, input } = record
  if (!matchesPattern(purpose, MP005_PATTERNS.purpose)) return undefined
  if (!matchesPattern(profileKey, MP005_PATTERNS.profileKey)) return undefined
  if (!matchesPattern(idempotencyKey, MP005_PATTERNS.profileKey)) return undefined
  if (!isRecord(parameters) || !isRecord(input)) return undefined
  return { purpose, profileKey, idempotencyKey, parameters, input }
}

function streamFlagOf(input: Record<string, unknown>): boolean | undefined {
  if (!Object.hasOwn(input, 'stream')) return false
  return typeof input.stream === 'boolean' ? input.stream : undefined
}

function parseInvocationWithStream(body: unknown, streaming: boolean): ModelInvocationInput | undefined {
  if (!isRecord(body) || !hasExactKeys(body, INVOCATION_KEYS)) return undefined
  const parsed = parseInvocationFields(body)
  if (parsed === undefined) return undefined
  return streamFlagOf(parsed.input) === streaming ? parsed : undefined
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
