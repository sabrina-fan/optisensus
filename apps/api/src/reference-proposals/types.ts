import type { MediaTime, ProbeResultV3, SelectionPolicy } from '../mp-003-contract.ts'
import type { FrameInterval } from '../media-clock.ts'

export type ReferenceScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type LayoutKey = 'atlas-route' | 'index-board' | 'stage-dark'

export type LayoutOption = {
  key: LayoutKey
  name: string
  family: string
  description: string
  palette: string[]
  typography: string
  motionNotes: string[]
}

type ProposalCitation = { frameIndex: number; note: string }

export type ProposalContent = {
  frame?: number
  title: string
  summary: string
  layoutKey: LayoutKey
  palette: string[]
  typography: string
  motionNotes: string[]
  citations: ProposalCitation[]
}

export type ProposalHistoryEntry = {
  revision: number
  content: ProposalContent
  editedByUserId: string
  editedAt: string
}

export type ReferenceSource = {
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

export type ReferenceInterval = {
  sampling?: 'proposal'
  startSeconds: number
  endSeconds: number
}

export type ReferenceFramePlan = {
  index: number
  fraction: number
  requestedSeconds: string
  pointSeconds: string
  selection: Extract<SelectionPolicy, { strategy: 'timestamp' }>
}

export type ReferenceFrame = ReferenceFramePlan & {
  actual: MediaTime
  actualSeconds: string
  frameInterval?: FrameInterval
  frameIndex?: number
  output: {
    sha256: string
    byteSize: number
    contentType: 'image/jpeg'
    objectVersion: string
    sourceObjectVersion: string
    width: number
    height: number
  }
  versionId: string
  fileName: string
  executionId: string
}

export type ReferenceFrameSummary = Pick<
  ReferenceFrame,
  'index' | 'fraction' | 'requestedSeconds' | 'pointSeconds' | 'actualSeconds' | 'versionId' | 'fileName'
> & {
  frameInterval?: FrameInterval
  frameIndex?: number
  output: Pick<ReferenceFrame['output'], 'sha256' | 'byteSize' | 'contentType' | 'width' | 'height'>
}

export type ReferenceAnalysisRecord = {
  id: string
  scope: ReferenceScope
  requestKey: string
  bindingKey: string
  source: ReferenceSource
  interval: ReferenceInterval
  probe: ProbeResultV3
  frames: ReferenceFrame[]
  createdByUserId: string
  createdAt: string
}

export type ModelInvocationTrace = {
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

export type ProposalSource =
  | {
      kind: 'reference'
      analysisId: string
      source: ReferenceSource
      interval: ReferenceInterval
      frames: ReferenceFrameSummary[]
    }
  | { kind: 'no-reference' }

export type ProposalKind = 'reference' | 'layouts'

export type ProposalRecord = {
  id: string
  scope: ReferenceScope
  kind: ProposalKind
  analysisId: string | null
  bindingKey: string
  requestKey: string
  source: ProposalSource
  profileKey: string | null
  invocation: ModelInvocationTrace | { status: 'not_invoked' }
  content: ProposalContent
  originalContent: ProposalContent
  history: ProposalHistoryEntry[]
  revision: number
  editedByUserId: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type ReferenceStateKind = 'no-reference' | 'reference'

export type ReferenceState = {
  id: string
  scope: ReferenceScope
  kind: ReferenceStateKind
  bindingKey: string
  detail: { analysisId: string; source: ReferenceSource; interval: ReferenceInterval } | Record<string, never>
  activeProposalId: string | null
  updatedByUserId: string
  createdAt: string
  updatedAt: string
}

export type ReferencePlayback = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type ReferenceAudit = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}
