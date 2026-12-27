import type { PlatformCaller, PlatformVersion } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { normalizedContentType } from './policy.js'
import { processReferenceMedia } from './reference-media.js'
import { uploadGeneratedVersion } from './reference-platform.js'
import {
  referenceContentTypeAllowed,
  type CropRegion,
  type JmReferenceRole,
  type TrimRange,
} from './reference-policy.js'
import type {
  JmReferenceProcessedRecord,
  JmReferenceSourceRecord,
  JmReferenceUploadRecord,
} from './reference-types.js'
import { downloadVersionBytes } from './review-media.js'

type MediaProcessingInput = {
  autoPortrait: boolean
  deps: JmOperationDeps
  caller: PlatformCaller
  role: JmReferenceRole
  contentType: string
  fileName: string
  bytes: Buffer
  crop: CropRegion | null
  trim: TrimRange | null
  holderId: string
}

type VerifyCompletedUploadInput = {
  deps: JmOperationDeps
  caller: PlatformCaller
  upload: JmReferenceUploadRecord
  role: JmReferenceRole
  sha256: string
}

type ResolveAttachMediaInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  role: JmReferenceRole
  platformVersionId: string
}

export type AttachMediaResult = {
  caller: PlatformCaller
  contentType: string
  bytes: Buffer
  source: JmReferenceSourceRecord
}

async function buildProcessedRecord(input: MediaProcessingInput): Promise<JmReferenceProcessedRecord> {
  const processed = await processReferenceMedia({
    autoPortrait: input.autoPortrait,
    role: input.role,
    contentType: input.contentType,
    fileName: input.fileName,
    bytes: input.bytes,
    crop: input.crop,
    trim: input.trim,
  })
  const uploaded = await uploadGeneratedVersion({
    platform: input.deps.platform,
    caller: input.caller,
    contentType: processed.contentType,
    fileName: processed.fileName,
    bytes: processed.bytes,
    retentionClass: 'result',
  })
  return {
    kind: processed.kind,
    platformVersionId: uploaded.versionId,
    sha256: uploaded.sha256,
    byteSize: uploaded.byteSize,
    contentType: uploaded.contentType,
    fileName: uploaded.fileName,
    width: processed.width,
    height: processed.height,
    holderId: input.holderId,
    audio: processed.audio,
    version: processed.version,
    crop: processed.crop,
    trim: processed.trim,
  }
}

export async function processAndAcquireHold(
  input: MediaProcessingInput,
): Promise<JmReferenceProcessedRecord> {
  const processed = await buildProcessedRecord(input)
  await input.deps.platform.acquireHold(input.caller, processed.platformVersionId, input.holderId)
  return processed
}

export async function requirePendingReferenceUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  role: JmReferenceRole,
  uploadId: string,
): Promise<JmReferenceUploadRecord> {
  const upload = await deps.store.referenceUploadById(uploadId, taskId, context.scope)
  if (!upload || upload.role !== role) {
    throw new JmError('JM_UPLOAD_NOT_FOUND', '上传会话不存在或无权访问')
  }
  if (upload.status !== 'pending') {
    throw new JmError('JM_UPLOAD_NOT_PENDING', '上传会话已结束，请重新选择或上传')
  }
  return upload
}

function assertUploadMetadataMatches(
  upload: JmReferenceUploadRecord,
  remote: { fileName: string; byteSize: number },
  remoteContentType: string,
): void {
  if (
    remote.fileName !== upload.fileName ||
    remote.byteSize !== upload.byteSize ||
    normalizedContentType(upload.contentType) !== remoteContentType
  ) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '上传参考媒体与登记信息不一致')
  }
}

export async function verifyCompletedUpload(
  input: VerifyCompletedUploadInput,
): Promise<{ remoteContentType: string; version: PlatformVersion }> {
  const remote = await input.deps.platform.getUpload(input.caller, input.upload.id)
  const remoteContentType = normalizedContentType(remote.contentType)
  if (!referenceContentTypeAllowed(input.role, remoteContentType)) {
    throw new JmError('JM_UPLOAD_FORMAT_UNSUPPORTED', '参考媒体格式不受支持')
  }
  assertUploadMetadataMatches(input.upload, remote, remoteContentType)
  const completed = await input.deps.platform.completeUpload(input.caller, input.upload.id, {
    sha256: input.sha256,
    byteSize: input.upload.byteSize,
  })
  const version = completed.version
  if (
    version.status !== 'ready' ||
    version.sha256 !== input.sha256 ||
    version.byteSize !== input.upload.byteSize ||
    normalizedContentType(version.contentType) !== remoteContentType
  ) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '参考媒体摘要或状态校验失败')
  }
  return { remoteContentType, version }
}

export function uploadReferenceSource(input: {
  upload: JmReferenceUploadRecord
  version: PlatformVersion
  contentType: string
}): JmReferenceSourceRecord {
  return {
    kind: 'upload',
    platformVersionId: input.version.versionId,
    sha256: input.version.sha256,
    byteSize: input.version.byteSize,
    contentType: input.contentType,
    fileName: input.upload.fileName,
    width: null,
    height: null,
  }
}

export async function resolveAttachMedia(input: ResolveAttachMediaInput): Promise<AttachMediaResult> {
  const registered = await input.deps.store.registeredReferenceUploadByVersion(
    input.platformVersionId,
    input.context.scope,
    input.context.userId,
  )
  const owned =
    registered ??
    (await input.deps.store.taskReferenceByVersion(
      input.platformVersionId,
      input.context.scope,
      input.context.userId,
    ))
  if (owned === null) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '无权使用该参考素材版本')
  }
  const caller = callerOf(input.context)
  const sourceVersion = await input.deps.platform.getVersion(caller, input.platformVersionId)
  const contentType = normalizedContentType(sourceVersion.contentType)
  if (sourceVersion.status !== 'ready' || !referenceContentTypeAllowed(input.role, contentType)) {
    throw new JmError('JM_REFERENCE_INVALID', '参考素材版本不可用或格式不受支持')
  }
  const bytes = await downloadVersionBytes(input.deps.platform, caller, input.platformVersionId, {
    sha256: sourceVersion.sha256,
    byteSize: sourceVersion.byteSize,
  })
  const source: JmReferenceSourceRecord = {
    kind: 'attach',
    platformVersionId: input.platformVersionId,
    sha256: sourceVersion.sha256,
    byteSize: sourceVersion.byteSize,
    contentType,
    fileName: sourceVersion.fileName,
    width: null,
    height: null,
  }
  return { caller, contentType, bytes, source }
}
