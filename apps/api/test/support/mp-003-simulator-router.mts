import { MP003_PATHS, MP003_V3_PATHS } from '../../src/mp-003-contract.ts'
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
import { routeStorageGrants } from './mp-003-simulator-storage.mts'
import { handleLookup, handleSubmit } from './mp-003-simulator-submit.mts'

type SimulatorVersion = 'v1' | 'v2' | 'v3'

const SUBMIT_ROUTES: readonly (readonly [string, SimulatorVersion])[] = [
  [MP003_PATHS.submit, 'v2'],
  [MP003_PATHS.submitV1, 'v1'],
  [MP003_V3_PATHS.submit, 'v3'],
]

const LOOKUP_ROUTES: readonly (readonly [string, SimulatorVersion])[] = [
  [MP003_PATHS.lookup, 'v2'],
  [MP003_PATHS.lookupV1, 'v1'],
  [MP003_V3_PATHS.lookup, 'v3'],
]

async function routeSubmitLookup(ctx: SimulatorHttp): Promise<boolean> {
  if (ctx.method !== 'POST') return false
  const submit = SUBMIT_ROUTES.find(([path]) => path === ctx.path)
  if (submit !== undefined) {
    await handleSubmit(ctx, submit[1])
    return true
  }
  const lookup = LOOKUP_ROUTES.find(([path]) => path === ctx.path)
  if (lookup !== undefined) {
    handleLookup(ctx, lookup[1])
    return true
  }
  return false
}

function routeProbe(ctx: SimulatorHttp): boolean {
  if (ctx.method !== 'POST') return false
  if (ctx.path === MP003_PATHS.probe) {
    handleProbe(ctx, 'v2')
    return true
  }
  if (ctx.path === MP003_V3_PATHS.probe) {
    handleProbe(ctx, 'v3')
    return true
  }
  return false
}

function routeUsage(ctx: SimulatorHttp): boolean {
  const parts = ctx.path.split('/').filter((part) => part.length > 0)
  if (parts[1] !== 'usage' || ctx.method !== 'GET') return false
  if ((parts[0] === 'v2' || parts[0] === 'v3') && parts.length === 3) {
    handleUsage(ctx, decodeURIComponent(parts[2]!))
    return true
  }
  if (parts[0] === 'v2' && parts.length === 4 && parts[3] === 'detail') {
    handleUsageDetail(ctx, decodeURIComponent(parts[2]!))
    return true
  }
  return false
}

async function routeExecutionAction(
  ctx: SimulatorHttp,
  version: 'v1' | 'v2' | 'v3',
  executionId: string,
  action: string | undefined,
): Promise<boolean> {
  if (action === undefined && ctx.method === 'GET') {
    handleExecutionGet(ctx, executionId, version)
    return true
  }
  if (action === 'cancel' && ctx.method === 'POST') {
    await handleExecutionCancel(ctx, executionId)
    return true
  }
  if (action === 'renew' && ctx.method === 'POST') {
    handleExecutionRenew(ctx, executionId)
    return true
  }
  if (action === 'events' && ctx.method === 'GET' && version === 'v2') {
    handleExecutionEvents(ctx, executionId)
    return true
  }
  return false
}

async function routeExecution(ctx: SimulatorHttp): Promise<boolean> {
  const parts = ctx.path.split('/').filter((part) => part.length > 0)
  const version = parts[0]
  if (
    (version !== 'v1' && version !== 'v2' && version !== 'v3') ||
    parts[1] !== 'executions' ||
    parts.length < 3
  )
    return false
  const executionId = decodeURIComponent(parts[2]!)
  return routeExecutionAction(ctx, version, executionId, parts[3])
}

export async function routeRequest(ctx: SimulatorHttp): Promise<void> {
  if (
    (await routeSubmitLookup(ctx)) ||
    routeProbe(ctx) ||
    routeUsage(ctx) ||
    (await routeExecution(ctx)) ||
    routeStorageGrants(ctx)
  )
    return
  rejectHttp(ctx, 404, 'NOT_FOUND')
}
