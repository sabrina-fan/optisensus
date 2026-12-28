import assert from 'node:assert/strict'
import { configureTestModelBudget } from '../../../api/test/support/model-budget-test-api.mts'
import { permissionApiRequest } from './permissions-web-api.mts'

type BudgetArgs = Parameters<typeof configureTestModelBudget>

// 只为合法配置取号。每批写入固定同一开通号，撤权后不刷新重试。
export async function budgetEntitlementId(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: BudgetArgs[2]['workbench'],
): Promise<string> {
  const state = await permissionApiRequest(
    apiBase,
    `/v1/workspaces/${encodeURIComponent(workspaceId)}/roles`,
    {
      cookie,
    },
  )
  assert.equal(state.status, 200, state.text)
  const openings = state.body.workbenches
  assert.ok(Array.isArray(openings))
  const matches = openings.filter(
    (entry: unknown): entry is { entitlementId: unknown } =>
      typeof entry === 'object' &&
      entry !== null &&
      'workbench' in entry &&
      entry.workbench === workbench &&
      'entitlementId' in entry,
  )
  assert.equal(matches.length, 1, `未找到唯一的 ${workbench} 工作台开通记录`)
  const id = matches[0]?.entitlementId
  assert.ok(typeof id === 'string' && id.length > 0, '预算配置缺少工作台开通号')
  return id
}

export async function configureWebModelBudget(
  apiBase: string,
  account: BudgetArgs[1],
  input: Omit<BudgetArgs[2], 'entitlementId'>,
): Promise<void> {
  const entitlementId = await budgetEntitlementId(apiBase, account.cookie, input.workspaceId, input.workbench)
  const budget = { ...input, entitlementId }
  await configureTestModelBudget(apiBase, account, budget)
}
