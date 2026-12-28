import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
import type { JmTailFrameReleaseItem } from '../jm-store-types.ts'
import type { PlatformUpload, PlatformVersion } from '../platform-assets.client.ts'
import { probeMediaSource, type MediaPrimitiveFailure } from '../media-primitives.ts'
import { JmError } from './errors.ts'
import {
  callerOf,
  releaseQuietly,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.ts'
import { drainOutbox } from './outbox.ts'
import { normalizedContentType } from './policy.ts'
import type { FirstSegmentCompleteInput, FirstSegmentUploadInput } from './prompt-policy.ts'
import {
  appendTailFrameEvent,
  assertTailSourceSize,
  emptyTailFrameState,
  tailFrameView,
  type JmTailFrameView,
} from './tail-frame.ts'
import {
  taskFirstSegmentHolderId,
  type JmFirstSegmentSource,
  type JmTailFrameState,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './types.ts'

const BUSY_STATUSES = new Set(['submitted', 'submitting', 'uncertain'])

function assertFirstSegmentEditable(task: JmTaskRecord): void {
  const first = task.segments[0]
  const status = typeof first?.status === 'string' ? first.status : 'draft'
  if (BUSY_STATUSES.has(status)) {
    throw new JmError('JM_SEGMENT_BUSY', '第1段正在等待已提交结果，取回结果后可更换首段')
  }
}

function assertUploadTicket(upload: PlatformUpload, expected: FirstSegmentUploadInput): void {
  const grant = upload.uploadGrant
  const valid =
    grant !== undefined &&
    grant.method === 'PUT' &&
    grant.url.length > 0 &&
    upload.fileName === expected.fileName &&
    normalizedContentType(upload.contentType) === normalizedContentType(expected.contentType) &&
    upload.byteSize === expected.byteSize
  if (!valid) {
    accessFail(
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
      502,
      'jm_first_segment_upload_invalid',
    )
  }
}

export async function createFirstSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: FirstSegmentUploadInput,
) {
  const task = await requireTask(deps.store, taskId, context.scope)
  assertFirstSegmentEditable(task)
  const upload = await deps.platform.createUpload(
    callerOf(context),
    {
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      retentionClass: 'original',
    },
    'browser',
  )
  assertUploadTicket(upload, input)
  return {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts.map((part) => ({ ...part })),
    expiresAt: upload.expiresAt,
    graceUntil: upload.graceUntil,
    ...(upload.uploadGrant === undefined ? {} : { uploadGrant: { ...upload.uploadGrant } }),
  }
}

async function resolveActiveVideo(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: Extract<FirstSegmentCompleteInput, { segmentVersionId: string }>,
): Promise<PlatformVersion> {
  const versions = await deps.store.segmentVersionsForTask(taskId, context.scope)
  const first = versions.find((v) => v.segmentIndex === 0 && v.isActive)
  if (!first || first.id !== input.segmentVersionId || first.sha256 !== input.sha256) {
    throw new JmError('JM_TASK_CONFLICT', '首段版本已变化，请刷新后重新选择当前首段')
  }
  const stored = await deps.platform.getVersion(callerOf(context), first.platformVersionId)
  if (
    stored.status !== 'ready' ||
    stored.versionId !== first.platformVersionId ||
    stored.sha256 !== first.sha256 ||
    stored.byteSize !== first.byteSize ||
    normalizedContentType(stored.contentType) !== normalizedContentType(first.contentType) ||
    !normalizedContentType(stored.contentType).startsWith('video/')
  ) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '首段原片已不可用或与当前版本不符，请刷新后重试')
  }
  return stored
}

async function resolveFirstVideo(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: FirstSegmentCompleteInput,
): Promise<PlatformVersion> {
  if ('segmentVersionId' in input) return resolveActiveVideo(deps, context, taskId, input)
  const caller = callerOf(context)
  const upload = await deps.platform.getUpload(caller, input.uploadId)
  if (!normalizedContentType(upload.contentType).startsWith('video/')) {
    throw new JmError('JM_UPLOAD_FORMAT_UNSUPPORTED', '首段视频格式不受支持')
  }
  const completed = await deps.platform.completeUpload(caller, input.uploadId, {
    sha256: input.sha256,
    byteSize: upload.byteSize,
  })
  const version = completed.version
  const matches =
    version.status === 'ready' &&
    version.sha256 === input.sha256 &&
    version.byteSize === upload.byteSize &&
    normalizedContentType(version.contentType).startsWith('video/')
  if (!matches) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '首段视频摘要或状态校验失败')
  }
  return version
}

function probeFailureCode(failure: MediaPrimitiveFailure): string {
  return failure.platformCode ?? failure.code
}

async function probeVideoSize(
  deps: JmOperationDeps,
  context: JmProjectContext,
  version: PlatformVersion,
): Promise<{ width: number; height: number }> {
  const caller = callerOf(context)
  const result = await probeMediaSource({
    platform: deps.platform,
    media: deps.media,
    caller,
    context: deps.mediaContextFor(context),
    source: {
      assetVersionId: version.versionId,
      ownerNamespace: caller.ownerNamespace,
      sha256: version.sha256,
      byteSize: version.byteSize,
      objectVersion: version.versionId,
    },
    purpose: 'transfer',
    requireEndConfirmed: false,
    requireDisplayGeometryMatch: false,
  })
  if (result.kind === 'error') {
    throw new JmError('JM_TAIL_FRAME_FAILED', `首段视频探测失败：${probeFailureCode(result)}`)
  }
  if (result.probe.width < 1 || result.probe.height < 1) {
    throw new JmError('JM_TAIL_FRAME_FAILED', '无法读取首段视频画面尺寸')
  }
  return { width: result.probe.width, height: result.probe.height }
}

function isSameSource(oldSource: JmFirstSegmentSource | null, next: JmFirstSegmentSource): boolean {
  return (
    oldSource !== null &&
    oldSource.sha256 === next.sha256 &&
    oldSource.platformVersionId === next.platformVersionId &&
    oldSource.width === next.width &&
    oldSource.height === next.height
  )
}

function replacementReleases(base: JmTailFrameState, next: JmFirstSegmentSource): JmTailFrameReleaseItem[] {
  const releases: JmTailFrameReleaseItem[] = []
  if (base.source && base.source.platformVersionId !== next.platformVersionId) {
    releases.push({
      id: `obx_${randomUUID()}`,
      platformVersionId: base.source.platformVersionId,
      holderId: base.source.holderId,
    })
  }
  if (base.cache) {
    releases.push({
      id: `obx_${randomUUID()}`,
      platformVersionId: base.cache.platformVersionId,
      holderId: base.cache.holderId,
    })
  }
  return releases
}

function replacementHistory(
  base: JmTailFrameState,
  source: JmFirstSegmentSource,
  nowIso: string,
): { history: JmTailFrameState['history']; reason: string | null } {
  const replaced = base.source !== null
  let history = appendTailFrameEvent(base.history, {
    event: replaced ? 'source_replaced' : 'source_bound',
    sourceSha256: source.sha256,
    imageSha256: null,
    width: source.width,
    height: source.height,
    reason: replaced ? '已更换首段视频' : '已绑定首段视频',
    at: nowIso,
  })
  if (!base.cache) return { history, reason: null }
  const reason = '首段视频已更换，旧尾帧缓存已失效'
  history = appendTailFrameEvent(history, {
    event: 'cache_invalidated',
    sourceSha256: source.sha256,
    imageSha256: base.cache.imageSha256,
    width: base.cache.width,
    height: base.cache.height,
    reason,
    at: nowIso,
  })
  return { history, reason }
}

function nextBoundState(
  previous: JmTailFrameState | null,
  source: JmFirstSegmentSource,
  nowIso: string,
): { state: JmTailFrameState; releases: JmTailFrameReleaseItem[]; cacheInvalidated: boolean } {
  const base = previous ?? emptyTailFrameState()
  if (isSameSource(base.source, source)) {
    return { state: base, releases: [], cacheInvalidated: false }
  }
  const releases = replacementReleases(base, source)
  const { history, reason } = replacementHistory(base, source, nowIso)
  const cacheInvalidated = base.cache !== null
  return {
    state: {
      source,
      cache: null,
      invalidatedAt: cacheInvalidated ? nowIso : base.invalidatedAt,
      invalidationReason: reason ?? base.invalidationReason,
      history,
    },
    releases,
    cacheInvalidated,
  }
}

async function prepareSource(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: FirstSegmentCompleteInput,
) {
  const taskId = task.id
  const version = await resolveFirstVideo(deps, context, taskId, input)
  const size = await probeVideoSize(deps, context, version)
  const active = 'segmentVersionId' in input
  if (active) assertTailSourceSize(size)
  // 并发绑定同一版本时，失败方只能释放自己的持有。
  const existing = task.tailFrameState?.source
  const needsHold = existing?.platformVersionId !== version.versionId
  const sourceHolder = needsHold
    ? active
      ? 'jm-first:' + randomUUID()
      : taskFirstSegmentHolderId(taskId)
    : existing.holderId
  const source: JmFirstSegmentSource = {
    platformVersionId: version.versionId,
    holderId: sourceHolder,
    fileName: version.fileName,
    contentType: normalizedContentType(version.contentType),
    byteSize: version.byteSize,
    sha256: version.sha256,
    width: size.width,
    height: size.height,
    boundAt: deps.now().toISOString(),
  }
  return { source, needsHold }
}

export async function completeFirstSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: FirstSegmentCompleteInput,
): Promise<{
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  tail_frame: JmTailFrameView
  cacheInvalidated: boolean
}> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  assertFirstSegmentEditable(task)
  const { source, needsHold } = await prepareSource(deps, context, task, input)
  const now = deps.now()
  if (
    'segmentVersionId' in input &&
    task.tailFrameState &&
    isSameSource(task.tailFrameState.source, source)
  ) {
    const media = await deps.store.taskMediaFor(taskId, context.scope)
    return { task, media, tail_frame: tailFrameView(task.tailFrameState), cacheInvalidated: false }
  }
  const planned = nextBoundState(task.tailFrameState, source, now.toISOString())
  if (needsHold) {
    await deps.platform.acquireHold(callerOf(context), source.platformVersionId, source.holderId)
  }
  let updated: JmTaskRecord
  try {
    updated = await deps.store.updateTailFrameState({
      taskId,
      expectedVersion: input.expectedVersion,
      scope: context.scope,
      tailFrameState: planned.state,
      releases: planned.releases,
      now,
    })
  } catch (error) {
    if (needsHold)
      await releaseQuietly(deps.platform, callerOf(context), source.platformVersionId, source.holderId)
    throw error
  }
  await drainOutbox(deps, context)
  const media = await deps.store.taskMediaFor(taskId, context.scope)
  return {
    task: updated,
    media,
    tail_frame: tailFrameView(updated.tailFrameState),
    cacheInvalidated: planned.cacheInvalidated,
  }
}
