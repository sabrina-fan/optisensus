import type { VideoOrder } from './video-order-types.js'
import { confirmedRule, reservationBase, type ReserveInput } from './task-budget-call-policy.js'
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
  updateCallAttempts,
  canReserve,
  incrementReserved,
  consumeReserved,
  listReservations,
} from './budget-access.js'
import { unconfiguredBudgetAllowed, type BudgetMode, type BudgetWorkspace } from './budget-policy.js'
import {
  assertReservationsInScope,
  planSettlement,
  requireScopedReservations,
  type ReservationScope,
  type SettlementStep,
} from './budget-scope.js'

export type { ReserveInput } from './task-budget-call-policy.js'
export { listReservationsInScope, requireScopedReservations, type ReservationScope } from './budget-scope.js'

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

export function reservationRows(
  input: ReserveInput,
  rule: PricingRuleRecord,
  term: PricingRuleTermRecord,
  accountId: string,
) {
  const scope = input.scope
  const reservationId = `brsv_${randomUUID()}`
  const base = reservationBase(scope, input.userId, rule, input.taskId)
  const reservation = {
    id: reservationId,
    accountId,
    ...base,
    ...(input.attemptId && {
      metadata: {
        pendingSubmissions: [input.attemptId],
        ...(input.modelKeyDigest && { modelKeyDigest: input.modelKeyDigest }),
      },
    }),
    unit: term.unit,
    feeCurrency: term.feeCurrency ?? null,
    status: 'reserved',
    estimatedAmount: BigInt(term.estimateAmount),
    multiplierNumerator: BigInt(term.multiplierNumerator),
    multiplierDenominator: BigInt(term.multiplierDenominator),
    settledAmount: 0n,
    reversedAmount: 0n,
    measuredQuantity: null,
    executionId: null,
    usageId: null,
    releaseReason: null,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
    settledAt: null,
    releasedAt: null,
  }
  const { pricingRuleId: _pricingRuleId, ...ledgerBase } = base
  const ledger = {
    id: `bldg_${randomUUID()}`,
    accountId,
    ...ledgerBase,
    unit: term.unit,
    feeCurrency: term.feeCurrency ?? null,
    reservationId,
    kind: 'reserve',
    reservedDelta: BigInt(term.estimateAmount),
    settledDelta: 0n,
    reversedDelta: 0n,
    idempotencyKey: `reserve:${reservationId}`,
    reason: null,
    createdAt: input.now,
  }
  return { reservation, ledger }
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
    where: { workspaceId, ownerNamespace, workbench },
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
  if (!(await hasBudgetAccounts(client, scope))) return []
  const rule = await confirmedRule(client, input)
  return reserveRule(client, input, rule)
}

export async function reserveRule(client: BusinessModels, input: ReserveInput, rule: PricingRuleRecord) {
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
  tag?: string,
): Promise<BudgetReservationRecord | null> {
  if (reservation.status !== 'reserved') return null
  const changed = await client.budgetReservation.updateMany({
    where: {
      id: reservation.id,
      status: 'reserved',
      version: reservation.version,
      // 绑定引用不递增版本，拒绝退款必须在写入时再核对。
      ...(reason.startsWith('platform_rejected:') && { executionId: null, usageId: null }),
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
  await client.ledgerEntry.create({ data: releaseEntry(reservation, reason, now, tag) })
  return toReservation(fresh)
}

export function releaseEntry(reservation: BudgetReservationRecord, reason: string, now: Date, tag?: string) {
  return {
    id: `bldg_${randomUUID()}`,
    ...ledgerScope(reservation),
    taskId: reservation.taskId,
    reservationId: reservation.id,
    kind: 'release',
    reservedDelta: BigInt(-reservation.estimatedAmount),
    settledDelta: 0n,
    reversedDelta: 0n,
    idempotencyKey: tag === undefined ? `release:${reservation.id}` : `release:${reservation.id}:${tag}`,
    reason,
    createdAt: now,
  }
}

export async function releaseBudget(
  client: BusinessModels,
  reservations: readonly BudgetReservationRecord[],
  reason: string,
  now: Date,
  tag?: string,
): Promise<BudgetReservationRecord[]> {
  const released: BudgetReservationRecord[] = []
  for (const reservation of reservations) {
    const entry = await releaseReservation(client, reservation, reason, now, tag)
    if (entry !== null) released.push(entry)
  }
  for (const entry of released) await consumeReserved(client, entry, now)
  return released
}

export async function settleStep(
  client: BusinessModels,
  taskId: string,
  step: SettlementStep,
  input: MeasuredUsageInput,
): Promise<void> {
  const reservation = step.reservation
  const flipped = await client.budgetReservation.updateMany({
    where: { id: reservation.id, status: 'reserved', version: reservation.version },
    data: {
      status: 'settled',
      settledAmount: BigInt(step.charge),
      measuredQuantity: BigInt(step.measured),
      executionId: input.executionId,
      usageId: input.usageId,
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
      settledDelta: BigInt(step.charge),
      reversedDelta: 0n,
      idempotencyKey: `settle:${reservation.id}`,
      reason: null,
      createdAt: input.now,
    },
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
  if (
    reservations.some(
      (entry) =>
        (entry.executionId !== null && entry.executionId !== input.executionId) ||
        (entry.usageId !== null && entry.usageId !== input.usageId),
    )
  ) {
    return { kind: 'review', reason: 'usage_reference_mismatch' }
  }
  if (reservations.some((entry) => entry.status !== 'reserved')) {
    return { kind: 'review', reason: 'reservation_state_conflict' }
  }
  const plan = planSettlement(reservations, input.measured)
  if (!Array.isArray(plan)) return { kind: 'review', reason: plan.review }
  for (const step of plan) {
    await settleStep(client, taskId, step, input)
  }
  const settled = await listReservations(client, taskId)
  for (const step of plan) await consumeReserved(client, step.reservation, input.now, step.charge)
  return { kind: 'settled', reservations: settled }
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
  return releaseBudget(client, reservations, reason, options.now, options.tag)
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

// 与结算共用单任务事务锁，防止旧请求的拒绝回执覆盖已取号的预留。
export function lockedBudget<T>(
  client: ConnectedBusinessClient,
  taskId: string,
  write: (tx: BusinessTransaction) => Promise<T>,
) {
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`budget:${taskId}`})::bigint)::text)`
    return write(tx)
  })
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
