import {
  MP003_CONTRACT,
  MP003_V1_CONTRACT,
  MP003_V3_CONTRACT,
  MP003_V3_2_CONTRACT,
  requestSemanticDigest,
  validateFrameRequestV2,
  validateJobRequestV3,
  type FrameRequestV2,
  type JobRequestV3,
  type TrimJobRequestV32,
} from '../../src/mp-003-contract.ts'
import { normalizedForValidation } from './mp-003-simulator-grants.mts'
import { rejectHttp, type SimulatorHttp } from './mp-003-simulator-http.mts'
import {
  createExecutionRecord,
  normalizeV1Request,
  v1View,
  v2View,
  v3View,
} from './mp-003-simulator-model.mts'
import {
  checkContext,
  executionCallerCheck,
  isRecord,
  keyOf,
  sendJson,
  sendProblem,
} from './mp-003-simulator-shared.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import { applyTranscodeFixture } from './mp-003-simulator-transcode.mts'
import { applyDeriveFixture, authorizedJob, requiresDerivedWrite } from './mp-003-simulator-derive.mts'
import { applyFrameFixture } from './mp-003-simulator-frame.mts'
import type { Row, SimulatedExecution, SimulatedRequest } from './mp-003-simulator-types.mts'

type SubmitParse =
  | { readonly ok: true; readonly request: SimulatedRequest }
  | { readonly ok: false; readonly code: 'INVALID_REQUEST' | 'UNSUPPORTED_CONTRACT_VERSION' }

type LookupParse =
  | { readonly ok: true; readonly context: Row; readonly idempotencyKey: string; readonly operation: string }
  | { readonly ok: false; readonly code: 'INVALID_REQUEST' | 'UNSUPPORTED_CONTRACT_VERSION' }

const MEDIA_V3_OPERATIONS = [
  'media.audio-extract',
  'media.crop',
  'media.transcode',
  'media.concat',
  'media.trim',
] as const

function parseSubmitV2(body: Row, allowLoopbackHttpGrants: boolean): SubmitParse {
  if (body.contractVersion !== MP003_CONTRACT.version) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  const validationInput = normalizedForValidation(body, allowLoopbackHttpGrants)
  if (validateFrameRequestV2(validationInput).length > 0) return { ok: false, code: 'INVALID_REQUEST' }
  return { ok: true, request: body as unknown as FrameRequestV2 }
}

function jobVersion(body: Row) {
  return body.operation === 'media.trim' ? MP003_V3_2_CONTRACT.version : MP003_V3_CONTRACT.version
}

function parseSubmitV3(body: Row, allowLoopbackHttpGrants: boolean): SubmitParse {
  if (body.contractVersion !== jobVersion(body)) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  const validationInput = normalizedForValidation(body, allowLoopbackHttpGrants)
  if (validateJobRequestV3(validationInput).length > 0) return { ok: false, code: 'INVALID_REQUEST' }
  return { ok: true, request: body as unknown as JobRequestV3 | TrimJobRequestV32 }
}

function parseSubmitBody(
  body: unknown,
  version: 'v1' | 'v2' | 'v3',
  allowLoopbackHttpGrants = false,
): SubmitParse {
  if (!isRecord(body)) return { ok: false, code: 'INVALID_REQUEST' }
  if (version === 'v3') return parseSubmitV3(body, allowLoopbackHttpGrants)
  if (version === 'v2') return parseSubmitV2(body, allowLoopbackHttpGrants)
  if (body.contractVersion !== MP003_V1_CONTRACT.version) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  const normalized = normalizeV1Request(body)
  return normalized === undefined ? { ok: false, code: 'INVALID_REQUEST' } : { ok: true, request: normalized }
}

function respondSubmitFault(ctx: SimulatorHttp): boolean {
  const injected = ctx.state.faults.submitStatuses.shift()
  if (injected !== undefined) {
    ctx.state.log('POST', ctx.path, injected.status, ctx.body, ctx.request)
    sendProblem(ctx.response, injected.status, injected.code, injected.retryable)
    return true
  }
  if (ctx.state.faults.rateLimitRemaining > 0) {
    ctx.state.faults.rateLimitRemaining -= 1
    rejectHttp(ctx, 429, 'RATE_LIMITED', true)
    return true
  }
  return false
}

function replayExisting(ctx: SimulatorHttp, existing: SimulatedExecution, digest: string): void {
  if (existing.requestDigest !== digest) {
    rejectHttp(ctx, 409, 'IDEMPOTENCY_CONFLICT')
    return
  }
  if (
    !requiresDerivedWrite(ctx.state, existing.request) &&
    ctx.state.lostGrants.delete(existing.executionId)
  ) {
    ctx.state.appendEvent(existing, 'grants_rebound', { idempotencyKey: existing.idempotencyKey })
  }
  ctx.state.log('POST', ctx.path, 202, ctx.body, ctx.request)
  sendJson(ctx.response, 202, { executionId: existing.executionId })
}

async function delaySubmit(ctx: SimulatorHttp): Promise<void> {
  const milliseconds = ctx.state.faults.submitDelays.shift()
  if (milliseconds === undefined || milliseconds <= 0) return
  await new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function persistExecution(
  state: SimulatorState,
  request: SimulatedRequest,
  digest: string,
): SimulatedExecution {
  const execution = createExecutionRecord(request, digest, new Date().toISOString())
  state.appendEvent(execution, 'accepted', { status: 'queued', traceId: request.context.traceId })
  state.executions.set(execution.executionId, execution)
  return execution
}

function scopeKeyOf(context: Row, idempotencyKey: string, operation = 'media.frame'): string {
  return keyOf({
    clientId: String(context.clientId),
    environment: typeof context.environment === 'string' ? context.environment : '',
    tenantId: String(context.tenantId),
    ownerNamespace: String(context.namespace),
    operation,
    idempotencyKey,
  })
}

function dropSubmit(ctx: SimulatorHttp): void {
  ctx.state.log('POST', ctx.path, 'dropped', ctx.body, ctx.request)
  ctx.request.socket.destroy()
}

export async function handleSubmit(ctx: SimulatorHttp, version: 'v1' | 'v2' | 'v3'): Promise<void> {
  const caller = executionCallerCheck(ctx.request)
  if (!caller.ok) {
    rejectHttp(ctx, caller.status, caller.code)
    return
  }
  const parsed = parseSubmitBody(ctx.body, version, ctx.state.allowLoopbackHttpGrants)
  if (!parsed.ok) {
    rejectHttp(ctx, 400, parsed.code)
    return
  }
  const normalized = parsed.request
  if (!authorizedJob(ctx.state, normalized, caller.claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  if (respondSubmitFault(ctx)) return
  const scopeKey = scopeKeyOf(
    normalized.context as unknown as Row,
    normalized.idempotencyKey,
    normalized.operation,
  )
  const digest = requestSemanticDigest(normalized)
  const drop = ctx.state.faults.submitDrop.shift()
  if (drop === 'timeout-before-persist') {
    ctx.state.log('POST', ctx.path, 'dropped', ctx.body, ctx.request)
    return
  }
  if (drop === 'before-persist') {
    dropSubmit(ctx)
    return
  }
  const hold = ctx.state.faults.holdNextSubmitBeforePersist
  delete ctx.state.faults.holdNextSubmitBeforePersist
  if (hold !== undefined) await hold()
  const existingId = ctx.state.byKey.get(scopeKey)
  if (existingId !== undefined) {
    replayExisting(ctx, ctx.state.executions.get(existingId)!, digest)
    return
  }
  const execution = persistExecution(ctx.state, normalized, digest)
  ctx.state.byKey.set(scopeKey, execution.executionId)
  await applyTranscodeFixture(ctx.state, execution)
  await applyFrameFixture(ctx.state, execution)
  await applyDeriveFixture(ctx.state, execution)
  if (drop === 'after-persist') {
    dropSubmit(ctx)
    return
  }
  await delaySubmit(ctx)
  ctx.state.log('POST', ctx.path, 202, ctx.body, ctx.request)
  sendJson(ctx.response, 202, { executionId: execution.executionId })
}

function parseLookupV2(body: Row): LookupParse {
  const allowed = ['contractVersion', 'context', 'idempotencyKey', 'operation']
  const present = allowed.every((key) => Object.hasOwn(body, key))
  if (!present || Object.keys(body).some((key) => !allowed.includes(key))) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  if (body.contractVersion !== MP003_CONTRACT.version) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  if (body.operation !== 'media.frame' || !isRecord(body.context)) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  return { ok: true, context: body.context, idempotencyKey: body.idempotencyKey, operation: 'media.frame' }
}

function parseLookupV1(body: Row): LookupParse {
  const required = ['contractVersion', 'context', 'idempotencyKey']
  const present = required.every((key) => Object.hasOwn(body, key))
  if (!present || Object.keys(body).some((key) => !required.includes(key))) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  if (body.contractVersion !== MP003_V1_CONTRACT.version) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  if (
    !isRecord(body.context) ||
    typeof body.idempotencyKey !== 'string' ||
    body.idempotencyKey.length === 0
  ) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  return { ok: true, context: body.context, idempotencyKey: body.idempotencyKey, operation: 'media.frame' }
}

function parseLookupV3(body: Row): LookupParse {
  const allowed = ['contractVersion', 'context', 'idempotencyKey', 'operation']
  const present = allowed.every((key) => Object.hasOwn(body, key))
  if (!present || Object.keys(body).some((key) => !allowed.includes(key))) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  if (body.contractVersion !== jobVersion(body)) {
    return { ok: false, code: 'UNSUPPORTED_CONTRACT_VERSION' }
  }
  if (
    typeof body.operation !== 'string' ||
    !(MEDIA_V3_OPERATIONS as readonly string[]).includes(body.operation) ||
    !isRecord(body.context) ||
    typeof body.idempotencyKey !== 'string' ||
    body.idempotencyKey.length === 0
  ) {
    return { ok: false, code: 'INVALID_REQUEST' }
  }
  return {
    ok: true,
    context: body.context,
    idempotencyKey: body.idempotencyKey,
    operation: body.operation,
  }
}

function parseLookupBody(body: unknown, version: 'v1' | 'v2' | 'v3'): LookupParse {
  if (!isRecord(body)) return { ok: false, code: 'INVALID_REQUEST' }
  if (version === 'v3') return parseLookupV3(body)
  return version === 'v2' ? parseLookupV2(body) : parseLookupV1(body)
}

function respondLookupFault(ctx: SimulatorHttp): boolean {
  const fault = ctx.state.faults.lookupFaults.shift() ?? ctx.state.faults.lookupAlways
  if (fault === undefined) return false
  if (fault === 'timeout') {
    dropSubmit(ctx)
    return true
  }
  if (fault === '404') {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return true
  }
  rejectHttp(ctx, 503, 'UNAVAILABLE', true)
  return true
}

function sendLookupMissing(ctx: SimulatorHttp, version: 'v1' | 'v2' | 'v3'): void {
  if (version === 'v1') {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  ctx.state.log('POST', ctx.path, 204, ctx.body, ctx.request)
  sendJson(ctx.response, 204)
}

function lookupViewOf(execution: SimulatedExecution, version: 'v1' | 'v2' | 'v3'): unknown {
  if (version === 'v3') return v3View(execution)
  if (version === 'v2') return v2View(execution)
  return v1View(execution)
}

export function handleLookup(ctx: SimulatorHttp, version: 'v1' | 'v2' | 'v3'): void {
  const caller = executionCallerCheck(ctx.request)
  if (!caller.ok) {
    rejectHttp(ctx, caller.status, caller.code)
    return
  }
  const parsed = parseLookupBody(ctx.body, version)
  if (!parsed.ok) {
    rejectHttp(ctx, 400, parsed.code)
    return
  }
  if (!checkContext(parsed.context, caller.claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  if (respondLookupFault(ctx)) return
  const executionId = ctx.state.byKey.get(scopeKeyOf(parsed.context, parsed.idempotencyKey, parsed.operation))
  const execution = executionId === undefined ? undefined : ctx.state.executions.get(executionId)
  if (execution === undefined) {
    sendLookupMissing(ctx, version)
    return
  }
  if (!authorizedJob(ctx.state, execution.request, caller.claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  sendJson(ctx.response, 200, lookupViewOf(execution, version))
}
