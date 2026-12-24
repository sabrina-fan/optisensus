import { MP003_PATHS } from '../../src/mp-003-contract.ts'
import {
  handleExecutionCancel,
  handleExecutionEvents,
  handleExecutionGet,
  handleExecutionRenew,
  handleProbe,
  handleUsage,
  handleUsageDetail,
} from './mp-003-simulator-executions.mts'
import { rejectHttp, type SimulatorHttp } from './mp-003-simulator-http.mts'
import { handleLookup, handleSubmit } from './mp-003-simulator-submit.mts'

function routeSubmitLookup(ctx: SimulatorHttp): boolean {
  if (ctx.method === 'POST' && ctx.path === MP003_PATHS.submit) {
    handleSubmit(ctx, 'v2')
    return true
  }
  if (ctx.method === 'POST' && ctx.path === MP003_PATHS.submitV1) {
    handleSubmit(ctx, 'v1')
    return true
  }
  if (ctx.method === 'POST' && ctx.path === MP003_PATHS.lookup) {
    handleLookup(ctx, 'v2')
    return true
  }
  if (ctx.method === 'POST' && ctx.path === MP003_PATHS.lookupV1) {
    handleLookup(ctx, 'v1')
    return true
  }
  return false
}

function routeProbe(ctx: SimulatorHttp): boolean {
  if (ctx.method !== 'POST' || ctx.path !== MP003_PATHS.probe) return false
  handleProbe(ctx)
  return true
}

function routeUsage(ctx: SimulatorHttp): boolean {
  const parts = ctx.path.split('/').filter((part) => part.length > 0)
  if (parts[0] !== 'v2' || parts[1] !== 'usage' || ctx.method !== 'GET') return false
  if (parts.length === 3) {
    handleUsage(ctx, decodeURIComponent(parts[2]!))
    return true
  }
  if (parts.length === 4 && parts[3] === 'detail') {
    handleUsageDetail(ctx, decodeURIComponent(parts[2]!))
    return true
  }
  return false
}

function routeExecutionAction(
  ctx: SimulatorHttp,
  version: 'v1' | 'v2',
  executionId: string,
  action: string | undefined,
): boolean {
  if (action === undefined && ctx.method === 'GET') {
    handleExecutionGet(ctx, executionId, version)
    return true
  }
  if (action === 'cancel' && ctx.method === 'POST') {
    handleExecutionCancel(ctx, executionId)
    return true
  }
  if (action === 'renew' && ctx.method === 'POST') {
    handleExecutionRenew(ctx, executionId)
    return true
  }
  if (action === 'events' && ctx.method === 'GET') {
    handleExecutionEvents(ctx, executionId)
    return true
  }
  return false
}

function routeExecution(ctx: SimulatorHttp): boolean {
  const parts = ctx.path.split('/').filter((part) => part.length > 0)
  const version = parts[0]
  if ((version !== 'v1' && version !== 'v2') || parts[1] !== 'executions' || parts.length < 3) return false
  const executionId = decodeURIComponent(parts[2]!)
  return routeExecutionAction(ctx, version, executionId, parts[3])
}

export function routeRequest(ctx: SimulatorHttp): void {
  if (routeSubmitLookup(ctx) || routeProbe(ctx) || routeUsage(ctx) || routeExecution(ctx)) return
  rejectHttp(ctx, 404, 'NOT_FOUND')
}
