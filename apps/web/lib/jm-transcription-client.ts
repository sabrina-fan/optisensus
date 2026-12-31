import { readActor } from './workspace-client.ts'
import { withNarrationAccess } from './narration-access.ts'
import { uploadJmParts } from './jm-upload-part.ts'
import { directGrant, invalidGrant, UploadPartError } from './upload-grant.ts'
import { currentReadGrant } from './jm-read-grant.ts'
import { uploadRecovery, verifiedPartNumbers } from './upload-recovery.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { sha256OfBlob, totalPartCount } from './upload-stream.ts'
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

function unavailable(): never {
  throw new JmTranscriptionClientError('JM_TRANSCRIPTION_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
}

function requestFailed(status: number, payload: JsonRecord | undefined): never {
  throw new JmTranscriptionClientError(
    parseErrorEnvelope(payload)?.code ?? 'JM_TRANSCRIPTION_REQUEST_FAILED',
    safeErrorMessage(payload, '语音转写请求失败，请稍后重试'),
    status,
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
    unavailable()
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) requestFailed(response.status, payload)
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

async function currentBenchmarkActor(signal: AbortSignal): Promise<string> {
  const actor = await readActor(signal).catch(unavailable)
  if (!actor.ok) requestFailed(actor.status, actor.error)
  if (!actor.id)
    throw new JmTranscriptionClientError(
      'JM_TRANSCRIPTION_RESPONSE_INVALID',
      '无法确认当前账号，请重新登录',
      actor.status,
    )
  return actor.id
}

async function benchmarkDigest(file: File) {
  try {
    return await sha256OfBlob(file)
  } catch {
    throw new JmTranscriptionClientError('JM_BENCHMARK_READ_FAILED', '读取对标视频失败，请重新选择', 0)
  }
}

type Progress = (completed: number, total: number) => void
type BenchmarkOptions = { signal: AbortSignal; onProgress: Progress }

async function uploadContext(options?: Progress | BenchmarkOptions) {
  if (!options || typeof options === 'function') return { userId: '', onProgress: options, signal: undefined }
  options.signal.throwIfAborted()
  const userId = await currentBenchmarkActor(options.signal)
  options.signal.throwIfAborted()
  return { ...options, userId }
}

function validateTicket(ticket: JmBenchmarkUploadTicket, file: File, pending: string | undefined) {
  if (totalPartCount(file.size, ticket.partSizeBytes) !== ticket.partCount || ticket.partCount < 1) {
    throw new JmTranscriptionClientError('JM_BENCHMARK_RESPONSE_INVALID', '对标视频上传会话响应异常', 0)
  }
  const direct = directGrant(ticket.uploadGrant)
  if (
    pending &&
    (!direct ||
      ticket.uploadId !== pending ||
      ticket.fileName !== file.name ||
      ticket.contentType !== fileInfo(file).contentType ||
      ticket.byteSize !== file.size)
  )
    invalidGrant()
  return direct
}

export async function uploadBenchmarkFile(
  workspaceId: string,
  projectId: string,
  taskId: string,
  file: File,
  options?: Progress | BenchmarkOptions,
): Promise<JmBenchmark> {
  const prepared = fileInfo(file)
  const digest = await benchmarkDigest(file)
  const { signal, userId, onProgress } = await uploadContext(options)
  const recovery = uploadRecovery(['jm-benchmark', userId, workspaceId, projectId, taskId])
  const pending = recovery.find(file, digest)
  let activeId = pending
  try {
    const ticket = pending
      ? await renewUpload(workspaceId, projectId, taskId, pending)
      : await startUpload(workspaceId, projectId, taskId, file, prepared)
    signal?.throwIfAborted()
    const direct = validateTicket(ticket, file, pending)
    if (direct && !pending) {
      recovery.save(file, digest, ticket.uploadId)
      activeId = ticket.uploadId
    }
    const verified = pending
      ? await verifiedPartNumbers(file, ticket.partSizeBytes, ticket.uploadedParts)
      : undefined
    await uploadJmParts(
      file,
      ticket,
      () => renewUpload(workspaceId, projectId, taskId, ticket.uploadId),
      onProgress,
      { verified, signal },
    )
    const benchmark = await request(
      `${uploadPath(workspaceId, projectId, taskId, ticket.uploadId)}/complete`,
      'POST',
      { sha256: digest },
      parseBenchmarkCompleteEnvelope,
      '对标视频完成响应异常',
    )
    if (direct) recovery.clear(ticket.uploadId)
    return benchmark
  } catch (error) {
    if (activeId && closedUpload(error)) {
      recovery.clear(activeId)
      throw new UploadPartError('UPLOAD_NOT_PENDING', '对标视频上传会话已结束，请重新选择文件开始上传', 409)
    }
    throw error
  }
}

function closedUpload(error: unknown): boolean {
  if (!(error instanceof JmTranscriptionClientError || error instanceof UploadPartError)) return false
  return (
    (error.status === 409 || error.status === 410) &&
    ['ASSET_UPLOAD_EXPIRED', 'JM_UPLOAD_NOT_PENDING', 'UPLOAD_EXPIRED', 'UPLOAD_NOT_PENDING'].includes(
      error.code,
    )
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
    (payload) => currentReadGrant(parseReadGrantEnvelope(payload), 'preview'),
    '对标视频回听授权响应异常',
  )
}
