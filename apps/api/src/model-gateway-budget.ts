import { accessFail } from './access-policy.js'
import type { BudgetedCallService, BudgetedCallScope } from './budgeted-call.service.js'
import type { IdentityService } from './identity.service.js'
import type { ModelGatewayClient, ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelRoute } from './model-route.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { logStructured } from './observability-log.js'
import { errorCode } from './budgeted-call-errors.ts'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { platformTraceId } from './mp-005-contract.js'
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

export async function runBudgetedModelCall<T extends { readonly invocation: ModelInvocationView }>(input: {
  readonly budgeted: BudgetedCallService
  readonly context: ModelCallContext
  readonly purpose: string
  readonly profileKey: string
  readonly idempotencyKey: string
  readonly openClient: () => ModelGatewayClient
  readonly trace: string
  readonly execute: (client: ModelGatewayClient, trace: string) => Promise<T>
}): Promise<T> {
  const client = input.openClient()
  const handle = await input.budgeted.reserve({
    scope: input.context.scope,
    userId: input.context.userId,
    taskKind: 'model_invocation',
    operation: input.purpose,
    resolveModel: () => authorizedBudgetModel(client, input.context.caller, input, input.trace),
    idempotencyKey: input.idempotencyKey,
  })
  let result: T
  try {
    result = await input.execute(client, input.trace)
  } catch (error) {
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
