import {
  BUDGET_REVIEW_STATUSES,
  isPendingBudgetReview,
  type BudgetReviewStatus,
} from './budget-review-state.js'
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

function compareCases(left: ReviewCase, right: ReviewCase): number {
  return (
    right.state.updatedAt.getTime() - left.state.updatedAt.getTime() ||
    left.reviewId.localeCompare(right.reviewId)
  )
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
): BudgetReviewListResult {
  const selected = cases
    .filter((item) => matchesStatus(item.state.status, input.status))
    .sort(compareCases)
    .slice(0, input.limit)
  return {
    status: 'ok',
    scope: reviewScope(input),
    filters: reviewFilters(input),
    counts: { total: cases.length, byStatus: queueCounts(cases) },
    reviews: selected.map(queueItem),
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
