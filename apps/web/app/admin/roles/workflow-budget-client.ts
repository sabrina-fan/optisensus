import type { Scope } from './workflow-budget.ts'

const IDENTIFIER = /^[A-Za-z0-9_:-][\w.:-]{0,127}$/u
const BENCHES = new Set<string>(['ic', 'cy', 'jm'])

export function openingBudgetRequest(
  scope: Scope,
  userId: string,
  fields: Readonly<Record<string, unknown>>,
) {
  if (
    !BENCHES.has(scope.workbench) ||
    !IDENTIFIER.test(scope.space) ||
    !IDENTIFIER.test(scope.entitlementId) ||
    !IDENTIFIER.test(userId)
  )
    throw Error('授权编号无效')
  return {
    path: '/v1/workbench/workspaces/' + scope.space + '/workbenches/' + scope.workbench + '/usage/budgets',
    method: 'PUT' as const,
    body: {
      userId,
      model: 'frame-model-v1',
      ...fields,
      createOnly: true,
      entitlementId: scope.entitlementId,
    },
  }
}
