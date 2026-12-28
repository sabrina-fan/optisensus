import { jmLedgerTaskKey } from './jm/budget-estimate.ts'
import { JmError } from './jm/errors.ts'
import { currentRoundRequests, type RoundBudgetSource } from './jm/budget-rounds.js'
import type { BusinessModels } from '@optisensus/database'
import type { BudgetReservationRecord, LedgerEntryRecord } from './budget-records.ts'
import { taskCommittedAmount } from './jm/budget-estimate.ts'
import { toLedgerEntry, toReservation } from './budget-records.ts'
import type { JmBudgetRequestMetadata, JmBudgetRequestRecord, JmTaskRecord } from './jm/types.ts'

function metadataOf(record: JmBudgetRequestRecord | JmBudgetRequestMetadata): JmBudgetRequestMetadata {
  return {
    ...(Number.isSafeInteger(record.roundNumber) && (record.roundNumber ?? 0) > 0
      ? { roundNumber: record.roundNumber }
      : {}),
    ...priceMetadata(record),
    idempotencyKey: record.idempotencyKey,
    requestDigest: record.requestDigest,
    ledgerTaskKey: record.ledgerTaskKey,
    reservationId: record.reservationId,
    segmentIndex: record.segmentIndex,
    durationSec: record.durationSec,
    resolution: record.resolution,
    aspectRatio: record.aspectRatio,
    mode: record.mode,
    quoteSignature: record.quoteSignature,
    pricingRuleId: record.pricingRuleId,
    pricingRuleVersion: record.pricingRuleVersion,
    ratePerSecond: record.ratePerSecond,
    modelProfileKey: record.modelProfileKey,
    modelConfigVersion: record.modelConfigVersion,
    modelId: record.modelId,
    unit: record.unit,
    providerRequestId:
      'providerRequestId' in record && typeof record.providerRequestId === 'string'
        ? record.providerRequestId
        : null,
    createdAt: record.createdAt,
  }
}

function releaseStatus(
  reservation: BudgetReservationRecord,
  entries: readonly LedgerEntryRecord[],
  stored: Partial<JmBudgetRequestRecord>,
): JmBudgetRequestRecord['status'] {
  const release = entries.find((entry) => entry.kind === 'release')
  const matched = /^release:[^:]+:(released|cancelled)$/u.exec(release?.idempotencyKey ?? '')
  if (matched?.[1] === 'cancelled') return 'cancelled'
  if (matched?.[1] === 'released') return 'released'
  if (stored.status === 'cancelled' || stored.status === 'released') return stored.status
  return 'released'
}

function latestReview(entries: readonly LedgerEntryRecord[]): LedgerEntryRecord | null {
  const reviews = entries
    .filter((entry) => entry.kind === 'review')
    .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
  return reviews.at(-1) ?? null
}

function prefer<T>(primary: T | null | undefined, fallback: T | null | undefined): T | null {
  return primary ?? fallback ?? null
}

function fallbackAmounts(stored: Partial<JmBudgetRequestRecord>) {
  return {
    estimatedAmount: stored.estimatedAmount ?? 0,
    reservedAmount: stored.reservedAmount ?? 0,
    settledAmount: stored.settledAmount ?? 0,
    reversedAmount: stored.reversedAmount ?? 0,
    measuredQuantity: stored.measuredQuantity ?? null,
  }
}

function fallbackRecord(
  meta: JmBudgetRequestMetadata,
  stored: Partial<JmBudgetRequestRecord>,
): JmBudgetRequestRecord {
  return {
    ...meta,
    providerRequestId: prefer(meta.providerRequestId, stored.providerRequestId),
    status: stored.status ?? 'reserved',
    ...fallbackAmounts(stored),
    executionId: stored.executionId ?? null,
    usageId: stored.usageId ?? null,
    reviewReason: stored.reviewReason ?? null,
    releaseReason: stored.releaseReason ?? null,
    updatedAt: stored.updatedAt ?? meta.createdAt,
    settledAt: stored.settledAt ?? null,
    releasedAt: stored.releasedAt ?? null,
  }
}

function reservationEntries(
  reservation: BudgetReservationRecord,
  entries: readonly LedgerEntryRecord[],
  meta: JmBudgetRequestMetadata,
): LedgerEntryRecord[] {
  return entries.filter(
    (entry) =>
      entry.accountId === reservation.accountId &&
      entry.taskId === meta.ledgerTaskKey &&
      entry.unit === meta.unit &&
      (entry.reservationId === reservation.id || entry.reservationId === null),
  )
}

function reservationStatus(
  reservation: BudgetReservationRecord,
  own: readonly LedgerEntryRecord[],
  stored: Partial<JmBudgetRequestRecord>,
): { readonly status: JmBudgetRequestRecord['status']; readonly review: LedgerEntryRecord | null } {
  const review = latestReview(own)
  if (reservation.status === 'reserved') {
    return { status: review === null ? 'reserved' : 'review_required', review }
  }
  if (reservation.status === 'settled') return { status: 'settled', review }
  return { status: releaseStatus(reservation, own, stored), review }
}

function reservationUpdatedAt(
  reservation: BudgetReservationRecord,
  review: LedgerEntryRecord | null,
  stored: Partial<JmBudgetRequestRecord>,
): string {
  const updatedAt = reservation.updatedAt.getTime()
  const reviewedAt = review?.createdAt.getTime() ?? 0
  const latest = new Date(Math.max(updatedAt, reviewedAt)).toISOString()
  if (stored.updatedAt !== undefined && stored.updatedAt > latest) return stored.updatedAt
  return latest
}

function reservationReviewReason(
  status: JmBudgetRequestRecord['status'],
  review: LedgerEntryRecord | null,
): string | null {
  return status === 'review_required' && review !== null ? review.reason : null
}

function deriveRecord(
  meta: JmBudgetRequestMetadata,
  reservation: BudgetReservationRecord,
  entries: readonly LedgerEntryRecord[],
  stored: Partial<JmBudgetRequestRecord>,
): JmBudgetRequestRecord {
  const own = reservationEntries(reservation, entries, meta)
  const { status, review } = reservationStatus(reservation, own, stored)
  const reservedAmount = reservation.status === 'reserved' ? reservation.estimatedAmount : 0
  return {
    ...meta,
    feeCurrency: reservation.feeCurrency ?? null,
    status,
    providerRequestId: prefer(meta.providerRequestId, stored.providerRequestId),
    estimatedAmount: reservation.estimatedAmount,
    reservedAmount,
    settledAmount: reservation.settledAmount,
    reversedAmount: reservation.reversedAmount,
    measuredQuantity: reservation.measuredQuantity,
    executionId: prefer(reservation.executionId, stored.executionId),
    usageId: prefer(reservation.usageId, stored.usageId),
    reviewReason: reservationReviewReason(status, review),
    releaseReason: prefer(reservation.releaseReason, stored.releaseReason),
    updatedAt: reservationUpdatedAt(reservation, review, stored),
    settledAt: reservation.settledAt?.toISOString() ?? null,
    releasedAt: reservation.releasedAt?.toISOString() ?? null,
  }
}

function hasRequestFields(value: Record<string, unknown>): boolean {
  const strings = [
    'idempotencyKey',
    'requestDigest',
    'ledgerTaskKey',
    'reservationId',
    'quoteSignature',
    'pricingRuleId',
    'modelProfileKey',
    'modelId',
    'createdAt',
  ]
  const integers = [
    'segmentIndex',
    'durationSec',
    'pricingRuleVersion',
    'ratePerSecond',
    'modelConfigVersion',
  ]
  return (
    strings.every((key) => typeof value[key] === 'string') &&
    integers.every((key) => Number.isSafeInteger(value[key]))
  )
}

function validProviderRequestId(id: unknown): boolean {
  return id === undefined || id === null || typeof id === 'string'
}

function isRequestMetadata(value: Record<string, unknown> | null): value is JmBudgetRequestMetadata {
  return (
    value !== null &&
    hasRequestFields(value) &&
    typeof value.resolution === 'string' &&
    ['480p', '720p', '1080p'].includes(value.resolution) &&
    value.aspectRatio === '9:16' &&
    (value.mode === 'standard' || value.mode === 'draft') &&
    value.unit === 'provider_fee_micros' &&
    validProviderRequestId(value.providerRequestId)
  )
}

function legacyStoredByKey(
  legacy: readonly JmBudgetRequestRecord[],
): Map<string, Partial<JmBudgetRequestRecord>> {
  const map = new Map<string, Partial<JmBudgetRequestRecord>>()
  for (const entry of legacy) {
    if (typeof entry.ledgerTaskKey === 'string') map.set(entry.ledgerTaskKey, entry)
  }
  return map
}

type TaskReservation = {
  readonly reservation?: BudgetReservationRecord
  readonly meta: JmBudgetRequestMetadata
}

function legacyMetadataMap(legacy: readonly JmBudgetRequestRecord[]): Map<string, JmBudgetRequestMetadata> {
  const map = new Map<string, JmBudgetRequestMetadata>()
  for (const entry of legacy) {
    if (typeof entry.ledgerTaskKey === 'string') map.set(entry.ledgerTaskKey, metadataOf(entry))
  }
  return map
}

function reservationBelongsToTask(
  reservation: BudgetReservationRecord,
  task: JmTaskRecord,
  legacyKeys: ReadonlySet<string>,
): boolean {
  if (
    reservation.workspaceId !== task.workspaceId ||
    reservation.ownerNamespace !== task.ownerNamespace ||
    reservation.workbench !== task.workbench ||
    reservation.projectId !== task.projectId ||
    reservation.unit !== 'provider_fee_micros'
  )
    return false
  if (reservation.jmTaskId === task.id) return true
  return reservation.jmTaskId === null && legacyKeys.has(reservation.taskId)
}

function reservationMetadata(
  reservation: BudgetReservationRecord,
  legacyMeta: ReadonlyMap<string, JmBudgetRequestMetadata>,
): JmBudgetRequestMetadata | null {
  const meta = reservation.metadata
  if (
    isRequestMetadata(meta) &&
    meta.reservationId === reservation.id &&
    meta.ledgerTaskKey === reservation.taskId
  ) {
    return metadataOf(meta)
  }
  return legacyMeta.get(reservation.taskId) ?? null
}

function reservationMetadataOf(
  reservations: readonly BudgetReservationRecord[],
  task: JmTaskRecord,
  legacy: readonly JmBudgetRequestRecord[],
): TaskReservation[] {
  const legacyMeta = legacyMetadataMap(legacy)
  const legacyKeys = new Set(legacyMeta.keys())
  const matched = new Set<string>()
  const output: TaskReservation[] = []
  for (const reservation of reservations) {
    if (!reservationBelongsToTask(reservation, task, legacyKeys)) continue
    matched.add(reservation.taskId)
    const meta = reservationMetadata(reservation, legacyMeta)
    if (meta === null) {
      throw new JmError('JM_STATE_INCONSISTENT', '预算原单缺少可核对的请求信息，请先核对账本')
    }
    output.push({ reservation, meta })
  }
  for (const entry of legacy) {
    if (!matched.has(entry.ledgerTaskKey)) output.push({ meta: metadataOf(entry) })
  }
  return output
}

async function deriveTaskBudget(
  task: JmTaskRecord,
  reservations: readonly BudgetReservationRecord[],
  entries: readonly LedgerEntryRecord[],
  rounds: RoundBudgetSource,
): Promise<JmTaskRecord> {
  const legacy = task.budgetRequests
  const legacyStored = legacyStoredByKey(legacy)
  const requestMeta = reservationMetadataOf(reservations, task, legacy)
  const all = requestMeta.map(({ reservation, meta }) => {
    const stored = legacyStored.get(meta.ledgerTaskKey) ?? {}
    if (reservation === undefined) return fallbackRecord(meta, stored)
    return deriveRecord(meta, reservation, entries, stored)
  })
  const requests = await currentRoundRequests(task, all, rounds)
  // 旧任务可能自带未关联账本的实耗。二次投影时只替换原单覆盖的部分。
  const carried = Math.max(0, task.spent - taskCommittedAmount(legacy))
  const spent = carried + taskCommittedAmount(requests)
  return { ...task, budgetRequests: requests, spent }
}

function keysOf(tasks: readonly JmTaskRecord[]): string[] {
  const keys = new Set<string>()
  for (const task of tasks) {
    for (const record of task.generationState?.records ?? [])
      keys.add(jmLedgerTaskKey(task.id, record.budgetRequestKey))
    for (const request of task.budgetRequests) {
      if (typeof request.ledgerTaskKey === 'string' && request.ledgerTaskKey.length > 0) {
        keys.add(request.ledgerTaskKey)
      }
    }
  }
  return [...keys]
}

async function loadBudgetRows(
  client: BusinessModels,
  tasks: readonly JmTaskRecord[],
): Promise<{ reservations: BudgetReservationRecord[]; entries: LedgerEntryRecord[] }> {
  const taskIds = tasks.map((task) => task.id)
  const legacyKeys = keysOf(tasks)
  const byTask = await client.budgetReservation.findMany({
    where: { jmTaskId: { in: taskIds } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const byLegacy =
    legacyKeys.length === 0
      ? []
      : await client.budgetReservation.findMany({
          where: { taskId: { in: legacyKeys } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
  const reservations = new Map<string, BudgetReservationRecord>()
  for (const row of [...byTask, ...byLegacy]) {
    const record = toReservation(row)
    reservations.set(record.id, record)
  }
  const reservationList = [...reservations.values()].sort(
    (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
  )
  const keys = new Set(legacyKeys)
  for (const reservation of reservationList) keys.add(reservation.taskId)
  const raw =
    keys.size === 0
      ? []
      : await client.ledgerEntry.findMany({
          where: { taskId: { in: [...keys] } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
  for (const task of tasks) readUnheld(task, raw)
  return { reservations: reservationList, entries: raw.map(toLedgerEntry) }
}

export async function hydrateTasks(
  client: BusinessModels,
  tasks: readonly JmTaskRecord[],
  rounds: RoundBudgetSource,
): Promise<void> {
  if (tasks.length === 0) return
  const { reservations, entries } = await loadBudgetRows(client, tasks)
  for (const task of tasks) {
    Object.assign(task, await deriveTaskBudget(task, reservations, entries, rounds))
  }
}

function readUnheld(task: JmTaskRecord, entries: readonly Record<string, unknown>[]) {
  if (task.feeCurrency !== 'CNY') return
  const keys = new Set(task.generationState?.records.map((r) => jmLedgerTaskKey(task.id, r.budgetRequestKey)))
  const orders = new Map(task.budgetRequests.map((r) => [r.ledgerTaskKey, r]))
  for (const row of entries) {
    if (!matchesScope(task, row)) continue
    const order = row.jmVideoOrder as JmBudgetRequestRecord
    if (
      !keys.has(order.ledgerTaskKey) ||
      row.taskId !== order.ledgerTaskKey ||
      order.unheldAccountId !== row.accountId
    )
      continue
    if (newer(order, orders.get(order.ledgerTaskKey))) orders.set(order.ledgerTaskKey, order)
  }
  task.budgetRequests = [...orders.values()]
}

function priceMetadata(record: JmBudgetRequestMetadata) {
  return {
    ...(record.feeCurrency && { feeCurrency: record.feeCurrency }),
    ...(record.journalRevision && { journalRevision: record.journalRevision }),
    ...(record.unheldAccountId && { unheldAccountId: record.unheldAccountId }),
    ...(record.priceSource && { priceSource: record.priceSource }),
    ...(record.expectedPriceVersion && { expectedPriceVersion: record.expectedPriceVersion }),
    ...(record.cost && { cost: record.cost }),
  }
}

function matchesScope(task: JmTaskRecord, row: Record<string, unknown>) {
  return !(
    !row.jmVideoOrder ||
    row.projectId !== task.projectId ||
    row.ownerNamespace !== task.ownerNamespace ||
    row.workspaceId !== task.workspaceId ||
    row.workbench !== task.workbench
  )
}
function newer(next: JmBudgetRequestRecord, prior?: JmBudgetRequestRecord) {
  return (next.journalRevision ?? 0) > (prior?.journalRevision ?? 0)
}
