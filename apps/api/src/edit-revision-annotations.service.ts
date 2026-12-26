import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AssetDatabaseService } from './asset-database.service.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { EditRevisionContextService } from './edit-revision-context.service.js'
import {
  appendMissingMarkers,
  checkAnnotationVersionConflict,
  prepareAnnotationAttachments,
  removeAttachmentFromAnnotation,
} from './edit-revision/annotations.js'
import { EditRevisionError } from './edit-revision/errors.js'
import { parseCreateAnnotationBody, type AttachmentRequestInput } from './edit-revision/input.js'
import type {
  AnnotationAttachmentInput,
  EditAnnotationRecord,
  EditRevisionRecord,
} from './edit-revision/types.js'
import type { FrameJobViewItem } from './edit-revision-views.js'
import { frameJobRequestOf } from './frame-job-policy.js'
import { isFrameJobTask } from './frame-job-view.js'
import { framePointSavedSeconds } from './frame-attachments.js'
import { TaskDatabaseService } from './task-database.service.js'
import { taskRequestOf } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { AnimationPlatformService } from './animation-platform.service.js'
import { requestDigestOf } from './observability-records.js'

function verifiedFrameOutput(task: TaskRecord): Record<string, unknown> | null {
  if (task.status !== 'succeeded' || !isFrameJobTask(task)) return null
  const output = task.outputJson
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return null
  const out = output as Record<string, unknown>
  const verification = out.verification as Record<string, unknown> | undefined
  const registration = out.registration as Record<string, unknown> | undefined
  if (verification?.verified !== true || registration?.registered !== true) return null
  return out
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback
}

function strOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function frameImageMeta(
  out: Record<string, unknown>,
  sourceWidth: number | undefined,
  sourceHeight: number | undefined,
  fallbackSha256: string,
): { fileName: string; width: number; height: number; byteSize: number; sha256: string } {
  const image = (out.image ?? out) as Record<string, unknown>
  return {
    fileName: strOr(out.fileName, ''),
    width: numOr(image.width, sourceWidth ?? 1280),
    height: numOr(image.height, sourceHeight ?? 720),
    byteSize: numOr(out.byteSize, numOr(image.byteSize, 1024)),
    sha256: strOr(out.sha256, strOr(image.sha256, fallbackSha256)),
  }
}

function frameJobMetaOf(task: TaskRecord): FrameJobViewItem | null {
  const out = verifiedFrameOutput(task)
  if (!out) return null
  const request = taskRequestOf(task.requestJson)
  const { requestPoint } = frameJobRequestOf(request)
  const meta = frameImageMeta(out, request.source.width, request.source.height, task.sourceSha256)
  return {
    jobId: task.id,
    sourceVersionId: task.sourceVersionId,
    fileName: meta.fileName || `${task.sourceVersionId}.mp4`,
    requestedSeconds: framePointSavedSeconds(requestPoint, request.frameContext?.mapping.sourceFirstPts ?? 0),
    pts: String(requestPoint.pts),
    timeBaseNumerator: requestPoint.timeBaseNumerator,
    timeBaseDenominator: requestPoint.timeBaseDenominator,
    width: meta.width,
    height: meta.height,
    byteSize: meta.byteSize,
    sha256: meta.sha256,
    contentType: 'image/jpeg',
    createdAt: task.createdAt.toISOString(),
    previewUrl: null,
  }
}

function currentTargetVersionOf(flow: EditApprovalFlowRecord, current: EditRevisionRecord): string {
  return flow.state.final?.outputVersionId ?? flow.state.sample?.outputVersionId ?? current.assetVersionId
}

@Injectable()
export class EditRevisionAnnotationsService {
  constructor(
    @Inject(EditRevisionContextService) private readonly context: EditRevisionContextService,
    @Inject(TaskDatabaseService) private readonly tasks: TaskDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(AnimationPlatformService) private readonly platform: AnimationPlatformService,
  ) {}

  async listCompletedFrameJobs(scope: EditApprovalHttpScope): Promise<FrameJobViewItem[]> {
    const store = await this.tasks.store()
    const rows = await store.listTasks(editApprovalScopeOf(scope))
    const items: FrameJobViewItem[] = []
    for (const row of rows) {
      const meta = frameJobMetaOf(row)
      if (meta) items.push(meta)
    }
    return items
  }

  private async resolveFrameJobAttachment(
    scope: EditApprovalHttpScope,
    raw: AttachmentRequestInput,
  ): Promise<AnnotationAttachmentInput> {
    if (!raw.frameJobId) {
      throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', 'frame_job 附件缺少 frameJobId')
    }
    const store = await this.tasks.store()
    const task = await store.findTask(editApprovalScopeOf(scope), raw.frameJobId)
    const meta = task ? frameJobMetaOf(task) : null
    if (!meta) {
      throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', '所选取帧任务尚未完成或无权访问')
    }
    return {
      id: raw.id,
      kind: 'frame_job',
      frameJobId: meta.jobId,
      seconds: raw.seconds ?? meta.requestedSeconds,
      versionId: meta.sourceVersionId,
      sourceVersionId: meta.sourceVersionId,
      fileName: meta.fileName,
      contentType: meta.contentType,
      byteSize: meta.byteSize,
      width: meta.width,
      height: meta.height,
      sha256: meta.sha256,
      pts: meta.pts,
    }
  }

  private async assertProjectAssetAccess(scope: EditApprovalHttpScope, assetId: string): Promise<void> {
    const assetStore = await this.assets.store()
    const asset = await assetStore.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
    if (!asset || asset.status !== 'active') {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '附件图片素材不存在或无权访问')
    }
    const ref =
      asset.projectId === scope.projectId
        ? 'active'
        : (await assetStore.referenceFor(scope.projectId, asset.id, scope.workspaceId, scope.ownerNamespace))
            ?.state
    if (ref !== 'active') {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '附件图片素材不存在或无权访问')
    }
  }

  private async resolveAssetAttachment(
    scope: EditApprovalHttpScope,
    raw: AttachmentRequestInput,
  ): Promise<AnnotationAttachmentInput> {
    if (!raw.assetId || !raw.versionId) {
      throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '图片附件缺少 assetId 或 versionId')
    }
    if (raw.width === undefined || raw.height === undefined) {
      throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', '图片附件缺少 width 或 height')
    }
    await this.assertProjectAssetAccess(scope, raw.assetId)
    const assetStore = await this.assets.store()
    const link = await assetStore.versionLinkByPlatformId(
      raw.versionId,
      scope.workspaceId,
      scope.ownerNamespace,
    )
    if (!link || link.assetId !== raw.assetId) {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '附件图片版本不存在或无权访问')
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(link.contentType.toLowerCase())) {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '附件仅支持 PNG、JPEG 或 WebP 图片')
    }
    return {
      id: raw.id,
      kind: raw.kind,
      assetId: raw.assetId,
      seconds: raw.seconds ?? '0.000',
      versionId: link.platformVersionId,
      ...(raw.sourceVersionId === undefined ? {} : { sourceVersionId: raw.sourceVersionId }),
      fileName: link.fileName,
      contentType: link.contentType,
      byteSize: link.byteSize,
      width: raw.width,
      height: raw.height,
      sha256: link.sha256,
    }
  }

  async playbackUrlOf(scope: EditApprovalHttpScope, versionId: string): Promise<string | null> {
    const caller = this.platform.callerOf(scope)
    return this.platform
      .playback(caller, versionId)
      .then((res) => res.url)
      .catch(() => null)
  }

  async resolveAttachmentPreviews(
    scope: EditApprovalHttpScope,
    annotations: readonly EditAnnotationRecord[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>()
    const caller = this.platform.callerOf(scope)
    for (const ann of annotations) {
      for (const att of ann.attachments) {
        if (att.kind === 'frame_job' || !att.assetId) continue
        try {
          const playback = await this.platform.playback(caller, att.versionId)
          map.set(att.id, playback.url)
        } catch {
          // 预览授权暂不可用时不阻断批注读取。
        }
      }
    }
    return map
  }

  private async resolveAttachments(
    scope: EditApprovalHttpScope,
    items: readonly AttachmentRequestInput[],
  ): Promise<AnnotationAttachmentInput[]> {
    const resolved: AnnotationAttachmentInput[] = []
    for (const item of items) {
      resolved.push(
        item.kind === 'frame_job'
          ? await this.resolveFrameJobAttachment(scope, item)
          : await this.resolveAssetAttachment(scope, item),
      )
    }
    return resolved
  }

  private async auditAnnotationCreated(
    scope: EditApprovalHttpScope,
    saved: EditAnnotationRecord,
    body: unknown,
    started: number,
  ): Promise<void> {
    await this.context.audit(scope, 'create_edit_annotation', {
      resourceType: 'edit_annotation',
      resourceId: saved.id,
      requestDigest: requestDigestOf(body),
      durationMs: Date.now() - started,
      resultSummary: {
        editFlowId: saved.editFlowId,
        annotationId: saved.id,
        targetRevision: saved.targetRevision,
        targetFlowVersion: saved.targetFlowVersion,
        historicalOnly: saved.historicalOnly,
        conflictResolution: saved.conflictResolution,
        attachmentCount: saved.attachments.length,
        markers: saved.attachments.map((item) => item.marker),
      },
    })
  }

  async create(input: {
    scope: EditApprovalHttpScope
    flow: EditApprovalFlowRecord
    current: EditRevisionRecord
    body: unknown
    started: number
  }): Promise<EditAnnotationRecord> {
    const { scope, flow, current, body, started } = input
    const parsed = parseCreateAnnotationBody(body)
    const resolved = await this.resolveAttachments(scope, parsed.attachments)
    const attachments = prepareAnnotationAttachments(resolved, currentTargetVersionOf(flow, current))
    const conflict = checkAnnotationVersionConflict({
      targetRevision: parsed.targetRevision,
      targetFlowVersion: parsed.targetFlowVersion,
      currentRevision: current.revision,
      currentFlowVersion: flow.version,
      hasHistoricalAttachment: attachments.some((item) => item.isHistorical),
      conflictResolution: parsed.conflictResolution,
    })
    const now = new Date().toISOString()
    const store = await this.context.store()
    const saved = await store.createAnnotation({
      id: `ean_${randomUUID()}`,
      scope: editApprovalScopeOf(scope),
      editFlowId: flow.id,
      targetRevision: conflict.targetRevision,
      targetFlowVersion: conflict.targetFlowVersion,
      targetSnapshotId: flow.animationSnapshotId,
      targetSnapshotDigest: flow.animationSnapshotDigest,
      body: appendMissingMarkers(parsed.body, attachments),
      attachments,
      historicalOnly: conflict.historicalOnly,
      conflictResolution: conflict.conflictResolution,
      status: 'active',
      createdByUserId: scope.userId,
      createdAt: now,
      updatedByUserId: scope.userId,
      updatedAt: now,
    })
    await this.auditAnnotationCreated(scope, saved, body, started)
    return saved
  }

  async removeAttachment(input: {
    scope: EditApprovalHttpScope
    editFlowId: string
    annotationId: string
    attachmentId: string
    started: number
  }): Promise<EditAnnotationRecord> {
    const { scope, editFlowId, annotationId, attachmentId, started } = input
    const store = await this.context.store()
    const existing = await store.findAnnotation(editApprovalScopeOf(scope), editFlowId, annotationId)
    if (!existing) throw new EditRevisionError('EDIT_REVISION_ANNOTATION_NOT_FOUND', '批注不存在或无权访问')
    const removed = removeAttachmentFromAnnotation(existing, attachmentId)
    const next: EditAnnotationRecord = {
      ...existing,
      body: removed.body,
      attachments: removed.attachments,
      historicalOnly: removed.historicalOnly,
      updatedByUserId: scope.userId,
      updatedAt: new Date().toISOString(),
    }
    const saved = await store.updateAnnotation(next)
    if (!saved) throw new EditRevisionError('EDIT_REVISION_ANNOTATION_NOT_FOUND', '批注不存在或无权访问')
    await this.context.audit(scope, 'remove_edit_annotation_attachment', {
      resourceType: 'edit_annotation',
      resourceId: saved.id,
      durationMs: Date.now() - started,
      resultSummary: {
        editFlowId,
        annotationId: saved.id,
        removedAttachmentId: removed.removed.id,
        removedMarker: removed.removed.marker,
        remainingCount: saved.attachments.length,
        remainingMarkers: saved.attachments.map((item) => item.marker),
      },
    })
    return saved
  }
}
