import { frameEvidence } from './model-meter-receipt.js'
import { metered } from './model-meter-account.js'
import type { VideoOrder } from './video-order-types.js'
import { confirmedRule, type ReserveInput } from './task-budget-call-policy.js'
import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { TaskError } from './task-policy.js'
import {
  LedgerAbort,
  toAccount,
  ledgerScope,
  toReservation,
  type BudgetReservationRecord,
  type MeasuredUsageInput,
  type PricingRuleRecord,
  type PricingRuleTermRecord,
  type SettleBudgetResult,
} from './budget-records.js'
import {
  meterAccount,
  updateCallAttempts,
  canReserve,
  incrementReserved,
  consumeReserved,
  listReservations,
  closeReviewCase,
} from './budget-access.js'
import { unconfiguredBudgetAllowed, type BudgetMode, type BudgetWorkspace } from './budget-policy.js'
import {
  assertReservationsInScope,
  planSettlement,
  requireScopedReservations,
  type ReservationScope,
  type SettlementStep,
} from './budget-scope.js'
import { releaseEntry, reservationRows } from './budget-reservation-rows.js'
import { settlementConflict, type ReleaseReservationOptions } from './budget-reservation-policy.js'
import { lockedBudget } from './budget-lock.js'

export type { ReserveInput } from './task-budget-call-policy.js'
export { listReservationsInScope, requireScopedReservations, type ReservationScope } from './budget-scope.js'
export { releaseEntry, reservationRows }
export { lockedBudget }

export async function reservationAccounts(
  client: BusinessModels,
  input: ReserveInput,
  rule: PricingRuleRecord,
) {
  const { workspaceId, ownerNamespace, workbench } = input.scope
  const rows = await client.budgetAccount.findMany({
    where: {
      workspaceId,
      ownerNamespace,
      workbench,
      userId: input.userId,
      model: rule.model,
      unit: { in: rule.terms.map((term) => term.unit) },
    },
  })
  const accounts = new Map(rows.map(toAccount).map((account) => [account.unit, account]))
  return rule.terms.map((term) => {
    const account = accounts.get(term.unit)
    if (!account) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
    if (account.feeCurrency !== term.feeCurrency)
      throw new TaskError('BUDGET_CONFLICT', '预算与价目币种不匹配')
    if (!canReserve(account, term.estimateAmount))
      throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
    return { account, term }
  })
}

async function reserveTerm(
  client: BusinessModels,
  input: ReserveInput,
  rule: PricingRuleRecord,
  term: PricingRuleTermRecord,
  accountId: string,
): Promise<BudgetReservationRecord> {
  const rows = reservationRows(input, rule, term, accountId)
  const reservation = await client.budgetReservation.create({ data: rows.reservation })
  await client.ledgerEntry.create({ data: rows.ledger })
  return toReservation(reservation)
}

export async function budgetMode(client: BusinessModels, scope: BudgetWorkspace): Promise<BudgetMode> {
  const { workspaceId, ownerNamespace, workbench } = scope
  const existingAccount = await client.budgetAccount.findFirst({
    // 自动建立的零额度计量账户不能改变历史环境的未开户策略。
    where: { workspaceId, ownerNamespace, workbench, NOT: { id: { startsWith: 'meter_' }, limitAmount: 0n } },
    select: { id: true },
  })
  if (existingAccount === null) return unconfiguredBudgetAllowed() ? 'unmetered' : 'missing'
  return 'required'
}

export async function hasBudgetAccounts(client: BusinessModels, scope: BudgetWorkspace): Promise<boolean> {
  const mode = await budgetMode(client, scope)
  if (mode === 'missing') throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
  return mode === 'required'
}

export async function reserveBudget(
  client: BusinessModels,
  input: ReserveInput,
): Promise<BudgetReservationRecord[]> {
  const scope = input.scope
  const existing = await listReservations(client, input.taskId)
  if (existing.length > 0) {
    assertReservationsInScope(existing, scope)
    if (existing.some((entry) => entry.userId !== input.userId)) {
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '预留幂等键作用域不一致')
    }
    // 模型重试拿到最终请求并核验摘要后才登记，避免本地冲突留下虚假在途尝试。
    if (input.attemptId && !input.modelKeyDigest)
      await updateCallAttempts(client, existing, input.attemptId, 'submit')
    return existing
  }
  if (!metered(input) && !(await hasBudgetAccounts(client, scope))) return []
  const rule = await confirmedRule(client, input)
  return reserveRule(client, input, rule)
}

export async function reserveRule(client: BusinessModels, input: ReserveInput, rule: PricingRuleRecord) {
  if (metered(input)) {
    const account = await meterAccount(client, input, rule.model, true)
    const term = rule.terms.find((t) => t.unit === 'provider_fee_micros')
    return term ? [await reserveTerm(client, input, rule, { ...term, estimateAmount: 0 }, account.id)] : []
  }
  const reservations: BudgetReservationRecord[] = []
  const terms = await reservationAccounts(client, input, rule)
  // 先写本单记录，最后按计价单位顺序短暂锁住共享账户。任何一个单位不足都会回滚整个事务。
  for (const { account, term } of terms) {
    reservations.push(await reserveTerm(client, input, rule, term, account.id))
  }
  for (const { account, term } of terms) {
    await incrementReserved(client, account, term.estimateAmount, input.now)
  }
  return reservations
}

async function releaseReservation(
  client: BusinessModels,
  reservation: BudgetReservationRecord,
  reason: string,
  now: Date,
  options: ReleaseReservationOptions = {},
): Promise<BudgetReservationRecord | null> {
  if (reservation.status !== 'reserved') return null
  const enforcePlatformRejection = options.enforcePlatformRejection ?? true
  const changed = await client.budgetReservation.updateMany({
    where: {
      id: reservation.id,
      status: 'reserved',
      version: reservation.version,
      // 绑定引用不递增版本，拒绝退款必须在写入时再核对。
      ...(enforcePlatformRejection &&
        reason.startsWith('platform_rejected:') && { executionId: null, usageId: null }),
    },
    data: {
      status: 'released',
      releaseReason: reason,
      releasedAt: now,
      version: { increment: 1 },
      updatedAt: now,
    },
  })
  if (changed.count === 0) return null
  const fresh = await client.budgetReservation.findUnique({ where: { id: reservation.id } })
  if (fresh === null) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  await client.ledgerEntry.create({
    data: releaseEntry(reservation, reason, now, options.tag, options.reviewActionId),
  })
  return toReservation(fresh)
}

export async function releaseBudget(
  client: BusinessModels,
  reservations: readonly BudgetReservationRecord[],
  reason: string,
  now: Date,
  options: ReleaseReservationOptions & { readonly syncReview?: boolean } = {},
): Promise<BudgetReservationRecord[]> {
  const released: BudgetReservationRecord[] = []
  for (const reservation of reservations) {
    const entry = await releaseReservation(client, reservation, reason, now, options)
    if (entry !== null) released.push(entry)
  }
  for (const entry of released) if (!entry.metadata?.meterOnly) await consumeReserved(client, entry, now)
  if (options.syncReview !== false) {
    for (const taskId of new Set(released.map((entry) => entry.taskId))) {
      if (released.some((entry) => entry.taskId === taskId && entry.reviewId != null)) {
        await closeReviewCase(client, taskId, 'released', now)
      }
    }
  }
  return released
}

export async function settleReservation(
  client: BusinessModels,
  taskId: string,
  reservation: BudgetReservationRecord,
  input: {
    readonly charge: number
    readonly now: Date
    readonly measuredQuantity?: number | null
    readonly executionId?: string | null
    readonly usageId?: string | null
    readonly reviewActionId?: string | null
    readonly idempotencyKey?: string
  },
): Promise<void> {
  const flipped = await client.budgetReservation.updateMany({
    where: { id: reservation.id, status: 'reserved', version: reservation.version },
    data: {
      status: 'settled',
      settledAmount: BigInt(input.charge),
      ...(input.measuredQuantity === undefined
        ? {}
        : { measuredQuantity: input.measuredQuantity === null ? null : BigInt(input.measuredQuantity) }),
      ...(input.executionId === undefined ? {} : { executionId: input.executionId }),
      ...(input.usageId === undefined ? {} : { usageId: input.usageId }),
      settledAt: input.now,
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (flipped.count === 0) throw new LedgerAbort('reservation_concurrent_update')
  await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      ...ledgerScope(reservation),
      taskId,
      reservationId: reservation.id,
      kind: 'settle',
      reservedDelta: BigInt(-reservation.estimatedAmount),
      settledDelta: BigInt(input.charge),
      reversedDelta: 0n,
      idempotencyKey: input.idempotencyKey ?? `settle:${reservation.id}`,
      reason: reservation.metadata?.meterOnly ? 'meter_only' : null,
      createdAt: input.now,
      ...(input.reviewActionId ? { reviewActionId: input.reviewActionId } : {}),
    },
  })
}

export async function settleStep(
  client: BusinessModels,
  taskId: string,
  step: SettlementStep,
  input: MeasuredUsageInput,
): Promise<void> {
  await settleReservation(client, taskId, step.reservation, {
    charge: step.reservation.metadata?.meterOnly ? 0 : step.charge,
    measuredQuantity: step.measured,
    executionId: input.executionId,
    usageId: input.usageId,
    now: input.now,
  })
}

async function settleBudget(
  client: BusinessModels,
  taskId: string,
  input: MeasuredUsageInput,
): Promise<SettleBudgetResult> {
  const reservations = await listReservations(client, taskId)
  if (input.scope !== undefined) assertReservationsInScope(reservations, input.scope)
  if (reservations.length === 0) return { kind: 'skipped' }
  if (reservations.every((entry) => entry.status === 'settled')) return { kind: 'already_settled' }
  const conflict = settlementConflict(reservations, input)
  if (conflict !== null) return { kind: 'review', reason: conflict }
  await writeMeter(client, frameEvidence(reservations, input))
  const plan = planSettlement(reservations, input.measured)
  if (!Array.isArray(plan)) return { kind: 'review', reason: plan.review }
  for (const step of plan) {
    await settleStep(client, taskId, step, input)
  }
  for (const step of plan.filter((s) => !s.reservation.metadata?.meterOnly))
    await consumeReserved(client, step.reservation, input.now, step.charge)
  if (reservations.some((entry) => entry.reviewId != null)) {
    await closeSettledReview(client, taskId, input.now)
  }
  const settled = await listReservations(client, taskId)
  return { kind: 'settled', reservations: settled }
}

async function closeSettledReview(client: BusinessModels, taskId: string, now: Date): Promise<void> {
  try {
    await closeReviewCase(client, taskId, 'settled', now)
  } catch (error) {
    if (error instanceof TaskError) throw new LedgerAbort('review_case_conflict')
    throw error
  }
}

export async function releaseBudgetInScope(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  reason: string,
  options: { readonly now: Date; readonly tag?: string | undefined; readonly attemptId?: string | undefined },
): Promise<BudgetReservationRecord[]> {
  const reservations = await requireScopedReservations(client, taskId, scope)
  if (reason.startsWith('platform_rejected:')) {
    if (!options.attemptId || !(await updateCallAttempts(client, reservations, options.attemptId, 'reject')))
      return []
  }
  return releaseBudget(client, reservations, reason, options.now, options)
}

export type BudgetTxOps = {
  settleBudget(taskId: string, input: MeasuredUsageInput): Promise<SettleBudgetResult>
  reserveBudget(input: ReserveInput): Promise<BudgetReservationRecord[]>
  releaseBudget(taskId: string, reason: string, now: Date): Promise<BudgetReservationRecord[]>
  listReservations(taskId: string): Promise<BudgetReservationRecord[]>
}

export function budgetOps(client: BusinessModels): BudgetTxOps {
  return {
    settleBudget: (taskId, input) => settleBudget(client, taskId, input),
    reserveBudget: (input) => reserveBudget(client, input),
    releaseBudget: async (taskId, reason, now) =>
      releaseBudget(client, await listReservations(client, taskId), reason, now),
    listReservations: (taskId) => listReservations(client, taskId),
  }
}

// JM 必须在同一把任务锁内记下待核对。先回滚所有账户和预留写入，再登记核对原因。
export async function settleBudgetInTransaction(
  client: BusinessTransaction,
  taskId: string,
  input: MeasuredUsageInput,
): Promise<SettleBudgetResult> {
  await client.$queryRaw`SAVEPOINT jm_settlement`
  let result: SettleBudgetResult
  try {
    result = await settleBudget(client, taskId, input)
  } catch (error) {
    if (!(error instanceof LedgerAbort)) throw error
    await client.$queryRaw`ROLLBACK TO SAVEPOINT jm_settlement`
    result = { kind: 'review', reason: error.reason }
  }
  await client.$queryRaw`RELEASE SAVEPOINT jm_settlement`
  return result
}

export async function settleBudgetTransaction(
  client: ConnectedBusinessClient,
  taskId: string,
  input: MeasuredUsageInput,
): Promise<SettleBudgetResult> {
  try {
    return await lockedBudget(client, taskId, (tx) => settleBudget(tx, taskId, input))
  } catch (error) {
    if (error instanceof LedgerAbort) return { kind: 'review', reason: error.reason }
    throw error
  }
}

export async function settleVideoHold(
  tx: BusinessTransaction,
  row: BudgetReservationRecord,
  order: VideoOrder,
  now: Date,
) {
  const { gross, usageId, providerRequestId } = order
  const changed = await tx.budgetReservation.updateMany({
    where: { id: row.id, accountId: order.accountId, version: row.version, status: row.status },
    data: {
      status: 'settled',
      settledAmount: BigInt(gross!),
      measuredQuantity: BigInt(gross!),
      reversedAmount: BigInt(order.refunded),
      usageId,
      executionId: providerRequestId,
      settledAt: row.settledAt ?? now,
      updatedAt: now,
      version: { increment: 1 },
    },
  })
  if (!changed.count) throw new TaskError('BUDGET_CONFLICT', '视频预留已变更')
}

export async function lockReviewCase(
  tx: BusinessTransaction,
  input: {
    readonly workspaceId: string
    readonly ownerNamespace: string
    readonly workbench: string
    readonly projectId: string
    readonly reviewId: string
  },
): Promise<void> {
  const sample = await tx.budgetReservation.findFirst({
    where: input,
    select: { taskId: true, jmTaskId: true },
  })
  if (sample === null) return
  if (typeof sample.taskId !== 'string' || sample.taskId.length === 0) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项任务标识无效')
  }
  const taskId = sample.taskId
  const jmTaskId = typeof sample.jmTaskId === 'string' && sample.jmTaskId.length > 0 ? sample.jmTaskId : null
  if (jmTaskId !== null) {
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_budget:${jmTaskId}`})::bigint)::text)`
  }
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`budget:${taskId}`})::bigint)::text)`
}

export async function writeMeter(
  client: BusinessModels,
  evidence?: { id: string; metadata: Record<string, unknown> },
) {
  if (!evidence) return
  const { id, metadata } = evidence
  await client.budgetReservation.update({ where: { id }, data: { metadata, updatedAt: new Date() } })
}
