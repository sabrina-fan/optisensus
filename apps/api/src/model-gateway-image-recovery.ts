import { isDeepStrictEqual } from 'node:util'
import { accessFail } from './access-policy.js'
import { modelKeyOf } from './budgeted-call-reconcile.js'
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
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  call: ModelCallContext,
  request: Request,
) {
  const { scope, userId, caller } = call
  const { purpose: operation, idempotencyKey, profileKey, expectedModel } = request
  const trace = modelTrace()
  const key = modelKeyOf({ scope, idempotencyKey })
  const digest = requestDigest(request)
  const inputDigest = sha256Hex(canonicalJson(request.input))
  const result = await budgeted.recoverModelInvocation(
    {
      scope,
      userId,
      operation,
      idempotencyKey,
      requireOriginal(rows) {
        if (
          !rows.length ||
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
        original.profileKey !== profileKey ||
        original.modelId !== expectedModel.modelId ||
        original.configVersion !== expectedModel.configVersion ||
        original.inputDigest !== inputDigest ||
        !sameParameters(request.parameters, original.parameters)
      )
        missing()
      return original
    },
    detailReader(client, caller, trace),
  )
  return result ?? missing()
}

// 回执可含档案默认值，但不能省略或替换原请求参数。
function sameParameters(request: Record<string, unknown>, actual: Record<string, unknown>) {
  return Object.entries(request).every(
    ([key, value]) => Object.hasOwn(actual, key) && isDeepStrictEqual(value, actual[key]),
  )
}
