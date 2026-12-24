import { randomUUID } from 'node:crypto'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type StatusPayload = Record<string, unknown>
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function record(value: unknown): StatusPayload | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as StatusPayload)
    : undefined
}

function validTrace(body: StatusPayload) {
  return typeof body.traceId === 'string' && uuid.test(body.traceId)
}

function validMessage(body: StatusPayload) {
  return typeof body.message === 'string' && body.message.trim().length > 0
}

function validReady(status: number, body: StatusPayload) {
  return (
    status === 200 &&
    body.status === 'ready' &&
    body.workerReady === true &&
    body.code === undefined &&
    body.message === undefined &&
    body.retryable === undefined &&
    validTrace(body) &&
    body.service === 'optisensus-api'
  )
}

function validWorker(status: number, body: StatusPayload) {
  return (
    status === 503 &&
    body.status === 'not_ready' &&
    body.workerReady === false &&
    body.code === 'WORKER_NOT_READY' &&
    validMessage(body) &&
    body.retryable === true &&
    validTrace(body) &&
    body.service === 'optisensus-api'
  )
}

function validPlatformCode(status: number, code: unknown) {
  return (
    (status === 503 && code === 'PLATFORM_UNAVAILABLE') ||
    (status === 502 && code === 'PLATFORM_RESPONSE_INVALID')
  )
}

function validUnavailable(status: number, body: StatusPayload) {
  return (
    body.status === 'unavailable' &&
    body.workerReady === false &&
    validPlatformCode(status, body.code) &&
    validMessage(body) &&
    body.retryable === true &&
    validTrace(body) &&
    body.service === 'optisensus-api'
  )
}

function validStatus(status: number, body: StatusPayload) {
  return validReady(status, body) || validWorker(status, body) || validUnavailable(status, body)
}

function apiBase(): string | undefined {
  const raw = process.env.OPTISENSUS_API_BASE_URL?.trim() || 'http://127.0.0.1:3001'
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    if (url.username || url.password || url.search || url.hash) return undefined
    return url.toString().replace(/\/+$/u, '')
  } catch {
    return undefined
  }
}

function reply(body: StatusPayload, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function fallback(code: string, message: string, status: number): Response {
  return reply(
    {
      status: 'unavailable',
      workerReady: false,
      traceId: randomUUID(),
      code,
      message,
      retryable: true,
      service: 'optisensus-web',
    },
    status,
  )
}

export async function GET(): Promise<Response> {
  const baseUrl = apiBase()
  if (!baseUrl) {
    return fallback('BUSINESS_API_UNAVAILABLE', '业务服务配置错误，请稍后重试', 503)
  }
  let upstream: Response
  try {
    upstream = await fetch(`${baseUrl}/ready`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    })
  } catch {
    return fallback('BUSINESS_API_UNAVAILABLE', '业务服务不可用，请稍后重试', 503)
  }
  let payload: unknown
  try {
    payload = await upstream.json()
  } catch {
    payload = undefined
  }
  const body = record(payload)
  if (!body || !validStatus(upstream.status, body)) {
    return fallback('BUSINESS_API_RESPONSE_INVALID', '业务响应异常，请稍后重试', 502)
  }
  return reply(body, upstream.status)
}
