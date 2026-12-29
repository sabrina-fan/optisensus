import {
  BUDGET_REVIEW_STATUSES,
  budgetReviewRequestDigest,
  type BudgetReviewState,
  isPendingBudgetReview,
  type BudgetReviewStatus,
} from './budget-review-state.js'
import { TaskError } from './task-policy.js'
import type { BudgetReservationRecord } from './budget-records.js'
import type { CaseSnapshot } from './usage-review-reconciliation.js'
import { snapshotGroup } from './usage-review-reconciliation.js'
import type { ReviewStatusFilter } from './usage-review-types.js'
import type {
  BudgetReviewDetailInput,
  BudgetReviewDetailResult,
  BudgetReviewListInput,
  BudgetReviewListResult,
  LedgerScope,
} from './usage-store-types.js'

export type ReviewCase = {
  readonly reviewId: string
  readonly group: BudgetReservationRecord[]
  readonly state: ReturnType<typeof snapshotGroup>
}

function iso(value: Date): string {
  return value.toISOString()
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString()
}

function reviewScope(input: LedgerScope): LedgerScope {
  return {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
  }
}

export function groupReviewCases(rows: readonly BudgetReservationRecord[]): ReviewCase[] {
  const grouped = new Map<string, BudgetReservationRecord[]>()
  for (const row of rows) {
    if (row.reviewId == null) continue
    const group = grouped.get(row.reviewId)
    if (group) group.push(row)
    else grouped.set(row.reviewId, [row])
  }
  return [...grouped.entries()].map(([reviewId, group]) => ({
    reviewId,
    group,
    state: snapshotGroup(group, reviewId),
  }))
}

function matchesStatus(state: BudgetReviewStatus, filter: ReviewStatusFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'pending') return isPendingBudgetReview(state)
  return state === filter
}

type Position = Pick<BudgetReviewState, 'updatedAt' | 'id'>

function comparePosition(left: Position, right: Position): number {
  return right.updatedAt.getTime() - left.updatedAt.getTime() || left.id.localeCompare(right.id)
}

// 游标只提供排序位置。每次请求仍按当前授权查库，筛选条件取自本次请求。
function encodeCursor(input: BudgetReviewListInput, position: Position): string {
  const { projectId, taskId, userId, model, status } = input
  const anchor = [position.updatedAt.getTime(), position.id]
  const checksum = budgetReviewRequestDigest({
    ...reviewScope(input),
    projectId,
    taskId,
    userId,
    model,
    status,
    anchor,
  })
  return Buffer.from([...anchor, checksum].join('|')).toString('base64url')
}

export function reviewPosition(input: BudgetReviewListInput): Position | undefined {
  if (input.cursor === undefined) return undefined
  const [time, id] = Buffer.from(input.cursor, 'base64url').toString('utf8').split('|')
  const updatedAt = new Date(Number(time))
  if (!id || !Number.isFinite(updatedAt.getTime()) || encodeCursor(input, { id, updatedAt }) !== input.cursor)
    throw new TaskError('INVALID_INPUT', '预算待核游标无效')
  return { id, updatedAt }
}

function queueCounts(cases: readonly ReviewCase[]): Record<BudgetReviewStatus, number> {
  const counts = Object.fromEntries(BUDGET_REVIEW_STATUSES.map((status) => [status, 0])) as Record<
    BudgetReviewStatus,
    number
  >
  for (const item of cases) counts[item.state.status] += 1
  return counts
}

function queueItem(item: ReviewCase): Record<string, unknown> {
  const first = item.group[0]!
  return {
    reviewId: item.reviewId,
    taskId: first.taskId,
    projectId: first.projectId,
    userId: first.userId,
    model: first.model,
    status: item.state.status,
    reason: item.state.reason,
    version: item.state.version,
    openedAt: iso(item.state.openedAt),
    updatedAt: iso(item.state.updatedAt),
    closedAt: isoOrNull(item.state.closedAt),
    reservationCount: item.group.length,
    units: [...new Set(item.group.map((row) => row.unit))].sort(),
  }
}

function reviewFilters(input: BudgetReviewListInput) {
  return {
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
    ...(input.userId === undefined ? {} : { userId: input.userId }),
    ...(input.model === undefined ? {} : { model: input.model }),
    status: input.status,
    limit: input.limit,
  }
}

export function budgetReviewListResult(
  input: BudgetReviewListInput,
  cases: readonly ReviewCase[],
  position: Position | undefined,
): BudgetReviewListResult {
  const selected = cases
    .filter(
      ({ state }) =>
        matchesStatus(state.status, input.status) && (!position || comparePosition(state, position) > 0),
    )
    .sort((left, right) => comparePosition(left.state, right.state))
  const page = selected.slice(0, input.limit)
  const last = page.at(-1)
  return {
    status: 'ok',
    scope: reviewScope(input),
    filters: reviewFilters(input),
    counts: { total: cases.length, byStatus: queueCounts(cases) },
    reviews: page.map(queueItem),
    nextCursor: last && selected.length > page.length ? encodeCursor(input, last.state) : null,
  }
}

export function budgetReviewDetailResult(
  input: BudgetReviewDetailInput,
  snapshot: CaseSnapshot,
  actions: Record<string, unknown>[],
): BudgetReviewDetailResult {
  return {
    status: 'ok',
    scope: reviewScope(input),
    review: snapshot.views.review,
    actions,
    accounts: snapshot.views.accounts,
    totals: snapshot.views.totals,
    ...(snapshot.views.totalsByUnit === undefined ? {} : { totalsByUnit: snapshot.views.totalsByUnit }),
    ledgerEntries: snapshot.views.ledgerEntries,
    reconciliation: snapshot.views.reconciliation,
  }
}
