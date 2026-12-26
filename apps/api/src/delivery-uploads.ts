import { AccessError } from './access-policy.js'
import type { DeliveryStore } from './delivery-store-types.js'
import {
  createManifest,
  type DeliveryArchiveRecord,
  type DeliveryItemRecord,
  type DeliveryScope,
} from './delivery/index.js'
import type { PlatformAssetsClient, PlatformCaller, PlatformUpload } from './platform-assets.client.js'
import { discardResponseBody, partRange, uploadGrantUrl } from './platform-upload.js'

type DeliveryUploadResult = { ok: true; versionId: string } | { ok: false; code: string; versionId?: string }

export type PendingUploadOutcome = {
  archive: DeliveryArchiveRecord
  items: DeliveryItemRecord[]
  attemptedKeys: string[]
}

type UploadDeps = {
  store: DeliveryStore
  platform: PlatformAssetsClient
  caller: PlatformCaller
  scope: DeliveryScope
  now: () => Date
}

function normalizeContentType(value: string): string {
  return value.trim().toLowerCase()
}

function failureCode(error: unknown): string {
  return error instanceof AccessError ? error.code : 'DELIVERY_UPLOAD_FAILED'
}

function deliveryHolderId(item: DeliveryItemRecord): string {
  return `delivery:${item.archiveId}:${item.id}`
}

async function putPart(
  url: string,
  partNumber: number,
  bytes: Buffer,
  contentType: string,
): Promise<boolean> {
  const target = uploadGrantUrl(url, partNumber)
  if (target === undefined) return false
  try {
    const response = await fetch(target, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: bytes as unknown as BodyInit,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    await discardResponseBody(response)
    return response.status === 200 || response.status === 201
  } catch {
    return false
  }
}

function uploadGrantValid(upload: PlatformUpload): boolean {
  const grant = upload.uploadGrant
  return grant !== undefined && grant.method === 'PUT' && uploadGrantUrl(grant.url, 1) !== undefined
}

function uploadMatchesItem(upload: PlatformUpload, item: DeliveryItemRecord): boolean {
  return (
    upload.fileName === item.fileName &&
    upload.byteSize === item.byteSize &&
    normalizeContentType(upload.contentType) === item.contentType
  )
}

function uploadPartsValid(upload: PlatformUpload, item: DeliveryItemRecord): boolean {
  if (!Number.isSafeInteger(upload.partSizeBytes) || upload.partSizeBytes < 1) return false
  if (!Number.isSafeInteger(upload.partCount) || upload.partCount < 1) return false
  return Math.ceil(item.byteSize / upload.partSizeBytes) === upload.partCount
}

function uploadResponseValid(upload: PlatformUpload, item: DeliveryItemRecord): boolean {
  return uploadGrantValid(upload) && uploadMatchesItem(upload, item) && uploadPartsValid(upload, item)
}

async function uploadAllParts(
  upload: PlatformUpload,
  item: DeliveryItemRecord,
  content: Buffer,
): Promise<boolean> {
  const grant = upload.uploadGrant
  if (grant === undefined || content.length !== item.byteSize) return false
  let uploaded = 0
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const { start, end } = partRange(item.byteSize, upload.partSizeBytes, partNumber)
    const part = content.subarray(start, end)
    const expected = Math.min(upload.partSizeBytes, item.byteSize - start)
    if (part.length !== expected || expected <= 0) return false
    if (!(await putPart(grant.url, partNumber, part, item.contentType))) return false
    uploaded += part.length
  }
  return uploaded === item.byteSize
}

async function holdVersion(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  item: DeliveryItemRecord,
  versionId: string,
): Promise<DeliveryUploadResult> {
  try {
    await platform.acquireHold(caller, versionId, deliveryHolderId(item))
    return { ok: true, versionId }
  } catch (error) {
    const code = failureCode(error)
    if (code === 'ASSET_VERSION_UNAVAILABLE') return { ok: false, code }
    return { ok: false, code, versionId }
  }
}

async function holdExistingVersion(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  item: DeliveryItemRecord,
  versionId: string,
): Promise<DeliveryUploadResult> {
  return holdVersion(platform, caller, item, versionId)
}

function contentOfItem(item: DeliveryItemRecord): Buffer | undefined {
  const content = item.content
  return content !== null && content.length === item.byteSize ? content : undefined
}

function versionMatchesItem(
  version: { status: string; sha256: string; byteSize: number; fileName: string; contentType: string },
  item: DeliveryItemRecord,
): boolean {
  return (
    version.status === 'ready' &&
    version.sha256 === item.sha256 &&
    version.byteSize === item.byteSize &&
    version.fileName === item.fileName &&
    normalizeContentType(version.contentType) === item.contentType
  )
}

async function completedVersionOf(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  upload: PlatformUpload,
  item: DeliveryItemRecord,
): Promise<string | undefined> {
  const completed = await platform.completeUpload(caller, upload.uploadId, {
    sha256: item.sha256,
    byteSize: item.byteSize,
  })
  return versionMatchesItem(completed.version, item) ? completed.version.versionId : undefined
}

async function uploadAndHold(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  item: DeliveryItemRecord,
): Promise<DeliveryUploadResult> {
  const content = contentOfItem(item)
  if (content === undefined) return { ok: false, code: 'DELIVERY_ITEM_CONTENT_MISSING' }
  let versionId: string | undefined
  try {
    const upload = await platform.createUpload(caller, {
      fileName: item.fileName,
      contentType: item.contentType,
      byteSize: item.byteSize,
      retentionClass: 'result',
    })
    if (!uploadResponseValid(upload, item)) {
      return { ok: false, code: 'DELIVERY_PLATFORM_RESPONSE_INVALID' }
    }
    if (!(await uploadAllParts(upload, item, content))) {
      return { ok: false, code: 'DELIVERY_PART_UPLOAD_FAILED' }
    }
    versionId = await completedVersionOf(platform, caller, upload, item)
    if (versionId === undefined) return { ok: false, code: 'DELIVERY_VERSION_MISMATCH' }
    await platform.acquireHold(caller, versionId, deliveryHolderId(item))
    return { ok: true, versionId }
  } catch (error) {
    const code = failureCode(error)
    const keep = versionId !== undefined && code !== 'ASSET_VERSION_UNAVAILABLE'
    return { ok: false, code, ...(keep && versionId !== undefined ? { versionId } : {}) }
  }
}

async function attemptItem(deps: UploadDeps, item: DeliveryItemRecord): Promise<DeliveryItemRecord> {
  if (!(await deps.store.claimItem(item))) return item
  const result = item.platformVersionId
    ? await holdExistingVersion(deps.platform, deps.caller, item, item.platformVersionId)
    : await uploadAndHold(deps.platform, deps.caller, item)
  if (result.ok) {
    return deps.store.markItemUploaded({
      item,
      platformVersionId: result.versionId,
      now: deps.now(),
    })
  }
  return deps.store.markItemFailed({
    item,
    code: result.code,
    ...(result.versionId === undefined ? {} : { platformVersionId: result.versionId }),
    now: deps.now(),
  })
}

async function finalizeArchive(
  deps: UploadDeps,
  archiveId: string,
  items: readonly DeliveryItemRecord[],
): Promise<DeliveryArchiveRecord> {
  if (items.length > 0 && items.every((item) => item.status === 'uploaded')) {
    const latest = (await deps.store.archiveById(archiveId, deps.scope)) ?? undefined
    if (!latest) throw new Error('交付归档不存在')
    if (latest.status === 'complete') return latest
    const generatedAt = deps.now()
    const { manifest, manifestSha256 } = createManifest({
      archiveId: latest.id,
      workbench: latest.workbench,
      projectId: latest.projectId,
      archiveDate: latest.archiveDate,
      generatedAt: generatedAt.toISOString(),
      items,
    })
    return deps.store.completeArchive({
      archiveId: latest.id,
      scope: deps.scope,
      manifest,
      manifestSha256,
      generatedAt,
      now: generatedAt,
    })
  }
  const latest = (await deps.store.archiveById(archiveId, deps.scope)) ?? undefined
  if (!latest) throw new Error('交付归档不存在')
  if (latest.status === 'complete' || latest.status === 'partial_failure') return latest
  return deps.store.markArchivePartial(archiveId, deps.scope, deps.now())
}

export async function uploadPendingItems(
  deps: UploadDeps,
  archive: DeliveryArchiveRecord,
  items: readonly DeliveryItemRecord[],
): Promise<PendingUploadOutcome> {
  if (archive.status === 'complete') return { archive, items: [...items], attemptedKeys: [] }
  const attemptedKeys: string[] = []
  for (const item of items) {
    if (item.status === 'uploaded') continue
    const before = item.attempts
    const updated = await attemptItem(deps, item)
    if (updated.attempts > before) attemptedKeys.push(item.itemKey)
  }
  const freshItems = await deps.store.itemsFor(archive.id, deps.scope)
  const updatedArchive = await finalizeArchive(deps, archive.id, freshItems)
  return { archive: updatedArchive, items: freshItems, attemptedKeys }
}
