import assert from 'node:assert/strict'

export type ApiResponse = {
  status: number
  body: unknown
  headers: Headers
  text: string
  bytes: Buffer
}

export type RequestOptions = {
  method?: string
  body?: unknown
  rawBody?: Uint8Array
  headers?: Record<string, string>
  cookie?: string
  admin?: string
}

export type Session = { cookie: string; value: string }

export type ApiClient = {
  request: (path: string, options?: RequestOptions) => Promise<ApiResponse>
  sessionFrom: (response: { headers: Headers }, name?: string) => Session
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lowered = name.toLowerCase()
  return Object.keys(headers).some((key) => key.toLowerCase() === lowered)
}

function requestHeaders(options: RequestOptions): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.headers) Object.assign(headers, options.headers)
  if (options.body !== undefined && !hasHeader(headers, 'content-type')) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.cookie) headers.Cookie = options.cookie
  if (options.admin) headers.Authorization = `Bearer ${options.admin}`
  return headers
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function sessionFrom(response: { headers: Headers }, name = 'better-auth.session_token'): Session {
  const cookies = response.headers.getSetCookie()
  const cookie = cookies.find((value) => value.startsWith(`${name}=`))
  assert.ok(cookie, `响应应设置会话 Cookie: ${cookies.join(' | ')}`)
  assert.match(cookie, /HttpOnly/u)
  assert.match(cookie, /SameSite=Lax/u)
  assert.match(cookie, /Path=\//u)
  const value = cookie.split(';', 1)[0]!.slice(name.length + 1)
  assert.ok(value.length > 0)
  const signed = decodeURIComponent(value)
  assert.ok(signed.includes('.'), 'Better Auth 会话 Cookie 应为签名值')
  return { cookie: `${name}=${value}`, value }
}

export function signedSessionParts(value: string): { signed: string; token: string } {
  const signed = decodeURIComponent(value)
  const dot = signed.lastIndexOf('.')
  assert.ok(dot > 0, 'Better Auth 会话 Cookie 应包含签名段')
  return { signed, token: signed.slice(0, dot) }
}

export function tamperedSession(cookie: string, name = 'better-auth.session_token'): string {
  const value = cookie.startsWith(`${name}=`) ? cookie.slice(name.length + 1) : cookie
  const { signed, token } = signedSessionParts(value)
  const dot = signed.lastIndexOf('.')
  const signature = signed.slice(dot + 1)
  const replacement = signature[0] === 'A' ? 'B' : 'A'
  const tampered = `${token}.${replacement}${signature.slice(1)}`
  return `${name}=${encodeURIComponent(tampered)}`
}

export function createApiClient(base: string): ApiClient {
  async function request(path: string, options: RequestOptions = {}): Promise<ApiResponse> {
    const payload = options.rawBody ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined)
    const response = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers: requestHeaders(options),
      ...(payload !== undefined ? { body: payload as BodyInit } : {}),
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    const text = bytes.toString('utf8')
    return { status: response.status, body: parseBody(text), headers: response.headers, text, bytes }
  }
  return { request, sessionFrom }
}
