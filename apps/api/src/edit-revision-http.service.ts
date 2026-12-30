import { EditRevisionLayoutService } from './edit-revision-layout.service.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import type { EditApprovalHttpScope, EditApprovalRoute } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionAnnotationsService } from './edit-revision-annotations.service.js'
import { EditRevisionContextService } from './edit-revision-context.service.js'
import { EditRevisionPatchesService } from './edit-revision-patches.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { type RenderWithPlayback, workspaceView } from './edit-revision-views.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type { EditRevisionRecord } from './edit-revision/types.js'

@Injectable()
export class EditRevisionHttpService {
  constructor(
    @Inject(EditRevisionLayoutService) private readonly layout: EditRevisionLayoutService,
    @Inject(EditRevisionContextService) private readonly context: EditRevisionContextService,
    @Inject(EditRevisionAnnotationsService) private readonly annotations: EditRevisionAnnotationsService,
    @Inject(EditRevisionPatchesService) private readonly patches: EditRevisionPatchesService,
    @Inject(EditRevisionResourcesService) private readonly resources: EditRevisionResourcesService,
  ) {}

  private async loadFlow(scope: EditApprovalHttpScope, editId: string): Promise<EditApprovalFlowRecord> {
    const store = await this.resources.approvalDb.store()
    const flow = await store.findFlow(editApprovalScopeOf(scope), editId)
    if (!flow) throw new EditRevisionError('EDIT_REVISION_FLOW_NOT_FOUND', '关联的审批流程不存在或无权访问')
    await this.resources.approvalBinding.authorizeOriginal(scope, flow).catch(() => {
      throw new EditRevisionError('EDIT_REVISION_FLOW_NOT_FOUND', '原片版本或项目引用已失效')
    })
    return flow
  }

  private async ensureRevisions(
    scope: EditApprovalHttpScope,
    flow: EditApprovalFlowRecord,
  ): Promise<EditRevisionRecord[]> {
    const revStore = await this.context.store()
    const existing = await revStore.listRevisions(editApprovalScopeOf(scope), flow.id)
    if (existing.length > 0) return existing
    const animStore = await this.resources.animations.store()
    const snapshot = await animStore.findSnapshot(editApprovalScopeOf(scope), flow.animationSnapshotId)
    if (!snapshot) throw new EditRevisionError('EDIT_REVISION_FLOW_NOT_FOUND', '关联的动画快照不存在')
    const payload = snapshot.snapshot
    const asset = payload.input.asset
    const initial: EditRevisionRecord = {
      id: `ere_${randomUUID()}`,
      scope: editApprovalScopeOf(scope),
      editFlowId: flow.id,
      revision: 1,
      parentRevision: null,
      action: 'initial',
      sourcePatchId: null,
      restoredFromRevision: null,
      flowVersion: flow.version,
      animationSnapshotId: snapshot.id,
      animationSnapshotDigest: snapshot.snapshotDigest,
      templateId: payload.template.templateId,
      templateVersion: payload.template.version,
      templateSnapshotHash: payload.template.snapshotHash,
      assetId: asset.assetId,
      assetVersionId: asset.versionId,
      assetSha256: asset.sha256,
      assetFileName: asset.fileName,
      recipe: {
        title: payload.title,
        effect: payload.effect,
        fontFamily: payload.font.family,
        audioMode: payload.look?.original ? 'source' : payload.audio.mode,
        timeline: payload.timeline,
        ...(payload.look ? { look: payload.look } : {}),
        inputAsset: {
          assetId: asset.assetId,
          versionId: asset.versionId,
          fileName: asset.fileName,
          sha256: asset.sha256,
          byteSize: asset.byteSize,
          contentType: asset.contentType,
        },
      },
      summary: '初始修订（源自 CY-006 审批流程）',
      createdByUserId: flow.createdByUserId,
      createdAt: flow.createdAt,
    }
    try {
      return [await revStore.createRevision(initial)]
    } catch {
      const raced = await revStore.listRevisions(editApprovalScopeOf(scope), flow.id)
      if (raced.length > 0) return raced
      throw new EditRevisionError('EDIT_REVISION_FLOW_NOT_FOUND', '初始化修订失败')
    }
  }

  private async loadRenders(
    scope: EditApprovalHttpScope,
    revisions: readonly EditRevisionRecord[],
  ): Promise<RenderWithPlayback[]> {
    const animStore = await this.resources.animations.store()
    const snapshotIds = [...new Set(revisions.map((rev) => rev.animationSnapshotId))]
    const results: RenderWithPlayback[] = []
    for (const snapshotId of snapshotIds) {
      const list = await animStore.listRenders(editApprovalScopeOf(scope), snapshotId)
      for (const record of list) {
        const playbackUrl = await this.annotations.playbackUrlOf(scope, record.outputVersionId)
        results.push({ record, playbackUrl })
      }
    }
    return results
  }

  private async buildWorkspace(
    scope: EditApprovalHttpScope,
    editId: string,
    extra: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const flow = await this.loadFlow(scope, editId)
    const revisions = await this.ensureRevisions(scope, flow)
    const revStore = await this.context.store()
    const annotations = await revStore.listAnnotations(editApprovalScopeOf(scope), flow.id)
    const patches = await revStore.listPatches(editApprovalScopeOf(scope), flow.id)
    const renders = await this.loadRenders(scope, revisions)
    const samplePlaybackUrl = flow.state.sample
      ? await this.annotations.playbackUrlOf(scope, flow.state.sample.outputVersionId)
      : null
    const finalPlaybackUrl = flow.state.final
      ? await this.annotations.playbackUrlOf(scope, flow.state.final.outputVersionId)
      : null
    const tplStore = await this.resources.templates.store()
    const templates = await tplStore.list({
      scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'cy' },
      kind: 'editing-style',
      includeRetired: false,
    })
    const [attachmentPreviews, completedFrameJobs, availableAssets, modelProfiles, selection] =
      await Promise.all([
        this.annotations.resolveAttachmentPreviews(scope, annotations),
        this.annotations.listCompletedFrameJobs(scope),
        this.resources.listAvailableAssets(scope),
        this.patches.listProfiles(scope),
        this.context.patchSelection(scope),
      ])
    return {
      status: 'ok',
      ...extra,
      workspace: workspaceView({
        flow,
        revisions,
        annotations,
        patches,
        renders,
        samplePlaybackUrl,
        finalPlaybackUrl,
        attachmentPreviews,
        completedFrameJobs,
        availableAssets,
        templates,
        modelProfiles,
        selectedPatchProfileKey: selection?.profileKey,
      }),
    }
  }

  private active(
    route: EditApprovalRoute,
    editId: string,
    action: string,
    writable: boolean,
    operation: (scope: EditApprovalHttpScope) => Promise<AccessResult>,
  ) {
    return this.context.run(route, action, writable, async (scope) => {
      const store = await this.resources.approvalDb.store()
      return store.activity(editId, () => operation(scope))
    })
  }

  getWorkspace(route: EditApprovalRoute, editId: string): Promise<AccessResult> {
    return this.active(route, editId, 'read_edit_revisions', false, async (scope) => ({
      status: 200,
      body: await this.buildWorkspace(scope, editId),
    }))
  }

  layoutPreview(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.active(route, editId, 'generate_edit_patch', true, async (scope) => ({
      status: 200,
      body: await this.layout.prepare({ scope, route, flow: await this.loadFlow(scope, editId) }, body),
    }))
  }

  createAnnotation(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.active(route, editId, 'create_edit_annotation', true, async (scope) => {
      const started = Date.now()
      const flow = await this.loadFlow(scope, editId)
      const revisions = await this.ensureRevisions(scope, flow)
      const saved = await this.annotations.create({
        scope,
        flow,
        current: revisions.at(-1)!,
        body,
        started,
      })
      return {
        status: 201,
        body: await this.buildWorkspace(scope, editId, { annotationId: saved.id }),
      }
    })
  }

  removeAttachment(
    route: EditApprovalRoute,
    editId: string,
    annotationId: string,
    attachmentId: string,
  ): Promise<AccessResult> {
    return this.active(route, editId, 'remove_edit_annotation_attachment', true, async (scope) => {
      const started = Date.now()
      await this.loadFlow(scope, editId)
      await this.annotations.removeAttachment({
        scope,
        editFlowId: editId,
        annotationId,
        attachmentId,
        started,
      })
      return { status: 200, body: await this.buildWorkspace(scope, editId) }
    })
  }

  generatePatch(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.active(route, editId, 'generate_edit_patch', true, async (scope) => {
      const started = Date.now()
      const flow = await this.loadFlow(scope, editId)
      const revisions = await this.ensureRevisions(scope, flow)
      const outcome = await this.patches.generate({
        route,
        scope,
        flow,
        current: revisions.at(-1)!,
        body,
        started,
      })
      return {
        status: outcome.replayed ? 200 : 201,
        body: await this.buildWorkspace(scope, editId, {
          replayed: outcome.replayed,
          patchId: outcome.patch.id,
        }),
      }
    })
  }

  rejectPatch(
    route: EditApprovalRoute,
    editId: string,
    patchId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.active(route, editId, 'reject_edit_patch', true, async (scope) => {
      const started = Date.now()
      await this.loadFlow(scope, editId)
      await this.patches.reject({ scope, editFlowId: editId, patchId, body, started })
      return { status: 200, body: await this.buildWorkspace(scope, editId) }
    })
  }

  applyPatch(
    route: EditApprovalRoute,
    editId: string,
    patchId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.active(route, editId, 'apply_edit_patch', true, async (scope) => {
      const started = Date.now()
      const flow = await this.loadFlow(scope, editId)
      const revisions = await this.ensureRevisions(scope, flow)
      const outcome = await this.patches.apply({
        scope,
        flow,
        current: revisions.at(-1)!,
        patchId,
        body,
        started,
      })
      return {
        status: 200,
        body: await this.buildWorkspace(scope, editId, {
          appliedRevision: outcome.revision.revision,
          patchId: outcome.patch.id,
        }),
      }
    })
  }

  undoRevision(route: EditApprovalRoute, editId: string, body: unknown): Promise<AccessResult> {
    return this.active(route, editId, 'undo_edit_revision', true, async (scope) => {
      const started = Date.now()
      const flow = await this.loadFlow(scope, editId)
      const revisions = await this.ensureRevisions(scope, flow)
      const outcome = await this.patches.undo({ scope, flow, revisions, body, started })
      return {
        status: 200,
        body: await this.buildWorkspace(scope, editId, {
          restoredRevision: outcome.revision.revision,
        }),
      }
    })
  }
}
