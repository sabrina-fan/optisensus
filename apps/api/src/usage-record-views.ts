import { accountCny, entryCny, reservationCny } from './budget-cny.js'
import type { BudgetAccountRecord, BudgetReservationRecord, LedgerEntryRecord } from './budget-records.js'

function iso(value: Date): string {
  return value.toISOString()
}

function isoOrNull(value: Date | null | undefined): string | null {
  return value == null ? null : value.toISOString()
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
    ...(record.metadata?.meterOnly === true && {
      meterOnly: true,
      operation: record.metadata.operation,
      profileKey: record.metadata.modelProfileKey,
      invocationId: record.metadata.modelInvocationId,
      ...(record.status !== 'settled' && { settledAmountCny: null }),
      estimatedAmountCny: null,
      modelPriceVersion: record.metadata.modelPriceVersion,
      modelReceipt: record.metadata.modelReceipt,
      usage: record.metadata.usage,
      cost: record.metadata.cost,
      lastConfirmedCost: record.metadata.lastConfirmedCost,
    }),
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
    ...(record.reviewId == null
      ? {}
      : {
          reviewId: record.reviewId,
          reviewStatus: record.reviewStatus ?? null,
          reviewReason: record.reviewReason ?? null,
          reviewVersion: record.reviewVersion ?? 0,
          reviewOpenedAt: isoOrNull(record.reviewOpenedAt),
          reviewUpdatedAt: isoOrNull(record.reviewUpdatedAt),
          reviewClosedAt: isoOrNull(record.reviewClosedAt),
        }),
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
    ...(record.reviewActionId === null
      ? {}
      : {
          reviewActionId: record.reviewActionId,
          reviewActionKey: record.reviewActionKey,
        }),
  }
}

// 保留协作核账需要的每笔增减。人工处置的文本也可能复制到释放原因和金额流水。
export function memberLedger(
  reservations: readonly BudgetReservationRecord[],
  entries: readonly LedgerEntryRecord[],
) {
  const manualReleases = new Set(
    entries
      .filter((entry) => entry.kind === 'release' && entry.reviewActionId != null)
      .map((entry) => entry.reservationId),
  )
  return {
    reservations: reservations.map((row) =>
      manualReleases.has(row.id) ? { ...row, releaseReason: null } : row,
    ),
    ledgerEntries: entries.map((entry) =>
      entry.reviewActionId == null
        ? entry
        : {
            ...entry,
            reason: null,
            reviewActionId: null,
            reviewActionKey: null,
            reviewAction: null,
          },
    ),
  }
}
