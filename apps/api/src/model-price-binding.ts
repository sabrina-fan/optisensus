import { modelMeterOnly } from './budget-policy.js'
import { pinnedTextRequest } from './text-model-policy.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { accessFail } from './access-policy.js'
import { FEE_UNIT } from './budget-cny.js'
import { parseCny } from './cny.js'
import type { BudgetedCallHandle } from './budgeted-call-types.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import type { ModelInvocationInput } from './mp-005-contract.js'

function changed(): never {
  accessFail('PRICE_CHANGED', '模型价格已更新，请重新核价', 409, 'price_changed')
}

function replayPrice(prior: unknown, request: ModelInvocationInput) {
  if (typeof prior !== 'string' || !prior)
    accessFail('MODEL_PRICE_UNVERIFIED', '原单价目未核实，请查询原单', 409, 'price_unverified')
  if (request.expectedPriceVersion && prior !== request.expectedPriceVersion)
    accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '重放必须使用原单价目', 409, 'price_conflict')
  return { ...request, expectedPriceVersion: prior }
}

// 已绑定的订单不读取新价目。未绑定的预留只允许按同一请求、同一金额提交。
export async function pricedRequest(
  client: ModelGatewayClient,
  handle: BudgetedCallHandle,
  request: ModelInvocationInput,
  trace: string,
): Promise<ModelInvocationInput> {
  const pinned = pinnedOrder(handle, request)
  if (pinned) return pinned
  const fee = handle.reservations.find((row) => row.unit === FEE_UNIT && row.feeCurrency === 'CNY')
  if (!fee) return request
  if (fee.metadata?.modelRequestDigest) return replayPrice(fee.metadata.modelPriceVersion, request)
  const caller = { actorId: handle.userId, ownerNamespace: handle.scope.ownerNamespace }
  const { expectedPriceVersion, ...unpriced } = request
  const quote = await client.quoteCost(caller, unpriced, trace)
  checkQuote(
    fee,
    quote,
    expectedPriceVersion,
    request.purpose !== 'text.generate' && modelMeterOnly(handle.scope.workbench),
  )
  return { ...request, expectedPriceVersion: quote.priceVersion }
}

export function videoRequest(order: NonNullable<BudgetedCallHandle['video']>, request: ModelInvocationInput) {
  const { purpose, profileKey, parameters, input, expectedModel } = request
  if (
    order.requestDigest !== sha256Hex(canonicalJson({ purpose, profileKey, parameters, input })) ||
    order.idempotencyKey !== request.idempotencyKey ||
    order.model !== expectedModel?.modelId ||
    order.configVersion !== expectedModel.configVersion
  )
    changed()
  return replayPrice(order.priceVersion, request)
}

function pinnedOrder(handle: BudgetedCallHandle, request: ModelInvocationInput) {
  if (handle.text) return pinnedTextRequest(handle.text, request)
  if (handle.video) return videoRequest(handle.video, request)
  return undefined
}

function checkQuote(
  fee: BudgetedCallHandle['reservations'][number],
  quote: Awaited<ReturnType<ModelGatewayClient['quoteCost']>>,
  expectedPriceVersion: string | undefined,
  allowUnknown: boolean,
) {
  if (
    (quote.estimatedCny === null && !allowUnknown) ||
    fee.multiplierNumerator !== fee.multiplierDenominator ||
    (quote.estimatedCny !== null &&
      !fee.metadata?.meterOnly &&
      parseCny(quote.estimatedCny) !== BigInt(fee.estimatedAmount)) ||
    (expectedPriceVersion !== undefined && expectedPriceVersion !== quote.priceVersion)
  )
    changed()
}
