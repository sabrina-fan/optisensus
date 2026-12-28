import { createAccountWithRole, getSession } from './auth-account-ops.mts'
import type { AuthDeps } from './auth-deps.mts'
import { fail } from './auth-errors.mts'
import { betterAuthUserView, text } from './auth-rows.mts'
import {
  PLATFORM_ADMIN_ROLE,
  type AuthSessionResult,
  type AuthUser,
  type PlatformAdminGrantResult,
} from './auth-types.mts'
import { normalizeEmail } from './auth-validation.mts'

const ADMIN_LOCK_NAMESPACE = 'optisensus_platform_admin_rbac'

async function withAdminLock<T>(deps: AuthDeps, run: () => Promise<T>): Promise<T> {
  return deps.client.$transaction(async (tx) => {
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${ADMIN_LOCK_NAMESPACE})::bigint)::text)`
    return run()
  })
}

async function storedUser(deps: AuthDeps, userId: string): Promise<AuthUser | null> {
  const row = await deps.client.user.findUnique({ where: { id: userId } })
  return row && row.banned !== true ? betterAuthUserView(row) : null
}

export async function bootstrapPlatformAdmin(
  deps: AuthDeps,
  input: { email: string; name?: string; password: string },
): Promise<AuthUser> {
  return withAdminLock(deps, async () => {
    const existing = await deps.client.user.findFirst({
      where: { role: PLATFORM_ADMIN_ROLE },
    })
    if (existing) fail('PLATFORM_ADMIN_EXISTS', '平台管理员已初始化')
    return createAccountWithRole(deps, input, PLATFORM_ADMIN_ROLE, 'admin')
  })
}

async function checkAdministrator(deps: AuthDeps, actorId: string | undefined) {
  if (actorId === undefined) return
  const actor = await storedUser(deps, actorId)
  if (actor?.role !== PLATFORM_ADMIN_ROLE || actor.mustChangePassword)
    fail('PLATFORM_ADMIN_FORBIDDEN', '仅平台管理员可执行该操作', actorId)
}

export async function grantPlatformAdmin(
  deps: AuthDeps,
  input: { email: string; actorId?: string },
): Promise<PlatformAdminGrantResult> {
  const email = normalizeEmail(input.email)
  return withAdminLock(deps, async () => {
    await checkAdministrator(deps, input.actorId)
    const row = await deps.client.user.findUnique({ where: { email } })
    if (!row) fail('USER_NOT_FOUND', '账号不存在')
    const userId = text(row, 'id')
    if (row.role === PLATFORM_ADMIN_ROLE) {
      return { previousRole: betterAuthUserView(row).role, user: betterAuthUserView(row), changed: false }
    }
    const updated = await deps.client.user.update({
      where: { id: userId },
      data: { role: PLATFORM_ADMIN_ROLE },
    })
    await deps.context.internalAdapter.deleteUserSessions(userId)
    return { previousRole: betterAuthUserView(row).role, user: betterAuthUserView(updated), changed: true }
  })
}

export async function revokePlatformAdmin(
  deps: AuthDeps,
  input: { userId: string; actorId?: string },
): Promise<PlatformAdminGrantResult> {
  const userId = typeof input.userId === 'string' ? input.userId.trim() : ''
  if (userId.length === 0) fail('INVALID_INPUT', '用户编号不能为空')
  return withAdminLock(deps, async () => {
    await checkAdministrator(deps, input.actorId)
    const row = await deps.client.user.findUnique({ where: { id: userId } })
    if (!row) fail('USER_NOT_FOUND', '账号不存在')
    if (row.role !== PLATFORM_ADMIN_ROLE) {
      return { previousRole: betterAuthUserView(row).role, user: betterAuthUserView(row), changed: false }
    }
    const remaining = await deps.client.user.count({
      where: {
        id: { not: userId },
        role: PLATFORM_ADMIN_ROLE,
        OR: [{ banned: false }, { banned: null }],
        ...(row.mustChangePassword ? {} : { mustChangePassword: false }),
      },
    })
    if (remaining === 0 && row.banned !== true) fail('LAST_PLATFORM_ADMIN', '至少保留一名平台管理员')
    const updated = await deps.client.user.update({
      where: { id: userId },
      data: { role: 'user' },
    })
    await deps.context.internalAdapter.deleteUserSessions(userId)
    return { previousRole: betterAuthUserView(row).role, user: betterAuthUserView(updated), changed: true }
  })
}

export async function requirePlatformAdminAccess(
  deps: AuthDeps,
  cookieHeader: string | undefined,
): Promise<AuthSessionResult> {
  const { session } = await getSession(deps, cookieHeader)
  if (!session) fail('SESSION_REQUIRED', '需要登录')
  const user = await storedUser(deps, session.user.id)
  if (!user) fail('SESSION_REQUIRED', '需要登录')
  if (user.role !== PLATFORM_ADMIN_ROLE) {
    fail('PLATFORM_ADMIN_FORBIDDEN', '仅平台管理员可执行该操作', user.id)
  }
  if (user.mustChangePassword) {
    fail('PASSWORD_CHANGE_REQUIRED', '首次登录须先修改初始密码', user.id)
  }
  const createdAt = Date.parse(session.session.createdAt)
  const ageMs = deps.now().getTime() - createdAt
  if (!Number.isFinite(createdAt) || ageMs >= deps.adminSessionTtlSeconds * 1000) {
    fail('ADMIN_SESSION_EXPIRED', '平台管理员会话已过期，请重新登录', user.id)
  }
  return { user, session: session.session }
}
