import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'

type ModelBudget = {
  entitlementId: string
  workspaceId: string
  workbench: 'cy' | 'ic' | 'jm'
  model: string
  operation: string
  taskKind?:
    | 'model_invocation'
    | 'speech'
    | 'book_free'
    | 'node_frame'
    | 'clip_frame'
    | 'clip_sample'
    | 'narration_tail_frame'
    | 'narration_compose'
  limitAmountCny?: { currency: 'CNY'; amount: string }
  terms?: readonly {
    unit: 'provider_fee_micros' | 'compute_ms' | 'total_tokens'
    estimateAmount: number
    estimateAmountCny?: { currency: 'CNY'; amount: string }
  }[]
  alsoFund?: readonly string[]
}

export async function configureTestModelBudget(
  apiBase: string,
  account: { cookie: string; userId: string },
  {
    entitlementId,
    workspaceId,
    workbench,
    model,
    operation,
    taskKind = 'model_invocation',
    terms = [
      { unit: 'provider_fee_micros', estimateAmount: 100 },
      { unit: 'compute_ms', estimateAmount: 50 },
    ],
    limitAmountCny,
    alsoFund = [],
  }: ModelBudget,
): Promise<void> {
  assert.ok(entitlementId, '测试预算必须绑定开通号')
  const client = createApiClient(apiBase)
  const base = `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${workbench}/usage`
  for (const userId of new Set([account.userId, ...alsoFund])) {
    for (const { unit } of terms) {
      const budget = await client.request(`${base}/budgets`, {
        method: 'PUT',
        cookie: account.cookie,
        body: {
          entitlementId,
          userId,
          model,
          unit,
          limitAmount: 1_000_000,
          ...(unit === 'provider_fee_micros' && limitAmountCny && { limitAmountCny }),
        },
      })
      assert.equal(budget.status, 200, `测试预算配置失败 ${budget.status}`)
    }
  }
  const rule = await client.request(`${base}/pricing-rules`, {
    method: 'POST',
    cookie: account.cookie,
    body: {
      entitlementId,
      taskKind,
      operation,
      model,
      terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
    },
  })
  assert.equal(rule.status, 201, `测试定价配置失败 ${rule.status}`)
}
