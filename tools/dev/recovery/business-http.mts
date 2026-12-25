import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'

export type BusinessResponse = {
  readonly status: number
  readonly headers: Headers
  readonly json: unknown
  readonly text: string
  readonly bytes: Buffer
}

export type BusinessSession = {
  readonly baseUrl: string
  readonly cookie: string
}

export type BusinessScope = BusinessSession & {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
}

export type RequestOptions = {
  readonly method?: string
  readonly body?: unknown
  readonly headers?: Record<string, string>
  readonly cookie?: string | null
  readonly timeoutMs?: number
}

function parseJsonText(text: string): unknown {
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function requestHeaders(options: RequestOptions): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers }
  if (options.cookie !== null) {
    const cookie = options.cookie ?? ''
    if (cookie.length > 0) headers.cookie = cookie
  }
  return headers
}

async function fetchBusiness(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new IntegrationError('BUSINESS_UNREACHABLE', `业务请求失败 ${url}：${message.slice(0, 200)}`)
  }
}

export async function businessRequest(
  baseUrl: string,
  path: string,
  options: RequestOptions = {},
): Promise<BusinessResponse> {
  const headers = requestHeaders(options)
  const init: RequestInit = { method: options.method ?? 'GET', headers }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  const response = await fetchBusiness(`${baseUrl}${path}`, init, options.timeoutMs ?? 30_000)
  const bytes = Buffer.from(await response.arrayBuffer())
  const text = bytes.toString('utf8')
  return { status: response.status, headers: response.headers, json: parseJsonText(text), text, bytes }
}

function rawHeaders(incoming: import('node:http').IncomingHttpHeaders): Headers {
  const record: Record<string, string> = {}
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value === 'string') record[key] = value
    else if (Array.isArray(value)) record[key] = value.join(', ')
  }
  return new Headers(record)
}

function rawIncoming(
  target: URL,
  options: {
    readonly method?: string
    readonly body?: Uint8Array
    readonly headers?: Record<string, string>
    readonly timeoutMs?: number
    readonly ca?: string
  },
): Promise<BusinessResponse> {
  const transport = target.protocol === 'https:' ? httpsRequest : httpRequest
  const requestHeaders = {
    ...options.headers,
    ...(options.body === undefined ? {} : { 'content-length': String(options.body.length) }),
  }
  const requestOptions = {
    method: options.method ?? 'GET',
    headers: requestHeaders,
    ...(options.ca === undefined ? {} : { ca: options.ca }),
    timeout: options.timeoutMs ?? 20_000,
  }
  return new Promise((resolvePromise, reject) => {
    const request = transport(target, requestOptions, (incoming) => {
      const chunks: Buffer[] = []
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
      incoming.once('error', reject)
      incoming.once('end', () => {
        const bytes = Buffer.concat(chunks)
        const text = bytes.toString('utf8')
        resolvePromise({
          status: incoming.statusCode ?? 0,
          headers: rawHeaders(incoming.headers),
          bytes,
          text,
          json: parseJsonText(text),
        })
      })
    })
    request.once('timeout', () => request.destroy(new Error('request timeout')))
    request.once('error', reject)
    if (options.body !== undefined) request.write(new Uint8Array(options.body))
    request.end()
  })
}

export async function rawRequest(
  url: string,
  options: {
    readonly method?: string
    readonly body?: Uint8Array
    readonly headers?: Record<string, string>
    readonly timeoutMs?: number
    readonly ca?: string
  } = {},
): Promise<BusinessResponse> {
  const target = new URL(url)
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new IntegrationError('BUSINESS_UNREACHABLE', `不支持的请求协议 ${target.protocol}`)
  }
  return rawIncoming(target, options)
}

export function bodyRecord(response: BusinessResponse, label: string): JsonRecord {
  if (!isRecord(response.json)) {
    throw new IntegrationError('BUSINESS_RESPONSE_INVALID', `${label}响应不是对象（${response.status}）`)
  }
  return response.json
}

export function expectStatus(
  response: BusinessResponse,
  expected: readonly number[],
  label: string,
): JsonRecord {
  if (!expected.includes(response.status)) {
    throw new IntegrationError(
      'BUSINESS_UNEXPECTED_STATUS',
      `${label}状态 ${response.status} 不在预期 ${expected.join('/')}：${response.text.slice(0, 300)}`,
    )
  }
  return isRecord(response.json) ? response.json : {}
}

export function businessErrorCode(response: BusinessResponse): string | undefined {
  if (!isRecord(response.json)) return undefined
  const code = response.json.code
  return typeof code === 'string' ? code : undefined
}

export async function businessHealth(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2000) })
    return response.status === 200
  } catch {
    return false
  }
}

export async function businessReady(baseUrl: string): Promise<{ status: number; json: unknown }> {
  try {
    const response = await fetch(`${baseUrl}/ready`, { signal: AbortSignal.timeout(5000) })
    const text = await response.text()
    let json: unknown = null
    try {
      json = JSON.parse(text) as unknown
    } catch {
      json = text
    }
    return { status: response.status, json }
  } catch (error) {
    return { status: 0, json: { error: error instanceof Error ? error.message : String(error) } }
  }
}

export async function login(baseUrl: string, email: string, password: string): Promise<BusinessSession> {
  const response = await businessRequest(baseUrl, '/api/auth/sign-in/email', {
    method: 'POST',
    cookie: null,
    body: { email, password },
  })
  if (response.status !== 200) {
    throw new IntegrationError(
      'BUSINESS_LOGIN_FAILED',
      `合成身份登录失败（${response.status}）：${response.text.slice(0, 200)}`,
    )
  }
  const values = response.headers.getSetCookie()
  const cookie = values.find((value) => value.startsWith('better-auth.session_token='))
  if (cookie === undefined) {
    throw new IntegrationError('BUSINESS_LOGIN_FAILED', '登录响应缺少会话 Cookie')
  }
  return { baseUrl, cookie: cookie.split(';', 1)[0] ?? cookie }
}

export function scopeOf(
  session: BusinessSession,
  input: { readonly workspaceId: string; readonly workbench: string; readonly projectId: string },
): BusinessScope {
  return { ...session, ...input }
}

export function projectBase(scope: {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
}): string {
  return `/v1/workbench/workspaces/${encodeURIComponent(scope.workspaceId)}/workbenches/${encodeURIComponent(scope.workbench)}/projects/${encodeURIComponent(scope.projectId)}`
}

export function usageBase(scope: { readonly workspaceId: string; readonly workbench: string }): string {
  return `/v1/workbench/workspaces/${encodeURIComponent(scope.workspaceId)}/workbenches/${encodeURIComponent(scope.workbench)}/usage`
}
