import { verify, type KeyObject } from 'node:crypto'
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
  writeSse,
  writeSseHeaders,
} from './mp-005-simulator-http.mts'

const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const TRACE = /^[A-Za-z0-9._:-]{1,64}$/u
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

function unauthenticated(): never {
  throw new SimHttpError(401, 'UNAUTHENTICATED')
}

function forbidden(): never {
  throw new SimHttpError(403, 'FORBIDDEN')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeSegment(part: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function bearerToken(request: IncomingMessage): string {
  const raw = header(request, 'authorization')
  if (raw === undefined || !raw.startsWith('Bearer ')) unauthenticated()
  const token = raw.slice(7).trim()
  if (token.length === 0) unauthenticated()
  return token
}

function tokenSegments(token: string): [string, string, string] {
  const parts = token.split('.')
  if (parts.length !== 3) unauthenticated()
  const [headerPart, payloadPart, signature] = parts
  if (!headerPart || !payloadPart || !signature) unauthenticated()
  return [headerPart, payloadPart, signature]
}

function verifyToken(signingInput: string, signature: string, publicKey: KeyObject): boolean {
  try {
    return verify(null, Buffer.from(signingInput, 'utf8'), publicKey, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

function parseTokenPayload(request: IncomingMessage, state: SimulatorState): Record<string, unknown> {
  const [headerPart, payloadPart, signature] = tokenSegments(bearerToken(request))
  const tokenHeader = decodeSegment(headerPart)
  const payload = decodeSegment(payloadPart)
  if (!tokenHeader || !payload) unauthenticated()
  if (tokenHeader.alg !== 'EdDSA' || tokenHeader.kid !== state.options.keyId) unauthenticated()
  const valid = verifyToken(`${headerPart}.${payloadPart}`, signature, state.options.publicKey)
  if (!valid) unauthenticated()
  return payload
}

function textClaim(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  if (typeof value !== 'string') unauthenticated()
  return value
}

function claimsOf(state: SimulatorState, payload: Record<string, unknown>): SimRequestClaims {
  const clientId = textClaim(payload, 'clientId')
  const environment = textClaim(payload, 'environment')
  const tenantId = textClaim(payload, 'tenantId')
  const ownerNamespace = textClaim(payload, 'ownerNamespace')
  const actorId = textClaim(payload, 'actorId')
  const scope = textClaim(payload, 'scope')
  if (payload.iss !== state.options.issuer || payload.aud !== state.options.audience) unauthenticated()
  if (
    clientId !== state.options.clientId ||
    environment !== state.options.environment ||
    tenantId !== state.options.tenantId
  ) {
    unauthenticated()
  }
  if (actorId.length === 0 || ownerNamespace.length === 0) forbidden()
  return { clientId, environment, tenantId, ownerNamespace, actorId, scope }
}

function authenticate(
  request: IncomingMessage,
  state: SimulatorState,
  requiredScope: 'model.read' | 'model.execute',
): SimRequestClaims {
  const claims = claimsOf(state, parseTokenPayload(request, state))
  const scopes = claims.scope.split(/\s+/u).filter((item) => item.length > 0)
  const baseScopes = state.options.baseScope.split(/\s+/u).filter((item) => item.length > 0)
  if (!baseScopes.every((item) => scopes.includes(item)) || !scopes.includes(requiredScope)) {
    forbidden()
  }
  return claims
}

function assertIdentityHeaders(request: IncomingMessage, claims: SimRequestClaims): void {
  if (
    header(request, 'x-tenant-id') !== claims.tenantId ||
    header(request, 'x-namespace') !== claims.ownerNamespace ||
    header(request, 'x-actor-id') !== claims.actorId
  ) {
    forbidden()
  }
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

function traceOf(record: SimRequestRecord): string {
  return record.traceHeader !== undefined && TRACE.test(record.traceHeader)
    ? record.traceHeader
    : 'trace-unavailable'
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
  const profiles = capabilityViews(ctx.state, claims.ownerNamespace, purpose)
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

async function handleSubmit(ctx: RouteContext): Promise<void> {
  const body = await readJson(ctx.request)
  ctx.record.body = body
  const { context, input } = parseSubmit(body)
  ctx.trace.value = context.traceId
  const claims = authenticate(ctx.request, ctx.state, 'model.execute')
  ctx.record.claims = claims
  assertContextMatches(context, claims)
  const result = submitInvocation(ctx.state, claims, input, context.traceId)
  sendJson(ctx.response, result.status, {
    contractVersion: SIM005_VERSION,
    traceId: context.traceId,
    replayed: result.replayed,
    invocation: invocationView(result.invocation),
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

async function dispatch(ctx: RouteContext): Promise<void> {
  const method = ctx.request.method ?? 'GET'
  const parts = requireParts(ctx.url.pathname)
  if (isCapabilitiesRequest(method, parts)) {
    handleCapabilities(ctx)
    return
  }
  if (isStreamRequest(method, parts)) {
    await handleStream(ctx)
    return
  }
  if (isSubmitRequest(method, parts)) {
    await handleSubmit(ctx)
    return
  }
  const invocationId = getInvocationId(method, parts)
  if (invocationId !== undefined) {
    handleGet(ctx, invocationId)
    return
  }
  const cancelId = cancelInvocationId(method, parts)
  if (cancelId !== undefined) {
    await handleCancel(ctx, cancelId)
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
    await dispatch(ctx)
  } catch (error) {
    if (error instanceof SimHttpError) {
      sendProblem(response, error.status, error.code, trace.value, error.retryable)
      return
    }
    sendProblem(response, 500, 'INTERNAL_ERROR', trace.value)
  }
}
