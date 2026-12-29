import type { BudgetAccountRecord, BudgetReservationRecord, PricingRuleTermRecord } from './budget-records.js'
import type { SetBudgetAccountInput } from './usage-store-types.js'

export interface AccountChange<T> {
  readonly data: Record<string, unknown>
  readonly result: T
}

export const MAX_AMOUNT = BigInt(Number.MAX_SAFE_INTEGER)

export function canReserve(account: BudgetAccountRecord, estimate: number): boolean {
  // 先抵扣冲正，避免安全整数相加后丢失最低位。
  return (
    estimate <=
    account.limitAmount - account.reservedAmount - (account.settledAmount - account.reversedAmount)
  )
}

export function accountKey(record: BudgetAccountRecord | BudgetReservationRecord) {
  const { workspaceId, ownerNamespace, workbench, userId, model, unit, feeCurrency } = record
  return { workspaceId, ownerNamespace, workbench, userId, model, unit, feeCurrency: feeCurrency ?? null }
}

export function hasReceipt(row: BudgetReservationRecord): boolean {
  return Boolean(
    row.status !== 'reserved' ||
    row.metadata?.modelInvocationId ||
    row.metadata?.speechOrder ||
    row.executionId !== null ||
    row.usageId !== null,
  )
}

export function isAttemptList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string')
}

export type PayableCoverage = 'ok' | 'insufficient' | 'missing'

export function payableCoverage(
  rules: readonly { readonly id: string; readonly model: string }[],
  terms: readonly PricingRuleTermRecord[],
  accounts: readonly BudgetAccountRecord[],
): PayableCoverage {
  let insufficient = false
  for (const rule of rules) {
    const prices = terms.filter((term) => term.ruleId === rule.id)
    if (prices.length === 0) continue
    const matches = prices.map((term) => ({
      term,
      account: accounts.find(
        (item) =>
          item.model === rule.model && item.unit === term.unit && item.feeCurrency === term.feeCurrency,
      ),
    }))
    if (matches.some(({ account }) => !account)) continue
    if (matches.every(({ term, account }) => account && canReserve(account, term.estimateAmount))) return 'ok'
    insufficient = true
  }
  return insufficient ? 'insufficient' : 'missing'
}

export function budgetAccountKey(input: SetBudgetAccountInput) {
  return {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    userId: input.userId,
    model: input.model,
    unit: input.unit,
  }
}

export function newBudgetAccountData(input: SetBudgetAccountInput, id: string) {
  return {
    id,
    ...budgetAccountKey(input),
    feeCurrency: input.feeCurrency ?? null,
    limitAmount: BigInt(input.limitAmount),
    reservedAmount: 0n,
    settledAmount: 0n,
    reversedAmount: 0n,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
  }
}
