import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { TaskError, type TaskRequest } from './task-policy.js'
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
import { casAccount, findActivePricingRule, listReservations } from './budget-access.js'

interface ReserveInput {
  readonly scope: TaskScope
  readonly userId: string
  readonly taskId: string
  readonly request: TaskRequest
  readonly now: Date
}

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
    if (nextReserved + account.settledAmount - account.reversedAmount > account.limitAmount) {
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

async function reserveBudget(
  client: BusinessModels,
  input: ReserveInput,
): Promise<BudgetReservationRecord[]> {
  const scope = input.scope
  const existingAccount = await client.budgetAccount.findFirst({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    },
  })
  if (existingAccount === null) return []
  const rule = await findActivePricingRule(client, scope, input.request.taskKind, input.request.operation)
  if (rule === null || rule.terms.length === 0) {
    throw new TaskError('PRICING_RULE_MISSING', '任务定价或结算规则未配置')
  }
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
      idempotencyKey: `release:${reservation.id}`,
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
): Promise<BudgetReservationRecord[]> {
  const reservations = await listReservations(client, taskId)
  const released: BudgetReservationRecord[] = []
  for (const reservation of reservations) {
    const entry = await releaseReservation(client, reservation, reason, now)
    if (entry !== null) released.push(entry)
  }
  return released
}

interface SettlementStep {
  readonly reservation: BudgetReservationRecord
  readonly measured: number
  readonly charge: number
}

function planSettlement(
  reservations: readonly BudgetReservationRecord[],
  measured: Readonly<Record<string, number>>,
): SettlementStep[] | { readonly review: string } {
  const steps: SettlementStep[] = []
  for (const reservation of reservations) {
    const actual = measured[reservation.unit]
    if (actual === undefined || !Number.isSafeInteger(actual) || actual < 0) {
      return { review: `measured_usage_missing:${reservation.unit}` }
    }
    const numerator = BigInt(actual) * BigInt(reservation.multiplierNumerator)
    const denominator = BigInt(reservation.multiplierDenominator)
    const charge = (numerator + denominator - 1n) / denominator
    if (charge > BigInt(Number.MAX_SAFE_INTEGER)) return { review: `charge_overflow:${reservation.unit}` }
    steps.push({ reservation, measured: actual, charge: Number(charge) })
  }
  return steps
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
  if (reservations.length === 0) return { kind: 'skipped' }
  if (reservations.every((entry) => entry.status === 'settled')) return { kind: 'already_settled' }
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

export async function settleBudgetTransaction(
  client: ConnectedBusinessClient,
  taskId: string,
  input: MeasuredUsageInput,
): Promise<SettleBudgetResult> {
  try {
    return await client.$transaction(async (transaction) => settleBudget(transaction, taskId, input))
  } catch (error) {
    if (error instanceof LedgerAbort) return { kind: 'review', reason: error.reason }
    throw error
  }
}
