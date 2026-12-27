import {
  invalidDepthResponse,
  parseDepthError,
  parseDepthJobReply,
  parseDepthJobsReply,
} from './depth-parse.ts'
import type {
  DepthFailure,
  DepthJob,
  DepthResult,
  DepthSubmitInput,
  DepthSubmitOutcome,
  DepthVideoDownload,
} from './depth-types.ts'
import { asRecord } from './remake-values.ts'
import { readBoundedStream } from './proxy-body.ts'
import { WEB_UPLOAD_DEFAULTS } from './upload-limits.ts'

type JsonReply =
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; error: DepthFailure }

function failureOf(status: number, payload: unknown): DepthFailure {
  const failure = parseDepthError(payload, status)
  if (typeof window !== 'undefined' && failure.status === 401) {
    window.location.assign('/login')
  }
  if (
    typeof window !== 'undefined' &&
    failure.status === 403 &&
    failure.code === 'PASSWORD_CHANGE_REQUIRED'
  ) {
    window.location.assign('/change-password')
  }
  return failure
}

async function readJson(response: Response): Promise<unknown> {
  const result = await readBoundedStream(response.body, WEB_UPLOAD_DEFAULTS.depthJsonBytes)
  if (!result.ok || result.bytes.byteLength === 0) return undefined
  try {
    return JSON.parse(new TextDecoder().decode(result.bytes))
  } catch {
    return undefined
  }
}

async function sha256Of(bytes: Uint8Array): Promise<string | undefined> {
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
    return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
  } catch {
    return undefined
  }
}

async function requestJson(path: string, init: RequestInit = {}): Promise<JsonReply> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers,
    })
  } catch {
    return {
      ok: false,
      error: { status: 0, code: 'DEPTH_NETWORK_ERROR', message: '网络异常，请稍后重试' },
    }
  }
  const payload = await readJson(response)
  if (!response.ok) return { ok: false, error: failureOf(response.status, payload) }
  const record = asRecord(payload)
  if (!record) return invalidDepthResponse(response.status)
  return { ok: true, status: response.status, payload: record }
}

function depthJobsPath(workspaceId: string, workbench: string, projectId: string): string {
  return (
    `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}` +
    `/workbenches/${encodeURIComponent(workbench)}` +
    `/projects/${encodeURIComponent(projectId)}/depth-jobs`
  )
}

function depthVideoPath(workspaceId: string, workbench: string, projectId: string, jobId: string): string {
  return (
    `/api/depth-video/${encodeURIComponent(workspaceId)}` +
    `/${encodeURIComponent(workbench)}` +
    `/${encodeURIComponent(projectId)}` +
    `/${encodeURIComponent(jobId)}`
  )
}

export async function submitDepthJob(
  workspaceId: string,
  workbench: string,
  projectId: string,
  input: DepthSubmitInput,
): Promise<DepthResult<DepthSubmitOutcome>> {
  const reply = await requestJson(depthJobsPath(workspaceId, workbench, projectId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!reply.ok) return reply
  const parsed = parseDepthJobReply(reply.payload, reply.status)
  if (!parsed.ok) return parsed
  return {
    ok: true,
    status: reply.status,
    value: { job: parsed.value, replayed: reply.payload.replayed === true },
  }
}

export async function listDepthJobs(
  workspaceId: string,
  workbench: string,
  projectId: string,
): Promise<DepthResult<DepthJob[]>> {
  const reply = await requestJson(depthJobsPath(workspaceId, workbench, projectId))
  if (!reply.ok) return reply
  return parseDepthJobsReply(reply.payload, reply.status)
}

export async function reconcileDepthJob(
  workspaceId: string,
  workbench: string,
  projectId: string,
  jobId: string,
): Promise<DepthResult<DepthJob>> {
  const reply = await requestJson(
    `${depthJobsPath(workspaceId, workbench, projectId)}/${encodeURIComponent(jobId)}/reconcile`,
    { method: 'POST' },
  )
  if (!reply.ok) return reply
  return parseDepthJobReply(reply.payload, reply.status)
}

export async function cancelDepthJob(
  workspaceId: string,
  workbench: string,
  projectId: string,
  jobId: string,
): Promise<DepthResult<DepthJob>> {
  const reply = await requestJson(
    `${depthJobsPath(workspaceId, workbench, projectId)}/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' },
  )
  if (!reply.ok) return reply
  return parseDepthJobReply(reply.payload, reply.status)
}

const FILENAME_PATTERN = /filename="([A-Za-z0-9._-]{1,128}\.avi)"/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u

function positiveInteger(value: string | null): number | undefined {
  if (value === null || !/^[1-9]\d{0,9}$/u.test(value)) return undefined
  return Number(value)
}

type VideoDownloadMeta = { fileName: string; frames: number; intervalMs: number; sha256: string }

function contentTypeOf(response: Response): string {
  const value = response.headers.get('content-type')
  return value === null ? '' : value.toLowerCase()
}

function fileNameOf(response: Response): string | undefined {
  const disposition = response.headers.get('content-disposition') ?? ''
  return FILENAME_PATTERN.exec(disposition)?.[1]
}

function readSha256(response: Response): string | undefined {
  const sha = response.headers.get('x-depth-sha256')
  return sha !== null && SHA256_PATTERN.test(sha) ? sha : undefined
}

type VideoDownloadHeaders = VideoDownloadMeta & { readonly byteLength: number }

function declaredVideoSize(headers: Headers): number | undefined {
  const transportLength = headers.get('content-length')
  const videoLength = headers.get('x-depth-bytes')
  if (transportLength !== null && videoLength !== null && transportLength !== videoLength) return undefined
  const size = positiveInteger(videoLength ?? transportLength)
  return size !== undefined && size <= WEB_UPLOAD_DEFAULTS.depthVideoBytes ? size : undefined
}

function videoInterval(headers: Headers) {
  const rawInterval = headers.get('x-depth-interval-ms')
  return rawInterval === String(1000 / 30) &&
    headers.get('x-depth-timebase-numerator') === '1' &&
    headers.get('x-depth-timebase-denominator') === '30'
    ? 1000 / 30
    : positiveInteger(rawInterval)
}

function downloadHeaders(response: Response): VideoDownloadHeaders | undefined {
  if (response.status !== 200 || response.headers.has('content-range')) return undefined
  if (contentTypeOf(response).split(';', 1)[0]?.trim() !== 'video/x-msvideo') return undefined
  const fileName = fileNameOf(response)
  const frames = positiveInteger(response.headers.get('x-depth-frames'))
  const intervalMs = videoInterval(response.headers)
  const sha256 = readSha256(response)
  const byteLength = declaredVideoSize(response.headers)
  if (
    !fileName ||
    frames === undefined ||
    intervalMs === undefined ||
    sha256 === undefined ||
    byteLength === undefined
  ) {
    return undefined
  }
  return { fileName, frames, intervalMs, sha256, byteLength }
}

async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

function aviHeaderValid(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false
  const riff = String.fromCharCode(...bytes.subarray(0, 4))
  const avi = String.fromCharCode(...bytes.subarray(8, 12))
  return riff === 'RIFF' && avi === 'AVI '
}

async function videoDownloadFailure(response: Response): Promise<DepthFailure> {
  const payload = await readJson(response)
  return failureOf(response.status, payload)
}

function invalidVideo(status: number, message: string): DepthResult<DepthVideoDownload> {
  return {
    ok: false,
    error: { status, code: 'DEPTH_VIDEO_RESPONSE_INVALID', message },
  }
}

function videoNetworkFailure(): DepthResult<DepthVideoDownload> {
  return {
    ok: false,
    error: { status: 0, code: 'DEPTH_VIDEO_NETWORK_ERROR', message: '网络异常，请稍后重试' },
  }
}

export async function fetchDepthVideo(
  workspaceId: string,
  workbench: string,
  projectId: string,
  jobId: string,
): Promise<DepthResult<DepthVideoDownload>> {
  let response: Response
  try {
    response = await fetch(depthVideoPath(workspaceId, workbench, projectId, jobId), {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'video/x-msvideo' },
    })
  } catch {
    return videoNetworkFailure()
  }
  if (!response.ok) return { ok: false, error: await videoDownloadFailure(response) }
  const meta = downloadHeaders(response)
  if (!meta) {
    await discardBody(response)
    return invalidVideo(response.status, '深度视频响应异常，请稍后重试')
  }
  const read = await readBoundedStream(response.body, meta.byteLength)
  if (!read.ok) {
    return invalidVideo(response.status, '深度视频读取失败，请稍后重试')
  }
  const bytes = read.bytes
  if (bytes.byteLength !== meta.byteLength) {
    return invalidVideo(response.status, '深度视频响应异常，请稍后重试')
  }
  if (!aviHeaderValid(bytes)) return invalidVideo(response.status, '深度视频内容不是有效 AVI')
  const digest = await sha256Of(bytes)
  if (digest === undefined || digest !== meta.sha256) {
    return invalidVideo(response.status, '深度视频摘要不匹配，请稍后重试')
  }
  const payload = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(payload).set(bytes)
  return {
    ok: true,
    status: response.status,
    value: {
      blob: new Blob([payload], { type: 'video/x-msvideo' }),
      bytes,
      contentType: 'video/x-msvideo',
      fileName: meta.fileName,
      frames: meta.frames,
      intervalMs: meta.intervalMs,
      sha256: meta.sha256,
    },
  }
}
