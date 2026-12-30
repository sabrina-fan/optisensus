import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from '../identity-client.ts'
import { sendUploadPart } from '../upload-part.ts'
import { verifiedPartNumbers } from '../upload-recovery.ts'
import { partBoundsOf, sha256OfBlob, totalPartCount } from '../upload-stream.ts'
import { workbenchProjectsPath } from '../workspace-client.ts'
import type { WorkbenchKind } from '../workbench-model.ts'

export type Scope = { workspaceId: string; workbench: WorkbenchKind; projectId: string }
export type Source = { file: File; contentType: string; category: 'image' | 'video' | 'audio' }
export type Receipt = { assetId: string; version: string }
type Progress = (sent: number, total: number) => void

export class IntakeError extends Error {}

async function request(path: string, signal: AbortSignal, body?: JsonRecord) {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const result = await readJsonRecord(response)
  signal.throwIfAborted()
  if (!response.ok) throw new IntakeError(safeErrorMessage(result, '上传失败，请重试'))
  if (result?.status !== 'ok') throw new IntakeError('未收到有效回执，请重试')
  return result
}

function matchingUpload(payload: JsonRecord, source: Source) {
  const upload = asRecord(payload.upload)
  const { file, contentType } = source
  if (
    !upload ||
    upload.fileName !== file.name ||
    upload.byteSize !== file.size ||
    upload.contentType !== contentType
  )
    throw new IntakeError('上传信息与所选文件不符')
  return upload
}

function ticket(payload: JsonRecord, source: Source, expected?: string) {
  const upload = matchingUpload(payload, source)
  const { uploadId, partCount, partSizeBytes, status, uploadedParts, versionId } = upload
  if (
    typeof uploadId !== 'string' ||
    !uploadId ||
    (expected !== undefined && uploadId !== expected) ||
    typeof partSizeBytes !== 'number' ||
    !Number.isSafeInteger(partSizeBytes) ||
    partSizeBytes <= 0 ||
    typeof partCount !== 'number' ||
    partCount !== totalPartCount(source.file.size, partSizeBytes)
  )
    throw new IntakeError('上传会话不匹配')
  return {
    uploadId,
    partCount,
    partSizeBytes,
    status,
    uploadedParts,
    versionId,
    grant: asRecord(upload.uploadGrant),
  }
}

async function sendMissing(
  session: ReturnType<typeof ticket>,
  source: Source,
  progress: Progress,
  signal: AbortSignal,
) {
  const { file, contentType } = source
  const { grant, partSizeBytes, partCount } = session
  if (session.status !== 'pending' || typeof grant?.url !== 'string' || grant.method !== 'PUT')
    throw new IntakeError('上传授权不可用，请重试')
  const verified = await verifiedPartNumbers(file, partSizeBytes, session.uploadedParts)
  let sent = verified.size
  progress(sent, partCount)
  for (let part = 1; part <= partCount; part++) {
    if (verified.has(part)) continue
    signal.throwIfAborted()
    const bounds = partBoundsOf(file.size, partSizeBytes, part)
    if (!bounds) throw new IntakeError('分片范围异常')
    await sendUploadPart(
      { url: grant.url, method: grant.method, expiresAt: grant.expiresAt },
      part,
      contentType,
      file.slice(bounds.start, bounds.end),
    )
    progress(++sent, partCount)
  }
}

function activeAsset(payload: JsonRecord, projectId: string) {
  const asset = asRecord(payload.asset)
  if (
    !asset ||
    typeof asset.id !== 'string' ||
    !asset.id ||
    asset.status !== 'active' ||
    asset.projectId !== projectId
  )
    throw new IntakeError('项目尚未确认文件版本，请重试')
  return asset.id
}

function matchingVersion(payload: JsonRecord, source: Source, digest: string, expected: unknown) {
  const version = asRecord(payload.version)
  if (
    !version ||
    typeof version.versionId !== 'string' ||
    !version.versionId ||
    version.sha256 !== digest ||
    version.byteSize !== source.file.size ||
    version.contentType !== source.contentType ||
    (expected !== undefined && expected !== version.versionId)
  )
    throw new IntakeError('项目尚未确认文件版本，请重试')
  return version.versionId
}

function receipt(
  result: JsonRecord,
  source: Source,
  projectId: string,
  digest: string,
  expected: unknown,
): Receipt {
  const assetId = activeAsset(result, projectId)
  const version = matchingVersion(result, source, digest, expected)
  const ref = asRecord(result.reference)
  if (
    !ref ||
    ref.assetId !== assetId ||
    ref.projectId !== projectId ||
    ref.state !== 'active' ||
    ref.versionId !== version
  )
    throw new IntakeError('项目尚未确认文件版本，请重试')
  return { assetId, version }
}

export function projectUpload(scope: Scope, source: Source) {
  const { file, contentType, category } = source
  const base =
    workbenchProjectsPath(scope.workspaceId, scope.workbench) +
    '/' +
    encodeURIComponent(scope.projectId) +
    '/assets/uploads'
  let id: string | undefined
  let digest: string | undefined
  return async (progress: Progress, signal: AbortSignal) => {
    digest ??= await sha256OfBlob(file)
    signal.throwIfAborted()
    const initial = id
      ? await request(base + '/' + encodeURIComponent(id), signal)
      : await request(base, signal, { fileName: file.name, byteSize: file.size, contentType })
    const session = ticket(initial, source, id)
    const path = base + '/' + encodeURIComponent(session.uploadId)
    const resume = !!id
    id = session.uploadId
    if (session.status === 'expired') {
      id = undefined
      throw new IntakeError('上传已过期，请重新上传')
    }
    if (session.status !== 'ready') {
      const pending = resume ? ticket(await request(path + '/grant', signal, {}), source, id) : session
      await sendMissing(pending, source, progress, signal)
    }
    signal.throwIfAborted()
    const result = await request(path + '/complete', signal, {
      name: file.name,
      sha256: digest,
      category,
      purpose: 'reference',
    })
    return receipt(result, source, scope.projectId, digest, session.versionId)
  }
}
