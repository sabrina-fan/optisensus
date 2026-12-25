import { AccessError } from '../access-policy.js'
import type {
  PlatformAssetsClient,
  PlatformCaller,
  PlatformReadGrant,
  PlatformUpload,
} from '../platform-assets.client.js'
import { PLATFORM_CONTENT_TYPE_NOT_ALLOWED } from '../platform-upstream-failures.js'
import { sha256Hex } from './canonical.js'
import { PersonalAssetError } from './errors.js'
import type {
  PersonalAssetFileRecord,
  PersonalAssetHoldOutboxRecord,
  PersonalAssetScope,
  PersonalAssetUploadedFile,
} from './types.js'

const UPLOAD_TIMEOUT_MS = 10000

export type PersonalOutboxStore = {
  pendingOutbox(scope: PersonalAssetScope): Promise<PersonalAssetHoldOutboxRecord[]>
  markOutboxDone(outboxId: string): Promise<void>
  markOutboxAttempt(outboxId: string): Promise<void>
}

function mappedError(error: unknown): PersonalAssetError {
  if (error instanceof PersonalAssetError) return error
  if (error instanceof AccessError) {
    if (error.code === PLATFORM_CONTENT_TYPE_NOT_ALLOWED) {
      return new PersonalAssetError('PERSONAL_ASSET_FORMAT_UNSUPPORTED')
    }
    if (error.code === 'ASSET_VERSION_UNAVAILABLE') {
      return new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
    }
    if (
      error.code === 'ASSET_DIGEST_MISMATCH' ||
      error.code === 'ASSET_SIZE_MISMATCH' ||
      error.code === 'ASSET_CONTENT_INVALID'
    ) {
      return new PersonalAssetError('PERSONAL_ASSET_FILE_INTEGRITY')
    }
  }
  return new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
}

function uploadShapeValid(upload: PlatformUpload): boolean {
  const grant = upload.uploadGrant
  if (!grant || grant.method !== 'PUT' || grant.url.length === 0) return false
  if (!Number.isSafeInteger(upload.partSizeBytes) || upload.partSizeBytes < 1) return false
  if (!Number.isSafeInteger(upload.partCount) || upload.partCount < 1) return false
  return Math.ceil(upload.byteSize / upload.partSizeBytes) === upload.partCount
}

async function putPart(url: string, partNumber: number, bytes: Buffer, contentType: string): Promise<void> {
  const separator = url.includes('?') ? '&' : '?'
  let response: Response
  try {
    response = await fetch(`${url}${separator}partNumber=${partNumber}`, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: bytes as unknown as BodyInit,
      redirect: 'error',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
  } catch {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
  await response.arrayBuffer().catch(() => undefined)
  if (response.status === 415) {
    throw new PersonalAssetError('PERSONAL_ASSET_FORMAT_UNSUPPORTED')
  }
  if (response.status !== 200 && response.status !== 201) {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
}

async function putAllParts(upload: PlatformUpload, bytes: Buffer, contentType: string): Promise<void> {
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const start = (partNumber - 1) * upload.partSizeBytes
    const end = Math.min(bytes.length, start + upload.partSizeBytes)
    await putPart(upload.uploadGrant!.url, partNumber, bytes.subarray(start, end), contentType)
  }
}

export async function uploadPersonalBytes(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  input: { fileName: string; contentType: string; bytes: Buffer },
): Promise<PersonalAssetUploadedFile> {
  const { bytes } = input
  const sha256 = sha256Hex(bytes)
  try {
    const upload = await platform.createUpload(caller, {
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: bytes.length,
      retentionClass: 'original',
    })
    if (!uploadShapeValid(upload) || upload.byteSize !== bytes.length) {
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    await putAllParts(upload, bytes, input.contentType)
    const completed = await platform.completeUpload(caller, upload.uploadId, {
      sha256,
      byteSize: bytes.length,
    })
    const version = completed.version
    if (
      version.status !== 'ready' ||
      version.sha256 !== sha256 ||
      version.byteSize !== bytes.length ||
      version.fileName !== input.fileName ||
      version.contentType.trim().toLowerCase() !== input.contentType
    ) {
      throw new PersonalAssetError('PERSONAL_ASSET_FILE_INTEGRITY')
    }
    return {
      assetVersionId: version.versionId,
      platformUploadId: upload.uploadId,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: bytes.length,
      sha256,
      width: null,
      height: null,
      durationMs: null,
    }
  } catch (error) {
    throw mappedError(error)
  }
}

export async function acquirePersonalHold(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  holderId: string,
): Promise<void> {
  try {
    await platform.acquireHold(caller, versionId, holderId)
  } catch (error) {
    throw mappedError(error)
  }
}

export async function releasePersonalHoldQuietly(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  holderId: string,
): Promise<void> {
  await platform.releaseHold(caller, versionId, holderId).catch(() => undefined)
}

export async function fetchPersonalVersionBytes(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  file: PersonalAssetFileRecord,
): Promise<Buffer> {
  try {
    const grant = await platform.issueReadGrant(caller, file.assetVersionId, 'transfer')
    if (grant.method !== 'GET' || grant.url.length === 0) {
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    const response = await fetch(grant.url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
    if (response.status !== 200) {
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length !== file.byteSize || sha256Hex(bytes) !== file.sha256) {
      throw new PersonalAssetError('PERSONAL_ASSET_FILE_INTEGRITY')
    }
    return bytes
  } catch (error) {
    throw mappedError(error)
  }
}

export async function drainPersonalOutbox(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  store: PersonalOutboxStore,
  scope: PersonalAssetScope,
): Promise<{ drained: number; pending: number }> {
  const rows = await store.pendingOutbox(scope)
  let drained = 0
  let pending = 0
  for (const row of rows) {
    try {
      await platform.releaseHold(caller, row.platformVersionId, row.holderId)
      await store.markOutboxDone(row.id)
      drained += 1
    } catch {
      await store.markOutboxAttempt(row.id)
      pending += 1
    }
  }
  return { drained, pending }
}

export async function issuePersonalReadGrant(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  purpose: 'preview' | 'transfer',
): Promise<PlatformReadGrant> {
  try {
    const grant = await platform.issueReadGrant(caller, versionId, purpose)
    if (
      grant.method !== 'GET' ||
      grant.url.length === 0 ||
      grant.versionId !== versionId ||
      grant.purpose !== purpose
    ) {
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    return grant
  } catch (error) {
    throw mappedError(error)
  }
}
