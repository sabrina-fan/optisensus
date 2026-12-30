export type CreationMode = 'smart' | 'random' | 'pick' | 'follow' | 'free'

export type CreationStyle = {
  adaptation?: {
    basis: 'name' | 'family' | 'note' | 'fallback'
    referenceAllowed: boolean
    sharedCount: number
  }
  library?: string
  id: string
  name: string
  layout: 0 | 1 | 2
  layoutName: string
  tags: string[]
  summary: string
}

export type CreationRequest = {
  mode: CreationMode
  brief?: string
  styleIds?: string[]
  sourceExportId?: string
  profileKey?: string
  batchId?: string
  batchIndex?: number
  original: Record<string, unknown>
}

export type CreationStyleUse = {
  styleId: string
  layoutName?: string
}

export type CreationRhythmCut = {
  fraction: number
  durationSeconds: number
  kind: string
}

export type CreationFilmSummary = {
  title: string
  styleId: string
  styleName: string
  layout: 0 | 1 | 2
  layoutName: string
  scenes: number
  frames: number
  duration: number
  fps: number
  sha256: string
}

export type CreationSourceSnapshot = {
  exportId: string
  draftId: string
  title: string
  styleId: string
  styleName: string
  layout: 0 | 1 | 2
  layoutName: string
  rhythm: CreationRhythmCut[]
  summary: CreationFilmSummary
}

type CreationRankingEntry = {
  styleId: string
  score: number
}

export type CreationPlan = {
  footageDigest?: string
  mode: CreationMode
  styleId: string
  styleName: string
  layout: 0 | 1 | 2
  layoutName: string
  reason: string
  seed: string
  request: Record<string, unknown>
  brief?: string
  styleIds?: string[]
  batchId?: string
  batchIndex?: number
  source?: CreationSourceSnapshot
  ranking?: CreationRankingEntry[]
}

export type CreationResolveInput = {
  request: CreationRequest
  seedSource: string
  styles?: readonly CreationStyle[]
  history?: readonly CreationStyleUse[]
  batchUsed?: readonly (string | CreationStyleUse)[]
  contextText?: string
  source?: CreationSourceSnapshot
}

export type CreationSourceLookup =
  | { ok: true; source: CreationSourceSnapshot }
  | {
      ok: false
      code: 'BOOK_CREATION_SOURCE_INVALID' | 'BOOK_CREATION_SOURCE_UNAVAILABLE'
      message: string
    }

export type FreeFragmentCheck = {
  fingerprint: string
  digest: string
  bytes: number
  nodes: number
  exports: readonly string[]
}

export type FreeDirection = {
  partner: string
  heroBreak: number
  shots: { scene: number; role: string; style: string; caption: string; at: number; hold: number }[]
  beats: { scene: number; frame: number; sound: string; action: string }[]
}
export type FreeModelOutput = {
  direction?: FreeDirection
  name: string
  concept: string
  code: string
  source: string
  check: FreeFragmentCheck
}

export type StudioCreationExport = {
  motionCount?: number
  motionIds?: string[]
  motionNames?: string[]
  runId: string
  mode: CreationMode
  styleId: string
  styleName: string
  layout: 0 | 1 | 2
  layoutName: string
  reason: string
  seed: string
  brief?: string
  batchId?: string | null
  batchIndex?: number | null
  rhythm: CreationRhythmCut[]
  summary: CreationFilmSummary
  source?: CreationSourceSnapshot
  free?: Record<string, unknown>
}

type CreationRunStatus = 'awaiting-confirmation' | 'completed' | 'failed'

export type CreationRunRecord = {
  id: string
  bookId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  draftId: string
  kind: 'single' | 'batch'
  mode: CreationMode
  status: CreationRunStatus
  batchId: string | null
  batchIndex: number | null
  request: Record<string, unknown>
  plan: Record<string, unknown>
  model: Record<string, unknown> | null
  billing: Record<string, unknown> | null
  confirmation: Record<string, unknown> | null
  render: Record<string, unknown> | null
  styleId: string | null
  layoutOption: 0 | 1 | 2 | null
  sourceExportId: string | null
  draftExportId: string | null
  errorCode: string | null
  createdByUserId: string
  createdAt: Date
  updatedAt: Date
  version: number
}
