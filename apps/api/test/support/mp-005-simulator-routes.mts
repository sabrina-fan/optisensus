import { validateInvocationModes } from './mp-005-simulator-modes.mts'
import { KEY, invalid, isRecord, patternOf } from './mp-005-simulator-fields.mts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  SIM005_VERSION,
  SimHttpError,
  type SimInvocationInput,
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
  resolveSubmission,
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
import { PURPOSE, parseSubmit, assertContextMatches } from './mp-005-simulator-submit.mts'
import { assertIdentityHeaders, authenticate } from './mp-005-simulator-auth.mts'
import { handleSpeechSimulatorRequest } from './mp-006-simulator-routes.mts'
import { handleStorageSimulatorRequest } from './mp-005-simulator-storage.mts'
import { handleUsageSimulatorRequest } from './mp-005-simulator-usage.mts'

const SPEECH_PATH = /^\/v1\/speech\/(?:transcriptions|analyses|syntheses)(?:\/|$)/u
type TraceRef = { value: string }

type RouteContext = {
  readonly state: SimulatorState
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly record: SimRequestRecord
  readonly trace: TraceRef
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
  const purpose = rawPurpose === null ? undefined : patternOf(rawPurpose, PURPOSE)
  const includeGeneration = ctx.url.searchParams.get('includeGeneration') === 'true'
  const profiles = capabilityViews(ctx.state, claims.ownerNamespace, purpose, includeGeneration)
  sendJson(ctx.response, 200, {
    contractVersion: videoVersion(ctx),
    traceId: ctx.trace.value,
    profiles,
  })
}

async function handleStream(ctx: RouteContext): Promise<void> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  requireWriteVersion(ctx, body)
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
        contractVersion: videoVersion(ctx),
        traceId: context.traceId,
        invocationId: invocation.id,
        index: chunk.index,
        delta: chunk.delta,
      })
    }
  }
  writeSse(ctx.response, 'completed', {
    contractVersion: videoVersion(ctx),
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

function costFor(ctx: RouteContext, body: unknown) {
  return isRecord(body) && typeof body.profileKey === 'string'
    ? ctx.state.prices.get(body.profileKey)
    : undefined
}
async function handleSubmit(ctx: RouteContext, quote = false): Promise<void> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  requireWriteVersion(ctx, body)
  const cost = costFor(ctx, body)
  const { context, input } = parseSubmit(body, quote ? undefined : cost?.profileKey)
  ctx.trace.value = context.traceId
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertContextMatches(context, claims)
  if (quote) {
    if (!cost || cost.profileKey !== input.profileKey) throw new SimHttpError(404, 'NOT_FOUND')
    validateInvocationModes(input.input, false)
    resolveSubmission(ctx.state, claims, input)
    sendJson(ctx.response, 200, {
      contractVersion: videoVersion(ctx),
      traceId: context.traceId,
      quote: {
        priceSource: cost.priceSource,
        priceVersion: cost.priceVersion,
        estimatedCny: cost.estimatedCny,
      },
    })
    return
  }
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
    contractVersion: videoVersion(ctx),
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
  const failure = ctx.state.lookupFailures.shift()
  if (failure) throw new SimHttpError(failure.status, failure.code)
  const invocation = ctx.state.idempotency.get(`${claims.ownerNamespace}|${idempotencyKey}`)
  if (!invocation || invocation.ownerNamespace !== claims.ownerNamespace) {
    throw new SimHttpError(404, 'MODEL_INVOCATION_NOT_FOUND')
  }
  sendJson(ctx.response, 200, {
    contractVersion: videoVersion(ctx),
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
    contractVersion: videoVersion(ctx),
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
    contractVersion: videoVersion(ctx),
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
  if (ctx.state.prices.size && method === 'POST' && ctx.url.pathname === '/v1/models/cost/quote') {
    await handleSubmit(ctx, true)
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
  if (isAdminRequest(parts) || ctx.url.pathname === '/v1/models/cost/prices') {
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
  url.pathname = url.pathname.replace(/^\/v1\/models\/v0\.9\//u, '/v1/models/')
  const trace: TraceRef = { value: traceOf(record) }
  const ctx: RouteContext = { state, request, response, url, record, trace }
  try {
    const failure = state.failures.shift()
    if (failure) {
      sendProblem(response, failure.status, failure.code, trace.value)
      return
    }
    // 合成的受理回执只属于提交，不能被送单前的能力复核消费。
    if (state.override !== undefined && appliesTo(state.override.status, url)) {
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

function appliesTo(status: number, url: URL) {
  return status !== 202 || !url.pathname.endsWith('/capabilities')
}

function videoVersion(ctx: RouteContext) {
  return ctx.record.path.startsWith('/v1/models/v0.9/') ? '0.9.0' : SIM005_VERSION
}

function requireWriteVersion(ctx: RouteContext, body: unknown) {
  if (isRecord(body) && body.contractVersion === '0.9.0' && videoVersion(ctx) === SIM005_VERSION) invalid()
}
