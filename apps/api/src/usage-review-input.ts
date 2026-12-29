import { legacyMicros } from './budget-cny.js'
import {
  BUDGET_REVIEW_ACTIONS,
  BUDGET_REVIEW_STATUSES,
  type BudgetReviewAction,
  type BudgetReviewStatus,
} from './budget-review-state.js'
import { failure } from './task-service-shared.js'
import { auditTextOf, exactFields, identifierOf, integerOf, projectScopeOf } from './usage-input.js'
import type {
  ReviewAmountInput,
  ReviewStatusFilter,
  UsageReviewActionInput,
  UsageReviewDetailQuery,
  UsageReviewQuery,
} from './usage-review-types.js'

const LIST_KEYS = ['projectId', 'taskId', 'userId', 'model', 'status', 'limit', 'cursor']
const DETAIL_KEYS = ['projectId']
const ACTION_KEYS = [
  'expectedVersion',
  'entitlementId',
  'projectId',
  'action',
  'reason',
  'basis',
  'idempotencyKey',
  'amounts',
]
const AMOUNT_KEYS = ['reservationId', 'amount', 'amountCny', 'measuredQuantity']
const REVERSE_AMOUNT_KEYS = ['reservationId', 'amount', 'amountCny']

function statusFilterOf(value: unknown): ReviewStatusFilter {
  if (value === undefined) return 'pending'
  if (value === 'pending' || value === 'all') return value
  if (typeof value === 'string' && (BUDGET_REVIEW_STATUSES as readonly string[]).includes(value)) {
    return value as BudgetReviewStatus
  }
  failure('INVALID_INPUT')
}

function reviewLimitOf(value: unknown): number {
  const raw = value ?? 100
  const limit =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^[0-9]+$/u.test(raw)
        ? Number(raw)
        : Number.NaN
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) failure('INVALID_INPUT')
  return limit
}

export function parseUsageReviewQuery(query: unknown): UsageReviewQuery {
  const fields = exactFields(query ?? {}, LIST_KEYS, [])
  const cursor = fields.cursor
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/u.test(cursor)))
    failure('INVALID_INPUT')
  return {
    ...(fields.projectId === undefined ? {} : { projectId: projectScopeOf(fields.projectId) }),
    ...(fields.taskId === undefined ? {} : { taskId: identifierOf(fields.taskId) }),
    ...(fields.userId === undefined ? {} : { userId: identifierOf(fields.userId) }),
    ...(fields.model === undefined ? {} : { model: identifierOf(fields.model) }),
    status: statusFilterOf(fields.status),
    limit: reviewLimitOf(fields.limit),
    ...(cursor === undefined ? {} : { cursor }),
  }
}

export function parseUsageReviewDetailQuery(query: unknown): UsageReviewDetailQuery {
  const fields = exactFields(query ?? {}, DETAIL_KEYS, [])
  const projectId = fields.projectId === undefined ? undefined : projectScopeOf(fields.projectId)
  return projectId === undefined ? {} : { projectId }
}

function cnyAmountOf(value: unknown, legacy: unknown, min: number): number {
  try {
    const amount = legacyMicros(value, legacy)
    if (amount !== null && amount >= min) return amount
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
  failure('INVALID_INPUT')
}

function reviewAmountOf(value: unknown, action: 'settle' | 'reverse'): ReviewAmountInput {
  const allowed = action === 'settle' ? AMOUNT_KEYS : REVERSE_AMOUNT_KEYS
  const fields = exactFields(value, allowed, ['reservationId'])
  if (fields.amount === undefined && fields.amountCny === undefined) failure('INVALID_INPUT')
  const min = action === 'reverse' ? 1 : 0
  const requireCny = fields.amountCny !== undefined
  const amount = requireCny
    ? cnyAmountOf(fields.amountCny, fields.amount, min)
    : integerOf(fields.amount, min)
  const measuredQuantity =
    action === 'settle' && fields.measuredQuantity !== undefined
      ? integerOf(fields.measuredQuantity, 0)
      : undefined
  return {
    reservationId: identifierOf(fields.reservationId),
    amount,
    requireCny,
    ...(measuredQuantity === undefined ? {} : { measuredQuantity }),
  }
}

function reviewAmountsOf(action: BudgetReviewAction, value: unknown): ReviewAmountInput[] {
  if (value !== undefined && !Array.isArray(value)) failure('INVALID_INPUT')
  const raw = (value ?? []) as unknown[]
  if (action === 'review' || action === 'release') {
    if (raw.length > 0) failure('INVALID_INPUT')
    return []
  }
  if (raw.length === 0 || raw.length > 32) failure('INVALID_INPUT')
  const amounts = raw.map((item) => reviewAmountOf(item, action))
  if (new Set(amounts.map((item) => item.reservationId)).size !== amounts.length) {
    failure('INVALID_INPUT')
  }
  return amounts.sort((left, right) => left.reservationId.localeCompare(right.reservationId))
}

function actionOf(value: unknown): BudgetReviewAction {
  if (typeof value !== 'string' || !(BUDGET_REVIEW_ACTIONS as readonly string[]).includes(value)) {
    failure('INVALID_INPUT')
  }
  return value as BudgetReviewAction
}

export function parseUsageReviewActionBody(body: unknown): UsageReviewActionInput {
  const fields = exactFields(body, ACTION_KEYS, [
    'expectedVersion',
    'action',
    'reason',
    'basis',
    'idempotencyKey',
  ])
  const action = actionOf(fields.action)
  return {
    ...(fields.entitlementId === undefined ? {} : { entitlementId: identifierOf(fields.entitlementId) }),
    ...(fields.projectId === undefined ? {} : { projectId: projectScopeOf(fields.projectId) }),
    expectedVersion: integerOf(fields.expectedVersion, 1),
    action,
    reason: auditTextOf(fields.reason, 256),
    basis: auditTextOf(fields.basis, 1000),
    idempotencyKey: identifierOf(fields.idempotencyKey),
    amounts: reviewAmountsOf(action, fields.amounts),
  }
}
