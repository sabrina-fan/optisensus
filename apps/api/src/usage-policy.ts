import { accountCny, entryCny, reservationCny, termCny, legacyMicros, FEE_UNIT } from './budget-cny.js'
import { isIdentifier } from './access-policy.js'
import {
  USAGE_UNITS,
  type BudgetAccountRecord,
  type BudgetReservationRecord,
  type LedgerEntryRecord,
  type PricingRuleRecord,
  type UsageUnit,
} from './budget-records.js'
import type { BudgetSummary, PricingRuleTermInput } from './usage-store.js'
import { failure, isRecord } from './task-service-shared.js'

const MAX = Number.MAX_SAFE_INTEGER
const TASK_KIND = /^[a-z][a-z0-9_-]{0,63}$/u
const BUDGET_KEYS = ['userId', 'model', 'unit', 'limitAmount', 'limitAmountCny', 'createOnly']
const RULE_KEYS = ['taskKind', 'model', 'operation', 'terms']
const TERM_KEYS = [
  'unit',
  'estimateAmount',
  'estimateAmountCny',
  'multiplierNumerator',
  'multiplierDenominator',
]
const REVERSAL_KEYS = ['reservationId', 'amount', 'amountCny', 'reason', 'idempotencyKey']
const SUMMARY_KEYS = ['userId', 'model', 'unit', 'taskId', 'projectId']

export type BudgetAccountInput = {
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly feeCurrency: 'CNY' | null
  readonly limitAmount: number
  readonly createOnly?: true
}

export type PricingRuleInput = {
  readonly taskKind: string
  readonly model: string
  readonly operation: string
  readonly terms: readonly PricingRuleTermInput[]
}

export type ReversalInput = {
  readonly reservationId: string
  readonly amount: number
  readonly requireCny: boolean
  readonly reason: string
  readonly idempotencyKey: string
}

export type UsageSummaryQuery = {
  readonly userId?: string
  readonly model?: string
  readonly unit?: UsageUnit
  readonly taskId?: string
  readonly projectId?: string
}

function exactFields(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[],
): Record<string, unknown> {
  if (!isRecord(value)) failure('INVALID_INPUT')
  const keys = Object.keys(value)
  if (keys.some((key) => !allowed.includes(key))) failure('INVALID_INPUT')
  if (required.some((key) => !Object.hasOwn(value, key))) failure('INVALID_INPUT')
  return value
}

function identifierOf(value: unknown): string {
  if (typeof value !== 'string' || !isIdentifier(value)) failure('INVALID_INPUT')
  return value
}

function unitOf(value: unknown): UsageUnit {
  if (typeof value !== 'string' || !(USAGE_UNITS as readonly string[]).includes(value)) {
    failure('INVALID_INPUT')
  }
  return value as UsageUnit
}

function integerOf(value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > MAX) {
    failure('INVALID_INPUT')
  }
  return value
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
    taskKind: taskKindOf(fields.taskKind),
    model: identifierOf(fields.model),
    operation,
    terms: parseTerms(fields.terms),
  }
}

export function parseReversalBody(body: unknown): ReversalInput {
  const fields = exactFields(body, REVERSAL_KEYS, ['reservationId', 'reason', 'idempotencyKey'])
  return {
    reservationId: identifierOf(fields.reservationId),
    amount: amountOf(FEE_UNIT, fields.amount, fields.amountCny, 1),
    requireCny: fields.amountCny !== undefined,
    reason: reasonOf(fields.reason),
    idempotencyKey: identifierOf(fields.idempotencyKey),
  }
}

export function parseUsageSummaryQuery(query: unknown): UsageSummaryQuery {
  const fields = exactFields(query ?? {}, SUMMARY_KEYS, [])
  return {
    ...(fields.userId === undefined ? {} : { userId: identifierOf(fields.userId) }),
    ...(fields.model === undefined ? {} : { model: identifierOf(fields.model) }),
    ...(fields.unit === undefined ? {} : { unit: unitOf(fields.unit) }),
    ...(fields.taskId === undefined ? {} : { taskId: identifierOf(fields.taskId) }),
    ...(fields.projectId === undefined ? {} : { projectId: identifierOf(fields.projectId) }),
  }
}

function iso(value: Date): string {
  return value.toISOString()
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString()
}

export function accountView(record: BudgetAccountRecord): Record<string, unknown> {
  const availableAmount =
    record.limitAmount - record.reservedAmount - (record.settledAmount - record.reversedAmount)
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    userId: record.userId,
    model: record.model,
    unit: record.unit,
    limitAmount: record.limitAmount,
    reservedAmount: record.reservedAmount,
    settledAmount: record.settledAmount,
    reversedAmount: record.reversedAmount,
    availableAmount,
    ...accountCny(record, availableAmount),
    version: record.version,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  }
}

export function reservationView(record: BudgetReservationRecord): Record<string, unknown> {
  return {
    id: record.id,
    accountId: record.accountId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    projectId: record.projectId,
    workbench: record.workbench,
    userId: record.userId,
    model: record.model,
    unit: record.unit,
    taskId: record.taskId,
    pricingRuleId: record.pricingRuleId,
    status: record.status,
    estimatedAmount: record.estimatedAmount,
    ...reservationCny(record),
    multiplierNumerator: record.multiplierNumerator,
    multiplierDenominator: record.multiplierDenominator,
    settledAmount: record.settledAmount,
    reversedAmount: record.reversedAmount,
    measuredQuantity: record.measuredQuantity,
    executionId: record.executionId,
    usageId: record.usageId,
    releaseReason: record.releaseReason,
    version: record.version,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
    settledAt: isoOrNull(record.settledAt),
    releasedAt: isoOrNull(record.releasedAt),
  }
}

export function ledgerEntryView(record: LedgerEntryRecord): Record<string, unknown> {
  return {
    id: record.id,
    accountId: record.accountId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    projectId: record.projectId,
    workbench: record.workbench,
    userId: record.userId,
    model: record.model,
    unit: record.unit,
    taskId: record.taskId,
    reservationId: record.reservationId,
    kind: record.kind,
    reservedDelta: record.reservedDelta,
    ...entryCny(record),
    settledDelta: record.settledDelta,
    reversedDelta: record.reversedDelta,
    idempotencyKey: record.idempotencyKey,
    reason: record.reason,
    createdAt: iso(record.createdAt),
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
    createdAt: iso(record.createdAt),
  }
}

function ledgerTotals(accounts: readonly BudgetAccountRecord[]): Record<string, number> {
  let limitAmount = 0
  let reservedAmount = 0
  let settledAmount = 0
  let reversedAmount = 0
  for (const account of accounts) {
    limitAmount += account.limitAmount
    reservedAmount += account.reservedAmount
    settledAmount += account.settledAmount
    reversedAmount += account.reversedAmount
  }
  return {
    limitAmount,
    reservedAmount,
    settledAmount,
    reversedAmount,
    availableAmount: limitAmount - reservedAmount - settledAmount + reversedAmount,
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
    totals: ledgerTotals(summary.accounts),
    counts: {
      accounts: summary.accounts.length,
      reservations: summary.reservations.length,
      ledgerEntries: summary.ledgerEntries.length,
    },
    accounts: summary.accounts.map(accountView),
    reservations: summary.reservations.map(reservationView),
    ledgerEntries: summary.ledgerEntries.map(ledgerEntryView),
  }
}
