import { MP003_CONTRACT } from '../../src/mp-003-contract.ts'
import { rejectHttp, type SimulatorHttp } from './mp-003-simulator-http.mts'
import { v1View, v2View } from './mp-003-simulator-model.mts'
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
import type { SimulatedExecution } from './mp-003-simulator-types.mts'

function callerDenied(ctx: SimulatorHttp, scope: string): boolean {
  const claims = readToken(ctx.request)
  if (hasScope(claims, scope) && checkCallerHeaders(ctx.request, claims)) return false
  rejectHttp(ctx, 403, 'FORBIDDEN')
  return true
}

export function handleProbe(ctx: SimulatorHttp): void {
  const claims = readToken(ctx.request)
  if (!hasScope(claims, 'media.execute')) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  if (
    !isRecord(ctx.body) ||
    ctx.body.contractVersion !== MP003_CONTRACT.version ||
    !isRecord(ctx.body.source)
  ) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  if (!checkContext(ctx.body.context, claims)) {
    rejectHttp(ctx, 403, 'FORBIDDEN')
    return
  }
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  sendJson(ctx.response, 200, {
    assetVersionId: ctx.body.assetVersionId,
    sourceObjectVersion: ctx.body.source.objectVersion,
    width: 1920,
    height: 1080,
    firstPts: 0,
    durationPts: 90_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
  })
}

function usageOf(state: SimulatorState, usageId: string): SimulatedExecution | undefined {
  return [...state.executions.values()].find((entry) => entry.usageId === usageId)
}

export function handleUsage(ctx: SimulatorHttp, usageId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  const execution = usageOf(ctx.state, usageId)
  if (execution === undefined) {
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
  if (execution === undefined) {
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
    receipts: [],
    totals: execution.usageTotals,
  })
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

export function handleExecutionGet(ctx: SimulatorHttp, executionId: string, version: 'v1' | 'v2'): void {
  if (callerDenied(ctx, 'media.execute')) return
  if (respondGetFault(ctx)) return
  const execution = ctx.state.executions.get(executionId)
  if (execution === undefined) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  sendJson(ctx.response, 200, version === 'v2' ? v2View(execution) : v1View(execution))
}

function cancelExecution(execution: SimulatedExecution, state: SimulatorState): void {
  if (isTerminalStatus(execution.status)) return
  execution.status = 'cancelled'
  execution.cancelRequested = true
  execution.usageState = 'released'
  state.appendEvent(execution, 'cancelled', { attemptId: null })
}

export function handleExecutionCancel(ctx: SimulatorHttp, executionId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  const execution = ctx.state.executions.get(executionId)
  if (execution === undefined) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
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

export function handleExecutionRenew(ctx: SimulatorHttp, executionId: string): void {
  if (callerDenied(ctx, 'media.execute')) return
  if (
    !isRecord(ctx.body) ||
    ctx.body.contractVersion !== MP003_CONTRACT.version ||
    !checkContext(ctx.body.context, readToken(ctx.request))
  ) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  const execution = ctx.state.executions.get(executionId)
  if (execution === undefined) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  if (isTerminalStatus(execution.status)) {
    rejectHttp(ctx, 409, 'EXECUTION_TERMINAL')
    return
  }
  const expiresAt = renewExpiresAt(ctx.body)
  if (expiresAt === undefined) {
    rejectHttp(ctx, 400, 'INVALID_REQUEST')
    return
  }
  execution.authorizationExpiresAt = expiresAt
  ctx.state.log('POST', ctx.path, 200, ctx.body, ctx.request)
  sendJson(ctx.response, 200, { executionId, authorizationExpiresAt: expiresAt })
}

export function handleExecutionEvents(ctx: SimulatorHttp, executionId: string): void {
  if (callerDenied(ctx, 'media.worker')) return
  const execution = ctx.state.executions.get(executionId)
  if (execution === undefined) {
    rejectHttp(ctx, 404, 'NOT_FOUND')
    return
  }
  const afterRaw = ctx.url.searchParams.get('after') ?? '0'
  const after = /^\d+$/u.test(afterRaw) ? Number(afterRaw) : 0
  const events = execution.events.filter((event) => event.seq > after)
  ctx.state.log('GET', ctx.path, 200, undefined, ctx.request)
  sendJson(ctx.response, 200, { events: ctx.state.reverseEvents ? [...events].reverse() : events })
}
