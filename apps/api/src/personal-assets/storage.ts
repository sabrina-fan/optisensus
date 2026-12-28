import { randomUUID } from 'node:crypto'
import { AccessError } from '../access-policy.js'
import type {
  PlatformAssetsClient,
  PlatformCaller,
  PlatformReadGrant,
  PlatformUpload,
} from '../platform-assets.client.js'
import { PLATFORM_CONTENT_TYPE_NOT_ALLOWED } from '../platform-upstream-failures.js'
import {
  discardResponseBody,
  partRange,
  readBoundedResponseBytes,
  uploadGrantUrl,
} from '../platform-upload.js'
import { sha256Hex } from './canonical.js'
import { PersonalAssetError } from './errors.js'
import type { PersonalOutboxClaimInput, PersonalOutboxResultOptions } from './store.js'
import type {
  PersonalAssetFileRecord,
  PersonalAssetHoldOutboxRecord,
  PersonalAssetScope,
  PersonalAssetUploadedFile,
} from './types.js'

const UPLOAD_TIMEOUT_MS = 10000

export type PersonalOutboxStore = {
  pendingOutbox(scope: PersonalAssetScope): Promise<PersonalAssetHoldOutboxRecord[]>
  claimOutboxLease(input: PersonalOutboxClaimInput): Promise<PersonalAssetHoldOutboxRecord | null>
  isActiveHolder(scope: PersonalAssetScope, holderId: string, platformVersionId: string): Promise<boolean>
  markOutboxDone(outboxId: string, options?: PersonalOutboxResultOptions): Promise<boolean>
  releaseOutboxLease(outboxId: string, owner: string, token?: string | null): Promise<void>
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
  if (!grant || grant.method !== 'PUT' || uploadGrantUrl(grant.url, 1) === undefined) {
    return false
  }
  if (!Number.isSafeInteger(upload.partSizeBytes) || upload.partSizeBytes < 1) return false
  if (!Number.isSafeInteger(upload.partCount) || upload.partCount < 1) return false
  return Math.ceil(upload.byteSize / upload.partSizeBytes) === upload.partCount
}

async function putPart(url: string, partNumber: number, bytes: Buffer, contentType: string): Promise<void> {
  const target = uploadGrantUrl(url, partNumber)
  if (target === undefined) throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  let response: Response
  try {
    response = await fetch(target, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: bytes as unknown as BodyInit,
      redirect: 'error',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
  } catch {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
  await discardResponseBody(response)
  if (response.status === 415) {
    throw new PersonalAssetError('PERSONAL_ASSET_FORMAT_UNSUPPORTED')
  }
  if (response.status !== 200 && response.status !== 201) {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
}

async function putAllParts(upload: PlatformUpload, bytes: Buffer, contentType: string): Promise<void> {
  if (bytes.length !== upload.byteSize) {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
  let uploaded = 0
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const { start, end } = partRange(upload.byteSize, upload.partSizeBytes, partNumber)
    const part = bytes.subarray(start, end)
    const expected = Math.min(upload.partSizeBytes, upload.byteSize - start)
    if (part.length !== expected || expected <= 0) {
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    await putPart(upload.uploadGrant!.url, partNumber, part, contentType)
    uploaded += part.length
  }
  if (uploaded !== upload.byteSize) {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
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

export async function releasePersonalHold(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  versionId: string,
  holderId: string,
): Promise<void> {
  try {
    await platform.releaseHold(caller, versionId, holderId)
  } catch (error) {
    throw mappedError(error)
  }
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
      await discardResponseBody(response)
      throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
    }
    const bytes = await readBoundedResponseBytes(response, Math.max(1, file.byteSize))
    if (bytes === undefined) throw new PersonalAssetError('PERSONAL_ASSET_FILE_INTEGRITY')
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
  options: { readonly outboxIds?: readonly string[]; readonly ignoreBackoff?: boolean } = {},
): Promise<{ drained: number; pending: number }> {
  const ids = options.outboxIds === undefined ? undefined : [...new Set(options.outboxIds)]
  const rows = ids === undefined ? await store.pendingOutbox(scope) : ids.map((id) => ({ id }))
  const owner = `personal-drain:${randomUUID()}`
  let drained = 0
  let pending = 0
  for (const row of rows) {
    const now = new Date()
    const claimed = await store.claimOutboxLease({
      scope,
      id: row.id,
      owner,
      now,
      expiresAt: new Date(now.getTime() + 30_000),
      ignoreBackoff: options.ignoreBackoff ?? false,
    })
    if (!claimed) {
      pending += 1
      continue
    }
    const fence = { owner, token: claimed.leaseToken ?? null }
    try {
      if (!(await store.isActiveHolder(scope, claimed.holderId, claimed.platformVersionId))) {
        await platform.releaseHold(caller, claimed.platformVersionId, claimed.holderId)
      }
      const done = await store.markOutboxDone(claimed.id, { fence })
      if (done) drained += 1
      else pending += 1
    } catch {
      await store.releaseOutboxLease(claimed.id, owner, claimed.leaseToken).catch(() => undefined)
      pending += 1
    }
  }
  return { drained, pending }
}

export async function settlePersonalOutboxes(
  store: PersonalOutboxStore,
  scope: PersonalAssetScope,
  outboxIds: readonly string[],
): Promise<{ drained: number; pending: number }> {
  const owner = `personal-settle:${randomUUID()}`
  let drained = 0
  let pending = 0
  for (const outboxId of new Set(outboxIds)) {
    const now = new Date()
    let claimed: Awaited<ReturnType<PersonalOutboxStore['claimOutboxLease']>>
    try {
      claimed = await store.claimOutboxLease({
        scope,
        id: outboxId,
        owner,
        now,
        expiresAt: new Date(now.getTime() + 30_000),
        ignoreBackoff: true,
      })
    } catch {
      pending += 1
      continue
    }
    if (!claimed) {
      pending += 1
      continue
    }
    try {
      const done = await store.markOutboxDone(claimed.id, {
        fence: { owner, token: claimed.leaseToken ?? null },
      })
      if (done) drained += 1
      else pending += 1
    } catch {
      await store.releaseOutboxLease(claimed.id, owner, claimed.leaseToken).catch(() => undefined)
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
