import { metered } from './model-meter-account.js'
import { randomUUID } from 'node:crypto'
import { reservationBase, type ReserveInput } from './task-budget-call-policy.js'
import {
  ledgerScope,
  type BudgetReservationRecord,
  type PricingRuleRecord,
  type PricingRuleTermRecord,
} from './budget-records.js'

const EMPTY_REVIEW = {
  reviewId: null,
  reviewStatus: null,
  reviewReason: null,
  reviewVersion: 0,
  reviewOpenedAt: null,
  reviewUpdatedAt: null,
  reviewClosedAt: null,
} as const

export function reservationRows(
  input: ReserveInput,
  rule: PricingRuleRecord,
  term: PricingRuleTermRecord,
  accountId: string,
) {
  const scope = input.scope
  const reservationId = `brsv_${randomUUID()}`
  const base = reservationBase(scope, input.userId, rule, input.taskId)
  const reservation = {
    id: reservationId,
    accountId,
    ...base,
    ...reservationMetadata(input),
    unit: term.unit,
    feeCurrency: term.feeCurrency ?? null,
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
    ...EMPTY_REVIEW,
  }
  const { pricingRuleId: _pricingRuleId, ...ledgerBase } = base
  const ledger = {
    id: `bldg_${randomUUID()}`,
    accountId,
    ...ledgerBase,
    unit: term.unit,
    feeCurrency: term.feeCurrency ?? null,
    reservationId,
    kind: 'reserve',
    reservedDelta: BigInt(term.estimateAmount),
    settledDelta: 0n,
    reversedDelta: 0n,
    idempotencyKey: `reserve:${reservationId}`,
    reason: null,
    createdAt: input.now,
  }
  return { reservation, ledger }
}

export function releaseEntry(
  reservation: BudgetReservationRecord,
  reason: string,
  now: Date,
  tag?: string,
  reviewActionId?: string | null,
) {
  return {
    id: `bldg_${randomUUID()}`,
    ...ledgerScope(reservation),
    taskId: reservation.taskId,
    reservationId: reservation.id,
    kind: 'release',
    reservedDelta: BigInt(-reservation.estimatedAmount),
    settledDelta: 0n,
    reversedDelta: 0n,
    idempotencyKey: tag === undefined ? `release:${reservation.id}` : `release:${reservation.id}:${tag}`,
    reason,
    createdAt: now,
    ...(reviewActionId ? { reviewActionId } : {}),
  }
}

function reservationMetadata(input: ReserveInput) {
  const meterOnly = metered(input)
  return {
    ...((input.attemptId || meterOnly) && {
      metadata: {
        ...(meterOnly && {
          meterOnly: true,
          operation: input.request.operation,
          taskKind: input.request.taskKind,
        }),
        ...(input.attemptId && { pendingSubmissions: [input.attemptId] }),
        ...(input.modelKeyDigest && { modelKeyDigest: input.modelKeyDigest }),
      },
    }),
  }
}
