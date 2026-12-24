import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SimHttpError,
  type SimRequestClaims,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import { readJson, sendJson, sendProblem } from './mp-005-simulator-http.mts'
import { authenticateSimulator, assertSimulatorIdentityHeaders, simulatorTraceOf } from './simulator-auth.mts'
import type { SimSpeechNormalization, SimSpeechRecord, SimSpeechSource } from './mp-006-simulator-types.mts'
import { speechView } from './mp-006-simulator-view.mts'

const VERSION = '0.1.0'
const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']
const GRANT_KEYS = ['url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion']

type ParsedSubmit = {
  readonly context: Record<string, string>
  readonly idempotencyKey: string
  readonly source: SimSpeechSource
  readonly normalization: SimSpeechNormalization
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
}

function invalid(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(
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

function pattern(value: unknown, regex: RegExp): string {
  if (typeof value !== 'string' || !regex.test(value)) invalid()
  return value
}

function parseContext(value: unknown): Record<string, string> {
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

function parseGrant(value: unknown): SimSpeechSource {
  if (!isRecord(value) || !exactKeys(value, GRANT_KEYS)) invalid()
  const url = text(value.url)
  const expiresAt = text(value.expiresAt)
  if (Number.isNaN(Date.parse(expiresAt))) invalid()
  const sha256 = pattern(value.sha256, SHA256)
  const byteSize = value.byteSize
  if (typeof byteSize !== 'number' || !Number.isSafeInteger(byteSize) || byteSize < 1) invalid()
  const objectVersion = text(value.objectVersion)
  return { url, expiresAt, sha256, byteSize, objectVersion }
}

function parseSubmit(body: unknown): ParsedSubmit {
  if (
    !isRecord(body) ||
    !exactKeys(
      body,
      ['contractVersion', 'context', 'idempotencyKey', 'source', 'model'],
      ['normalization'],
    ) ||
    body.contractVersion !== VERSION
  ) {
    invalid()
  }
  const context = parseContext(body.context)
  const idempotencyKey = pattern(body.idempotencyKey, KEY)
  if (!isRecord(body.source) || !exactKeys(body.source, ['readGrant'])) invalid()
  const source = parseGrant(body.source.readGrant)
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

function assertContextMatches(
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
    throw new SimHttpError(403, 'FORBIDDEN')
  }
}

function recordKey(claims: SimRequestClaims, idempotencyKey: string): string {
  return `${claims.ownerNamespace}:${idempotencyKey}`
}

function newRecord(
  state: SimulatorState,
  claims: SimRequestClaims,
  parsed: ParsedSubmit,
  now: string,
): SimSpeechRecord {
  state.speech.sequence += 1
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
    status: 'transcribing',
    cancelRequested: false,
    error: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  }
}

async function handleSubmit(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
): Promise<void> {
  const claims = authenticateSimulator(request, state.options, 'speech.execute')
  record.claims = claims
  const traceId = simulatorTraceOf(record.traceHeader)
  const body = await readJson(request)
  record.body = body
  const parsed = parseSubmit(body)
  assertContextMatches(parsed.context, claims, traceId)
  const key = recordKey(claims, parsed.idempotencyKey)
  const existingId = state.speech.idempotency.get(key)
  let saved = existingId === undefined ? undefined : state.speech.records.get(existingId)
  if (saved === undefined) {
    saved = newRecord(state, claims, parsed, new Date().toISOString())
    state.speech.records.set(saved.id, saved)
    state.speech.idempotency.set(key, saved.id)
  }
  sendJson(response, 202, {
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

function complete(record: SimSpeechRecord): void {
  if (record.status !== 'transcribing') return
  const now = new Date().toISOString()
  record.status = 'succeeded'
  record.updatedAt = now
  record.completedAt = now
}

function handleGet(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  id: string,
): void {
  const claims = authenticateSimulator(request, state.options, 'speech.read')
  record.claims = claims
  assertSimulatorIdentityHeaders(request, claims)
  const saved = lookup(state, claims, id)
  complete(saved)
  sendJson(response, 200, {
    contractVersion: VERSION,
    traceId: simulatorTraceOf(record.traceHeader),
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
  const claims = authenticateSimulator(request, state.options, 'speech.execute')
  record.claims = claims
  assertSimulatorIdentityHeaders(request, claims)
  const body = await readJson(request)
  record.body = body
  if (!isRecord(body) || Object.keys(body).length !== 0) invalid()
  const saved = lookup(state, claims, id)
  cancelRecord(saved)
  sendJson(response, 200, {
    contractVersion: VERSION,
    traceId: simulatorTraceOf(record.traceHeader),
    transcription: speechView(saved, state.speech),
  })
}

function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new SimHttpError(400, 'INVALID_REQUEST')
  }
}

export async function handleSpeechSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): Promise<void> {
  const method = request.method ?? 'GET'
  const traceId = simulatorTraceOf(record.traceHeader)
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

async function routeSpeech(ctx: SpeechRouteInput): Promise<void> {
  const { state, request, response, url, record, method } = ctx
  if (url.pathname === '/v1/speech/transcriptions') {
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
  throw new SimHttpError(404, 'NOT_FOUND')
}
