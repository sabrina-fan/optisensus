import assert from 'node:assert/strict'
import { permissionApiRequest, type SessionAccount } from './permissions-web-api.mts'

type ModelBudget = {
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
  estimates?: { fee: number; compute: number }
  alsoFund?: readonly string[]
}

export async function configureWebModelBudget(
  apiBase: string,
  account: Pick<SessionAccount, 'cookie' | 'userId'>,
  {
    workspaceId,
    workbench,
    model,
    operation,
    taskKind = 'model_invocation',
    estimates,
    alsoFund = [],
  }: ModelBudget,
): Promise<void> {
  const base = `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${workbench}/usage`
  const terms = [
    { unit: 'provider_fee_micros', estimateAmount: estimates?.fee ?? 100 },
    { unit: 'compute_ms', estimateAmount: estimates?.compute ?? 50 },
  ]
  for (const userId of new Set([account.userId, ...alsoFund])) {
    for (const { unit } of terms) {
      const budget = await permissionApiRequest(apiBase, `${base}/budgets`, {
        method: 'PUT',
        cookie: account.cookie,
        body: { userId, model, unit, limitAmount: 1_000_000 },
      })
      assert.equal(budget.status, 200, `测试预算配置失败 ${budget.status}`)
    }
  }
  const rule = await permissionApiRequest(apiBase, `${base}/pricing-rules`, {
    method: 'POST',
    cookie: account.cookie,
    body: {
      taskKind,
      operation,
      model,
      terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
    },
  })
  assert.equal(rule.status, 201, `测试定价配置失败 ${rule.status}`)
}
