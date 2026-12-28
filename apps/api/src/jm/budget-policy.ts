import { budgetBody, budgetUnit } from './money.ts'
import { isIdentifier } from '../access-policy.ts'
import { checkAllowed, failure, recordOf, type JmParsed } from './values.ts'

const MAX_SAFE = Number.MAX_SAFE_INTEGER

function validVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1
}

function validInteger(raw: unknown, min: number): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= min && raw <= MAX_SAFE
}

function validReason(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.trim().length > 0 && raw.length <= 256
}

export type TaskBudgetUpdateInput = {
  expectedVersion: number
  feeCurrency?: 'CNY' | null
  budget: number
  creditBudget?: number
}

export function parseTaskBudgetBody(body: unknown): JmParsed<TaskBudgetUpdateInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion', 'budget_cny', 'budget', 'credit_budget'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validVersion(record.expectedVersion)) return failure()
  const normalized = budgetBody(record)
  if (!normalized || !validInteger(normalized.budget, 1)) {
    return failure(false, 'JM_BUDGET_INVALID', '任务预算必须为大于 0 的整数')
  }
  const value: TaskBudgetUpdateInput = {
    expectedVersion: record.expectedVersion,
    ...budgetUnit(record),
    budget: normalized.budget,
  }
  if (record.credit_budget !== undefined) {
    if (!validInteger(record.credit_budget, 1)) {
      return failure(false, 'JM_BUDGET_INVALID', '积分上限必须为大于 0 的整数')
    }
    value.creditBudget = record.credit_budget
  }
  return { ok: true, value }
}

export type ReserveBudgetBodyInput = {
  expectedVersion?: number
  segmentIndex: number
  idempotencyKey: string
  expectedQuoteSignature?: string
}

function optionalQuoteSignature(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined
  if (typeof raw === 'string' && /^[a-f0-9]{64}$/u.test(raw)) return raw
  return null
}

function optionalVersion(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined
  return validVersion(raw) ? raw : null
}

export function parseReserveBudgetBody(body: unknown): JmParsed<ReserveBudgetBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, [
    'expectedVersion',
    'segmentIndex',
    'idempotencyKey',
    'expectedQuoteSignature',
  ])
  if (!shape.ok) return failure(shape.tampered)
  const expectedVersion = optionalVersion(record.expectedVersion)
  const signature = optionalQuoteSignature(record.expectedQuoteSignature)
  if (expectedVersion === null || signature === null) return failure()
  if (!validInteger(record.segmentIndex, 1) || !isIdentifier(record.idempotencyKey)) return failure()
  return {
    ok: true,
    value: {
      segmentIndex: record.segmentIndex,
      idempotencyKey: record.idempotencyKey,
      ...(expectedVersion === undefined ? {} : { expectedVersion }),
      ...(signature === undefined ? {} : { expectedQuoteSignature: signature }),
    },
  }
}

export type ReleaseBudgetBodyInput = {
  reason: string
  kind: 'released' | 'cancelled'
  confirmedNotCharged: boolean
}

export function parseReleaseBudgetBody(body: unknown): JmParsed<ReleaseBudgetBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['reason', 'kind', 'confirmedNotCharged'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validReason(record.reason)) return failure()
  const kind = record.kind === undefined ? 'released' : record.kind
  if (kind !== 'released' && kind !== 'cancelled') return failure()
  if (record.confirmedNotCharged !== undefined && typeof record.confirmedNotCharged !== 'boolean') {
    return failure()
  }
  return {
    ok: true,
    value: {
      reason: record.reason.trim(),
      kind,
      confirmedNotCharged: record.confirmedNotCharged === true,
    },
  }
}

export type MarkReviewBodyInput = {
  reason: string
  providerRequestId?: string
}

export function parseMarkReviewBody(body: unknown): JmParsed<MarkReviewBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['reason', 'providerRequestId'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validReason(record.reason)) return failure()
  if (record.providerRequestId !== undefined && !isIdentifier(record.providerRequestId)) return failure()
  return {
    ok: true,
    value: {
      reason: record.reason.trim(),
      ...(record.providerRequestId === undefined ? {} : { providerRequestId: record.providerRequestId }),
    },
  }
}

export type SettleBudgetBodyInput = {
  executionId: string
  usageId: string
  measuredFeeMicros: number | null
  providerRequestId?: string
}

export function parseSettleBudgetBody(body: unknown): JmParsed<SettleBudgetBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['executionId', 'usageId', 'measuredFeeMicros', 'providerRequestId'])
  if (!shape.ok) return failure(shape.tampered)
  if (!isIdentifier(record.executionId) || !isIdentifier(record.usageId)) return failure()
  const measured = record.measuredFeeMicros
  if (measured !== null && !validInteger(measured, 0)) return failure()
  if (record.providerRequestId !== undefined && !isIdentifier(record.providerRequestId)) return failure()
  return {
    ok: true,
    value: {
      executionId: record.executionId,
      usageId: record.usageId,
      measuredFeeMicros: measured,
      ...(record.providerRequestId === undefined ? {} : { providerRequestId: record.providerRequestId }),
    },
  }
}

export type ReverseBudgetBodyInput = {
  feeCurrency?: 'CNY'
  amount: number
  reason: string
  idempotencyKey: string
}

export function parseReverseBudgetBody(body: unknown): JmParsed<ReverseBudgetBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['amount', 'amount_cny', 'reason', 'idempotencyKey'])
  if (!shape.ok) return failure(shape.tampered)
  const cny = Object.hasOwn(record, 'amount_cny')
  const amount = cny
    ? budgetBody({ budget: record.amount, budget_cny: record.amount_cny })?.budget
    : record.amount
  if (!validInteger(amount, 1) || !validReason(record.reason) || !isIdentifier(record.idempotencyKey)) {
    return failure()
  }
  return {
    ok: true,
    value: {
      amount,
      ...(cny && { feeCurrency: 'CNY' }),
      reason: record.reason.trim(),
      idempotencyKey: record.idempotencyKey,
    },
  }
}
