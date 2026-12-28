import { modelRequest } from './model-money.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
const DEFAULT_TIMEOUT_MS = 15_000
export class VideoGenerationClientError extends Error {
  override readonly name = 'VideoGenerationClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function requestInit(method: string, body: unknown, timeoutMs: number): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(timeoutMs),
  }
}

type RequestOutcome = { status: number; payload: JsonRecord }

export async function send(
  path: string,
  method: string,
  body: unknown,
  fallback: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<RequestOutcome> {
  let response: Response
  try {
    response = await fetch(path, modelRequest(path, requestInit(method, body, timeoutMs)))
  } catch {
    throw new VideoGenerationClientError('VIDEO_SERVICE_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  notifyOrders(method, path)
  if (!response.ok) {
    const code =
      payload !== undefined && typeof payload.code === 'string' && payload.code.length > 0
        ? payload.code
        : 'VIDEO_REQUEST_FAILED'
    throw new VideoGenerationClientError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) {
    throw new VideoGenerationClientError('VIDEO_RESPONSE_INVALID', fallback, response.status)
  }
  return { status: response.status, payload }
}

function notifyOrders(method: string, path: string) {
  if (
    method === 'POST' &&
    /\/generate(?:$|\/video\/(?:recover|collect|cancel)$)/u.test(path) &&
    typeof window !== 'undefined'
  )
    window.dispatchEvent(new Event('video-order-change'))
}
