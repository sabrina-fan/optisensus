import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AssetDatabaseService } from './asset-database.service.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { editApprovalScopeOf } from './edit-approval-http-support.js'
import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { resolveRevisionImage } from './edit-revision-resources.service.js'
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
  EditAnnotationAttachment,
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

function verifiedFrameOutput(task: TaskRecord) {
  if (task.status !== 'succeeded' || !isFrameJobTask(task)) return null
  const output = task.outputJson
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return null
  const out = output as Record<string, unknown>
  const verification = out.verification as Record<string, unknown> | undefined
  const registration = out.registration as Record<string, unknown> | undefined
  if (verification?.verified !== true || registration?.registered !== true) return null
  return { out, verification, registration }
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

function frameJobMetaOf(task: TaskRecord, out: Record<string, unknown>): FrameJobViewItem {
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

function registeredImageOf(
  { registration, verification }: NonNullable<ReturnType<typeof verifiedFrameOutput>>,
  meta: FrameJobViewItem,
) {
  const { assetId, platformVersionId: versionId } = registration
  // 早期任务只记录登记状态，可保留定位，但没有可发送的图片版本。
  if (assetId === undefined && versionId === undefined) return null
  if (
    typeof assetId !== 'string' ||
    typeof versionId !== 'string' ||
    versionId === meta.sourceVersionId ||
    verification.sourceVersionId !== meta.sourceVersionId ||
    verification.sha256 !== meta.sha256
  ) {
    throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', '取帧登记与核验结果不符')
  }
  return { assetId, versionId }
}

function previewCandidates(annotations: readonly EditAnnotationRecord[]) {
  // 视图以附件 ID 查找预览，跨批注的同名附件不能互借授权。
  const unique = new Map<string, EditAnnotationAttachment | null>()
  for (const att of annotations.flatMap((ann) => ann.attachments)) {
    const prev = unique.get(att.id)
    if (prev === undefined) unique.set(att.id, att)
    else if (
      !prev ||
      prev.assetId !== att.assetId ||
      prev.versionId !== att.versionId ||
      prev.sha256 !== att.sha256 ||
      prev.kind !== att.kind
    ) {
      unique.set(att.id, null)
    }
  }
  return unique.values()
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
      const verified = verifiedFrameOutput(row)
      if (verified) items.push(frameJobMetaOf(row, verified.out))
    }
    return items
  }

  private async registeredFrame(scope: EditApprovalHttpScope, jobId: string) {
    const task = await (await this.tasks.store()).findTask(editApprovalScopeOf(scope), jobId)
    const verified = task && verifiedFrameOutput(task)
    if (!verified) {
      throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', '所选取帧任务尚未完成或无权访问')
    }
    const meta = frameJobMetaOf(task, verified.out)
    const image = registeredImageOf(verified, meta)
    if (!image) return { meta, sample: null }
    const { assetId, versionId } = image
    const { sample } = await resolveRevisionImage(await this.assets.store(), scope, assetId, versionId)
    if (sample.digest !== meta.sha256 || sample.mediaType !== meta.contentType) {
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '登记图片与取帧结果不符')
    }
    return { meta, sample }
  }

  private async resolveFrameJobAttachment(
    scope: EditApprovalHttpScope,
    raw: AttachmentRequestInput,
  ): Promise<AnnotationAttachmentInput> {
    if (!raw.frameJobId) {
      throw new EditRevisionError('EDIT_REVISION_INVALID_INPUT', 'frame_job 附件缺少 frameJobId')
    }
    const { meta } = await this.registeredFrame(scope, raw.frameJobId)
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
    const { link } = await resolveRevisionImage(await this.assets.store(), scope, raw.assetId, raw.versionId)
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

  async assertCurrent(scope: EditApprovalHttpScope, flowId: string, selected: EditAnnotationRecord[]) {
    const key = editApprovalScopeOf(scope)
    const store = await this.context.store()
    for (const entry of selected) {
      const saved = await store.findAnnotation(key, flowId, entry.id)
      if (!isDeepStrictEqual(saved, entry)) throw new EditRevisionError('EDIT_REVISION_STALE', '批注已更新')
    }
  }
  private async attachmentSample(scope: EditApprovalHttpScope, att: EditAnnotationAttachment) {
    if (!att.assetId) throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '缺少图片素材')
    const { sample } = await resolveRevisionImage(
      await this.assets.store(),
      scope,
      att.assetId,
      att.versionId,
    )
    if (sample.digest !== att.sha256)
      throw new EditRevisionError('EDIT_REVISION_ASSET_UNAVAILABLE', '批注图片摘要不匹配')
    return sample
  }

  /** 调用方先用 annotationForFlow 按当前流程标记历史附件。 */
  async resolvePatchImage(scope: EditApprovalHttpScope, att: EditAnnotationAttachment, mode?: 'original') {
    if (att.isHistorical && mode !== 'original') return null
    if (att.kind !== 'frame_job')
      return { type: 'image_asset' as const, sample: await this.attachmentSample(scope, att) }
    const frame = att.frameJobId ? await this.registeredFrame(scope, att.frameJobId) : null
    if (
      !frame?.sample ||
      frame.meta.sourceVersionId !== att.sourceVersionId ||
      att.versionId !== att.sourceVersionId ||
      frame.sample.digest !== att.sha256
    ) {
      throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', '取帧附件与登记成品不符')
    }
    return { type: 'image_asset' as const, sample: frame.sample }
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
    for (const att of previewCandidates(annotations)) {
      if (!att || att.kind === 'frame_job') continue
      try {
        const sample = await this.attachmentSample(scope, att)
        const url = await this.playbackUrlOf(scope, sample.assetVersionId)
        if (url) map.set(att.id, url)
      } catch {
        // 授权失效时仍保留批注及历史定位。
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
