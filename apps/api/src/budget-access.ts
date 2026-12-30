import { meterIdentity, meterBalance } from './model-meter-account.js'
import type { ReserveInput } from './budget-policy.js'
import { summaryPage } from './usage-summary-page.js'
import type { BusinessTransaction } from '@optisensus/database'
import type { VideoOwner, VideoOrder, VideoPrice } from './video-order-types.js'
import { accessFail } from './access-policy.js'
import { isDeepStrictEqual } from 'node:util'
import type { BudgetWorkspace } from './budget-policy.js'
import type { BusinessModels } from '@optisensus/database'
import type { TaskScope } from './task-records.js'
import { TaskError } from './task-policy.js'
import {
  LedgerAbort,
  toAccount,
  toLedgerEntry,
  toPricingRule,
  toPricingRuleTerm,
  toReservation,
  type BudgetAccountRecord,
  type BudgetReservationRecord,
  type PricingRuleRecord,
} from './budget-records.js'
import {
  accountKey,
  canReserve,
  hasReceipt,
  isAttemptList,
  MAX_AMOUNT,
  payableCoverage,
  type AccountChange,
} from './budget-account-policy.js'
import { SUMMARY_ACCOUNT_ORDER, summaryAccountFilter, summaryWhere } from './usage-store-policy.js'
import type { BudgetSummary, BudgetSummaryFilter } from './usage-store-types.js'
import {
  budgetReviewClosePlan,
  budgetReviewOpenPlan,
  type BudgetReviewTarget,
} from './budget-review-state.js'
import { videoRefundEntry, videoReviewEntry, videoSettlementEntry } from './budget-video-policy.js'

export { canReserve, type AccountChange }

export async function hasRuleAccounts(
  client: BusinessModels,
  scope: BudgetWorkspace,
  userId: string,
  rule: PricingRuleRecord,
): Promise<boolean> {
  const { workspaceId, ownerNamespace, workbench } = scope
  // 报价只核对用户的账户覆盖，确认时再由预留事务校验余额和价目版本。
  const rows = await client.budgetAccount.findMany({
    where: { workspaceId, ownerNamespace, workbench, userId, model: rule.model },
    select: { unit: true, feeCurrency: true },
  })
  return rule.terms.every((term) =>
    rows.some((row) => row.unit === term.unit && (row.feeCurrency ?? null) === (term.feeCurrency ?? null)),
  )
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
      where: { id: accountId, version: account.version, feeCurrency: account.feeCurrency ?? null },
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

// 等锁后 PostgreSQL 会重验余额边界。只在其他事务改变额度或实耗导致边界失效时重新取数。
export async function incrementReserved(
  client: BusinessModels,
  initial: BudgetAccountRecord,
  estimate: number,
  now: Date,
) {
  const key = { ...accountKey(initial), id: initial.id }
  let account = initial
  for (let attempt = 0; attempt < 32; attempt++) {
    if (!canReserve(account, estimate)) throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
    const available = account.limitAmount - (account.settledAmount - account.reversedAmount)
    const result = await client.budgetAccount.updateMany({
      where: {
        ...key,
        limitAmount: { gte: BigInt(account.limitAmount), lte: MAX_AMOUNT },
        settledAmount: { lte: BigInt(account.settledAmount) },
        reversedAmount: { gte: BigInt(account.reversedAmount) },
        reservedAmount: { lte: BigInt(available - estimate) },
      },
      data: { reservedAmount: { increment: BigInt(estimate) }, version: { increment: 1 }, updatedAt: now },
    })
    if (result.count === 1) return
    const row = await client.budgetAccount.findFirst({ where: key })
    if (!row) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
    account = toAccount(row)
  }
  throw new TaskError('BUDGET_CONFLICT', '预算账户并发更新冲突')
}

// budget_accounts_amounts_check 保证预留 + 实耗 - 冲正 <= 上限。
// 释放和预留内结算不会增加净占用。超出预留时仍走版本比较，按完整余额复核差额。
export async function consumeReserved(
  client: BusinessModels,
  reservation: BudgetReservationRecord,
  now: Date,
  charge?: number,
) {
  const estimate = reservation.estimatedAmount
  const debit = charge ?? 0
  const key = { ...accountKey(reservation), id: reservation.accountId }
  const delta = {
    reservedAmount: { decrement: BigInt(estimate) },
    settledAmount: { increment: BigInt(debit) },
  }
  if (debit <= estimate) {
    const changed = await client.budgetAccount.updateMany({
      where: {
        ...key,
        limitAmount: { lte: MAX_AMOUNT },
        reservedAmount: { gte: BigInt(estimate) },
        settledAmount: { lte: MAX_AMOUNT - BigInt(debit) },
      },
      data: { ...delta, version: { increment: 1 }, updatedAt: now },
    })
    if (changed.count === 1) return
  }
  await casAccount(client, key.id, now, (account) => {
    if (
      !isDeepStrictEqual(accountKey(account), accountKey(reservation)) ||
      account.reservedAmount < estimate ||
      BigInt(account.settledAmount) + BigInt(debit) > MAX_AMOUNT
    ) {
      if (charge !== undefined) throw new LedgerAbort('account_inconsistent')
      throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算账户状态不一致')
    }
    if (debit > estimate && !canReserve(account, debit - estimate))
      throw new LedgerAbort('budget_exceeded_on_settlement')
    return { data: delta, result: null }
  })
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
  const coverage = payableCoverage(
    rules.map((rule) => ({ id: String(rule.id), model: String(rule.model) })),
    terms,
    accounts,
  )
  if (coverage === 'ok') return
  if (coverage === 'insufficient') throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
  throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
}

// 与预留、释放共用任务事务锁。每次提交只可撤销自己的在途记录。
// 旧单没有记录，无法证明原请求未受理，继续允许查单和结算。
export async function updateCallAttempts(
  client: BusinessModels,
  rows: readonly BudgetReservationRecord[],
  attemptId: string,
  action: 'submit' | 'reject',
): Promise<boolean> {
  const pending = await unboundAttempts(client, rows)
  if (!pending) return false
  if (action === 'reject' && !pending.includes(attemptId)) return false
  const next = action === 'submit' ? [...pending, attemptId] : pending.filter((id) => id !== attemptId)
  for (const row of rows) {
    await client.budgetReservation.updateMany({
      where: { id: row.id, status: 'reserved' },
      data: { metadata: { ...row.metadata, pendingSubmissions: next } },
    })
  }
  return next.length === 0
}

// 同一预留的所有计量项必须一致，缺失或部分写入时不能推断整单被拒。
export async function unboundAttempts(client: BusinessModels, rows: readonly BudgetReservationRecord[]) {
  const pending = rows[0]?.metadata?.pendingSubmissions
  if (!isAttemptList(pending) || rows.some(hasReceipt)) return
  if (!rows.every((row) => isDeepStrictEqual(row.metadata?.pendingSubmissions, pending))) return
  const review = await client.ledgerEntry.findFirst({
    where: { taskId: rows[0]!.taskId, kind: 'review', id: { not: 'video:' + rows[0]!.taskId } },
    select: { id: true },
  })
  return review ? undefined : pending
}

export async function videoOpening(tx: BusinessTransaction, { scope, userId }: VideoOwner) {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  const [row] = await tx.$queryRaw<
    { column1: string | null }[]
  >`VALUES (business.video_opening(${workspaceId},${ownerNamespace},${workbench},${projectId},${userId}))`
  if (!row?.column1) accessFail('ROLE_FORBIDDEN', '视频项目不可用', 403, 'video_forbidden')
  return row.column1
}

export async function videoAccount(tx: BusinessTransaction, price: VideoPrice) {
  const { workspaceId, ownerNamespace, workbench } = price.scope
  const { model, userId } = price
  const [row] = await tx.$queryRaw<
    { column1: string | null }[]
  >`VALUES (business.lock_video_account(${workspaceId},${ownerNamespace},${workbench},${userId},${model}))`
  if (!row?.column1) throw new TaskError('BUDGET_ACCOUNT_MISSING', '人民币预算账户未配置')
  const account = await tx.budgetAccount.findUnique({ where: { id: row.column1 } })
  if (!account) throw new TaskError('BUDGET_ACCOUNT_MISSING', '预算账户不存在')
  return toAccount(account)
}

export async function videoByKey(tx: BusinessTransaction, namespace: string, key: string) {
  const [row] = await tx.$queryRaw<
    { column1: VideoOrder | null }[]
  >`VALUES (business.video_by_key(${namespace},${key}))`
  return row?.column1
}

export async function videoByInvocation(tx: BusinessTransaction, namespace: string, id: string) {
  const [row] = await tx.$queryRaw<
    { column1: VideoOrder | null }[]
  >`VALUES (business.video_by_invocation(${namespace},${id}))`
  return row?.column1
}

export async function writeVideoOrder(tx: BusinessTransaction, order: VideoOrder, create = false) {
  const { taskId, accountId } = order
  const id = 'video:' + taskId
  if (create) await tx.ledgerEntry.create({ data: videoReviewEntry(order) })
  const [row] = await tx.$queryRaw<
    { column1: boolean | null }[]
  >`VALUES (business.save_video(${id},${taskId},${accountId},${JSON.stringify(order)}::jsonb))`
  if (!row?.column1) throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '视频原单不存在')
}

export async function recordVideoDeltas(
  tx: BusinessTransaction,
  order: VideoOrder,
  first: boolean,
  refund: number,
  now: Date,
) {
  const settle = videoSettlementEntry(order, now)
  if (order.gross !== null && settle !== null && first) await tx.ledgerEntry.create({ data: settle })
  if (order.gross === null) throw new TaskError('BUDGET_CONFLICT', '缺少视频实扣')
  const reversal = videoRefundEntry(order, refund, now)
  if (reversal !== null) await tx.ledgerEntry.create({ data: reversal })
}

// Open or refresh the task-level review case while keeping runtime reservation status unchanged.
export async function openOrRefreshReviewCase(
  client: BusinessModels,
  rows: readonly BudgetReservationRecord[],
  reason: string,
  now: Date,
  evidenceChanged = false,
): Promise<boolean> {
  const plan = budgetReviewOpenPlan(rows, reason, now, evidenceChanged)
  if (plan === null) return false
  const changedActive = await client.budgetReservation.updateMany({
    where: {
      id: { in: [...plan.activeIds] },
      status: 'reserved',
      reviewVersion: plan.previousVersion,
    },
    data: { ...plan.fields, version: { increment: 1 } },
  })
  if (changedActive.count !== plan.activeIds.length) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项并发更新冲突')
  }
  if (plan.inactiveIds.length > 0) {
    const changedInactive = await client.budgetReservation.updateMany({
      where: { id: { in: [...plan.inactiveIds] }, reviewVersion: plan.previousVersion },
      data: plan.fields,
    })
    if (changedInactive.count !== plan.inactiveIds.length) {
      throw new TaskError('BUDGET_CONFLICT', '预算待核项并发更新冲突')
    }
  }
  return true
}

// Close a case only after every reservation in the task reached the terminal shape.
export async function closeReviewCase(
  client: BusinessModels,
  taskId: string,
  target: BudgetReviewTarget,
  now: Date,
  options: { readonly forceVersion?: boolean } = {},
): Promise<boolean> {
  const rows = (
    await client.budgetReservation.findMany({
      where: { taskId },
      orderBy: [{ unit: 'asc' }, { accountId: 'asc' }],
    })
  ).map(toReservation)
  const plan = budgetReviewClosePlan(rows, target, now, options.forceVersion === true)
  if (plan === null) return false
  const changed = await client.budgetReservation.updateMany({
    where: { taskId, reviewId: plan.reviewId, reviewVersion: plan.previousVersion },
    data: plan.data,
  })
  if (changed.count !== rows.length) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项并发更新冲突')
  }
  return true
}

export async function budgetSummary(
  client: BusinessModels,
  filter: BudgetSummaryFilter,
): Promise<BudgetSummary> {
  if (filter.page)
    return summaryPage(
      {
        accounts: (args) => client.budgetAccount.findMany(args),
        reservations: (args) => client.budgetReservation.findMany(args),
        entries: (args) => client.ledgerEntry.findMany(args),
        countReservations: (where) => client.budgetReservation.count({ where }),
        countEntries: (where) => client.ledgerEntry.count({ where }),
      },
      filter,
      filter.page,
    )
  const where = summaryWhere(filter)
  const orderBy = [{ createdAt: 'asc' }, { id: 'asc' }]
  const [reservations, ledger] = await Promise.all([
    client.budgetReservation.findMany({ where, orderBy }),
    client.ledgerEntry.findMany({ where, orderBy }),
  ])
  const linked = filter.taskId !== undefined || filter.projectId !== undefined
  const accounts = await client.budgetAccount.findMany({
    where: {
      ...summaryAccountFilter(filter),
      ...(linked && { id: { in: [...new Set(reservations.map((row) => String(row.accountId)))] } }),
    },
    orderBy: SUMMARY_ACCOUNT_ORDER,
  })
  return {
    accounts: accounts.map(toAccount),
    reservations: reservations.map(toReservation),
    ledgerEntries: ledger.map(toLedgerEntry),
  }
}

// 报价只读。并发确认使用唯一账户键，绝不更新已有账户的额度。
export async function meterAccount(
  client: BusinessModels,
  input: ReserveInput,
  model: string,
  create: boolean,
) {
  const { id, key, account } = meterIdentity(input, model)
  if (create) {
    const insert = { data: [account], skipDuplicates: true }
    await client.budgetAccount.createMany(insert)
  }
  return meterBalance(await client.budgetAccount.findFirst({ where: key }), id, create)
}
