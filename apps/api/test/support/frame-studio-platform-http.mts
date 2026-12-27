import type { IncomingMessage, ServerResponse } from 'node:http'
import { MP003_CONTRACT, MP003_PATHS, MP003_V3_PATHS } from '../../src/mp-003-contract.ts'
import { appendEvent, contextMatches, keyOf, verifyToken, viewOf } from './frame-studio-platform-auth.mts'
import { handleSubmit } from './frame-studio-platform-execution.mts'
import { isRecord, readJson, sendJson, sendProblem } from './frame-studio-platform-http-utils.mts'
import { proxyToAssets } from './frame-studio-platform-http-proxy.mts'
import { handleProbe } from './frame-studio-platform-probe.mts'
import type { Claims, ExecutionRecord, MediaContext, PlatformState } from './frame-studio-platform-state.mts'

function handleExecutionLookup(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  body: Record<string, unknown> | undefined,
): void {
  const claims = verifyToken(state, request, 'media.execute')
  if (claims === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  if (
    body === undefined ||
    body.contractVersion !== MP003_CONTRACT.version ||
    body.operation !== 'media.frame' ||
    typeof body.idempotencyKey !== 'string' ||
    !isRecord(body.context)
  ) {
    sendProblem(response, 400, 'INVALID_REQUEST')
    return
  }
  const context = body.context as MediaContext
  if (!contextMatches(claims, context)) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  state.lookupKeys.push(body.idempotencyKey)
  const id = state.byKey.get(keyOf(claims, context, body.idempotencyKey, 'media.frame'))
  if (id === undefined) {
    response.writeHead(204)
    response.end()
    return
  }
  sendJson(response, 200, viewOf(state.executions.get(id)!))
}

function executionForRequest(state: PlatformState, request: IncomingMessage): Claims | null {
  return verifyToken(state, request, 'media.execute')
}

function handleExecutionGet(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  executionId: string,
): void {
  if (executionForRequest(state, request) === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const execution = state.executions.get(executionId)
  if (execution === undefined) {
    sendProblem(response, 404, 'NOT_FOUND')
    return
  }
  sendJson(response, 200, viewOf(execution))
}

function handleExecutionEvents(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  executionId: string,
  url: URL,
): void {
  const claims = verifyToken(state, request, 'media.execute')
  if (claims === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const execution = state.executions.get(executionId)
  if (execution === undefined) {
    sendProblem(response, 404, 'NOT_FOUND')
    return
  }
  const rawAfter = url.searchParams.get('after') ?? '0'
  const after = /^\d+$/u.test(rawAfter) ? Number(rawAfter) : 0
  sendJson(response, 200, { events: execution.events.filter((event) => event.seq > after) })
}

function handleExecutionCancel(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  executionId: string,
): void {
  if (executionForRequest(state, request) === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const execution = state.executions.get(executionId)
  if (execution === undefined) {
    sendProblem(response, 404, 'NOT_FOUND')
    return
  }
  if (execution.status !== 'succeeded' && execution.status !== 'failed' && execution.status !== 'cancelled') {
    execution.cancelRequested = true
    if (!state.cancelHold) {
      execution.status = 'cancelled'
      execution.usageState = 'released'
      appendEvent(execution, 'cancelled', { attemptId: null })
    }
  }
  sendJson(response, 202, { executionId })
}

type RenewPayload = { readonly context: unknown; readonly transfer: unknown }
type ReadGrant = ExecutionRecord['request']['transfer']['readGrants'][number]

function renewClaims(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
): Claims | undefined {
  const claims = verifyToken(state, request, 'media.execute')
  if (claims === null) sendProblem(response, 403, 'FORBIDDEN')
  return claims ?? undefined
}

function renewBody(
  response: ServerResponse,
  body: Record<string, unknown> | undefined,
): RenewPayload | undefined {
  if (body === undefined || body.contractVersion !== MP003_CONTRACT.version) {
    sendProblem(response, 400, 'INVALID_REQUEST')
    return undefined
  }
  return { context: body.context, transfer: body.transfer }
}

function renewExecution(
  state: PlatformState,
  response: ServerResponse,
  executionId: string,
): ExecutionRecord | undefined {
  const execution = state.executions.get(executionId)
  if (execution === undefined) {
    sendProblem(response, 404, 'NOT_FOUND')
    return undefined
  }
  if (execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled') {
    sendProblem(response, 409, 'EXECUTION_TERMINAL')
    return undefined
  }
  return execution
}

function futureIso(value: string): boolean {
  const ms = Date.parse(value)
  return Number.isFinite(ms) && ms > Date.now()
}

function grantUrlText(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\/\S+$/u.test(value)
}

function readGrantMatches(raw: unknown, expected: ReadGrant): boolean {
  if (!isRecord(raw)) return false
  if (raw.objectVersion !== expected.objectVersion) return false
  if (raw.sha256 !== expected.sha256) return false
  if (raw.byteSize !== expected.byteSize) return false
  if (!grantUrlText(raw.url)) return false
  if (typeof raw.expiresAt !== 'string') return false
  return futureIso(raw.expiresAt)
}

function validReadGrants(readGrants: unknown[], stored: ExecutionRecord['request']['transfer']): boolean {
  return (
    readGrants.length === stored.readGrants.length &&
    readGrants.every((raw, index) => readGrantMatches(raw, stored.readGrants[index]!))
  )
}

function renewTransferParts(transfer: unknown):
  | {
      readonly writeGrant: Record<string, unknown>
      readonly readGrants: unknown[]
      readonly expiresAt: string
    }
  | undefined {
  if (!isRecord(transfer)) return undefined
  const writeGrant = isRecord(transfer.writeGrant) ? transfer.writeGrant : undefined
  const readGrants = Array.isArray(transfer.readGrants) ? transfer.readGrants : undefined
  if (writeGrant === undefined || readGrants === undefined) return undefined
  const expiresAt = typeof writeGrant.expiresAt === 'string' ? writeGrant.expiresAt : undefined
  if (expiresAt === undefined) return undefined
  return { writeGrant, readGrants, expiresAt }
}

function applyRenewTransfer(execution: ExecutionRecord, transfer: unknown): string | undefined {
  const parts = renewTransferParts(transfer)
  if (parts === undefined) return undefined
  const stored = execution.request.transfer
  if (!validReadGrants(parts.readGrants, stored) || !futureIso(parts.expiresAt)) return undefined
  const write = parts.writeGrant
  if (
    !grantUrlText(write.url) ||
    write.contentType !== stored.writeGrant.contentType ||
    write.maxBytes !== stored.writeGrant.maxBytes
  ) {
    return undefined
  }
  stored.writeGrant.url = write.url
  stored.writeGrant.expiresAt = parts.expiresAt
  for (const [index, grant] of stored.readGrants.entries()) {
    const incoming = parts.readGrants[index] as Record<string, unknown>
    grant.url = incoming.url as string
    grant.expiresAt = parts.expiresAt
  }
  return parts.expiresAt
}

function handleExecutionRenew(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  executionId: string,
  body: Record<string, unknown> | undefined,
): void {
  const claims = renewClaims(state, request, response)
  if (claims === undefined) return
  const payload = renewBody(response, body)
  if (payload === undefined) return
  const execution = renewExecution(state, response, executionId)
  if (execution === undefined) return
  if (!isRecord(payload.context) || !contextMatches(claims, payload.context as MediaContext)) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const expiresAt = applyRenewTransfer(execution, payload.transfer)
  if (expiresAt === undefined) {
    sendProblem(response, 409, 'RENEWAL_INVALID')
    return
  }
  sendJson(response, 200, { executionId, authorizationExpiresAt: expiresAt })
}

function handleUsage(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  usageId: string,
  detail: boolean,
): void {
  const claims = verifyToken(state, request, 'media.execute')
  if (claims === null) {
    sendProblem(response, 403, 'FORBIDDEN')
    return
  }
  const execution = [...state.executions.values()].find((entry) => entry.usageId === usageId)
  if (execution === undefined || execution.request.context.namespace !== claims.ownerNamespace) {
    sendProblem(response, 404, 'NOT_FOUND')
    return
  }
  const base = {
    usageId,
    executionId: execution.executionId,
    assetVersionId: execution.assetVersionId,
    state: execution.usageState,
    quantity: execution.usageState === 'settled' ? 1 : 0,
  }
  sendJson(response, 200, detail ? { ...base, receipts: [], totals: execution.usageTotals } : base)
}

async function dispatchV3(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  path: string,
): Promise<boolean> {
  if (method === 'POST' && path === MP003_V3_PATHS.probe) {
    await handleProbe(state, request, response, await readJson(request))
    return true
  }
  if (method === 'POST' && path === MP003_PATHS.submit) {
    await handleSubmit(state, request, response, await readJson(request))
    return true
  }
  if (method === 'POST' && path === MP003_PATHS.lookup) {
    handleExecutionLookup(state, request, response, await readJson(request))
    return true
  }
  return false
}

async function dispatchExecution(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  url: URL,
): Promise<boolean> {
  const match = /^\/v2\/executions\/([^/]+)(?:\/(events|cancel|renew))?$/u.exec(url.pathname)
  if (match === null) return false
  const executionId = decodeURIComponent(match[1]!)
  const action = match[2]
  if (action === undefined && method === 'GET') {
    handleExecutionGet(state, request, response, executionId)
  } else if (action === 'events' && method === 'GET') {
    handleExecutionEvents(state, request, response, executionId, url)
  } else if (action === 'cancel' && method === 'POST') {
    handleExecutionCancel(state, request, response, executionId)
  } else if (action === 'renew' && method === 'POST') {
    handleExecutionRenew(state, request, response, executionId, await readJson(request))
  } else {
    sendProblem(response, 404, 'NOT_FOUND')
  }
  return true
}

function dispatchUsage(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  path: string,
): boolean {
  const usageMatch = /^\/v2\/usage\/([^/]+)(?:\/(detail))?$/u.exec(path)
  if (usageMatch === null || method !== 'GET') return false
  handleUsage(state, request, response, decodeURIComponent(usageMatch[1]!), usageMatch[2] === 'detail')
  return true
}

export async function dispatch(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const method = request.method ?? 'GET'
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const path = url.pathname
  if (path.startsWith('/v1/')) {
    await proxyToAssets(state, request, response)
    return
  }
  if (await dispatchV3(state, request, response, method, path)) return
  if (await dispatchExecution(state, request, response, method, url)) return
  if (dispatchUsage(state, request, response, method, path)) return
  sendProblem(response, 404, 'NOT_FOUND')
}
