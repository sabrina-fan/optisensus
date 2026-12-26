import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { partBoundsOf, sha256OfBlob, totalPartCount } from './upload-stream.ts'
import { parseErrorEnvelope } from './model-settings-envelopes.ts'
import {
  parseBenchmarkCompleteEnvelope,
  parsePunctuationPreviewEnvelope,
  parseReadGrantEnvelope,
  parseTranscriptionEnvelope,
  parseTranscriptionStateEnvelope,
  parseUploadTicketEnvelope,
} from './jm-transcription-parse.ts'
import type {
  JmBenchmark,
  JmBenchmarkUploadTicket,
  JmPunctuationPreview,
  JmReadGrant,
  JmTranscribePayload,
  JmTranscriptionState,
  JmTranscriptionView,
} from './jm-transcription-types.ts'

class JmTranscriptionClientError extends Error {
  override readonly name = 'JmTranscriptionClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function transcriptionErrorMessage(error: unknown): string {
  if (error instanceof JmTranscriptionClientError) return error.message
  if (error instanceof Error && error.message.length > 0) return error.message
  return '请求失败，请稍后重试'
}

type Parser<T> = (payload: unknown) => T | undefined

function workspaceBase(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/jm`
}

function taskBase(workspaceId: string, projectId: string, taskId: string): string {
  const projects = `${workspaceBase(workspaceId)}/projects/${encodeURIComponent(projectId)}`
  return `${projects}/jm/tasks/${encodeURIComponent(taskId)}`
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
    signal: AbortSignal.timeout(15_000),
  }
}

async function errorFromResponse(response: Response, fallback: string): Promise<JmTranscriptionClientError> {
  const payload = await readJsonRecord(response)
  const parsed = parseErrorEnvelope(payload)
  return new JmTranscriptionClientError(
    parsed?.code ?? 'JM_TRANSCRIPTION_REQUEST_FAILED',
    safeErrorMessage(payload, fallback),
    response.status,
  )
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
    throw new JmTranscriptionClientError('JM_TRANSCRIPTION_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const parsed = parseErrorEnvelope(payload)
    throw new JmTranscriptionClientError(
      parsed?.code ?? 'JM_TRANSCRIPTION_REQUEST_FAILED',
      safeErrorMessage(payload, '语音转写请求失败，请稍后重试'),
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
  const { status, payload } = await send(path, method, body)
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new JmTranscriptionClientError('JM_TRANSCRIPTION_RESPONSE_INVALID', invalidMessage, status)
  }
  return parsed
}

function fileInfo(file: File): { byteSize: number; contentType: string } {
  if (!Number.isSafeInteger(file.size) || file.size < 0) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_READ_FAILED', '读取对标视频失败，请重新选择', 0)
  }
  if (file.size === 0) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_EMPTY', '对标视频文件为空，请重新选择', 0)
  }
  return { byteSize: file.size, contentType: file.type.trim() || 'video/mp4' }
}

function benchmarkPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${taskBase(workspaceId, projectId, taskId)}/benchmark`
}

function uploadPath(workspaceId: string, projectId: string, taskId: string, uploadId: string): string {
  return `${benchmarkPath(workspaceId, projectId, taskId)}/uploads/${encodeURIComponent(uploadId)}`
}

async function startUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  file: File,
  input: { byteSize: number; contentType: string },
): Promise<JmBenchmarkUploadTicket> {
  return request(
    `${benchmarkPath(workspaceId, projectId, taskId)}/uploads`,
    'POST',
    { fileName: file.name, contentType: input.contentType, byteSize: input.byteSize },
    parseUploadTicketEnvelope,
    '对标视频上传会话响应异常',
  )
}

async function renewUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  uploadId: string,
): Promise<JmBenchmarkUploadTicket> {
  return request(
    `${uploadPath(workspaceId, projectId, taskId, uploadId)}/grant`,
    'POST',
    {},
    parseUploadTicketEnvelope,
    '对标视频续签响应异常',
  )
}

async function putPart(
  grantUrl: string,
  method: string,
  partNumber: number,
  contentType: string,
  part: Blob,
): Promise<Response | undefined> {
  const separator = grantUrl.includes('?') ? '&' : '?'
  try {
    return await fetch(`${grantUrl}${separator}partNumber=${partNumber}`, {
      method,
      headers: { 'Content-Type': contentType },
      body: part as unknown as BodyInit,
      credentials: 'omit',
      signal: AbortSignal.timeout(60_000),
    })
  } catch {
    return undefined
  }
}

type TicketContext = {
  workspaceId: string
  projectId: string
  taskId: string
  ticket: JmBenchmarkUploadTicket
  file: File
  contentType: string
}

async function uploadOnePart(
  context: TicketContext,
  grant: { url: string; method: string },
  partNumber: number,
): Promise<void> {
  const bounds = partBoundsOf(context.file.size, context.ticket.partSizeBytes, partNumber)
  if (bounds === undefined) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_RESPONSE_INVALID', '对标视频上传会话响应异常', 0)
  }
  const part = context.file.slice(bounds.start, bounds.end)
  let response = await putPart(grant.url, grant.method, partNumber, context.contentType, part)
  if (response !== undefined && (response.status === 401 || response.status === 403)) {
    await response.body?.cancel().catch(() => undefined)
    const renewed = await renewUpload(
      context.workspaceId,
      context.projectId,
      context.taskId,
      context.ticket.uploadId,
    )
    grant.url = renewed.uploadGrant.url
    grant.method = renewed.uploadGrant.method
    response = await putPart(grant.url, grant.method, partNumber, context.contentType, part)
  }
  if (response === undefined) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_UPLOAD_INTERRUPTED', '对标视频上传中断，请重试', 0)
  }
  if (!response.ok) throw await errorFromResponse(response, '对标视频分片上传失败，请重试')
  await response.body?.cancel().catch(() => undefined)
}

async function uploadParts(
  context: TicketContext,
  onProgress?: (completed: number, total: number) => void,
): Promise<void> {
  if (totalPartCount(context.file.size, context.ticket.partSizeBytes) !== context.ticket.partCount) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_RESPONSE_INVALID', '对标视频上传会话响应异常', 0)
  }
  const grant = { ...context.ticket.uploadGrant }
  for (let partNumber = 1; partNumber <= context.ticket.partCount; partNumber += 1) {
    await uploadOnePart(context, grant, partNumber)
    onProgress?.(partNumber, context.ticket.partCount)
  }
}

export async function uploadBenchmarkFile(
  workspaceId: string,
  projectId: string,
  taskId: string,
  file: File,
  onProgress?: (completed: number, total: number) => void,
): Promise<JmBenchmark> {
  const prepared = fileInfo(file)
  const ticket = await startUpload(workspaceId, projectId, taskId, file, prepared)
  if (totalPartCount(prepared.byteSize, ticket.partSizeBytes) !== ticket.partCount || ticket.partCount < 1) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_RESPONSE_INVALID', '对标视频上传会话响应异常', 0)
  }
  let digest: string
  try {
    digest = await sha256OfBlob(file)
  } catch {
    throw new JmTranscriptionClientError('JM_BENCHMARK_READ_FAILED', '读取对标视频失败，请重新选择', 0)
  }
  await uploadParts(
    { workspaceId, projectId, taskId, ticket, file, contentType: prepared.contentType },
    onProgress,
  )
  return request(
    `${uploadPath(workspaceId, projectId, taskId, ticket.uploadId)}/complete`,
    'POST',
    { sha256: digest },
    parseBenchmarkCompleteEnvelope,
    '对标视频完成响应异常',
  )
}

export function fetchTranscriptionState(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmTranscriptionState> {
  return request(
    `${taskBase(workspaceId, projectId, taskId)}/transcription`,
    'GET',
    undefined,
    parseTranscriptionStateEnvelope,
    '转写状态响应异常',
  )
}

export function startTranscription(
  workspaceId: string,
  projectId: string,
  taskId: string,
  payload: JmTranscribePayload,
): Promise<JmTranscriptionView> {
  return request(
    `${taskBase(workspaceId, projectId, taskId)}/transcribe`,
    'POST',
    payload,
    parseTranscriptionEnvelope,
    '开始转写响应异常',
  )
}

export function fetchPunctuationPreview(
  workspaceId: string,
  projectId: string,
  taskId: string,
  script: string,
): Promise<JmPunctuationPreview> {
  return request(
    `${taskBase(workspaceId, projectId, taskId)}/transcription/punctuation-preview`,
    'POST',
    { script },
    parsePunctuationPreviewEnvelope,
    '标点预览响应异常',
  )
}

export function issuePreviewReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmReadGrant> {
  return request(
    `${benchmarkPath(workspaceId, projectId, taskId)}/read-grants`,
    'POST',
    { purpose: 'preview' },
    parseReadGrantEnvelope,
    '对标视频回听授权响应异常',
  )
}
