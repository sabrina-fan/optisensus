import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
import { assetLibraryHolderId } from '../asset-records.ts'
import type { AssetStore } from '../asset-store.ts'
import type {
  PlatformAssetsClient,
  PlatformCaller,
  PlatformUpload,
  PlatformVersion,
} from '../platform-assets.client.ts'
import type { JmProjectScope } from '../jm-store-types.ts'
import { releaseQuietly } from './ops-shared.ts'
import type { JmOperationDeps } from './ops-shared.ts'

const PART_TIMEOUT_MS = 10_000
const EXPECTED_CONTENT_TYPE = 'video/mp4'

export type CompositionUploadInput = {
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  bytes: Buffer
}

export type RegisteredCompositionAsset = {
  assetId: string
  assetLinkId: string
  assetName: string
}

function normalizeContentType(value: string): string {
  return value.trim().toLowerCase()
}

function uploadPartsValid(upload: PlatformUpload, input: CompositionUploadInput): boolean {
  if (
    upload.fileName !== input.fileName ||
    upload.byteSize !== input.byteSize ||
    normalizeContentType(upload.contentType) !== input.contentType
  ) {
    return false
  }
  if (!Number.isSafeInteger(upload.partSizeBytes) || upload.partSizeBytes < 1) return false
  if (!Number.isSafeInteger(upload.partCount) || upload.partCount < 1) return false
  return Math.ceil(input.byteSize / upload.partSizeBytes) === upload.partCount
}

function uploadResponseValid(upload: PlatformUpload, input: CompositionUploadInput): boolean {
  const grant = upload.uploadGrant
  return (
    grant !== undefined && grant.method === 'PUT' && grant.url.length > 0 && uploadPartsValid(upload, input)
  )
}

async function putPart(
  url: string,
  partNumber: number,
  bytes: Buffer,
  contentType: string,
): Promise<boolean> {
  const separator = url.includes('?') ? '&' : '?'
  try {
    const response = await fetch(`${url}${separator}partNumber=${partNumber}`, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: bytes as unknown as BodyInit,
      redirect: 'error',
      signal: AbortSignal.timeout(PART_TIMEOUT_MS),
    })
    await response.arrayBuffer().catch(() => undefined)
    return response.status === 200 || response.status === 201
  } catch {
    return false
  }
}

async function uploadParts(upload: PlatformUpload, input: CompositionUploadInput): Promise<boolean> {
  const grant = upload.uploadGrant!
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const start = (partNumber - 1) * upload.partSizeBytes
    const end = Math.min(input.byteSize, start + upload.partSizeBytes)
    const part = input.bytes.subarray(start, end)
    if (part.length === 0 || !(await putPart(grant.url, partNumber, part, input.contentType))) {
      return false
    }
  }
  return true
}

function versionMatches(version: PlatformVersion, input: CompositionUploadInput): boolean {
  return (
    version.status === 'ready' &&
    version.sha256 === input.sha256 &&
    version.byteSize === input.byteSize &&
    version.fileName === input.fileName &&
    normalizeContentType(version.contentType) === input.contentType &&
    version.versionId.length > 0
  )
}

export async function uploadCompositionOutput(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  input: CompositionUploadInput,
): Promise<string> {
  const upload = await platform.createUpload(caller, {
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    retentionClass: 'result',
  })
  if (!uploadResponseValid(upload, input)) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  if (!(await uploadParts(upload, input))) {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  const completed = await platform.completeUpload(caller, upload.uploadId, {
    sha256: input.sha256,
    byteSize: input.byteSize,
  })
  if (!versionMatches(completed.version, input)) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  return completed.version.versionId
}

export async function registerCompositionAsset(input: {
  assets: AssetStore
  platform: PlatformAssetsClient
  caller: PlatformCaller
  scope: JmProjectScope
  assetName: string
  platformVersionId: string
  digest: string
  byteSize: number
  fileName: string
}): Promise<RegisteredCompositionAsset> {
  const assetId = `ast_${randomUUID()}`
  const linkId = `alv_${randomUUID()}`
  const holderId = assetLibraryHolderId(assetId)
  await input.platform.acquireHold(input.caller, input.platformVersionId, holderId)
  try {
    const result = await input.assets.registerGeneratedArtifact({
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      projectId: input.scope.projectId,
      assetId,
      linkId,
      assetName: input.assetName,
      category: 'video',
      purpose: 'output',
      platformVersionId: input.platformVersionId,
      digest: input.digest,
      byteSize: input.byteSize,
      mediaType: EXPECTED_CONTENT_TYPE,
      fileName: input.fileName,
    })
    if (!result.created) {
      await releaseQuietly(input.platform, input.caller, input.platformVersionId, holderId)
    }
    return {
      assetId: result.asset.id,
      assetLinkId: result.link.id,
      assetName: result.asset.name,
    }
  } catch (error) {
    await releaseQuietly(input.platform, input.caller, input.platformVersionId, holderId)
    throw error
  }
}

export type ArtifactTracker = {
  versionId: string | null
  holderIds: string[]
}

export async function releaseTrackedHolds(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  tracker: ArtifactTracker,
): Promise<void> {
  if (tracker.versionId === null) return
  for (const holderId of tracker.holderIds) {
    await releaseQuietly(deps.platform, caller, tracker.versionId, holderId)
  }
}
