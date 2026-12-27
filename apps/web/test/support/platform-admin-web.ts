import type { EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
import { adminToken } from './identity-fixtures.mts'

const PLATFORM_ADMIN_EMAIL = 'platform-admin@example.test'
const PLATFORM_ADMIN_INITIAL_PASSWORD = 'initial-Platform-Admin-2026!'
const PLATFORM_ADMIN_PASSWORD = 'changed-Platform-Admin-2026!'
const BOOTSTRAP_TOKEN_HEADER = 'x-optisensus-bootstrap-token'

export type PlatformAdminSession = {
  readonly userId: string
  readonly email: string
  readonly cookie: string
}

type ApiInstance = { session?: Promise<PlatformAdminSession> }
const instances = new Map<string, ApiInstance>()

// 同一端口可先后服务不同的临时数据库。旧进程退出时只能释放自己的会话。
export function bindWebApi(port: number, child: EventEmitter): string {
  const base = `http://127.0.0.1:${port}`
  const instance: ApiInstance = {}
  instances.set(base, instance)
  child.once('exit', () => {
    if (instances.get(base) === instance) instances.delete(base)
  })
  return base
}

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
  const instance = instances.get(apiBase)
  if (!instance) {
    // 没有进程生命周期的临时调用只合并在途登录，不保留完成后的会话。
    const transient: ApiInstance = {}
    const pending = createAdminSession(apiBase, bootstrapToken).finally(() => {
      if (instances.get(apiBase) === transient) instances.delete(apiBase)
    })
    transient.session = pending
    instances.set(apiBase, transient)
    return pending
  }
  instance.session ??= createAdminSession(apiBase, bootstrapToken).catch((error: unknown) => {
    delete instance.session
    throw error
  })
  return instance.session
}
