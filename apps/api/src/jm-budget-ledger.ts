import { meterVideo } from './jm/video-meter.ts'
import { videoAccountKey } from './jm/video-journal.ts'
import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { casAccount } from './budget-access.js'
import {
  toLedgerEntry,
  toPricingRule,
  toPricingRuleTerm,
  toReservation,
  type UsageUnit,
  type BudgetReservationRecord,
  type LedgerEntryRecord,
  type PricingRuleRecord,
} from './budget-records.js'
import type { JmTaskRecord } from './jm/types.js'
import { TaskError } from './task-policy.js'
import { uniqueViolation } from './task-store-codec.js'
import type { JmLedgerScope, ReserveJmBudgetInput, ReserveJmBudgetResult } from './jm-budget-ledger-types.js'
export type {
  JmBudgetLedgerTx,
  JmBudgetLockScope,
  JmLedgerScope,
  ReserveJmBudgetInput,
  ReserveJmBudgetResult,
} from './jm-budget-ledger-types.js'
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
    feeCurrency: input.feeCurrency ?? null,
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
    if ((account.feeCurrency ?? null) !== (input.feeCurrency ?? null))
      throw new TaskError('BUDGET_ACCOUNT_MISSING', '账户币种与任务不匹配')
    const nextReserved = BigInt(account.reservedAmount) + BigInt(input.estimatedAmount)
    if (nextReserved > BigInt(account.limitAmount - (account.settledAmount - account.reversedAmount))) {
      throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
    }
    return { data: { reservedAmount: nextReserved }, result: null }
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
  const rows = await client.budgetReservation.findMany(ledgerQuery(scope, ledgerTaskKeys))
  return rows.map(toReservation)
}

export async function listJmLedgerEntriesByTaskKeys(
  client: BusinessModels,
  scope: JmLedgerScope,
  ledgerTaskKeys: readonly string[],
): Promise<LedgerEntryRecord[]> {
  if (ledgerTaskKeys.length === 0) return []
  const rows = await client.ledgerEntry.findMany(ledgerQuery(scope, ledgerTaskKeys))
  return rows.map(toLedgerEntry)
}
import { JmError } from './jm/errors.ts'
import type { JmBudgetRequestRecord as Order } from './jm/types.ts'

function invalid(): never {
  throw new JmError('JM_BUDGET_STATE_INVALID', '原单账户或费用记录不匹配')
}
async function settleHeld(db: BusinessModels, task: JmTaskRecord, order: Order, prior: Order, now: Date) {
  const row = await findJmReservationForTaskKey(db, order.ledgerTaskKey)
  if (
    !row ||
    row.id !== prior.reservationId ||
    row.jmTaskId !== task.id ||
    row.estimatedAmount !== prior.estimatedAmount
  )
    invalid()
  const changed = await db.budgetReservation.updateMany({
    where: {
      ...videoAccountKey(task, order),
      projectId: task.projectId,
      id: row.id,
      version: row.version,
      status: prior.status === 'settled' ? 'settled' : 'reserved',
      reversedAmount: BigInt(prior.reversedAmount),
      settledAmount: BigInt(prior.settledAmount),
      AND: [
        { OR: [{ executionId: null }, { executionId: order.executionId }] },
        { OR: [{ usageId: null }, { usageId: order.usageId }] },
      ],
    },
    data: {
      status: 'settled',
      version: { increment: 1 },
      updatedAt: now,
      settledAt: row.settledAt ?? now,
      executionId: order.executionId,
      usageId: order.usageId,
      measuredQuantity: BigInt(order.settledAmount),
      settledAmount: BigInt(order.settledAmount),
      reversedAmount: BigInt(order.reversedAmount),
    },
  })
  if (changed.count !== 1) invalid()
  await updateJmReservationMetadata(
    db,
    order.ledgerTaskKey,
    { cost: order.cost, providerRequestId: order.providerRequestId },
    now,
  )
  return row.accountId
}
export async function postVideo(
  db: BusinessModels,
  task: JmTaskRecord,
  order: Order,
  prior: Order,
  now: Date,
) {
  const charge = order.settledAmount - prior.settledAmount
  const refund = order.reversedAmount - prior.reversedAmount
  const accountId = prior.unheldAccountId ?? (await settleHeld(db, task, order, prior, now))
  if (!accountId || charge < 0 || refund < 0 || order.reversedAmount > order.settledAmount) invalid()
  const key = videoAccountKey(task, order)
  if (!(await db.budgetAccount.findFirst({ where: { id: accountId, ...key } }))) invalid()
  const base = {
    ...key,
    projectId: task.projectId,
    taskId: order.ledgerTaskKey,
    accountId,
    createdAt: now,
    reservationId: prior.reservationId,
    reservedDelta: 0n,
    reason: 'jm_confirmed_video',
  }
  if (prior.status !== 'settled' && order.status === 'settled') {
    await db.ledgerEntry.create({
      data: {
        ...base,
        id: 'bldg_' + randomUUID(),
        kind: 'settle',
        reservedDelta: -BigInt(prior.reservedAmount),
        settledDelta: BigInt(charge),
        reversedDelta: 0n,
        idempotencyKey: 'jm:charge:' + order.ledgerTaskKey,
      },
    })
  }
  if (refund)
    await db.ledgerEntry.create({
      data: {
        ...base,
        id: 'bldg_' + randomUUID(),
        kind: 'reversal',
        settledDelta: 0n,
        reversedDelta: BigInt(refund),
        idempotencyKey: 'jm:refund:' + order.ledgerTaskKey + ':' + order.reversedAmount,
      },
    })
  await postBalance(db, accountId, now, { charge, refund, held: prior.reservedAmount })
}
async function postBalance(
  db: BusinessModels,
  accountId: string,
  now: Date,
  { charge, refund, held }: { charge: number; refund: number; held: number },
) {
  if (!charge && !refund && !held) return
  await casAccount(db, accountId, now, (a) => {
    if (
      a.reservedAmount < held ||
      !Number.isSafeInteger(a.settledAmount + charge) ||
      !Number.isSafeInteger(a.reversedAmount + refund)
    )
      invalid()
    return {
      data: {
        reservedAmount: BigInt(a.reservedAmount - held),
        settledAmount: BigInt(a.settledAmount + charge),
        reversedAmount: BigInt(a.reversedAmount + refund),
      },
      result: null,
    }
  })
}

export async function saveUnheld(db: BusinessModels, task: JmTaskRecord, order: Order, now: Date) {
  const prior = task.budgetRequests.find((r) => r.ledgerTaskKey === order.ledgerTaskKey)
  if (prior) {
    if (prior.unheldAccountId !== order.unheldAccountId) invalid()
    await postVideo(db, task, order, prior, now)
  } else {
    order.unheldAccountId = await journalAccountId(db, task, order, now)
  }
  const revision = (prior?.journalRevision ?? 0) + 1
  order.journalRevision = revision
  await db.ledgerEntry.create({
    data: {
      ...videoAccountKey(task, order),
      id: 'bldg_' + randomUUID(),
      accountId: order.unheldAccountId,
      projectId: task.projectId,
      taskId: order.ledgerTaskKey,
      reservationId: null,
      kind: 'review',
      reservedDelta: 0n,
      settledDelta: 0n,
      reversedDelta: 0n,
      idempotencyKey: 'jm:receipt:' + order.ledgerTaskKey + ':' + revision,
      reason: 'jm_video_' + order.status,
      createdAt: now,
      jmVideoOrder: order,
    },
  })
  return {
    ...task,
    budgetRequests: [...task.budgetRequests.filter((r) => r.ledgerTaskKey !== order.ledgerTaskKey), order],
  }
}

function ledgerQuery(scope: JmLedgerScope, ledgerTaskKeys: readonly string[]) {
  return {
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      taskId: { in: [...ledgerTaskKeys] },
    },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  }
}

async function journalAccountId(db: BusinessModels, task: JmTaskRecord, order: Order, now: Date) {
  const where = videoAccountKey(task, order)
  const metered = meterVideo(task)
  let account = await db.budgetAccount.findFirst({ where })
  if (!account && metered) {
    // 账本需要归属。仅建零额度账户，并发开户或管理员已有设置均不覆盖。
    const insert = {
      data: [{ ...where, id: 'bacct_' + randomUUID(), limitAmount: 0n, createdAt: now, updatedAt: now }],
      skipDuplicates: true,
    }
    await db.budgetAccount.createMany(insert)
    account = await db.budgetAccount.findFirst({ where })
    if (!account) throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '请先核实历史账户币种')
  }
  if (!account) throw new JmError('JM_BUDGET_ACCOUNT_MISSING', '当前用户尚未配置平台预算账户')
  const id = String(account.id)
  if (!metered)
    await casAccount(db, id, now, (a) => {
      if (a.limitAmount - a.reservedAmount <= a.settledAmount - a.reversedAmount)
        throw new JmError('JM_BUDGET_EXCEEDED', '平台余额已耗尽')
      return { data: {}, result: null }
    })
  return id
}
