import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { ScriptPairingApiError } from './script-pairing-client.ts'

export type UploadedVideoAsset = { assetId: string; versionId: string }

type UploadSession = {
  uploadId: string
  partSize: number
  partCount: number
  grantUrl: string
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function scriptPairingAssetsBase(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/assets`
}

async function fetchJson(path: string, init: RequestInit, fallback: string): Promise<JsonRecord> {
  let response: Response
  try {
    response = await fetch(path, { ...init, cache: 'no-store', credentials: 'same-origin' })
  } catch {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_UPLOAD_FAILED', '网络异常，上传失败', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok || !payload) {
    throw new ScriptPairingApiError(
      typeof payload?.code === 'string' ? payload.code : 'SCRIPT_PAIRING_UPLOAD_FAILED',
      safeErrorMessage(payload, fallback),
      response.status,
    )
  }
  return payload
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

function stringField(record: JsonRecord | undefined, key: string): string | undefined {
  const value = record?.[key]
  return typeof value === 'string' ? value : undefined
}

function readUploadSession(payload: JsonRecord): UploadSession {
  const upload = asRecord(payload.upload)
  const grant = asRecord(upload?.uploadGrant)
  const uploadId = stringField(upload, 'uploadId')
  const partSize = positiveInteger(upload?.partSizeBytes)
  const grantUrl = stringField(grant, 'url')
  if (!uploadId || !partSize || !grantUrl) {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_RESPONSE_INVALID', '上传会话响应异常', 201)
  }
  const partCount = positiveInteger(upload?.partCount) ?? 0
  return { uploadId, partSize, partCount, grantUrl }
}

async function putUploadPart(
  session: UploadSession,
  partNumber: number,
  contentType: string,
  part: Uint8Array,
): Promise<void> {
  const separator = session.grantUrl.includes('?') ? '&' : '?'
  const uploaded = await fetch(`${session.grantUrl}${separator}partNumber=${partNumber}`, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: part as unknown as BodyInit,
    credentials: 'omit',
  }).catch(() => null)
  if (!uploaded || !uploaded.ok) {
    throw new ScriptPairingApiError(
      'SCRIPT_PAIRING_UPLOAD_FAILED',
      '原片分片上传失败，请重试',
      uploaded?.status ?? 0,
    )
  }
}

async function putUploadParts(session: UploadSession, bytes: Uint8Array, contentType: string): Promise<void> {
  for (let partNumber = 1; partNumber <= session.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * session.partSize
    const part = bytes.subarray(offset, offset + session.partSize)
    await putUploadPart(session, partNumber, contentType, part)
  }
}

function readCompletedAsset(payload: JsonRecord): UploadedVideoAsset {
  const asset = asRecord(payload.asset)
  const version = asRecord(payload.version) ?? asRecord(asset?.currentVersion)
  const assetId = typeof asset?.id === 'string' ? asset.id : undefined
  const versionId = typeof version?.versionId === 'string' ? version.versionId : undefined
  if (!assetId || !versionId) {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_RESPONSE_INVALID', '完成上传响应异常', 201)
  }
  return { assetId, versionId }
}

export async function uploadCyVideoFile(assetsBase: string, file: File): Promise<UploadedVideoAsset> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength === 0) {
    throw new ScriptPairingApiError('SCRIPT_PAIRING_FILE_EMPTY', '原片文件为空，请重新选择', 0)
  }
  const contentType = file.type.trim() || 'video/mp4'
  const sha256 = await sha256Hex(bytes)
  const started = await fetchJson(
    `${assetsBase}/uploads`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, contentType, byteSize: bytes.byteLength }),
    },
    '创建原片上传会话失败',
  )
  const session = readUploadSession(started)
  await putUploadParts(session, bytes, contentType)
  const completed = await fetchJson(
    `${assetsBase}/uploads/${encodeURIComponent(session.uploadId)}/complete`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha256, name: file.name, category: 'video', purpose: 'source' }),
    },
    '完成原片上传失败',
  )
  return readCompletedAsset(completed)
}
