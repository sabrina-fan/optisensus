import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { casAccount } from './budget-access.js'
import {
  toLedgerEntry,
  toPricingRule,
  toPricingRuleTerm,
  toReservation,
  type BudgetReservationRecord,
  type LedgerEntryRecord,
  type MeasuredUsageInput,
  type PricingRuleRecord,
  type SettleBudgetResult,
  type UsageUnit,
} from './budget-records.js'
import type { JmTaskRecord } from './jm/types.js'
import { TaskError } from './task-policy.js'
import { uniqueViolation } from './task-store-codec.js'
import type { ReverseReservationInput, ReverseReservationResult } from './usage-store.js'

export type JmLedgerScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
}

export type ReserveJmBudgetInput = JmLedgerScope & {
  readonly projectId: string
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly ledgerTaskKey: string
  readonly jmTaskId?: string
  readonly metadata?: Record<string, unknown> | null
  readonly pricingRuleId: string
  readonly estimatedAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
  readonly now: Date
}

export type ReserveJmBudgetResult = {
  readonly kind: 'reserved' | 'replayed'
  readonly reservation: BudgetReservationRecord
}

export type JmBudgetLockScope = JmLedgerScope & {
  readonly projectId: string
}

export type JmBudgetLedgerTx = {
  lockGeneration(): Promise<void>
  reservationForTaskKey(ledgerTaskKey: string): Promise<BudgetReservationRecord | null>
  findActivePricingRules(): Promise<PricingRuleRecord[]>
  reserveJmBudget(input: ReserveJmBudgetInput): Promise<ReserveJmBudgetResult>
  settleTaskBudget(ledgerTaskKey: string, input: MeasuredUsageInput): Promise<SettleBudgetResult>
  releaseTaskBudget(
    ledgerTaskKey: string,
    reason: string,
    now: Date,
    tag?: string,
  ): Promise<BudgetReservationRecord[]>
  reverseReservation(input: ReverseReservationInput): Promise<ReverseReservationResult>
  markBudgetReview(
    ledgerTaskKey: string,
    reason: string,
    input: {
      readonly executionId: string | null
      readonly usageId: string | null
      readonly now: Date
    },
  ): Promise<void>
  updateReservationMetadata(ledgerTaskKey: string, patch: Record<string, unknown>, now: Date): Promise<void>
  hydrateTask(task: JmTaskRecord): Promise<JmTaskRecord>
}

export async function findActiveJmPricingRules(
  client: BusinessModels,
  scope: JmLedgerScope,
): Promise<PricingRuleRecord[]> {
  const rows = await client.pricingRule.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      active: true,
    },
    orderBy: [{ version: 'desc' }, { id: 'asc' }],
  })
  if (rows.length === 0) return []
  const ruleIds = rows.map((row) => String(row.id))
  const termRows = await client.pricingRuleTerm.findMany({
    where: { ruleId: { in: ruleIds } },
    orderBy: { unit: 'asc' },
  })
  const byRule = new Map<string, ReturnType<typeof toPricingRuleTerm>[]>()
  for (const row of termRows) {
    const term = toPricingRuleTerm(row)
    const list = byRule.get(term.ruleId)
    if (list) list.push(term)
    else byRule.set(term.ruleId, [term])
  }
  return rows.map((row) => toPricingRule(row, byRule.get(String(row.id)) ?? []))
}

async function existingReservationFor(
  client: BusinessModels,
  ledgerTaskKey: string,
  unit: UsageUnit,
): Promise<BudgetReservationRecord | null> {
  const row = await client.budgetReservation.findFirst({
    where: { taskId: ledgerTaskKey, unit },
  })
  return row ? toReservation(row) : null
}

export async function findJmReservationForTaskKey(
  client: BusinessModels,
  ledgerTaskKey: string,
): Promise<BudgetReservationRecord | null> {
  const row = await client.budgetReservation.findFirst({
    where: { taskId: ledgerTaskKey },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return row ? toReservation(row) : null
}

function reservationRowsBase(input: ReserveJmBudgetInput) {
  return {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    projectId: input.projectId,
    workbench: input.workbench,
    userId: input.userId,
    model: input.model,
    unit: input.unit,
    taskId: input.ledgerTaskKey,
  }
}

async function claimJmAccount(client: BusinessModels, input: ReserveJmBudgetInput): Promise<string> {
  const accountRow = await client.budgetAccount.findFirst({
    where: {
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      workbench: input.workbench,
      userId: input.userId,
      model: input.model,
      unit: input.unit,
    },
  })
  if (accountRow === null) throw new TaskError('BUDGET_ACCOUNT_MISSING', '用户预算账户未配置')
  const accountId = String(accountRow.id)
  await casAccount(client, accountId, input.now, (account) => {
    const nextReserved = account.reservedAmount + input.estimatedAmount
    if (nextReserved + account.settledAmount - account.reversedAmount > account.limitAmount) {
      throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
    }
    return { data: { reservedAmount: BigInt(nextReserved) }, result: null }
  })
  return accountId
}

async function createJmReservation(
  client: BusinessModels,
  input: ReserveJmBudgetInput,
): Promise<BudgetReservationRecord> {
  const accountId = await claimJmAccount(client, input)
  const reservationId = `brsv_${randomUUID()}`
  const base = reservationRowsBase(input)
  const reservationRow = await client.budgetReservation.create({
    data: {
      id: reservationId,
      accountId,
      ...base,
      jmTaskId: input.jmTaskId ?? null,
      metadata: input.metadata ?? undefined,
      pricingRuleId: input.pricingRuleId,
      status: 'reserved',
      estimatedAmount: BigInt(input.estimatedAmount),
      multiplierNumerator: BigInt(input.multiplierNumerator),
      multiplierDenominator: BigInt(input.multiplierDenominator),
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
  await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      accountId,
      ...base,
      reservationId,
      kind: 'reserve',
      reservedDelta: BigInt(input.estimatedAmount),
      settledDelta: 0n,
      reversedDelta: 0n,
      idempotencyKey: `reserve:${reservationId}`,
      reason: null,
      createdAt: input.now,
    },
  })
  return toReservation(reservationRow)
}

export async function updateJmReservationMetadata(
  client: BusinessModels,
  ledgerTaskKey: string,
  patch: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const row = await client.budgetReservation.findFirst({ where: { taskId: ledgerTaskKey } })
  if (!row) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  const current =
    typeof row.metadata === 'object' && row.metadata !== null && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {}
  await client.budgetReservation.update({
    where: { id: String(row.id) },
    data: { metadata: { ...current, ...patch }, updatedAt: now },
  })
}

export async function reserveJmBudgetInTransaction(
  client: BusinessModels,
  input: ReserveJmBudgetInput,
): Promise<ReserveJmBudgetResult> {
  const existing = await existingReservationFor(client, input.ledgerTaskKey, input.unit)
  if (existing) return { kind: 'replayed', reservation: existing }
  const reservation = await createJmReservation(client, input)
  return { kind: 'reserved', reservation }
}

export async function reserveJmBudgetTransaction(
  client: ConnectedBusinessClient,
  input: ReserveJmBudgetInput,
): Promise<ReserveJmBudgetResult> {
  try {
    return await client.$transaction(async (tx) => reserveJmBudgetInTransaction(tx, input))
  } catch (error) {
    if (!uniqueViolation(error)) throw error
    const existing = await existingReservationFor(client, input.ledgerTaskKey, input.unit)
    if (!existing) throw error
    return { kind: 'replayed', reservation: existing }
  }
}

export async function listJmReservationsByTaskKeys(
  client: BusinessModels,
  scope: JmLedgerScope,
  ledgerTaskKeys: readonly string[],
): Promise<BudgetReservationRecord[]> {
  if (ledgerTaskKeys.length === 0) return []
  const rows = await client.budgetReservation.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      taskId: { in: [...ledgerTaskKeys] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReservation)
}

export async function listJmReservationsByJmTaskIds(
  client: BusinessModels,
  scope: JmLedgerScope,
  jmTaskIds: readonly string[],
): Promise<BudgetReservationRecord[]> {
  if (jmTaskIds.length === 0) return []
  const rows = await client.budgetReservation.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      jmTaskId: { in: [...jmTaskIds] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReservation)
}

export async function listJmLedgerEntriesByTaskKeys(
  client: BusinessModels,
  scope: JmLedgerScope,
  ledgerTaskKeys: readonly string[],
): Promise<LedgerEntryRecord[]> {
  if (ledgerTaskKeys.length === 0) return []
  const rows = await client.ledgerEntry.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      taskId: { in: [...ledgerTaskKeys] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toLedgerEntry)
}
