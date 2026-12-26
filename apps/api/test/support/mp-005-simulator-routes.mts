import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SIM005_VERSION,
  SimHttpError,
  type SimRequestClaims,
  type SimRequestRecord,
  type SimulatorState,
} from './mp-005-simulator-types.mts'
import {
  cancelInvocation,
  capabilityViews,
  invocationView,
  lookupInvocation,
  submitInvocation,
  type SimInvocationInput,
} from './mp-005-simulator-model.mts'
import {
  header,
  readJson,
  requireParts,
  sendJson,
  sendProblem,
  traceOf,
  writeSse,
  writeSseHeaders,
} from './mp-005-simulator-http.mts'
import { handleSimulatorAdmin } from './mp-005-simulator-admin-routes.mts'
import { assertIdentityHeaders, authenticate, forbidden } from './mp-005-simulator-auth.mts'
import { handleSpeechSimulatorRequest } from './mp-006-simulator-routes.mts'
import { handleStorageSimulatorRequest } from './mp-005-simulator-storage.mts'
import { handleUsageSimulatorRequest } from './mp-005-simulator-usage.mts'

const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const TRACE = /^[A-Za-z0-9._:-]{1,64}$/u
const SPEECH_PATH = /^\/v1\/speech\/(?:transcriptions|analyses|syntheses)(?:\/|$)/u
const SUBMIT_KEYS = [
  'contractVersion',
  'context',
  'purpose',
  'profileKey',
  'idempotencyKey',
  'parameters',
  'input',
]
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']

type TraceRef = { value: string }

type RouteContext = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly record: SimRequestRecord
  readonly trace: TraceRef
}

type ParsedContext = {
  clientId: string
  environment: string
  tenantId: string
  namespace: string
  actorId: string
  traceId: string
}

function invalid(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) invalid()
  return value
}

function requirePattern(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) invalid()
  return value
}

function parseContext(value: unknown): ParsedContext {
  if (!isRecord(value) || !exactKeys(value, CONTEXT_KEYS)) invalid()
  const context: ParsedContext = {
    clientId: requireString(value, 'clientId'),
    environment: requireString(value, 'environment'),
    tenantId: requireString(value, 'tenantId'),
    namespace: requireString(value, 'namespace'),
    actorId: requireString(value, 'actorId'),
    traceId: requireString(value, 'traceId'),
  }
  if (!TRACE.test(context.traceId)) invalid()
  return context
}

function parseSubmit(body: unknown): { context: ParsedContext; input: SimInvocationInput } {
  if (!isRecord(body) || !exactKeys(body, SUBMIT_KEYS)) invalid()
  if (body.contractVersion !== SIM005_VERSION) invalid()
  const context = parseContext(body.context)
  const input: SimInvocationInput = {
    purpose: requirePattern(body.purpose, PURPOSE),
    profileKey: requirePattern(body.profileKey, KEY),
    idempotencyKey: requirePattern(body.idempotencyKey, KEY),
    parameters: isRecord(body.parameters) ? body.parameters : invalid(),
    input: isRecord(body.input) ? body.input : invalid(),
  }
  return { context, input }
}

function assertContextMatches(context: ParsedContext, claims: SimRequestClaims): void {
  if (
    context.clientId !== claims.clientId ||
    context.environment !== claims.environment ||
    context.tenantId !== claims.tenantId ||
    context.namespace !== claims.ownerNamespace ||
    context.actorId !== claims.actorId
  ) {
    forbidden()
  }
}

function recordOf(
  state: SimulatorState,
  request: IncomingMessage,
  method: string,
  url: URL,
): SimRequestRecord {
  const record: SimRequestRecord = {
    method,
    path: url.pathname,
    search: url.search,
    traceHeader: header(request, 'x-trace-id'),
    headers: {
      tenantId: header(request, 'x-tenant-id'),
      namespace: header(request, 'x-namespace'),
      actorId: header(request, 'x-actor-id'),
      ...(header(request, 'x-catalog-client-id') === undefined
        ? {}
        : { catalogClientId: header(request, 'x-catalog-client-id') }),
    },
  }
  state.requests.push(record)
  return record
}

function handleCapabilities(ctx: RouteContext): void {
  const claims = authenticate(ctx.request, ctx.state, 'model.read')
  ctx.record.claims = claims
  const rawPurpose = ctx.url.searchParams.get('purpose')
  const purpose = rawPurpose === null ? undefined : requirePattern(rawPurpose, PURPOSE)
  const includeGeneration = ctx.url.searchParams.get('includeGeneration') === 'true'
  const profiles = capabilityViews(ctx.state, claims.ownerNamespace, purpose, includeGeneration)
  sendJson(ctx.response, 200, {
    contractVersion: SIM005_VERSION,
    traceId: ctx.trace.value,
    profiles,
  })
}

async function handleStream(ctx: RouteContext): Promise<void> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  const { context, input } = parseSubmit(body)
  ctx.trace.value = context.traceId
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertContextMatches(context, claims)
  const result = submitInvocation(ctx.state, claims, input, context.traceId, true)
  const invocation = result.invocation
  writeSseHeaders(ctx.response, context.traceId)
  if (!result.replayed) {
    const output = invocation.output
    const chunks = isRecord(output) && Array.isArray(output.chunks) ? output.chunks : []
    for (const chunk of chunks) {
      if (!isRecord(chunk)) continue
      writeSse(ctx.response, 'chunk', {
        contractVersion: SIM005_VERSION,
        traceId: context.traceId,
        invocationId: invocation.id,
        index: chunk.index,
        delta: chunk.delta,
      })
    }
  }
  writeSse(ctx.response, 'completed', {
    contractVersion: SIM005_VERSION,
    traceId: context.traceId,
    replayed: result.replayed,
    invocation: invocationView(invocation),
  })
  ctx.response.end()
}

function publishedProfile(state: SimulatorState, claims: SimRequestClaims, input: SimInvocationInput) {
  const profile = state.profiles.get(claims.ownerNamespace)?.get(input.profileKey)
  if (!profile) return null
  const version = profile.versions.find((item) => item.version === profile.publishedVersion)
  return { profile, version }
}

function failedSubmitModelId(found: ReturnType<typeof publishedProfile>, input: SimInvocationInput): string {
  return found?.version?.config.modelId ?? found?.profile?.draft.modelId ?? input.profileKey
}

function failedSubmitCredential(found: ReturnType<typeof publishedProfile>): string {
  return found?.version?.config.credentialAlias ?? found?.profile?.draft.credentialAlias ?? ''
}

function rejectSubmit(
  ctx: RouteContext,
  failure: { status: number; code: string },
  claims: SimRequestClaims,
  input: SimInvocationInput,
): void {
  const found = publishedProfile(ctx.state, claims, input)
  ctx.state.operations.push({
    kind: 'submit',
    invocationId: `inv_failed_${ctx.state.sequence + 1}`,
    modelId: failedSubmitModelId(found, input),
    configVersion: found?.profile?.publishedVersion ?? 0,
    credentialAlias: failedSubmitCredential(found),
    providerRequestId: null,
    outcome: 'failed',
  })
  sendProblem(ctx.response, failure.status, failure.code, ctx.trace.value, true)
}

async function handleSubmit(ctx: RouteContext): Promise<void> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  const { context, input } = parseSubmit(body)
  ctx.trace.value = context.traceId
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertContextMatches(context, claims)
  const failure = ctx.state.submitFailures.shift()
  if (failure) {
    rejectSubmit(ctx, failure, claims, input)
    return
  }
  const result = submitInvocation(ctx.state, claims, input, context.traceId)
  if (ctx.state.dropResponseAfterCommit) {
    ctx.state.dropResponseAfterCommit = false
    ctx.request.socket.destroy()
    return
  }
  const omitUsageId = ctx.state.omitNextSubmitUsageId
  ctx.state.omitNextSubmitUsageId = false
  const view = invocationView(result.invocation)
  sendJson(ctx.response, result.status, {
    contractVersion: SIM005_VERSION,
    traceId: context.traceId,
    replayed: result.replayed,
    invocation: omitUsageId ? { ...view, usageId: null } : view,
  })
}

function handleLookup(ctx: RouteContext): void {
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertIdentityHeaders(ctx.request, claims)
  const idempotencyKey = ctx.url.searchParams.get('idempotencyKey')
  if (idempotencyKey === null || !KEY.test(idempotencyKey)) invalid()
  const invocation = ctx.state.idempotency.get(`${claims.ownerNamespace}|${idempotencyKey}`)
  if (!invocation || invocation.ownerNamespace !== claims.ownerNamespace) {
    throw new SimHttpError(404, 'MODEL_INVOCATION_NOT_FOUND')
  }
  sendJson(ctx.response, 200, {
    contractVersion: SIM005_VERSION,
    traceId: ctx.trace.value,
    invocation: invocationView(invocation),
  })
}

function handleGet(ctx: RouteContext, invocationId: string): void {
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertIdentityHeaders(ctx.request, claims)
  const invocation = lookupInvocation(ctx.state, claims.ownerNamespace, invocationId)
  sendJson(ctx.response, 200, {
    contractVersion: SIM005_VERSION,
    traceId: ctx.trace.value,
    invocation: invocationView(invocation),
  })
}

async function handleCancel(ctx: RouteContext, invocationId: string): Promise<void> {
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertIdentityHeaders(ctx.request, claims)
  const body = await readJson(ctx.request)
  ctx.record.body = body
  if (!isRecord(body) || Object.keys(body).length !== 0) invalid()
  const invocation = cancelInvocation(ctx.state, claims.ownerNamespace, invocationId)
  sendJson(ctx.response, 202, {
    contractVersion: SIM005_VERSION,
    traceId: ctx.trace.value,
    invocation: invocationView(invocation),
  })
}

function isCapabilitiesRequest(method: string, parts: readonly string[]): boolean {
  return method === 'GET' && parts.length === 3 && parts[2] === 'capabilities'
}

function isSubmitRequest(method: string, parts: readonly string[]): boolean {
  return method === 'POST' && parts.length === 3 && parts[2] === 'invocations'
}

function isStreamRequest(method: string, parts: readonly string[]): boolean {
  return method === 'POST' && parts.length === 4 && parts[2] === 'invocations' && parts[3] === 'stream'
}

function isLookupRequest(method: string, parts: readonly string[]): boolean {
  return method === 'GET' && parts.length === 4 && parts[2] === 'invocations' && parts[3] === 'lookup'
}

function getInvocationId(method: string, parts: readonly string[]): string | undefined {
  if (method !== 'GET' || parts.length !== 4 || parts[2] !== 'invocations') return undefined
  return parts[3]
}

function cancelInvocationId(method: string, parts: readonly string[]): string | undefined {
  if (method !== 'POST' || parts.length !== 5 || parts[2] !== 'invocations' || parts[4] !== 'cancel') {
    return undefined
  }
  return parts[3]
}

function isAdminRequest(parts: readonly string[]): boolean {
  return parts.length >= 3 && (parts[2] === 'profiles' || parts[2] === 'credentials')
}

async function dispatchInvocation(
  ctx: RouteContext,
  method: string,
  parts: readonly string[],
): Promise<boolean> {
  if (isCapabilitiesRequest(method, parts)) {
    handleCapabilities(ctx)
    return true
  }
  if (isStreamRequest(method, parts)) {
    await handleStream(ctx)
    return true
  }
  if (isSubmitRequest(method, parts)) {
    await handleSubmit(ctx)
    return true
  }
  if (isLookupRequest(method, parts)) {
    handleLookup(ctx)
    return true
  }
  const invocationId = getInvocationId(method, parts)
  if (invocationId !== undefined) {
    handleGet(ctx, invocationId)
    return true
  }
  const cancelId = cancelInvocationId(method, parts)
  if (cancelId !== undefined) {
    await handleCancel(ctx, cancelId)
    return true
  }
  return false
}

async function dispatch(ctx: RouteContext): Promise<void> {
  const method = ctx.request.method ?? 'GET'
  if (handleUsageSimulatorRequest(ctx.state, ctx.request, ctx.response, ctx.url, ctx.record)) return
  if (SPEECH_PATH.test(ctx.url.pathname)) {
    await handleSpeechSimulatorRequest(ctx.state, ctx.request, ctx.response, ctx.url, ctx.record)
    return
  }
  if (await handleStorageSimulatorRequest(ctx.state, ctx.request, ctx.response, ctx.url, ctx.record)) {
    return
  }
  const parts = requireParts(ctx.url.pathname)
  if (await dispatchInvocation(ctx, method, parts)) return
  if (isAdminRequest(parts)) {
    await handleSimulatorAdmin(ctx, parts)
    return
  }
  throw new SimHttpError(404, 'NOT_FOUND')
}

export async function handleSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const method = request.method ?? 'GET'
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const record = recordOf(state, request, method, url)
  const trace: TraceRef = { value: traceOf(record) }
  const ctx: RouteContext = { state, request, response, url, record, trace }
  try {
    const failure = state.failures.shift()
    if (failure) {
      sendProblem(response, failure.status, failure.code, trace.value)
      return
    }
    if (state.override !== undefined) {
      const override = state.override
      state.override = undefined
      sendJson(response, override.status, override.body)
      return
    }
    if (SPEECH_PATH.test(url.pathname)) {
      const speechFailure = state.speechFailures.shift()
      if (speechFailure) {
        sendProblem(response, speechFailure.status, speechFailure.code, trace.value)
        return
      }
    }
    await dispatch(ctx)
  } catch (error) {
    if (error instanceof SimHttpError) {
      sendProblem(response, error.status, error.code, trace.value, error.retryable)
      return
    }
    sendProblem(response, 500, 'INTERNAL_ERROR', trace.value)
  }
}
