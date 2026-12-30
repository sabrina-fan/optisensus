import { sendUploadPart } from './upload-part.ts'
import { uploadRecovery, verifiedPartNumbers } from './upload-recovery.ts'
import { directGrant, UploadPartError, type PartGrant } from './upload-grant.ts'
import { asRecord } from './identity-client.ts'
import { requestImageJson, imageCreationProjectBase } from './image-creation-http.ts'
import { textOf } from './image-creation-parse.ts'
import { partBoundsOf, sha256OfBlob, totalPartCount } from './upload-stream.ts'
import type {
  ImageCreationAsset,
  ImageCreationError,
  ImageCreationReference,
} from './image-creation-types.ts'

type UploadTicket = {
  uploadId: string
  partSizeBytes: number
  partCount: number
  grant: PartGrant
}

type PreparedImage = {
  file: File
  byteSize: number
  contentType: string
  sha256: string
}

type PreparedResult = { ok: true; value: PreparedImage } | { ok: false; error: ImageCreationError }

type UploadedImageReference = {
  reference: ImageCreationReference
  asset: ImageCreationAsset
}

type UploadResult =
  | { ok: true; value: UploadedImageReference }
  | { ok: false; error: ImageCreationError; closed?: boolean }

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

async function prepareImage(file: File): Promise<PreparedResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: { code: 'IMAGE_REFERENCE_TYPE_INVALID', message: '仅支持上传图片作为参考图' } }
  }
  if (file.size === 0) {
    return { ok: false, error: { code: 'IMAGE_UPLOAD_EMPTY', message: '参考图文件为空，请重新选择' } }
  }
  let sha256: string
  try {
    sha256 = await sha256OfBlob(file)
  } catch {
    return { ok: false, error: { code: 'IMAGE_UPLOAD_HASH_FAILED', message: '计算参考图摘要失败，请重试' } }
  }
  return { ok: true, value: { file, byteSize: file.size, contentType: file.type, sha256 } }
}

function parseUploadGrant(value: unknown): { grant: PartGrant } | undefined {
  const grant = asRecord(value)
  const grantUrl = textOf(grant?.url)
  if (!grantUrl || grant?.method !== 'PUT') return undefined
  return { grant: { url: grantUrl, method: grant.method, expiresAt: grant.expiresAt } }
}

function parseUploadCore(value: unknown): Omit<UploadTicket, 'grant'> | undefined {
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

async function putMissingParts(
  ticket: UploadTicket,
  file: PreparedImage,
  verified: ReadonlySet<number>,
  signal?: AbortSignal,
) {
  for (let part = 1; part <= ticket.partCount; part += 1) {
    signal?.throwIfAborted()
    if (verified.has(part)) continue
    const bounds = partBoundsOf(file.byteSize, ticket.partSizeBytes, part)
    if (!bounds) throw new UploadPartError('IMAGE_RESPONSE_INVALID', '上传会话异常')
    await sendUploadPart(ticket.grant, part, file.contentType, file.file.slice(bounds.start, bounds.end))
  }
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
  if (!reply.ok) throw new UploadPartError(reply.error.code, reply.error.message, reply.status)
  const value = parseCompletedImage(reply.payload, input)
  if (!value) {
    return {
      ok: false,
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '参考图上传响应异常，请刷新素材列表' },
    }
  }
  return { ok: true, value }
}

function startOrRenew(base: string, image: PreparedImage, uploadId?: string) {
  if (uploadId) {
    return requestImageJson(
      `${base}/uploads/${encodeURIComponent(uploadId)}/grant`,
      { method: 'POST' },
      '无法续签参考图上传，请核对权限和有效期',
    )
  }
  return requestImageJson(
    `${base}/uploads`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: image.file.name,
        contentType: image.contentType,
        byteSize: image.byteSize,
      }),
    },
    '参考图上传初始化失败，请重试',
  )
}

function verifiedResume(image: PreparedImage, ticket: UploadTicket, previous: string, raw: unknown) {
  const upload = asRecord(raw)
  if (
    !directGrant(ticket.grant) ||
    ticket.uploadId !== previous ||
    upload?.status !== 'pending' ||
    upload.fileName !== image.file.name ||
    upload.contentType !== image.contentType ||
    upload.byteSize !== image.byteSize
  ) {
    throw new UploadPartError('IMAGE_RESPONSE_INVALID', '续签会话与原参考图不符')
  }
  return verifiedPartNumbers(image.file, ticket.partSizeBytes, upload.uploadedParts)
}

async function openUpload(
  base: string,
  image: PreparedImage,
  previous: string | undefined,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const started = await startOrRenew(base, image, previous)
  if (!started.ok) {
    const message = previous ? '无法续签参考图上传，请核对权限和有效期' : started.error.message
    throw new UploadPartError(started.error.code, message, started.status)
  }
  const ticket = parseTicket(started.payload)
  if (!ticket || totalPartCount(image.byteSize, ticket.partSizeBytes) !== ticket.partCount) {
    throw new UploadPartError('IMAGE_RESPONSE_INVALID', '上传凭据响应异常')
  }
  const verified = previous
    ? await verifiedResume(image, ticket, previous, started.payload.upload)
    : new Set<number>()
  return { ticket, verified }
}

// 临时授权失效仍可续签。只有服务端明确关闭上传时才放弃旧编号。
function closedUpload(error: unknown): error is UploadPartError {
  return (
    error instanceof UploadPartError &&
    error.status === 409 &&
    ['ASSET_UPLOAD_EXPIRED', 'UPLOAD_EXPIRED', 'UPLOAD_NOT_PENDING'].includes(error.code)
  )
}

async function transfer(
  base: string,
  image: PreparedImage,
  recovery: ReturnType<typeof uploadRecovery>,
  signal?: AbortSignal,
): Promise<UploadResult> {
  const { file, sha256, byteSize } = image
  let pending = recovery.find(file, sha256)
  try {
    const { ticket, verified } = await openUpload(base, image, pending, signal)
    signal?.throwIfAborted()
    if (!pending && directGrant(ticket.grant)) {
      pending = ticket.uploadId
      recovery.save(file, sha256, pending)
    }
    await putMissingParts(ticket, image, verified, signal)
    signal?.throwIfAborted()
    const result = await completeUpload(base, ticket, { name: file.name, sha256, byteSize })
    if (result.ok && pending) recovery.clear(pending)
    return result
  } catch (error) {
    if (pending && closedUpload(error)) {
      recovery.clear(pending)
      return { ok: false, closed: true, error: { code: error.code, message: '上传会话已结束' } }
    }
    throw error
  }
}

export async function uploadImageReference(
  workspaceId: string,
  projectId: string,
  file: File,
  manual?: { actorId: string; taskId: string | null; signal: AbortSignal },
): Promise<UploadResult> {
  const prepared = await prepareImage(file)
  if (!prepared.ok) return prepared
  const base = `${imageCreationProjectBase(workspaceId, projectId)}/assets`
  const recovery = uploadRecovery(
    manual ? ['ic-007-reference', manual.actorId, workspaceId, projectId, manual.taskId ?? 'draft'] : [],
  )
  try {
    return await transfer(base, prepared.value, recovery, manual?.signal)
  } catch (error) {
    if (error instanceof UploadPartError) return { ok: false, error }
    return { ok: false, error: { code: 'IMAGE_UPLOAD_FAILED', message: '参考图上传中断' } }
  }
}

export async function currentActor() {
  const session = await requestImageJson('/api/auth/get-session')
  const id = session.ok && asRecord(session.payload.user)?.id
  return typeof id === 'string' && id.trim() ? id : undefined
}
