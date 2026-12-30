import type {
  AnimationLook,
  AnimationImageType,
  AnimationScope,
  AnimationTimeline,
} from '../animation/types.ts'
import type { ModelUsageView } from '../mp-005-views.ts'

export type EditRevisionScope = AnimationScope
export type AnnotationAttachmentKind = 'frame_job' | 'player_capture' | 'static'
export type ConflictResolution = 'switch_to_current' | 'keep_historical'
export type AnnotationStatus = 'active' | 'resolved' | 'archived'
export type RevisionAction = 'initial' | 'patch_apply' | 'undo'
export type PatchStatus = 'preview' | 'applied' | 'rejected' | 'superseded'

export type EditAnnotationAttachment = {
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

export type AnnotationAttachmentInput = {
  id: string
  kind: AnnotationAttachmentKind
  frameJobId?: string
  assetId?: string
  seconds: string
  versionId: string
  sourceVersionId?: string
  fileName: string
  contentType: string
  byteSize: number
  width: number
  height: number
  sha256?: string
  pts?: string
}

export type EditAnnotationRecord = {
  id: string
  scope: EditRevisionScope
  editFlowId: string
  targetRevision: number
  targetFlowVersion: number
  targetSnapshotId: string
  targetSnapshotDigest: string
  body: string
  attachments: EditAnnotationAttachment[]
  historicalOnly: boolean
  conflictResolution: ConflictResolution | null
  status: AnnotationStatus
  createdByUserId: string
  createdAt: string
  updatedByUserId: string
  updatedAt: string
}

export type RevisionAssetSnapshot = {
  assetId: string
  versionId: string
  fileName: string
  sha256: string
  byteSize: number
  contentType: AnimationImageType
}

export type RevisionRecipeSnapshot = {
  look?: AnimationLook
  title: string
  effect: string
  fontFamily: string
  audioMode: 'silent' | 'source'
  timeline: AnimationTimeline
  inputAsset: RevisionAssetSnapshot
}

export type EditRevisionRecord = {
  id: string
  scope: EditRevisionScope
  editFlowId: string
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
  recipe: RevisionRecipeSnapshot
  summary: string
  createdByUserId: string
  createdAt: string
}

export type RecipePatchOperation =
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

export type RecipePatchOutput = {
  summary: string
  operations: RecipePatchOperation[]
}

export type RecipePatchDiffEntry = {
  field: string
  label: string
  before: string
  after: string
}

export type PatchPreviewSnapshot = {
  title: string
  output: { width: number; height: number; fps: number; frames: number }
  asset: RevisionAssetSnapshot
  previewDigest: string
}

export type LayoutPreview = { slot: 'A' | 'B' | 'C'; renderId: string; versionId: string; sha256: string }
export type PatchModelTrace = {
  layoutPreview?: LayoutPreview
  includeCurrentFrames?: true
  visionMode?: 'original'
  /** 旧预览未单独记录请求里的替换素材。 */
  replacementAsset?: { assetId: string; versionId: string } | null
  status: string
  invocationId: string
  usageId?: string | null
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  parameters: Record<string, unknown>
  inputDigest: string
  providerRequestId: string | null
  usage: ModelUsageView | null
  error: Record<string, unknown> | null
  replayed: boolean
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type EditPatchRecord = {
  id: string
  scope: EditRevisionScope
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
  modelInvocation: PatchModelTrace
  operations: RecipePatchOperation[]
  diff: RecipePatchDiffEntry[]
  previewSnapshot: PatchPreviewSnapshot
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
  updatedAt: string
}
