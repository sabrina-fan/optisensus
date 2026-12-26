import { accessFail } from './access-policy.ts'
import type {
  PlatformAssetsClient,
  PlatformCaller,
  PlatformUpload,
  PlatformVersion,
} from './platform-assets.client.ts'
import { normalizedContentType } from './asset-views.ts'
import { discardResponseBody, partRange, uploadGrantUrl } from './platform-upload.ts'

export type UploadPartFn = (url: string, bytes: Buffer, contentType: string) => Promise<boolean>

export async function putUploadPart(url: string, bytes: Buffer, contentType: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    const ok = response.ok
    await discardResponseBody(response)
    return ok
  } catch {
    return false
  }
}

function uploadMismatch(): never {
  return accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_mismatch')
}

function uploadMatches(
  upload: PlatformUpload,
  expected: { fileName: string; contentType: string; byteSize: number },
): boolean {
  if (upload.uploadGrant === undefined) return false
  if (upload.fileName !== expected.fileName || upload.byteSize !== expected.byteSize) return false
  if (normalizedContentType(upload.contentType) !== normalizedContentType(expected.contentType)) return false
  if (!Number.isSafeInteger(upload.partSizeBytes) || upload.partSizeBytes <= 0) return false
  if (!Number.isSafeInteger(upload.partCount) || upload.partCount <= 0) return false
  return upload.partCount === Math.ceil(expected.byteSize / upload.partSizeBytes)
}

async function uploadAllParts(
  upload: PlatformUpload,
  data: Buffer,
  contentType: string,
  uploadPart: UploadPartFn,
): Promise<void> {
  const grant = upload.uploadGrant
  if (grant === undefined) uploadMismatch()
  if (data.byteLength !== upload.byteSize) uploadMismatch()
  let uploaded = 0
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const { start, end } = partRange(upload.byteSize, upload.partSizeBytes, partNumber)
    const chunk = data.subarray(start, end)
    const expectedLength = Math.min(upload.partSizeBytes, upload.byteSize - start)
    if (chunk.byteLength !== expectedLength || expectedLength <= 0) uploadMismatch()
    const target = uploadGrantUrl(grant.url, partNumber)
    if (target === undefined) uploadMismatch()
    const ok = await uploadPart(target, chunk, contentType)
    if (!ok) {
      accessFail('PLATFORM_REQUEST_FAILED', '中台拒绝或无法完成请求', 502, 'platform_upload_part_failed')
    }
    uploaded += chunk.byteLength
  }
  if (uploaded !== upload.byteSize) uploadMismatch()
}

function versionMismatch(): never {
  return accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
}

function versionMatches(
  version: PlatformVersion,
  media: { mimeType: string; bytes: number; sha256: string },
): boolean {
  if (version.status !== 'ready' || version.versionId.length === 0) return false
  if (version.sha256 !== media.sha256 || version.byteSize !== media.bytes) return false
  return normalizedContentType(version.contentType) === normalizedContentType(media.mimeType)
}

export type UploadedMedia = {
  uploadId: string
  platformVersionId: string
  deduplicated: boolean
}

export async function uploadMediaVersion(
  platform: Pick<PlatformAssetsClient, 'createUpload' | 'completeUpload'>,
  caller: PlatformCaller,
  media: { name: string; mimeType: string; bytes: number; sha256: string; data: Buffer },
  uploadPart: UploadPartFn,
  options: { retentionClass?: 'temp' | 'original' | 'result' } = {},
): Promise<UploadedMedia> {
  const expected = {
    fileName: media.name,
    contentType: media.mimeType,
    byteSize: media.bytes,
    ...(options.retentionClass === undefined ? {} : { retentionClass: options.retentionClass }),
  }
  if (!Number.isSafeInteger(media.bytes) || media.bytes < 0 || media.data.byteLength !== media.bytes) {
    uploadMismatch()
  }
  const upload = await platform.createUpload(caller, expected)
  if (!uploadMatches(upload, expected)) uploadMismatch()
  await uploadAllParts(upload, media.data, media.mimeType, uploadPart)
  const completed = await platform.completeUpload(caller, upload.uploadId, {
    sha256: media.sha256,
    byteSize: media.bytes,
  })
  const version = completed.version
  if (!versionMatches(version, media)) versionMismatch()
  return {
    uploadId: upload.uploadId,
    platformVersionId: version.versionId,
    deduplicated: completed.deduplicated,
  }
}
