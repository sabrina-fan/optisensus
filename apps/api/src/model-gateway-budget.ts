import { meterReplay } from './model-meter-receipt.js'
import { prepareText } from './text-meter.js'
import { managedText } from './text-model-policy.js'
import { isJimengModel } from './jimeng-catalog.ts'
import { businessProtocol } from './model-gateway-protocol.js'
import { pricedRequest } from './model-price-binding.js'
import { matchesModelReceipt, missingInvocation, unreceiptedModelRequest } from './budgeted-call-reconcile.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import type {
  UsageDetailReader,
  BudgetedCallHandle,
  BudgetedCallInput,
  ConfirmedCallPrice,
} from './budgeted-call-types.js'
import { AccessError, accessFail } from './access-policy.js'
import { invocationStatusIsTerminal, type BudgetedCallService } from './budgeted-call.service.js'
import type { IdentityService } from './identity.service.js'
import type { ModelGatewayApi } from './platform-gateway-types.js'
import type { ModelGatewayClient, ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelInvocationStream } from './mp-005-stream.js'
import type { ModelCapabilityView, ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { logStructured } from './observability-log.js'
import { errorCode } from './budgeted-call-errors.ts'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { platformTraceId, type ModelInvocationInput } from './mp-005-contract.js'
import { resolveApiConfig } from './platform-readiness.js'

import type { ModelCallContext } from './model-gateway-scope.js'
export {
  authorizeModelCall,
  authorizeProjectCall,
  registrationScopeOf,
  type ModelCallContext,
  type AuthorizedModelCall,
} from './model-gateway-scope.js'

export function detailReader(
  client: Pick<ModelGatewayApi, 'getUsageDetail' | 'getUsageCost'>,
  caller: ModelGatewayCaller,
  trace: string,
): UsageDetailReader {
  const read: UsageDetailReader = (usageId) => client.getUsageDetail(caller, usageId, trace)
  const getCost = client.getUsageCost?.bind(client)
  if (getCost) read.readCost = (usageId) => getCost(caller, usageId, trace)
  return read
}

export function modelTrace(): string {
  return platformTraceId(currentTraceId())
}

export function createPlatformAssets(identity: IdentityService): PlatformAssetsClient {
  return new PlatformAssetsClient(resolveApiConfig(process.env).platform, identity.serviceJwtConfig())
}

export function uniqueModelProfile(
  profiles: readonly ModelCapabilityView[],
  { purpose, profileKey }: { readonly purpose: string; readonly profileKey: string },
): ModelCapabilityView | undefined {
  const matches = profiles.filter((p) => p.purpose === purpose && p.profileKey === profileKey)
  return matches.length === 1 ? matches[0] : undefined
}

export function authorizedModelOf(profile: ModelCapabilityView): string {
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

export async function authorizedBudgetModel(
  client: ModelGatewayClient,
  caller: ModelGatewayCaller,
  { purpose, profileKey }: { readonly purpose: string; readonly profileKey: string },
  trace: string,
): Promise<string> {
  const profiles = await client.listCapabilities(caller, { purpose }, trace)
  const profile = uniqueModelProfile(profiles, { purpose, profileKey })
  if (!profile)
    accessFail('MODEL_PROFILE_NOT_FOUND', '模型配置不存在或不唯一', 404, 'model_profile_not_found')
  return authorizedModelOf(profile)
}

export function requestDigest({ purpose, profileKey, parameters, input }: ModelInvocationInput) {
  return sha256Hex(canonicalJson({ purpose, profileKey, parameters, input }))
}

function conflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原单与重放请求不一致', 409, 'replay_mismatch')
}

async function bindRequest(
  budgeted: BudgetedCallService,
  handle: BudgetedCallHandle,
  request: ModelInvocationInput,
  beforeResubmit?: () => Promise<void>,
) {
  if (!handle.active) return beforeResubmit?.()
  const proof = {
    modelRequestDigest: requestDigest(request),
    modelInputDigest: sha256Hex(canonicalJson(request.input)),
    modelProfileKey: request.profileKey,
    ...(request.expectedPriceVersion && { modelPriceVersion: request.expectedPriceVersion }),
  }
  if (
    beforeResubmit &&
    handle.reservations.some(
      (r) =>
        !unreceiptedModelRequest(r) ||
        r.metadata?.modelRequestDigest !== proof.modelRequestDigest ||
        r.metadata.modelInputDigest !== proof.modelInputDigest ||
        r.metadata.modelProfileKey !== proof.modelProfileKey,
    )
  )
    conflict()
  // 计量原单一经绑定，普通重放只能按原键查回；显式恢复仍需获得业务补交资格。
  if (!beforeResubmit && meterReplay(handle)) return 'lookup' as const
  const first = await budgeted.bindModelRequest(handle, proof)
  if (first === false) return 'lookup' as const
  // 已按原键明确查无。授权和摘要通过后，由业务持久化唯一补交资格。
  await beforeResubmit?.()
}

// 业务回调持有最终请求。恢复时只允许用该请求核验中台原单，不能退回提交或裸查单。
function replayClient(client: ModelGatewayClient, handle: BudgetedCallHandle, key: string) {
  const replay: ModelGatewayClient['submitInvocation'] = async (caller, request, trace) => {
    if (
      caller.actorId !== handle.userId ||
      caller.ownerNamespace !== handle.scope.ownerNamespace ||
      request.idempotencyKey !== key
    )
      return conflict()
    const digest = requestDigest(request)
    if (handle.reservations.some((r) => r.metadata?.modelRequestDigest !== digest)) return conflict()
    const invocation = await client.lookupInvocation(caller, key, trace)
    if (
      invocation.purpose !== request.purpose ||
      invocation.profileKey !== request.profileKey ||
      invocation.inputDigest !== sha256Hex(canonicalJson(request.input)) ||
      handle.reservations.some((r) => !matchesModelReceipt(r, invocation))
    )
      return conflict()
    return { replayed: true, invocation }
  }
  return { submitInvocation: replay, lookupInvocation: conflict }
}

async function prepareCall(
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: BudgetedCallInput & { resubmitting?: boolean; profileKey: string; trace: string },
  beforeNewReservation?: () => Promise<void>,
) {
  if (managedText(call.operation)) {
    const handle = await prepareText(client, call, call.profileKey, call.trace)
    return { handle, client, readOnly: false }
  }
  try {
    const handle = await budgeted.reserve(call, beforeNewReservation)
    return { handle, client, readOnly: false }
  } catch (error) {
    if (call.resubmitting) throw error
    if (!(error instanceof AccessError) || ![403, 404, 409, 502, 503].includes(error.status)) throw error
    const handle = await budgeted.pendingModelReplay(call)
    if (!handle) throw error
    return { handle, client: replayClient(client, handle, call.idempotencyKey), readOnly: true }
  }
}

function lostReceipt(handle: BudgetedCallHandle) {
  return handle.reservations.some(
    (row) => row.status === 'reserved' && row.metadata?.modelReceiptLost === true,
  )
}

// 仅当原档案仍授权、价目与预留一致，且新单未取号时，才沿用正常的同键重试。
function authorizedRetry(
  client: ModelGatewayClient,
  handle: BudgetedCallHandle,
  key: string,
): ModelGatewayClient['submitInvocation'] {
  const replay = replayClient(client, handle, key)
  return async (caller, request, trace) => {
    try {
      return await replay.submitInvocation(caller, request, trace)
    } catch (error) {
      if (!missingInvocation(error)) throw error
      // 已丢回执的即梦调用只能按原键查询。旧预留仅记录模型 ID。
      if (
        handle.video
          ? handle.video.provider === 'jimeng'
          : handle.reservations.some((row) => isJimengModel(row.model))
      )
        throw error
      if (
        handle.reservations.some((row) => row.metadata?.modelInvocationId || row.usageId || row.executionId)
      )
        throw error
      return client.submitInvocation(caller, request, trace)
    }
  }
}

export async function prepareBudgetedStream(
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  request: ModelInvocationInput,
  trace: string,
) {
  const prepared = await prepareCall(budgeted, client, {
    scope: call.scope,
    userId: call.userId,
    taskKind: 'model_invocation',
    operation: request.purpose,
    profileKey: request.profileKey,
    trace,
    resolveModel: () => authorizedBudgetModel(client, call.caller, request, trace),
    idempotencyKey: request.idempotencyKey,
  })
  const { handle } = prepared
  if (!prepared.readOnly && !lostReceipt(handle)) {
    const priced = await pricedRequest(client, handle, request, trace).catch(async (error: unknown) => {
      await budgeted.handleError(handle, error)
      throw error
    })
    if ((await bindRequest(budgeted, handle, priced)) !== 'lookup') return { handle, priced }
  }
  const replayClientForStream = replayClient(client, handle, request.idempotencyKey)
  const { invocation } = await replayClientForStream.submitInvocation(call.caller, request, trace)
  await budgeted.wrapInvocationResponse({
    handle,
    invocation,
    readDetail: detailReader(client, call.caller, trace),
  })
  const replay: ModelInvocationStream = {
    events: (async function* () {
      yield { type: 'completed', replayed: true, invocation }
    })(),
    abort: () => {},
  }
  return { handle, replay }
}

type ModelCall<T> = {
  readonly beforeResubmit?: () => Promise<void>
  readonly beforeNewReservation?: () => Promise<void>
  readonly resolveModel?: () => Promise<string>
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
    submission: {
      readonly handle: BudgetedCallHandle
      readonly bind: (request: ModelInvocationInput) => Promise<void>
    },
  ): Promise<T>
}

function submissionGateway<T>(
  input: ModelCall<T>,
  client: ModelGatewayClient,
  prepared: Awaited<ReturnType<typeof prepareCall>>,
) {
  const { handle } = prepared
  const lookupFirst = !input.beforeResubmit && !prepared.readOnly && lostReceipt(handle)
  let lookupOnly = false
  let binding = false
  let priced: ModelInvocationInput | undefined
  let boundDigest: string | undefined
  const bind = async (request: ModelInvocationInput) => {
    if (
      request.idempotencyKey !== input.idempotencyKey ||
      request.purpose !== input.purpose ||
      request.profileKey !== input.profileKey
    )
      return conflict()
    if (prepared.readOnly) return
    const digest = sha256Hex(canonicalJson(request))
    if (boundDigest !== undefined) {
      if (digest !== boundDigest) return conflict()
      return
    }
    priced = await pricedRequest(client, handle, request, input.trace)
    binding = true
    lookupOnly = (await bindRequest(input.budgeted, handle, priced, input.beforeResubmit)) === 'lookup'
    boundDigest = digest
    binding = false
  }
  const gateway: Pick<ModelGatewayClient, 'submitInvocation' | 'lookupInvocation'> = {
    lookupInvocation: (caller, key, trace) => prepared.client.lookupInvocation(caller, key, trace),
    submitInvocation: async (caller, request, trace) => {
      if (caller.actorId !== handle.userId || caller.ownerNamespace !== handle.scope.ownerNamespace)
        return conflict()
      request = await businessProtocol(client, input.context, caller, request, trace)
      await bind(request)
      const order = priced ?? request
      if (lookupOnly)
        return replayClient(client, handle, input.idempotencyKey).submitInvocation(caller, order, trace)
      if (lookupFirst) return authorizedRetry(client, handle, input.idempotencyKey)(caller, order, trace)
      return prepared.client.submitInvocation(caller, order, trace)
    },
  }
  return { gateway, bind, isBinding: () => binding || lookupOnly }
}

export async function runBudgetedModelCall<T extends { readonly invocation: ModelInvocationView }>(
  input: ModelCall<T>,
): Promise<T> {
  const client = input.openClient()
  const prepared = await prepareCall(
    input.budgeted,
    client,
    {
      ...(input.price && { price: input.price }),
      scope: input.context.scope,
      userId: input.context.userId,
      taskKind: 'model_invocation',
      operation: input.purpose,
      profileKey: input.profileKey,
      trace: input.trace,
      resolveModel:
        input.resolveModel ?? (() => authorizedBudgetModel(client, input.context.caller, input, input.trace)),
      idempotencyKey: input.idempotencyKey,
      resubmitting: Boolean(input.beforeResubmit),
    },
    input.beforeNewReservation,
  )
  const { handle } = prepared
  const { gateway, bind, isBinding } = submissionGateway(input, client, prepared)
  let result: T
  try {
    result = await input.execute(gateway, input.trace, { handle, bind })
  } catch (error) {
    if (prepared.readOnly || isBinding()) throw error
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

// 首次回执丢失时预留尚无用量号，必须以原请求的身份、业务范围和幂等键找回。
export async function lookupBudgetedInvocation(
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  context: ModelCallContext & { price?: ConfirmedCallPrice },
  idempotencyKey: string,
  trace: string,
) {
  const { caller, scope, userId, price } = context
  if (caller.actorId !== userId)
    accessFail('MODEL_ACCESS_DENIED', '查单人与预算账户不一致', 403, 'actor_mismatch')
  const invocation = await client.lookupInvocation(caller, idempotencyKey, trace)
  try {
    await budgeted.recoverModelInvocation(
      { scope, userId, operation: invocation.purpose, idempotencyKey, ...(price && { price }) },
      async () => invocation,
      detailReader(client, caller, trace),
    )
  } catch (error) {
    if (error instanceof AccessError && error.code === 'LEDGER_IDEMPOTENCY_CONFLICT') throw error
    logBudgetReconcileFailure('budget.lookup_reconcile_failed', error)
  }
  return invocation
}

export async function reconcileReadSafe(
  budgeted: BudgetedCallService,
  context: ModelCallContext,
  requestedId: string,
  invocation: ModelInvocationView,
  readDetail: ReturnType<typeof detailReader> | null,
): Promise<void> {
  if (invocation.invocationId !== requestedId)
    accessFail('PLATFORM_RESPONSE_INVALID', '中台返回的调用号不一致', 502, 'invocation_mismatch')
  // 只读查询也要核对原单号，但不得绑定回执、释放预留或结算。
  if (readDetail === null) return
  const { scope, userId } = context
  const terminal = invocationStatusIsTerminal(invocation.status)
  const reference = { usageId: invocation.usageId, executionId: invocation.providerRequestId }
  try {
    await budgeted.reconcileByReference({ scope, userId, invocation, reference, terminal, readDetail })
  } catch (error) {
    logStructured('warn', 'budget.read_reconcile_failed', {
      usageId: reference.usageId,
      executionId: reference.executionId,
      terminal,
      errorCode: errorCode(error),
    })
  }
}

export function logBudgetReconcileFailure(event: string, error: unknown): void {
  logStructured('warn', event, { errorCode: errorCode(error) })
}
