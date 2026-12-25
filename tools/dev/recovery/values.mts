import { isRecord, type JsonRecord } from '../integration/safety.mts'
import type { BusinessResponse } from './business.mts'
import { businessErrorCode, bodyRecord, expectStatus } from './business.mts'
import type { DrillState } from './state.mts'
import { check } from './state.mts'
import { assertRecord } from './provider.mts'

export function recordOf(value: unknown): JsonRecord | undefined {
  return isRecord(value) ? value : undefined
}

export function recordsOf(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter((item): item is JsonRecord => isRecord(item)) : []
}

export function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function errorCodeOfJob(job: JsonRecord): string | undefined {
  return stringOf(recordOf(job.error)?.code)
}

export function eventTypesOf(events: readonly JsonRecord[]): string[] {
  return events.map((event) => stringOf(event.type)).filter((type): type is string => type !== undefined)
}

export function assertEventTypes(
  state: DrillState,
  name: string,
  events: readonly JsonRecord[],
  expected: readonly string[],
): void {
  const types = eventTypesOf(events)
  const missing = expected.filter((type) => !types.includes(type))
  check(
    state,
    name,
    missing.length === 0,
    `missing=${missing.join(',') || '无'} types=${[...new Set(types)].join(',')}`,
  )
}

export function jobOfResponse(
  response: BusinessResponse,
  label: string,
  expected: readonly number[],
): JsonRecord {
  expectStatus(response, expected, label)
  const body = bodyRecord(response, label)
  return assertRecord(body.job, `${label} job`)
}

export function draftOfResponse(
  response: BusinessResponse,
  label: string,
  expected: readonly number[],
): JsonRecord {
  expectStatus(response, expected, label)
  const body = bodyRecord(response, label)
  return assertRecord(body.draft, `${label} draft`)
}

export function errorCodeOfBusiness(response: BusinessResponse): string | undefined {
  return businessErrorCode(response)
}

export function requireProxy(state: DrillState) {
  const proxy = state.env.running?.proxy
  if (proxy === undefined) throw new Error('故障代理未运行')
  return proxy
}

export type UsageSnapshot = {
  readonly counts: unknown
  readonly reservations: readonly {
    readonly unit: string
    readonly status: string
    readonly estimatedAmount: number
    readonly settledAmount: number
    readonly measuredQuantity: number | null
    readonly releaseReason: string | null
  }[]
  readonly ledgerKinds: Record<string, number>
  readonly settledByUnit: Record<string, number>
  readonly releaseLedgerByUnit: Record<string, number>
  readonly ledgerCount: number
}

function reservationOf(entry: JsonRecord) {
  return {
    unit: String(entry.unit),
    status: String(entry.status),
    estimatedAmount: Number(entry.estimatedAmount ?? 0),
    settledAmount: Number(entry.settledAmount ?? 0),
    measuredQuantity: entry.measuredQuantity == null ? null : Number(entry.measuredQuantity),
    releaseReason: typeof entry.releaseReason === 'string' ? entry.releaseReason : null,
  }
}

function ledgerSummary(entries: readonly JsonRecord[]) {
  const ledgerKinds: Record<string, number> = {}
  const settledByUnit: Record<string, number> = {}
  const releaseLedgerByUnit: Record<string, number> = {}
  for (const entry of entries) {
    const kind = String(entry.kind)
    const unit = String(entry.unit)
    ledgerKinds[kind] = (ledgerKinds[kind] ?? 0) + 1
    if (kind === 'settle') {
      settledByUnit[unit] = (settledByUnit[unit] ?? 0) + Number(entry.settledDelta ?? 0)
    }
    if (kind === 'release') {
      releaseLedgerByUnit[unit] =
        (releaseLedgerByUnit[unit] ?? 0) + Math.abs(Number(entry.reservedDelta ?? 0))
    }
  }
  return { ledgerKinds, settledByUnit, releaseLedgerByUnit }
}

export function usageSnapshotOf(summary: JsonRecord): UsageSnapshot {
  const ledgerEntries = recordsOf(summary.ledgerEntries)
  return {
    counts: summary.counts ?? null,
    reservations: recordsOf(summary.reservations).map(reservationOf),
    ...ledgerSummary(ledgerEntries),
    ledgerCount: ledgerEntries.length,
  }
}

function settledEntryMatches(
  entry: UsageSnapshot['reservations'][number] | undefined,
  unit: string,
  amount: number,
  snapshot: UsageSnapshot,
): boolean {
  if (entry === undefined) return false
  return (
    entry.status === 'settled' &&
    entry.settledAmount === amount &&
    entry.measuredQuantity === amount &&
    snapshot.settledByUnit[unit] === amount
  )
}

export function assertTaskSettled(state: DrillState, name: string, snapshot: UsageSnapshot): void {
  const expected: Record<string, number> = { provider_fee_micros: 360, compute_ms: 1200 }
  const byUnit = new Map(snapshot.reservations.map((entry) => [entry.unit, entry]))
  const matched = Object.entries(expected).every(([unit, amount]) =>
    settledEntryMatches(byUnit.get(unit), unit, amount, snapshot),
  )
  const ok =
    snapshot.reservations.length === 2 &&
    matched &&
    (snapshot.ledgerKinds.settle ?? 0) === 2 &&
    (snapshot.ledgerKinds.release ?? 0) === 0
  check(state, name, ok, JSON.stringify(snapshot))
}

function releasedEntryMatches(
  entry: UsageSnapshot['reservations'][number],
  expectedReason?: string,
): boolean {
  if (entry.status !== 'released' || entry.settledAmount !== 0) return false
  return expectedReason === undefined || entry.releaseReason === expectedReason
}

export function assertTaskReleased(
  state: DrillState,
  name: string,
  snapshot: UsageSnapshot,
  expectedReason?: string,
): void {
  const ok =
    snapshot.reservations.length === 2 &&
    snapshot.reservations.every((entry) => releasedEntryMatches(entry, expectedReason)) &&
    (snapshot.ledgerKinds.settle ?? 0) === 0 &&
    (snapshot.ledgerKinds.release ?? 0) === 2
  check(state, name, ok, JSON.stringify(snapshot))
}

export function assertTaskReserved(state: DrillState, name: string, snapshot: UsageSnapshot): void {
  const ok =
    snapshot.reservations.length === 2 &&
    snapshot.reservations.every((entry) => entry.status === 'reserved') &&
    (snapshot.ledgerKinds.reserve ?? 0) === 2 &&
    (snapshot.ledgerKinds.settle ?? 0) === 0 &&
    (snapshot.ledgerKinds.release ?? 0) === 0
  check(state, name, ok, JSON.stringify(snapshot))
}
