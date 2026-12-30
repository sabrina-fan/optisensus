import { createHmac } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError, accessFail } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { BudgetedCallService } from './budgeted-call.service.js'
import { IdentityService } from './identity.service.js'
import { resolveIdentityConfig } from './identity-config.js'
import {
  authorizeProjectCall,
  createPlatformAssets,
  detailReader,
  modelTrace,
  registrationScopeOf,
} from './model-gateway-budget.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { registerGeneratedArtifacts } from './model-gateway-generation.js'
import type { ModelGatewayProjectRoute } from './model-gateway.service.js'

import { isRecord, parseInvocationId } from './mp-005-contract.js'
import { parseGenerationOutput } from './mp-005-generation.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { projectVideoOrders } from './video-order.js'
import type { VideoOrder, VideoOwner } from './video-order-types.js'
import { mapBudgetError } from './budgeted-call-errors.js'

function invalid(): never {
  accessFail('INVALID_INPUT', '视频请求不合法', 400, 'invalid_video')
}
function missing(): never {
  accessFail('VIDEO_ORDER_NOT_FOUND', '未找到本项目的视频原单', 404, 'video_missing')
}

function videoFee(order: VideoOrder) {
  const { estimate, gross, refunded, priceVersion, review, source } = order
  return {
    estimate,
    gross,
    refunded,
    ...(order.meterOnly && { calculatedCny: order.calculatedCny ?? null }),
    net: gross === null ? null : gross - refunded,
    source: source ?? 'provider',
    priceVersion,
    review,
    overrunRisk: estimate === null,
    overBudget: order.overBudget ?? false,
  }
}
function historyView(order: VideoOrder) {
  const {
    taskId,
    operation,
    idempotencyKey,
    model,
    profileKey,
    configVersion,
    resolution,
    invocationId,
    state,
    invocationStatus,
  } = order
  return {
    taskId,
    operation,
    idempotencyKey,
    model,
    profileKey,
    configVersion,
    resolution,
    invocationId,
    state,
    invocationStatus,
    ...(order.provider === 'jimeng' ? { cancellable: false } : {}),
    ...(order.provider === 'jimeng' && order.statusReason === 'JIMENG_NEED_LOGIN'
      ? { statusReason: 'JIMENG_NEED_LOGIN' }
      : {}),
    ...(order.meterOnly && { usage: order.usage, usageId: order.usageId, provider: order.provider }),
    fee: videoFee(order),
  }
}

type Context = Awaited<ReturnType<VideoOrderApi['context']>>
@Injectable()
export class VideoOrderApi {
  constructor(
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
  ) {}

  async context(route: ModelGatewayProjectRoute) {
    const { call, scope } = await authorizeProjectCall(this.workbench, route, 'models.invocations.generate')
    const owner = { scope: call.scope, userId: call.userId }
    const key = resolveIdentityConfig().auth.sessionSecret
    if (!key) accessFail('AUTH_NOT_CONFIGURED', '身份服务未配置', 503, 'missing_session_secret')
    const secret = createHmac('sha256', key).update('video-order-confirmation-v1').digest()
    const assets = await this.assets.store()
    const client = this.gateway.forModel(owner.scope, owner.userId)
    const orders = projectVideoOrders(
      {
        assets,
        client,
        budgeted: this.budgeted,
        secret,
        managed: (price) => this.gateway.forModel(owner.scope, owner.userId, price),
      },
      owner,
    )
    return {
      owner,
      orders,
      assets,
      client,
      caller: call.caller,
      registration: registrationScopeOf(scope),
      store: await this.budgeted.videoOrders(),
    }
  }
  async history(route: ModelGatewayProjectRoute) {
    const { owner, store } = await this.context(route)
    return { orders: (await store.history(owner).catch(mapBudgetError)).map(historyView) }
  }
  async quote(route: ModelGatewayProjectRoute, body: unknown) {
    const ctx = await this.context(route)
    return { quote: await ctx.orders.preview(body) }
  }
  async submit(route: ModelGatewayProjectRoute, body: unknown) {
    const ctx = await this.context(route)
    if (!isRecord(body)) invalid()
    const { confirmation, ...input } = body
    if (typeof confirmation !== 'string')
      accessFail('PRICE_CHANGED', '请先核对并确认视频费用', 409, 'video_confirmation_required')
    const { invocation, replayed } = await ctx.orders
      .submit(input, confirmation)
      .catch(async (error: unknown) => {
        if (!(error instanceof AccessError) || error.code !== 'PLATFORM_UNAVAILABLE') throw error
        const original = await ctx.orders.find(input).catch(() => null)
        if (!original || original.state === 'rejected') throw error
        const receipt = await ctx.orders
          .recover(original.operation, original.idempotencyKey)
          .catch(() => null)
        if (!receipt) throw error
        return { invocation: receipt, replayed: true }
      })
    return { ...(await this.result(ctx, invocation)), replayed }
  }
  // 内部入口用自己的稳定任务键恢复。只有从未建立原单才允许继续核价。
  async resume(route: ModelGatewayProjectRoute, operation: string, idempotencyKey: string) {
    const ctx = await this.context(route)
    const prior = await ctx.orders.recover(operation, idempotencyKey)
    if (!prior) return null
    const current =
      prior.status === 'pending' || prior.status === 'running'
        ? await this.refresh(ctx.owner, prior.invocationId)
        : prior
    return this.result(ctx, current)
  }
  async recover(route: ModelGatewayProjectRoute, body: unknown) {
    const ctx = await this.context(route)
    if (
      !isRecord(body) ||
      Object.keys(body).length !== 2 ||
      typeof body.operation !== 'string' ||
      typeof body.idempotencyKey !== 'string'
    )
      invalid()
    const invocation = await ctx.orders.recover(body.operation, body.idempotencyKey)
    if (!invocation) missing()
    return { ...(await this.result(ctx, invocation)), replayed: true }
  }
  async read(route: ModelGatewayProjectRoute, body: unknown, cancel: boolean) {
    const ctx = await this.context(route)
    if (!isRecord(body) || Object.keys(body).length !== 1) invalid()
    const id = parseInvocationId(body.invocationId)
    if (!id) invalid()
    const invocation = await this.refresh(ctx.owner, id, cancel)
    return this.result(ctx, invocation)
  }
  async refresh(owner: VideoOwner, id: string, cancel = false) {
    const store = await this.budgeted.videoOrders()
    const handle = await store.byInvocation(owner, id).catch(mapBudgetError)
    if (!handle) missing()
    if (cancel && handle.video.provider === 'jimeng')
      accessFail('MODEL_CANCEL_UNSUPPORTED', '本机即梦通道不可取消', 422, 'jimeng_not_cancellable')
    const caller = { actorId: owner.userId, ownerNamespace: owner.scope.ownerNamespace }
    const client = this.gateway.forModel(owner.scope, owner.userId),
      trace = modelTrace()
    const invocation = cancel
      ? await client.cancelInvocation(caller, id, trace)
      : await client.getInvocation(caller, id, trace)
    await this.budgeted
      .wrapInvocationResponse({ handle, invocation, readDetail: detailReader(client, caller, trace) })
      .catch(mapBudgetError)
    return invocation
  }
  private async result(ctx: Context, invocation: ModelInvocationView) {
    const handle = await ctx.store.byInvocation(ctx.owner, invocation.invocationId).catch(mapBudgetError)
    if (!handle) missing()
    const fee = videoFee(handle.video)
    const receipt = {
      owner: ctx.owner,
      invocation,
      kind: 'video',
      source: 'recover',
      videoReview: handle.video.review !== null || (invocation.status === 'succeeded' && fee.gross === null),
    } as const
    if (invocation.status !== 'succeeded') {
      await ctx.assets.saveGenerationReceipt({ ...receipt, registered: [] })
      return { invocation, fee, generation: null, registered: [] }
    }
    const generation = parseGenerationOutput(invocation.output, {
      kind: 'video',
      ...(handle.video.count && { count: handle.video.count }),
    })
    if (!generation) accessFail('PLATFORM_RESPONSE_INVALID', '视频输出不匹配', 502, 'invalid_video')
    const registered = await registerGeneratedArtifacts(
      ctx.assets,
      createPlatformAssets(this.identity),
      ctx.caller,
      ctx.registration,
      generation,
    )
    await ctx.assets.saveGenerationReceipt({ ...receipt, registered })
    return { invocation, fee, generation, registered }
  }
  async recheck(order: VideoOrder) {
    const { scope, userId, operation, idempotencyKey, profileKey } = order
    return this.gateway.recoverModelOrder(scope, {
      userId,
      operation,
      idempotencyKey,
      profileKey,
      invocationId: order.invocationId ?? null,
    })
  }
}
