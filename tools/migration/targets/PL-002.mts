import type {
  BudgetAccountRecord,
  BudgetReservationRecord,
  UsageUnit,
} from '../../../apps/api/src/budget-records.ts'
import type { ReservationScope } from '../../../apps/api/src/budget-scope.ts'
import { runAdapter } from '../adapter.mts'

const { planSettlement, assertReservationsInScope } = await import('../../../apps/api/src/budget-scope.ts')
const { TaskError } = await import('../../../apps/api/src/task-policy.ts')
const { accountView } = await import('../../../apps/api/src/usage-policy.ts')

type Term = [UsageUnit, number, number]
type Input =
  | { terms: Term[]; measured: Record<string, number> }
  | { scope: ReservationScope }
  | Pick<BudgetAccountRecord, 'limitAmount' | 'reservedAmount' | 'settledAmount' | 'reversedAmount'>

const identity = {
  workspaceId: 'w1',
  ownerNamespace: 'ns1',
  workbench: 'cy',
  userId: 'u1',
  model: 'test',
  version: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

function reservation([unit, multiplierNumerator, multiplierDenominator]: Term): BudgetReservationRecord {
  return {
    ...identity,
    unit,
    multiplierNumerator,
    multiplierDenominator,
    id: 'res-' + unit,
    accountId: 'acct-' + unit,
    projectId: 'p1',
    taskId: 't1',
    jmTaskId: null,
    metadata: null,
    pricingRuleId: 'rule1',
    status: 'reserved',
    estimatedAmount: 300,
    settledAmount: 0,
    reversedAmount: 0,
    measuredQuantity: null,
    executionId: null,
    usageId: null,
    releaseReason: null,
    settledAt: null,
    releasedAt: null,
  }
}

await runAdapter((input: Input) => {
  if ('terms' in input) {
    const result = planSettlement(input.terms.map(reservation), input.measured)
    if ('review' in result) return result
    return result.map((step) => ({ unit: step.reservation.unit, charge: step.charge }))
  }
  if ('scope' in input) {
    try {
      assertReservationsInScope([reservation(['compute_ms', 1, 1])], input.scope)
      return { allowed: true }
    } catch (error) {
      if (error instanceof TaskError && error.code === 'RESERVATION_NOT_FOUND') return { code: error.code }
      throw error
    }
  }
  const { availableAmount } = accountView({ ...identity, ...input, id: 'a1', unit: 'provider_fee_micros' })
  return { availableAmount }
})
