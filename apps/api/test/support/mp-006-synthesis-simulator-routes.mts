import { getProfile } from './mp-005-simulator-state.mts'
import { isDeepStrictEqual } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SimHttpError,
  type SimRequestClaims,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { readJson, sendJson, traceOf } from './mp-005-simulator-http.mts'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import type { SimSpeechSynthesisRecord } from './mp-006-simulator-types.mts'
import { speechSynthesisView } from './mp-006-simulator-view.mts'
import {
  assertContextMatches,
  exactKeys,
  invalid,
  isRecord,
  parseContext,
  pattern,
  recordKey,
  SPEECH_KEY,
  SPEECH_PURPOSE,
  SPEECH_SIM_VERSION,
  SPEECH_VOICE,
} from './mp-006-simulator-shared.mts'

type ParsedSynthesis = Pick<SimSpeechSynthesisRecord, 'expectedModel'> & {
  readonly context: Record<string, string>
  readonly idempotencyKey: string
  readonly text: string
  readonly voice: string
  readonly rate: number
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
}

function parseSynthesisText(value: unknown): string {
  if (typeof value !== 'string') invalid()
  const length = Array.from(value).length
  if (length < 1 || length > 2000) invalid()
  return value
}

function parseSynthesisRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid()
  if (value < 0.5 || value > 2) invalid()
  return value
}

function parseSynthesisOptions(value: unknown): { text: string; voice: string; rate: number } {
  if (!isRecord(value) || !exactKeys(value, ['text', 'voice'], ['rate'])) invalid()
  const text = parseSynthesisText(value.text)
  const voice = pattern(value.voice, SPEECH_VOICE)
  const rate = Object.hasOwn(value, 'rate') ? parseSynthesisRate(value.rate) : 1
  return { text, voice, rate }
}

function parseSynthesisModel(value: unknown, version: unknown) {
  if (!isRecord(value) || !exactKeys(value, ['purpose', 'profileKey', 'parameters'], ['expectedModel']))
    invalid()
  const purpose = pattern(value.purpose, SPEECH_PURPOSE)
  const profileKey = pattern(value.profileKey, SPEECH_KEY)
  if (!isRecord(value.parameters)) invalid()
  const model = { purpose, profileKey, parameters: value.parameters }
  if (!Object.hasOwn(value, 'expectedModel')) return model
  return { ...model, expectedModel: parsePin(value.expectedModel, version) }
}

function parsePin(pin: unknown, version: unknown) {
  if (version !== '0.5.1' || !isRecord(pin) || !exactKeys(pin, ['modelId', 'configVersion'])) invalid()
  const modelId = pattern(pin.modelId, /^[A-Za-z0-9._:/@-]{1,128}$/u)
  const { configVersion } = pin
  if (typeof configVersion !== 'number' || !Number.isSafeInteger(configVersion) || configVersion < 1)
    invalid()
  return { modelId, configVersion }
}

function parseSynthesisSubmit(body: unknown): ParsedSynthesis {
  if (
    !isRecord(body) ||
    !exactKeys(body, ['contractVersion', 'context', 'idempotencyKey', 'synthesis', 'model']) ||
    (body.contractVersion !== SPEECH_SIM_VERSION &&
      body.contractVersion !== '0.5.1' &&
      body.contractVersion !== '0.4.0')
  ) {
    invalid()
  }
  const context = parseContext(body.context)
  const idempotencyKey = pattern(body.idempotencyKey, SPEECH_KEY)
  const synthesis = parseSynthesisOptions(body.synthesis)
  const model = parseSynthesisModel(body.model, body.contractVersion)
  return { context, idempotencyKey, ...synthesis, ...model }
}

function newSynthesisRecord(
  state: SimulatorState,
  claims: SimRequestClaims,
  parsed: ParsedSynthesis,
  now: string,
): SimSpeechSynthesisRecord {
  let changed = false
  if (parsed.expectedModel) {
    const profile = getProfile(state, claims.ownerNamespace, parsed.profileKey)
    const version = profile?.versions.find((v) => v.version === profile.publishedVersion)
    if (
      version?.version !== parsed.expectedModel.configVersion ||
      version.config.modelId !== parsed.expectedModel.modelId
    )
      changed = true
  }
  state.speech.sequence += 1
  const characters = Array.from(parsed.text).length
  return {
    id: `syn_sim_${state.speech.sequence}`,
    ownerNamespace: claims.ownerNamespace,
    actorId: claims.actorId,
    idempotencyKey: parsed.idempotencyKey,
    purpose: parsed.purpose,
    profileKey: parsed.profileKey,
    parameters: parsed.parameters,
    ...(parsed.expectedModel && { expectedModel: parsed.expectedModel }),
    text: parsed.text,
    voice: parsed.voice,
    rate: parsed.rate,
    characters,
    providerCharacters: characters,
    status: changed ? 'failed' : 'succeeded',
    error: changed ? { code: 'MODEL_CONFIG_CHANGED', retryable: false } : null,
    createdAt: now,
    updatedAt: now,
    completedAt: now,
  }
}

function checkReplay(saved: SimSpeechSynthesisRecord, parsed: ParsedSynthesis, claims: SimRequestClaims) {
  if (saved.actorId !== claims.actorId) throw new SimHttpError(404, 'SPEECH_SYNTHESIS_NOT_FOUND')
  const keys = ['purpose', 'profileKey', 'parameters', 'text', 'voice', 'rate', 'expectedModel'] as const
  if (keys.some((key) => !isDeepStrictEqual(saved[key], parsed[key])))
    throw new SimHttpError(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
}

export async function handleSynthesisSubmit(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  lookup: boolean,
): Promise<void> {
  const claims = authenticate(request, state, lookup ? 'speech.read' : 'speech.execute')
  record.claims = claims
  const traceId = traceOf(record)
  const body = await readJson(request)
  record.body = body
  const parsed = parseSynthesisSubmit(body)
  assertContextMatches(parsed.context, claims, traceId)
  const key = recordKey(claims, parsed.idempotencyKey)
  const existingId = state.speech.synthesisIdempotency.get(key)
  let saved = existingId === undefined ? undefined : state.speech.syntheses.get(existingId)
  if (saved) checkReplay(saved, parsed, claims)
  if (saved === undefined) {
    if (lookup) throw new SimHttpError(404, 'SPEECH_SYNTHESIS_NOT_FOUND')
    saved = newSynthesisRecord(state, claims, parsed, new Date().toISOString())
    state.speech.syntheses.set(saved.id, saved)
    state.speech.synthesisIdempotency.set(key, saved.id)
  }
  sendJson(response, lookup ? 200 : 202, {
    contractVersion: saved.expectedModel ? '0.5.1' : SPEECH_SIM_VERSION,
    traceId,
    synthesis: speechSynthesisView(saved, state.speech),
  })
}

function lookupSynthesis(
  state: SimulatorState,
  claims: SimRequestClaims,
  id: string,
): SimSpeechSynthesisRecord {
  const found = state.speech.syntheses.get(id)
  if (found === undefined || found.ownerNamespace !== claims.ownerNamespace) {
    throw new SimHttpError(404, 'SPEECH_SYNTHESIS_NOT_FOUND')
  }
  return found
}

export function handleSynthesisGet(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  id: string,
): void {
  const claims = authenticate(request, state, 'speech.read')
  record.claims = claims
  assertIdentityHeaders(request, claims)
  const saved = lookupSynthesis(state, claims, id)
  sendJson(response, 200, {
    contractVersion: saved.expectedModel ? '0.5.1' : SPEECH_SIM_VERSION,
    traceId: traceOf(record),
    synthesis: speechSynthesisView(saved, state.speech),
  })
}
