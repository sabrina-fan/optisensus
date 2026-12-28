import { isDeepStrictEqual } from 'node:util'
import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { missingInvocation, modelKeyOf } from './budgeted-call-reconcile.js'
import { authorizedBudgetModel, type ModelCallContext } from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import type { ModelInvocationInput, PinnedModelInput } from './mp-005-contract.js'

export function imageProof({ scope, userId }: ModelCallContext, request: ModelInvocationInput) {
  const { purpose, profileKey, expectedModel, parameters, input, idempotencyKey } = request
  return {
    id: modelKeyOf({ scope, idempotencyKey }),
    requestDigest: sha256Hex(
      canonicalJson({
        scope,
        userId,
        purpose,
        profileKey,
        expectedModel,
        parameters,
        input,
        ...(request.expectedPriceVersion && { expectedPriceVersion: request.expectedPriceVersion }),
      }),
    ),
  }
}

export function orderConflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原键已占用，未提交生成', 409, 'image_order_conflict')
}

// 仅接受已持久化、授权且通过预算检查的首次请求。排查旧键只看是否存在，不能从旧回执补认归属。
export async function openImageOrder(
  store: AssetStore,
  client: ModelGatewayClient,
  call: ModelCallContext,
  request: ModelInvocationInput,
  {
    metered,
    trace,
    bind,
  }: { metered: boolean; trace: string; readonly bind: (request: ModelInvocationInput) => Promise<void> },
) {
  const proof = imageProof(call, request)
  await authorizedBudgetModel(client, call.caller, request, trace)
  if (!(await store.claimImageOrder(proof, metered))) orderConflict()
  // 在可能中断的首次查重前，由创建该预留的尝试绑定原始请求。
  await bind(request)
  try {
    await client.lookupInvocation(call.caller, request.idempotencyKey, trace)
  } catch (error) {
    if (!missingInvocation(error)) throw error
    if (!(await store.enableImageOrder(proof))) orderConflict()
    return proof
  }
  // 受理前明确拒绝，让本次新建的预留正常释放。
  accessFail('IMAGE_ORDER_EXISTS', '原键已占用', 422, 'image_order_exists')
}

export function matchesImage(request: PinnedModelInput, original: ModelInvocationView) {
  return (
    original.purpose === request.purpose &&
    original.profileKey === request.profileKey &&
    original.modelId === request.expectedModel.modelId &&
    original.configVersion === request.expectedModel.configVersion &&
    original.inputDigest === sha256Hex(canonicalJson(request.input)) &&
    sameParameters(request.parameters, original.parameters)
  )
}

// 回执可含档案默认值，但不能省略或替换原请求参数。
function sameParameters(request: Record<string, unknown>, actual: Record<string, unknown>) {
  return Object.entries(request).every(
    ([key, value]) => Object.hasOwn(actual, key) && isDeepStrictEqual(value, actual[key]),
  )
}
