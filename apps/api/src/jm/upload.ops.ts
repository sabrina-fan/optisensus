import { randomUUID } from 'node:crypto'
import { AccessError, accessFail, isIdentifier } from '../access-policy.js'
import type { JmScope } from '../jm-store-types.js'
import type { PlatformUpload, PlatformVersion } from '../platform-assets.client.js'
import { JmError, JmStoreConflictError } from './errors.js'
import {
  activeLibrary,
  callerOf,
  libraryViewOf,
  releaseQuietly,
  type JmOperationDeps,
  type JmScopeContext,
} from './ops-shared.js'
import { drainOutbox } from './outbox.js'
import { normalizedContentType, type CreateUploadInput } from './policy.js'
import { libraryMediaHolderId, type JmLibraryUploadRecord } from './types.js'
import {
  uploadRecordView,
  uploadView,
  type JmLibraryView,
  type JmUploadRecordView,
  type JmUploadView,
} from './views.js'

export type UploadCompleteOutcome = {
  created: boolean
  library: JmLibraryView
  upload: JmUploadRecordView
}

type TicketExpectation = {
  fileName: string
  contentType: string
  byteSize: number
}

type CompleteFailureContext = {
  uploadId: string
  libraryId: string
  versionId: string
  holderId: string
  sha256: string
  error: unknown
}

async function requireUpload(
  deps: JmOperationDeps,
  uploadId: string,
  libraryId: string,
  scope: JmScope,
): Promise<JmLibraryUploadRecord> {
  const upload = isIdentifier(uploadId) ? await deps.store.uploadById(uploadId, libraryId, scope) : null
  if (!upload) throw new JmError('JM_UPLOAD_NOT_FOUND', '上传会话不存在或无权访问')
  return upload
}

function assertTicket(upload: PlatformUpload, expected: TicketExpectation): void {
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

export async function createUpload(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  input: CreateUploadInput,
): Promise<JmUploadView> {
  await activeLibrary(deps.store, libraryId, context.scope)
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
  assertTicket(upload, input)
  await deps.store.createUpload({
    id: upload.uploadId,
    libraryId,
    role: input.role,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    scope: context.scope,
    createdByUserId: context.userId,
    now: deps.now(),
  })
  return uploadView(upload, input.role, libraryId)
}

export async function renewUploadGrant(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  uploadId: string,
): Promise<JmUploadView> {
  await activeLibrary(deps.store, libraryId, context.scope)
  const upload = await requireUpload(deps, uploadId, libraryId, context.scope)
  if (upload.status !== 'pending') {
    throw new JmError('JM_UPLOAD_NOT_PENDING', '上传会话已结束，请重新选择或上传')
  }
  const renewed = await deps.platform.renewUploadGrant(callerOf(context), upload.id, 'browser')
  assertTicket(renewed, upload)
  return uploadView(renewed, upload.role, libraryId)
}

export async function completeUpload(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  uploadId: string,
  sha256: string,
): Promise<UploadCompleteOutcome> {
  await activeLibrary(deps.store, libraryId, context.scope)
  const upload = await requireUpload(deps, uploadId, libraryId, context.scope)
  if (upload.status === 'registered') {
    return registeredOutcome(deps, context, libraryId, upload, sha256)
  }
  const version = await completePlatformVersion(deps, context, upload, sha256)
  const holderId = libraryMediaHolderId(libraryId, upload.role)
  await deps.platform.acquireHold(callerOf(context), version.versionId, holderId)
  return persistCompletedAsset(deps, context, {
    upload,
    versionId: version.versionId,
    holderId,
    sha256,
  })
}

async function completePlatformVersion(
  deps: JmOperationDeps,
  context: JmScopeContext,
  upload: JmLibraryUploadRecord,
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

async function persistCompletedAsset(
  deps: JmOperationDeps,
  context: JmScopeContext,
  params: {
    upload: JmLibraryUploadRecord
    versionId: string
    holderId: string
    sha256: string
  },
): Promise<UploadCompleteOutcome> {
  const { upload, versionId, holderId, sha256 } = params
  let result: Awaited<ReturnType<JmOperationDeps['store']['completeLibraryAsset']>>
  try {
    result = await deps.store.completeLibraryAsset({
      uploadId: upload.id,
      libraryId: upload.libraryId,
      role: upload.role,
      fileName: upload.fileName,
      contentType: upload.contentType,
      byteSize: upload.byteSize,
      sha256,
      platformVersionId: versionId,
      assetId: `jma_${randomUUID()}`,
      releaseOutboxId: `obx_${randomUUID()}`,
      scope: context.scope,
      now: deps.now(),
    })
  } catch (error) {
    const resolved = await resolveCompleteFailure(deps, context, {
      uploadId: upload.id,
      libraryId: upload.libraryId,
      versionId,
      holderId,
      sha256,
      error,
    })
    if (resolved) return resolved
    throw error
  }
  await drainOutbox(deps, context)
  return {
    created: true,
    library: await libraryViewOf(deps.store, result.library, context.scope),
    upload: uploadRecordView(result.upload),
  }
}

async function registeredOutcome(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  upload: JmLibraryUploadRecord,
  sha256: string,
): Promise<UploadCompleteOutcome> {
  if (upload.sha256 !== sha256) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
  }
  const library = await activeLibrary(deps.store, libraryId, context.scope)
  return {
    created: false,
    library: await libraryViewOf(deps.store, library, context.scope),
    upload: uploadRecordView(upload),
  }
}

async function resolveCompleteFailure(
  deps: JmOperationDeps,
  context: JmScopeContext,
  params: CompleteFailureContext,
): Promise<UploadCompleteOutcome | null> {
  const { uploadId, libraryId, versionId, holderId, sha256, error } = params
  if (!(error instanceof JmStoreConflictError)) {
    await releaseQuietly(deps.platform, callerOf(context), versionId, holderId)
    return null
  }
  const latest = await deps.store.uploadById(uploadId, libraryId, context.scope)
  if (!latest || latest.status !== 'registered') {
    await releaseQuietly(deps.platform, callerOf(context), versionId, holderId)
    return null
  }
  if (latest.platformVersionId !== versionId) {
    await releaseQuietly(deps.platform, callerOf(context), versionId, holderId)
  }
  return registeredOutcome(deps, context, libraryId, latest, sha256)
}
