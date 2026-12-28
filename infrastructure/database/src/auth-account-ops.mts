import { randomUUID } from 'node:crypto'
import type { AuthDeps } from './auth-deps.mts'
import { betterAuthFailure, fail, type BetterAuthFailure } from './auth-errors.mts'
import { betterAuthSessionView, betterAuthUserView, prismaErrorCode } from './auth-rows.mts'
import type { AuthSessionResult, AuthUser } from './auth-types.mts'
import { assertPassword, normalizeEmail, normalizeName } from './auth-validation.mts'

function cookieHeaders(cookieHeader: string | undefined): Headers {
  const headers = new Headers()
  const value = cookieHeader?.trim()
  if (value) headers.set('cookie', value)
  return headers
}

function setCookiesFrom(headers: Headers | undefined): string[] {
  return headers ? headers.getSetCookie() : []
}

function isCredentialFailure(failure: BetterAuthFailure | undefined): boolean {
  return (
    failure?.statusCode === 401 ||
    failure?.code === 'INVALID_EMAIL_OR_PASSWORD' ||
    failure?.code === 'INVALID_EMAIL' ||
    failure?.code === 'BANNED_USER'
  )
}

function isSessionFailure(failure: BetterAuthFailure | undefined): boolean {
  return failure?.statusCode === 401 || failure?.code === 'UNAUTHORIZED'
}

function isCurrentPasswordFailure(failure: BetterAuthFailure | undefined): boolean {
  return failure?.code === 'INVALID_PASSWORD' || failure?.code === 'CREDENTIAL_ACCOUNT_NOT_FOUND'
}

export async function createAccountWithRole(
  deps: AuthDeps,
  input: { email: string; name?: string; password: string },
  role: string,
  method: 'email-password' | 'admin',
): Promise<AuthUser> {
  const email = normalizeEmail(input.email)
  const name = normalizeName(input.name, email)
  const password = assertPassword(input.password)
  const existing = await deps.context.internalAdapter.findUserByEmail(email)
  if (existing) fail('EMAIL_IN_USE', '账号已存在')
  const passwordHash = await deps.context.password.hash(password)
  let created: { id: string } | undefined
  try {
    created = await deps.context.internalAdapter.createUser(
      { name, email, emailVerified: true, mustChangePassword: true, role },
      { method },
    )
    await deps.context.internalAdapter.createAccount({
      userId: created.id,
      providerId: 'credential',
      accountId: created.id,
      password: passwordHash,
    })
    return betterAuthUserView(created)
  } catch (error) {
    if (created) await deps.context.internalAdapter.deleteUser(created.id).catch(() => undefined)
    if (prismaErrorCode(error) === 'P2002') fail('EMAIL_IN_USE', '账号已存在')
    throw error
  }
}

export async function createUser(
  deps: AuthDeps,
  input: { email: string; name?: string; password: string },
): Promise<AuthUser> {
  return createAccountWithRole(deps, input, 'user', 'email-password')
}

export async function findUserByEmail(deps: AuthDeps, rawEmail: string): Promise<AuthUser | null> {
  const email = normalizeEmail(rawEmail)
  const row = await deps.client.user.findUnique({ where: { email } })
  return row ? betterAuthUserView(row) : null
}

export async function findUsersByIds(deps: AuthDeps, ids: readonly string[]): Promise<AuthUser[]> {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0))]
  if (unique.length === 0) return []
  const rows = await deps.client.user.findMany({ where: { id: { in: unique } } })
  return rows.map(betterAuthUserView)
}

type SignInResult = {
  headers: Headers
  response: { token: string }
}

export async function signIn(
  deps: AuthDeps,
  input: { email: string; password: string },
): Promise<AuthSessionResult & { setCookie: string[] }> {
  const email = normalizeEmail(input.email)
  if (typeof input.password !== 'string' || input.password.length === 0) {
    fail('INVALID_CREDENTIALS', '邮箱或密码不正确')
  }
  let result: SignInResult
  try {
    result = (await deps.auth.api.signInEmail({
      body: { email, password: input.password },
      returnHeaders: true,
    })) as unknown as SignInResult
  } catch (error) {
    if (isCredentialFailure(betterAuthFailure(error))) {
      fail('INVALID_CREDENTIALS', '邮箱或密码不正确')
    }
    throw error
  }
  const found = await deps.context.internalAdapter.findSession(result.response.token)
  if (!found) fail('AUTH_UNAVAILABLE', '认证服务暂不可用')
  return {
    user: betterAuthUserView(found.user),
    session: betterAuthSessionView(found.session),
    setCookie: setCookiesFrom(result.headers),
  }
}

type SessionResult = {
  headers: Headers
  response: { session: object; user: object } | null
}

export async function getSession(
  deps: AuthDeps,
  cookieHeader: string | undefined,
): Promise<{ session: AuthSessionResult | null; setCookie: string[] }> {
  const result = (await deps.auth.api.getSession({
    headers: cookieHeaders(cookieHeader),
    returnHeaders: true,
  })) as unknown as SessionResult
  const payload = result.response
  if (!payload || ('banned' in payload.user && payload.user.banned === true))
    return { session: null, setCookie: setCookiesFrom(result.headers) }
  return {
    session: {
      user: betterAuthUserView(payload.user),
      session: betterAuthSessionView(payload.session),
    },
    setCookie: setCookiesFrom(result.headers),
  }
}

export async function signOut(
  deps: AuthDeps,
  cookieHeader: string | undefined,
): Promise<{ setCookie: string[] }> {
  const result = (await deps.auth.api.signOut({
    headers: cookieHeaders(cookieHeader),
    returnHeaders: true,
  })) as unknown as { headers: Headers }
  return { setCookie: setCookiesFrom(result.headers) }
}

type ChangePasswordInput = {
  cookieHeader: string | undefined
  currentPassword: string
  newPassword: string
}

type ChangePasswordResult = {
  headers: Headers
  response: { user: { id: string } }
}

export async function changePassword(
  deps: AuthDeps,
  input: ChangePasswordInput,
): Promise<{ user: AuthUser; setCookie: string[] }> {
  const newPassword = assertPassword(input.newPassword, '新密码')
  const headers = cookieHeaders(input.cookieHeader)
  const currentPassword = typeof input.currentPassword === 'string' ? input.currentPassword : ''
  let changed: ChangePasswordResult
  try {
    changed = (await deps.auth.api.changePassword({
      headers,
      body: { currentPassword, newPassword, revokeOtherSessions: false },
      returnHeaders: true,
    })) as unknown as ChangePasswordResult
  } catch (error) {
    const failure = betterAuthFailure(error)
    if (isSessionFailure(failure)) fail('SESSION_REQUIRED', '需要登录')
    if (isCurrentPasswordFailure(failure)) fail('INVALID_CURRENT_PASSWORD', '当前密码不正确')
    throw error
  }
  const userId = changed.response.user.id
  const updated = await deps.context.internalAdapter.updateUser(userId, { mustChangePassword: false })
  let revoked: { headers: Headers }
  try {
    revoked = (await deps.auth.api.revokeSessions({
      headers,
      returnHeaders: true,
    })) as unknown as { headers: Headers }
  } catch (error) {
    if (isSessionFailure(betterAuthFailure(error))) fail('SESSION_REQUIRED', '需要登录')
    throw error
  }
  return {
    user: betterAuthUserView(updated),
    setCookie: [...setCookiesFrom(changed.headers), ...setCookiesFrom(revoked.headers)],
  }
}

export async function requireWorkbenchAccess(
  deps: AuthDeps,
  cookieHeader: string | undefined,
): Promise<AuthSessionResult> {
  const { session } = await getSession(deps, cookieHeader)
  if (!session) fail('SESSION_REQUIRED', '需要登录')
  if (session.user.mustChangePassword) {
    fail('PASSWORD_CHANGE_REQUIRED', '首次登录须先修改初始密码')
  }
  return session
}

export async function requestPasswordReset(
  deps: AuthDeps,
  rawEmail: string,
): Promise<{ requestId: string | null }> {
  const email = normalizeEmail(rawEmail)
  const userRow = await deps.client.user.findUnique({ where: { email } })
  if (!userRow) return { requestId: null }
  const request = await deps.client.passwordResetRequest.create({
    data: {
      id: randomUUID(),
      userId: String(userRow.id),
      status: 'pending',
      tokenHash: null,
      expiresAt: null,
      requestedAt: deps.now(),
    },
  })
  return { requestId: String(request.id) }
}
