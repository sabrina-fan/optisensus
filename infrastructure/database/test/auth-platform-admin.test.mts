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
  type ConnectedAuthClient,
  type RolePasswords,
  type TestSpace,
} from '../src/index.mts'
import { startTestPostgres, type TestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'
import { signInCookie, type SessionCookie } from '../support/session-cookie.mts'

const sessionSecret = 'synthetic-session-secret-platform-admin-2026'
const baseURL = 'http://127.0.0.1:3100'

let container: TestPostgres
let passwords: RolePasswords
let space: TestSpace
let service: AuthService
let nowMs: number
let authUrl: string
let primaryAdmin: { userId: string; cookie: SessionCookie }

before(async () => {
  container = await startTestPostgres()
  passwords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    passwords,
    batch: syntheticBatch('admin'),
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
  await service.disconnect()
  await container.stop()
})

function isAuthError(code: string) {
  return (error: unknown) => error instanceof AuthError && error.code === code
}

async function withAuthClient<T>(fn: (client: ConnectedAuthClient) => Promise<T>): Promise<T> {
  const client = await connectGeneratedClient('auth', authUrl)
  try {
    return await fn(client)
  } finally {
    await client.$disconnect()
  }
}

async function sessionTokensFor(userId: string): Promise<string[]> {
  const rows = await withAuthClient((client) =>
    client.session.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
  )
  return rows.map((row) => String(row.token))
}

async function expectAdminSessionExpired(
  cookie: SessionCookie,
  adminId: string,
  createdAt: string,
): Promise<void> {
  const savedNow = nowMs
  try {
    nowMs = Date.parse(createdAt) + 900 * 1000 + 1000
    await assert.rejects(
      () => service.requirePlatformAdminAccess(cookie.header),
      (error: unknown) =>
        error instanceof AuthError && error.code === 'ADMIN_SESSION_EXPIRED' && error.actorId === adminId,
    )
    await assert.rejects(() => service.requirePlatformAdminAccess(undefined), isAuthError('SESSION_REQUIRED'))
  } finally {
    nowMs = savedNow
  }
}

test('平台管理员 bootstrap 只允许初始化一次并受改密与会话时长约束', async () => {
  const suffix = randomUUID().slice(0, 8)
  const email = `platform-admin-${suffix}@example.test`
  const initialPassword = 'Initial-Platform-Admin-2026!'
  const finalPassword = 'Changed-Platform-Admin-2026!'
  const attempts = await Promise.allSettled([
    service.bootstrapPlatformAdmin({ email, name: '平台管理员', password: initialPassword }),
    service.bootstrapPlatformAdmin({
      email: `platform-admin-other-${suffix}@example.test`,
      name: '另一管理员',
      password: initialPassword,
    }),
  ])
  const fulfilled = attempts.filter((item) => item.status === 'fulfilled')
  const rejected = attempts.filter((item) => item.status === 'rejected')
  assert.equal(fulfilled.length, 1, '并发 bootstrap 只能成功一次')
  assert.equal(rejected.length, 1)
  assert.ok(rejected[0]?.status === 'rejected' && isAuthError('PLATFORM_ADMIN_EXISTS')(rejected[0].reason))
  const created = fulfilled[0]
  assert.ok(created?.status === 'fulfilled')
  const admin = created.value
  assert.equal(admin.role, 'platform_admin')
  assert.equal(admin.mustChangePassword, true)
  await assert.rejects(
    () =>
      service.bootstrapPlatformAdmin({
        email: `another-${suffix}@example.test`,
        name: '另一管理员',
        password: initialPassword,
      }),
    isAuthError('PLATFORM_ADMIN_EXISTS'),
  )

  const first = await service.signIn({ email: admin.email, password: initialPassword })
  const firstCookie = signInCookie(first)
  await assert.rejects(
    () => service.requirePlatformAdminAccess(firstCookie.header),
    isAuthError('PASSWORD_CHANGE_REQUIRED'),
  )
  await service.changePassword({
    cookieHeader: firstCookie.header,
    currentPassword: initialPassword,
    newPassword: finalPassword,
  })
  const second = await service.signIn({ email: admin.email, password: finalPassword })
  const cookie = signInCookie(second)
  const authorized = await service.requirePlatformAdminAccess(cookie.header)
  assert.equal(authorized.user.id, admin.id)
  assert.equal(authorized.user.role, 'platform_admin')
  primaryAdmin = { userId: admin.id, cookie }

  await expectAdminSessionExpired(cookie, admin.id, authorized.session.createdAt)
})

test('普通用户不能获得平台管理员权限，授予与撤销实时生效并保护最后一名管理员', async () => {
  const { userId: adminId, cookie: adminCookie } = primaryAdmin
  const suffix = randomUUID().slice(0, 8)
  const employeeEmail = `employee-${suffix}@example.test`
  const employeePassword = 'Employee-Synthetic-2026!'
  const employee = await service.createUser({
    email: employeeEmail,
    name: '测试员工',
    password: employeePassword,
  })
  const signedIn = await service.signIn({ email: employeeEmail, password: employeePassword })
  const employeeCookie = signInCookie(signedIn)
  await assert.rejects(
    () => service.requirePlatformAdminAccess(employeeCookie.header),
    (error: unknown) =>
      error instanceof AuthError &&
      error.code === 'PLATFORM_ADMIN_FORBIDDEN' &&
      error.actorId === employee.id,
  )
  await assert.rejects(
    () => service.grantPlatformAdmin({ email: `missing-${suffix}@example.test` }),
    isAuthError('USER_NOT_FOUND'),
  )
  const granted = await service.grantPlatformAdmin({ email: employeeEmail })
  assert.equal(granted.changed, true)
  assert.equal(granted.user.role, 'platform_admin')
  assert.deepEqual(await sessionTokensFor(employee.id), [], '授予角色应失效目标账号旧会话')
  const grantedAgain = await service.grantPlatformAdmin({ email: employeeEmail })
  assert.equal(grantedAgain.changed, false)

  const promotedSignIn = await service.signIn({ email: employeeEmail, password: employeePassword })
  const promotedCookie = signInCookie(promotedSignIn)
  await assert.rejects(
    () => service.requirePlatformAdminAccess(promotedCookie.header),
    isAuthError('PASSWORD_CHANGE_REQUIRED'),
  )

  const revoked = await service.revokePlatformAdmin({ userId: employee.id })
  assert.equal(revoked.changed, true)
  assert.equal(revoked.user.role, 'user')
  assert.deepEqual(await sessionTokensFor(employee.id), [], '撤销角色应失效目标账号会话')
  const revokedAgain = await service.revokePlatformAdmin({ userId: employee.id })
  assert.equal(revokedAgain.changed, false)
  await assert.rejects(
    () => service.revokePlatformAdmin({ userId: adminId }),
    isAuthError('LAST_PLATFORM_ADMIN'),
  )
  await assert.rejects(
    () => service.revokePlatformAdmin({ userId: `missing-${suffix}` }),
    isAuthError('USER_NOT_FOUND'),
  )
  const stillAuthorized = await service.requirePlatformAdminAccess(adminCookie.header)
  assert.equal(stillAuthorized.user.id, adminId)
})
