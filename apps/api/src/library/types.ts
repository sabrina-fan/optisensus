import type { LibraryCategory, LibraryKind, LibraryPurpose } from './categories.ts'

export type LibraryScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type LibraryAssetLink = {
  assetId: string
  versionLinkId: string
  versionId: string
  referenceId: string
}

export type LibraryItemRecord = {
  id: string
  scope: LibraryScope
  relativePath: string
  fileName: string
  kind: LibraryKind
  category: LibraryCategory
  purpose: LibraryPurpose
  bookId: string | null
  sha256: string
  byteSize: number
  contentType: string
  takeKey: string
  durationMs: number | null
  width: number | null
  height: number | null
  corrupt: boolean
  asset: LibraryAssetLink
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type LibrarySelectionScene = {
  kind: string
  text: string
  speechText?: string
  from: number
  to: number
  cta?: string
  subject?: string
  explain?: readonly string[]
}

export type LibraryShotRecord = {
  versionId?: string
  scene: number
  itemId: string
  takeKey: string
  category: string
  tag: string
  label: string
  startSeconds: number
  durationFrames: number
  intro: boolean
}

export type LibraryJobStatus = 'pending' | 'committed' | 'cancelled' | 'expired'

export type LibraryJobRecord = {
  id: string
  scope: LibraryScope
  bookId: string
  batchId: string
  status: LibraryJobStatus
  ownerInstanceId: string
  shots: LibraryShotRecord[]
  leaseExpiresAt: string
  createdByUserId: string
  createdAt: string
  updatedAt: string
  committedAt: string | null
  cancelledAt: string | null
}

export type MediaProbe = {
  corrupt: boolean
  durationMs: number | null
  width: number | null
  height: number | null
}

export type LibraryCandidate = {
  itemId: string
  takeKey: string
  tags: readonly string[]
  label: string
  lengthSeconds: number
  category: string
  fileName: string
}

type SelectionHistoryEntry = {
  jobId: string
  batchId: string
  keys: readonly string[]
  intro: readonly string[]
}

type SelectionPendingEntry = {
  jobId: string
  batchId: string
  shots: readonly { takeKey: string; itemId: string; intro: boolean }[]
}

export type SelectionInput = {
  jobId: string
  batchId: string
  fps: number
  scenes: readonly LibrarySelectionScene[]
  candidates: readonly LibraryCandidate[]
  history: readonly SelectionHistoryEntry[]
  pending: readonly SelectionPendingEntry[]
}
