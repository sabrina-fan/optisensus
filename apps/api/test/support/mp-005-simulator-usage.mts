import type { IncomingMessage, ServerResponse } from 'node:http'
import { SimHttpError, type SimRequestRecord, type SimulatorState } from './mp-005-simulator-types.mts'
import { assertIdentityHeaders, authenticate, authenticateAny } from './mp-005-simulator-auth.mts'
import { sendJson } from './mp-005-simulator-http.mts'
import { lookupUsage, type SimUnifiedUsageRecord, completeTotals } from './mp-005-simulator-usage-records.mts'

function summaryOf(record: SimUnifiedUsageRecord): Record<string, unknown> {
  return {
    usageId: record.usageId,
    subjectKind: record.subjectKind,
    subjectId: record.subjectId,
    executionId: record.executionId,
    assetVersionId: record.assetVersionId,
    state: record.state,
    quantity: record.quantity,
  }
}

type UsageRequestPath = {
  readonly usageId: string
  readonly detail: boolean
  readonly parts: readonly string[]
}

function usageRequestPath(url: URL): UsageRequestPath | null {
  const parts = url.pathname.split('/').filter((part) => part.length > 0)
  if (parts.length < 3 || parts[0] !== 'v1' || parts[1] !== 'usage') return null
  return { usageId: decodeURIComponent(parts[2] ?? ''), detail: parts.length === 4, parts }
}

function assertUsageMethod(method: string | undefined, path: UsageRequestPath): void {
  const view = path.parts.length === 3 || (path.detail && path.parts[3] === 'detail')
  if (method !== 'GET' || !view) throw new SimHttpError(404, 'NOT_FOUND')
}

function authorizeUsageRequest(request: IncomingMessage, state: SimulatorState, record: SimRequestRecord) {
  const claims = authenticateAny(request, state, ['model.read', 'speech.read'])
  record.claims = claims
  assertIdentityHeaders(request, claims)
  return claims
}

function maybeFailUsageDetail(state: SimulatorState, detail: boolean): void {
  if (!detail || state.usageDetailFailures.length === 0) return
  const failure = state.usageDetailFailures.shift()
  if (failure !== undefined) throw new SimHttpError(failure.status, failure.code)
}

function sendUsageResponse(response: ServerResponse, usage: SimUnifiedUsageRecord, detail: boolean): void {
  if (!detail) {
    sendJson(response, 200, summaryOf(usage))
    return
  }
  sendJson(response, 200, {
    ...summaryOf(usage),
    receipts: usage.receipts,
    totals: completeTotals(usage.totals),
  })
}

function isCostRequest(state: SimulatorState, path: UsageRequestPath, method: string | undefined) {
  return state.prices.size > 0 && path.detail && path.parts[3] === 'cost' && method === 'GET'
}

function scopedUsage(state: SimulatorState, usageId: string, ownerNamespace: string) {
  const usage = lookupUsage(state, usageId)
  if (!usage) throw new SimHttpError(404, 'USAGE_NOT_FOUND')
  if (usage.ownerNamespace !== ownerNamespace) throw new SimHttpError(403, 'USAGE_ACCESS_DENIED')
  return usage
}

function sendCost(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  record: SimRequestRecord,
  usageId: string,
) {
  const claims = authenticate(request, state, 'model.read')
  record.claims = claims
  assertIdentityHeaders(request, claims)
  const usage = scopedUsage(state, usageId, claims.ownerNamespace)
  const invocation =
    usage.subjectKind === 'model_invocation' ? state.invocations.get(usage.subjectId) : undefined
  if (!invocation?.cost) throw new SimHttpError(404, 'USAGE_NOT_FOUND')
  if (invocation.ownerNamespace !== claims.ownerNamespace || invocation.actorId !== claims.actorId)
    throw new SimHttpError(403, 'USAGE_ACCESS_DENIED')
  const { priceVersion, estimatedCny, calculatedCny, chargedCny } = invocation.cost
  sendJson(response, 200, {
    usageId: invocation.usageId,
    subjectKind: 'model_invocation',
    subjectId: invocation.id,
    state: chargedCny ? 'confirmed' : 'pending',
    priceVersion,
    priceSource: invocation.cost.priceSource,
    estimatedCny,
    calculatedCny,
    chargedCny,
  })
}

export function handleUsageSimulatorRequest(
  state: SimulatorState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  record: SimRequestRecord,
): boolean {
  const path = usageRequestPath(url)
  if (path === null) return false
  if (isCostRequest(state, path, request.method)) {
    sendCost(state, request, response, record, path.usageId)
    return true
  }
  assertUsageMethod(request.method, path)
  const claims = authorizeUsageRequest(request, state, record)
  maybeFailUsageDetail(state, path.detail)
  const usage = scopedUsage(state, path.usageId, claims.ownerNamespace)
  const hold = state.heldModelDetail
  if (
    path.detail &&
    usage.subjectKind === 'model_invocation' &&
    hold?.ownerNamespace === usage.ownerNamespace
  ) {
    hold.usageId ??= path.usageId
    if (hold.usageId === path.usageId) throw new SimHttpError(503, 'USAGE_DETAIL_UNAVAILABLE')
  }
  sendUsageResponse(response, usage, path.detail)
  return true
}
