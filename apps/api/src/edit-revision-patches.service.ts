import { isDeepStrictEqual } from 'node:util'
import { Inject, Injectable } from '@nestjs/common'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionContextService } from './edit-revision-context.service.js'
import { EditRevisionModelService } from './edit-revision-model.service.js'
import {
  revisionEditOf,
  buildAppliedRevisionRecord,
  buildPatchPreviewRecord,
  buildUndoRevisionRecord,
} from './edit-revision-patch-helpers.js'
import { claimPatchApplied, releaseClaimedPatch } from './edit-revision-patch-claims.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionError } from './edit-revision/errors.js'
import {
  parseApplyPatchBody,
  parseGeneratePatchBody,
  patchInputVersion,
  parseRejectPatchBody,
  parseUndoRevisionBody,
  type ApplyPatchBody,
  type GeneratePatchBody,
} from './edit-revision/input.js'
import {
  applyOperationsToDraft,
  assertCanUndo,
  assertSelectedAsset,
  assertRevisionFresh,
  computeRecipePatchDiff,
  parseRecipePatchOutput,
} from './edit-revision/patches.js'
import type { EditPatchRecord, EditRevisionRecord } from './edit-revision/types.js'
import { requestDigestOf } from './observability-records.js'

function requestedReplacement(patch: EditPatchRecord): GeneratePatchBody['replacementAsset'] {
  if (patch.modelInvocation.replacementAsset !== undefined) return patch.modelInvocation.replacementAsset
  const op = patch.operations.find((item) => item.op === 'replace_asset')
  return op ? { assetId: op.assetId, versionId: op.versionId } : null
}

@Injectable()
export class EditRevisionPatchesService {
  constructor(
    @Inject(EditRevisionContextService) private readonly context: EditRevisionContextService,
    @Inject(EditRevisionModelService) private readonly model: EditRevisionModelService,
    @Inject(EditRevisionResourcesService) private readonly resources: EditRevisionResourcesService,
  ) {}

  private replayOrConflict(
    existing: EditPatchRecord,
    request: GeneratePatchBody,
  ): { replayed: true; patch: EditPatchRecord } {
    const original: GeneratePatchBody = {
      prompt: existing.prompt,
      templateId: existing.templateId,
      templateVersion: existing.templateVersion,
      profileKey: existing.modelProfileKey,
      parameters: existing.modelInvocation.parameters,
      annotationIds: existing.annotationIds,
      expectedRevision: existing.baseRevision,
      expectedFlowVersion: existing.baseFlowVersion,
      idempotencyKey: existing.idempotencyKey,
      replacementAsset: requestedReplacement(existing),
    }
    if (!isDeepStrictEqual(original, request)) {
      throw new EditRevisionError('EDIT_REVISION_PATCH_CONFLICT', '幂等键对应不同的补丁生成请求')
    }
    return { replayed: true, patch: existing }
  }

  private async resolveModelPatchInput(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    parsed: GeneratePatchBody,
  ) {
    const store = await this.context.store()
    const template = await this.resources.resolveTemplate(scope, parsed.templateId, parsed.templateVersion)
    const replacement = parsed.replacementAsset
      ? await this.resources.resolveImageAsset(scope, parsed.replacementAsset)
      : null
    const allAnnotations = await store.listAnnotations(editApprovalScopeOf(scope), flow.id)
    const byId = new Map(allAnnotations.map((entry) => [entry.id, entry]))
    const selected = parsed.annotationIds.map((id) => {
      const entry = byId.get(id)
      if (!entry) throw new EditRevisionError('EDIT_REVISION_ANNOTATION_NOT_FOUND', '批注不存在或无权访问')
      return entry
    })
    return { template, replacement, selected }
  }

  private async invokeAndBuildPatch(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    current: EditRevisionRecord,
    parsed: GeneratePatchBody,
    inputVersion: 1 | 2,
  ): Promise<EditPatchRecord> {
    const { template, replacement, selected } = await this.resolveModelPatchInput(scope, flow, parsed)
    const generated = await this.model.generatePatch({
      scope: editApprovalScopeOf(scope),
      editFlowId: flow.id,
      userId: scope.userId,
      profileKey: parsed.profileKey,
      parameters: parsed.parameters,
      requestKey: parsed.idempotencyKey,
      inputVersion,
      edit: revisionEditOf(flow),
      prompt: parsed.prompt,
      revision: current,
      template: {
        templateId: template.templateId,
        version: template.version,
        snapshotHash: template.snapshotHash,
        name: template.name,
      },
      annotations: selected,
      replacementAsset: replacement
        ? { assetId: replacement.assetId, versionId: replacement.versionId, fileName: replacement.fileName }
        : null,
    })
    assertSelectedAsset(generated.patch.operations, parsed.replacementAsset)
    const replaceOp = generated.patch.operations.find((op) => op.op === 'replace_asset')
    const effectiveAsset = replaceOp
      ? await this.resources.resolveImageAsset(scope, {
          assetId: replaceOp.assetId,
          versionId: replaceOp.versionId,
        })
      : undefined
    const diff = computeRecipePatchDiff(current.recipe, generated.patch.operations, effectiveAsset)
    if (diff.length === 0)
      throw new EditRevisionError('EDIT_REVISION_PATCH_NO_CHANGE', '补丁未产生任何配方变更')
    const draft = applyOperationsToDraft(current.recipe, generated.patch.operations, effectiveAsset)
    return buildPatchPreviewRecord({
      scope,
      flow,
      current,
      template,
      prompt: parsed.prompt,
      annotationIds: selected.map((e) => e.id),
      idempotencyKey: parsed.idempotencyKey,
      profileKey: parsed.profileKey,
      invocation: { ...generated.invocation, replacementAsset: parsed.replacementAsset },
      operations: generated.patch.operations,
      diff,
      draft,
      summary: generated.patch.summary,
      now: new Date().toISOString(),
    })
  }

  async generate(input: {
    scope: EditApprovalHttpScope
    flow: EditApprovalFlowRecord
    current: EditRevisionRecord
    body: unknown
    started: number
  }): Promise<{ replayed: boolean; patch: EditPatchRecord }> {
    const { scope, flow, current, body, started } = input
    const parsed = parseGeneratePatchBody(body, await this.context.patchSelection(scope))
    const store = await this.context.store()
    const findExisting = () =>
      store.findPatchByIdempotency(editApprovalScopeOf(scope), flow.id, parsed.idempotencyKey)
    const existing = await findExisting()
    if (existing) return this.replayOrConflict(existing, parsed)
    assertRevisionFresh({ revision: current.revision, flowVersion: flow.version }, parsed)
    const preview = await this.invokeAndBuildPatch(scope, flow, current, parsed, patchInputVersion(body))
    let saved: EditPatchRecord
    try {
      saved = await store.createPatch(preview)
    } catch (error) {
      // 两个会话可能同时读到空记录，按流程与幂等键回读唯一胜出的预览。
      const winner = await findExisting()
      if (!winner) throw error
      return this.replayOrConflict(winner, parsed)
    }
    await this.context.audit(scope, 'generate_edit_patch', {
      resourceType: 'edit_patch',
      resourceId: saved.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: {
        editFlowId: flow.id,
        patchId: saved.id,
        baseRevision: saved.baseRevision,
        templateId: saved.templateId,
        templateVersion: saved.templateVersion,
        profileKey: saved.modelProfileKey,
        invocationId: saved.modelInvocation.invocationId,
        diffFields: saved.diff.map((entry) => entry.field),
      },
    })
    return { replayed: false, patch: saved }
  }

  async reject(input: {
    scope: EditApprovalHttpScope
    editFlowId: string
    patchId: string
    body: unknown
    started: number
  }): Promise<EditPatchRecord> {
    const { scope, editFlowId, patchId, body, started } = input
    const parsed = parseRejectPatchBody(body)
    const store = await this.context.store()
    const patch = await store.findPatch(editApprovalScopeOf(scope), editFlowId, patchId)
    if (!patch) throw new EditRevisionError('EDIT_REVISION_PATCH_NOT_FOUND', '配方补丁不存在或无权访问')
    if (patch.status !== 'preview') {
      throw new EditRevisionError('EDIT_REVISION_PATCH_STATE_INVALID', '当前补丁已处理，不能再驳回')
    }
    const now = new Date().toISOString()
    const ok = await store.updatePatchStatus({
      scope: editApprovalScopeOf(scope),
      editFlowId,
      patchId,
      expectedStatus: 'preview',
      data: {
        status: 'rejected',
        decisionReason: parsed.reason,
        decidedByUserId: scope.userId,
        decidedAt: now,
        updatedAt: now,
      },
    })
    if (!ok) throw new EditRevisionError('EDIT_REVISION_PATCH_STATE_INVALID', '补丁状态已变化，请刷新')
    await this.context.audit(scope, 'reject_edit_patch', {
      resourceType: 'edit_patch',
      resourceId: patchId,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: { editFlowId, patchId, reason: parsed.reason },
    })
    return {
      ...patch,
      status: 'rejected',
      decisionReason: parsed.reason,
      decidedByUserId: scope.userId,
      decidedAt: now,
      updatedAt: now,
    }
  }

  private async loadApplicablePatch(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    current: EditRevisionRecord,
    patchId: string,
    parsed: ApplyPatchBody,
  ): Promise<EditPatchRecord> {
    assertRevisionFresh({ revision: current.revision, flowVersion: flow.version }, parsed)
    const store = await this.context.store()
    const patch = await store.findPatch(editApprovalScopeOf(scope), flow.id, patchId)
    if (!patch) throw new EditRevisionError('EDIT_REVISION_PATCH_NOT_FOUND', '配方补丁不存在或无权访问')
    if (patch.status !== 'preview') {
      throw new EditRevisionError('EDIT_REVISION_PATCH_STATE_INVALID', '当前补丁已处理或已失效，不能应用')
    }
    assertRevisionFresh(
      { revision: current.revision, flowVersion: flow.version },
      { expectedRevision: patch.baseRevision, expectedFlowVersion: patch.baseFlowVersion },
    )
    parseRecipePatchOutput({ summary: patch.summary, operations: patch.operations })
    assertSelectedAsset(patch.operations, patch.modelInvocation.replacementAsset)
    return patch
  }

  private async prepareAppliedRevision(
    scope: EditApprovalHttpScope,
    current: EditRevisionRecord,
    patch: EditPatchRecord,
    now: string,
  ) {
    const replaceOp = patch.operations.find((op) => op.op === 'replace_asset')
    const resolvedAsset = replaceOp
      ? await this.resources.resolveImageAsset(scope, {
          assetId: replaceOp.assetId,
          versionId: replaceOp.versionId,
        })
      : current.recipe.inputAsset
    const draft = applyOperationsToDraft(current.recipe, patch.operations, resolvedAsset)
    const baseTemplate = await this.resources.resolveTemplate(scope, patch.templateId, patch.templateVersion)
    const nextTemplate = await this.resources.ensureTemplateVersion(scope, baseTemplate, draft.title)
    const { snapshotPayload, storedSnapshot } = await this.resources.createAnimationSnapshot(
      scope,
      nextTemplate,
      draft,
      now,
    )
    return { draft, nextTemplate, snapshotPayload, storedSnapshot }
  }

  private async commitAppliedRevision(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
    current: EditRevisionRecord,
    patch: EditPatchRecord,
    note: string | null,
  ) {
    const now = new Date().toISOString()
    const store = await this.context.store()
    const prepared = await this.prepareAppliedRevision(scope, current, patch, now)
    const appliedPatch = await claimPatchApplied({
      store,
      scope,
      flowId: flow.id,
      flowVersion: flow.version,
      currentRevision: current.revision,
      patch,
      snapshotId: prepared.storedSnapshot.id,
      note,
      now,
    })
    let savedFlow: EditApprovalFlowRecord
    try {
      savedFlow = await this.resources.reviseLinkedFlow(scope, flow, prepared.storedSnapshot.id, now)
    } catch (error) {
      await releaseClaimedPatch({ store, scope, flowId: flow.id, patchId: patch.id, now })
      throw error
    }
    const savedRevision = await store.createRevision(
      buildAppliedRevisionRecord({
        scope,
        flowId: flow.id,
        current,
        patch,
        savedFlowVersion: savedFlow.version,
        storedSnapshot: prepared.storedSnapshot,
        snapshotPayload: prepared.snapshotPayload,
        nextTemplate: prepared.nextTemplate,
        asset: prepared.draft.asset,
        now,
      }),
    )
    await store.supersedeOpenPatches(editApprovalScopeOf(scope), flow.id, current.revision, patch.id, now)
    return { revision: savedRevision, flow: savedFlow, patch: appliedPatch }
  }

  async apply(input: {
    scope: EditApprovalHttpScope
    flow: EditApprovalFlowRecord
    current: EditRevisionRecord
    patchId: string
    body: unknown
    started: number
  }): Promise<{ revision: EditRevisionRecord; patch: EditPatchRecord; flow: EditApprovalFlowRecord }> {
    const { scope, flow, current, patchId, body, started } = input
    const parsed = parseApplyPatchBody(body)
    const patch = await this.loadApplicablePatch(scope, flow, current, patchId, parsed)
    const outcome = await this.commitAppliedRevision(scope, flow, current, patch, parsed.note)
    await this.context.audit(scope, 'apply_edit_patch', {
      resourceType: 'edit_revision',
      resourceId: outcome.revision.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: {
        editFlowId: flow.id,
        patchId: patch.id,
        revision: outcome.revision.revision,
        flowVersion: outcome.flow.version,
        snapshotId: outcome.revision.animationSnapshotId,
        assetVersionId: outcome.revision.assetVersionId,
        templateVersion: outcome.revision.templateVersion,
      },
    })
    return outcome
  }

  async undo(input: {
    scope: EditApprovalHttpScope
    flow: EditApprovalFlowRecord
    revisions: readonly EditRevisionRecord[]
    body: unknown
    started: number
  }): Promise<{ revision: EditRevisionRecord; flow: EditApprovalFlowRecord }> {
    const { scope, flow, revisions, body, started } = input
    const parsed = parseUndoRevisionBody(body)
    const parent = assertCanUndo(revisions, parsed, flow.version)
    const latest = revisions.at(-1)!
    const now = new Date().toISOString()
    const savedFlow = await this.resources.reviseLinkedFlow(scope, flow, parent.animationSnapshotId, now)
    const store = await this.context.store()
    const savedRevision = await store.createRevision(
      buildUndoRevisionRecord({
        scope,
        flowId: flow.id,
        latest,
        parent,
        savedFlowVersion: savedFlow.version,
        reason: parsed.reason,
        now,
      }),
    )
    await store.supersedeOpenPatches(editApprovalScopeOf(scope), flow.id, latest.revision, null, now)
    await this.context.audit(scope, 'undo_edit_revision', {
      resourceType: 'edit_revision',
      resourceId: savedRevision.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: {
        editFlowId: flow.id,
        revision: savedRevision.revision,
        undoneRevision: latest.revision,
        restoredFromRevision: parent.revision,
        flowVersion: savedFlow.version,
        reason: parsed.reason,
      },
    })
    return { revision: savedRevision, flow: savedFlow }
  }
}
