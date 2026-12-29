import { budgetTotals } from './usage-totals.js'
import { termCny, legacyMicros, FEE_UNIT } from './budget-cny.js'
import { USAGE_UNITS, type PricingRuleRecord, type UsageUnit } from './budget-records.js'
import { accountView, ledgerEntryView, reservationView } from './usage-record-views.js'
import type { BudgetSummary, PricingRuleTermInput } from './usage-store.js'
import { exactFields, identifierOf, integerOf } from './usage-input.js'
import { failure } from './task-service-shared.js'

export { accountView, ledgerEntryView, reservationView }
export {
  parseUsageReviewActionBody,
  parseUsageReviewDetailQuery,
  parseUsageReviewQuery,
} from './usage-review-input.js'

const TASK_KIND = /^[a-z][a-z0-9_-]{0,63}$/u
const BUDGET_KEYS = [
  'userId',
  'model',
  'unit',
  'limitAmount',
  'limitAmountCny',
  'createOnly',
  'entitlementId',
]
const RULE_KEYS = ['entitlementId', 'taskKind', 'model', 'operation', 'terms']
const TERM_KEYS = [
  'unit',
  'estimateAmount',
  'estimateAmountCny',
  'multiplierNumerator',
  'multiplierDenominator',
]
const REVERSAL_KEYS = ['entitlementId', 'reservationId', 'amount', 'amountCny', 'reason', 'idempotencyKey']
const SUMMARY_KEYS = ['userId', 'model', 'unit', 'taskId', 'projectId', 'pageSize', 'cursor']
export type BudgetAccountInput = {
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly feeCurrency: 'CNY' | null
  readonly limitAmount: number
  readonly createOnly?: true
  readonly entitlementId?: string
}

export type PricingRuleInput = {
  readonly entitlementId?: string
  readonly taskKind: string
  readonly model: string
  readonly operation: string
  readonly terms: readonly PricingRuleTermInput[]
}

export type ReversalInput = {
  readonly entitlementId?: string
  readonly reservationId: string
  readonly amount: number
  readonly requireCny: boolean
  readonly reason: string
  readonly idempotencyKey: string
}

export type UsageSummaryQuery = {
  readonly pageSize?: number
  readonly cursor?: string
  readonly userId?: string
  readonly model?: string
  readonly unit?: UsageUnit
  readonly taskId?: string
  readonly projectId?: string
}

function unitOf(value: unknown): UsageUnit {
  if (typeof value !== 'string' || !(USAGE_UNITS as readonly string[]).includes(value)) {
    failure('INVALID_INPUT')
  }
  return value as UsageUnit
}

function taskKindOf(value: unknown): string {
  if (typeof value !== 'string' || !TASK_KIND.test(value)) failure('INVALID_INPUT')
  return value
}

function reasonOf(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) failure('INVALID_INPUT')
  return value
}

function amountOf(unit: UsageUnit, legacy: unknown, cny: unknown, min: number): number {
  if (unit !== FEE_UNIT) {
    if (cny !== undefined) failure('INVALID_INPUT')
    return integerOf(legacy, min)
  }
  try {
    const amount = legacyMicros(cny, legacy)
    if (amount !== null && amount >= min) return amount
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
  failure('INVALID_INPUT')
}

export function parseBudgetAccountBody(body: unknown): BudgetAccountInput {
  const fields = exactFields(body, BUDGET_KEYS, ['userId', 'model', 'unit'])
  if (fields.createOnly !== undefined && fields.createOnly !== true) failure('INVALID_INPUT')
  const unit = unitOf(fields.unit)
  return {
    ...(fields.createOnly === true ? { createOnly: true } : {}),
    ...(fields.entitlementId === undefined ? {} : { entitlementId: identifierOf(fields.entitlementId) }),
    userId: identifierOf(fields.userId),
    model: identifierOf(fields.model),
    unit,
    feeCurrency: fields.limitAmountCny === undefined ? null : 'CNY',
    limitAmount: amountOf(unit, fields.limitAmount, fields.limitAmountCny, unit === FEE_UNIT ? 1 : 0),
  }
}

function parseTerm(value: unknown): PricingRuleTermInput {
  const fields = exactFields(value, TERM_KEYS, ['unit', 'multiplierNumerator', 'multiplierDenominator'])
  const unit = unitOf(fields.unit)
  return {
    unit,
    feeCurrency: fields.estimateAmountCny === undefined ? null : 'CNY',
    estimateAmount: amountOf(unit, fields.estimateAmount, fields.estimateAmountCny, 0),
    multiplierNumerator: integerOf(fields.multiplierNumerator, 1),
    multiplierDenominator: integerOf(fields.multiplierDenominator, 1),
  }
}

function parseTerms(value: unknown): PricingRuleTermInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > USAGE_UNITS.length) {
    failure('INVALID_INPUT')
  }
  const terms = value.map(parseTerm)
  if (new Set(terms.map((term) => term.unit)).size !== terms.length) failure('INVALID_INPUT')
  return terms.sort((left, right) => left.unit.localeCompare(right.unit))
}

export function parsePricingRuleBody(body: unknown): PricingRuleInput {
  const fields = exactFields(body, RULE_KEYS, ['taskKind', 'model', 'terms'])
  const operation = fields.operation === undefined ? 'media.frame' : identifierOf(fields.operation)
  return {
    ...(fields.entitlementId === undefined ? {} : { entitlementId: identifierOf(fields.entitlementId) }),
    taskKind: taskKindOf(fields.taskKind),
    model: identifierOf(fields.model),
    operation,
    terms: parseTerms(fields.terms),
  }
}

export function parseReversalBody(body: unknown): ReversalInput {
  const fields = exactFields(body, REVERSAL_KEYS, ['reservationId', 'reason', 'idempotencyKey'])
  return {
    ...(fields.entitlementId === undefined ? {} : { entitlementId: identifierOf(fields.entitlementId) }),
    reservationId: identifierOf(fields.reservationId),
    amount: amountOf(FEE_UNIT, fields.amount, fields.amountCny, 1),
    requireCny: fields.amountCny !== undefined,
    reason: reasonOf(fields.reason),
    idempotencyKey: identifierOf(fields.idempotencyKey),
  }
}

function summaryPagination({ pageSize, cursor }: Record<string, unknown>) {
  if (pageSize === undefined && cursor === undefined) return {}
  if (typeof pageSize !== 'string' || !/^(?:[1-9]|1[0-9]|20)$/u.test(pageSize)) failure('INVALID_INPUT')
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,1024}$/u.test(cursor)))
    failure('INVALID_INPUT')
  return { pageSize: Number(pageSize), ...(cursor === undefined ? {} : { cursor }) }
}

export function parseUsageSummaryQuery(query: unknown): UsageSummaryQuery {
  const fields = exactFields(query ?? {}, SUMMARY_KEYS, [])
  return {
    ...summaryPagination(fields),
    ...(fields.userId === undefined ? {} : { userId: identifierOf(fields.userId) }),
    ...(fields.model === undefined ? {} : { model: identifierOf(fields.model) }),
    ...(fields.unit === undefined ? {} : { unit: unitOf(fields.unit) }),
    ...(fields.taskId === undefined ? {} : { taskId: identifierOf(fields.taskId) }),
    ...(fields.projectId === undefined ? {} : { projectId: identifierOf(fields.projectId) }),
  }
}

export function pricingRuleView(record: PricingRuleRecord): Record<string, unknown> {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    taskKind: record.taskKind,
    operation: record.operation,
    model: record.model,
    version: record.version,
    active: record.active,
    terms: record.terms.map((term) => ({
      id: term.id,
      unit: term.unit,
      estimateAmount: term.estimateAmount,
      ...termCny(term),
      multiplierNumerator: term.multiplierNumerator,
      multiplierDenominator: term.multiplierDenominator,
    })),
    createdAt: record.createdAt.toISOString(),
  }
}

export function budgetSummaryView(
  scope: { readonly workspaceId: string; readonly ownerNamespace: string; readonly workbench: string },
  filters: UsageSummaryQuery,
  summary: BudgetSummary,
): Record<string, unknown> {
  return {
    status: 'ok',
    scope,
    filters,
    ...(summary.page ?? {
      ...budgetTotals(summary.accounts),
      counts: {
        accounts: summary.accounts.length,
        reservations: summary.reservations.length,
        ledgerEntries: summary.ledgerEntries.length,
      },
    }),
    accounts: summary.accounts.map(accountView),
    reservations: summary.reservations.map(reservationView),
    ledgerEntries: summary.ledgerEntries.map(ledgerEntryView),
  }
}
