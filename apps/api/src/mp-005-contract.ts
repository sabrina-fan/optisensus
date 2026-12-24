import { randomUUID } from 'node:crypto'

export const MP005_CONTRACT = {
  version: '0.1.0',
  sha256: '5a31c5be249d2454b4bc4f0b7cf350a31e50b9c6cec09afa9bf2cf8cf20a3749',
} as const

export const MP005_PATHS = {
  capabilities: '/v1/models/capabilities',
  invocations: '/v1/models/invocations',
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

export function parseInvocationBody(body: unknown): ModelInvocationInput | undefined {
  if (!isRecord(body) || !hasExactKeys(body, INVOCATION_KEYS)) return undefined
  return parseInvocationFields(body)
}

export function parseInvocationId(value: unknown): string | undefined {
  return typeof value === 'string' && MP005_PATTERNS.profileKey.test(value) ? value : undefined
}

export function isEmptyActionBody(body: unknown): boolean {
  return body === undefined || (isRecord(body) && Object.keys(body).length === 0)
}
