import type { AssetStore } from './asset-store.js'
import { imageProof, matchesImage } from './model-gateway-image-order.js'
import { accessFail } from './access-policy.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import {
  authorizedBudgetModel,
  detailReader,
  modelTrace,
  requestDigest,
  type ModelCallContext,
} from './model-gateway-budget.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import type { ModelInvocationInput } from './mp-005-contract.js'

function missing(): never {
  accessFail('MODEL_INVOCATION_NOT_FOUND', '未找到匹配的原单，未提交生成', 404, 'image_order_not_found')
}

type Request = Required<ModelInvocationInput>

// 先验证当前范围内原请求的绑定，再按键只查。没有本地证据时不能退化为命名空间内裸查。
export async function recoverImageOrder(
  store: AssetStore,
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  request: Request,
) {
  const { scope, userId, caller } = call
  const { purpose: operation, idempotencyKey, profileKey, expectedModel } = request
  const trace = modelTrace()
  const proof = imageProof(call, request)
  const key = proof.id
  const digest = requestDigest(request)
  const inputDigest = sha256Hex(canonicalJson(request.input))
  const binding = await store.imageOrder(key)
  if (binding && (!binding.ready || binding.requestDigest !== proof.requestDigest)) missing()
  const result = await budgeted.recoverModelInvocation(
    {
      scope,
      userId,
      operation,
      idempotencyKey,
      requireOriginal(rows) {
        if (
          (!rows.length && (!binding || binding.metered)) ||
          rows.some(
            (r) =>
              r.userId !== userId ||
              r.model !== expectedModel.modelId ||
              r.metadata?.modelKeyDigest !== key ||
              r.metadata.modelRequestDigest !== digest ||
              r.metadata.modelProfileKey !== profileKey ||
              r.metadata.modelInputDigest !== inputDigest,
          )
        )
          missing()
      },
    },
    async () => {
      await authorizedBudgetModel(client, caller, request, trace)
      const original = await client.lookupInvocation(caller, idempotencyKey, trace)
      if (
        (binding?.invocationId && binding.invocationId !== original.invocationId) ||
        !matchesImage(request, original)
      )
        missing()
      return original
    },
    detailReader(client, caller, trace),
  )
  if (!result) missing()
  if (binding && !binding.invocationId && !(await store.confirmImageOrder(proof, result.invocationId)))
    missing()
  return result
}
