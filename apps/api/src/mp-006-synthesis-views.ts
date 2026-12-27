import { isDeepStrictEqual } from 'node:util'
import { isRecord, parseExpectedModel, type ModelInvocationInput } from './mp-005-contract.ts'
import {
  MP006_CONTRACT,
  MP006_UNPINNED_VERSION,
  MP006_PATTERNS,
  parseSynthesisId,
  type SpeechSynthesisRequest,
} from './mp-006-contract.ts'
import {
  defined,
  matches,
  nonEmptyText,
  nonNegativeInt,
  nonNegativeNumber,
  parseDate,
  parseError,
  parseNullable,
  parseNullableDate,
  parseParameters,
  positiveInt,
  type SpeechErrorView,
} from './mp-006-view-primitives.ts'

type SpeechSynthesisStatus = 'synthesizing' | 'succeeded' | 'failed'

type SpeechSynthesisAudio = {
  versionId: string
  format: 'wav' | 'mp3'
  contentType: 'audio/wav' | 'audio/mpeg'
  sha256: string
  byteSize: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  sampleRate: number
  channels: number
  codec: string
}

type SpeechSynthesisMetering = {
  characters: number
  providerCharacters: number | null
}

export type SpeechSynthesisView = Pick<ModelInvocationInput, 'expectedModel'> & {
  synthesisId: string
  usageId: string | null
  status: SpeechSynthesisStatus
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  text: string
  voice: string
  rate: number
  modelInvocationId: string | null
  audio: SpeechSynthesisAudio | null
  metering: SpeechSynthesisMetering
  error: SpeechErrorView | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export function matchesSynthesisReceipt(request: SpeechSynthesisRequest, view: SpeechSynthesisView) {
  const { text, voice, rate = 1 } = request.synthesis
  const { purpose, profileKey, parameters, expectedModel } = request.model
  return (
    view.text === text &&
    view.voice === voice &&
    view.rate === rate &&
    view.purpose === purpose &&
    view.profileKey === profileKey &&
    isDeepStrictEqual(view.parameters, parameters) &&
    isDeepStrictEqual(view.expectedModel, expectedModel)
  )
}

const synthesisStatuses: readonly SpeechSynthesisStatus[] = ['synthesizing', 'succeeded', 'failed']

function parseSynthesisStatus(value: unknown): SpeechSynthesisStatus | undefined {
  return synthesisStatuses.find((status) => status === value)
}

function parseSynthesisAudio(value: unknown): SpeechSynthesisAudio | undefined {
  if (!isRecord(value)) return undefined
  let format: 'wav' | 'mp3'
  let contentType: 'audio/wav' | 'audio/mpeg'
  if (value.format === 'wav' && value.contentType === 'audio/wav') {
    format = 'wav'
    contentType = 'audio/wav'
  } else if (value.format === 'mp3' && value.contentType === 'audio/mpeg') {
    format = 'mp3'
    contentType = 'audio/mpeg'
  } else {
    return undefined
  }
  const fields = {
    versionId: nonEmptyText(value.versionId),
    format,
    contentType,
    sha256: matches(value.sha256, MP006_PATTERNS.sha256),
    byteSize: positiveInt(value.byteSize),
    durationPts: positiveInt(value.durationPts),
    timeBaseNumerator: positiveInt(value.timeBaseNumerator),
    timeBaseDenominator: positiveInt(value.timeBaseDenominator),
    sampleRate: positiveInt(value.sampleRate),
    channels: positiveInt(value.channels),
    codec: nonEmptyText(value.codec),
  }
  return defined(fields) ? fields : undefined
}

function parseSynthesisMetering(value: unknown): SpeechSynthesisMetering | undefined {
  if (!isRecord(value)) return undefined
  const characters = positiveInt(value.characters)
  const providerCharacters = parseNullable(value.providerCharacters, nonNegativeInt)
  if (characters === undefined || providerCharacters === undefined) return undefined
  return { characters, providerCharacters }
}

function parseSynthesis(value: unknown): SpeechSynthesisView | undefined {
  if (!isRecord(value)) return undefined
  const rate = nonNegativeNumber(value.rate)
  if (rate === undefined || rate < 0.5 || rate > 2) return undefined
  const fields = {
    synthesisId: parseSynthesisId(value.synthesisId),
    usageId: parseNullable(value.usageId, (raw) => matches(raw, MP006_PATTERNS.usageId)),
    status: parseSynthesisStatus(value.status),
    purpose: matches(value.purpose, MP006_PATTERNS.purpose),
    profileKey: matches(value.profileKey, MP006_PATTERNS.profileKey),
    parameters: parseParameters(value.parameters),
    text: nonEmptyText(value.text),
    voice: matches(value.voice, MP006_PATTERNS.voice),
    rate,
    modelInvocationId: parseNullable(value.modelInvocationId, nonEmptyText),
    audio: parseNullable(value.audio, parseSynthesisAudio),
    metering: parseSynthesisMetering(value.metering),
    error: parseNullable(value.error, parseError),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
    completedAt: parseNullableDate(value.completedAt),
  }
  return defined(fields) ? fields : undefined
}

export function parseSynthesisResponse(payload: unknown): SpeechSynthesisView | undefined {
  if (!isRecord(payload) || !isRecord(payload.synthesis)) return undefined
  const traceId = matches(payload.traceId, MP006_PATTERNS.traceId)
  if (traceId === undefined) return undefined
  const raw = payload.synthesis
  const view = parseSynthesis(raw)
  if (!view) return undefined
  if (!Object.hasOwn(raw, 'expectedModel'))
    return payload.contractVersion === MP006_UNPINNED_VERSION ? view : undefined
  if (payload.contractVersion !== MP006_CONTRACT.version) return undefined
  const expectedModel = parseExpectedModel(raw.expectedModel)
  return expectedModel && { ...view, expectedModel }
}
