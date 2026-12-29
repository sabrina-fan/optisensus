import type { BudgetReviewStatus } from './budget-review-state.js'

type Row = Record<string, unknown>

export const USAGE_UNITS = [
  'provider_fee_micros',
  'compute_ms',
  'input_tokens',
  'output_tokens',
  'total_tokens',
  'characters',
  'audio_ms',
] as const
export type UsageUnit = (typeof USAGE_UNITS)[number]

export interface BudgetAccountRecord {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly userId: string
  readonly model: string
  readonly feeCurrency?: 'CNY' | null
  readonly unit: UsageUnit
  readonly limitAmount: number
  readonly reservedAmount: number
  readonly settledAmount: number
  readonly reversedAmount: number
  readonly version: number
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface PricingRuleTermRecord {
  readonly id: string
  readonly ruleId: string
  readonly feeCurrency?: 'CNY' | null
  readonly unit: UsageUnit
  readonly estimateAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
}

export interface PricingRuleRecord {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly taskKind: string
  readonly operation: string
  readonly model: string
  readonly version: number
  readonly active: boolean
  readonly terms: readonly PricingRuleTermRecord[]
  readonly createdAt: Date
}

export interface BudgetReservationRecord {
  readonly id: string
  readonly accountId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly userId: string
  readonly model: string
  readonly feeCurrency?: 'CNY' | null
  readonly unit: UsageUnit
  readonly taskId: string
  readonly jmTaskId: string | null
  readonly metadata: Record<string, unknown> | null
  readonly pricingRuleId: string
  readonly status: 'reserved' | 'settled' | 'released'
  readonly estimatedAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
  readonly settledAmount: number
  readonly reversedAmount: number
  readonly measuredQuantity: number | null
  readonly executionId: string | null
  readonly usageId: string | null
  readonly releaseReason: string | null
  readonly version: number
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly settledAt: Date | null
  readonly releasedAt: Date | null
  // Optional for older fixtures that construct a reservation before the
  // review lifecycle existed; rows read from PostgreSQL always populate them.
  readonly reviewId?: string | null
  readonly reviewStatus?: BudgetReviewStatus | null
  readonly reviewReason?: string | null
  readonly reviewVersion?: number
  readonly reviewOpenedAt?: Date | null
  readonly reviewUpdatedAt?: Date | null
  readonly reviewClosedAt?: Date | null
}

export interface LedgerEntryRecord {
  readonly id: string
  readonly accountId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly userId: string
  readonly model: string
  readonly feeCurrency?: 'CNY' | null
  readonly unit: UsageUnit
  readonly taskId: string
  readonly reservationId: string | null
  readonly kind: 'reserve' | 'settle' | 'release' | 'reversal' | 'review' | 'review_action'
  readonly reservedDelta: number
  readonly settledDelta: number
  readonly reversedDelta: number
  readonly idempotencyKey: string
  readonly reason: string | null
  readonly createdAt: Date
  readonly reviewActionId: string | null
  readonly reviewActionKey: string | null
  readonly reviewAction: Record<string, unknown> | null
}

export interface MeasuredUsageInput {
  readonly executionId: string
  readonly usageId: string
  readonly measured: Readonly<Record<string, number>>
  readonly now: Date
  readonly scope?: {
    readonly workspaceId: string
    readonly ownerNamespace: string
    readonly workbench: string
    readonly projectId: string
  }
}

export type SettleBudgetResult =
  | { readonly kind: 'settled'; readonly reservations: readonly BudgetReservationRecord[] }
  | { readonly kind: 'already_settled' }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'review'; readonly reason: string }

export class LedgerAbort extends Error {
  override readonly name = 'LedgerAbort'
  readonly reason: string

  constructor(reason: string) {
    super(reason)
    this.reason = reason
  }
}

function text(value: unknown): string {
  return String(value)
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function dateOf(value: unknown): Date {
  if (value instanceof Date) return value
  const parsed = new Date(String(value))
  if (Number.isNaN(parsed.getTime())) throw new Error('账本记录缺少有效时间')
  return parsed
}

function dateOrNull(value: unknown): Date | null {
  return value === null || value === undefined ? null : dateOf(value)
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function intOf(value: unknown): number {
  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('账本数值超出安全范围')
    }
    return Number(value)
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/u.test(value)) return intOf(BigInt(value))
  throw new Error('账本记录缺少有效整数')
}

function unitOf(value: unknown): UsageUnit {
  const unit = text(value)
  if (!(USAGE_UNITS as readonly string[]).includes(unit)) throw new Error('账本记录缺少有效单位')
  return unit as UsageUnit
}

export function toAccount(row: Row): BudgetAccountRecord {
  return {
    id: text(row.id),
    workspaceId: text(row.workspaceId),
    ownerNamespace: text(row.ownerNamespace),
    workbench: text(row.workbench),
    userId: text(row.userId),
    model: text(row.model),
    unit: unitOf(row.unit),
    feeCurrency: row.feeCurrency === 'CNY' ? 'CNY' : null,
    limitAmount: intOf(row.limitAmount),
    reservedAmount: intOf(row.reservedAmount),
    settledAmount: intOf(row.settledAmount),
    reversedAmount: intOf(row.reversedAmount),
    version: intOf(row.version),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
  }
}

export function toPricingRuleTerm(row: Row): PricingRuleTermRecord {
  return {
    id: text(row.id),
    ruleId: text(row.ruleId),
    unit: unitOf(row.unit),
    feeCurrency: row.feeCurrency === 'CNY' ? 'CNY' : null,
    estimateAmount: intOf(row.estimateAmount),
    multiplierNumerator: intOf(row.multiplierNumerator),
    multiplierDenominator: intOf(row.multiplierDenominator),
  }
}

export function toPricingRule(row: Row, terms: readonly PricingRuleTermRecord[]): PricingRuleRecord {
  return {
    id: text(row.id),
    workspaceId: text(row.workspaceId),
    ownerNamespace: text(row.ownerNamespace),
    workbench: text(row.workbench),
    taskKind: text(row.taskKind),
    operation: text(row.operation),
    model: text(row.model),
    version: intOf(row.version),
    active: row.active === true,
    terms,
    createdAt: dateOf(row.createdAt),
  }
}

export function toReservation(row: Row): BudgetReservationRecord {
  return {
    id: text(row.id),
    accountId: text(row.accountId),
    workspaceId: text(row.workspaceId),
    ownerNamespace: text(row.ownerNamespace),
    projectId: text(row.projectId),
    workbench: text(row.workbench),
    userId: text(row.userId),
    model: text(row.model),
    unit: unitOf(row.unit),
    feeCurrency: row.feeCurrency === 'CNY' ? 'CNY' : null,
    taskId: text(row.taskId),
    jmTaskId: textOrNull(row.jmTaskId),
    metadata: recordOrNull(row.metadata),
    pricingRuleId: text(row.pricingRuleId),
    status: text(row.status) as BudgetReservationRecord['status'],
    estimatedAmount: intOf(row.estimatedAmount),
    multiplierNumerator: intOf(row.multiplierNumerator),
    multiplierDenominator: intOf(row.multiplierDenominator),
    settledAmount: intOf(row.settledAmount),
    reversedAmount: intOf(row.reversedAmount),
    measuredQuantity:
      row.measuredQuantity === null || row.measuredQuantity === undefined
        ? null
        : intOf(row.measuredQuantity),
    executionId: textOrNull(row.executionId),
    usageId: textOrNull(row.usageId),
    releaseReason: textOrNull(row.releaseReason),
    version: intOf(row.version),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
    settledAt: dateOrNull(row.settledAt),
    releasedAt: dateOrNull(row.releasedAt),
    reviewId: textOrNull(row.reviewId),
    reviewStatus: textOrNull(row.reviewStatus) as BudgetReviewStatus | null,
    reviewReason: textOrNull(row.reviewReason),
    reviewVersion: row.reviewVersion === undefined ? 0 : intOf(row.reviewVersion),
    reviewOpenedAt: dateOrNull(row.reviewOpenedAt),
    reviewUpdatedAt: dateOrNull(row.reviewUpdatedAt),
    reviewClosedAt: dateOrNull(row.reviewClosedAt),
  }
}

export function ledgerScope(reservation: BudgetReservationRecord) {
  const { accountId, workspaceId, ownerNamespace, projectId, workbench, userId, model, unit, feeCurrency } =
    reservation
  return {
    accountId,
    workspaceId,
    ownerNamespace,
    projectId,
    workbench,
    userId,
    model,
    unit,
    feeCurrency: feeCurrency ?? null,
  }
}

export function toLedgerEntry(row: Row): LedgerEntryRecord {
  return {
    id: text(row.id),
    accountId: text(row.accountId),
    workspaceId: text(row.workspaceId),
    ownerNamespace: text(row.ownerNamespace),
    projectId: text(row.projectId),
    workbench: text(row.workbench),
    userId: text(row.userId),
    model: text(row.model),
    unit: unitOf(row.unit),
    feeCurrency: row.feeCurrency === 'CNY' ? 'CNY' : null,
    taskId: text(row.taskId),
    reservationId: textOrNull(row.reservationId),
    kind: text(row.kind) as LedgerEntryRecord['kind'],
    reservedDelta: intOf(row.reservedDelta),
    settledDelta: intOf(row.settledDelta),
    reversedDelta: intOf(row.reversedDelta),
    idempotencyKey: text(row.idempotencyKey),
    reason: textOrNull(row.reason),
    createdAt: dateOf(row.createdAt),
    reviewActionId: textOrNull(row.reviewActionId),
    reviewActionKey: textOrNull(row.reviewActionKey),
    reviewAction: recordOrNull(row.reviewAction),
  }
}
