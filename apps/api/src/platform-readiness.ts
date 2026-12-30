export type PlatformConfig = {
  baseUrl: string
  timeoutMs: number
  requestTimeoutMs?: number
  readonly mp005Version?: '0.9.0'
}
export type ApiConfig = { host: string; port: number; platform: PlatformConfig }

export function platformRequestTimeoutMs(platform: PlatformConfig): number {
  return platform.requestTimeoutMs ?? platform.timeoutMs
}
type ReadinessStatus = 'ready' | 'not_ready' | 'unavailable'
type ReadinessBody = {
  status: ReadinessStatus
  workerReady: boolean
  traceId: string
  service: 'optisensus-api'
  code?: string
  message?: string
  retryable?: boolean
}
type UpstreamDiagnostic = { httpStatus: number; code?: string }
export type ReadinessResult = {
  httpStatus: number
  body: ReadinessBody
  upstream?: UpstreamDiagnostic
}

const service = 'optisensus-api' as const

function configError(name: string, reason: string): never {
  throw new Error(`配置错误 ${name}: ${reason}`)
}

function integer(
  value: string | undefined,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  if (value === undefined) return fallback
  if (!/^\d+$/u.test(value)) {
    configError(name, `须为 ${minimum}-${maximum} 的整数`)
  }
  const parsed = Number(value)
  if (parsed < minimum || parsed > maximum) {
    configError(name, `须为 ${minimum}-${maximum} 的整数`)
  }
  return parsed
}

function platformUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return configError('TC_PLATFORM_BASE_URL', '须为有效 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    configError('TC_PLATFORM_BASE_URL', '仅支持 http 或 https')
  }
  if (url.username || url.password) configError('TC_PLATFORM_BASE_URL', '不能包含凭据')
  if (url.search || url.hash) configError('TC_PLATFORM_BASE_URL', '不能包含查询或片段')
  return url.toString().replace(/\/+$/u, '')
}

export function resolveApiConfig(env: Readonly<Record<string, string | undefined>>): ApiConfig {
  const host = env.OPTISENSUS_API_HOST?.trim() || '127.0.0.1'
  const port = integer(env.OPTISENSUS_API_PORT, 'OPTISENSUS_API_PORT', 3001, 1, 65535)
  const baseUrl = platformUrl(env.TC_PLATFORM_BASE_URL?.trim() || 'http://127.0.0.1:4000')
  const timeoutMs = integer(
    env.TC_PLATFORM_READY_TIMEOUT_MS,
    'TC_PLATFORM_READY_TIMEOUT_MS',
    3000,
    100,
    60000,
  )
  const requestTimeoutMs = integer(
    env.TC_PLATFORM_REQUEST_TIMEOUT_MS,
    'TC_PLATFORM_REQUEST_TIMEOUT_MS',
    30000,
    100,
    600000,
  )
  const version = env.TC_PLATFORM_MP005_VERSION
  if (version !== undefined && version !== '0.8.0' && version !== '0.9.0')
    configError('TC_PLATFORM_MP005_VERSION', '须为 0.8.0 或 0.9.0')
  return {
    host,
    port,
    platform: { baseUrl, timeoutMs, requestTimeoutMs, ...(version === '0.9.0' && { mp005Version: version }) },
  }
}

function diagnostic(httpStatus: number, code?: unknown): UpstreamDiagnostic {
  return typeof code === 'string' && code.length > 0 ? { httpStatus, code } : { httpStatus }
}

function result(
  httpStatus: number,
  body: Omit<ReadinessBody, 'service'>,
  upstream?: UpstreamDiagnostic,
): ReadinessResult {
  return { httpStatus, body: { ...body, service }, ...(upstream ? { upstream } : {}) }
}

function unavailable(traceId: string): ReadinessResult {
  return result(503, {
    status: 'unavailable',
    workerReady: false,
    traceId,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务不可用，请稍后重试',
    retryable: true,
  })
}

function invalidResponse(traceId: string, upstream?: UpstreamDiagnostic): ReadinessResult {
  return result(
    502,
    {
      status: 'unavailable',
      workerReady: false,
      traceId,
      code: 'PLATFORM_RESPONSE_INVALID',
      message: '中台响应异常，请稍后重试',
      retryable: true,
    },
    upstream,
  )
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

async function fetchReadiness(platform: PlatformConfig, traceId: string): Promise<Response | undefined> {
  try {
    return await fetch(`${platform.baseUrl}/ready`, {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Trace-Id': traceId },
      signal: AbortSignal.timeout(platform.timeoutMs),
      redirect: 'error',
    })
  } catch {
    return undefined
  }
}

function readyResponse(status: number, body: Record<string, unknown>) {
  return status === 200 && body.status === 'ready' && body.workerReady === true
}

function workerNotReady(
  status: number,
  body: Record<string, unknown>,
): body is Record<string, unknown> & { message: string } {
  return (
    status === 503 &&
    body.status === 'not_ready' &&
    body.workerReady === false &&
    body.code === 'WORKER_NOT_READY' &&
    body.retryable === true &&
    typeof body.message === 'string' &&
    body.message.length > 0
  )
}

export async function checkPlatformReadiness(
  platform: PlatformConfig,
  traceId: string,
): Promise<ReadinessResult> {
  const response = await fetchReadiness(platform, traceId)
  if (!response) return unavailable(traceId)
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return invalidResponse(traceId, diagnostic(response.status))
  }
  const body = object(payload)
  if (!body || body.traceId !== traceId) {
    return invalidResponse(traceId, diagnostic(response.status, body?.code))
  }
  if (readyResponse(response.status, body)) {
    return result(
      200,
      { status: 'ready', workerReady: true, traceId },
      diagnostic(response.status, body.code),
    )
  }
  if (workerNotReady(response.status, body)) {
    return result(
      503,
      {
        status: 'not_ready',
        workerReady: false,
        traceId,
        code: 'WORKER_NOT_READY',
        message: body.message,
        retryable: true,
      },
      diagnostic(response.status, body.code),
    )
  }
  return invalidResponse(traceId, diagnostic(response.status, body.code))
}
