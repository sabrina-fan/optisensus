import { matchesModelReceipt } from './budgeted-call-reconcile.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import type { BudgetedCallHandle, BudgetedCallInput, ConfirmedCallPrice } from './budgeted-call-types.js'
import { AccessError, accessFail } from './access-policy.js'
import type { BudgetedCallService, BudgetedCallScope } from './budgeted-call.service.js'
import type { IdentityService } from './identity.service.js'
import type { ModelGatewayClient, ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelRoute } from './model-route.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { logStructured } from './observability-log.js'
import { errorCode } from './budgeted-call-errors.ts'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { platformTraceId, type ModelInvocationInput } from './mp-005-contract.js'
import { resolveApiConfig } from './platform-readiness.js'
import type { WorkbenchAccessService } from './workbench-access.service.js'

export type ModelCallContext = {
  readonly caller: ModelGatewayCaller
  readonly scope: BudgetedCallScope
  readonly userId: string
}

type AuthorizedIdentity = {
  readonly workspaceId: string
  readonly workbench: string
  readonly ownerNamespace: string
  readonly userId: string
}

function callScopeOf(authorized: AuthorizedIdentity, projectId: string): ModelCallContext {
  return {
    caller: { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId },
    scope: {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      workbench: authorized.workbench,
      projectId,
    },
    userId: authorized.userId,
  }
}

export async function authorizeModelCall(
  workbench: WorkbenchAccessService,
  route: ModelRoute,
  action: string,
  writable: boolean,
): Promise<ModelCallContext> {
  const authorized = await workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  return callScopeOf(authorized, '')
}

export async function authorizeProjectCall(
  workbench: WorkbenchAccessService,
  route: {
    readonly workspaceId: string
    readonly workbench: string
    readonly projectId: string
    readonly cookieHeader: string | undefined
  },
  action: string,
): Promise<{
  readonly scope: Awaited<ReturnType<WorkbenchAccessService['authorizeProjectScope']>>
  readonly call: ModelCallContext
}> {
  const scope = await workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    true,
  )
  return { scope, call: callScopeOf(scope, scope.project.id) }
}

export function registrationScopeOf(scope: {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly project: { readonly id: string }
}): { readonly workspaceId: string; readonly ownerNamespace: string; readonly projectId: string } {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.project.id,
  }
}

export function detailReader(
  client: ModelGatewayClient,
  caller: ModelGatewayCaller,
  trace: string,
): (usageId: string) => Promise<Awaited<ReturnType<ModelGatewayClient['getUsageDetail']>>> {
  return (usageId) => client.getUsageDetail(caller, usageId, trace)
}

export function modelTrace(): string {
  return platformTraceId(currentTraceId())
}

export function createPlatformAssets(identity: IdentityService): PlatformAssetsClient {
  return new PlatformAssetsClient(resolveApiConfig(process.env).platform, identity.serviceJwtConfig())
}

export async function authorizedBudgetModel(
  client: ModelGatewayClient,
  caller: ModelGatewayCaller,
  { purpose, profileKey }: { readonly purpose: string; readonly profileKey: string },
  trace: string,
): Promise<string> {
  const profiles = await client.listCapabilities(caller, { purpose }, trace)
  const matches = profiles.filter((p) => p.purpose === purpose && p.profileKey === profileKey)
  const profile = matches[0]
  if (!profile || matches.length !== 1)
    accessFail('MODEL_PROFILE_NOT_FOUND', '模型配置不存在或不唯一', 404, 'model_profile_not_found')
  const auth = profile.authorization
  if (
    !profile.available ||
    profile.unavailableReason !== null ||
    !auth.authorized ||
    auth.state !== 'active' ||
    (auth.expiresAt !== null && !(Date.parse(auth.expiresAt) > Date.now()))
  ) {
    const code = profile.unavailableReason ?? 'MODEL_AUTHORIZATION_REVOKED'
    accessFail(code, '模型配置不可用或未授权', 403, code.toLowerCase())
  }
  return profile.modelId
}

function requestDigest({ purpose, profileKey, parameters, input }: ModelInvocationInput) {
  return sha256Hex(canonicalJson({ purpose, profileKey, parameters, input }))
}

function originalRequest(
  handle: BudgetedCallHandle,
  request: ModelInvocationInput,
  invocation: ModelInvocationView,
) {
  const digest = requestDigest(request)
  return handle.reservations.every(
    (row) => matchesModelReceipt(row, invocation) && row.metadata?.modelRequestDigest === digest,
  )
}

// 业务回调持有最终请求。恢复时只允许用该请求核验中台原单，不能退回提交或裸查单。
function replayClient(client: ModelGatewayClient, handle: BudgetedCallHandle, key: string) {
  const conflict = () =>
    accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原单与重放请求不一致', 409, 'replay_mismatch')
  const replay: ModelGatewayClient['submitInvocation'] = async (caller, request, trace) => {
    if (
      caller.actorId !== handle.userId ||
      caller.ownerNamespace !== handle.scope.ownerNamespace ||
      request.idempotencyKey !== key
    )
      return conflict()
    const invocation = await client.lookupInvocation(caller, key, trace)
    if (
      invocation.purpose !== request.purpose ||
      invocation.profileKey !== request.profileKey ||
      invocation.inputDigest !== sha256Hex(canonicalJson(request.input)) ||
      !originalRequest(handle, request, invocation)
    )
      return conflict()
    return { replayed: true, invocation }
  }
  return { submitInvocation: replay, lookupInvocation: conflict }
}

async function prepareCall(
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: BudgetedCallInput,
) {
  try {
    return { handle: await budgeted.reserve(call), client, readOnly: false }
  } catch (error) {
    if (!(error instanceof AccessError) || ![403, 404, 409, 502, 503].includes(error.status)) throw error
    const handle = await budgeted.pendingModelReplay(call)
    if (!handle) throw error
    return { handle, client: replayClient(client, handle, call.idempotencyKey), readOnly: true }
  }
}

export async function runBudgetedModelCall<T extends { readonly invocation: ModelInvocationView }>(input: {
  readonly price?: ConfirmedCallPrice
  readonly budgeted: BudgetedCallService
  readonly context: ModelCallContext
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly openClient: () => ModelGatewayClient
  readonly trace: string
  execute(
    client: Pick<ModelGatewayClient, 'submitInvocation' | 'lookupInvocation'>,
    trace: string,
  ): Promise<T>
}): Promise<T> {
  const client = input.openClient()
  const prepared = await prepareCall(input.budgeted, client, {
    ...(input.price && { price: input.price }),
    scope: input.context.scope,
    userId: input.context.userId,
    taskKind: 'model_invocation',
    operation: input.purpose,
    resolveModel: () => authorizedBudgetModel(client, input.context.caller, input, input.trace),
    idempotencyKey: input.idempotencyKey,
  })
  const { handle } = prepared
  let modelRequestDigest: string | undefined
  const gateway: Pick<ModelGatewayClient, 'submitInvocation' | 'lookupInvocation'> = {
    lookupInvocation: (caller, key, trace) => prepared.client.lookupInvocation(caller, key, trace),
    submitInvocation: (caller, request, trace) => {
      if (handle.active && !prepared.readOnly) modelRequestDigest = requestDigest(request)
      return prepared.client.submitInvocation(caller, request, trace)
    },
  }
  let result: T
  try {
    result = await input.execute(gateway, input.trace)
  } catch (error) {
    if (prepared.readOnly) throw error
    try {
      await input.budgeted.handleError(handle, error)
    } catch (budgetError) {
      logStructured('error', 'budget.call_error_reconcile_failed', {
        taskKind: 'model_invocation',
        operation: input.purpose,
        originalError: errorCode(error),
        budgetError: errorCode(budgetError),
      })
    }
    throw error
  }
  await input.budgeted.wrapInvocationResponse({
    handle,
    invocation: result.invocation,
    ...(modelRequestDigest && { modelRequestDigest }),
    readDetail: detailReader(client, input.context.caller, input.trace),
  })
  return result
}

export async function reconcileReadSafe(
  budgeted: BudgetedCallService,
  input: {
    readonly scope: BudgetedCallScope
    readonly reference: { readonly usageId: string | null; readonly executionId: string | null }
    readonly terminal: boolean
    readonly readDetail: Parameters<BudgetedCallService['reconcileByReference']>[0]['readDetail']
  },
): Promise<void> {
  try {
    await budgeted.reconcileByReference(input)
  } catch (error) {
    logStructured('warn', 'budget.read_reconcile_failed', {
      usageId: input.reference.usageId,
      executionId: input.reference.executionId,
      terminal: input.terminal,
      errorCode: errorCode(error),
    })
  }
}

export function logBudgetReconcileFailure(event: string, error: unknown): void {
  logStructured('warn', event, { errorCode: errorCode(error) })
}
