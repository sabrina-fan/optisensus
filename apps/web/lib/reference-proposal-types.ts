export type ReferencePlayback = {
  url: string
  method: string
  purpose: string
  versionId: string
  expiresAt: string
}

type ReferenceFrameOutput = {
  sha256: string
  byteSize: number
  contentType: string
  width: number
  height: number
}

export type ReferenceFrame = {
  index: number
  fraction: number
  requestedSeconds: string
  pointSeconds: string
  actualSeconds: string
  versionId: string
  fileName: string
  output: ReferenceFrameOutput
  playback?: ReferencePlayback
}

export type ReferenceSourceSnapshot = {
  assetId: string
  versionId: string
  objectVersion: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  name: string
  durationSeconds: string
}

export type ReferenceInterval = { startSeconds: number; endSeconds: number }

export type ReferenceAnalysisSummary = {
  analysisId: string
  source: ReferenceSourceSnapshot
  interval: ReferenceInterval
  frameCount: number
  matchesCurrentSource: boolean
  createdByUserId?: string
  createdAt?: string
}

export type ReferenceAnalysis = ReferenceAnalysisSummary & {
  frames: ReferenceFrame[]
  probe?: Record<string, unknown>
}

export type ReferenceLayoutOption = {
  key: string
  name: string
  family: string
  description: string
  palette: string[]
  typography: string
  motionNotes: string[]
}

export type ReferenceProposalCitation = { frameIndex: number; note: string }

export type ReferenceProposalContent = {
  frame?: number
  title: string
  summary: string
  layoutKey: string
  palette: string[]
  typography: string
  motionNotes: string[]
  citations: ReferenceProposalCitation[]
}

export type ReferenceProposalHistoryEntry = {
  revision: number
  content: ReferenceProposalContent
  editedByUserId: string
  editedAt: string
}

export type ReferenceProposalInvocation = {
  status: string
  invocationId: string | null
  purpose: string
  profileKey: string
  configVersion: number | null
  provider: string | null
  modelId: string | null
  parameters: Record<string, unknown>
  inputDigest: string | null
  providerRequestId: string | null
  usage: unknown
  error: unknown
  replayed: boolean
  createdAt: string | null
  updatedAt: string | null
  completedAt: string | null
}

export type ReferenceProposalSource =
  | { kind: 'no-reference' }
  | {
      kind: 'reference'
      analysisId: string
      source: ReferenceSourceSnapshot
      interval: ReferenceInterval
      frames: ReferenceFrame[]
    }

export type ReferenceProposal = {
  proposalId: string
  kind: 'reference' | 'layouts'
  analysisId: string | null
  requestKey: string
  profileKey: string | null
  source: ReferenceProposalSource
  invocation: ReferenceProposalInvocation
  content: ReferenceProposalContent
  originalContent: ReferenceProposalContent
  history: ReferenceProposalHistoryEntry[]
  revision: number
  editedByUserId: string | null
  createdByUserId: string | null
  createdAt: string
  updatedAt: string
  matchesCurrentSource: boolean
  isActive: boolean
}

export type ReferenceState = {
  kind: 'no-reference' | 'reference'
  bindingKey: string
  activeProposalId: string | null
  detail: Record<string, unknown>
}

export type ReferenceOverview = {
  state: ReferenceState
  layouts: ReferenceLayoutOption[]
  analyses: ReferenceAnalysisSummary[]
  proposals: ReferenceProposal[]
}

export type ReferenceVideoAsset = {
  assetId: string
  versionId: string
  name: string
  fileName: string
  contentType: string
}
