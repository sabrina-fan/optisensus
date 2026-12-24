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
const BUDGET_KEYS = ['userId', 'model', 'unit', 'limitAmount']
const RULE_KEYS = ['taskKind', 'model', 'operation', 'terms']
const TERM_KEYS = ['unit', 'estimateAmount', 'multiplierNumerator', 'multiplierDenominator']
const REVERSAL_KEYS = ['reservationId', 'amount', 'reason', 'idempotencyKey']
const SUMMARY_KEYS = ['userId', 'model', 'unit', 'taskId', 'projectId']

export type BudgetAccountInput = {
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly limitAmount: number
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

export function parseBudgetAccountBody(body: unknown): BudgetAccountInput {
  const fields = exactFields(body, BUDGET_KEYS, BUDGET_KEYS)
  return {
    userId: identifierOf(fields.userId),
    model: identifierOf(fields.model),
    unit: unitOf(fields.unit),
    limitAmount: integerOf(fields.limitAmount, 0),
  }
}

function parseTerm(value: unknown): PricingRuleTermInput {
  const fields = exactFields(value, TERM_KEYS, TERM_KEYS)
  return {
    unit: unitOf(fields.unit),
    estimateAmount: integerOf(fields.estimateAmount, 0),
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
  const fields = exactFields(body, REVERSAL_KEYS, REVERSAL_KEYS)
  return {
    reservationId: identifierOf(fields.reservationId),
    amount: integerOf(fields.amount, 1),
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
    availableAmount:
      record.limitAmount - record.reservedAmount - record.settledAmount + record.reversedAmount,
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
