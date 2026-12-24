export type LibraryOption = { key: string; label: string }

export type LibraryItem = {
  id: string
  relativePath: string
  fileName: string
  kind: string
  category: string
  categoryLabel: string
  purpose: string
  purposeLabel: string
  bookId: string | null
  size: number
  sha256: string
  durationMs: number | null
  width: number | null
  height: number | null
  corrupt: boolean
  createdAt: string
  updatedAt: string
}

export type LibraryOptions = {
  categories: LibraryOption[]
  purposes: LibraryOption[]
}

export type ComparisonChange = 'added' | 'changed' | 'unchanged' | 'removed'

type ComparisonRemote = {
  id: string
  category: string
  purpose: string
  bookId: string | null
  size: number
  sha256: string
  corrupt: boolean
}

export type ComparisonFile = {
  relativePath: string
  change: ComparisonChange
  uploadRequired: boolean
  kind: string | null
  contentType: string | null
  local: { size: number; sha256: string } | null
  remote: ComparisonRemote | null
}

export type ComparisonIgnored = {
  relativePath: string
  reason: 'hidden' | 'unsupported' | 'oversize' | 'empty'
}

export type LibraryComparison = {
  counts: { added: number; changed: number; unchanged: number; removed: number; ignored: number }
  files: ComparisonFile[]
  ignored: ComparisonIgnored[]
}

type LibraryShot = {
  scene: number
  itemId: string
  category: string
  tag: string
  label: string
  startSeconds: number
  durationFrames: number
  intro: boolean
}

export type LibraryJobStatus = 'pending' | 'committed' | 'cancelled' | 'expired'

export type LibraryJob = {
  id: string
  bookId: string
  batchId: string
  status: LibraryJobStatus
  shots: LibraryShot[]
  leaseExpiresAt: string
  createdAt: string
  updatedAt: string
  committedAt: string | null
  cancelledAt: string | null
}

export type SelectedLocalFile = {
  relativePath: string
  size: number
  sha256: string
  hidden: boolean
  file: File
}

export type SelectionSceneInput = {
  kind: string
  text: string
  from: number
  to: number
  speechText?: string
}
