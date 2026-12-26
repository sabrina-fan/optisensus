import { Inject, Injectable } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import {
  BudgetedCallService,
  invocationStatusIsTerminal,
  type BudgetedCallScope,
} from './budgeted-call.service.js'
import type { ConfirmedCallPrice } from './budgeted-call-types.ts'
import { IdentityService } from './identity.service.js'
import {
  authorizedBudgetModel,
  detailReader,
  logBudgetReconcileFailure,
  reconcileReadSafe,
} from './model-gateway-budget.ts'
import { ModelGatewayClient, type ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelCapabilitiesQuery, ModelInvocationInput } from './mp-005-contract.js'
import type { ModelCapabilityView, ModelInvocationSubmitResult, ModelInvocationView } from './mp-005-views.js'
import type { UnifiedUsageDetail } from './unified-usage.js'
import { currentTraceId } from './observability-context.js'
import { platformTraceId } from './mp-005-contract.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { SpeechGatewayClient } from './speech-gateway.client.js'

import {
  speechTerminal,
  type ModelGatewayApi,
  type PlatformGatewayScope,
  type SpeechGatewayApi,
} from './platform-gateway-types.js'
import type { SpeechGatewayCaller } from './speech-gateway.client.js'

export type { ModelGatewayApi, PlatformGatewayScope, SpeechGatewayApi } from './platform-gateway-types.js'

type Bound = {
  readonly price?: ConfirmedCallPrice
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly caller: ModelGatewayCaller
}
type SpeechBound = {
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly caller: SpeechGatewayCaller
}

/**
 * 唯一持有原始模型/语音平台客户端的适配层。付费提交全部经 BudgetedCallService 预留与结算，
 * 读操作只做可观测对账，不阻断。业务入口只能通过 forModel/forSpeech 或只读方法访问平台。
 */
@Injectable()
export class PlatformGatewayService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
  ) {}

  forAssets(): Pick<
    PlatformAssetsClient,
    'createUpload' | 'completeUpload' | 'issueReadGrant' | 'acquireHold' | 'releaseHold'
  > {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private modelClient(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private speechClient(): SpeechGatewayClient {
    return new SpeechGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private traceOf(traceId: string | undefined): string {
    return platformTraceId(traceId ?? currentTraceId())
  }

  private boundOf(scope: PlatformGatewayScope, userId: string): Bound {
    return {
      userId,
      caller: { ownerNamespace: scope.ownerNamespace, actorId: userId },
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: scope.projectId ?? '',
      },
    }
  }

  private callerOfBound<T extends { readonly ownerNamespace: string }>(
    bound: Bound | SpeechBound,
    caller: T,
  ): T {
    if (caller.ownerNamespace !== bound.scope.ownerNamespace) {
      accessFail('OWNER_NAMESPACE_MISMATCH', '调用身份与工作空间命名空间不一致', 403, 'namespace_mismatch')
    }
    return caller
  }

  private speechBoundOf(scope: PlatformGatewayScope, userId: string): SpeechBound {
    const bound = this.boundOf(scope, userId)
    return {
      scope: bound.scope,
      userId,
      caller: { ownerNamespace: bound.caller.ownerNamespace, actorId: userId },
    }
  }

  private async handleCallError(
    handle: Awaited<ReturnType<BudgetedCallService['reserve']>>,
    error: unknown,
  ): Promise<never> {
    try {
      await this.budgeted.handleError(handle, error)
    } catch (budgetError) {
      logBudgetReconcileFailure('budget.call_error_reconcile_failed', budgetError)
    }
    throw error
  }

  private async submitModel(
    bound: Bound,
    input: ModelInvocationInput,
    traceId: string,
  ): Promise<ModelInvocationSubmitResult> {
    const client = this.modelClient()
    const trace = this.traceOf(traceId)
    const handle = await this.budgeted.reserve({
      scope: bound.scope,
      userId: bound.userId,
      taskKind: 'model_invocation',
      ...(bound.price && { price: bound.price }),
      resolveModel: () => authorizedBudgetModel(client, bound.caller, input, trace),
      operation: input.purpose,
      idempotencyKey: input.idempotencyKey,
    })
    let result: ModelInvocationSubmitResult
    try {
      result = await client.submitInvocation(bound.caller, input, trace)
    } catch (error) {
      return this.handleCallError(handle, error)
    }
    await this.budgeted.wrapInvocationResponse({
      handle,
      invocation: result.invocation,
      readDetail: detailReader(client, bound.caller, trace),
    })
    return result
  }

  private async readModel(
    bound: Bound,
    caller: ModelGatewayCaller,
    read: (client: ModelGatewayClient, trace: string) => Promise<ModelInvocationView>,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const effective = this.callerOfBound(bound, caller)
    const client = this.modelClient()
    const trace = this.traceOf(traceId)
    const invocation = await read(client, trace)
    await reconcileReadSafe(this.budgeted, {
      scope: bound.scope,
      reference: { usageId: invocation.usageId, executionId: invocation.providerRequestId },
      terminal: invocationStatusIsTerminal(invocation.status),
      readDetail: detailReader(client, effective, trace),
    })
    return invocation
  }

  private boundedModelApi(bound: Bound, managed: boolean): ModelGatewayApi {
    const reads =
      (
        fn: (
          client: ModelGatewayClient,
          caller: ModelGatewayCaller,
          trace: string,
        ) => Promise<ModelInvocationView>,
      ) =>
      (caller: ModelGatewayCaller, traceId: string) =>
        this.readModel(bound, caller, (client, trace) => fn(client, caller, trace), traceId)
    return {
      listCapabilities: (caller, query, traceId) =>
        this.modelClient().listCapabilities(this.callerOfBound(bound, caller), query, this.traceOf(traceId)),
      submitInvocation: (caller, input, traceId) =>
        managed
          ? this.submitModel(bound, input, traceId)
          : this.modelClient().submitInvocation(
              this.callerOfBound(bound, caller),
              input,
              this.traceOf(traceId),
            ),
      lookupInvocation: (caller, key, traceId) =>
        managed
          ? reads((client, effective, trace) => client.lookupInvocation(effective, key, trace))(
              caller,
              traceId,
            )
          : this.modelClient().lookupInvocation(
              this.callerOfBound(bound, caller),
              key,
              this.traceOf(traceId),
            ),
      getInvocation: (caller, id, traceId) =>
        managed
          ? reads((client, effective, trace) => client.getInvocation(effective, id, trace))(caller, traceId)
          : this.modelClient().getInvocation(this.callerOfBound(bound, caller), id, this.traceOf(traceId)),
      cancelInvocation: (caller, id, traceId) =>
        managed
          ? reads((client, effective, trace) => client.cancelInvocation(effective, id, trace))(
              caller,
              traceId,
            )
          : this.modelClient().cancelInvocation(this.callerOfBound(bound, caller), id, this.traceOf(traceId)),
      getUsageDetail: (caller, usageId, traceId) =>
        this.modelClient().getUsageDetail(this.callerOfBound(bound, caller), usageId, this.traceOf(traceId)),
    }
  }

  /** 模型调用统一入口：提交经预算预留与结算，查询/取消做可观测对账。 */
  forModel(scope: PlatformGatewayScope, userId: string, price?: ConfirmedCallPrice): ModelGatewayApi {
    const bound = this.boundOf(scope, userId)
    return this.boundedModelApi(price ? { ...bound, price } : bound, true)
  }

  /**
   * JM 生成使用自身分段预留（统一预算账本 taskId），因此提交不再重复预留；
   * 仅限 jm-access 绑定使用，其他入口一律使用 forModel。
   */
  externalLedgerModelApi(scope: PlatformGatewayScope, userId: string): ModelGatewayApi {
    return this.boundedModelApi(this.boundOf(scope, userId), false)
  }

  private async finishSpeech(
    bound: SpeechBound,
    caller: SpeechGatewayCaller,
    usageId: string | null,
    terminal: boolean,
    trace: string,
  ) {
    const effective = this.callerOfBound(bound, caller)
    const client = this.speechClient()
    try {
      await this.budgeted.reconcileByReference({
        scope: bound.scope,
        reference: { usageId, executionId: null },
        terminal,
        readDetail: (id) => client.getUsageDetail(effective, id, trace),
      })
    } catch (error) {
      logBudgetReconcileFailure('budget.speech_read_reconcile_failed', error)
    }
  }

  private async submitSpeech<T extends { readonly usageId: string | null; readonly status: string }>(input: {
    readonly bound: SpeechBound
    readonly caller: SpeechGatewayCaller
    readonly idempotencyKey: string
    readonly model: Pick<ModelInvocationInput, 'purpose' | 'profileKey'>
    readonly terminal: (status: string) => boolean
    readonly traceId: string
    readonly submit: (client: SpeechGatewayClient, trace: string) => Promise<T>
    readonly readDetail: (
      client: SpeechGatewayClient,
      usageId: string,
      trace: string,
    ) => Promise<UnifiedUsageDetail>
  }): Promise<T> {
    const effective = this.callerOfBound(input.bound, input.caller)
    const client = this.speechClient()
    const trace = this.traceOf(input.traceId)
    const handle = await this.budgeted.reserve({
      scope: input.bound.scope,
      userId: effective.actorId,
      taskKind: 'speech',
      resolveModel: () => authorizedBudgetModel(this.modelClient(), effective, input.model, trace),
      operation: input.model.purpose,
      idempotencyKey: input.idempotencyKey,
    })
    let view: T
    try {
      view = await input.submit(client, trace)
    } catch (error) {
      return this.handleCallError(handle, error)
    }
    await this.budgeted.finish(
      handle,
      { usageId: view.usageId, executionId: null },
      (usageId) => input.readDetail(client, usageId, trace),
      input.terminal(view.status),
    )
    return view
  }

  private async submitSpeechOperation<T extends { readonly usageId: string | null; readonly status: string }>(
    bound: SpeechBound,
    caller: SpeechGatewayCaller,
    traceId: string,
    request: {
      readonly idempotencyKey: string
      readonly model: Pick<ModelInvocationInput, 'purpose' | 'profileKey'>
      readonly terminal: (status: string) => boolean
      readonly submit: (
        client: SpeechGatewayClient,
        effective: SpeechGatewayCaller,
        trace: string,
      ) => Promise<T>
    },
  ): Promise<T> {
    const effective = this.callerOfBound(bound, caller)
    return this.submitSpeech({
      bound,
      caller: effective,
      idempotencyKey: request.idempotencyKey,
      model: request.model,
      terminal: request.terminal,
      traceId,
      submit: (client, trace) => request.submit(client, effective, trace),
      readDetail: (client, usageId, trace) => client.getUsageDetail(effective, usageId, trace),
    })
  }

  private async readSpeechOperation<T extends { readonly usageId: string | null; readonly status: string }>(
    bound: SpeechBound,
    caller: SpeechGatewayCaller,
    traceId: string,
    terminal: ((status: string) => boolean) | undefined,
    read: (client: SpeechGatewayClient, effective: SpeechGatewayCaller, trace: string) => Promise<T>,
  ): Promise<T> {
    const effective = this.callerOfBound(bound, caller)
    const trace = this.traceOf(traceId)
    const view = await read(this.speechClient(), effective, trace)
    const isTerminal = terminal ? terminal(view.status) : speechTerminal(view.status)
    await this.finishSpeech(bound, effective, view.usageId, isTerminal, trace)
    return view
  }

  private boundedSpeechApi(bound: SpeechBound): SpeechGatewayApi {
    return {
      submitTranscription: (caller, input, traceId) =>
        this.submitSpeechOperation(bound, caller, traceId, {
          idempotencyKey: input.idempotencyKey,
          model: input.model,
          terminal: speechTerminal,
          submit: (client, effective, trace) => client.submitTranscription(effective, input, trace),
        }),
      getTranscription: (caller, id, traceId) =>
        this.readSpeechOperation(bound, caller, traceId, undefined, (client, effective, trace) =>
          client.getTranscription(effective, id, trace),
        ),
      cancelTranscription: (caller, id, traceId) =>
        this.readSpeechOperation(bound, caller, traceId, undefined, (client, effective, trace) =>
          client.cancelTranscription(effective, id, trace),
        ),
      submitAnalysis: (caller, input, traceId) =>
        this.submitSpeechOperation(bound, caller, traceId, {
          idempotencyKey: input.idempotencyKey,
          model: input.model,
          terminal: speechTerminal,
          submit: (client, effective, trace) => client.submitAnalysis(effective, input, trace),
        }),
      getAnalysis: (caller, id, traceId) =>
        this.readSpeechOperation(bound, caller, traceId, undefined, (client, effective, trace) =>
          client.getAnalysis(effective, id, trace),
        ),
      cancelAnalysis: (caller, id, traceId) =>
        this.readSpeechOperation(bound, caller, traceId, undefined, (client, effective, trace) =>
          client.cancelAnalysis(effective, id, trace),
        ),
      submitSynthesis: (caller, input, traceId) =>
        this.submitSpeechOperation(bound, caller, traceId, {
          idempotencyKey: input.idempotencyKey,
          model: input.model,
          terminal: () => true,
          submit: (client, effective, trace) => client.submitSynthesis(effective, input, trace),
        }),
      getSynthesis: (caller, id, traceId) =>
        this.readSpeechOperation(
          bound,
          caller,
          traceId,
          () => true,
          (client, effective, trace) => client.getSynthesis(effective, id, trace),
        ),
    }
  }

  /** 语音调用统一入口：提交经预算预留与结算，查询/取消做可观测对账。 */
  forSpeech(scope: PlatformGatewayScope, userId: string): SpeechGatewayApi {
    return this.boundedSpeechApi(this.speechBoundOf(scope, userId))
  }

  /** 只读模型能力查询，不预留、不调用供应商。 */
  async listCapabilities(
    scope: PlatformGatewayScope,
    userId: string,
    query: ModelCapabilitiesQuery,
    traceId?: string,
  ): Promise<ModelCapabilityView[]> {
    const bound = this.boundOf(scope, userId)
    return this.modelClient().listCapabilities(bound.caller, query, this.traceOf(traceId))
  }
}
