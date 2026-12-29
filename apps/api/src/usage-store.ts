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
  type PricingRuleRecord,
} from './budget-records.js'
import { casAccount, closeReviewCase, consumeReserved } from './budget-access.js'
import { lockReviewCase, releaseBudget, settleReservation } from './budget-lifecycle.js'
import { findReviewRows, rowsForReview } from './budget-reservation-refs.js'
import { budgetAccountKey, newBudgetAccountData } from './budget-account-policy.js'
import { TaskError } from './task-policy.js'
import { uniqueViolation } from './task-store-codec.js'
import {
  actionPublicView,
  buildReviewSnapshot,
  snapshotGroup,
  type CaseSnapshot,
} from './usage-review-reconciliation.js'
import { memberLedger } from './usage-record-views.js'
import { budgetReviewDetailResult } from './usage-review-queue.js'
import { executeBudgetReviewAction, type BudgetReviewActionDb } from './usage-review-workflow.js'
import type {
  BudgetReviewActionResponse,
  BudgetReviewDetailInput,
  BudgetReviewDetailResult,
  ApplyBudgetReviewActionInput,
  CreatePricingRuleInput,
  LedgerScope,
  ReverseReservationInput,
  ReverseReservationResult,
  SetBudgetAccountInput,
  UsageAdminWrite,
} from './usage-store-types.js'
import {
  meetsReversalCurrency,
  pricingLockKey,
  pricingVersionScope,
  reservationInWriteScope,
  sameReversal,
} from './usage-store-policy.js'

export { budgetSummary } from './budget-access.js'
export { listBudgetReviews } from './budget-reservation-refs.js'

export type {
  ApplyBudgetReviewActionInput,
  BudgetReviewActionResponse,
  BudgetReviewDetailInput,
  BudgetReviewDetailResult,
  BudgetSummary,
  BudgetSummaryFilter,
  CreatePricingRuleInput,
  PricingRuleTermInput,
  ReverseReservationInput,
  ReverseReservationResult,
  SetBudgetAccountInput,
  UsageAdminWrite,
  UsageReviewStore,
  UsageWriteScope,
} from './usage-store-types.js'
export async function setBudgetAccount(
  client: BusinessModels,
  input: SetBudgetAccountInput,
): Promise<BudgetAccountRecord> {
  const key = budgetAccountKey(input)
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
      data: newBudgetAccountData(input, `bacct_${randomUUID()}`),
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
  const versionScope = pricingVersionScope(input)
  const lockKey = pricingLockKey(versionScope)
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

async function reversedEntryOf(
  client: BusinessModels,
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult | null> {
  const key = input.entryIdempotencyKey ?? input.idempotencyKey
  const existing = await client.ledgerEntry.findFirst({
    where: { accountId: reservation.accountId, idempotencyKey: key },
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
      idempotencyKey: input.entryIdempotencyKey ?? input.idempotencyKey,
      reason: input.reason,
      createdAt: input.now,
      ...(input.reviewActionId ? { reviewActionId: input.reviewActionId } : {}),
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
  if (row === null || !reservationInWriteScope(row, input)) {
    throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  }
  const reservation = toReservation(row)
  if (!meetsReversalCurrency(reservation, input)) throw new TaskError('INVALID_INPUT', '冲正单位不匹配')
  const replayed = await reversedEntryOf(client, reservation, input)
  const result = replayed !== null ? replayed : await applyReversal(client, reservation, input)
  if (input.syncReview !== false && replayed === null && reservation.reviewId) {
    await closeReviewCase(client, reservation.taskId, 'reversed', input.now, { forceVersion: true })
  }
  return result
}

// 人工待核与旧冲正入口先取同一任务锁，避免重放时用空更新改写预留时间。
async function lockReversal(tx: BusinessTransaction, input: ReverseReservationInput) {
  const { workspaceId, ownerNamespace, workbench, reservationId, projectId } = input
  const where = {
    id: reservationId,
    workspaceId,
    ownerNamespace,
    workbench,
    ...(projectId === undefined ? {} : { projectId }),
  }
  const row = await tx.budgetReservation.findFirst({ where, select: { reviewId: true, projectId: true } })
  if (typeof row?.reviewId === 'string' && typeof row.projectId === 'string') {
    return lockReviewCase(tx, {
      workspaceId,
      ownerNamespace,
      workbench,
      projectId: row.projectId,
      reviewId: row.reviewId,
    })
  }
  await tx.budgetReservation.updateMany({ where, data: { version: { increment: 0 } } })
}

export async function reverseReservation(
  run: UsageAdminWrite,
  input: ReverseReservationInput,
): Promise<ReverseReservationResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await run(
        input,
        (tx) => lockReversal(tx, input),
        (tx) => reverseReservationInTransaction(tx, input),
      )
    } catch (error) {
      if (!uniqueViolation(error) || attempt === 2) throw error
    }
  }
  throw new TaskError('BUDGET_CONFLICT', '预算冲正并发冲突')
}

async function accountEvidence(client: BusinessModels, accountIds: readonly string[]) {
  if (accountIds.length === 0) return { accounts: [], reservations: [], ledger: [] }
  const [accounts, reservations, ledger] = await Promise.all([
    client.budgetAccount.findMany({
      where: { id: { in: [...accountIds] } },
      orderBy: [{ unit: 'asc' }, { id: 'asc' }],
    }),
    client.budgetReservation.findMany({
      where: { accountId: { in: [...accountIds] } },
      orderBy: [{ id: 'asc' }],
    }),
    client.ledgerEntry.findMany({
      where: { accountId: { in: [...accountIds] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ])
  return {
    accounts: accounts.map(toAccount),
    reservations: reservations.map(toReservation),
    ledger: ledger.map(toLedgerEntry),
  }
}

async function buildCaseSnapshot(
  client: BusinessModels,
  scope: LedgerScope,
  projectId: string,
  rows: readonly BudgetReservationRecord[],
  readerUserId?: string,
): Promise<CaseSnapshot> {
  const state = snapshotGroup(rows, rows[0]?.reviewId ?? '')
  const first = rows[0]!
  const entries = (
    await client.ledgerEntry.findMany({
      where: {
        taskId: first.taskId,
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
  ).map(toLedgerEntry)
  const { reservations, ledgerEntries } =
    readerUserId === undefined ? { reservations: rows, ledgerEntries: entries } : memberLedger(rows, entries)
  const accountIds = [...new Set(rows.map((row) => row.accountId))].sort()
  const evidence = await accountEvidence(client, accountIds)
  const views = buildReviewSnapshot({
    rows: reservations,
    state,
    accounts: evidence.accounts,
    ledgerEntries,
    accountReservations: evidence.reservations,
    accountLedger: evidence.ledger,
  })
  return { rows: [...rows], state, accounts: evidence.accounts, ledgerEntries, views }
}

export async function getBudgetReview(
  client: BusinessModels,
  input: BudgetReviewDetailInput,
): Promise<BudgetReviewDetailResult> {
  const resolvedRows = await findReviewRows(client, input)
  const projectId = input.projectId ?? resolvedRows[0]?.projectId
  if (
    projectId === undefined ||
    resolvedRows.length === 0 ||
    (input.readerUserId !== undefined && resolvedRows.some((row) => row.userId !== input.readerUserId))
  ) {
    throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
  }
  const snapshot = await buildCaseSnapshot(client, input, projectId, resolvedRows, input.readerUserId)
  const actions = snapshot.ledgerEntries
    .filter((entry) => entry.kind === 'review_action' && entry.reviewAction !== null)
    .filter((entry) => entry.reviewAction?.reviewId === input.reviewId)
    .map((entry) => actionPublicView(entry.reviewAction!, entry.createdAt))
  return budgetReviewDetailResult(input, snapshot, actions)
}

async function markReviewed(
  tx: BusinessTransaction,
  input: { readonly taskId: string; readonly reviewId: string; readonly version: number; readonly now: Date },
): Promise<number> {
  const changed = await tx.budgetReservation.updateMany({
    where: {
      taskId: input.taskId,
      reviewId: input.reviewId,
      reviewVersion: input.version,
      status: 'reserved',
    },
    data: {
      reviewStatus: 'reviewed',
      reviewVersion: { increment: 1 },
      reviewUpdatedAt: input.now,
      updatedAt: input.now,
    },
  })
  return changed.count
}

const reviewActionDb: BudgetReviewActionDb = {
  lock: lockReviewCase,
  rows: rowsForReview,
  async findAction(tx, taskId, key) {
    const row = await tx.ledgerEntry.findFirst({ where: { taskId, reviewActionKey: key } })
    return row === null ? null : toLedgerEntry(row)
  },
  markReviewed,
  release: (tx, rows, reason, now, actionId) =>
    releaseBudget(tx, rows, reason, now, {
      reviewActionId: actionId,
      enforcePlatformRejection: false,
      syncReview: false,
    }),
  async settle(tx, input) {
    for (const row of input.rows) {
      const amount = input.amounts.get(row.id)!
      await settleReservation(tx, input.taskId, row, {
        charge: amount.amount,
        ...(amount.measuredQuantity === undefined ? {} : { measuredQuantity: amount.measuredQuantity }),
        now: input.now,
        reviewActionId: input.actionId,
      })
      await consumeReserved(tx, row, input.now, amount.amount)
    }
  },
  async reverse(tx, input) {
    await reverseReservationInTransaction(tx, input)
  },
  close: (tx, taskId, target, now, force) =>
    closeReviewCase(tx, taskId, target, now, force ? { forceVersion: true } : {}),
  snapshot: (tx, scope, projectId, rows) => buildCaseSnapshot(tx, scope, projectId, rows),
  async createAction(tx, input) {
    const row = await tx.ledgerEntry.create({
      data: {
        id: `bldg_${randomUUID()}`,
        ...ledgerScope(input.first),
        taskId: input.taskId,
        reservationId: null,
        kind: 'review_action',
        reservedDelta: 0n,
        settledDelta: 0n,
        reversedDelta: 0n,
        idempotencyKey: `review-action:${input.actionId}`,
        reason: input.reason,
        createdAt: input.now,
        reviewActionId: input.actionId,
        reviewActionKey: input.idempotencyKey,
        reviewAction: input.payload,
      },
    })
    return toLedgerEntry(row)
  },
}

export function applyBudgetReviewAction(
  writeUsage: UsageAdminWrite,
  input: ApplyBudgetReviewActionInput,
): Promise<BudgetReviewActionResponse> {
  return executeBudgetReviewAction(writeUsage, input, reviewActionDb)
}
