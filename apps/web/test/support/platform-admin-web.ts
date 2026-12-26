import assert from 'node:assert/strict'
import { adminToken } from './identity-fixtures.mts'

export const PLATFORM_ADMIN_EMAIL = 'platform-admin@example.test'
export const PLATFORM_ADMIN_INITIAL_PASSWORD = 'initial-Platform-Admin-2026!'
export const PLATFORM_ADMIN_PASSWORD = 'changed-Platform-Admin-2026!'
const BOOTSTRAP_TOKEN_HEADER = 'x-optisensus-bootstrap-token'

export type PlatformAdminSession = {
  readonly userId: string
  readonly email: string
  readonly cookie: string
}

const sessions = new Map<string, Promise<PlatformAdminSession>>()

type FetchResult = {
  status: number
  body: Record<string, unknown>
  text: string
  cookies: string[]
}

async function requestJson(
  apiBase: string,
  path: string,
  options: {
    method?: string
    body?: unknown
    cookie?: string
    headers?: Record<string, string>
  } = {},
): Promise<FetchResult> {
  const hasBody = options.body !== undefined
  const response = await fetch(`${apiBase}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.cookie === undefined ? {} : { Cookie: options.cookie }),
      ...options.headers,
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = {}
  }
  return {
    status: response.status,
    body:
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {},
    text,
    cookies: response.headers.getSetCookie(),
  }
}

function userOf(result: FetchResult, label: string): { id: string; mustChangePassword: boolean } {
  const user = result.body.user as { id?: unknown; mustChangePassword?: unknown } | undefined
  if (!user || typeof user.id !== 'string') {
    throw new Error(`${label}失败: ${result.status} ${result.text}`)
  }
  return { id: user.id, mustChangePassword: user.mustChangePassword === true }
}

function cookieOf(result: FetchResult): string {
  for (const prefix of ['better-auth.session_token', '__Secure-better-auth.session_token']) {
    const raw = result.cookies.find((value) => value.startsWith(`${prefix}=`))
    if (raw) {
      const cookie = raw.split(';', 1)[0]!
      assert.ok(cookie.length > prefix.length + 1)
      return cookie
    }
  }
  assert.fail(`响应应设置管理员会话 Cookie: ${result.cookies.join(' | ')}`)
}

async function createAdminSession(apiBase: string, bootstrapToken: string): Promise<PlatformAdminSession> {
  const bootstrap = await requestJson(apiBase, '/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: bootstrapToken },
    body: {
      email: PLATFORM_ADMIN_EMAIL,
      name: '合成平台管理员',
      password: PLATFORM_ADMIN_INITIAL_PASSWORD,
    },
  })
  if (bootstrap.status === 201) {
    userOf(bootstrap, '平台管理员初始化')
  } else if (bootstrap.status === 409) {
    const existing = await requestJson(apiBase, '/api/auth/sign-in/email', {
      method: 'POST',
      body: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_PASSWORD },
    })
    if (existing.status === 200) {
      const user = userOf(existing, '平台管理员登录')
      return { userId: user.id, email: PLATFORM_ADMIN_EMAIL, cookie: cookieOf(existing) }
    }
  } else {
    throw new Error(`平台管理员初始化失败: ${bootstrap.status} ${bootstrap.text}`)
  }

  const initial = await requestJson(apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_INITIAL_PASSWORD },
  })
  if (initial.status === 200) {
    const firstUser = userOf(initial, '平台管理员首次登录')
    if (firstUser.mustChangePassword) {
      const changed = await requestJson(apiBase, '/api/auth/change-password', {
        method: 'POST',
        cookie: cookieOf(initial),
        body: {
          currentPassword: PLATFORM_ADMIN_INITIAL_PASSWORD,
          newPassword: PLATFORM_ADMIN_PASSWORD,
        },
      })
      assert.equal(changed.status, 200, `平台管理员改密失败: ${changed.status} ${changed.text}`)
    }
  }
  const signedIn = await requestJson(apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_PASSWORD },
  })
  assert.equal(signedIn.status, 200, `平台管理员登录失败: ${signedIn.status} ${signedIn.text}`)
  const user = userOf(signedIn, '平台管理员登录')
  assert.equal(user.mustChangePassword, false)
  return { userId: user.id, email: PLATFORM_ADMIN_EMAIL, cookie: cookieOf(signedIn) }
}

export function ensurePlatformAdminSession(
  apiBase: string,
  bootstrapToken: string = adminToken,
): Promise<PlatformAdminSession> {
  const cached = sessions.get(apiBase)
  if (cached) return cached
  const pending = createAdminSession(apiBase, bootstrapToken).catch((error: unknown) => {
    sessions.delete(apiBase)
    throw error
  })
  sessions.set(apiBase, pending)
  return pending
}

export async function platformAdminFetch(
  apiBase: string,
  path: string,
  options: {
    method?: string
    body?: unknown
    headers?: Record<string, string>
    bootstrapToken?: string
  } = {},
): Promise<Response> {
  const session = await ensurePlatformAdminSession(apiBase, options.bootstrapToken)
  return fetch(`${apiBase}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      Cookie: session.cookie,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  })
}
