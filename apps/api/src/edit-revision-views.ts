import { lookView } from './animation-views.js'
import { supportsPatchFrames } from './edit-revision-frames.js'
import { annotationForFlow } from './edit-revision/annotations.js'
import type { AnimationRenderRecord } from './animation/types.js'
import type { ApprovalRecord, EditApprovalFlowRecord } from './edit-approval/types.js'
import type { EditAnnotationRecord, EditPatchRecord, EditRevisionRecord } from './edit-revision/types.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import type { TemplateSummary } from './templates/types.js'

export type RenderWithPlayback = {
  record: AnimationRenderRecord
  playbackUrl: string | null
}

export type FrameJobViewItem = {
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

export type AssetOptionView = {
  assetId: string
  versionId: string
  name: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  versionNumber: number
}

function approvalSummary(record: ApprovalRecord): Record<string, unknown> {
  return {
    id: record.id,
    stage: record.stage,
    decision: record.decision,
    version: record.version,
    actorUserId: record.actorUserId,
    decidedAt: record.decidedAt,
    snapshotDigest: record.snapshotDigest,
    reason: record.reason,
    status: record.status,
    invalidationReason: record.invalidationReason,
    invalidatedAtVersion: record.invalidatedAtVersion,
  }
}

function renderSummary(entry: RenderWithPlayback): Record<string, unknown> {
  const { record, playbackUrl } = entry
  return {
    renderId: record.id,
    snapshotId: record.snapshotId,
    mode: record.mode,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    width: record.manifest.output.width,
    height: record.manifest.output.height,
    fps: record.manifest.output.fps,
    frames: record.manifest.output.frames,
    durationSeconds: record.manifest.output.frames / Math.max(1, record.manifest.output.fps),
    verificationOk: record.verification.ok,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    playbackUrl,
  }
}

function annotationView(
  record: EditAnnotationRecord,
  previewUrls: ReadonlyMap<string, string>,
): Record<string, unknown> {
  return {
    id: record.id,
    editFlowId: record.editFlowId,
    targetRevision: record.targetRevision,
    targetFlowVersion: record.targetFlowVersion,
    targetSnapshotId: record.targetSnapshotId,
    targetSnapshotDigest: record.targetSnapshotDigest,
    body: record.body,
    attachments: record.attachments.map((att) => ({
      ...att,
      previewUrl: previewUrls.get(att.id) ?? null,
    })),
    historicalOnly: record.historicalOnly,
    conflictResolution: record.conflictResolution,
    status: record.status,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedByUserId: record.updatedByUserId,
    updatedAt: record.updatedAt,
  }
}

function patchView(record: EditPatchRecord): Record<string, unknown> {
  return {
    id: record.id,
    editFlowId: record.editFlowId,
    baseRevision: record.baseRevision,
    baseFlowVersion: record.baseFlowVersion,
    baseSnapshotId: record.baseSnapshotId,
    baseSnapshotDigest: record.baseSnapshotDigest,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateSnapshotHash: record.templateSnapshotHash,
    prompt: record.prompt,
    annotationIds: record.annotationIds,
    idempotencyKey: record.idempotencyKey,
    modelProfileKey: record.modelProfileKey,
    modelInvocation: record.modelInvocation,
    operations: record.operations,
    diff: record.diff,
    previewSnapshot: record.previewSnapshot,
    summary: record.summary,
    status: record.status,
    decisionReason: record.decisionReason,
    appliedRevision: record.appliedRevision,
    appliedFlowVersion: record.appliedFlowVersion,
    appliedSnapshotId: record.appliedSnapshotId,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    decidedByUserId: record.decidedByUserId,
    decidedAt: record.decidedAt,
  }
}

function revisionView(
  record: EditRevisionRecord,
  renders: readonly RenderWithPlayback[],
  approvals: readonly ApprovalRecord[],
): Record<string, unknown> {
  const matchedRenders = renders.filter((entry) => entry.record.snapshotId === record.animationSnapshotId)
  const matchedApprovals = approvals.filter(
    (approval) =>
      approval.version === record.flowVersion || approval.invalidatedAtVersion === record.flowVersion + 1,
  )
  return {
    id: record.id,
    revision: record.revision,
    parentRevision: record.parentRevision,
    action: record.action,
    sourcePatchId: record.sourcePatchId,
    restoredFromRevision: record.restoredFromRevision,
    flowVersion: record.flowVersion,
    animationSnapshotId: record.animationSnapshotId,
    animationSnapshotDigest: record.animationSnapshotDigest,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateSnapshotHash: record.templateSnapshotHash,
    assetId: record.assetId,
    assetVersionId: record.assetVersionId,
    assetSha256: record.assetSha256,
    assetFileName: record.assetFileName,
    recipe: record.recipe.look ? { ...record.recipe, look: lookView(record.recipe.look) } : record.recipe,
    summary: record.summary,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    renders: matchedRenders.map(renderSummary),
    approvals: matchedApprovals.map(approvalSummary),
  }
}

function modelProfileView(profile: ModelCapabilityView): Record<string, unknown> {
  return {
    profileKey: profile.profileKey,
    displayName: profile.displayName,
    purpose: profile.purpose,
    available: profile.available,
    supportsFrames: supportsPatchFrames(profile),
    unavailableReason: profile.unavailableReason,
    configVersion: profile.configVersion,
  }
}

import { displayChoices } from './edit-approval/display.js'
function layoutChoices(flow: EditApprovalFlowRecord) {
  if (flow.stage !== 'screenshots') return {}
  return { layoutChoices: displayChoices(flow.state) }
}

export function workspaceView(input: {
  flow: EditApprovalFlowRecord
  revisions: readonly EditRevisionRecord[]
  annotations: readonly EditAnnotationRecord[]
  patches: readonly EditPatchRecord[]
  renders: readonly RenderWithPlayback[]
  samplePlaybackUrl: string | null
  finalPlaybackUrl: string | null
  attachmentPreviews: ReadonlyMap<string, string>
  completedFrameJobs: readonly FrameJobViewItem[]
  availableAssets: readonly AssetOptionView[]
  templates: readonly TemplateSummary[]
  modelProfiles: readonly ModelCapabilityView[]
  selectedPatchProfileKey: string | undefined
}): Record<string, unknown> {
  const { flow } = input
  const revisionViews = input.revisions.map((rev) => revisionView(rev, input.renders, flow.state.approvals))
  return {
    edit: {
      editId: flow.id,
      title: flow.state.title,
      stage: flow.stage,
      version: flow.version,
      screenshotMode: flow.screenshotMode,
      ...layoutChoices(flow),
      animationSnapshotId: flow.animationSnapshotId,
      animationSnapshotDigest: flow.animationSnapshotDigest,
      proposalId: flow.proposalId,
      proposalRevision: flow.proposalRevision,
      samplePlaybackUrl: input.samplePlaybackUrl,
      finalPlaybackUrl: input.finalPlaybackUrl,
    },
    currentRevision: revisionViews.at(-1),
    revisions: revisionViews,
    annotations: input.annotations.map((ann) =>
      annotationView(annotationForFlow(ann, flow.version), input.attachmentPreviews),
    ),
    patches: input.patches.map(patchView),
    completedFrameJobs: input.completedFrameJobs,
    availableAssets: input.availableAssets,
    templates: input.templates.map((tpl) => ({
      templateId: tpl.templateId,
      name: tpl.name,
      latestVersion: tpl.latestVersion,
      status: tpl.status,
    })),
    patchInputVersion: 2,
    patchVisionVersion: 1,
    modelProfiles: input.modelProfiles.map(modelProfileView),
    selectedPatchProfileKey:
      input.selectedPatchProfileKey === undefined
        ? null
        : (input.modelProfiles.find((p) => p.available && p.profileKey === input.selectedPatchProfileKey)
            ?.profileKey ?? ''),
    approvals: flow.state.approvals.map(approvalSummary),
  }
}
