import { AccessError, accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import {
  authorizedModelOf,
  modelTrace,
  runBudgetedModelCall,
  uniqueModelProfile,
  type ModelCallContext,
} from './model-gateway-budget.js'
import { imageProof, matchesImage, openImageOrder, orderConflict } from './model-gateway-image-order.js'
import { recoverImageOrder } from './model-gateway-image-recovery.js'
import { parseVisionBody, resolveVisionInput } from './mp-005-vision.js'
import { managedText } from './text-model-policy.js'
import type { PinnedModelInput } from './mp-005-contract.js'

async function visionRequest(
  store: AssetStore,
  client: ModelGatewayClient,
  call: ModelCallContext,
  body: unknown,
  trace: string,
): Promise<PinnedModelInput> {
  const parsed = parseVisionBody(body)
  const input = await resolveVisionInput(store, call.scope, parsed)
  const profiles = await client.listCapabilities(call.caller, { purpose: parsed.model.purpose }, trace)
  const profile = uniqueModelProfile(profiles, parsed.model)
  if (!profile?.capabilities.includes('vision.analyze'))
    accessFail(
      'MODEL_AUTHORIZATION_REVOKED',
      '看图档案已不可用，请重新选择',
      403,
      'vision_profile_unavailable',
    )
  const modelId = authorizedModelOf(profile)
  const { configVersion } = profile
  const pin = parsed.model.expectedModel
  if (pin && (pin.modelId !== modelId || pin.configVersion !== configVersion)) orderConflict()
  return { ...parsed.model, input, expectedModel: { modelId, configVersion } }
}

export async function projectVision(
  store: AssetStore,
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  body: unknown,
  recover: boolean,
) {
  const trace = modelTrace()
  const request = await visionRequest(store, client, call, body, trace)
  const { purpose, profileKey, idempotencyKey } = request
  const proof = imageProof(call, request)
  const binding = await store.imageOrder(proof.id)
  if (binding && binding.requestDigest !== proof.requestDigest) orderConflict()
  const read = async () => ({
    replayed: true,
    invocation: await recoverImageOrder(store, budgeted, client, call, request),
  })
  if (recover || binding?.ready) return read()
  try {
    return await runBudgetedModelCall({
      budgeted,
      context: call,
      purpose,
      profileKey,
      idempotencyKey,
      trace,
      openClient: () => client,
      resolveModel: async () => request.expectedModel.modelId,
      async execute(gateway, traceId, { handle, bind }) {
        // 文本用量单在首次绑定时已持久化提交资格。旧入口也要覆盖无预留模式。
        if (managedText(purpose) && !binding) return gateway.submitInvocation(call.caller, request, traceId)
        if (!binding && handle.reservations.some((row) => row.metadata?.modelRequestDigest)) return read()
        const opened = await openImageOrder(store, client, call, request, {
          metered: handle.active,
          bind,
          trace: traceId,
        })
        const result = await gateway.submitInvocation(call.caller, request, traceId)
        if (!matchesImage(request, result.invocation)) orderConflict()
        if (!(await store.confirmImageOrder(opened, result.invocation.invocationId))) orderConflict()
        return result
      },
    })
  } catch (error) {
    if (error instanceof AccessError && error.code === 'IMAGE_ORDER_EXISTS') orderConflict()
    throw error
  }
}
