import { isDeepStrictEqual } from 'node:util'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SimHttpError,
  type SimRequestClaims,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { readJson, sendJson, sendProblem, traceOf } from './mp-005-simulator-http.mts'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import type { SimSpeechRecord, SimSpeechScenario, SimSpeechStatus } from './mp-006-simulator-types.mts'
import { speechView } from './mp-006-simulator-view.mts'
import { handleAnalysisSimulatorRequest } from './mp-006-simulator-analysis-routes.mts'
import { handleSynthesisGet, handleSynthesisSubmit } from './mp-006-synthesis-simulator-routes.mts'
import {
  VERSION,
  assertContextMatches,
  decodeId,
  invalid,
  isRecord,
  parseSubmitBase,
  recordKey,
  shouldAdvanceSpeechGet,
  type ParsedSubmitBase,
} from './mp-006-simulator-shared.mts'

function newRecord(
  state: SimulatorState,
  claims: SimRequestClaims,
  parsed: ParsedSubmitBase,
  now: string,
): SimSpeechRecord {
  state.speech.sequence += 1
  const scenario = state.speech.scenario
  const status = scenario?.submitStatus ?? 'transcribing'
  const terminal = status === 'failed' || status === 'cancelled'
  return {
    id: `spc_sim_${state.speech.sequence}`,
    ownerNamespace: claims.ownerNamespace,
    actorId: claims.actorId,
    idempotencyKey: parsed.idempotencyKey,
    purpose: parsed.purpose,
    profileKey: parsed.profileKey,
    parameters: parsed.parameters,
    source: parsed.source,
    normalization: parsed.normalization,
    status,
    cancelRequested: false,
    error: status === 'failed' ? (scenario?.error ?? { code: 'SPEECH_FAILED', retryable: false }) : null,
    createdAt: now,
    updatedAt: now,
    completedAt: terminal ? now : null,
    scenario,
    getCount: 0,
  }
}

function semantics({
  purpose,
  profileKey,
  parameters,
  normalization,
  source,
}: ParsedSubmitBase | SimSpeechRecord) {
  return { purpose, profileKey, parameters, normalization, source }
}

function requireOriginal(
  saved: SimSpeechRecord | undefined,
  parsed: ParsedSubmitBase,
  claims: SimRequestClaims,
) {
  if (!saved || saved.ownerNamespace !== claims.ownerNamespace || saved.actorId !== claims.actorId)
    throw new SimHttpError(404, 'SPEECH_NOT_FOUND')
  if (!isDeepStrictEqual(semantics(saved), semantics(parsed)))
    throw new SimHttpError(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  return saved
}

async function handleSubmit(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
): Promise<void> {
  const reading = record.path === '/v1/speech/transcriptions/lookup'
  const claims = authenticate(request, state, reading ? 'speech.read' : 'speech.execute')
  record.claims = claims
  const traceId = traceOf(record)
  const body = await readJson(request)
  record.body = body
  const parsed = parseSubmitBase(body, ['normalization'], reading)
  assertContextMatches(parsed.context, claims, traceId)
  const key = recordKey(claims, parsed.idempotencyKey)
  const existingId = state.speech.idempotency.get(key)
  let saved = existingId === undefined ? undefined : state.speech.records.get(existingId)
  if (reading) saved = requireOriginal(saved, parsed, claims)
  else if (saved === undefined) {
    saved = newRecord(state, claims, parsed, new Date().toISOString())
    state.speech.records.set(saved.id, saved)
    state.speech.idempotency.set(key, saved.id)
  }
  sendJson(response, reading ? 200 : 202, {
    contractVersion: VERSION,
    traceId,
    transcription: speechView(saved, state.speech),
  })
}

function lookup(state: SimulatorState, claims: SimRequestClaims, id: string): SimSpeechRecord {
  const found = state.speech.records.get(id)
  if (found === undefined || found.ownerNamespace !== claims.ownerNamespace) {
    throw new SimHttpError(404, 'SPEECH_NOT_FOUND')
  }
  return found
}

function applyScenarioStatus(record: SimSpeechRecord, status: SimSpeechStatus): void {
  const now = new Date().toISOString()
  record.status = status
  record.updatedAt = now
  if (status === 'succeeded' || status === 'normalizing' || status === 'transcribing') {
    record.error = null
    record.completedAt = null
    return
  }
  record.error =
    status === 'failed' ? (record.scenario?.error ?? { code: 'SPEECH_FAILED', retryable: false }) : null
  record.completedAt = now
}

function complete(record: SimSpeechRecord): void {
  if (record.status !== 'transcribing' && record.status !== 'normalizing') return
  applyScenarioStatus(record, 'succeeded')
}

function advanceScenario(record: SimSpeechRecord): void {
  const scenario: SimSpeechScenario | undefined = record.scenario
  if (scenario === undefined) {
    complete(record)
    return
  }
  const steps = scenario.steps
  if (steps === undefined || steps.length === 0) {
    complete(record)
    return
  }
  if (record.getCount >= steps.length) return
  const next = steps[record.getCount]
  record.getCount += 1
  if (next !== undefined) applyScenarioStatus(record, next)
}

function handleGet(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  id: string,
): void {
  const claims = authenticate(request, state, 'speech.read')
  record.claims = claims
  assertIdentityHeaders(request, claims)
  const saved = lookup(state, claims, id)
  const failure = saved.scenario?.getFailure
  if (failure) {
    saved.scenario = saved.scenario ? { ...saved.scenario, getFailure: null } : saved.scenario
    throw new SimHttpError(failure.status, failure.code)
  }
  if (shouldAdvanceSpeechGet(claims, saved.status === 'transcribing', saved.scenario?.steps !== undefined)) {
    advanceScenario(saved)
  }
  sendJson(response, 200, {
    contractVersion: VERSION,
    traceId: traceOf(record),
    transcription: speechView(saved, state.speech),
  })
}

function cancelRecord(saved: SimSpeechRecord): void {
  if (saved.status === 'succeeded' || saved.status === 'failed') {
    throw new SimHttpError(409, 'SPEECH_NOT_CANCELLABLE')
  }
  if (saved.status === 'cancelled') return
  const now = new Date().toISOString()
  saved.cancelRequested = true
  saved.status = 'cancelled'
  saved.updatedAt = now
  saved.completedAt = now
}

async function handleCancel(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  id: string,
): Promise<void> {
  const claims = authenticate(request, state, 'speech.execute')
  record.claims = claims
  assertIdentityHeaders(request, claims)
  const body = await readJson(request)
  record.body = body
  if (!isRecord(body) || Object.keys(body).length !== 0) invalid()
  const saved = lookup(state, claims, id)
  cancelRecord(saved)
  sendJson(response, 200, {
    contractVersion: VERSION,
    traceId: traceOf(record),
    transcription: speechView(saved, state.speech),
  })
}

export async function handleSpeechSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): Promise<void> {
  const method = request.method ?? 'GET'
  const traceId = traceOf(record)
  try {
    await routeSpeech({ state, request, response, url, record, method })
  } catch (error) {
    if (error instanceof SimHttpError) {
      sendProblem(response, error.status, error.code, traceId, error.retryable)
      return
    }
    sendProblem(response, 500, 'INTERNAL_ERROR', traceId)
  }
}

function requireMethod(method: string, expected: string): void {
  if (method !== expected) throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
}

type SpeechRouteInput = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly record: SimRequestRecord
  readonly method: string
}

async function routeSynthesis(ctx: SpeechRouteInput): Promise<boolean> {
  const { state, request, response, url, record, method } = ctx
  if (url.pathname === '/v1/speech/syntheses' || url.pathname === '/v1/speech/syntheses/lookup') {
    requireMethod(method, 'POST')
    await handleSynthesisSubmit(state, request, response, record, url.pathname.endsWith('/lookup'))
    return true
  }
  const synthesis = /^\/v1\/speech\/syntheses\/([^/]+)$/u.exec(url.pathname)
  if (synthesis !== null) {
    requireMethod(method, 'GET')
    handleSynthesisGet(state, request, response, record, decodeId(synthesis[1] ?? ''))
    return true
  }
  return false
}

async function routeSpeech(ctx: SpeechRouteInput): Promise<void> {
  const { state, request, response, url, record, method } = ctx
  if (url.pathname === '/v1/speech/analyses' || url.pathname.startsWith('/v1/speech/analyses/')) {
    await handleAnalysisSimulatorRequest(state, request, response, url, record)
    return
  }
  if (url.pathname === '/v1/speech/transcriptions' || url.pathname === '/v1/speech/transcriptions/lookup') {
    requireMethod(method, 'POST')
    await handleSubmit(state, request, response, record)
    return
  }
  const detail = /^\/v1\/speech\/transcriptions\/([^/]+)$/u.exec(url.pathname)
  if (detail !== null) {
    requireMethod(method, 'GET')
    handleGet(state, request, response, record, decodeId(detail[1] ?? ''))
    return
  }
  const cancel = /^\/v1\/speech\/transcriptions\/([^/]+)\/cancel$/u.exec(url.pathname)
  if (cancel !== null) {
    requireMethod(method, 'POST')
    await handleCancel(state, request, response, record, decodeId(cancel[1] ?? ''))
    return
  }
  if (await routeSynthesis(ctx)) return
  throw new SimHttpError(404, 'NOT_FOUND')
}
