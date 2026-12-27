import {
  MP003_CONTRACT,
  MP003_V3_CONTRACT,
  validateProbeRequestV3,
  MP003_V3_2_CONTRACT,
  validateRenewRequestV3,
  type MediaTransferSpecV3,
} from '../../src/mp-003-contract.ts'
import { requiresDerivedWrite, authorizedJob } from './mp-003-simulator-derive.mts'
import { normalizedForValidation } from './mp-003-simulator-grants.mts'
import { rejectHttp, type SimulatorHttp } from './mp-003-simulator-http.mts'
import { earliestExpiry, v1View, v2View, v3View } from './mp-003-simulator-model.mts'
import {
  checkCallerHeaders,
  checkContext,
  hasScope,
  isRecord,
  isTerminalStatus,
  readToken,
  sendJson,
} from './mp-003-simulator-shared.mts'
import type { SimulatorState } from './mp-003-simulator-state.mts'
import type { SimulatedExecution, SimulatorClaims } from './mp-003-simulator-types.mts'

function callerDenied(ctx: SimulatorHttp, scope: string): boolean {
  const claims = readToken(ctx.request)
  if (hasScope(claims, scope) && checkCallerHeaders(ctx.request, claims)) return false
  rejectHttp(ctx, 403, 'FORBIDDEN')
  return true
}

function probeResponse(ctx: SimulatorHttp, version: 'v2' | 'v3'): void {
  const fault = ctx.state.faults.probeStatuses.shift()
  if (fault !== undefined) {
    rejectHttp(ctx, fault.status, fault.code, fault.retryable)
    return
  }
  const body = ctx.body as Record<string, unknown>
  const source = body.source as Record<string, unknown>
  const fixture = ctx.state.probes.get(String(body.assetVersionId)) ?? {}
  const base: Record<string, unknown> = {
    width: 1920,
    height: 1080,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 0,
    firstPts: 0,
    durationPts: 90_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
    formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
    ...fixture,
    assetVersionId: body.assetVersionId,
    sourceObjectVersion: source.objectVersion,
  }
  const override = ctx.state.probeOverride
  const final =
    override === undefined
      ? base
      : typeof override === 'function'
        ? override(base, body)
        : { ...base, ...override }
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  if (version === 'v3') {
    sendJson(ctx.response, 200, final)
    return
  }
  sendJson(ctx.response, 200, {
    assetVersionId: final.assetVersionId,
    sourceObjectVersion: final.sourceObjectVersion,
    width: final.width,
    height: final.height,
    firstPts: final.firstPts,
    durationPts: final.durationPts,
    timeBaseNumerator: final.timeBaseNumerator,
    timeBaseDenominator: final.timeBaseDenominator,
    frameRateNumerator: final.frameRateNumerator,
    frameRateDenominator: final.frameRateDenominator,
  })
}

function probeV3Response(
  ctx: SimulatorHttp,
  body: Record<string, unknown>,
  claims: SimulatorClaims | null,
): void {
  const normalized = normalizedForValidation(body, ctx.state.allowLoopbackHttpGrants)
  if (body.contractVersion !== MP003_V3_CONTRACT.version || validateProbeRequestV3(normalized).length > 0) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  if (!checkContext(body.context, claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  probeResponse(ctx, 'v3')
}

function probeV2Response(
  ctx: SimulatorHttp,
  body: Record<string, unknown>,
  claims: SimulatorClaims | null,
): void {
  if (body.contractVersion !== MP003_CONTRACT.version || !isRecord(body.source)) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  if (!checkContext(body.context, claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  probeResponse(ctx, 'v2')
}

export function handleProbe(ctx: SimulatorHttp, version: 'v2' | 'v3' = 'v2'): void {
  const claims = readToken(ctx.request)
  if (!hasScope(claims, 'media.execute')) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  if (!isRecord(ctx.body)) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  const body = ctx.body
  if (version === 'v3' || body.contractVersion === MP003_V3_CONTRACT.version) {
    probeV3Response(ctx, body, claims)
    return
  }
  probeV2Response(ctx, body, claims)
}

function visibleExecution(
  ctx: SimulatorHttp,
  execution: SimulatedExecution | undefined,
): execution is SimulatedExecution {
  if (!execution) return false
  if (!requiresDerivedWrite(ctx.state, execution.request)) return true
  return authorizedJob(ctx.state, execution.request, readToken(ctx.request))
}

function usageOf(state: SimulatorState, usageId: string): SimulatedExecution | undefined {
  return [...state.executions.values()].find((entry) => entry.usageId === usageId)
}

export function handleUsage(ctx: SimulatorHttp, usageId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  const execution = usageOf(ctx.state, usageId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  sendJson(ctx.response, 200, {
    usageId,
    executionId: execution.executionId,
    assetVersionId: execution.assetVersionId,
    state: execution.usageState,
    quantity: execution.usageState === 'settled' ? 1 : 0,
  })
}

export function handleUsageDetail(ctx: SimulatorHttp, usageId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  const execution = usageOf(ctx.state, usageId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  const body = {
    usageId,
    executionId: execution.executionId,
    assetVersionId: execution.assetVersionId,
    state: execution.usageState,
    quantity: execution.usageState === 'settled' ? 1 : 0,
    receipts: [],
    totals: execution.usageTotals,
  }
  if (ctx.state.usageDetailDelayMs > 0) {
    setTimeout(() => sendJson(ctx.response, 200, body), ctx.state.usageDetailDelayMs)
    return
  }
  sendJson(ctx.response, 200, body)
}

function respondGetFault(ctx: SimulatorHttp): boolean {
  const fault = ctx.state.faults.getFaults.shift() ?? ctx.state.faults.getAlways
  if (fault === undefined) return false
  if (fault === 'timeout') {
    ctx.state.log('GET', ctx.path, 'dropped', undefined, ctx.request)
    ctx.request.socket.destroy()
    return true
  }
  if (fault === '404') rejectHttp(ctx, 404, 'NOT_FOUND')
  else rejectHttp(ctx, 503, 'UNAVAILABLE', true)
  return true
}

export function handleExecutionGet(
  ctx: SimulatorHttp,
  executionId: string,
  version: 'v1' | 'v2' | 'v3',
): void {
  if (callerDenied(ctx, 'media.execute')) return
  if (respondGetFault(ctx)) return
  const execution = ctx.state.executions.get(executionId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  sendJson(
    ctx.response,
    200,
    version === 'v3' ? v3View(execution) : version === 'v2' ? v2View(execution) : v1View(execution),
  )
}

function cancelExecution(execution: SimulatedExecution, state: SimulatorState): void {
  if (isTerminalStatus(execution.status)) return
  execution.status = 'cancelled'
  execution.cancelRequested = true
  execution.usageState = 'released'
  state.appendEvent(execution, 'cancelled', { attemptId: null })
}

export async function handleExecutionCancel(ctx: SimulatorHttp, executionId: string): Promise<void> {
  if (callerDenied(ctx, 'media.execute')) return
  const delayMs = ctx.state.faults.cancelDelays.shift()
  if (delayMs !== undefined && delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
  }
  const execution = ctx.state.executions.get(executionId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  const fault = ctx.state.faults.cancelAlways
  if (fault === 'malformed') {
    ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
    sendJson(ctx.response, 200, { unexpected: true })
    return
  }
  if (fault !== undefined) {
    rejectHttp(ctx, fault, fault === 403 ? 'FORBIDDEN' : 'UNAVAILABLE', fault === 503)
    return
  }
  cancelExecution(execution, ctx.state)
  ctx.state.log('POST', ctx.path, 202, ctx.body, ctx.request)
  sendJson(ctx.response, 202, { executionId })
}

function renewExpiresAt(body: unknown): string | undefined {
  if (!isRecord(body) || !isRecord(body.transfer)) return undefined
  const readGrants = body.transfer.readGrants
  if (!Array.isArray(readGrants) || !isRecord(readGrants[0])) return undefined
  return typeof readGrants[0].expiresAt === 'string' ? readGrants[0].expiresAt : undefined
}

function renewMatchesExecution(transfer: MediaTransferSpecV3, stored: MediaTransferSpecV3): boolean {
  return (
    transfer.readGrants.length === stored.readGrants.length &&
    transfer.readGrants.every((grant, index) => {
      const expected = stored.readGrants[index]!
      return (
        grant.objectVersion === expected.objectVersion &&
        grant.sha256 === expected.sha256 &&
        grant.byteSize === expected.byteSize
      )
    }) &&
    transfer.writeGrant.contentType === stored.writeGrant.contentType &&
    transfer.writeGrant.maxBytes === stored.writeGrant.maxBytes
  )
}

function v3Version(version: unknown) {
  return version === MP003_V3_CONTRACT.version || version === MP003_V3_2_CONTRACT.version
}

function handleRenewV3(ctx: SimulatorHttp, executionId: string): void {
  const normalized = normalizedForValidation(ctx.body, ctx.state.allowLoopbackHttpGrants)
  if (!isRecord(normalized) || !isRecord(ctx.body) || validateRenewRequestV3(normalized).length > 0) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  if (!checkContext(normalized.context, readToken(ctx.request))) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  const execution = ctx.state.executions.get(executionId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  if (isTerminalStatus(execution.status)) {
    rejectHttp(ctx, 409, 'EXECUTION_TERMINAL')
    return
  }
  const { request } = execution
  const transfer = ctx.body.transfer as MediaTransferSpecV3
  if (
    request.operation === 'media.frame' ||
    normalized.contractVersion !== request.contractVersion ||
    !renewMatchesExecution(transfer, request.transfer)
  ) {
    rejectHttp(ctx, 409, 'AUTHORIZATION_MISMATCH')
    return
  }
  execution.request = { ...request, transfer }
  const expiresAt = earliestExpiry(execution.request)
  ctx.state.lostGrants.delete(executionId)
  execution.authorizationExpiresAt = expiresAt
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  sendRenewalReceipt(ctx, executionId, expiresAt)
}

export function handleExecutionRenew(ctx: SimulatorHttp, executionId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  if (isRecord(ctx.body) && v3Version(ctx.body.contractVersion)) {
    handleRenewV3(ctx, executionId)
    return
  }
  handleRenewV2(ctx, executionId)
}

function handleRenewV2(ctx: SimulatorHttp, executionId: string) {
  if (
    !isRecord(ctx.body) ||
    ctx.body.contractVersion !== MP003_CONTRACT.version ||
    !checkContext(ctx.body.context, readToken(ctx.request))
  ) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  const execution = ctx.state.executions.get(executionId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  if (isTerminalStatus(execution.status)) {
    rejectHttp(ctx, 409, 'EXECUTION_TERMINAL')
    return
  }
  if (execution.request.operation !== 'media.frame') {
    rejectHttp(ctx, 409, 'AUTHORIZATION_MISMATCH')
    return
  }
  const expiresAt = renewExpiresAt(ctx.body)
  if (expiresAt === undefined) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  execution.authorizationExpiresAt = expiresAt
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  sendRenewalReceipt(ctx, executionId, expiresAt)
}

function sendRenewalReceipt(ctx: SimulatorHttp, executionId: string, expiresAt: string): void {
  const send = () => sendJson(ctx.response, 200, { executionId, authorizationExpiresAt: expiresAt })
  const hold = ctx.state.faults.holdNextRenewReceipt
  delete ctx.state.faults.holdNextRenewReceipt
  if (hold) hold(send)
  else send()
}

export function handleExecutionEvents(ctx: SimulatorHttp, executionId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  const execution = ctx.state.executions.get(executionId)
  if (!visibleExecution(ctx, execution)) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  const afterRaw = ctx.url.searchParams.get('after') ?? '0'
  const after = /^\d+$/u.test(afterRaw) ? Number(afterRaw) : 0
  const events = execution.events.filter((event) => event.seq > after)
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  sendJson(ctx.response, 200, { events: ctx.state.reverseEvents ? [...events].reverse() : events })
}
