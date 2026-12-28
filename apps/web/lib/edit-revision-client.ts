import { sendUploadPart } from './upload-part.ts'
import { type PartGrant } from './upload-grant.ts'
import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import { partBoundsOf, sha256HexOf, sha256OfBlob, totalPartCount } from './upload-stream.ts'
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

function projectAssetsBasePath(workspaceId: string, projectId: string): string {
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

function attachmentDimensions(att: CreateAnnotationRequest['attachments'][number]) {
  if (att.kind === 'frame_job') return {}
  return {
    ...(att.width === undefined ? {} : { width: att.width }),
    ...(att.height === undefined ? {} : { height: att.height }),
  }
}

function toAttachmentPayload(
  att: CreateAnnotationRequest['attachments'][number],
): CreateAnnotationRequest['attachments'][number] {
  const seconds = att.kind === 'static' ? undefined : att.seconds
  return {
    id: att.id,
    kind: att.kind,
    ...(att.frameJobId === undefined ? {} : { frameJobId: att.frameJobId }),
    ...(att.assetId === undefined ? {} : { assetId: att.assetId }),
    ...(att.versionId === undefined ? {} : { versionId: att.versionId }),
    ...(att.sourceVersionId === undefined ? {} : { sourceVersionId: att.sourceVersionId }),
    ...(seconds === undefined ? {} : { seconds }),
    ...attachmentDimensions(att),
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
  inputVersion?: 2
  templateId: string
  templateVersion: number
  profileKey: string
  parameters?: Record<string, unknown>
  prompt: string
  includeCurrentFrames?: true
  visionMode?: 'original'
  layoutPreview?: LayoutPreview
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

type UploadSource = Blob | Uint8Array

function uploadSourceSize(source: UploadSource): number {
  return source instanceof Blob ? source.size : source.byteLength
}

function sha256OfSource(source: UploadSource): Promise<string> {
  return source instanceof Blob ? sha256OfBlob(source) : Promise.resolve(sha256HexOf(source))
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
  upload: { uploadGrant: PartGrant; partSizeBytes: number; partCount: number },
  source: UploadSource,
  contentType: string,
): Promise<void> {
  const byteSize = uploadSourceSize(source)
  if (totalPartCount(byteSize, upload.partSizeBytes) !== upload.partCount) {
    throw new EditRevisionApiError('UPLOAD_FAILED', '上传会话响应异常', 502)
  }
  for (let index = 0; index < upload.partCount; index += 1) {
    const partNumber = index + 1
    const bounds = partBoundsOf(byteSize, upload.partSizeBytes, partNumber)
    if (bounds === undefined) {
      throw new EditRevisionApiError('UPLOAD_FAILED', '上传会话响应异常', 502)
    }
    const chunk =
      source instanceof Blob
        ? source.slice(bounds.start, bounds.end)
        : source.subarray(bounds.start, bounds.end)
    await sendUploadPart(upload.uploadGrant, partNumber, contentType, chunk)
  }
}

async function completeImageUpload(
  base: string,
  uploadId: string,
  input: { source: UploadSource; fileName: string; contentType: string; name: string },
): Promise<UploadedProjectImage> {
  const sha256 = await sha256OfSource(input.source)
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
    byteSize: uploadSourceSize(input.source),
    contentType: input.contentType,
  }
}

export async function uploadProjectImage(
  workspaceId: string,
  projectId: string,
  input: { bytes: UploadSource; fileName: string; contentType: string; name: string },
): Promise<UploadedProjectImage> {
  const base = projectAssetsBasePath(workspaceId, projectId)
  const startResp = await fetch(`${base}/uploads`, {
    ...postInit({
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: uploadSourceSize(input.bytes),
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
    uploadGrant: PartGrant
    partSizeBytes: number
    partCount: number
  }
  await uploadImageParts(upload, input.bytes, input.contentType)
  return completeImageUpload(base, upload.uploadId, {
    source: input.bytes,
    fileName: input.fileName,
    contentType: input.contentType,
    name: input.name,
  })
}

export function revisionErrorText(error: unknown, fallback: string): string {
  if (error instanceof EditRevisionApiError) return `${error.message}（${error.code}）`
  if (error instanceof Error && error.message.length > 0) return error.message
  return fallback
}

export type LayoutPreview = { slot: string; versionId: string; sha256: string; renderId: string }

export async function prepareLayout(base: string, expectedFlowVersion: number, slot: string) {
  const fallback = '排版预览暂不可用，请重新生成'
  const request = async (renderId?: string) => {
    const response = await fetch(base + '/layout-preview', postInit({ expectedFlowVersion, slot, renderId }))
    const body = await readJsonRecord(response)
    if (!response.ok || !body) throw new Error(safeErrorMessage(body, fallback))
    return body
  }
  const { renderId } = await request()
  if (typeof renderId !== 'string' || !renderId) throw new Error(fallback)
  const { layoutPreview, previewUrl } = await request(renderId)
  return readLayout({ layoutPreview, previewUrl }, slot, renderId)
}
function readLayout(
  { layoutPreview, previewUrl }: { layoutPreview: unknown; previewUrl: unknown },
  slot: string,
  renderId: string,
) {
  const preview = layoutPreview as LayoutPreview | undefined
  if (
    preview?.slot !== slot ||
    preview.renderId !== renderId ||
    typeof preview.versionId !== 'string' ||
    !preview.versionId ||
    !/^[0-9a-f]{64}$/u.test(preview.sha256) ||
    typeof previewUrl !== 'string' ||
    !/^https?:\/\//u.test(previewUrl)
  )
    throw new Error('排版预览与所选方案不符')
  return { preview, previewUrl }
}

export async function chooseDisplayFrame(
  base: string,
  expectedFlowVersion: number,
  slot: string,
  setFrame: number | null,
) {
  const response = await fetch(base + '/layout-preview', postInit({ expectedFlowVersion, slot, setFrame }))
  const body = await readJsonRecord(response)
  if (!response.ok || !body || typeof body.version !== 'number')
    throw new Error(safeErrorMessage(body, '方案已变化，请刷新后重新选择'))
}
