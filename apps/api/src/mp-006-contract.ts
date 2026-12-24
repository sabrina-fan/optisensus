import { isJsonValue, isRecord, platformTraceId } from './mp-005-contract.ts'

export const MP006_CONTRACT = {
  version: '0.1.0',
  sha256: '96a500986cd4419d2be3a27fb23cafb8f79420a909c35c50de2307c55019d5dc',
} as const

export const MP006_PATHS = {
  transcriptions: '/v1/speech/transcriptions',
  transcription: (transcriptionId: string) =>
    `/v1/speech/transcriptions/${encodeURIComponent(transcriptionId)}`,
  cancel: (transcriptionId: string) =>
    `/v1/speech/transcriptions/${encodeURIComponent(transcriptionId)}/cancel`,
} as const

export const MP006_PATTERNS = {
  purpose: /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
  profileKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  idempotencyKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  transcriptionId: /^spc_[A-Za-z0-9._:-]{1,124}$/u,
  sha256: /^[0-9a-f]{64}$/u,
  traceId: /^[A-Za-z0-9._:-]{1,64}$/u,
} as const

export { isRecord, platformTraceId }

type SpeechReadGrant = {
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
}

type SpeechNormalization = {
  readonly sampleRate?: number
  readonly channels?: 1 | 2
}

type SpeechModelSelection = {
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
}

export type SpeechSubmitInput = {
  readonly idempotencyKey: string
  readonly source: { readonly readGrant: SpeechReadGrant }
  readonly normalization?: SpeechNormalization
  readonly model: SpeechModelSelection
}

const SUBMIT_KEYS = ['idempotencyKey', 'source', 'model'] as const
const GRANT_KEYS = ['url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion'] as const

function hasExactKeys(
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

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048 ? value : undefined
}

function matches(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function isDateTime(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) {
    return false
  }
  return !Number.isNaN(Date.parse(value))
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'
}

function parseGrantUrl(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (raw === undefined) return undefined
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return undefined
  }
  if (url.username.length > 0 || url.password.length > 0 || url.hash.length > 0) return undefined
  if (url.protocol === 'https:') return raw
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return raw
  return undefined
}

type OptionalField<T> = { readonly ok: true; readonly value: T | undefined } | { readonly ok: false }

function parseOptionalField<T>(
  record: Record<string, unknown>,
  key: string,
  parse: (value: unknown) => T | undefined,
): OptionalField<T> {
  if (!Object.hasOwn(record, key)) return { ok: true, value: undefined }
  const parsed = parse(record[key])
  return parsed === undefined ? { ok: false } : { ok: true, value: parsed }
}

function parseSampleRate(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return undefined
  return value >= 8000 && value <= 96000 ? value : undefined
}

function parseChannels(value: unknown): 1 | 2 | undefined {
  return value === 1 || value === 2 ? value : undefined
}

function parseNormalization(value: unknown): SpeechNormalization | undefined {
  if (!isRecord(value) || !hasExactKeys(value, [], ['sampleRate', 'channels'])) return undefined
  const sampleRate = parseOptionalField(value, 'sampleRate', parseSampleRate)
  const channels = parseOptionalField(value, 'channels', parseChannels)
  if (!sampleRate.ok || !channels.ok) return undefined
  return {
    ...(sampleRate.value === undefined ? {} : { sampleRate: sampleRate.value }),
    ...(channels.value === undefined ? {} : { channels: channels.value }),
  }
}

function parseReadGrant(value: unknown): SpeechReadGrant | undefined {
  if (!isRecord(value) || !hasExactKeys(value, GRANT_KEYS)) return undefined
  const url = parseGrantUrl(value.url)
  const expiresAt = isDateTime(value.expiresAt) ? value.expiresAt : undefined
  const sha256 = matches(value.sha256, MP006_PATTERNS.sha256)
  const byteSize = isPositiveInt(value.byteSize) ? value.byteSize : undefined
  const objectVersion = nonEmptyString(value.objectVersion)
  if (
    url === undefined ||
    expiresAt === undefined ||
    sha256 === undefined ||
    byteSize === undefined ||
    objectVersion === undefined
  ) {
    return undefined
  }
  return { url, expiresAt, sha256, byteSize, objectVersion }
}

function parseSource(value: unknown): { readGrant: SpeechReadGrant } | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['readGrant'])) return undefined
  const readGrant = parseReadGrant(value.readGrant)
  return readGrant === undefined ? undefined : { readGrant }
}

function parseModel(value: unknown): SpeechModelSelection | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['purpose', 'profileKey', 'parameters'])) return undefined
  const purpose = matches(value.purpose, MP006_PATTERNS.purpose)
  const profileKey = matches(value.profileKey, MP006_PATTERNS.profileKey)
  if (purpose === undefined || profileKey === undefined) return undefined
  if (!isRecord(value.parameters) || !isJsonValue(value.parameters)) return undefined
  return { purpose, profileKey, parameters: value.parameters }
}

export function parseSpeechSubmitBody(body: unknown): SpeechSubmitInput | undefined {
  if (!isRecord(body) || !hasExactKeys(body, SUBMIT_KEYS, ['normalization'])) return undefined
  const idempotencyKey = matches(body.idempotencyKey, MP006_PATTERNS.idempotencyKey)
  const source = parseSource(body.source)
  const model = parseModel(body.model)
  if (idempotencyKey === undefined || source === undefined || model === undefined) return undefined
  if (!Object.hasOwn(body, 'normalization')) {
    return { idempotencyKey, source, model }
  }
  const normalization = parseNormalization(body.normalization)
  if (normalization === undefined) return undefined
  return { idempotencyKey, source, normalization, model }
}

export function parseTranscriptionId(value: unknown): string | undefined {
  return matches(value, MP006_PATTERNS.transcriptionId)
}

export function isEmptySpeechActionBody(body: unknown): boolean {
  return body === undefined || (isRecord(body) && Object.keys(body).length === 0)
}
