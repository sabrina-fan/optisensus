import {
  isJsonValue,
  isRecord,
  parseExpectedModel,
  platformTraceId,
  type ModelInvocationInput,
} from './mp-005-contract.ts'

export const MP006_CONTRACT = {
  version: '0.5.1',
  sha256: '54c826fa784da220394acd08778d650fdb29c75e42cce972293484da42e74ccb',
} as const

// 无锁请求继续使用旧部署接受的版本，保留缓存摘要和任务身份。
export const MP006_UNPINNED_VERSION = '0.5.0'
export const MP006_PATHS = {
  transcriptions: '/v1/speech/transcriptions',
  transcription: (transcriptionId: string) =>
    `/v1/speech/transcriptions/${encodeURIComponent(transcriptionId)}`,
  cancel: (transcriptionId: string) =>
    `/v1/speech/transcriptions/${encodeURIComponent(transcriptionId)}/cancel`,
  analyses: '/v1/speech/analyses',
  analysis: (analysisId: string) => `/v1/speech/analyses/${encodeURIComponent(analysisId)}`,
  analysisCancel: (analysisId: string) => `/v1/speech/analyses/${encodeURIComponent(analysisId)}/cancel`,
  syntheses: '/v1/speech/syntheses',
  synthesis: (synthesisId: string) => `/v1/speech/syntheses/${encodeURIComponent(synthesisId)}`,
} as const

export const MP006_PATTERNS = {
  purpose: /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
  profileKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  idempotencyKey: /^[A-Za-z0-9._:-]{1,128}$/u,
  transcriptionId: /^spc_[A-Za-z0-9._:-]{1,124}$/u,
  analysisId: /^spa_[A-Za-z0-9._:-]{1,124}$/u,
  synthesisId: /^syn_[A-Za-z0-9._:-]{1,124}$/u,
  usageId: /^usage_[A-Za-z0-9._:-]{1,122}$/u,
  voice: /^[A-Za-z0-9._:-]{1,128}$/u,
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

type SpeechAnalysisSilenceOptions = {
  readonly noiseDb?: number
  readonly minDurationMs?: number
}

type SpeechAnalysisVoiceOptions = {
  readonly frameMs?: number
  readonly energyDb?: number
  readonly minVoiceMs?: number
  readonly minSilenceMs?: number
  readonly padMs?: number
}

export type SpeechAnalysisOptions = {
  readonly silence?: SpeechAnalysisSilenceOptions
  readonly voice?: SpeechAnalysisVoiceOptions
}

export type SpeechAnalysisSubmitInput = SpeechSubmitInput & {
  readonly analysis?: SpeechAnalysisOptions
}

export type SpeechSynthesisRequest = {
  readonly idempotencyKey: string
  readonly synthesis: {
    readonly text: string
    readonly voice: string
    readonly rate?: number
  }
  readonly model: SpeechModelSelection & Pick<ModelInvocationInput, 'expectedModel'>
}

const SUBMIT_KEYS = ['idempotencyKey', 'source', 'model'] as const
const GRANT_KEYS = ['url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion'] as const

export function hasExactKeys(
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

function optionalEntry<K extends string, T>(key: K, field: OptionalField<T>): Partial<Record<K, T>> {
  if (!field.ok || field.value === undefined) return {}
  return { [key]: field.value } as Partial<Record<K, T>>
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

function parseSubmitBase(body: unknown, optional: readonly string[]): SpeechSubmitInput | undefined {
  if (!isRecord(body) || !hasExactKeys(body, SUBMIT_KEYS, optional)) return undefined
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

function parseNumberRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined
}

function parseIntegerRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined
}

function parseSilenceOptions(value: unknown): SpeechAnalysisSilenceOptions | undefined {
  if (!isRecord(value) || !hasExactKeys(value, [], ['noiseDb', 'minDurationMs'])) return undefined
  const noiseDb = parseOptionalField(value, 'noiseDb', (raw) => parseNumberRange(raw, -80, -10))
  const minDurationMs = parseOptionalField(value, 'minDurationMs', (raw) => parseIntegerRange(raw, 50, 60000))
  if (!noiseDb.ok || !minDurationMs.ok) return undefined
  return {
    ...(noiseDb.value === undefined ? {} : { noiseDb: noiseDb.value }),
    ...(minDurationMs.value === undefined ? {} : { minDurationMs: minDurationMs.value }),
  }
}

function parseVoiceOptions(value: unknown): SpeechAnalysisVoiceOptions | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [], ['frameMs', 'energyDb', 'minVoiceMs', 'minSilenceMs', 'padMs'])
  ) {
    return undefined
  }
  const frameMs = parseOptionalField(value, 'frameMs', (raw) => parseIntegerRange(raw, 10, 100))
  const energyDb = parseOptionalField(value, 'energyDb', (raw) => parseNumberRange(raw, -80, -10))
  const minVoiceMs = parseOptionalField(value, 'minVoiceMs', (raw) => parseIntegerRange(raw, 20, 5000))
  const minSilenceMs = parseOptionalField(value, 'minSilenceMs', (raw) => parseIntegerRange(raw, 20, 5000))
  const padMs = parseOptionalField(value, 'padMs', (raw) => parseIntegerRange(raw, 0, 1000))
  const fields = [frameMs, energyDb, minVoiceMs, minSilenceMs, padMs]
  if (!fields.every((field) => field.ok)) return undefined
  return {
    ...optionalEntry('frameMs', frameMs),
    ...optionalEntry('energyDb', energyDb),
    ...optionalEntry('minVoiceMs', minVoiceMs),
    ...optionalEntry('minSilenceMs', minSilenceMs),
    ...optionalEntry('padMs', padMs),
  }
}

export function parseAnalysisOptions(value: unknown): SpeechAnalysisOptions | undefined {
  if (!isRecord(value) || !hasExactKeys(value, [], ['silence', 'voice'])) return undefined
  const silence = parseOptionalField(value, 'silence', parseSilenceOptions)
  const voice = parseOptionalField(value, 'voice', parseVoiceOptions)
  if (!silence.ok || !voice.ok) return undefined
  return {
    ...(silence.value === undefined ? {} : { silence: silence.value }),
    ...(voice.value === undefined ? {} : { voice: voice.value }),
  }
}

export function parseSpeechSubmitBody(body: unknown): SpeechSubmitInput | undefined {
  return parseSubmitBase(body, ['normalization'])
}

export function parseSpeechAnalysisBody(body: unknown): SpeechAnalysisSubmitInput | undefined {
  const base = parseSubmitBase(body, ['normalization', 'analysis'])
  if (base === undefined || !isRecord(body) || !Object.hasOwn(body, 'analysis')) return base
  const analysis = parseAnalysisOptions(body.analysis)
  if (analysis === undefined) return undefined
  return { ...base, analysis }
}

export function parseTranscriptionId(value: unknown): string | undefined {
  return matches(value, MP006_PATTERNS.transcriptionId)
}

export function parseAnalysisId(value: unknown): string | undefined {
  return matches(value, MP006_PATTERNS.analysisId)
}

function parseSynthesisText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const length = Array.from(value).length
  return length >= 1 && length <= 2000 ? value : undefined
}

function parseSynthesisRate(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value >= 0.5 && value <= 2 ? value : undefined
}

function parseSynthesis(value: unknown): SpeechSynthesisRequest['synthesis'] | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['text', 'voice'], ['rate'])) return undefined
  const text = parseSynthesisText(value.text)
  const voice = matches(value.voice, MP006_PATTERNS.voice)
  if (text === undefined || voice === undefined) return undefined
  if (!Object.hasOwn(value, 'rate')) return { text, voice }
  const rate = parseSynthesisRate(value.rate)
  return rate === undefined ? undefined : { text, voice, rate }
}

function parseSynthesisModel(value: unknown): SpeechSynthesisRequest['model'] | undefined {
  if (!isRecord(value) || !Object.hasOwn(value, 'expectedModel')) return parseModel(value)
  const { expectedModel: raw, ...selection } = value
  const expectedModel = parseExpectedModel(raw)
  const model = parseModel(selection)
  return model && expectedModel ? { ...model, expectedModel } : undefined
}

export function parseSpeechSynthesisBody(body: unknown): SpeechSynthesisRequest | undefined {
  if (!isRecord(body) || !hasExactKeys(body, ['idempotencyKey', 'synthesis', 'model'])) return undefined
  const idempotencyKey = matches(body.idempotencyKey, MP006_PATTERNS.idempotencyKey)
  const synthesis = parseSynthesis(body.synthesis)
  const model = parseSynthesisModel(body.model)
  if (idempotencyKey === undefined || synthesis === undefined || model === undefined) return undefined
  return { idempotencyKey, synthesis, model }
}

export function parseSynthesisId(value: unknown): string | undefined {
  return matches(value, MP006_PATTERNS.synthesisId)
}

export function isEmptySpeechActionBody(body: unknown): boolean {
  return body === undefined || (isRecord(body) && Object.keys(body).length === 0)
}
