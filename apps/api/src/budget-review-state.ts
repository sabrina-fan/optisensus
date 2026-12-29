import { createHash } from 'node:crypto'
import { TaskError } from './task-policy.js'

export const BUDGET_REVIEW_STATUSES = [
  'review_required',
  'reviewed',
  'released',
  'settled',
  'reversed',
] as const

export type BudgetReviewStatus = (typeof BUDGET_REVIEW_STATUSES)[number]

export const BUDGET_REVIEW_ACTIONS = ['review', 'release', 'settle', 'reverse'] as const

export type BudgetReviewAction = (typeof BUDGET_REVIEW_ACTIONS)[number]

export type BudgetReviewTarget = 'released' | 'settled' | 'reversed'

type BudgetReviewTransition = {
  readonly status: BudgetReviewStatus
  readonly changed: boolean
}

type BudgetReviewOpenTransition = BudgetReviewTransition & {
  readonly reason: string
}

export type BudgetReviewReservation = {
  readonly id: string
  readonly taskId: string
  readonly status: 'reserved' | 'settled' | 'released'
  readonly reviewId?: string | null
  readonly reviewStatus?: BudgetReviewStatus | null
  readonly reviewReason?: string | null
  readonly reviewVersion?: number
  readonly reviewOpenedAt?: Date | null
  readonly reviewUpdatedAt?: Date | null
  readonly reviewClosedAt?: Date | null
}

export type BudgetReviewState = {
  readonly id: string
  readonly status: BudgetReviewStatus
  readonly reason: string
  readonly version: number
  readonly openedAt: Date
  readonly updatedAt: Date
  readonly closedAt: Date | null
}

type CompleteReviewReservation = BudgetReviewReservation & {
  readonly reviewId: string
  readonly reviewStatus: BudgetReviewStatus
  readonly reviewReason: string
  readonly reviewVersion: number
  readonly reviewOpenedAt: Date
  readonly reviewUpdatedAt: Date
}

function budgetReviewId(taskId: string): string {
  const digest = createHash('sha256').update(taskId, 'utf8').digest('hex')
  return `brev_${digest.slice(0, 32)}`
}

export function isPendingBudgetReview(status: BudgetReviewStatus | null): boolean {
  return status === 'review_required' || status === 'reviewed'
}

function isClosedBudgetReview(status: BudgetReviewStatus | null): boolean {
  return status === 'released' || status === 'settled' || status === 'reversed'
}

// Automatic evidence only reopens a case when a new reason appears. Replaying the
// same evidence must not undo a manual review or create duplicate audit effects.
function automaticBudgetReviewTransition(
  currentStatus: BudgetReviewStatus | null,
  currentReason: string | null,
  nextReason: string,
): BudgetReviewOpenTransition | null {
  if (currentStatus === null) {
    return { status: 'review_required', reason: nextReason, changed: true }
  }
  if (isClosedBudgetReview(currentStatus)) return null
  if (currentReason === nextReason) {
    return { status: currentStatus, reason: currentReason, changed: false }
  }
  return { status: 'review_required', reason: nextReason, changed: true }
}

export function manualBudgetReviewStatus(
  currentStatus: BudgetReviewStatus | null,
  action: BudgetReviewAction,
): BudgetReviewStatus | null {
  if (currentStatus === null) return null
  if (action === 'review') return currentStatus === 'review_required' ? 'reviewed' : null
  if (action === 'release') return isPendingBudgetReview(currentStatus) ? 'released' : null
  if (action === 'settle') return isPendingBudgetReview(currentStatus) ? 'settled' : null
  return currentStatus === 'settled' || currentStatus === 'reversed' ? 'reversed' : null
}

function automaticBudgetReviewClosure(
  currentStatus: BudgetReviewStatus | null,
  target: BudgetReviewTarget,
): BudgetReviewTransition | null {
  if (currentStatus === null) return null
  if (target === 'reversed') {
    if (currentStatus === 'settled') return { status: 'reversed', changed: true }
    if (currentStatus === 'reversed') return { status: 'reversed', changed: false }
    return null
  }
  if (isPendingBudgetReview(currentStatus)) return { status: target, changed: true }
  if (currentStatus === target) return { status: target, changed: false }
  return null
}

function completeReviewState(row: BudgetReviewReservation): row is CompleteReviewReservation {
  return (
    row.reviewId != null &&
    row.reviewStatus != null &&
    row.reviewReason != null &&
    row.reviewVersion != null &&
    row.reviewOpenedAt != null &&
    row.reviewUpdatedAt != null
  )
}

function sameReviewDate(left: Date | null | undefined, right: Date | null | undefined): boolean {
  return left == null ? right == null : right != null && left.getTime() === right.getTime()
}

function sameReviewState(row: BudgetReviewReservation, first: CompleteReviewReservation): boolean {
  return (
    row.reviewId === first.reviewId &&
    row.reviewStatus === first.reviewStatus &&
    row.reviewReason === first.reviewReason &&
    row.reviewVersion === first.reviewVersion &&
    sameReviewDate(row.reviewOpenedAt, first.reviewOpenedAt) &&
    sameReviewDate(row.reviewUpdatedAt, first.reviewUpdatedAt) &&
    sameReviewDate(row.reviewClosedAt, first.reviewClosedAt)
  )
}

export function consistentReviewState(rows: readonly BudgetReviewReservation[]): BudgetReviewState | null {
  const marked = rows.filter((row) => row.reviewId != null)
  const first = marked[0]
  if (first === undefined) return null
  if (!completeReviewState(first)) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项状态不完整')
  }
  if (!marked.every((row) => sameReviewState(row, first))) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项状态不一致')
  }
  return {
    id: first.reviewId,
    status: first.reviewStatus,
    reason: first.reviewReason,
    version: first.reviewVersion,
    openedAt: first.reviewOpenedAt,
    updatedAt: first.reviewUpdatedAt,
    closedAt: first.reviewClosedAt ?? null,
  }
}

export type BudgetReviewOpenPlan = {
  readonly activeIds: readonly string[]
  readonly inactiveIds: readonly string[]
  readonly previousVersion: number
  readonly fields: {
    readonly reviewId: string
    readonly reviewStatus: BudgetReviewStatus
    readonly reviewReason: string
    readonly reviewVersion: number
    readonly reviewOpenedAt: Date
    readonly reviewUpdatedAt: Date
    readonly reviewClosedAt: null
    readonly updatedAt: Date
  }
}

function reviewReasonValid(reason: string): boolean {
  return reason.length > 0 && reason.length <= 256
}

function plannedReviewId(
  rows: readonly BudgetReviewReservation[],
  current: BudgetReviewState | null,
): string {
  const reviewId = current?.id ?? budgetReviewId(rows[0]!.taskId)
  if (rows.some((row) => row.reviewId != null && row.reviewId !== reviewId)) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项标识不一致')
  }
  return reviewId
}

function openReviewFields(
  current: BudgetReviewState | null,
  transition: BudgetReviewOpenTransition,
  reviewId: string,
  now: Date,
): BudgetReviewOpenPlan['fields'] {
  const previousVersion = current?.version ?? 0
  return {
    reviewId,
    reviewStatus: transition.status,
    reviewReason: transition.reason,
    reviewVersion: previousVersion + 1,
    reviewOpenedAt: current?.openedAt ?? now,
    reviewUpdatedAt: now,
    reviewClosedAt: null,
    updatedAt: now,
  }
}

function automaticTransitionFor(
  current: BudgetReviewState | null,
  reason: string,
): BudgetReviewOpenTransition | null {
  return automaticBudgetReviewTransition(current?.status ?? null, current?.reason ?? null, reason)
}

function reviewVersionOf(current: BudgetReviewState | null): number {
  return current?.version ?? 0
}

export function budgetReviewOpenPlan(
  rows: readonly BudgetReviewReservation[],
  reason: string,
  now: Date,
): BudgetReviewOpenPlan | null {
  const activeIds = rows.filter((row) => row.status === 'reserved').map((row) => row.id)
  if (activeIds.length === 0) return null
  if (!reviewReasonValid(reason)) throw new TaskError('INVALID_INPUT', '待核原因不合法')
  const current = consistentReviewState(rows)
  const transition = automaticTransitionFor(current, reason)
  if (transition === null || !transition.changed) return null
  const reviewId = plannedReviewId(rows, current)
  return {
    activeIds,
    inactiveIds: rows.filter((row) => row.status !== 'reserved').map((row) => row.id),
    previousVersion: reviewVersionOf(current),
    fields: openReviewFields(current, transition, reviewId, now),
  }
}

export type BudgetReviewClosePlan = {
  readonly reviewId: string
  readonly previousVersion: number
  readonly data: {
    readonly reviewStatus: BudgetReviewStatus
    readonly reviewVersion: { readonly increment: number }
    readonly reviewUpdatedAt: Date
    readonly reviewClosedAt: Date
    readonly updatedAt: Date
  }
}

function reviewTargetReached(rows: readonly BudgetReviewReservation[], target: BudgetReviewTarget): boolean {
  if (target === 'reversed') return rows.every((row) => row.status === 'settled')
  return rows.every((row) => row.status === target)
}

function assertReviewRowsComplete(rows: readonly BudgetReviewReservation[], reviewId: string): void {
  if (rows.some((row) => row.reviewId !== reviewId)) {
    throw new TaskError('BUDGET_CONFLICT', '预算待核项缺少任务预留')
  }
}

function shouldCloseReview(
  transition: BudgetReviewTransition,
  target: BudgetReviewTarget,
  forceVersion: boolean,
): boolean {
  if (transition.changed) return true
  return target === 'reversed' && forceVersion
}

function closedAtOf(current: BudgetReviewState, transition: BudgetReviewTransition, now: Date): Date {
  if (current.status === transition.status && current.closedAt !== null) return current.closedAt
  return now
}

export function budgetReviewClosePlan(
  rows: readonly BudgetReviewReservation[],
  target: BudgetReviewTarget,
  now: Date,
  forceVersion = false,
): BudgetReviewClosePlan | null {
  if (rows.length === 0) return null
  const current = consistentReviewState(rows)
  if (current === null) return null
  assertReviewRowsComplete(rows, current.id)
  if (!reviewTargetReached(rows, target)) return null
  const transition = automaticBudgetReviewClosure(current.status, target)
  if (transition === null) return null
  if (!shouldCloseReview(transition, target, forceVersion)) return null
  return {
    reviewId: current.id,
    previousVersion: current.version,
    data: {
      reviewStatus: transition.status,
      reviewVersion: { increment: 1 },
      reviewUpdatedAt: now,
      reviewClosedAt: closedAtOf(current, transition, now),
      updatedAt: now,
    },
  }
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
}

export function budgetReviewRequestDigest(value: unknown): string {
  return createHash('sha256').update(stableJson(value), 'utf8').digest('hex')
}

const SENSITIVE_AUDIT = [
  /:\/\//u,
  /-----BEGIN/u,
  /\bBearer\s+\S+/iu,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/u,
  /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|signature|sig|password|passwd|credential|private[_-]?key)\s*[:=]\s*\S+/iu,
] as const

function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function reviewAuditText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text.length > maxLength) return null
  if (hasControlCharacter(text)) return null
  if (SENSITIVE_AUDIT.some((pattern) => pattern.test(text))) return null
  return text
}
