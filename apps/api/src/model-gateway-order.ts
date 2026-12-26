import { accessFail } from './access-policy.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import type { BudgetedCallScope } from './budgeted-call-types.js'
import { detailReader, modelTrace } from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import type { ModelInvocationView } from './mp-005-views.js'

export type BudgetedOrderRecovery = {
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly operation: string
  readonly idempotencyKey: string
  readonly invocationId: string | null
  readonly profileKey: string
}

// 查单与详情只读中台；验证原单后才绑定、结算或释放，调用方不重复包装对账。
export async function recoverBudgetedModelOrder(
  budgeted: BudgetedCallService,
  client: ModelGatewayClient,
  input: BudgetedOrderRecovery,
): Promise<ModelInvocationView | null> {
  const { scope, userId, operation, idempotencyKey, invocationId, profileKey } = input
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: userId }
  const trace = modelTrace()
  return budgeted.recoverModelInvocation(
    { scope, userId, operation, idempotencyKey },
    async () => {
      const original = invocationId
        ? await client.getInvocation(caller, invocationId, trace)
        : await client.lookupInvocation(caller, idempotencyKey, trace)
      if (original.profileKey !== profileKey || (invocationId && invocationId !== original.invocationId))
        accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原调用与请求不一致', 409, 'invocation_mismatch')
      return original
    },
    detailReader(client, caller, trace),
  )
}
