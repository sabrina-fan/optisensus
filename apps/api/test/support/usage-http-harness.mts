import { openingIdFor } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { TaskHarness, TaskScenario } from './tasks-http-harness.mts'

export type AccountView = {
  id: string
  userId: string
  model: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
}

export type ReservationView = {
  id: string
  accountId: string
  taskId: string
  userId: string
  model: string
  unit: string
  status: string
  estimatedAmount: number
  multiplierNumerator: number
  multiplierDenominator: number
  settledAmount: number
  reversedAmount: number
  measuredQuantity: number | null
  executionId: string | null
  usageId: string | null
  releaseReason: string | null
}

export type LedgerView = {
  id: string
  taskId: string
  reservationId: string | null
  kind: string
  unit: string
  reservedDelta: number
  settledDelta: number
  reversedDelta: number
  idempotencyKey: string
  reason: string | null
}

export type SummaryView = {
  status: string
  totals: {
    limitAmount: number
    reservedAmount: number
    settledAmount: number
    reversedAmount: number
    availableAmount: number
  }
  counts: { accounts: number; reservations: number; ledgerEntries: number }
  accounts: AccountView[]
  reservations: ReservationView[]
  ledgerEntries: LedgerView[]
}

type PutBudgetInput = {
  limitAmountCny?: { currency: 'CNY'; amount: string }
  userId: string
  model: string
  unit: string
  limitAmount: number
}

type ConfigureInput = {
  readonly cny?: { limit: string; estimate: string }
  readonly model: string
  readonly taskKind: string
  readonly limits: { readonly fee: number; readonly duration: number }
  readonly terms: {
    readonly feeEstimate: number
    readonly durationEstimate: number
    readonly durationNumerator?: number
    readonly durationDenominator?: number
  }
}

export type UsageClient = {
  putBudget(sc: TaskScenario, input: PutBudgetInput): Promise<AccountView>
  summary(sc: TaskScenario, query?: string): Promise<SummaryView>
  configure(sc: TaskScenario, input: ConfigureInput): Promise<void>
}

export function bodyOf(response: ApiResponse, status: number): Record<string, unknown> {
  assert.equal(response.status, status, `响应异常: ${response.text}`)
  return response.body as Record<string, unknown>
}

export function accountOf(view: SummaryView, unit: string): AccountView {
  const account = view.accounts.find((entry) => entry.unit === unit)
  assert.ok(account, `缺少 ${unit} 预算账户`)
  return account
}

export function reservationOf(view: SummaryView, unit: string): ReservationView {
  const reservation = view.reservations.find((entry) => entry.unit === unit)
  assert.ok(reservation, `缺少 ${unit} 预算预留`)
  return reservation
}

async function putBudget(h: TaskHarness, sc: TaskScenario, input: PutBudgetInput): Promise<AccountView> {
  const response = await h.usage(sc, 'PUT', '/budgets', {
    ...input,
    entitlementId: openingIdFor(sc.group.namespace),
  })
  return bodyOf(response, 200).account as AccountView
}

async function createRule(
  h: TaskHarness,
  sc: TaskScenario,
  taskKind: string,
  model: string,
  terms: readonly Record<string, unknown>[],
): Promise<Record<string, unknown>> {
  const response = await h.usage(sc, 'POST', '/pricing-rules', {
    entitlementId: openingIdFor(sc.group.namespace),
    taskKind,
    model,
    terms,
  })
  return bodyOf(response, 201).rule as Record<string, unknown>
}

async function summary(h: TaskHarness, sc: TaskScenario, query = ''): Promise<SummaryView> {
  const response = await h.usage(sc, 'GET', `/summary${query}`)
  return bodyOf(response, 200) as unknown as SummaryView
}

async function configure(h: TaskHarness, sc: TaskScenario, input: ConfigureInput): Promise<void> {
  const userId = sc.group.account.userId
  await putBudget(h, sc, {
    userId,
    model: input.model,
    unit: 'provider_fee_micros',
    limitAmount: input.limits.fee,
    ...(input.cny && { limitAmountCny: { currency: 'CNY' as const, amount: input.cny.limit } }),
  })
  await putBudget(h, sc, {
    userId,
    model: input.model,
    unit: 'compute_ms',
    limitAmount: input.limits.duration,
  })
  await createRule(h, sc, input.taskKind, input.model, [
    {
      unit: 'provider_fee_micros',
      estimateAmount: input.terms.feeEstimate,
      ...(input.cny && { estimateAmountCny: { currency: 'CNY', amount: input.cny.estimate } }),
      multiplierNumerator: 1,
      multiplierDenominator: 1,
    },
    {
      unit: 'compute_ms',
      estimateAmount: input.terms.durationEstimate,
      multiplierNumerator: input.terms.durationNumerator ?? 1,
      multiplierDenominator: input.terms.durationDenominator ?? 1,
    },
  ])
}

export function usageClient(h: TaskHarness): UsageClient {
  return {
    putBudget: (sc, input) => putBudget(h, sc, input),
    summary: (sc, query) => summary(h, sc, query),
    configure: (sc, input) => configure(h, sc, input),
  }
}
