import { Inject, Injectable } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { mayAdvanceSpeech } from './speech-progress.js'
import { AccessError, accessFail } from './access-policy.js'
import {
  BudgetedCallService,
  type BudgetedCallScope,
  type BudgetedCallHandle,
} from './budgeted-call.service.js'
import { recoverBudgetedModelOrder, type BudgetedOrderRecovery } from './model-gateway-order.js'
import type { ConfirmedCallPrice } from './budgeted-call-types.ts'
import { IdentityService } from './identity.service.js'
import {
  authorizedBudgetModel,
  detailReader,
  logBudgetReconcileFailure,
  lookupBudgetedInvocation,
  reconcileReadSafe,
  runBudgetedModelCall,
} from './model-gateway-budget.ts'
import { ModelGatewayClient, type ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelCapabilitiesQuery, ModelInvocationInput } from './mp-005-contract.js'
import type { ModelCapabilityView, ModelInvocationSubmitResult, ModelInvocationView } from './mp-005-views.js'
import {
  speechDetail,
  verifySpeechOrder,
  newSpeechAttempt,
  type SpeechResult,
  type SpeechReplayInput,
} from './budgeted-call-speech.js'
import { currentTraceId } from './observability-context.js'
import { platformTraceId } from './mp-005-contract.js'
import { createPlatformAssetsGateway, type PlatformAssetsGateway } from './platform-assets-gateway.js'
import { resolveApiConfig } from './platform-readiness.js'
import { SpeechGatewayClient } from './speech-gateway.client.js'

import {
  type ModelGatewayApi,
  type PlatformGatewayScope,
  type SpeechGatewayApi,
} from './platform-gateway-types.js'
import type { SpeechGatewayCaller, SpeechReadMode } from './speech-gateway.client.js'

export type { ModelGatewayApi, PlatformGatewayScope, SpeechGatewayApi } from './platform-gateway-types.js'
export type { PlatformAssetsGateway } from './platform-assets-gateway.js'

type Bound = {
  readonly price?: ConfirmedCallPrice
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly caller: ModelGatewayCaller
}
type SpeechErrorHandler = (handle: BudgetedCallHandle, error: unknown) => Promise<never>
type SpeechBound = Pick<Bound, 'scope' | 'userId' | 'caller'> & {
  readonly client: SpeechGatewayClient
  readonly onSubmitError: SpeechErrorHandler
  readonly reconcileReads: boolean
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
    @Inject(AccessDatabaseService) private readonly access?: AccessDatabaseService,
  ) {}

  forAssets(): PlatformAssetsGateway {
    return createPlatformAssetsGateway(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
  }

  private modelClient(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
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
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
    beforeResubmit?: () => Promise<void>,
  ): Promise<ModelInvocationSubmitResult> {
    this.callerOfBound(bound, caller)
    if (caller.actorId !== bound.userId)
      accessFail('MODEL_ACCESS_DENIED', '调用人与预算账户不一致', 403, 'actor_mismatch')
    return runBudgetedModelCall({
      ...(beforeResubmit && { beforeResubmit }),
      budgeted: this.budgeted,
      context: bound,
      ...(bound.price && { price: bound.price }),
      purpose: input.purpose,
      profileKey: input.profileKey,
      idempotencyKey: input.idempotencyKey,
      trace: this.traceOf(traceId),
      openClient: () => this.modelClient(),
      execute: (client, trace) => client.submitInvocation(bound.caller, input, trace),
    })
  }

  private async readModel(
    bound: Bound,
    caller: ModelGatewayCaller,
    id: string,
    operation: 'getInvocation' | 'cancelInvocation',
    traceId: string,
  ): Promise<ModelInvocationView> {
    this.callerOfBound(bound, caller)
    if (caller.actorId !== bound.userId)
      accessFail('MODEL_ACCESS_DENIED', '查单人与预算账户不一致', 403, 'actor_mismatch')
    const client = this.modelClient()
    const trace = this.traceOf(traceId)
    const invocation = await client[operation](caller, id, trace)
    await reconcileReadSafe(this.budgeted, bound, id, invocation, detailReader(client, caller, trace))
    return invocation
  }

  private boundedModelApi(bound: Bound, managed: boolean): ModelGatewayApi {
    return {
      listCapabilities: (caller, query, traceId) =>
        this.modelClient().listCapabilities(this.callerOfBound(bound, caller), query, this.traceOf(traceId)),
      submitInvocation: (caller, input, traceId, beforeResubmit) =>
        managed
          ? this.submitModel(bound, caller, input, traceId, beforeResubmit)
          : this.modelClient().submitInvocation(
              this.callerOfBound(bound, caller),
              input,
              this.traceOf(traceId),
            ),
      lookupInvocation: (caller, key, traceId) =>
        managed
          ? lookupBudgetedInvocation(
              this.budgeted,
              this.modelClient(),
              { ...bound, caller: this.callerOfBound(bound, caller) },
              key,
              this.traceOf(traceId),
            )
          : this.modelClient().lookupInvocation(
              this.callerOfBound(bound, caller),
              key,
              this.traceOf(traceId),
            ),
      getInvocation: (caller, id, traceId) =>
        managed
          ? this.readModel(bound, caller, id, 'getInvocation', traceId)
          : this.modelClient().getInvocation(this.callerOfBound(bound, caller), id, this.traceOf(traceId)),
      cancelInvocation: (caller, id, traceId) =>
        managed
          ? this.readModel(bound, caller, id, 'cancelInvocation', traceId)
          : this.modelClient().cancelInvocation(this.callerOfBound(bound, caller), id, this.traceOf(traceId)),
      quoteCost: (caller, input, traceId) =>
        this.modelClient().quoteCost(this.callerOfBound(bound, caller), input, this.traceOf(traceId)),
      getUsageCost: (caller, usageId, traceId) =>
        this.modelClient().getUsageCost(this.callerOfBound(bound, caller), usageId, this.traceOf(traceId)),
      getUsageDetail: (caller, usageId, traceId) =>
        this.modelClient().getUsageDetail(this.callerOfBound(bound, caller), usageId, this.traceOf(traceId)),
    }
  }

  // 分镜原单属于工作台，视频和具名工作流属于项目。范围由公开入口授权后传入。
  recoverModelOrder(scope: PlatformGatewayScope, input: Omit<BudgetedOrderRecovery, 'scope'>) {
    return recoverBudgetedModelOrder(this.budgeted, this.modelClient(), {
      ...input,
      scope: this.boundOf(scope, input.userId).scope,
    })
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

  private speechCaller(bound: SpeechBound, caller: SpeechGatewayCaller) {
    this.callerOfBound(bound, caller)
    if (!caller.actorId || caller.actorId !== bound.userId)
      accessFail('SPEECH_ACCESS_DENIED', '无权访问语音任务', 403, 'speech_access_denied')
    return bound.caller
  }

  private async submitSpeechOperation<T extends SpeechResult>(
    bound: SpeechBound,
    caller: SpeechGatewayCaller,
    traceId: string,
    input: {
      readonly idempotencyKey: string
      readonly model: Pick<ModelInvocationInput, 'purpose' | 'profileKey'>
      readonly concurrent?: (handle: BudgetedCallHandle) => Promise<T>
      readonly lookup?: () => Promise<T>
      readonly submit: () => Promise<T>
    },
  ): Promise<T> {
    const effective = this.speechCaller(bound, caller)
    const trace = this.traceOf(traceId)
    let handle: BudgetedCallHandle
    try {
      handle = await this.budgeted.reserve({
        scope: bound.scope,
        userId: effective.actorId,
        taskKind: 'speech',
        resolveModel: () => authorizedBudgetModel(this.modelClient(), effective, input.model, trace),
        operation: input.model.purpose,
        idempotencyKey: input.idempotencyKey,
      })
    } catch (error) {
      if (input.lookup && error instanceof AccessError && [403, 404, 409, 502, 503].includes(error.status))
        return input.lookup()
      throw error
    }
    if (input.concurrent && !newSpeechAttempt(handle)) return input.concurrent(handle)
    let view: T
    try {
      view = await input.submit()
    } catch (error) {
      // 本次重放被拒绝不能否定之前已受理的原单。
      if (
        input.lookup ||
        handle.reservations.some((r) => r.metadata?.speechOrder || r.usageId || r.executionId)
      )
        throw error
      return bound.onSubmitError(handle, error)
    }
    await this.budgeted.reconcileSpeech({
      scope: bound.scope,
      submitted: handle,
      view,
      readDetail: speechDetail(bound.client, effective, trace, () => this.modelClient()),
    })
    return view
  }

  private speechObserver<T extends SpeechResult>(
    bound: SpeechBound,
    operation: 'refresh' | 'cancel',
    read: (caller: SpeechGatewayCaller, id: string, trace: string, mode?: SpeechReadMode) => Promise<T>,
  ) {
    return async (
      caller: SpeechGatewayCaller,
      requestedId: string,
      traceId: string,
      expected?: SpeechReplayInput,
    ) => {
      const effective = this.speechCaller(bound, caller)
      const trace = this.traceOf(traceId)
      let view = await read(effective, requestedId, trace)
      verifySpeechOrder([], view, requestedId, expected)
      if (operation === 'refresh' && !bound.reconcileReads) return view
      if (operation === 'refresh' && (await mayAdvanceSpeech(this.access, this.budgeted, bound, view))) {
        view = await read(effective, requestedId, trace, 'advance')
        verifySpeechOrder([], view, requestedId, expected)
      }
      try {
        await this.budgeted.reconcileSpeech({
          scope: bound.scope,
          requestedId,
          view,
          readDetail: speechDetail(bound.client, effective, trace, () => this.modelClient()),
        })
      } catch (error) {
        logBudgetReconcileFailure('budget.speech_read_reconcile_failed', error)
      }
      return view
    }
  }

  private speechOrders<I extends SpeechReplayInput, S extends I, T extends SpeechResult>(
    bound: SpeechBound,
    kind: string,
    lookup: (caller: SpeechGatewayCaller, input: I, trace: string) => Promise<T>,
    get: (caller: SpeechGatewayCaller, id: string, trace: string) => Promise<T>,
    submit: (caller: SpeechGatewayCaller, input: S, trace: string) => Promise<T>,
  ) {
    const recover = async (caller: SpeechGatewayCaller, input: I, traceId: string, send?: S) => {
      const effective = this.speechCaller(bound, caller)
      const replay = await this.budgeted.speechReplay({
        kind,
        operation: send ? 'submit' : 'lookup',
        input,
        scope: bound.scope,
        userId: effective.actorId,
      })
      const trace = this.traceOf(traceId)
      const read = async (reservations: BudgetedCallHandle['reservations']) => {
        const view = await replay.read(reservations, (id) =>
          id ? get(effective, id, trace) : lookup(effective, input, trace),
        )
        await this.budgeted.reconcileSpeech({
          scope: bound.scope,
          replay: { userId: effective.actorId, idempotencyKey: input.idempotencyKey },
          view,
          readDetail: speechDetail(bound.client, effective, trace, () => this.modelClient()),
        })
        return view
      }
      if (!send || replay.rows.length) return read(replay.rows)
      return this.submitSpeechOperation(bound, caller, traceId, {
        model: input.model,
        idempotencyKey: input.idempotencyKey,
        concurrent: (handle) => read(handle.reservations),
        submit: () => submit(effective, send, trace),
      })
    }
    return {
      lookup: (caller: SpeechGatewayCaller, input: I, trace: string) => recover(caller, input, trace),
      submit: (caller: SpeechGatewayCaller, input: S, trace: string) => recover(caller, input, trace, input),
    }
  }

  private boundedSpeechApi(bound: SpeechBound): SpeechGatewayApi {
    const api = bound.client
    const transcription = this.speechOrders(
      bound,
      'speech_transcription',
      api.lookupTranscription.bind(api),
      api.getTranscription.bind(api),
      api.submitTranscription.bind(api),
    )
    const analysis = this.speechOrders(
      bound,
      'speech_analysis',
      api.lookupAnalysis.bind(api),
      api.getAnalysis.bind(api),
      api.submitAnalysis.bind(api),
    )
    const synthesis = this.speechOrders(
      bound,
      'speech_synthesis',
      api.lookupSynthesis.bind(api),
      api.getSynthesis.bind(api),
      api.submitSynthesis.bind(api),
    )
    return {
      lookupTranscription: transcription.lookup,
      submitTranscription: (caller, input, traceId, recovery) => {
        if (!recovery) return transcription.submit(caller, input, traceId)
        // 仅 JM 已核对原档案和素材的显式同单补交可续签授权。普通重放按已有预留查单。
        return this.submitSpeechOperation(bound, caller, traceId, {
          idempotencyKey: input.idempotencyKey,
          model: input.model,
          lookup: () => transcription.lookup(caller, input, traceId),
          submit: () => api.submitTranscription(bound.caller, input, this.traceOf(traceId)),
        })
      },
      getTranscription: this.speechObserver(bound, 'refresh', api.getTranscription.bind(api)),
      cancelTranscription: this.speechObserver(bound, 'cancel', api.cancelTranscription.bind(api)),
      lookupAnalysis: analysis.lookup,
      submitAnalysis: analysis.submit,
      getAnalysis: this.speechObserver(bound, 'refresh', api.getAnalysis.bind(api)),
      cancelAnalysis: this.speechObserver(bound, 'cancel', api.cancelAnalysis.bind(api)),
      lookupSynthesis: synthesis.lookup,
      submitSynthesis: synthesis.submit,
      getSynthesis: this.speechObserver(bound, 'refresh', api.getSynthesis.bind(api)),
    }
  }

  /** 语音调用统一入口：提交经预算预留与结算，查询/取消做可观测对账。 */
  forSpeech(
    scope: PlatformGatewayScope,
    userId: string,
    onSubmitError: SpeechErrorHandler = (handle, error) => this.handleCallError(handle, error),
    reconcileReads = true,
  ): SpeechGatewayApi {
    const client = new SpeechGatewayClient(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
    const bound = { ...this.boundOf(scope, userId), client, onSubmitError, reconcileReads }
    return this.boundedSpeechApi(bound)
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
