import type { UsageAmount } from './usage-amount.ts'
import type { UsageTotals } from './usage-units.ts'

export type IntegrationScope = {
  workspaceId: string
  workbench: string
  projectId: string
}

export type VersionView = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
  createdAt: string
}

export type AssetSummary = {
  id: string
  projectId: string
  name: string
  category: string
  purpose: string
  status: string
  versionCount: number
  canWrite: boolean
  currentVersion: VersionView | null
}

export type ReferenceView = {
  id: string
  assetId: string
  projectId: string
  versionId: string
  state: string
  publishable: boolean
  createdAt: string
  updatedAt: string
}

export type AssetDetail = {
  asset: AssetSummary
  versions: VersionView[]
  reference: ReferenceView | null
}

export type AssetPanelData = {
  assets: AssetSummary[]
  detail: AssetDetail | undefined
}

export type TaskSummary = {
  id: string
  status: string
  progress: number
  executionId: string | null
  usageId: string | null
  sourceObjectVersion: string
  writeContentType: string
  writeMaxBytes: number
}

export type UsageAccount = UsageTotals<UsageAmount> & {
  id: string
  unit: string
  feeCurrency?: 'CNY'
  legacyAmounts?: true
}

export type UsageReservation = {
  id: string
  unit: string
  status: string
  estimatedAmount: UsageAmount
  settledAmount: UsageAmount
  reversedAmount: UsageAmount
  measuredQuantity: UsageAmount
  executionId: string | null
  usageId: string | null
}

export type UsageLedgerEntry = {
  id: string
  unit: string
  kind: string
  taskId: string
  reservationId: string | null
  reason: string | null
  reservedDelta: UsageAmount
  settledDelta: UsageAmount
  reversedDelta: UsageAmount
}

export type TextUsageSummary = {
  orders: number
  pending: number
  confirmed: number
  conflicts: number
  tokenReports: number
  totalTokens: string | null
  estimates: number
  calculatedCny: string | null
  chargedCny: string | null
  refundedCny: string | null
}

export type UsageSummary = {
  textUsage?: TextUsageSummary
  totals: UsageTotals<number | null>
  counts: { accounts: number; reservations: number; ledgerEntries: number }
  accounts: UsageAccount[]
  reservations: UsageReservation[]
  ledgerEntries: UsageLedgerEntry[]
}
