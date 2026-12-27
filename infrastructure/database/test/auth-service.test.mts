import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import {
  AuthError,
  connectGeneratedClient,
  createAuthService,
  provisionTestSpace,
  syntheticBatch,
  type AuthService,
  type AuthUser,
  type ConnectedAuthClient,
  type RolePasswords,
  type TestSpace,
} from '../src/index.mts'
import { buildBetterAuth } from '../src/auth-better.mts'
import { betterAuthFailure } from '../src/auth-errors.mts'
import { startTestPostgres, type TestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'
import {
  parseSessionCookie,
  signInCookie,
  tamperedCookie,
  type SessionCookie,
} from '../support/session-cookie.mts'

const sessionSecret = 'synthetic-session-secret-db-2026'
const baseURL = 'http://127.0.0.1:3100'
const BETTER_AUTH_HASH = /^[0-9a-f]{32}:[0-9a-f]{128}$/u

let container: TestPostgres
let passwords: RolePasswords
let space: TestSpace
let service: AuthService
let nowMs: number
let authUrl: string

before(async () => {
  container = await startTestPostgres()
  passwords = createRolePasswords()
  const database = `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database,
    passwords,
    batch: syntheticBatch('id'),
  })
  const url = space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  assert.ok(url, '测试空间应提供认证数据库连接')
  authUrl = url
  nowMs = Date.parse('2026-12-24T08:00:00.000Z')
  service = await createAuthService({
    authUrl,
    sessionSecret,
    baseURL,
    trustedOrigins: [baseURL],
    sessionTtlSeconds: 3600,
    resetTtlSeconds: 600,
    now: () => new Date(nowMs),
  })
})

after(async () => {
  try {
    await service?.disconnect()
  } finally {
    await container?.stop()
  }
})

function isAuthError(code: string) {
  return (error: unknown) => error instanceof AuthError && error.code === code
}

function requireResetId(result: { requestId: string | null }): string {
  assert.ok(result.requestId, '应返回重置请求编号')
  return result.requestId
}

async function withAuthClient<T>(fn: (client: ConnectedAuthClient) => Promise<T>): Promise<T> {
  const client = await connectGeneratedClient('auth', authUrl)
  try {
    return await fn(client)
  } finally {
    await client.$disconnect()
  }
}

async function assertCredentialStoredHashed(userId: string, initialPassword: string): Promise<string> {
  const accounts = await withAuthClient((client) => client.account.findMany({ where: { userId } }))
  assert.equal(accounts.length, 1)
  const account = accounts[0]!
  assert.equal(account.providerId, 'credential')
  assert.equal(account.accountId, userId)
  const stored = account.password
  assert.equal(typeof stored, 'string')
  assert.match(String(stored), BETTER_AUTH_HASH)
  assert.notEqual(stored, initialPassword)
  assert.ok(!String(stored).includes(initialPassword))
  return String(stored)
}

async function assertCreatedUserStored(userId: string, email: string): Promise<void> {
  const user = await withAuthClient((client) => client.user.findUnique({ where: { id: userId } }))
  assert.ok(user, '应通过 Better Auth 写入 auth.user')
  assert.equal(user.email, email)
  assert.equal(user.role, 'user')
  assert.equal(user.banned, false)
  assert.equal(user.banReason, null)
  assert.equal(user.banExpires, null)
  assert.equal(user.mustChangePassword, true)
}

async function sessionTokensFor(userId: string): Promise<string[]> {
  const rows = await withAuthClient((client) =>
    client.session.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
  )
  return rows.map((row) => String(row.token))
}

async function assertCookieBindsStoredSession(userId: string, cookie: SessionCookie): Promise<void> {
  const tokens = await sessionTokensFor(userId)
  assert.equal(tokens.length, 1)
  assert.equal(tokens[0], cookie.token, 'Cookie 签名载荷应绑定 auth.session 中的 Better Auth 会话令牌')
}

async function createSyntheticAccount(email: string, initialPassword: string): Promise<AuthUser> {
  const created = await service.createUser({
    email: `  ${email.toUpperCase()} `,
    name: '测试账号',
    password: initialPassword,
  })
  assert.equal(created.email, email)
  assert.equal(created.mustChangePassword, true)
  assert.equal(created.name, '测试账号')
  await assert.rejects(
    () => service.createUser({ email, name: '重复账号', password: initialPassword }),
    isAuthError('EMAIL_IN_USE'),
  )
  await assertCreatedUserStored(created.id, email)
  await assertCredentialStoredHashed(created.id, initialPassword)
  return created
}

async function signInFirstRequiresPasswordChange(
  email: string,
  initialPassword: string,
  nextPassword: string,
): Promise<{ cookie: SessionCookie; userId: string }> {
  await assert.rejects(
    () => service.signIn({ email, password: 'wrong-password-2026!' }),
    isAuthError('INVALID_CREDENTIALS'),
  )
  const first = await service.signIn({ email, password: initialPassword })
  assert.equal(first.user.mustChangePassword, true)
  const cookie = signInCookie(first)
  await assertCookieBindsStoredSession(first.user.id, cookie)
  const current = await service.getSession(cookie.header)
  assert.equal(current.session?.user.mustChangePassword, true)
  const tampered = await service.getSession(tamperedCookie(cookie))
  assert.equal(tampered.session, null, '伪造签名 Cookie 必须被 Better Auth 拒绝')
  const forged = await service.getSession('better-auth.session_token=forged.signature')
  assert.equal(forged.session, null)
  await assert.rejects(
    () => service.requireWorkbenchAccess(cookie.header),
    isAuthError('PASSWORD_CHANGE_REQUIRED'),
  )
  await assert.rejects(
    () =>
      service.changePassword({
        cookieHeader: cookie.header,
        currentPassword: 'not-the-current-password!',
        newPassword: nextPassword,
      }),
    isAuthError('INVALID_CURRENT_PASSWORD'),
  )
  return { cookie, userId: first.user.id }
}

async function changeAndVerifyOldCredentials(
  email: string,
  initialPassword: string,
  nextPassword: string,
  first: { cookie: SessionCookie; userId: string },
): Promise<void> {
  const oldHash = await assertCredentialStoredHashed(first.userId, initialPassword)
  const changed = await service.changePassword({
    cookieHeader: first.cookie.header,
    currentPassword: initialPassword,
    newPassword: nextPassword,
  })
  assert.equal(changed.user.mustChangePassword, false)
  assert.ok(
    changed.setCookie.some(
      (value) => value.startsWith('better-auth.session_token=;') && value.includes('Max-Age=0'),
    ),
  )
  const newHash = await assertCredentialStoredHashed(first.userId, nextPassword)
  assert.notEqual(newHash, oldHash, '改密后应写入新的 Better Auth 密码哈希')
  assert.equal((await service.getSession(first.cookie.header)).session, null)
  assert.deepEqual(await sessionTokensFor(first.userId), [], '改密后旧会话应从 auth.session 删除')
  await assert.rejects(
    () => service.requireWorkbenchAccess(first.cookie.header),
    isAuthError('SESSION_REQUIRED'),
  )
  await assert.rejects(
    () => service.signIn({ email, password: initialPassword }),
    isAuthError('INVALID_CREDENTIALS'),
  )
  const second = await service.signIn({ email, password: nextPassword })
  assert.equal(second.user.mustChangePassword, false)
  const secondCookie = signInCookie(second)
  const active = await service.requireWorkbenchAccess(secondCookie.header)
  assert.equal(active.user.id, first.userId)
  await service.signOut(secondCookie.header)
  assert.equal((await service.getSession(secondCookie.header)).session, null)
}

async function assertPendingResetNotUsable(
  email: string,
  user: AuthUser,
  initialPassword: string,
  resetPassword: string,
): Promise<{ requestId: string; cookie: SessionCookie }> {
  const signedIn = await service.signIn({ email, password: initialPassword })
  const cookie = signInCookie(signedIn)
  assert.deepEqual(await service.requestPasswordReset('missing@example.test'), {
    requestId: null,
  })
  const requestId = requireResetId(await service.requestPasswordReset(email))
  const pending = (await service.listPasswordResetRequests()).find((item) => item.id === requestId)
  assert.equal(pending?.status, 'pending')
  assert.equal(pending?.userId, user.id)
  assert.equal(pending?.expiresAt, null)
  await assert.rejects(
    () => service.resetPassword({ token: requestId, newPassword: resetPassword }),
    isAuthError('INVALID_RESET_TOKEN'),
  )
  return { requestId, cookie }
}

type ResetConsumeInput = {
  email: string
  userId: string
  requestId: string
  resetPassword: string
  initialPassword: string
  cookie: SessionCookie
}

async function approveAndConsumeReset(input: ResetConsumeInput): Promise<void> {
  const { email, userId, requestId, resetPassword, initialPassword, cookie } = input
  const approved = await service.reviewPasswordReset({
    requestId,
    decision: 'approve',
    reviewer: 'admin-synthetic',
  })
  assert.equal(approved.request.status, 'approved')
  const resetToken = approved.resetToken
  assert.ok(resetToken, '审核通过后应只返回一次短时重置令牌')
  assert.ok(approved.request.expiresAt)
  assert.equal(Date.parse(approved.request.expiresAt), nowMs + 600 * 1000, '重置链接应为短时（10 分钟内）')
  await assert.rejects(
    () => service.reviewPasswordReset({ requestId, decision: 'approve', reviewer: 'admin-synthetic' }),
    isAuthError('RESET_REQUEST_NOT_PENDING'),
  )
  const oldHash = await assertCredentialStoredHashed(userId, initialPassword)
  const consumed = await service.resetPassword({ token: resetToken, newPassword: resetPassword })
  assert.equal(consumed.userId, userId)
  const newHash = await assertCredentialStoredHashed(userId, resetPassword)
  assert.notEqual(newHash, oldHash, '重置后应写入新的 Better Auth 密码哈希')
  const storedUser = await withAuthClient((client) => client.user.findUnique({ where: { id: userId } }))
  assert.equal(storedUser?.mustChangePassword, false)
  assert.equal((await service.getSession(cookie.header)).session, null)
  assert.deepEqual(await sessionTokensFor(userId), [], '重置后旧会话应由 Better Auth 全部删除')
  await assert.rejects(
    () => service.signIn({ email, password: initialPassword }),
    isAuthError('INVALID_CREDENTIALS'),
  )
  const afterReset = await service.signIn({ email, password: resetPassword })
  assert.equal(afterReset.user.mustChangePassword, false)
  await assert.rejects(
    () => service.resetPassword({ token: resetToken, newPassword: 'reuse-Synthetic-2026!' }),
    isAuthError('INVALID_RESET_TOKEN'),
  )
}

async function assertExpiredAndRejectedResets(email: string, resetPassword: string): Promise<void> {
  const expiredRequestId = requireResetId(await service.requestPasswordReset(email))
  const expiredApproval = await service.reviewPasswordReset({
    requestId: expiredRequestId,
    decision: 'approve',
    reviewer: 'admin-synthetic',
  })
  const expiredToken = expiredApproval.resetToken
  assert.ok(expiredToken, '审核通过后应返回短时令牌')
  nowMs += 601 * 1000
  await assert.rejects(
    () => service.resetPassword({ token: expiredToken, newPassword: resetPassword }),
    isAuthError('INVALID_RESET_TOKEN'),
  )
  const rejectedRequestId = requireResetId(await service.requestPasswordReset(email))
  const rejected = await service.reviewPasswordReset({
    requestId: rejectedRequestId,
    decision: 'reject',
    reviewer: 'admin-synthetic',
  })
  assert.equal(rejected.request.status, 'rejected')
  assert.equal(rejected.resetToken, undefined)
}

test('Better Auth 配置关闭公开注册与遥测，启用 admin 插件和 mustChangePassword 字段', async () => {
  const client = await connectGeneratedClient('auth', authUrl)
  try {
    const auth = buildBetterAuth(client, {
      baseURL,
      trustedOrigins: [baseURL],
      sessionSecret,
      cookieSecure: false,
      sessionTtlSeconds: 3600,
    })
    const context = await auth.$context
    assert.equal(auth.options.emailAndPassword?.enabled, true)
    assert.equal(auth.options.emailAndPassword?.disableSignUp, true)
    assert.equal(auth.options.telemetry?.enabled, false)
    assert.equal(auth.options.baseURL, baseURL)
    assert.ok(Array.isArray(auth.options.trustedOrigins))
    assert.ok(auth.options.trustedOrigins?.includes(baseURL))
    assert.equal(context.hasPlugin('admin'), true)
    assert.equal(auth.options.user?.additionalFields?.mustChangePassword?.defaultValue, true)
    await assert.rejects(
      () =>
        auth.api.signUpEmail({
          body: {
            email: 'public-signup@example.test',
            name: '公开注册',
            password: 'public-Synthetic-2026!',
          },
        }),
      (error: unknown) => betterAuthFailure(error)?.code === 'EMAIL_PASSWORD_SIGN_UP_DISABLED',
    )
    assert.equal(await context.internalAdapter.findUserByEmail('public-signup@example.test'), null)
    const created = await service.createUser({
      email: 'test-hash-verify@example.test',
      name: '哈希校验',
      password: 'verify-Synthetic-2026!',
    })
    const stored = await assertCredentialStoredHashed(created.id, 'verify-Synthetic-2026!')
    assert.equal(await context.password.verify({ hash: stored, password: 'verify-Synthetic-2026!' }), true)
    assert.equal(await context.password.verify({ hash: stored, password: 'wrong-Synthetic-2026!' }), false)
  } finally {
    await client.$disconnect()
  }
})

test('HTTPS 配置下 Better Auth 使用 __Secure- 前缀会话 Cookie', async () => {
  const secureBaseURL = 'https://workbench.example.test'
  const secureService = await createAuthService({
    authUrl,
    sessionSecret,
    baseURL: secureBaseURL,
    trustedOrigins: [secureBaseURL],
    cookieSecure: true,
    sessionTtlSeconds: 3600,
    resetTtlSeconds: 600,
    now: () => new Date(nowMs),
  })
  try {
    const email = 'test-secure-cookie@example.test'
    await secureService.createUser({ email, name: 'HTTPS 账号', password: 'secure-Synthetic-2026!' })
    const signedIn = await secureService.signIn({ email, password: 'secure-Synthetic-2026!' })
    const cookie = parseSessionCookie(signedIn.setCookie, '__Secure-better-auth.session_token')
    assert.match(cookie.raw, /Secure/u)
    assert.match(cookie.raw, /Max-Age=3600/u)
    assert.ok(!signedIn.setCookie.some((value) => value.startsWith('better-auth.session_token=')))
    const current = await secureService.getSession(cookie.header)
    assert.equal(current.session?.user.email, email)
    await secureService.signOut(cookie.header)
    assert.equal((await secureService.getSession(cookie.header)).session, null)
  } finally {
    await secureService.disconnect()
  }
})

test('管理员分配的账号首次登录必须改密，改密后旧密码和旧会话失效', async () => {
  const email = 'test-ic-owner@example.test'
  const initialPassword = 'initial-Synthetic-2026!'
  const nextPassword = 'changed-Synthetic-2026!'
  const created = await createSyntheticAccount(email, initialPassword)
  const first = await signInFirstRequiresPasswordChange(email, initialPassword, nextPassword)
  assert.equal(first.userId, created.id)
  await changeAndVerifyOldCredentials(email, initialPassword, nextPassword, first)
})

test('未审核不能取得重置链接，链接一次性且过期无效，重置后旧密码与旧会话失效', async () => {
  const email = 'test-cy-owner@example.test'
  const initialPassword = 'reset-initial-Synthetic-2026!'
  const resetPassword = 'reset-final-Synthetic-2026!'
  const user = await service.createUser({ email, name: '合成重置用户', password: initialPassword })
  await assertCreatedUserStored(user.id, email)
  const pending = await assertPendingResetNotUsable(email, user, initialPassword, resetPassword)
  await approveAndConsumeReset({
    email,
    userId: user.id,
    requestId: pending.requestId,
    resetPassword,
    initialPassword,
    cookie: pending.cookie,
  })
  await assertExpiredAndRejectedResets(email, resetPassword)
})
