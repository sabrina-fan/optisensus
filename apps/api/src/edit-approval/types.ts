import type { AnimationScope, AnimationTimeline } from '../animation/types.ts'
import type { LayoutKey, ReferenceInterval } from '../reference-proposals/types.ts'

export type EditApprovalScope = AnimationScope
export type EditTimeline = AnimationTimeline
export type EditScreenshotMode = 'layouts' | 'reference'
export type EditApprovalStage = 'screenshots' | 'sample' | 'final'
type EditApprovalDecision = 'approved' | 'rejected'
type EditApprovalStatus = 'active' | 'invalidated' | 'revoked' | 'rejected'
type EditApprovalStageName = 'screenshots' | 'sample'
export type EditFlowAction = 'create' | 'rechoose' | 'revise' | 'approve' | 'reject' | 'revoke'
export type EditFlowOutcome = 'recorded' | 'approved' | 'rejected' | 'revoked'
export type EditEventStage = 'flow' | EditApprovalStage

export type LayoutSeed = {
  layoutKey: LayoutKey
  title: string
  palette: string[]
  typography: string
  motionNotes: string[]
}

export type EditReferenceSource = {
  assetId: string
  versionId: string
  fileName: string
  sha256: string
  durationSeconds: string
}

export type EditorSelection = {
  version: 2
  editorRevision: number
  editorDigest: string
  subtitleDigest: string
  cutPointIds: string[]
  removedFrames: number
}

export type OriginalBinding = ({ version: 1 } | EditorSelection) & {
  assetId: string
  versionId: string
  referenceId: string
  sha256: string
  byteSize: number
  timeline: EditTimeline
  sampleRange: SampleRange
}

export type EditBinding = {
  original?: OriginalBinding
  animationSnapshotId: string
  animationSnapshotDigest: string
  animationTitle: string
  proposalId: string
  proposalRevision: number
  proposalBindingKey: string
  proposalTitle: string
  proposalKind: 'layouts' | 'reference'
  proposalLayoutKey: LayoutKey
  proposalFrame?: number
  referencePalette?: string[]
  analysisId: string | null
  referenceInterval: ReferenceInterval | null
  referenceSource: EditReferenceSource | null
}

export type ReferenceFrameRef = {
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
}

export type LayoutCandidate = {
  kind: 'layout'
  id: string
  slot: 'A' | 'B' | 'C'
  layoutKey: LayoutKey
  name: string
  family: string
  description: string
  palette: string[]
  typography: string
  motionNotes: string[]
  variant: number
}

export type FrameCandidate = ReferenceFrameRef & {
  kind: 'frame'
  id: string
  range: ReferenceInterval
}

export type EditCandidate = LayoutCandidate | FrameCandidate

export type SampleRange = {
  startSeconds: number
  endSeconds: number
  startFrame: number
  endFrame: number
}

export type LockedScreenshotSnapshot = {
  manualFrames?: Record<string, number>
  formatVersion: 1
  mode: EditScreenshotMode
  approvedVersion: number
  lockedAt: string
  actorUserId: string
  binding: EditBinding
  timeline: EditTimeline
  sampleRange: SampleRange
  layout: LayoutCandidate | null
  frames: FrameCandidate[]
  digest: string
}

export type LockedScreenshotDraft = Omit<LockedScreenshotSnapshot, 'digest'>

export type ApprovalRecord = {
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

export type RenderVerificationSummary = {
  ok: boolean
  passed: number
  total: number
  failures: string[]
}

export type RenderArtifact = {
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
  verification: RenderVerificationSummary
  snapshotDigest: string
  screenshotSnapshotDigest: string
  flowVersion: number
  actorUserId: string
  createdAt: string
  approvalId: string | null
  approvedByUserId: string | null
}

export type EditApprovalState = {
  manualFrames?: Record<string, number>
  formatVersion: 1
  title: string
  screenshotMode: EditScreenshotMode
  binding: EditBinding
  timeline: EditTimeline
  sampleRange: SampleRange
  layoutSeed: LayoutSeed | null
  referenceFrames: ReferenceFrameRef[]
  candidates: EditCandidate[]
  seen: string[]
  layoutRound: number
  screenshotSnapshot: LockedScreenshotSnapshot | null
  approvals: ApprovalRecord[]
  sample: RenderArtifact | null
  final: RenderArtifact | null
}

export type EditFlowSnapshot = {
  stage: EditApprovalStage
  version: number
  state: EditApprovalState
}

export type EditApprovalEventDraft = {
  flowVersion: number
  stage: EditEventStage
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

export type EditActionResult = {
  flow: EditFlowSnapshot
  event: EditApprovalEventDraft
}

export type EditApprovalFlowRecord = {
  id: string
  scope: EditApprovalScope
  animationSnapshotId: string
  animationSnapshotDigest: string
  proposalId: string
  proposalRevision: number
  proposalBindingKey: string
  screenshotMode: EditScreenshotMode
  stage: EditApprovalStage
  version: number
  state: EditApprovalState
  createdByUserId: string
  createdAt: string
  updatedByUserId: string
  updatedAt: string
}

export type EditApprovalEventRecord = EditApprovalEventDraft & {
  id: string
  scope: EditApprovalScope
  flowId: string
}

export type CreateFlowInput = {
  title: string
  binding: EditBinding
  timeline: EditTimeline
  layoutSeed: LayoutSeed | null
  referenceFrames: ReferenceFrameRef[]
}

export type ReviseInput = Omit<CreateFlowInput, 'title'> & { version: number }

export type ScreenshotSelectionInput = {
  version: number
  slot?: 'A' | 'B' | 'C'
  frameIndices?: number[]
}

export type StageRejectInput = {
  version: number
  stage: EditApprovalStageName
  reason: string
}

export type VersionReasonInput = {
  version: number
  reason: string
}

export type VersionInput = { version: number }

export type CheckpointSelection = {
  slot?: 'A' | 'B' | 'C'
  frameIndices?: number[]
}

export type EditApprovalCheckpointStatus = 'active' | 'consumed' | 'superseded'

export type EditApprovalCheckpointRecord = {
  id: string
  scope: EditApprovalScope
  flowId: string
  flowVersion: number
  stage: EditApprovalStage
  targetStage: EditApprovalStage
  selection: CheckpointSelection | null
  stateDigest: string
  status: EditApprovalCheckpointStatus
  createdByUserId: string
  createdAt: string
  consumedByUserId: string | null
  consumedAt: string | null
  consumedFlowVersion: number | null
  resumeCount: number
  updatedAt: string
}

export type ResumeSummary = {
  checkpointId: string
  targetStage: EditApprovalStage
  performedSteps: EditApprovalStage[]
  idempotent: boolean
  renderedCount: number
  flowVersion: number
}
