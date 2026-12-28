import { FEE_UNIT } from './budget-cny.js'
import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import {
  toAccount,
  toLedgerEntry,
  toPricingRule,
  toPricingRuleTerm,
  ledgerScope,
  toReservation,
  type BudgetAccountRecord,
  type BudgetReservationRecord,
  type LedgerEntryRecord,
  type PricingRuleRecord,
  type UsageUnit,
} from './budget-records.js'
import { casAccount } from './budget-access.js'
import { TaskError } from './task-policy.js'
import { uniqueViolation } from './task-store-codec.js'

type LedgerScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
}

export type UsageWriteScope = LedgerScope & {
  readonly actorUserId?: string
  readonly entitlementId?: string
}

export type UsageAdminWrite = <T>(
  input: UsageWriteScope,
  lock: (tx: BusinessTransaction) => Promise<unknown>,
  write: (tx: BusinessTransaction) => Promise<T>,
) => Promise<T>

export type SetBudgetAccountInput = UsageWriteScope & {
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly feeCurrency?: 'CNY' | null
  readonly limitAmount: number
  readonly createOnly?: true
  readonly now: Date
}

export type PricingRuleTermInput = {
  readonly unit: UsageUnit
  readonly feeCurrency?: 'CNY' | null
  readonly estimateAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
}

export type CreatePricingRuleInput = UsageWriteScope & {
  readonly taskKind: string
  readonly operation: string
  readonly model: string
  readonly terms: readonly PricingRuleTermInput[]
  readonly now: Date
}

export type ReverseReservationInput = UsageWriteScope & {
  readonly reservationId: string
  readonly amount: number
  readonly requireCny?: boolean
  readonly reason: string
  readonly idempotencyKey: string
  readonly now: Date
}

export type ReverseReservationResult = {
  readonly kind: 'reversed' | 'replayed'
  readonly reservation: BudgetReservationRecord
  readonly entry: LedgerEntryRecord
}

export type BudgetSummaryFilter = LedgerScope & {
  readonly userId?: string
  readonly model?: string
  readonly unit?: UsageUnit
  readonly taskId?: string
  readonly projectId?: string
}

export type BudgetSummary = {
  readonly accounts: readonly BudgetAccountRecord[]
  readonly reservations: readonly BudgetReservationRecord[]
  readonly ledgerEntries: readonly LedgerEntryRecord[]
}

export async function setBudgetAccount(
  client: BusinessModels,
  input: SetBudgetAccountInput,
): Promise<BudgetAccountRecord> {
  const key = {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    userId: input.userId,
    model: input.model,
    unit: input.unit,
  }
  // 开户以唯一约束裁决并发，禁止在冲突后转成调额。
  const existing = input.createOnly ? null : await client.budgetAccount.findFirst({ where: key })
  if (existing !== null) {
    const changed = await casAccount(client, String(existing.id), input.now, (account) => {
      if (input.feeCurrency === 'CNY' && account.feeCurrency !== 'CNY')
        throw new TaskError('BUDGET_CONFLICT', '请先核实历史账户币种')
      const used = account.reservedAmount + (account.settledAmount - account.reversedAmount)
      if (input.limitAmount < used) {
        throw new TaskError('BUDGET_LIMIT_BELOW_USED', '预算上限低于已占用或已结算额度')
      }
      return { data: { limitAmount: BigInt(input.limitAmount) }, result: null }
    })
    return changed.account
  }
  try {
    const row = await client.budgetAccount.create({
      data: {
        id: `bacct_${randomUUID()}`,
        ...key,
        feeCurrency: input.feeCurrency ?? null,
        limitAmount: BigInt(input.limitAmount),
        reservedAmount: 0n,
        settledAmount: 0n,
        reversedAmount: 0n,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      },
    })
    return toAccount(row)
  } catch (error) {
    if (!uniqueViolation(error)) throw error
    throw new TaskError('BUDGET_CONFLICT', '预算账户已存在')
  }
}

export async function createPricingRule(
  run: UsageAdminWrite,
  input: CreatePricingRuleInput,
): Promise<PricingRuleRecord> {
  // 版本号在同一操作下跨模型唯一，生效状态则按模型分别维护。
  const versionScope = {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    taskKind: input.taskKind,
    operation: input.operation,
  }
  const lockKey = 'pricing:' + JSON.stringify(versionScope)
  return run(
    input,
    (tx) => tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${lockKey})::bigint)::text)`,
    async (tx) => {
      const latest = await tx.pricingRule.findFirst({ where: versionScope, orderBy: { version: 'desc' } })
      const key = { ...versionScope, model: input.model }
      await tx.pricingRule.updateMany({ where: { ...key, active: true }, data: { active: false } })
      const ruleId = `prul_${randomUUID()}`
      const ruleRow = await tx.pricingRule.create({
        data: {
          id: ruleId,
          ...key,
          version: (latest === null ? 0 : Number(latest.version)) + 1,
          active: true,
          createdAt: input.now,
        },
      })
      const termRows = []
      for (const term of [...input.terms].sort((left, right) => left.unit.localeCompare(right.unit))) {
        termRows.push(
          await tx.pricingRuleTerm.create({
            data: {
              id: `prtm_${randomUUID()}`,
              ruleId,
              unit: term.unit,
              feeCurrency: term.feeCurrency ?? null,
              estimateAmount: BigInt(term.estimateAmount),
              multiplierNumerator: BigInt(term.multiplierNumerator),
              multiplierDenominator: BigInt(term.multiplierDenominator),
            },
          }),
        )
      }
      return toPricingRule(ruleRow, termRows.map(toPricingRuleTerm))
    },
  )
}

function sameReversal(
  entry: LedgerEntryRecord,
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): boolean {
  return (
    entry.kind === 'reversal' &&
    entry.reservationId === reservation.id &&
    entry.reversedDelta === input.amount &&
    entry.reason === input.reason
  )
}

async function reversedEntryOf(
  client: BusinessModels,
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult | null> {
  const existing = await client.ledgerEntry.findFirst({
    where: { accountId: reservation.accountId, idempotencyKey: input.idempotencyKey },
  })
  if (existing === null) return null
  const entry = toLedgerEntry(existing)
  if (!sameReversal(entry, reservation, input)) {
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '账本幂等键对应不同冲正请求')
  }
  return { kind: 'replayed', reservation, entry }
}

async function applyReversal(
  client: BusinessModels,
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult> {
  if (reservation.status !== 'settled') {
    throw new TaskError('RESERVATION_NOT_SETTLED', '仅已结算预留可冲正')
  }
  if (input.amount > reservation.settledAmount - reservation.reversedAmount) {
    throw new TaskError('REVERSAL_EXCEEDS_SETTLED', '冲正金额超过可冲正结算额')
  }
  const changed = await client.budgetReservation.updateMany({
    where: { id: reservation.id, status: 'settled', version: reservation.version },
    data: {
      reversedAmount: BigInt(reservation.reversedAmount + input.amount),
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (changed.count === 0) throw new TaskError('BUDGET_CONFLICT', '预算预留并发更新冲突')
  await casAccount(client, reservation.accountId, input.now, (account) => {
    if (account.feeCurrency !== reservation.feeCurrency)
      throw new TaskError('BUDGET_CONFLICT', '账户与预留币种不匹配')
    const nextReversed = account.reversedAmount + input.amount
    if (nextReversed > account.settledAmount) {
      throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算账户状态不一致')
    }
    return { data: { reversedAmount: BigInt(nextReversed) }, result: null }
  })
  const entryRow = await client.ledgerEntry.create({
    data: {
      id: `bldg_${randomUUID()}`,
      ...ledgerScope(reservation),
      taskId: reservation.taskId,
      reservationId: reservation.id,
      kind: 'reversal',
      reservedDelta: 0n,
      settledDelta: 0n,
      reversedDelta: BigInt(input.amount),
      idempotencyKey: input.idempotencyKey,
      reason: input.reason,
      createdAt: input.now,
    },
  })
  const fresh = await client.budgetReservation.findUnique({ where: { id: reservation.id } })
  if (fresh === null) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  return { kind: 'reversed', reservation: toReservation(fresh), entry: toLedgerEntry(entryRow) }
}

export async function reverseReservationInTransaction(
  client: BusinessModels,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult> {
  const row = await client.budgetReservation.findUnique({ where: { id: input.reservationId } })
  if (
    row === null ||
    row.workspaceId !== input.workspaceId ||
    row.ownerNamespace !== input.ownerNamespace ||
    row.workbench !== input.workbench
  ) {
    throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  }
  const reservation = toReservation(row)
  if (input.requireCny && (reservation.unit !== FEE_UNIT || reservation.feeCurrency !== 'CNY'))
    throw new TaskError('INVALID_INPUT', '冲正单位不匹配')
  const replayed = await reversedEntryOf(client, reservation, input)
  if (replayed !== null) return replayed
  return applyReversal(client, reservation, input)
}

export async function reverseReservation(
  run: UsageAdminWrite,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await run(
        input,
        // 同一开通内先锁住预留，版本由实际冲正递增。
        (tx) =>
          tx.budgetReservation.updateMany({
            where: {
              id: input.reservationId,
              workspaceId: input.workspaceId,
              ownerNamespace: input.ownerNamespace,
              workbench: input.workbench,
            },
            data: { version: { increment: 0 } },
          }),
        (tx) => reverseReservationInTransaction(tx, input),
      )
    } catch (error) {
      if (!uniqueViolation(error) || attempt === 2) throw error
    }
  }
  throw new TaskError('BUDGET_CONFLICT', '预算冲正并发冲突')
}

function summaryWhere(filter: BudgetSummaryFilter): Record<string, unknown> {
  return {
    workspaceId: filter.workspaceId,
    ownerNamespace: filter.ownerNamespace,
    workbench: filter.workbench,
    ...(filter.userId === undefined ? {} : { userId: filter.userId }),
    ...(filter.model === undefined ? {} : { model: filter.model }),
    ...(filter.unit === undefined ? {} : { unit: filter.unit }),
    ...(filter.projectId === undefined ? {} : { projectId: filter.projectId }),
    ...(filter.taskId === undefined ? {} : { taskId: filter.taskId }),
  }
}

async function summaryAccounts(
  client: BusinessModels,
  filter: BudgetSummaryFilter,
  scoped: Record<string, unknown>,
): Promise<readonly BudgetAccountRecord[]> {
  const accountFilter = {
    workspaceId: filter.workspaceId,
    ownerNamespace: filter.ownerNamespace,
    workbench: filter.workbench,
    ...(filter.userId === undefined ? {} : { userId: filter.userId }),
    ...(filter.model === undefined ? {} : { model: filter.model }),
    ...(filter.unit === undefined ? {} : { unit: filter.unit }),
  }
  const orderBy = [{ userId: 'asc' as const }, { model: 'asc' as const }, { unit: 'asc' as const }]
  if (filter.taskId !== undefined || filter.projectId !== undefined) {
    const linked = await client.budgetReservation.findMany({ where: scoped, select: { accountId: true } })
    const ids = [...new Set(linked.map((row) => String(row.accountId)))]
    if (ids.length === 0) return []
    const linkedRows = await client.budgetAccount.findMany({
      where: { ...accountFilter, id: { in: ids } },
      orderBy,
    })
    return linkedRows.map(toAccount)
  }
  const rows = await client.budgetAccount.findMany({ where: accountFilter, orderBy })
  return rows.map(toAccount)
}

export async function budgetSummary(
  client: BusinessModels,
  filter: BudgetSummaryFilter,
): Promise<BudgetSummary> {
  const scoped = summaryWhere(filter)
  const [accounts, reservationRows, ledgerRows] = await Promise.all([
    summaryAccounts(client, filter, scoped),
    client.budgetReservation.findMany({
      where: scoped,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    client.ledgerEntry.findMany({
      where: scoped,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ])
  return {
    accounts,
    reservations: reservationRows.map(toReservation),
    ledgerEntries: ledgerRows.map(toLedgerEntry),
  }
}
