import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SimHttpError,
  type SimRequestClaims,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { readJson, sendJson, traceOf } from './mp-005-simulator-http.mts'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import type {
  SimAnalysisOptions,
  SimAnalysisRecord,
  SimAnalysisSilenceOptions,
  SimAnalysisStatus,
  SimAnalysisVoiceOptions,
} from './mp-006-simulator-types.mts'
import { analysisView } from './mp-006-simulator-analysis-view.mts'
import {
  VERSION,
  assertContextMatches,
  decodeId,
  exactKeys,
  invalid,
  isRecord,
  parseSubmitBase,
  recordKey,
  shouldAdvanceSpeechGet,
  type ParsedSubmitBase,
} from './mp-006-simulator-shared.mts'

type ParsedAnalysis = ParsedSubmitBase & { readonly analysisOptions: SimAnalysisOptions }

function numberInRange(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid()
  return value
}

function integerInRange(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    invalid()
  }
  return value
}

function parseSilenceOptions(value: unknown): SimAnalysisSilenceOptions {
  if (value === undefined) return { noiseDb: -40, minDurationMs: 1500 }
  if (!isRecord(value) || !exactKeys(value, [], ['noiseDb', 'minDurationMs'])) invalid()
  return {
    noiseDb: Object.hasOwn(value, 'noiseDb') ? numberInRange(value.noiseDb, -80, -10) : -40,
    minDurationMs: Object.hasOwn(value, 'minDurationMs')
      ? integerInRange(value.minDurationMs, 50, 60000)
      : 1500,
  }
}

function parseVoiceOptions(value: unknown): SimAnalysisVoiceOptions {
  if (value === undefined) {
    return { frameMs: 20, energyDb: -40, minVoiceMs: 160, minSilenceMs: 250, padMs: 60 }
  }
  if (
    !isRecord(value) ||
    !exactKeys(value, [], ['frameMs', 'energyDb', 'minVoiceMs', 'minSilenceMs', 'padMs'])
  ) {
    invalid()
  }
  return {
    frameMs: Object.hasOwn(value, 'frameMs') ? integerInRange(value.frameMs, 10, 100) : 20,
    energyDb: Object.hasOwn(value, 'energyDb') ? numberInRange(value.energyDb, -80, -10) : -40,
    minVoiceMs: Object.hasOwn(value, 'minVoiceMs') ? integerInRange(value.minVoiceMs, 20, 5000) : 160,
    minSilenceMs: Object.hasOwn(value, 'minSilenceMs') ? integerInRange(value.minSilenceMs, 20, 5000) : 250,
    padMs: Object.hasOwn(value, 'padMs') ? integerInRange(value.padMs, 0, 1000) : 60,
  }
}

function parseAnalysisOptions(value: unknown): SimAnalysisOptions {
  if (value === undefined) {
    return { silence: parseSilenceOptions(undefined), voice: parseVoiceOptions(undefined) }
  }
  if (!isRecord(value) || !exactKeys(value, [], ['silence', 'voice'])) invalid()
  return { silence: parseSilenceOptions(value.silence), voice: parseVoiceOptions(value.voice) }
}

function newRecord(
  state: SimulatorState,
  claims: SimRequestClaims,
  parsed: ParsedAnalysis,
  now: string,
): SimAnalysisRecord {
  state.speech.analysisSequence += 1
  const scenario = state.speech.analysisScenario
  const status = scenario?.submitStatus ?? 'normalizing'
  const terminal = status === 'failed' || status === 'cancelled'
  return {
    id: `spa_sim_${state.speech.analysisSequence}`,
    ownerNamespace: claims.ownerNamespace,
    actorId: claims.actorId,
    idempotencyKey: parsed.idempotencyKey,
    purpose: parsed.purpose,
    profileKey: parsed.profileKey,
    parameters: parsed.parameters,
    source: parsed.source,
    normalization: parsed.normalization,
    analysisOptions: parsed.analysisOptions,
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

async function handleSubmit(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
): Promise<void> {
  const claims = authenticate(request, state, 'speech.execute')
  record.claims = claims
  const traceId = traceOf(record)
  const body = await readJson(request)
  record.body = body
  const base = parseSubmitBase(body, ['normalization', 'analysis'])
  if (!isRecord(body)) invalid()
  const parsed: ParsedAnalysis = { ...base, analysisOptions: parseAnalysisOptions(body.analysis) }
  assertContextMatches(parsed.context, claims, traceId)
  const key = recordKey(claims, parsed.idempotencyKey)
  const existingId = state.speech.analysisIdempotency.get(key)
  let saved = existingId === undefined ? undefined : state.speech.analyses.get(existingId)
  if (saved === undefined) {
    saved = newRecord(state, claims, parsed, new Date().toISOString())
    state.speech.analyses.set(saved.id, saved)
    state.speech.analysisIdempotency.set(key, saved.id)
  }
  if (state.dropSpeechResponseAfterCommit) {
    state.dropSpeechResponseAfterCommit = false
    request.socket.destroy()
    return
  }
  sendJson(response, 202, {
    contractVersion: VERSION,
    traceId,
    analysis: analysisView(saved, state.speech.analysisOutcome),
  })
}

function lookup(state: SimulatorState, claims: SimRequestClaims, id: string): SimAnalysisRecord {
  const found = state.speech.analyses.get(id)
  if (found === undefined || found.ownerNamespace !== claims.ownerNamespace) {
    throw new SimHttpError(404, 'SPEECH_NOT_FOUND')
  }
  return found
}

function applyScenarioStatus(record: SimAnalysisRecord, status: SimAnalysisStatus): void {
  const now = new Date().toISOString()
  record.status = status
  record.updatedAt = now
  if (status === 'normalizing' || status === 'analyzing' || status === 'succeeded') {
    record.error = null
    record.completedAt = status === 'succeeded' ? now : null
    return
  }
  record.error =
    status === 'failed' ? (record.scenario?.error ?? { code: 'SPEECH_FAILED', retryable: false }) : null
  record.completedAt = now
}

function complete(record: SimAnalysisRecord): void {
  if (record.status !== 'normalizing' && record.status !== 'analyzing') return
  applyScenarioStatus(record, 'succeeded')
}

function advanceScenario(record: SimAnalysisRecord): void {
  const scenario = record.scenario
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function handleGet(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  id: string,
): Promise<void> {
  const claims = authenticate(request, state, 'speech.read')
  record.claims = claims
  assertIdentityHeaders(request, claims)
  const saved = lookup(state, claims, id)
  if (state.speech.analysisDelayMs > 0) await wait(state.speech.analysisDelayMs)
  const failure = saved.scenario?.getFailure
  if (failure) {
    saved.scenario = saved.scenario ? { ...saved.scenario, getFailure: null } : saved.scenario
    throw new SimHttpError(failure.status, failure.code)
  }
  if (shouldAdvanceSpeechGet(claims, saved.status === 'analyzing', saved.scenario?.steps !== undefined)) {
    advanceScenario(saved)
  }
  sendJson(response, 200, {
    contractVersion: VERSION,
    traceId: traceOf(record),
    analysis: analysisView(saved, state.speech.analysisOutcome),
  })
}

function cancelRecord(saved: SimAnalysisRecord): void {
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
    analysis: analysisView(saved),
  })
}

function requireMethod(method: string, expected: string): void {
  if (method !== expected) throw new SimHttpError(405, 'METHOD_NOT_ALLOWED')
}

export async function handleAnalysisSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): Promise<void> {
  const method = request.method ?? 'GET'
  if (url.pathname === '/v1/speech/analyses') {
    requireMethod(method, 'POST')
    await handleSubmit(state, request, response, record)
    return
  }
  const detail = /^\/v1\/speech\/analyses\/([^/]+)$/u.exec(url.pathname)
  if (detail !== null) {
    requireMethod(method, 'GET')
    await handleGet(state, request, response, record, decodeId(detail[1] ?? ''))
    return
  }
  const cancel = /^\/v1\/speech\/analyses\/([^/]+)\/cancel$/u.exec(url.pathname)
  if (cancel !== null) {
    requireMethod(method, 'POST')
    await handleCancel(state, request, response, record, decodeId(cancel[1] ?? ''))
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}
