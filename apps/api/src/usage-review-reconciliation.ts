import { consistentReviewState, type BudgetReviewState } from './budget-review-state.js'
import type { BudgetAccountRecord, BudgetReservationRecord, LedgerEntryRecord } from './budget-records.js'
import { TaskError } from './task-policy.js'
import { accountView, ledgerEntryView, reservationView } from './usage-record-views.js'
import { budgetTotals } from './usage-totals.js'

type BigTotals = {
  readonly reserved: bigint
  readonly settled: bigint
  readonly reversed: bigint
}

type ScopedBudgetRecord = Pick<
  BudgetAccountRecord,
  'workspaceId' | 'ownerNamespace' | 'workbench' | 'userId' | 'model' | 'unit' | 'feeCurrency'
>

export type ReviewSnapshot = {
  readonly review: Record<string, unknown>
  readonly accounts: Record<string, unknown>[]
  readonly totals: Record<string, unknown>
  readonly totalsByUnit?: Record<string, unknown>[]
  readonly ledgerEntries: Record<string, unknown>[]
  readonly reconciliation: Record<string, unknown>
}

export type CaseSnapshot = {
  readonly rows: BudgetReservationRecord[]
  readonly state: BudgetReviewState
  readonly accounts: BudgetAccountRecord[]
  readonly ledgerEntries: LedgerEntryRecord[]
  readonly views: ReviewSnapshot
}

const ZERO: BigTotals = { reserved: 0n, settled: 0n, reversed: 0n }

function iso(value: Date): string {
  return value.toISOString()
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString()
}

export function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function addTotals(left: BigTotals, right: BigTotals): BigTotals {
  return {
    reserved: left.reserved + right.reserved,
    settled: left.settled + right.settled,
    reversed: left.reversed + right.reversed,
  }
}

function ledgerTotals(entries: readonly LedgerEntryRecord[]): BigTotals {
  return entries.reduce(
    (total, entry) =>
      addTotals(total, {
        reserved: BigInt(entry.reservedDelta),
        settled: BigInt(entry.settledDelta),
        reversed: BigInt(entry.reversedDelta),
      }),
    ZERO,
  )
}

function reservationContribution(row: BudgetReservationRecord): BigTotals {
  if (row.status === 'reserved') return { reserved: BigInt(row.estimatedAmount), settled: 0n, reversed: 0n }
  if (row.status === 'settled') {
    return { reserved: 0n, settled: BigInt(row.settledAmount), reversed: BigInt(row.reversedAmount) }
  }
  return ZERO
}

function reservationTotals(rows: readonly BudgetReservationRecord[]): BigTotals {
  return rows.reduce((total, row) => addTotals(total, reservationContribution(row)), ZERO)
}

function sameTotals(left: BigTotals, right: BigTotals): boolean {
  return (
    left.reserved === right.reserved && left.settled === right.settled && left.reversed === right.reversed
  )
}

function outputTotals(value: BigTotals): Record<string, number | null> {
  const numberOrNull = (raw: bigint) =>
    raw >= BigInt(Number.MIN_SAFE_INTEGER) && raw <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(raw) : null
  return {
    reservedAmount: numberOrNull(value.reserved),
    settledAmount: numberOrNull(value.settled),
    reversedAmount: numberOrNull(value.reversed),
  }
}

function sameReviewOwner(row: BudgetReservationRecord, first: BudgetReservationRecord): boolean {
  return (
    row.workspaceId === first.workspaceId &&
    row.ownerNamespace === first.ownerNamespace &&
    row.workbench === first.workbench
  )
}

function sameReviewResource(row: BudgetReservationRecord, first: BudgetReservationRecord): boolean {
  return (
    row.taskId === first.taskId &&
    row.projectId === first.projectId &&
    row.userId === first.userId &&
    row.model === first.model
  )
}

export function snapshotGroup(
  rows: readonly BudgetReservationRecord[],
  requestedId: string,
): BudgetReviewState {
  if (rows.length === 0) throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
  const state = consistentReviewState(rows)
  if (state === null || state.id !== requestedId) {
    throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
  }
  const first = rows[0]!
  if (rows.some((row) => !sameReviewOwner(row, first) || !sameReviewResource(row, first))) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项作用域不一致')
  }
  return state
}

function reviewView(
  rows: readonly BudgetReservationRecord[],
  state: BudgetReviewState,
): Record<string, unknown> {
  const first = rows[0]!
  return {
    reviewId: state.id,
    taskId: first.taskId,
    projectId: first.projectId,
    userId: first.userId,
    model: first.model,
    status: state.status,
    reason: state.reason,
    version: state.version,
    openedAt: iso(state.openedAt),
    updatedAt: iso(state.updatedAt),
    closedAt: isoOrNull(state.closedAt),
    reservations: rows.map(reservationView),
  }
}

export function actionPublicView(payload: Record<string, unknown>, createdAt: Date): Record<string, unknown> {
  return {
    id: payload.id,
    reviewId: payload.reviewId,
    taskId: payload.taskId,
    actorUserId: payload.actorUserId,
    action: payload.action,
    reason: payload.reason,
    basis: payload.basis,
    amounts: payload.amounts,
    idempotencyKey: payload.idempotencyKey,
    traceId: payload.traceId,
    requestDigest: payload.requestDigest,
    beforeStatus: payload.beforeStatus,
    afterStatus: payload.afterStatus,
    reviewVersion: payload.reviewVersion,
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : createdAt.toISOString(),
  }
}

function taskReconciliation(
  rows: readonly BudgetReservationRecord[],
  taskLedger: readonly LedgerEntryRecord[],
): { readonly consistent: boolean; readonly view: Record<string, unknown> } {
  const first = rows[0]!
  const ledger = ledgerTotals(taskLedger)
  const reservations = reservationTotals(rows)
  const known = new Set(rows.map((row) => row.id))
  const orphan = taskLedger.some((entry) => entry.reservationId !== null && !known.has(entry.reservationId))
  const perReservation = rows.every((row) => {
    const own = taskLedger.filter((entry) => entry.reservationId === row.id)
    return sameTotals(ledgerTotals(own), reservationContribution(row))
  })
  const consistent = !orphan && perReservation && sameTotals(ledger, reservations)
  return {
    consistent,
    view: {
      taskId: first.taskId,
      ledger: outputTotals(ledger),
      reservations: outputTotals(reservations),
      orphanLedgerReservation: orphan,
      perReservationConsistent: perReservation,
      consistent,
    },
  }
}

function sameBudgetScope(record: ScopedBudgetRecord, account: BudgetAccountRecord): boolean {
  return (
    record.workspaceId === account.workspaceId &&
    record.ownerNamespace === account.ownerNamespace &&
    record.workbench === account.workbench &&
    record.userId === account.userId &&
    record.model === account.model &&
    record.unit === account.unit &&
    (record.feeCurrency ?? null) === (account.feeCurrency ?? null)
  )
}

function withinAccountLimit(account: BudgetAccountRecord): boolean {
  return (
    account.reservedAmount <= account.limitAmount - (account.settledAmount - account.reversedAmount) &&
    account.reservedAmount >= 0 &&
    account.settledAmount >= 0 &&
    account.reversedAmount >= 0 &&
    account.limitAmount >= 0
  )
}

function currentTotals(account: BudgetAccountRecord | null): BigTotals | null {
  if (account === null) return null
  return {
    reserved: BigInt(account.reservedAmount),
    settled: BigInt(account.settledAmount),
    reversed: BigInt(account.reversedAmount),
  }
}

function currentView(account: BudgetAccountRecord | null): Record<string, unknown> | null {
  if (account === null) return null
  return {
    limitAmount: account.limitAmount,
    reservedAmount: account.reservedAmount,
    settledAmount: account.settledAmount,
    reversedAmount: account.reversedAmount,
    availableAmount:
      account.limitAmount - account.reservedAmount - (account.settledAmount - account.reversedAmount),
  }
}

function accountScopeConsistent(
  account: BudgetAccountRecord | null,
  reservations: readonly BudgetReservationRecord[],
  ledger: readonly LedgerEntryRecord[],
): boolean {
  if (account === null) return false
  return (
    reservations.every((row) => sameBudgetScope(row, account)) &&
    ledger.every((row) => sameBudgetScope(row, account))
  )
}

function accountWithinLimit(account: BudgetAccountRecord | null): boolean {
  return account !== null && withinAccountLimit(account)
}

function accountReconciled(
  account: BudgetAccountRecord | null,
  ledger: BigTotals,
  reservations: BigTotals,
  scopeConsistent: boolean,
  withinLimit: boolean,
): boolean {
  const current = currentTotals(account)
  return (
    current !== null &&
    scopeConsistent &&
    withinLimit &&
    sameTotals(current, ledger) &&
    sameTotals(current, reservations)
  )
}

function accountUnit(
  account: BudgetAccountRecord | null,
  rows: readonly BudgetReservationRecord[],
): string | null {
  return account?.unit ?? rows[0]?.unit ?? null
}

function accountCurrency(
  account: BudgetAccountRecord | null,
  rows: readonly BudgetReservationRecord[],
): string | null {
  return account?.feeCurrency ?? rows[0]?.feeCurrency ?? null
}

function accountReconciliation(
  accountId: string,
  accounts: readonly BudgetAccountRecord[],
  accountReservations: readonly BudgetReservationRecord[],
  accountLedger: readonly LedgerEntryRecord[],
): { readonly consistent: boolean; readonly view: Record<string, unknown> } {
  const account = accounts.find((entry) => entry.id === accountId) ?? null
  const ledgerRows = accountLedger.filter((entry) => entry.accountId === accountId)
  const reservationRows = accountReservations.filter((entry) => entry.accountId === accountId)
  const ledgerTotal = ledgerTotals(ledgerRows)
  const reservationTotal = reservationTotals(reservationRows)
  const scopeConsistent = accountScopeConsistent(account, reservationRows, ledgerRows)
  const withinLimit = accountWithinLimit(account)
  const consistent = accountReconciled(account, ledgerTotal, reservationTotal, scopeConsistent, withinLimit)
  return {
    consistent,
    view: {
      accountId,
      unit: accountUnit(account, reservationRows),
      feeCurrency: accountCurrency(account, reservationRows),
      current: currentView(account),
      ledger: outputTotals(ledgerTotal),
      reservations: outputTotals(reservationTotal),
      withinLimit,
      scopeConsistent,
      consistent,
    },
  }
}

function reconciliationOf(
  rows: readonly BudgetReservationRecord[],
  accounts: readonly BudgetAccountRecord[],
  taskLedger: readonly LedgerEntryRecord[],
  accountReservations: readonly BudgetReservationRecord[],
  accountLedger: readonly LedgerEntryRecord[],
): Record<string, unknown> {
  const task = taskReconciliation(rows, taskLedger)
  const accountIds = [...new Set(rows.map((row) => row.accountId))].sort()
  const items = accountIds.map((id) =>
    accountReconciliation(id, accounts, accountReservations, accountLedger),
  )
  return {
    consistent: task.consistent && items.every((item) => item.consistent),
    task: task.view,
    accounts: items.map((item) => item.view),
  }
}

export function buildReviewSnapshot(input: {
  readonly rows: readonly BudgetReservationRecord[]
  readonly state: BudgetReviewState
  readonly accounts: readonly BudgetAccountRecord[]
  readonly ledgerEntries: readonly LedgerEntryRecord[]
  readonly accountReservations: readonly BudgetReservationRecord[]
  readonly accountLedger: readonly LedgerEntryRecord[]
}): ReviewSnapshot {
  const totals = budgetTotals(input.accounts)
  return {
    review: reviewView(input.rows, input.state),
    accounts: input.accounts.map(accountView),
    totals: totals.totals,
    ...(totals.totalsByUnit === undefined ? {} : { totalsByUnit: totals.totalsByUnit }),
    ledgerEntries: input.ledgerEntries.map(ledgerEntryView),
    reconciliation: reconciliationOf(
      input.rows,
      input.accounts,
      input.ledgerEntries,
      input.accountReservations,
      input.accountLedger,
    ),
  }
}
