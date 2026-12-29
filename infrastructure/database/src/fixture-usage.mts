type Row = Record<string, unknown>

type UsageSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

type AccountSpec = {
  readonly unit: string
  readonly limit: bigint
  readonly settled: bigint
  readonly reversed: bigint
  readonly version: number
}

type ReservationSpec = {
  readonly unit: string
  readonly estimated: bigint
  readonly settled: bigint
  readonly reversed: bigint
  readonly version: number
}

type LedgerSpec = {
  readonly suffix: string
  readonly unit: string
  readonly kind: 'reserve' | 'settle' | 'reversal'
  readonly reservedDelta: bigint
  readonly settledDelta: bigint
  readonly reversedDelta: bigint
  readonly key: string
  readonly reason?: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const MODEL = 'frame-model-v1'
const TASK_ID_SUFFIX = 'ic-node'
const FEE_UNIT = 'provider_fee_micros'
const DURATION_UNIT = 'compute_ms'

function suffixForUnit(unit: string): string {
  return unit === FEE_UNIT ? 'fee' : 'duration'
}

function usageBase(seed: UsageSeed): Row {
  const ownerNamespace = seed.ownerNamespace('ic')
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'ic',
    userId: `user-${seed.label}`,
    model: MODEL,
  }
}

function accountRow(seed: UsageSeed, spec: AccountSpec): Row {
  const suffix = suffixForUnit(spec.unit)
  return {
    id: `budget-account-${seed.label}-ic-${suffix}`,
    ...usageBase(seed),
    unit: spec.unit,
    feeCurrency: spec.unit === FEE_UNIT ? 'CNY' : null,
    limitAmount: spec.limit,
    reservedAmount: 0n,
    settledAmount: spec.settled,
    reversedAmount: spec.reversed,
    version: spec.version,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function termRow(seed: UsageSeed, ruleId: string, unit: string, estimate: bigint): Row {
  const suffix = suffixForUnit(unit)
  return {
    id: `pricing-term-${seed.label}-ic-${suffix}`,
    ruleId,
    unit,
    feeCurrency: unit === FEE_UNIT ? 'CNY' : null,
    estimateAmount: estimate,
    multiplierNumerator: 1n,
    multiplierDenominator: 1n,
    createdAt: CREATED_AT,
  }
}

function reservationRow(seed: UsageSeed, ruleId: string, spec: ReservationSpec): Row {
  const suffix = suffixForUnit(spec.unit)
  return {
    id: `budget-reservation-${seed.label}-ic-${suffix}`,
    accountId: `budget-account-${seed.label}-ic-${suffix}`,
    ...usageBase(seed),
    projectId: `project-${seed.label}-ic`,
    unit: spec.unit,
    feeCurrency: spec.unit === FEE_UNIT ? 'CNY' : null,
    taskId: `task-${seed.label}-${TASK_ID_SUFFIX}`,
    jmTaskId: null,
    metadata: null,
    pricingRuleId: ruleId,
    status: 'settled',
    estimatedAmount: spec.estimated,
    multiplierNumerator: 1n,
    multiplierDenominator: 1n,
    settledAmount: spec.settled,
    reversedAmount: spec.reversed,
    measuredQuantity: spec.settled,
    executionId: null,
    usageId: null,
    releaseReason: null,
    version: spec.version,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    settledAt: UPDATED_AT,
    releasedAt: null,
    reviewId: null,
    reviewStatus: null,
    reviewReason: null,
    reviewVersion: 0,
    reviewOpenedAt: null,
    reviewUpdatedAt: null,
    reviewClosedAt: null,
  }
}

function ledgerRow(seed: UsageSeed, spec: LedgerSpec): Row {
  const suffix = suffixForUnit(spec.unit)
  return {
    id: `ledger-${seed.label}-ic-${spec.suffix}`,
    accountId: `budget-account-${seed.label}-ic-${suffix}`,
    ...usageBase(seed),
    projectId: `project-${seed.label}-ic`,
    unit: spec.unit,
    feeCurrency: spec.unit === FEE_UNIT ? 'CNY' : null,
    taskId: `task-${seed.label}-${TASK_ID_SUFFIX}`,
    reservationId: `budget-reservation-${seed.label}-ic-${suffix}`,
    kind: spec.kind,
    jmVideoOrder: null,
    reservedDelta: spec.reservedDelta,
    settledDelta: spec.settledDelta,
    reversedDelta: spec.reversedDelta,
    idempotencyKey: spec.key,
    reason: spec.reason ?? null,
    createdAt: UPDATED_AT,
    reviewActionId: null,
    reviewActionKey: null,
    reviewAction: null,
  }
}

function usageLedgerRows(seed: UsageSeed): Row[] {
  const feeReservation = `budget-reservation-${seed.label}-ic-fee`
  const durationReservation = `budget-reservation-${seed.label}-ic-duration`
  return [
    ledgerRow(seed, {
      suffix: 'reserve-fee',
      unit: FEE_UNIT,
      kind: 'reserve',
      reservedDelta: 300n,
      settledDelta: 0n,
      reversedDelta: 0n,
      key: `reserve:${feeReservation}`,
    }),
    ledgerRow(seed, {
      suffix: 'settle-fee',
      unit: FEE_UNIT,
      kind: 'settle',
      reservedDelta: -300n,
      settledDelta: 360n,
      reversedDelta: 0n,
      key: `settle:${feeReservation}`,
    }),
    ledgerRow(seed, {
      suffix: 'reserve-duration',
      unit: DURATION_UNIT,
      kind: 'reserve',
      reservedDelta: 1000n,
      settledDelta: 0n,
      reversedDelta: 0n,
      key: `reserve:${durationReservation}`,
    }),
    ledgerRow(seed, {
      suffix: 'settle-duration',
      unit: DURATION_UNIT,
      kind: 'settle',
      reservedDelta: -1000n,
      settledDelta: 1200n,
      reversedDelta: 0n,
      key: `settle:${durationReservation}`,
    }),
    ledgerRow(seed, {
      suffix: 'reversal-duration',
      unit: DURATION_UNIT,
      kind: 'reversal',
      reservedDelta: 0n,
      settledDelta: 0n,
      reversedDelta: 200n,
      key: `reversal:fixture-${seed.label}-duration`,
      reason: 'synthetic_adjustment',
    }),
  ]
}

function usagePricingRule(seed: UsageSeed, ruleId: string): Row {
  const { userId: _userId, ...ruleBase } = usageBase(seed)
  return {
    id: ruleId,
    ...ruleBase,
    taskKind: 'node_frame',
    operation: 'media.frame',
    version: 1,
    active: true,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function usageFixtureRows(seed: UsageSeed): {
  budgetAccounts: Row[]
  pricingRules: Row[]
  pricingRuleTerms: Row[]
  budgetReservations: Row[]
  ledgerEntries: Row[]
} {
  const ruleId = `pricing-rule-${seed.label}-ic-media-frame-v1`
  return {
    budgetAccounts: [
      accountRow(seed, { unit: FEE_UNIT, limit: 1000n, settled: 360n, reversed: 0n, version: 3 }),
      accountRow(seed, { unit: DURATION_UNIT, limit: 2000n, settled: 1200n, reversed: 200n, version: 4 }),
    ],
    pricingRules: [usagePricingRule(seed, ruleId)],
    pricingRuleTerms: [termRow(seed, ruleId, FEE_UNIT, 300n), termRow(seed, ruleId, DURATION_UNIT, 1000n)],
    budgetReservations: [
      reservationRow(seed, ruleId, {
        unit: FEE_UNIT,
        estimated: 300n,
        settled: 360n,
        reversed: 0n,
        version: 3,
      }),
      reservationRow(seed, ruleId, {
        unit: DURATION_UNIT,
        estimated: 1000n,
        settled: 1200n,
        reversed: 200n,
        version: 4,
      }),
    ],
    ledgerEntries: usageLedgerRows(seed),
  }
}

export function usageBatchRows(rows: {
  budgetAccounts: Row[]
  pricingRules: Row[]
  pricingRuleTerms: Row[]
  budgetReservations: Row[]
  ledgerEntries: Row[]
}): Record<string, Row[]> {
  return {
    'business.budget_accounts': rows.budgetAccounts,
    'business.pricing_rules': rows.pricingRules,
    'business.pricing_rule_terms': rows.pricingRuleTerms,
    'business.budget_reservations': rows.budgetReservations,
    'business.ledger_entries': rows.ledgerEntries,
  }
}
