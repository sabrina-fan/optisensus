import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { TaskError } from './task-policy.js'
import type { TaskScope } from './task-records.js'
import {
  LedgerAbort,
  toReservation,
  type BudgetReservationRecord,
  type MeasuredUsageInput,
  type PricingRuleRecord,
  type PricingRuleTermRecord,
  type SettleBudgetResult,
} from './budget-records.js'
import { canReserve, casAccount, findActivePricingRule, listReservations } from './budget-access.js'
import { unconfiguredBudgetAllowed, type BudgetMode, type BudgetWorkspace } from './budget-policy.js'
import {
  assertReservationsInScope,
  planSettlement,
  requireScopedReservations,
  type ReservationScope,
  type SettlementStep,
} from './budget-scope.js'

export interface ReserveInput {
  readonly scope: TaskScope
  readonly userId: string
  readonly taskId: string
  readonly request: { readonly taskKind: string; readonly operation: string }
  readonly model?: string | null
  readonly expectedRuleId?: string | null
  readonly now: Date
}

export { listReservationsInScope, requireScopedReservations, type ReservationScope } from './budget-scope.js'

function reservationBase(scope: TaskScope, userId: string, rule: PricingRuleRecord, taskId: string) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    workbench: scope.workbench,
    userId,
    model: rule.model,
    taskId,
    pricingRuleId: rule.id,
  }
}

async function claimReservationAccount(
  client: BusinessModels,
  input: ReserveInput,
  model: string,
  term: PricingRuleTermRecord,
): Promise<string> {
  const scope = input.scope
  const accountRow = await client.budgetAccount.findFirst({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      userId: input.userId,
      model,
      unit: term.unit,
    },
  })
  if (accountRow === null) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
  const accountId = String(accountRow.id)
  await casAccount(client, accountId, input.now, (account) => {
    const nextReserved = account.reservedAmount + term.estimateAmount
    if (!canReserve(account, term.estimateAmount)) {
      throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
    }
    return { data: { reservedAmount: BigInt(nextReserved) }, result: null }
  })
  return accountId
}

async function reserveTerm(
  client: BusinessModels,
  input: ReserveInput,
  rule: PricingRuleRecord,
  term: PricingRuleTermRecord,
): Promise<BudgetReservationRecord> {
  const scope = input.scope
  const accountId = await claimReservationAccount(client, input, rule.model, term)
  const reservationId = `brsv_${randomUUID()}`
  const base = reservationBase(scope, input.userId, rule, input.taskId)
  const reservationRow = await client.budgetReservation.create({
    data: {
      id: reservationId,
      accountId,
      ...base,
      unit: term.unit,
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
    },
  })
  const { pricingRuleId: _pricingRuleId, ...ledgerBase } = base
  await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      accountId,
      ...ledgerBase,
      unit: term.unit,
      reservationId,
      kind: 'reserve',
      reservedDelta: BigInt(term.estimateAmount),
      settledDelta: 0n,
      reversedDelta: 0n,
      idempotencyKey: `reserve:${reservationId}`,
      reason: null,
      createdAt: input.now,
    },
  })
  return toReservation(reservationRow)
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

async function confirmedRule(client: BusinessModels, input: ReserveInput): Promise<PricingRuleRecord> {
  const rule =
    input.model === null
      ? null
      : await findActivePricingRule(
          client,
          input.scope,
          input.request.taskKind,
          input.request.operation,
          input.model,
        )
  if (input.expectedRuleId !== undefined && input.expectedRuleId !== rule?.id) {
    throw new TaskError('PRICING_RULE_CHANGED', '确认的定价规则已变化')
  }
  if (rule === null || rule.terms.length === 0) {
    throw new TaskError('PRICING_RULE_MISSING', '任务定价或结算规则未配置')
  }
  return rule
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
    return existing
  }
  if (!(await hasBudgetAccounts(client, scope))) return []
  const rule = await confirmedRule(client, input)
  const reservations: BudgetReservationRecord[] = []
  for (const term of rule.terms) {
    reservations.push(await reserveTerm(client, input, rule, term))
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
    where: { id: reservation.id, status: 'reserved', version: reservation.version },
    data: {
      status: 'released',
      releaseReason: reason,
      releasedAt: now,
      version: { increment: 1 },
      updatedAt: now,
    },
  })
  if (changed.count === 0) return null
  await casAccount(client, reservation.accountId, now, (account) => {
    if (account.reservedAmount < reservation.estimatedAmount) {
      throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算账户状态不一致')
    }
    return {
      data: { reservedAmount: BigInt(account.reservedAmount - reservation.estimatedAmount) },
      result: null,
    }
  })
  const fresh = await client.budgetReservation.findUnique({ where: { id: reservation.id } })
  if (fresh === null) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      accountId: reservation.accountId,
      workspaceId: reservation.workspaceId,
      ownerNamespace: reservation.ownerNamespace,
      projectId: reservation.projectId,
      workbench: reservation.workbench,
      userId: reservation.userId,
      model: reservation.model,
      unit: reservation.unit,
      taskId: reservation.taskId,
      reservationId: reservation.id,
      kind: 'release',
      reservedDelta: BigInt(-reservation.estimatedAmount),
      settledDelta: 0n,
      reversedDelta: 0n,
      idempotencyKey: tag === undefined ? `release:${reservation.id}` : `release:${reservation.id}:${tag}`,
      reason,
      createdAt: now,
    },
  })
  return toReservation(fresh)
}

async function releaseBudget(
  client: BusinessModels,
  taskId: string,
  reason: string,
  now: Date,
  tag?: string,
): Promise<BudgetReservationRecord[]> {
  const reservations = await listReservations(client, taskId)
  const released: BudgetReservationRecord[] = []
  for (const reservation of reservations) {
    const entry = await releaseReservation(client, reservation, reason, now, tag)
    if (entry !== null) released.push(entry)
  }
  return released
}

async function settleStep(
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
  await casAccount(client, reservation.accountId, input.now, (account) => {
    if (account.reservedAmount < reservation.estimatedAmount) throw new LedgerAbort('account_inconsistent')
    const nextReserved = account.reservedAmount - reservation.estimatedAmount
    const nextSettled = account.settledAmount + step.charge
    if (nextReserved + nextSettled - account.reversedAmount > account.limitAmount) {
      throw new LedgerAbort('budget_exceeded_on_settlement')
    }
    return {
      data: { reservedAmount: BigInt(nextReserved), settledAmount: BigInt(nextSettled) },
      result: null,
    }
  })
  await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      accountId: reservation.accountId,
      workspaceId: reservation.workspaceId,
      ownerNamespace: reservation.ownerNamespace,
      projectId: reservation.projectId,
      workbench: reservation.workbench,
      userId: reservation.userId,
      model: reservation.model,
      unit: reservation.unit,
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
  return { kind: 'settled', reservations: await listReservations(client, taskId) }
}

export async function releaseBudgetInScope(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  reason: string,
  options: { readonly now: Date; readonly tag?: string | undefined },
): Promise<BudgetReservationRecord[]> {
  const reservations = await requireScopedReservations(client, taskId, scope)
  const released: BudgetReservationRecord[] = []
  for (const reservation of reservations) {
    const entry = await releaseReservation(client, reservation, reason, options.now, options.tag)
    if (entry !== null) released.push(entry)
  }
  return released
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
    releaseBudget: (taskId, reason, now) => releaseBudget(client, taskId, reason, now),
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
    return await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`budget:${taskId}`})::bigint)::text)`
      return settleBudget(transaction, taskId, input)
    })
  } catch (error) {
    if (error instanceof LedgerAbort) return { kind: 'review', reason: error.reason }
    throw error
  }
}
