import { randomUUID } from 'node:crypto'
import { snapshotDigestOf } from './animation/snapshot.js'
import type { AnimationSnapshotPayload, AnimationTemplateDocument } from './animation/types.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import type { PatchDraft } from './edit-revision/patches.js'
import type {
  EditPatchRecord,
  EditRevisionRecord,
  PatchModelTrace,
  RecipePatchDiffEntry,
  RecipePatchOperation,
} from './edit-revision/types.js'
import type { TemplateVersion } from './templates/types.js'

export function revisionEditOf(flow: EditApprovalFlowRecord) {
  const commands = { screenshots: 'revise-layout', sample: 'revise-sample', final: 'revise-final' } as const
  return {
    command: commands[flow.stage],
    flowVersion: flow.version,
    slot: flow.state.screenshotSnapshot?.layout?.slot ?? null,
    outputVersionId: flow.stage === 'screenshots' ? null : (flow.state[flow.stage]?.outputVersionId ?? null),
  }
}

export function buildPatchPreviewRecord(input: {
  scope: EditApprovalHttpScope
  flow: EditApprovalFlowRecord
  current: EditRevisionRecord
  template: TemplateVersion
  prompt: string
  annotationIds: string[]
  idempotencyKey: string
  profileKey: string
  invocation: PatchModelTrace
  operations: RecipePatchOperation[]
  diff: RecipePatchDiffEntry[]
  draft: PatchDraft
  summary: string
  now: string
}): EditPatchRecord {
  const { scope, flow, current, template, draft, now } = input
  const previewDoc = { ...(template.snapshot as AnimationTemplateDocument), title: draft.title }
  const previewDigest = snapshotDigestOf({
    templateId: template.templateId,
    templateVersion: template.version,
    title: draft.title,
    output: draft.output,
    asset: draft.asset,
    snapshot: previewDoc,
    ...(draft.look ? { look: draft.look } : {}),
  })
  return {
    id: `erp_${randomUUID()}`,
    scope: editApprovalScopeOf(scope),
    editFlowId: flow.id,
    baseRevision: current.revision,
    baseFlowVersion: flow.version,
    baseSnapshotId: current.animationSnapshotId,
    baseSnapshotDigest: current.animationSnapshotDigest,
    templateId: template.templateId,
    templateVersion: template.version,
    templateSnapshotHash: template.snapshotHash,
    prompt: input.prompt,
    annotationIds: input.annotationIds,
    idempotencyKey: input.idempotencyKey,
    modelProfileKey: input.profileKey,
    modelInvocation: input.invocation,
    operations: input.operations,
    diff: input.diff,
    previewSnapshot: { title: draft.title, output: draft.output, asset: draft.asset, previewDigest },
    summary: input.summary,
    status: 'preview',
    decisionReason: null,
    appliedRevision: null,
    appliedFlowVersion: null,
    appliedSnapshotId: null,
    createdByUserId: scope.userId,
    createdAt: now,
    decidedByUserId: null,
    decidedAt: null,
    updatedAt: now,
  }
}

export function buildAppliedRevisionRecord(input: {
  scope: EditApprovalHttpScope
  flowId: string
  current: EditRevisionRecord
  patch: EditPatchRecord
  savedFlowVersion: number
  storedSnapshot: { id: string; snapshotDigest: string }
  snapshotPayload: AnimationSnapshotPayload
  nextTemplate: TemplateVersion
  asset: PatchDraft['asset']
  now: string
}): EditRevisionRecord {
  const { scope, current, patch, storedSnapshot, snapshotPayload, nextTemplate, asset } = input
  return {
    id: `ere_${randomUUID()}`,
    scope: editApprovalScopeOf(scope),
    editFlowId: input.flowId,
    revision: current.revision + 1,
    parentRevision: current.revision,
    action: 'patch_apply',
    sourcePatchId: patch.id,
    restoredFromRevision: null,
    flowVersion: input.savedFlowVersion,
    animationSnapshotId: storedSnapshot.id,
    animationSnapshotDigest: storedSnapshot.snapshotDigest,
    templateId: nextTemplate.templateId,
    templateVersion: nextTemplate.version,
    templateSnapshotHash: nextTemplate.snapshotHash,
    assetId: asset.assetId,
    assetVersionId: asset.versionId,
    assetSha256: asset.sha256,
    assetFileName: asset.fileName,
    recipe: {
      title: snapshotPayload.title,
      effect: snapshotPayload.effect,
      fontFamily: snapshotPayload.font.family,
      audioMode: snapshotPayload.look?.original ? 'source' : snapshotPayload.audio.mode,
      timeline: snapshotPayload.timeline,
      ...(snapshotPayload.look ? { look: snapshotPayload.look } : {}),
      inputAsset: asset,
    },
    summary: patch.summary,
    createdByUserId: scope.userId,
    createdAt: input.now,
  }
}

export function buildUndoRevisionRecord(input: {
  scope: EditApprovalHttpScope
  flowId: string
  latest: EditRevisionRecord
  parent: EditRevisionRecord
  savedFlowVersion: number
  reason: string
  now: string
}): EditRevisionRecord {
  const { scope, latest, parent } = input
  return {
    id: `ere_${randomUUID()}`,
    scope: editApprovalScopeOf(scope),
    editFlowId: input.flowId,
    revision: latest.revision + 1,
    parentRevision: latest.revision,
    action: 'undo',
    sourcePatchId: null,
    restoredFromRevision: parent.revision,
    flowVersion: input.savedFlowVersion,
    animationSnapshotId: parent.animationSnapshotId,
    animationSnapshotDigest: parent.animationSnapshotDigest,
    templateId: parent.templateId,
    templateVersion: parent.templateVersion,
    templateSnapshotHash: parent.templateSnapshotHash,
    assetId: parent.assetId,
    assetVersionId: parent.assetVersionId,
    assetSha256: parent.assetSha256,
    assetFileName: parent.assetFileName,
    recipe: parent.recipe,
    summary: `撤销 R${latest.revision}，恢复 R${parent.revision}：${input.reason}`,
    createdByUserId: scope.userId,
    createdAt: input.now,
  }
}
