import { importReference } from './remake-api.ts'
import { assetsBasePath, invalidResponse, readPayload, requestJson } from './remake-http.ts'
import type { RemakeFailure, RemakeImportOutcome, RemakeResult } from './remake-types.ts'
import { asRecord, finiteNumber, text } from './remake-values.ts'

type UploadTicket = {
  uploadId: string
  partSizeBytes: number
  partCount: number
  grantUrl: string
}

type PreparedReferenceFile = {
  readonly bytes: Uint8Array
  readonly contentType: string
  readonly sha256: string
}

type PreparedFileResult =
  | { readonly ok: true; readonly file: PreparedReferenceFile }
  | { readonly ok: false; readonly error: RemakeFailure }

type UploadSession = {
  readonly assetsBase: string
  readonly uploadId: string
  readonly fileName: string
  readonly sha256: string
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  const view = new Uint8Array(digest)
  return Array.from(view, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function positiveNumber(value: unknown): number | undefined {
  const number = finiteNumber(value)
  return number !== undefined && number > 0 ? number : undefined
}

function nonEmptyText(value: unknown): string | undefined {
  const valueText = text(value)
  return valueText === undefined || valueText === '' ? undefined : valueText
}

function ticketUploadFields(upload: Record<string, unknown>) {
  const uploadId = nonEmptyText(upload.uploadId)
  const partSizeBytes = positiveNumber(upload.partSizeBytes)
  const partCount = positiveNumber(upload.partCount)
  if (uploadId === undefined) return undefined
  if (partSizeBytes === undefined) return undefined
  if (partCount === undefined) return undefined
  return { uploadId, partSizeBytes, partCount }
}

function ticketGrantFields(grant: Record<string, unknown> | undefined) {
  if (grant === undefined) return undefined
  if (grant.method !== 'PUT') return undefined
  const grantUrl = nonEmptyText(grant.url)
  if (grantUrl === undefined) return undefined
  return { grantUrl }
}

function ticketFields(payload: Record<string, unknown>): UploadTicket | undefined {
  if (payload.status !== 'ok') return undefined
  const upload = asRecord(payload.upload)
  if (upload === undefined) return undefined
  const uploadFields = ticketUploadFields(upload)
  if (uploadFields === undefined) return undefined
  const grant = ticketGrantFields(asRecord(upload.uploadGrant))
  if (grant === undefined) return undefined
  return { ...uploadFields, ...grant }
}

function parseUploadTicket(payload: Record<string, unknown>, status: number): RemakeResult<UploadTicket> {
  const fields = ticketFields(payload)
  if (fields === undefined) return invalidResponse(status)
  return { ok: true, status, value: fields }
}

function uploadStageFailure(
  status: number,
  payload: Record<string, unknown> | undefined,
  fallback: string,
): RemakeResult<never> {
  return {
    ok: false,
    error: {
      status,
      code: text(payload?.code) ?? 'REMAKE_UPLOAD_FAILED',
      message: text(payload?.message) ?? fallback,
    },
  }
}

async function putUploadParts(
  ticket: UploadTicket,
  bytes: Uint8Array,
  contentType: string,
): Promise<RemakeResult<null>> {
  for (let partNumber = 1; partNumber <= ticket.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * ticket.partSizeBytes
    const part = bytes.slice(offset, offset + ticket.partSizeBytes)
    const separator = ticket.grantUrl.includes('?') ? '&' : '?'
    let response: Response
    try {
      response = await fetch(`${ticket.grantUrl}${separator}partNumber=${partNumber}`, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: part as unknown as BodyInit,
        credentials: 'omit',
      })
    } catch {
      return uploadStageFailure(0, undefined, '参考片分片上传失败，请检查网络后重试')
    }
    if (!response.ok) {
      const payload = await readPayload(response)
      return uploadStageFailure(response.status, payload, '参考片分片上传失败，请重试')
    }
  }
  return { ok: true, status: 200, value: null }
}

function fileFailure(code: string, message: string): PreparedFileResult {
  return { ok: false, error: { status: 0, code, message } }
}

async function prepareReferenceFile(file: File): Promise<PreparedFileResult> {
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return fileFailure('REMAKE_FILE_READ_FAILED', '读取参考片文件失败')
  }
  if (bytes.byteLength === 0) {
    return fileFailure('REMAKE_FILE_EMPTY', '参考片文件为空，请重新选择')
  }
  const contentType = file.type.trim() || 'video/mp4'
  let sha256: string
  try {
    sha256 = await sha256Hex(bytes)
  } catch {
    return fileFailure('REMAKE_HASH_FAILED', '计算参考片摘要失败')
  }
  return { ok: true, file: { bytes, contentType, sha256 } }
}

async function startReferenceUpload(
  assetsBase: string,
  fileName: string,
  file: PreparedReferenceFile,
): Promise<RemakeResult<UploadTicket>> {
  const started = await requestJson(`${assetsBase}/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName,
      contentType: file.contentType,
      byteSize: file.bytes.byteLength,
    }),
  })
  if (!started.ok) return started
  return parseUploadTicket(started.payload, started.status)
}

export type UploadedAssetRef = {
  readonly assetId: string
  readonly versionId: string
  readonly sha256: string
  readonly contentType: string
  readonly fileName: string
  readonly kind: 'image' | 'video'
}

async function completeAssetUpload(
  session: UploadSession,
  file: PreparedReferenceFile,
  category: 'image' | 'video',
): Promise<RemakeResult<UploadedAssetRef>> {
  const completed = await requestJson(
    `${session.assetsBase}/uploads/${encodeURIComponent(session.uploadId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha256: session.sha256,
        name: session.fileName,
        category,
        purpose: 'reference',
      }),
    },
  )
  if (!completed.ok) return completed
  const asset = asRecord(completed.payload.asset)
  const version = asRecord(completed.payload.version) ?? asRecord(asset?.currentVersion)
  const assetId = text(asset?.id)
  const versionId = text(version?.versionId)
  if (completed.payload.status !== 'ok' || !assetId || !versionId) {
    return invalidResponse(completed.status)
  }
  return {
    ok: true,
    status: completed.status,
    value: {
      assetId,
      versionId,
      sha256: session.sha256,
      contentType: file.contentType,
      fileName: session.fileName,
      kind: category,
    },
  }
}

export async function uploadAssetMedia(
  workspaceId: string,
  projectId: string,
  file: File,
  category: 'image' | 'video',
): Promise<RemakeResult<UploadedAssetRef>> {
  const prepared = await prepareReferenceFile(file)
  if (!prepared.ok) return prepared
  const assetsBase = assetsBasePath(workspaceId, projectId)
  const ticket = await startReferenceUpload(assetsBase, file.name, prepared.file)
  if (!ticket.ok) return ticket
  const uploaded = await putUploadParts(ticket.value, prepared.file.bytes, prepared.file.contentType)
  if (!uploaded.ok) return uploaded
  return completeAssetUpload(
    { assetsBase, uploadId: ticket.value.uploadId, fileName: file.name, sha256: prepared.file.sha256 },
    prepared.file,
    category,
  )
}

export async function uploadReferenceVideo(
  workspaceId: string,
  projectId: string,
  file: File,
): Promise<RemakeResult<RemakeImportOutcome>> {
  const uploaded = await uploadAssetMedia(workspaceId, projectId, file, 'video')
  if (!uploaded.ok) return uploaded
  return importReference(workspaceId, projectId, {
    assetId: uploaded.value.assetId,
    versionId: uploaded.value.versionId,
  })
}
