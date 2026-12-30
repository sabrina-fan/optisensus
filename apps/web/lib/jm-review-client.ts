import { withNarrationAccess } from './narration-access.ts'
import { UploadPartError } from './upload-grant.ts'
import { uploadJmParts } from './jm-upload-part.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { sha256OfBlob, totalPartCount } from './upload-stream.ts'
import { parseErrorEnvelope } from './model-settings-envelopes.ts'
import { parseReadGrantEnvelope, parseUploadTicketEnvelope } from './jm-transcription-parse.ts'
import { currentReadGrant } from './jm-read-grant.ts'
import { parseSegmentReviewStartEnvelope, parseSegmentReviewsEnvelope } from './jm-review-parse.ts'
import type {
  JmSegmentReadGrant,
  JmSegmentReviewPayload,
  JmSegmentReviewsState,
  JmSegmentReviewStartResult,
  JmSegmentUploadTicket,
} from './jm-review-types.ts'

class JmReviewClientError extends Error {
  override readonly name = 'JmReviewClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function reviewErrorInfo(error: unknown): { code: string | null; message: string } {
  if (error instanceof JmReviewClientError || error instanceof UploadPartError)
    return { code: error.code, message: error.message }
  if (error instanceof Error && error.message.length > 0) return { code: null, message: error.message }
  return { code: null, message: '请求失败，请稍后重试' }
}

type Parser<T> = (payload: unknown) => T | undefined

function taskBase(workspaceId: string, projectId: string, taskId: string): string {
  const workspace = `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/jm`
  const project = `${workspace}/projects/${encodeURIComponent(projectId)}`
  return `${project}/jm/tasks/${encodeURIComponent(taskId)}`
}

function segmentBase(workspaceId: string, projectId: string, taskId: string, index: number): string {
  return `${taskBase(workspaceId, projectId, taskId)}/segments/${index}`
}

function requestInit(method: string, body?: unknown): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(60_000),
  }
}

async function send(
  path: string,
  method: string,
  body: unknown,
): Promise<{ status: number; payload: JsonRecord | undefined }> {
  let response: Response
  try {
    response = await fetch(path, requestInit(method, body))
  } catch {
    throw new JmReviewClientError('JM_SEGMENT_REVIEW_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const parsed = parseErrorEnvelope(payload)
    throw new JmReviewClientError(
      parsed?.code ?? 'JM_SEGMENT_REVIEW_REQUEST_FAILED',
      safeErrorMessage(payload, '片段复核请求失败，请稍后重试'),
      response.status,
    )
  }
  return { status: response.status, payload }
}

async function request<T>(
  path: string,
  method: string,
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
): Promise<T> {
  const { status, payload } = await withNarrationAccess(path, method, () => send(path, method, body))
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new JmReviewClientError('JM_SEGMENT_REVIEW_RESPONSE_INVALID', invalidMessage, status)
  }
  return parsed
}

function fileInfo(file: File): { byteSize: number; contentType: string } {
  if (!Number.isSafeInteger(file.size) || file.size < 0) {
    throw new JmReviewClientError('JM_SEGMENT_READ_FAILED', '读取片段视频失败，请重新选择', 0)
  }
  if (file.size === 0) {
    throw new JmReviewClientError('JM_SEGMENT_EMPTY', '片段视频文件为空，请重新选择', 0)
  }
  return { byteSize: file.size, contentType: file.type.trim() || 'video/mp4' }
}

async function renewUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  uploadId: string,
): Promise<JmSegmentUploadTicket> {
  return request(
    `${segmentBase(workspaceId, projectId, taskId, index)}/uploads/${encodeURIComponent(uploadId)}/grant`,
    'POST',
    {},
    parseUploadTicketEnvelope,
    '片段上传续签响应异常',
  )
}

export async function fetchSegmentReviews(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmSegmentReviewsState> {
  return request(
    `${taskBase(workspaceId, projectId, taskId)}/segment-reviews`,
    'GET',
    undefined,
    parseSegmentReviewsEnvelope,
    '片段复核状态响应异常',
  )
}

export type JmSegmentClipUpload = {
  workspaceId: string
  projectId: string
  taskId: string
  index: number
  file: File
  onProgress?: (completed: number, total: number) => void
}

export async function uploadSegmentClip(upload: JmSegmentClipUpload): Promise<JmSegmentReviewsState> {
  const { workspaceId, projectId, taskId, index, file, onProgress } = upload
  const prepared = fileInfo(file)
  const base = `${segmentBase(workspaceId, projectId, taskId, index)}/uploads`
  const ticket = await request(
    base,
    'POST',
    { fileName: file.name, contentType: prepared.contentType, byteSize: prepared.byteSize },
    parseUploadTicketEnvelope,
    '片段视频上传会话响应异常',
  )
  if (totalPartCount(prepared.byteSize, ticket.partSizeBytes) !== ticket.partCount || ticket.partCount < 1) {
    throw new JmReviewClientError('JM_SEGMENT_REVIEW_RESPONSE_INVALID', '片段视频上传会话响应异常', 0)
  }
  let digest: string
  try {
    digest = await sha256OfBlob(file)
  } catch {
    throw new JmReviewClientError('JM_SEGMENT_READ_FAILED', '读取片段视频失败，请重新选择', 0)
  }
  await uploadJmParts(
    file,
    ticket,
    () => renewUpload(workspaceId, projectId, taskId, index, ticket.uploadId),
    onProgress,
  )
  return request(
    `${base}/${encodeURIComponent(ticket.uploadId)}/complete`,
    'POST',
    { sha256: digest },
    parseSegmentReviewsEnvelope,
    '片段视频完成响应异常',
  )
}

export function startSegmentReview(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  payload: JmSegmentReviewPayload,
): Promise<JmSegmentReviewStartResult> {
  return request(
    `${segmentBase(workspaceId, projectId, taskId, index)}/review`,
    'POST',
    payload,
    parseSegmentReviewStartEnvelope,
    '片段语音复核响应异常',
  )
}

export function confirmSegmentVersion(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  versionId: string,
): Promise<JmSegmentReviewsState> {
  return request(
    `${segmentBase(workspaceId, projectId, taskId, index)}/confirm`,
    'POST',
    { confirmed: true, versionId },
    parseSegmentReviewsEnvelope,
    '片段试听确认响应异常',
  )
}

export function restoreSegmentVersion(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  versionId: string,
): Promise<JmSegmentReviewsState> {
  return request(
    `${segmentBase(workspaceId, projectId, taskId, index)}/restore`,
    'POST',
    { versionId },
    parseSegmentReviewsEnvelope,
    '片段版本恢复响应异常',
  )
}

function issueSegmentReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  options: { purpose: 'preview' | 'transfer'; versionId?: string },
): Promise<JmSegmentReadGrant> {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2000)
    return Promise.reject(new RangeError('片段编号无效'))
  if (
    options.versionId !== undefined &&
    (typeof options.versionId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/u.test(options.versionId))
  )
    return Promise.reject(new Error('片段版本无效'))
  return request(
    `${segmentBase(workspaceId, projectId, taskId, index)}/read-grants`,
    'POST',
    options.versionId === undefined
      ? { purpose: options.purpose }
      : { purpose: options.purpose, versionId: options.versionId },
    (payload) => currentReadGrant(parseReadGrantEnvelope(payload), options.purpose),
    options.purpose === 'transfer' ? '片段下载授权响应异常' : '片段试听授权响应异常',
  )
}

export function issueSegmentPreviewGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  versionId: string,
): Promise<JmSegmentReadGrant> {
  return issueSegmentReadGrant(workspaceId, projectId, taskId, index, { purpose: 'preview', versionId })
}

export function issueSegmentTransferGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  index: number,
  versionId?: string,
): Promise<JmSegmentReadGrant> {
  return issueSegmentReadGrant(
    workspaceId,
    projectId,
    taskId,
    index,
    versionId === undefined ? { purpose: 'transfer' } : { purpose: 'transfer', versionId },
  )
}
