import { randomUUID } from 'node:crypto'
import { AccessError, accessFail, isIdentifier } from '../access-policy.ts'
import type { PlatformUpload, PlatformVersion } from '../platform-assets.client.ts'
import { JmError } from './errors.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { normalizedContentType } from './policy.ts'
import { downloadVersionBytes, validateDecodableClip } from './review-media.ts'
import { requireSegmentIndex, reloadState } from './segment-ops-shared.ts'
import { benchmarkUploadView, type JmBenchmarkUploadView } from './transcription-views.ts'
import { taskSegmentHolderId, type JmSegmentUploadRecord } from './segment-types.ts'
import type { JmSegmentReviewsState } from './segment-views.ts'

function assertUploadTicket(
  upload: PlatformUpload,
  expected: {
    fileName: string
    contentType: string
    byteSize: number
  },
): void {
  const grant = upload.uploadGrant
  const valid =
    grant !== undefined &&
    grant.method === 'PUT' &&
    grant.url.length > 0 &&
    upload.fileName === expected.fileName &&
    normalizedContentType(upload.contentType) === normalizedContentType(expected.contentType) &&
    upload.byteSize === expected.byteSize
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_mismatch')
  }
}

export async function createSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<JmBenchmarkUploadView> {
  const task = await requireTask(deps.store, taskId, context.scope)
  requireSegmentIndex(task, segmentIndex)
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
  await deps.store.createSegmentUpload({
    id: upload.uploadId,
    taskId,
    scope: context.scope,
    segmentIndex,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    createdByUserId: context.userId,
    now: deps.now(),
  })
  return benchmarkUploadView(upload)
}

async function requireSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  uploadId: string,
): Promise<JmSegmentUploadRecord> {
  const upload = isIdentifier(uploadId)
    ? await deps.store.segmentUploadById(uploadId, taskId, context.scope)
    : null
  if (!upload || upload.segmentIndex !== segmentIndex) {
    throw new JmError('JM_UPLOAD_NOT_FOUND', '视频上传会话不存在或无权访问')
  }
  return upload
}

export async function renewSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  uploadId: string,
): Promise<JmBenchmarkUploadView> {
  const task = await requireTask(deps.store, taskId, context.scope)
  requireSegmentIndex(task, segmentIndex)
  const upload = await requireSegmentUpload(deps, context, taskId, segmentIndex, uploadId)
  if (upload.status !== 'pending') {
    throw new JmError('JM_UPLOAD_NOT_PENDING', '视频上传会话已结束，请重新选择或上传')
  }
  const renewed = await deps.platform.renewUploadGrant(callerOf(context), upload.id, 'browser')
  assertUploadTicket(renewed, upload)
  return benchmarkUploadView(renewed)
}

async function completePlatformSegment(
  deps: JmOperationDeps,
  context: JmProjectContext,
  upload: JmSegmentUploadRecord,
  sha256: string,
): Promise<PlatformVersion> {
  let completed: { version: PlatformVersion; deduplicated: boolean }
  try {
    completed = await deps.platform.completeUpload(callerOf(context), upload.id, {
      sha256,
      byteSize: upload.byteSize,
    })
  } catch (error) {
    if (error instanceof AccessError && error.code === 'ASSET_DIGEST_MISMATCH') {
      throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
    }
    throw error
  }
  const version = completed.version
  const matches =
    version.status === 'ready' &&
    version.sha256 === sha256 &&
    version.byteSize === upload.byteSize &&
    version.fileName === upload.fileName &&
    normalizedContentType(version.contentType) === normalizedContentType(upload.contentType)
  if (!matches) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
  }
  return version
}

export type CompleteSegmentUploadOutcome = {
  created: boolean
  state: JmSegmentReviewsState
}

async function reusedCompletion(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  upload: JmSegmentUploadRecord,
  sha256: string,
): Promise<CompleteSegmentUploadOutcome> {
  const latest = (await deps.store.segmentUploadById(upload.id, taskId, context.scope)) ?? upload
  if (latest.versionId === null) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
  }
  const versions = await deps.store.segmentVersionsForTask(taskId, context.scope)
  const version = versions.find((entry) => entry.id === latest.versionId)
  if (!version || version.sha256 !== sha256) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
  }
  return { created: false, state: await reloadState(deps, context, taskId) }
}

async function recoverConcurrentCompletion(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  upload: JmSegmentUploadRecord,
  sha256: string,
): Promise<CompleteSegmentUploadOutcome | null> {
  const latest = await deps.store.segmentUploadById(upload.id, taskId, context.scope)
  if (!latest || latest.status !== 'registered') return null
  const versions = await deps.store.segmentVersionsForTask(taskId, context.scope)
  const current = versions.find((entry) => entry.id === latest.versionId)
  if (!current || current.sha256 !== sha256) return null
  return { created: false, state: await reloadState(deps, context, taskId) }
}

export async function completeSegmentUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
  uploadCompletion: { uploadId: string; sha256: string },
): Promise<CompleteSegmentUploadOutcome> {
  const task = await requireTask(deps.store, taskId, context.scope)
  requireSegmentIndex(task, segmentIndex)
  const upload = await requireSegmentUpload(deps, context, taskId, segmentIndex, uploadCompletion.uploadId)
  if (upload.status === 'registered') {
    return reusedCompletion(deps, context, taskId, upload, uploadCompletion.sha256)
  }
  const platformVersion = await completePlatformSegment(deps, context, upload, uploadCompletion.sha256)
  const bytes = await downloadVersionBytes(deps.platform, callerOf(context), platformVersion.versionId, {
    sha256: uploadCompletion.sha256,
    byteSize: upload.byteSize,
  })
  await validateDecodableClip(bytes)
  const holderId = taskSegmentHolderId(taskId, segmentIndex, platformVersion.versionId)
  await deps.platform.acquireHold(callerOf(context), platformVersion.versionId, holderId)
  try {
    await deps.store.completeSegmentUpload({
      uploadId: upload.id,
      versionId: `jmv_${randomUUID()}`,
      taskId,
      scope: context.scope,
      segmentIndex,
      platformVersionId: platformVersion.versionId,
      holderId,
      sha256: uploadCompletion.sha256,
      now: deps.now(),
    })
  } catch (error) {
    const recovered = await recoverConcurrentCompletion(
      deps,
      context,
      taskId,
      upload,
      uploadCompletion.sha256,
    )
    if (recovered) return recovered
    await deps.platform
      .releaseHold(callerOf(context), platformVersion.versionId, holderId)
      .catch(() => undefined)
    throw error
  }
  return { created: true, state: await reloadState(deps, context, taskId) }
}
