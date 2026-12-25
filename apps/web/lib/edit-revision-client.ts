import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import type { ConflictResolution, RevisionWorkspaceData } from './edit-revision-types.ts'

export class EditRevisionApiError extends Error {
  override readonly name = 'EditRevisionApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function editRevisionBasePath(workspaceId: string, projectId: string, editId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/edits/${encodeURIComponent(editId)}`
}

export function projectAssetsBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/assets`
}

async function requestWorkspace(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<{ workspace: RevisionWorkspaceData; raw: Record<string, unknown> }> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'EDIT_REVISION_REQUEST_FAILED'
    throw new EditRevisionApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  const workspace = payload?.workspace as RevisionWorkspaceData | undefined
  if (!workspace || typeof workspace !== 'object') {
    throw new EditRevisionApiError('EDIT_REVISION_RESPONSE_INVALID', fallback, response.status)
  }
  return { workspace, raw: payload ?? {} }
}

function postInit(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export async function fetchRevisionWorkspace(base: string): Promise<RevisionWorkspaceData> {
  return (await requestWorkspace(`${base}/revisions`, undefined, '批注与修订工作区加载失败')).workspace
}

export type CreateAnnotationRequest = {
  body: string
  targetRevision: number
  targetFlowVersion: number
  conflictResolution?: ConflictResolution | null
  attachments: {
    id: string
    kind: 'frame_job' | 'player_capture' | 'static'
    frameJobId?: string
    assetId?: string
    versionId?: string
    sourceVersionId?: string
    seconds?: string
    width?: number
    height?: number
  }[]
}

function toAttachmentPayload(
  att: CreateAnnotationRequest['attachments'][number],
): CreateAnnotationRequest['attachments'][number] {
  const includeDimensions = att.kind !== 'frame_job'
  return {
    id: att.id,
    kind: att.kind,
    ...(att.frameJobId === undefined ? {} : { frameJobId: att.frameJobId }),
    ...(att.assetId === undefined ? {} : { assetId: att.assetId }),
    ...(att.versionId === undefined ? {} : { versionId: att.versionId }),
    ...(att.sourceVersionId === undefined ? {} : { sourceVersionId: att.sourceVersionId }),
    ...(att.seconds === undefined ? {} : { seconds: att.seconds }),
    ...(!includeDimensions || att.width === undefined ? {} : { width: att.width }),
    ...(!includeDimensions || att.height === undefined ? {} : { height: att.height }),
  }
}

export async function createRevisionAnnotation(
  base: string,
  input: CreateAnnotationRequest,
): Promise<RevisionWorkspaceData> {
  const payload: CreateAnnotationRequest = {
    body: input.body,
    targetRevision: input.targetRevision,
    targetFlowVersion: input.targetFlowVersion,
    conflictResolution: input.conflictResolution ?? null,
    attachments: input.attachments.map(toAttachmentPayload),
  }
  return (await requestWorkspace(`${base}/annotations`, postInit(payload), '保存批注失败')).workspace
}

export async function removeRevisionAttachment(
  base: string,
  annotationId: string,
  attachmentId: string,
): Promise<RevisionWorkspaceData> {
  const path = `${base}/annotations/${encodeURIComponent(annotationId)}/attachments/${encodeURIComponent(attachmentId)}/remove`
  return (await requestWorkspace(path, postInit({}), '移除批注附件失败')).workspace
}

export type GeneratePatchRequest = {
  templateId: string
  templateVersion: number
  profileKey: string
  parameters?: Record<string, unknown>
  prompt: string
  annotationIds: string[]
  expectedRevision: number
  expectedFlowVersion: number
  idempotencyKey: string
  replacementAsset?: { assetId: string; versionId: string } | null
}

export async function generateRevisionPatch(
  base: string,
  input: GeneratePatchRequest,
): Promise<RevisionWorkspaceData> {
  return (await requestWorkspace(`${base}/patches/generate`, postInit(input), '生成配方补丁失败')).workspace
}

export async function applyRevisionPatch(
  base: string,
  patchId: string,
  input: { expectedRevision: number; expectedFlowVersion: number; note?: string },
): Promise<RevisionWorkspaceData> {
  const path = `${base}/patches/${encodeURIComponent(patchId)}/apply`
  return (await requestWorkspace(path, postInit(input), '应用配方补丁失败')).workspace
}

export async function rejectRevisionPatch(
  base: string,
  patchId: string,
  reason: string,
): Promise<RevisionWorkspaceData> {
  const path = `${base}/patches/${encodeURIComponent(patchId)}/reject`
  return (await requestWorkspace(path, postInit({ reason }), '驳回配方补丁失败')).workspace
}

export async function undoRevision(
  base: string,
  input: { expectedRevision: number; expectedFlowVersion: number; reason: string },
): Promise<RevisionWorkspaceData> {
  return (await requestWorkspace(`${base}/revisions/undo`, postInit(input), '撤销修订失败')).workspace
}

async function sha256OfBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

export type UploadedProjectImage = {
  assetId: string
  versionId: string
  fileName: string
  sha256: string
  byteSize: number
  contentType: string
}

async function uploadImageParts(
  upload: { uploadGrant: { url: string }; partSizeBytes: number; partCount: number },
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  for (let index = 0; index < upload.partCount; index += 1) {
    const chunk = bytes.subarray(index * upload.partSizeBytes, (index + 1) * upload.partSizeBytes)
    const sep = upload.uploadGrant.url.includes('?') ? '&' : '?'
    const putResp = await fetch(`${upload.uploadGrant.url}${sep}partNumber=${index + 1}`, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: chunk.slice().buffer,
    })
    if (!putResp.ok) throw new EditRevisionApiError('UPLOAD_PUT_FAILED', '分片上传失败', putResp.status)
  }
}

async function completeImageUpload(
  base: string,
  uploadId: string,
  input: { bytes: Uint8Array; fileName: string; contentType: string; name: string },
): Promise<UploadedProjectImage> {
  const sha256 = await sha256OfBytes(input.bytes)
  const doneResp = await fetch(`${base}/uploads/${encodeURIComponent(uploadId)}/complete`, {
    ...postInit({ sha256, name: input.name, category: 'image', purpose: 'reference' }),
    credentials: 'same-origin',
    cache: 'no-store',
  })
  const doneBody = await readJsonRecord(doneResp)
  if (!doneResp.ok || !doneBody?.asset || !doneBody?.version) {
    throw new EditRevisionApiError(
      'UPLOAD_COMPLETE_FAILED',
      safeErrorMessage(doneBody, '完成上传失败'),
      doneResp.status,
    )
  }
  const asset = doneBody.asset as { id: string }
  const version = doneBody.version as { versionId: string }
  return {
    assetId: asset.id,
    versionId: version.versionId,
    fileName: input.fileName,
    sha256,
    byteSize: input.bytes.byteLength,
    contentType: input.contentType,
  }
}

export async function uploadProjectImage(
  workspaceId: string,
  projectId: string,
  input: { bytes: Uint8Array; fileName: string; contentType: string; name: string },
): Promise<UploadedProjectImage> {
  const base = projectAssetsBasePath(workspaceId, projectId)
  const startResp = await fetch(`${base}/uploads`, {
    ...postInit({
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.bytes.byteLength,
    }),
    credentials: 'same-origin',
    cache: 'no-store',
  })
  const startBody = await readJsonRecord(startResp)
  if (!startResp.ok || !startBody?.upload) {
    throw new EditRevisionApiError(
      'UPLOAD_FAILED',
      safeErrorMessage(startBody, '创建上传会话失败'),
      startResp.status,
    )
  }
  const upload = startBody.upload as {
    uploadId: string
    uploadGrant: { url: string }
    partSizeBytes: number
    partCount: number
  }
  await uploadImageParts(upload, input.bytes, input.contentType)
  return completeImageUpload(base, upload.uploadId, input)
}

export function revisionErrorText(error: unknown, fallback: string): string {
  if (error instanceof EditRevisionApiError) return `${error.message}（${error.code}）`
  if (error instanceof Error && error.message.length > 0) return error.message
  return fallback
}
