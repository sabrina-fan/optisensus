import { parseLegacyTotals, totalKeys } from './usage-units.ts'
import { usageAmount, reservationAmounts } from './usage-amount.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import type {
  AssetDetail,
  AssetSummary,
  ReferenceView,
  TaskSummary,
  UsageAccount,
  UsageLedgerEntry,
  UsageReservation,
  UsageSummary,
  TextUsageSummary,
  VersionView,
} from './integration-types.ts'

const SHA256 = /^[0-9a-f]{64}$/u
const VERSION_TEXT = ['versionId', 'sha256', 'contentType', 'fileName', 'createdAt'] as const
const ASSET_TEXT = ['id', 'projectId', 'name', 'category', 'purpose', 'status'] as const
const REFERENCE_TEXT = ['id', 'assetId', 'projectId', 'versionId', 'state', 'createdAt', 'updatedAt'] as const
const TASK_TEXT = ['id', 'status'] as const
function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function requireText(item: JsonRecord, keys: readonly string[]): boolean {
  return keys.every((key) => isText(item[key]))
}

function parseNullableText(value: unknown): string | null | undefined {
  if (value === null) return null
  return isText(value) ? value : undefined
}

function parseVersion(value: unknown): VersionView | undefined {
  const item = asRecord(value)
  if (!item || !requireText(item, VERSION_TEXT)) return undefined
  if (!SHA256.test(item.sha256 as string)) return undefined
  if (!isSafeInt(item.byteSize) || item.byteSize < 0) return undefined
  if (!isSafeInt(item.versionNumber) || item.versionNumber < 1) return undefined
  return {
    versionId: item.versionId as string,
    sha256: item.sha256 as string,
    byteSize: item.byteSize,
    contentType: item.contentType as string,
    fileName: item.fileName as string,
    versionNumber: item.versionNumber,
    createdAt: item.createdAt as string,
  }
}

function parseCurrentVersion(value: unknown): VersionView | null | undefined {
  return value === null ? null : parseVersion(value)
}

function parseAssetSummary(value: unknown): AssetSummary | undefined {
  const item = asRecord(value)
  if (!item || !requireText(item, ASSET_TEXT)) return undefined
  if (!isSafeInt(item.versionCount) || item.versionCount < 0) return undefined
  if (typeof item.canWrite !== 'boolean') return undefined
  const currentVersion = parseCurrentVersion(item.currentVersion)
  if (currentVersion === undefined) return undefined
  return {
    id: item.id as string,
    projectId: item.projectId as string,
    name: item.name as string,
    category: item.category as string,
    purpose: item.purpose as string,
    status: item.status as string,
    versionCount: item.versionCount,
    canWrite: item.canWrite,
    currentVersion,
  }
}

function parseReference(value: unknown): ReferenceView | null | undefined {
  if (value === null) return null
  const item = asRecord(value)
  if (!item || !requireText(item, REFERENCE_TEXT)) return undefined
  if (typeof item.publishable !== 'boolean') return undefined
  return {
    id: item.id as string,
    assetId: item.assetId as string,
    projectId: item.projectId as string,
    versionId: item.versionId as string,
    state: item.state as string,
    publishable: item.publishable,
    createdAt: item.createdAt as string,
    updatedAt: item.updatedAt as string,
  }
}

function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    out.push(parsed)
  }
  return out
}

export function parseAssetList(payload: JsonRecord): AssetSummary[] | undefined {
  if (payload.status !== 'ok') return undefined
  return parseArray(payload.assets, parseAssetSummary)
}

export function parseAssetDetail(payload: JsonRecord): AssetDetail | undefined {
  if (payload.status !== 'ok') return undefined
  const rawAsset = asRecord(payload.asset)
  const asset = parseAssetSummary(rawAsset)
  if (!asset || !rawAsset) return undefined
  const versions = parseArray(rawAsset.versions, parseVersion)
  const reference = parseReference(rawAsset.reference ?? null)
  if (!versions || reference === undefined) return undefined
  versions.sort((left, right) => left.versionNumber - right.versionNumber)
  return { asset, versions, reference }
}

function parseTaskProgress(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseTaskSource(value: unknown): string | undefined {
  const item = asRecord(value)
  return item && isText(item.objectVersion) ? item.objectVersion : undefined
}

function parseTaskWrite(value: unknown): { contentType: string; maxBytes: number } | undefined {
  const item = asRecord(value)
  if (!item || !isText(item.contentType) || !isSafeInt(item.maxBytes)) return undefined
  return { contentType: item.contentType, maxBytes: item.maxBytes }
}

export function parseTaskPayloadTask(payload: JsonRecord): TaskSummary | undefined {
  if (payload.status !== 'ok') return undefined
  const item = asRecord(payload.task)
  if (!item) return undefined
  const progress = parseTaskProgress(item.progress)
  const executionId = parseNullableText(item.executionId)
  const usageId = parseNullableText(item.usageId)
  const objectVersion = parseTaskSource(item.source)
  const write = parseTaskWrite(item.writePolicy)
  if (!requireText(item, TASK_TEXT) || progress === undefined) return undefined
  if (executionId === undefined || usageId === undefined) return undefined
  if (objectVersion === undefined || !write) return undefined
  return {
    id: item.id as string,
    status: item.status as string,
    progress,
    executionId,
    usageId,
    sourceObjectVersion: objectVersion,
    writeContentType: write.contentType,
    writeMaxBytes: write.maxBytes,
  }
}

function accountAmounts(item: JsonRecord) {
  const limitAmount = usageAmount(item, 'limitAmount')
  const reservedAmount = usageAmount(item, 'reservedAmount')
  const settledAmount = usageAmount(item, 'settledAmount')
  const reversedAmount = usageAmount(item, 'reversedAmount')
  const availableAmount = usageAmount(item, 'availableAmount')
  if (
    limitAmount === undefined ||
    reservedAmount === undefined ||
    settledAmount === undefined ||
    reversedAmount === undefined ||
    availableAmount === undefined
  )
    return undefined
  return { limitAmount, reservedAmount, settledAmount, reversedAmount, availableAmount }
}

function parseUsageAccount(value: unknown): UsageAccount | undefined {
  const item = asRecord(value)
  if (!item || !isText(item.id) || !isText(item.unit)) return undefined
  const details = accountAmounts(item)
  if (!details) return undefined
  return {
    id: item.id,
    unit: item.unit,
    ...(item.feeCurrency === 'CNY' && { feeCurrency: 'CNY' as const }),
    ...(item.limitAmountCny !== undefined && totalKeys.every((key) => isSafeInt(item[key]))
      ? { legacyAmounts: true as const }
      : {}),
    ...details,
  }
}

function parseUsageReservation(value: unknown): UsageReservation | undefined {
  const item = asRecord(value)
  if (!item || !isText(item.id) || !isText(item.unit) || !isText(item.status)) return undefined
  const amounts = reservationAmounts(item)
  if (!amounts) return undefined
  const executionId = parseNullableText(item.executionId)
  const usageId = parseNullableText(item.usageId)
  if (executionId === undefined || usageId === undefined) return undefined
  return {
    id: item.id,
    unit: item.unit,
    status: item.status,
    ...amounts,
    executionId,
    usageId,
  }
}

function ledgerChanges(item: JsonRecord) {
  const reservedDelta = usageAmount(item, 'reservedDelta')
  const settledDelta = usageAmount(item, 'settledDelta')
  const reversedDelta = usageAmount(item, 'reversedDelta')
  if (reservedDelta === undefined || settledDelta === undefined || reversedDelta === undefined)
    return undefined
  return { reservedDelta, settledDelta, reversedDelta }
}

function parseLedgerEntry(value: unknown): UsageLedgerEntry | undefined {
  const item = asRecord(value)
  if (!item || !isText(item.id) || !isText(item.unit) || !isText(item.kind) || !isText(item.taskId)) {
    return undefined
  }
  const changes = ledgerChanges(item)
  if (!changes) return undefined
  const reservationId = parseNullableText(item.reservationId)
  const reason = parseNullableText(item.reason)
  if (reservationId === undefined || reason === undefined) return undefined
  return {
    id: item.id,
    unit: item.unit,
    kind: item.kind,
    taskId: item.taskId,
    reservationId,
    reason,
    ...changes,
  }
}

function summed(value: unknown, count: number, pattern: RegExp) {
  return count === 0 ? value === null : typeof value === 'string' && pattern.test(value)
}

type TextCountKey = 'orders' | 'pending' | 'confirmed' | 'conflicts' | 'tokenReports' | 'estimates'
function validCounts(row: JsonRecord): row is JsonRecord & Pick<TextUsageSummary, TextCountKey> {
  return ['orders', 'pending', 'confirmed', 'conflicts', 'tokenReports', 'estimates'].every(
    (k) => isSafeInt(row[k]) && row[k] >= 0,
  )
}

function isTextSummary(value: unknown): value is TextUsageSummary {
  const row = asRecord(value)
  if (!row) return false
  if (!validCounts(row)) return false
  const { orders, pending, confirmed, conflicts, tokenReports, estimates } = row
  if (pending + confirmed + conflicts !== orders || Math.max(estimates, tokenReports) > orders) return false
  return validTextAmounts(row, tokenReports, estimates, confirmed)
}
function validTextAmounts(row: JsonRecord, tokenReports: number, estimates: number, confirmed: number) {
  const money = /^(?:0|[1-9]\d{0,23})\.\d{6}$/u
  return (
    summed(row.totalTokens, tokenReports, /^(?:0|[1-9]\d{0,28})$/u) &&
    summed(row.calculatedCny, estimates, money) &&
    summed(row.chargedCny, confirmed, money) &&
    (row.refundedCny === null || summed(row.refundedCny, confirmed, money))
  )
}

export function parseUsageSummary(payload: JsonRecord): UsageSummary | undefined {
  if (payload.status !== 'ok') return undefined
  const { textUsage } = payload
  if (textUsage !== undefined && !isTextSummary(textUsage)) return undefined
  const totals = parseLegacyTotals(asRecord(payload.totals))
  const counts = summaryCounts(payload.counts)
  if (!totals || !counts) return undefined
  const accounts = parseArray(payload.accounts, parseUsageAccount)
  const reservations = parseArray(payload.reservations, parseUsageReservation)
  const ledgerEntries = parseArray(payload.ledgerEntries, parseLedgerEntry)
  if (!accounts || !reservations || !ledgerEntries) return undefined
  return {
    totals,
    ...(textUsage ? { textUsage } : {}),
    counts,
    accounts,
    reservations,
    ledgerEntries,
  }
}

function summaryCounts(raw: unknown) {
  const counts = asRecord(raw)
  if (!counts) return
  const { accounts, reservations, ledgerEntries } = counts
  if (isSafeInt(accounts) && isSafeInt(reservations) && isSafeInt(ledgerEntries))
    return { accounts, reservations, ledgerEntries }
  return undefined
}
