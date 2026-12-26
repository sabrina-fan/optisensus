import assert from 'node:assert/strict'
import type { ApiClient, ApiResponse, RequestOptions } from './identity-http-client.mts'

export const PLATFORM_ADMIN_EMAIL = 'platform-admin@example.test'
export const PLATFORM_ADMIN_NAME = '合成平台管理员'
export const PLATFORM_ADMIN_INITIAL_PASSWORD = 'initial-Platform-Admin-2026!'
export const PLATFORM_ADMIN_PASSWORD = 'changed-Platform-Admin-2026!'
export const BOOTSTRAP_TOKEN_HEADER = 'x-optisensus-bootstrap-token'

export type PlatformAdminSession = {
  readonly userId: string
  readonly email: string
  readonly cookie: string
  readonly bootstrapUser: ApiResponse | undefined
}

type AdminSessionSource = {
  client: Pick<ApiClient, 'request'>
  authUrl: string
  adminToken: string
}

const sessions = new Map<string, Promise<PlatformAdminSession>>()

function bodyUser(response: ApiResponse): { id?: unknown; mustChangePassword?: unknown } | undefined {
  if (typeof response.body !== 'object' || response.body === null) return undefined
  const user = (response.body as { user?: unknown }).user
  return typeof user === 'object' && user !== null
    ? (user as { id?: unknown; mustChangePassword?: unknown })
    : undefined
}

function requireUser(response: ApiResponse, label: string): { id: string; mustChangePassword: boolean } {
  const user = bodyUser(response)
  if (!user || typeof user.id !== 'string') {
    throw new Error(`${label}失败: ${response.status} ${response.text}`)
  }
  return { id: user.id, mustChangePassword: user.mustChangePassword === true }
}

async function signIn(
  client: Pick<ApiClient, 'request'>,
  email: string,
  password: string,
): Promise<ApiResponse> {
  return client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  })
}

function sessionCookieOf(response: ApiResponse, name = 'better-auth.session_token'): string {
  for (const prefix of [name, `__Secure-${name}`]) {
    const raw = response.headers.getSetCookie().find((value) => value.startsWith(`${prefix}=`))
    if (raw) {
      const value = raw.split(';', 1)[0]!
      assert.ok(value.length > prefix.length + 1)
      return value
    }
  }
  assert.fail(`响应应设置管理员会话 Cookie: ${response.headers.getSetCookie().join(' | ')}`)
}

async function changeInitialPasswordIfNeeded(
  client: Pick<ApiClient, 'request'>,
  initial: ApiResponse,
): Promise<void> {
  if (initial.status !== 200) return
  const firstUser = requireUser(initial, '平台管理员首次登录')
  if (!firstUser.mustChangePassword) return
  const changed = await client.request('/api/auth/change-password', {
    method: 'POST',
    cookie: sessionCookieOf(initial),
    body: {
      currentPassword: PLATFORM_ADMIN_INITIAL_PASSWORD,
      newPassword: PLATFORM_ADMIN_PASSWORD,
    },
  })
  assert.equal(changed.status, 200, `平台管理员改密失败: ${changed.status} ${changed.text}`)
}

async function createAdminSession(source: AdminSessionSource): Promise<PlatformAdminSession> {
  const bootstrap = await source.client.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: source.adminToken },
    body: {
      email: PLATFORM_ADMIN_EMAIL,
      name: PLATFORM_ADMIN_NAME,
      password: PLATFORM_ADMIN_INITIAL_PASSWORD,
    },
  })
  let userId: string
  if (bootstrap.status === 201) {
    userId = requireUser(bootstrap, '平台管理员初始化').id
  } else if (bootstrap.status === 409) {
    const existing = await signIn(source.client, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD)
    if (existing.status === 200) {
      const user = requireUser(existing, '平台管理员登录')
      return {
        userId: user.id,
        email: PLATFORM_ADMIN_EMAIL,
        cookie: sessionCookieOf(existing),
        bootstrapUser: undefined,
      }
    }
    const initial = await signIn(source.client, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_INITIAL_PASSWORD)
    if (initial.status !== 200) {
      throw new Error(
        `平台管理员已存在但无法登录: ${bootstrap.status} ${bootstrap.text} / ${existing.status}`,
      )
    }
    userId = requireUser(initial, '平台管理员首次登录').id
  } else {
    throw new Error(`平台管理员初始化失败: ${bootstrap.status} ${bootstrap.text}`)
  }

  await changeInitialPasswordIfNeeded(
    source.client,
    await signIn(source.client, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_INITIAL_PASSWORD),
  )

  const signedIn = await signIn(source.client, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD)
  assert.equal(signedIn.status, 200, `平台管理员登录失败: ${signedIn.status} ${signedIn.text}`)
  const user = requireUser(signedIn, '平台管理员登录')
  assert.equal(user.mustChangePassword, false)
  return {
    userId: user.id || userId,
    email: PLATFORM_ADMIN_EMAIL,
    cookie: sessionCookieOf(signedIn),
    bootstrapUser: bootstrap.status === 201 ? bootstrap : undefined,
  }
}

export function ensurePlatformAdminSession(source: AdminSessionSource): Promise<PlatformAdminSession> {
  const key = source.authUrl
  const cached = sessions.get(key)
  if (cached) return cached
  const pending = createAdminSession(source).catch((error: unknown) => {
    sessions.delete(key)
    throw error
  })
  sessions.set(key, pending)
  return pending
}

export function resetPlatformAdminSessionCache(): void {
  sessions.clear()
}

type FlowAdminSource = {
  client: ApiClient
  authUrl: string
  adminToken: string
}

export async function flowAdminSession(ctx: FlowAdminSource): Promise<PlatformAdminSession> {
  return ensurePlatformAdminSession({
    client: ctx.client,
    authUrl: ctx.authUrl,
    adminToken: ctx.adminToken,
  })
}

export async function flowAdminRequest(
  ctx: FlowAdminSource,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  const session = await flowAdminSession(ctx)
  return ctx.client.request(path, { ...options, cookie: session.cookie })
}

type HarnessAdminSource = {
  base: string
  space: { runtimeEnv: Readonly<Record<string, string | undefined>> }
  request: (path: string, options?: RequestOptions) => Promise<ApiResponse>
  client?: ApiClient
}

export async function harnessAdminSession(harness: HarnessAdminSource): Promise<PlatformAdminSession> {
  const authUrl = harness.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  if (!authUrl) throw new Error('测试空间缺少认证数据库连接')
  const adminToken = harness.space.runtimeEnv.OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN ?? ''
  const token = adminToken.length > 0 ? adminToken : (await import('./identity-http-fixtures.mts')).adminToken
  return ensurePlatformAdminSession({ client: { request: harness.request }, authUrl, adminToken: token })
}

export async function harnessAdminRequest(
  harness: HarnessAdminSource,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  const session = await harnessAdminSession(harness)
  return harness.request(path, { ...options, cookie: options.cookie ?? session.cookie })
}
