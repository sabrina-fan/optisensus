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

export type UsageTotals = {
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
}

export type UsageAccount = {
  id: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
}

export type UsageReservation = {
  id: string
  unit: string
  status: string
  estimatedAmount: number
  settledAmount: number
  reversedAmount: number
  measuredQuantity: number | null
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
  reservedDelta: number
  settledDelta: number
  reversedDelta: number
}

export type UsageSummary = {
  totals: UsageTotals
  counts: { accounts: number; reservations: number; ledgerEntries: number }
  accounts: UsageAccount[]
  reservations: UsageReservation[]
  ledgerEntries: UsageLedgerEntry[]
}

export type CallResult<T> =
  | { kind: 'data'; data: T }
  | { kind: 'redirect'; to: string }
  | { kind: 'error'; message: string }
