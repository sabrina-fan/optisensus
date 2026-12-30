type AnnotationAttachmentKind = 'frame_job' | 'player_capture' | 'static'
export type ConflictResolution = 'switch_to_current' | 'keep_historical'
export type RevisionAction = 'initial' | 'patch_apply' | 'undo'
export type PatchStatus = 'preview' | 'applied' | 'rejected' | 'superseded'

type RevisionAttachment = {
  id: string
  kind: AnnotationAttachmentKind
  frameJobId?: string
  assetId?: string
  sequence: number
  seconds: string
  savedSeconds: string
  versionId: string
  sourceVersionId?: string
  fileName: string
  marker: string
  label: string
  contentType: string
  byteSize: number
  width: number
  height: number
  sha256?: string
  pts?: string
  isHistorical: boolean
  previewUrl?: string | null
}

export type RevisionAnnotation = {
  id: string
  editFlowId: string
  targetRevision: number
  targetFlowVersion: number
  targetSnapshotId: string
  targetSnapshotDigest: string
  body: string
  attachments: RevisionAttachment[]
  historicalOnly: boolean
  conflictResolution: ConflictResolution | null
  status: 'active' | 'resolved' | 'archived'
  createdByUserId: string
  createdAt: string
  updatedByUserId: string
  updatedAt: string
}

export type RevisionDiffEntry = {
  field: string
  label: string
  before: string
  after: string
}

type RevisionPatchOperation =
  | { op: 'set_palette'; value: 'cream' | 'white' | 'dark' }
  | { op: 'set_captions'; value: 'larger' | 'smaller' }
  | { op: 'set_motion'; value: 'faster' | 'slower'; at: number | null }
  | {
      op: 'hide_illustration'
      nodeId: string
      instance: string
      fromFrame: number
      toFrame: number
      versionId: string
    }
  | { op: 'set_title'; value: string }
  | { op: 'set_timeline'; width?: number; height?: number; fps?: number; frames?: number }
  | { op: 'replace_asset'; assetId: string; versionId: string }

type RevisionModelTrace = {
  status: string
  invocationId: string
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  inputDigest: string
  providerRequestId: string | null
  usage: Record<string, unknown> | null
  error: Record<string, unknown> | null
  replayed: boolean
}

export type RevisionPatch = {
  id: string
  editFlowId: string
  baseRevision: number
  baseFlowVersion: number
  baseSnapshotId: string
  baseSnapshotDigest: string
  templateId: string
  templateVersion: number
  templateSnapshotHash: string
  prompt: string
  annotationIds: string[]
  idempotencyKey: string
  modelProfileKey: string
  modelInvocation: RevisionModelTrace
  operations: RevisionPatchOperation[]
  diff: RevisionDiffEntry[]
  previewSnapshot: {
    title: string
    output: { width: number; height: number; fps: number; frames: number }
    asset: {
      assetId: string
      versionId: string
      fileName: string
      sha256: string
      byteSize: number
      contentType: string
    }
    previewDigest: string
  }
  summary: string
  status: PatchStatus
  decisionReason: string | null
  appliedRevision: number | null
  appliedFlowVersion: number | null
  appliedSnapshotId: string | null
  createdByUserId: string
  createdAt: string
  decidedByUserId: string | null
  decidedAt: string | null
}

type RevisionRenderSummary = {
  renderId: string
  snapshotId: string
  mode: 'preview' | 'final'
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  verificationOk: boolean
  createdByUserId: string
  createdAt: string
  playbackUrl: string | null
}

type RevisionApprovalSummary = {
  id: string
  stage: 'screenshots' | 'sample'
  decision: 'approved' | 'rejected'
  version: number
  actorUserId: string
  decidedAt: string
  snapshotDigest: string | null
  reason: string | null
  status: 'active' | 'invalidated' | 'revoked' | 'rejected'
  invalidationReason: string | null
  invalidatedAtVersion: number | null
}

type RevisionEntry = {
  id: string
  revision: number
  parentRevision: number | null
  action: RevisionAction
  sourcePatchId: string | null
  restoredFromRevision: number | null
  flowVersion: number
  animationSnapshotId: string
  animationSnapshotDigest: string
  templateId: string
  templateVersion: number
  templateSnapshotHash: string
  assetId: string
  assetVersionId: string
  assetSha256: string
  assetFileName: string
  recipe: {
    title: string
    effect: string
    fontFamily: string
    look?: {
      illustrations: readonly {
        nodeId: string
        instance: string
        fromFrame: number
        toFrame: number
        hidden: boolean
      }[]
    }
    audioMode: 'silent' | 'source'
    timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
    inputAsset: {
      assetId: string
      versionId: string
      fileName: string
      sha256: string
      byteSize: number
      contentType: string
    }
  }
  summary: string
  createdByUserId: string
  createdAt: string
  renders: RevisionRenderSummary[]
  approvals: RevisionApprovalSummary[]
}

export type CompletedFrameJobSummary = {
  jobId: string
  sourceVersionId: string
  fileName: string
  requestedSeconds: string
  pts: string
  timeBaseNumerator: number
  timeBaseDenominator: number
  width: number
  height: number
  byteSize: number
  sha256: string
  contentType: string
  createdAt: string
  previewUrl: string | null
}

type RevisionAssetOption = {
  assetId: string
  versionId: string
  name: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  versionNumber: number
}

type RevisionTemplateOption = {
  templateId: string
  name: string
  latestVersion: number
  status: string
}

type RevisionModelOption = {
  supportsFrames?: boolean
  profileKey: string
  displayName: string
  purpose: string
  available: boolean
  unavailableReason: string | null
  configVersion: number | null
}

export type RevisionWorkspaceData = {
  edit: {
    editId: string
    title: string
    stage: 'screenshots' | 'sample' | 'final'
    version: number
    screenshotMode: 'layouts' | 'reference'
    layoutChoices?: { slot: string; name: string; fps?: number; frame?: number; reason?: string }[]
    animationSnapshotId: string
    animationSnapshotDigest: string
    proposalId: string
    proposalRevision: number
    samplePlaybackUrl: string | null
    finalPlaybackUrl: string | null
  }
  currentRevision: RevisionEntry
  revisions: RevisionEntry[]
  annotations: RevisionAnnotation[]
  patches: RevisionPatch[]
  completedFrameJobs: CompletedFrameJobSummary[]
  availableAssets: RevisionAssetOption[]
  templates: RevisionTemplateOption[]
  modelProfiles: RevisionModelOption[]
  patchInputVersion?: 2
  patchVisionVersion?: 1
  selectedPatchProfileKey?: string | null
  approvals: RevisionApprovalSummary[]
}

export type DraftAttachmentItem = {
  id: string
  kind: AnnotationAttachmentKind
  frameJobId?: string
  assetId?: string
  sequence: number
  seconds: string
  savedSeconds: string
  versionId: string
  sourceVersionId?: string
  fileName: string
  marker: string
  label: string
  contentType: string
  byteSize: number
  width: number
  height: number
  sha256?: string
  pts?: string
  isHistorical: boolean
}

export type RevisionDraftState = {
  body: string
  targetRevision: number
  targetFlowVersion: number
  attachments: DraftAttachmentItem[]
}
