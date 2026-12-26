import { unconfiguredBudgetAllowed } from './budget-policy.js'
import type { BusinessModels } from '@optisensus/database'
import type { TaskScope } from './task-records.js'
import { TaskError } from './task-policy.js'
import {
  toAccount,
  toPricingRule,
  toPricingRuleTerm,
  toReservation,
  type BudgetAccountRecord,
  type BudgetReservationRecord,
  type PricingRuleRecord,
} from './budget-records.js'

export type BudgetWorkspace = Pick<TaskScope, 'workspaceId' | 'ownerNamespace' | 'workbench'>
export type BudgetMode = 'required' | 'unmetered' | 'missing'

export async function budgetMode(
  client: BusinessModels,
  scope: BudgetWorkspace,
  quote?: { userId: string; rule: PricingRuleRecord | null },
): Promise<BudgetMode> {
  const { workspaceId, ownerNamespace, workbench } = scope
  const where = { workspaceId, ownerNamespace, workbench }
  const account = await client.budgetAccount.findFirst({ where, select: { id: true } })
  if (account === null) return unconfiguredBudgetAllowed() ? 'unmetered' : 'missing'
  if (!quote?.rule) return 'required'

  // 报价只查该用户有没有对应的账户。确认时由预留事务校验可用余额和价目版本。
  const rows = await client.budgetAccount.findMany({
    where: { ...where, userId: quote.userId, model: quote.rule.model },
    select: { unit: true },
  })
  const units = new Set(rows.map((row) => row.unit))
  return quote.rule.terms.every((term) => units.has(term.unit)) ? 'required' : 'missing'
}

export interface AccountChange<T> {
  readonly data: Record<string, unknown>
  readonly result: T
}

export async function casAccount<T>(
  client: BusinessModels,
  accountId: string,
  now: Date,
  change: (account: BudgetAccountRecord) => AccountChange<T>,
): Promise<{ readonly account: BudgetAccountRecord; readonly result: T }> {
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const row = await client.budgetAccount.findUnique({ where: { id: accountId } })
    if (row === null) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
    const account = toAccount(row)
    const step = change(account)
    const updated = await client.budgetAccount.updateMany({
      where: { id: accountId, version: account.version },
      data: { ...step.data, version: { increment: 1 }, updatedAt: now },
    })
    if (updated.count === 1) {
      const fresh = await client.budgetAccount.findUnique({ where: { id: accountId } })
      if (fresh === null) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
      return { account: toAccount(fresh), result: step.result }
    }
  }
  throw new TaskError('BUDGET_CONFLICT', '预算账户并发更新冲突')
}

export async function findActivePricingRule(
  client: BusinessModels,
  scope: BudgetWorkspace,
  taskKind: string,
  operation: string,
  model?: string,
): Promise<PricingRuleRecord | null> {
  const row = await client.pricingRule.findFirst({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      taskKind,
      operation,
      ...(model === undefined ? {} : { model }),
      active: true,
    },
    orderBy: { version: 'desc' },
  })
  if (row === null) return null
  const termRows = await client.pricingRuleTerm.findMany({
    where: { ruleId: String(row.id) },
    orderBy: { unit: 'asc' },
  })
  return toPricingRule(row, termRows.map(toPricingRuleTerm))
}

export async function listReservations(
  client: BusinessModels,
  taskId: string,
): Promise<BudgetReservationRecord[]> {
  const rows = await client.budgetReservation.findMany({
    where: { taskId },
    // 与预留时的计价项顺序一致，避免结算、释放和预留交叉锁定两个账户。
    orderBy: [{ unit: 'asc' }, { accountId: 'asc' }],
  })
  return rows.map(toReservation)
}

export function canReserve(account: BudgetAccountRecord, estimate: number): boolean {
  return (
    account.reservedAmount + estimate + account.settledAmount - account.reversedAmount <= account.limitAmount
  )
}

export async function requirePayableRule(
  client: BusinessModels,
  scope: TaskScope,
  userId: string,
  request: { readonly taskKind: string; readonly operation: string },
): Promise<void> {
  const { workspaceId, ownerNamespace, workbench } = scope
  const key = { workspaceId, ownerNamespace, workbench }
  const rules = await client.pricingRule.findMany({
    where: { ...key, ...request, active: true },
    select: { id: true, model: true },
  })
  if (!rules.length) throw new TaskError('PRICING_RULE_MISSING', '任务定价或结算规则未配置')
  const [termRows, accountRows] = await Promise.all([
    client.pricingRuleTerm.findMany({ where: { ruleId: { in: rules.map((r) => String(r.id)) } } }),
    client.budgetAccount.findMany({
      where: { ...key, userId, model: { in: rules.map((r) => String(r.model)) } },
    }),
  ])
  const terms = termRows.map(toPricingRuleTerm)
  const accounts = accountRows.map(toAccount)
  let insufficient = false
  for (const rule of rules) {
    const prices = terms.filter((t) => t.ruleId === rule.id)
    if (!prices.length) continue
    const balances = accounts.filter((a) => a.model === rule.model)
    if (!prices.every((term) => balances.some((a) => a.unit === term.unit))) continue
    if (
      prices.every((term) => balances.some((a) => a.unit === term.unit && canReserve(a, term.estimateAmount)))
    )
      return
    insufficient = true
  }
  if (insufficient) throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
  throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
}
