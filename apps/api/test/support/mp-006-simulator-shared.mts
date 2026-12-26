import { SimHttpError, type SimRequestClaims } from './mp-005-simulator-types.mts'
import { forbidden } from './mp-005-simulator-auth.mts'
import type { SimSpeechNormalization, SimSpeechSource } from './mp-006-simulator-types.mts'

export const VERSION = '0.5.0'
export const SPEECH_SIM_VERSION = '0.5.0'
const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
export const SPEECH_PURPOSE = PURPOSE
export const SPEECH_KEY = KEY
export const SPEECH_VOICE = /^[A-Za-z0-9._:-]{1,128}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']
const ASSET_KEYS = ['sha256', 'byteSize', 'objectVersion']
const GRANT_KEYS = ['url', 'expiresAt', ...ASSET_KEYS]

export type ParsedSubmitBase = {
  readonly context: Record<string, string>
  readonly idempotencyKey: string
  readonly source: SimSpeechSource
  readonly normalization: SimSpeechNormalization
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
}

export function invalid(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function exactKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional])
  return (
    required.every((key) => Object.hasOwn(record, key)) &&
    Object.keys(record).every((key) => allowed.has(key))
  )
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) invalid()
  return value
}

export function pattern(value: unknown, regex: RegExp): string {
  if (typeof value !== 'string' || !regex.test(value)) invalid()
  return value
}

export function parseContext(value: unknown): Record<string, string> {
  if (!isRecord(value) || !exactKeys(value, CONTEXT_KEYS)) invalid()
  const context: Record<string, string> = {}
  for (const key of CONTEXT_KEYS) context[key] = text(value[key])
  return context
}

function parseSampleRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) invalid()
  if (value < 8000 || value > 96000) invalid()
  return value
}

function parseChannels(value: unknown): 1 | 2 {
  if (value !== 1 && value !== 2) invalid()
  return value
}

function parseNormalization(value: unknown): SimSpeechNormalization {
  if (value === undefined) return { sampleRate: 16000, channels: 1 }
  if (!isRecord(value) || !exactKeys(value, [], ['sampleRate', 'channels'])) invalid()
  const sampleRate = Object.hasOwn(value, 'sampleRate') ? parseSampleRate(value.sampleRate) : 16000
  const channels = Object.hasOwn(value, 'channels') ? parseChannels(value.channels) : 1
  return { sampleRate, channels }
}

function parseGrant(value: unknown, lookup: boolean): SimSpeechSource {
  if (!isRecord(value) || !exactKeys(value, lookup ? ASSET_KEYS : GRANT_KEYS)) invalid()
  if (!lookup) {
    text(value.url)
    if (Number.isNaN(Date.parse(text(value.expiresAt)))) invalid()
  }
  const sha256 = pattern(value.sha256, SHA256)
  const byteSize = value.byteSize
  if (typeof byteSize !== 'number' || !Number.isSafeInteger(byteSize) || byteSize < 1) invalid()
  const objectVersion = text(value.objectVersion)
  return { sha256, byteSize, objectVersion }
}

export function parseSubmitBase(
  body: unknown,
  optional: readonly string[],
  lookup = false,
): ParsedSubmitBase {
  if (
    !isRecord(body) ||
    !exactKeys(body, ['contractVersion', 'context', 'idempotencyKey', 'source', 'model'], optional) ||
    body.contractVersion !== VERSION
  ) {
    invalid()
  }
  const context = parseContext(body.context)
  const idempotencyKey = pattern(body.idempotencyKey, KEY)
  if (!isRecord(body.source) || !exactKeys(body.source, ['readGrant'])) invalid()
  const source = parseGrant(body.source.readGrant, lookup)
  const normalization = parseNormalization(body.normalization)
  if (!isRecord(body.model) || !exactKeys(body.model, ['purpose', 'profileKey', 'parameters'])) {
    invalid()
  }
  const purpose = pattern(body.model.purpose, PURPOSE)
  const profileKey = pattern(body.model.profileKey, KEY)
  if (!isRecord(body.model.parameters)) invalid()
  return {
    context,
    idempotencyKey,
    source,
    normalization,
    purpose,
    profileKey,
    parameters: body.model.parameters,
  }
}

export function assertContextMatches(
  context: Record<string, string>,
  claims: SimRequestClaims,
  traceId: string,
): void {
  if (
    context.clientId !== claims.clientId ||
    context.environment !== claims.environment ||
    context.tenantId !== claims.tenantId ||
    context.namespace !== claims.ownerNamespace ||
    context.actorId !== claims.actorId ||
    context.traceId !== traceId
  ) {
    forbidden()
  }
}

export function recordKey(claims: SimRequestClaims, idempotencyKey: string): string {
  return `${claims.ownerNamespace}:${idempotencyKey}`
}

export function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new SimHttpError(400, 'INVALID_REQUEST')
  }
}
