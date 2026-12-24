import { IntegrationError, assertLoopbackHttpUrl, redactSecrets } from './safety.mts'

export type HttpRequestOptions = {
  method?: string
  headers?: Record<string, string>
  body?: string | Uint8Array
  timeoutMs?: number
}

export type HttpResponse = {
  status: number
  headers: Headers
  bytes: Uint8Array
  text: string
}

export type JsonResponse = {
  status: number
  headers: Headers
  json: unknown
  text: string
}

const DEFAULT_TIMEOUT_MS = 10_000
const MAX_TEXT_BYTES = 16_384

function safeEndpoint(raw: string, label: string): { url: URL; display: string } {
  const url = assertLoopbackHttpUrl(raw, label)
  return { url, display: `${url.origin}${url.pathname}` }
}

function requestBody(body: string | Uint8Array | undefined): BodyInit | undefined {
  if (typeof body === 'string') return body
  if (body instanceof Uint8Array) return new Uint8Array(body)
  return undefined
}

function requestInit(options: HttpRequestOptions, body: BodyInit | undefined): RequestInit {
  const init: RequestInit = {
    method: options.method ?? 'GET',
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    redirect: 'error',
  }
  if (options.headers !== undefined) init.headers = options.headers
  if (body !== undefined) init.body = body
  return init
}

export async function requestRaw(
  rawUrl: string,
  options: HttpRequestOptions = {},
  label = '服务',
): Promise<HttpResponse> {
  const { url, display } = safeEndpoint(rawUrl, label)
  const init = requestInit(options, requestBody(options.body))
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new IntegrationError(
      'HTTP_REQUEST_FAILED',
      `${init.method ?? 'GET'} ${display} 请求失败：${redactSecrets(message, [url.toString(), url.search])}`,
    )
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  const text = Buffer.from(bytes.subarray(0, MAX_TEXT_BYTES)).toString('utf8')
  return { status: response.status, headers: response.headers, bytes, text }
}

export async function requestJson(
  rawUrl: string,
  options: HttpRequestOptions & { bodyJson?: unknown } = {},
  label = '服务',
): Promise<JsonResponse> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...options.headers,
  }
  let body = options.body
  if (options.bodyJson !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(options.bodyJson)
  }
  const response = await requestRaw(
    rawUrl,
    { ...options, headers, ...(body === undefined ? {} : { body }) },
    label,
  )
  let json: unknown
  try {
    json = response.text.length > 0 ? (JSON.parse(response.text) as unknown) : null
  } catch {
    json = null
  }
  return { status: response.status, headers: response.headers, json, text: response.text }
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` }
}

export function errorCodeOf(json: unknown): string | undefined {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined
  const record = json as Record<string, unknown>
  const code = record.code ?? record.error
  return typeof code === 'string' ? code : undefined
}
