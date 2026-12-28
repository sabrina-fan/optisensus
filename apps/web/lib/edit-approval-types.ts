export type EditScreenshotMode = 'layouts' | 'reference'
export type EditApprovalStage = 'screenshots' | 'sample' | 'final'
export type EditApprovalStageName = 'screenshots' | 'sample'
type EditApprovalDecision = 'approved' | 'rejected'
export type EditApprovalStatus = 'active' | 'invalidated' | 'revoked' | 'rejected'
type EditApprovalEventStage = 'flow' | 'screenshots' | 'sample' | 'final'
export type EditFlowAction = 'create' | 'rechoose' | 'revise' | 'approve' | 'reject' | 'revoke'
type EditFlowOutcome = 'recorded' | 'approved' | 'rejected' | 'revoked'
export type EditLayoutSlot = 'A' | 'B' | 'C'

export type EditPlayback = {
  url: string
  method: string
  purpose: string
  versionId: string
  expiresAt: string
}

export type EditTimeline = {
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
}

export type EditReferenceInterval = { startSeconds: number; endSeconds: number }

export type EditSampleRange = EditReferenceInterval & {
  startFrame: number
  endFrame: number
}

export type EditOriginalInput = { assetId: string; versionId: string; range?: EditReferenceInterval } & (
  | { version: 1 }
  | { version: 2; editorRevision: number }
)

export type EditRevisionChoice = { snapshotId: string; proposalId: string; original?: EditOriginalInput }

type OriginalVersion =
  | { version: number; editorRevision?: never }
  | {
      version: 2
      editorRevision: number
      editorDigest: string
      subtitleDigest: string
      removedFrames: number
      cutPointIds: string[]
    }

export type EditBinding = {
  animationSnapshotId: string
  animationSnapshotDigest: string
  animationTitle: string
  proposalId: string
  proposalRevision: number
  proposalBindingKey: string
  proposalTitle: string
  proposalKind: EditScreenshotMode
  proposalLayoutKey: string
  analysisId: string | null
  referenceInterval: EditReferenceInterval | null
  original?: OriginalVersion & {
    assetId: string
    versionId: string
    sha256: string
    byteSize: number
    timeline: EditTimeline
    sampleRange: EditSampleRange
  }
  referenceSource: {
    assetId: string
    versionId: string
    fileName: string
    sha256: string
    durationSeconds: string
  } | null
}

export type EditLayoutCandidate = {
  kind: 'layout'
  id: string
  slot: EditLayoutSlot
  layoutKey: string
  name: string
  family: string
  description: string
  palette: string[]
  typography: string
  motionNotes: string[]
  boxes?: { image: number[]; title: number[] }
  variant: number
}

export type EditFrameCandidate = {
  kind: 'frame'
  id: string
  index: number
  fraction: number
  requestedSeconds: string
  pointSeconds: string
  actualSeconds: string
  versionId: string
  fileName: string
  sha256: string
  byteSize: number
  width: number
  height: number
  range: EditReferenceInterval
  playback?: EditPlayback
}

export type EditCandidate = EditLayoutCandidate | EditFrameCandidate

export type EditScreenshotSnapshot = {
  formatVersion: number
  mode: EditScreenshotMode
  approvedVersion: number
  lockedAt: string
  actorUserId: string
  binding: EditBinding
  timeline: EditTimeline
  sampleRange: EditSampleRange
  layout: EditLayoutCandidate | null
  frames: EditFrameCandidate[]
  digest: string
}

export type EditApprovalRecord = {
  id: string
  stage: EditApprovalStageName
  decision: EditApprovalDecision
  version: number
  actorUserId: string
  decidedAt: string
  snapshotDigest: string | null
  sampleRenderId: string | null
  sampleOutputSha256: string | null
  reason: string | null
  status: EditApprovalStatus
  invalidatedAt: string | null
  invalidatedByUserId: string | null
  invalidationReason: string | null
  invalidatedAtVersion: number | null
}

export type EditVerification = {
  ok: boolean
  passed: number
  total: number
  failures: string[]
}

export type EditRenderArtifact = {
  subtitleSrt?: string
  renderId: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  verification: EditVerification
  snapshotDigest: string
  screenshotSnapshotDigest: string
  flowVersion: number
  actorUserId: string
  createdAt: string
  approvalId: string | null
  approvedByUserId: string | null
  playback?: EditPlayback
}

export type EditApprovalEvent = {
  eventId: string
  flowVersion: number
  stage: EditApprovalEventStage
  action: EditFlowAction
  outcome: EditFlowOutcome
  actorUserId: string
  reason: string | null
  snapshotDigest: string | null
  sampleRenderId: string | null
  finalRenderId: string | null
  detail: Record<string, unknown>
  createdAt: string
}

export type EditApprovalSummary = {
  editId: string
  title: string
  stage: EditApprovalStage
  version: number
  screenshotMode: EditScreenshotMode
  animationSnapshotId: string
  animationSnapshotDigest: string
  animationTitle: string
  proposalId: string
  proposalRevision: number
  proposalBindingKey: string
  proposalTitle: string
  sampleOutputSha256: string | null
  finalOutputSha256: string | null
  finalRenderId: string | null
  createdAt: string
  updatedAt: string
  createdByUserId: string
  updatedByUserId: string
}

export type EditCheckpointSelection = {
  slot?: EditLayoutSlot
  frameIndices?: number[]
}

type EditApprovalCheckpointStatus = 'active' | 'consumed' | 'superseded'

export type EditApprovalCheckpoint = {
  checkpointId: string
  flowVersion: number
  stage: EditApprovalStage
  targetStage: EditApprovalStage
  selection: EditCheckpointSelection | null
  status: EditApprovalCheckpointStatus
  createdByUserId: string
  createdAt: string
  consumedByUserId: string | null
  consumedAt: string | null
  consumedFlowVersion: number | null
  resumeCount: number
}

export type EditResumeSummary = {
  checkpointId: string
  targetStage: EditApprovalStage
  performedSteps: EditApprovalStage[]
  idempotent: boolean
  renderedCount: number
  flowVersion: number
}

export type DisplayChoice = {
  slot: string
  name: string
  reason: string
  frame: number
  fps: number
  start: number
  end: number
}
export type EditApprovalDetail = EditApprovalSummary & {
  displayFrames?: DisplayChoice[]
  binding: EditBinding
  timeline: EditTimeline
  sampleRange: EditSampleRange
  candidates: EditCandidate[]
  referenceFrames: EditFrameCandidate[]
  referenceFrameCount: number
  layoutRound: number
  seenCount: number
  screenshotSnapshot: EditScreenshotSnapshot | null
  approvals: EditApprovalRecord[]
  sample: EditRenderArtifact | null
  final: EditRenderArtifact | null
  events: EditApprovalEvent[]
  paused?: boolean
  checkpoint?: EditApprovalCheckpoint | null
}

export type EditSnapshotOption = {
  animationSnapshotId: string
  title: string
  snapshotDigest: string
  timeline: EditTimeline
  createdAt: string
}

export type EditProposalOption = {
  proposalId: string
  title: string
  kind: EditScreenshotMode
  revision: number
  layoutKey: string
  bindingKey: string
  analysisId: string | null
  matchesCurrentSource: boolean
  isActive: boolean
  createdAt: string
}

export type EditApprovalOptions = {
  snapshots: EditSnapshotOption[]
  proposals: EditProposalOption[]
  state: {
    kind: 'no-reference' | 'reference'
    bindingKey: string
    activeProposalId: string | null
  }
}

export type CreateEditFlowInput = {
  animationSnapshotId: string
  proposalId: string
  original?: EditOriginalInput
}

export type ApproveScreenshotsInput = {
  version: number
  slot?: EditLayoutSlot
  frameIndices?: number[]
}

export type RejectEditStageInput = {
  stage: EditApprovalStageName
  version: number
  reason: string
}

export type RevokeEditApprovalInput = { version: number; reason: string }

export type ReviseEditFlowInput = {
  original?: EditOriginalInput
  version: number
  animationSnapshotId?: string
  proposalId?: string
}

export type PauseEditApprovalInput = {
  version: number
  targetStage: EditApprovalStage
  slot?: EditLayoutSlot
  frameIndices?: number[]
}

export type ResumeEditApprovalInput = {
  version: number
  checkpointId?: string
}

export type ResumeEditApprovalOutcome = {
  detail: EditApprovalDetail
  resume: EditResumeSummary | null
}
