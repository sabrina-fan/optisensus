import { asRecord } from './identity-client.ts'
import { readImagePayload, requestImageJson, imageCreationProjectBase } from './image-creation-http.ts'
import { parseImageError, textOf } from './image-creation-parse.ts'
import type {
  ImageCreationAsset,
  ImageCreationError,
  ImageCreationReference,
} from './image-creation-types.ts'

type UploadTicket = {
  uploadId: string
  partSizeBytes: number
  partCount: number
  grantUrl: string
}

type PreparedImage = {
  bytes: Uint8Array
  contentType: string
  sha256: string
}

type PreparedResult = { ok: true; value: PreparedImage } | { ok: false; error: ImageCreationError }

export type UploadedImageReference = {
  reference: ImageCreationReference
  asset: ImageCreationAsset
}

type UploadResult = { ok: true; value: UploadedImageReference } | { ok: false; error: ImageCreationError }

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function prepareImage(file: File): Promise<PreparedResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: { code: 'IMAGE_REFERENCE_TYPE_INVALID', message: '仅支持上传图片作为参考图' } }
  }
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return { ok: false, error: { code: 'IMAGE_UPLOAD_READ_FAILED', message: '读取参考图文件失败，请重试' } }
  }
  if (bytes.byteLength === 0) {
    return { ok: false, error: { code: 'IMAGE_UPLOAD_EMPTY', message: '参考图文件为空，请重新选择' } }
  }
  let sha256: string
  try {
    sha256 = await sha256Hex(bytes)
  } catch {
    return { ok: false, error: { code: 'IMAGE_UPLOAD_HASH_FAILED', message: '计算参考图摘要失败，请重试' } }
  }
  return { ok: true, value: { bytes, contentType: file.type, sha256 } }
}

function parseUploadGrant(value: unknown): { grantUrl: string } | undefined {
  const grant = asRecord(value)
  const grantUrl = textOf(grant?.url)
  if (!grantUrl || grant?.method !== 'PUT') return undefined
  return { grantUrl }
}

function parseUploadCore(value: unknown): Omit<UploadTicket, 'grantUrl'> | undefined {
  const upload = asRecord(value)
  if (!upload) return undefined
  const uploadId = textOf(upload.uploadId)
  const partSizeBytes = positiveInt(upload.partSizeBytes)
  const partCount = positiveInt(upload.partCount)
  if (!uploadId || !partSizeBytes || !partCount) return undefined
  return { uploadId, partSizeBytes, partCount }
}

function parseTicket(payload: Record<string, unknown>): UploadTicket | undefined {
  if (payload.status !== 'ok') return undefined
  const core = parseUploadCore(payload.upload)
  const grant = parseUploadGrant(asRecord(payload.upload)?.uploadGrant)
  return core && grant ? { ...core, ...grant } : undefined
}

async function putPart(
  ticket: UploadTicket,
  bytes: Uint8Array,
  contentType: string,
  part: number,
): Promise<Response | undefined> {
  const offset = (part - 1) * ticket.partSizeBytes
  const chunk = bytes.slice(offset, offset + ticket.partSizeBytes)
  const separator = ticket.grantUrl.includes('?') ? '&' : '?'
  try {
    return await fetch(`${ticket.grantUrl}${separator}partNumber=${part}`, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: chunk as unknown as BodyInit,
      credentials: 'omit',
    })
  } catch {
    return undefined
  }
}

async function putAllParts(ticket: UploadTicket, file: PreparedImage): Promise<UploadResult | null> {
  for (let part = 1; part <= ticket.partCount; part += 1) {
    const response = await putPart(ticket, file.bytes, file.contentType, part)
    if (response === undefined) {
      return { ok: false, error: { code: 'IMAGE_UPLOAD_NETWORK_ERROR', message: '参考图上传中断，请重试' } }
    }
    if (!response.ok) {
      const payload = await readImagePayload(response)
      return {
        ok: false,
        error: parseImageError(payload, 'IMAGE_UPLOAD_FAILED', '参考图分片上传失败，请重试'),
      }
    }
  }
  return null
}

type UploadedVersion = {
  assetId: string
  assetName: string
  versionId: string
  digest: string
  contentType: string
  byteSize: number
}

function parseCompletedVersion(payload: Record<string, unknown>): UploadedVersion | undefined {
  const asset = asRecord(payload.asset)
  const version = asRecord(payload.version)
  if (!asset || !version) return undefined
  const assetId = textOf(asset.id)
  const assetName = textOf(asset.name)
  const versionId = textOf(version.versionId)
  const digest = textOf(version.sha256)
  const contentType = textOf(version.contentType)
  const byteSize = positiveInt(version.byteSize)
  if (!assetId || !assetName || !versionId || !digest || !contentType || !byteSize) return undefined
  if (!contentType.startsWith('image/')) return undefined
  return { assetId, assetName, versionId, digest, contentType, byteSize }
}

function parseCompletedImage(
  payload: Record<string, unknown>,
  input: { name: string; sha256: string; byteSize: number },
): UploadedImageReference | undefined {
  if (payload.status !== 'ok') return undefined
  const version = parseCompletedVersion(payload)
  if (!version || version.digest !== input.sha256 || version.byteSize !== input.byteSize) return undefined
  return {
    reference: {
      assetId: version.assetId,
      versionId: version.versionId,
      name: input.name,
      contentType: version.contentType,
    },
    asset: {
      id: version.assetId,
      name: version.assetName,
      versionId: version.versionId,
      contentType: version.contentType,
      byteSize: version.byteSize,
      digest: version.digest,
    },
  }
}

async function completeUpload(
  base: string,
  ticket: UploadTicket,
  input: { name: string; sha256: string; byteSize: number },
): Promise<UploadResult> {
  const reply = await requestImageJson(
    `${base}/uploads/${encodeURIComponent(ticket.uploadId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha256: input.sha256,
        name: input.name,
        category: 'image',
        purpose: 'reference',
      }),
    },
    '参考图登记失败，请重试',
  )
  if (!reply.ok) return { ok: false, error: reply.error }
  const value = parseCompletedImage(reply.payload, input)
  if (!value) {
    return {
      ok: false,
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '参考图上传响应异常，请刷新素材列表' },
    }
  }
  return { ok: true, value }
}

export async function uploadImageReference(
  workspaceId: string,
  projectId: string,
  file: File,
): Promise<UploadResult> {
  const prepared = await prepareImage(file)
  if (!prepared.ok) return prepared
  const base = `${imageCreationProjectBase(workspaceId, projectId)}/assets`
  const started = await requestImageJson(
    `${base}/uploads`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        contentType: prepared.value.contentType,
        byteSize: prepared.value.bytes.byteLength,
      }),
    },
    '参考图上传初始化失败，请重试',
  )
  if (!started.ok) return { ok: false, error: started.error }
  const ticket = parseTicket(started.payload)
  if (!ticket) {
    return { ok: false, error: { code: 'IMAGE_RESPONSE_INVALID', message: '上传凭据响应异常' } }
  }
  const failedPart = await putAllParts(ticket, prepared.value)
  if (failedPart) return failedPart
  return completeUpload(base, ticket, {
    name: file.name,
    sha256: prepared.value.sha256,
    byteSize: prepared.value.bytes.byteLength,
  })
}
