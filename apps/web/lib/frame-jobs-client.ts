import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import {
  parseEventsEnvelope,
  parseFrameJobEvent,
  parseJobEnvelope,
  parseJobsEnvelope,
} from './frame-jobs-parser.ts'
import { frameJobUrl } from './frame-jobs-model.ts'
import { parseSseFrames, streamAfterQuery, streamHeaders, type SseFrame } from './frame-jobs-events.ts'
import type { FrameJobEvent, FrameJobView } from './frame-jobs-types.ts'

export type FrameClientError = {
  status: number
  code?: string
  message: string
  network: boolean
}

export type FrameClientResult<T> = { ok: true; data: T } | { ok: false; error: FrameClientError }

function clientError(
  response: Response,
  payload: Record<string, unknown> | undefined,
  fallback: string,
): FrameClientError {
  const code = typeof payload?.code === 'string' ? payload.code : undefined
  return {
    status: response.status,
    ...(code === undefined ? {} : { code }),
    message: safeErrorMessage(payload, fallback),
    network: false,
  }
}

function networkError(message = '业务服务暂不可用，请稍后重试'): FrameClientError {
  return { status: 0, message, network: true }
}

function requestHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  return headers
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
  invalid: string,
): Promise<FrameClientResult<T>> {
  try {
    const response = await fetch(path, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: requestHeaders(init),
    })
    const payload = await readJsonRecord(response)
    if (response.status === 401) {
      window.location.assign('/login')
      return { ok: false, error: { status: 401, message: '会话已失效，请重新登录', network: false } }
    }
    if (!response.ok) return { ok: false, error: clientError(response, payload, fallback) }
    const parsed = parse(payload)
    if (parsed === undefined)
      return { ok: false, error: { status: 502, code: 'INVALID_RESPONSE', message: invalid, network: false } }
    return { ok: true, data: parsed }
  } catch {
    return { ok: false, error: networkError() }
  }
}

export function createFrameJobRequest(
  base: string,
  body: unknown,
): Promise<FrameClientResult<{ job: FrameJobView; replayed: boolean }>> {
  return requestJson(
    frameJobUrl(base),
    { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) },
    parseJobEnvelope,
    '提交取帧任务失败',
    '取帧任务响应异常',
  )
}

export function getFrameJobRequest(
  base: string,
  jobId: string,
): Promise<FrameClientResult<{ job: FrameJobView }>> {
  return requestJson(
    frameJobUrl(base, jobId),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    (payload) => {
      const parsed = parseJobEnvelope(payload)
      return parsed === undefined ? undefined : { job: parsed.job }
    },
    '取帧任务加载失败',
    '取帧任务响应异常',
  )
}

export function listFrameJobsRequest(base: string): Promise<FrameClientResult<FrameJobView[]>> {
  return requestJson(
    frameJobUrl(base),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    parseJobsEnvelope,
    '取帧任务列表加载失败',
    '取帧任务列表响应异常',
  )
}

export function reconcileFrameJobRequest(
  base: string,
  jobId: string,
): Promise<FrameClientResult<{ job: FrameJobView }>> {
  return requestJson(
    frameJobUrl(base, jobId, 'reconcile'),
    { method: 'POST', signal: AbortSignal.timeout(30_000) },
    (payload) => {
      const parsed = parseJobEnvelope(payload)
      return parsed === undefined ? undefined : { job: parsed.job }
    },
    '查单失败',
    '查单响应异常',
  )
}

export function listFrameEventsRequest(
  base: string,
  jobId: string,
  after = 0,
): Promise<FrameClientResult<{ events: FrameJobEvent[]; nextAfter: number }>> {
  const query = after > 0 ? `?after=${after}` : ''
  const headers = after > 0 ? { 'Last-Event-ID': String(after) } : undefined
  return requestJson(
    `${frameJobUrl(base, jobId, 'events')}${query}`,
    { method: 'GET', ...(headers === undefined ? {} : { headers }), signal: AbortSignal.timeout(15_000) },
    (payload) => {
      const parsed = parseEventsEnvelope(payload)
      return parsed === undefined ? undefined : { events: parsed.events, nextAfter: parsed.nextAfter }
    },
    '事件历史加载失败',
    '事件历史响应异常',
  )
}

export class FrameStreamError extends Error {
  readonly status: number
  readonly code: string | undefined

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'FrameStreamError'
    this.status = status
    this.code = code
  }
}

async function openStreamResponse(
  base: string,
  jobId: string,
  after: number,
  signal: AbortSignal,
): Promise<Response> {
  const url = `${frameJobUrl(base, jobId, 'stream')}${streamAfterQuery(after)}`
  const response = await fetch(url, {
    method: 'GET',
    headers: streamHeaders(after),
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  })
  if (response.ok) return response
  const payload = await readJsonRecord(response)
  throw new FrameStreamError(
    safeErrorMessage(payload, '事件流连接失败'),
    response.status,
    typeof payload?.code === 'string' ? payload.code : undefined,
  )
}

async function readStreamChunks(
  response: Response,
  onFrame: (frame: SseFrame) => void,
): Promise<'ended' | 'stopped'> {
  const reader = response.body?.getReader()
  if (!reader) return 'ended'
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) {
      const tail = parseSseFrames(`${buffer}\n\n`)
      for (const frame of tail.frames) onFrame(frame)
      return 'ended'
    }
    buffer += decoder.decode(chunk.value, { stream: true })
    const parsed = parseSseFrames(buffer)
    buffer = parsed.rest
    for (const frame of parsed.frames) onFrame(frame)
  }
}

export async function consumeFrameStream(input: {
  base: string
  jobId: string
  after: number
  signal: AbortSignal
  onOpen?: () => void
  onFrame: (frame: SseFrame) => void
}): Promise<'ended' | 'stopped'> {
  const response = await openStreamResponse(input.base, input.jobId, input.after, input.signal)
  input.onOpen?.()
  return readStreamChunks(response, input.onFrame)
}

export function parseEventFrameData(frame: SseFrame): FrameJobEvent | undefined {
  if (frame.event !== 'task' || frame.data === undefined) return undefined
  try {
    return parseFrameJobEvent(JSON.parse(frame.data))
  } catch {
    return undefined
  }
}

export { frameJobsBasePath } from './frame-jobs-model.ts'
