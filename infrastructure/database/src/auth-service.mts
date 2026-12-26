import { resolveAuthRuntimeUrl } from './config.mts'
import { buildBetterAuth } from './auth-better.mts'
import {
  changePassword,
  createUser,
  findUserByEmail,
  findUsersByIds,
  getSession,
  requestPasswordReset,
  requireWorkbenchAccess,
  signIn,
  signOut,
} from './auth-account-ops.mts'
import type { AuthDeps } from './auth-deps.mts'
import {
  bootstrapPlatformAdmin,
  grantPlatformAdmin,
  requirePlatformAdminAccess,
  revokePlatformAdmin,
} from './auth-admin-ops.mts'
import { listPasswordResetRequests, resetPassword, reviewPasswordReset } from './auth-reset-ops.mts'
import type { AuthService, AuthServiceConfig } from './auth-types.mts'
import { seconds } from './auth-validation.mts'
import { connectGeneratedClient } from './prisma.mts'

export { AuthError } from './auth-errors.mts'
export type { AuthErrorCode } from './auth-errors.mts'
export { PLATFORM_ADMIN_ROLE } from './auth-types.mts'
export type {
  AuthService,
  AuthServiceConfig,
  AuthSession,
  AuthSessionResult,
  AuthUser,
  PasswordResetRequestView,
  PasswordResetStatus,
  PlatformAdminGrantResult,
} from './auth-types.mts'

const DEFAULT_SESSION_TTL_SECONDS = 12 * 60 * 60
const DEFAULT_RESET_TTL_SECONDS = 10 * 60
const DEFAULT_ADMIN_SESSION_TTL_SECONDS = 15 * 60
const MAX_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
const MAX_RESET_TTL_SECONDS = 30 * 60
const MAX_ADMIN_SESSION_TTL_SECONDS = 60 * 60
const MIN_SESSION_SECRET_LENGTH = 16

function validateBaseURL(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('baseURL 须为有效 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('baseURL 仅支持 http 或 https')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('baseURL 不能包含凭据、查询或片段')
  }
  return url.toString().replace(/\/+$/u, '')
}

function validateSessionSecret(raw: string | undefined): string {
  const value = raw?.trim()
  if (!value || value.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(`sessionSecret 长度至少 ${MIN_SESSION_SECRET_LENGTH} 个字符`)
  }
  return value
}

function resolveTtls(config: AuthServiceConfig): {
  sessionTtlSeconds: number
  resetTtlSeconds: number
  adminSessionTtlSeconds: number
} {
  return {
    sessionTtlSeconds: seconds(
      config.sessionTtlSeconds,
      DEFAULT_SESSION_TTL_SECONDS,
      'sessionTtlSeconds',
      MAX_SESSION_TTL_SECONDS,
    ),
    resetTtlSeconds: seconds(
      config.resetTtlSeconds,
      DEFAULT_RESET_TTL_SECONDS,
      'resetTtlSeconds',
      MAX_RESET_TTL_SECONDS,
    ),
    adminSessionTtlSeconds: seconds(
      config.adminSessionTtlSeconds,
      DEFAULT_ADMIN_SESSION_TTL_SECONDS,
      'adminSessionTtlSeconds',
      MAX_ADMIN_SESSION_TTL_SECONDS,
    ),
  }
}

export async function createAuthService(config: AuthServiceConfig): Promise<AuthService> {
  const authUrl = resolveAuthRuntimeUrl(config.authUrl)
  const baseURL = validateBaseURL(config.baseURL)
  const sessionSecret = validateSessionSecret(config.sessionSecret)
  const { sessionTtlSeconds, resetTtlSeconds, adminSessionTtlSeconds } = resolveTtls(config)
  const now = config.now ?? (() => new Date())
  const cookieSecure = config.cookieSecure ?? baseURL.startsWith('https://')
  const client = await connectGeneratedClient('auth', authUrl)
  try {
    const auth = buildBetterAuth(client, {
      baseURL,
      ...(config.trustedOrigins ? { trustedOrigins: config.trustedOrigins } : {}),
      sessionSecret,
      cookieSecure,
      sessionTtlSeconds,
    })
    const context = await auth.$context
    const deps: AuthDeps = {
      client,
      auth,
      context,
      now,
      resetTtlSeconds,
      adminSessionTtlSeconds,
    }
    return {
      createUser: (input) => createUser(deps, input),
      findUserByEmail: (email) => findUserByEmail(deps, email),
      findUsersByIds: (ids) => findUsersByIds(deps, ids),
      signIn: (input) => signIn(deps, input),
      getSession: (cookieHeader) => getSession(deps, cookieHeader),
      signOut: (cookieHeader) => signOut(deps, cookieHeader),
      changePassword: (input) => changePassword(deps, input),
      requestPasswordReset: (email) => requestPasswordReset(deps, email),
      listPasswordResetRequests: () => listPasswordResetRequests(deps),
      reviewPasswordReset: (input) => reviewPasswordReset(deps, input),
      resetPassword: (input) => resetPassword(deps, input),
      requireWorkbenchAccess: (cookieHeader) => requireWorkbenchAccess(deps, cookieHeader),
      bootstrapPlatformAdmin: (input) => bootstrapPlatformAdmin(deps, input),
      grantPlatformAdmin: (input) => grantPlatformAdmin(deps, input),
      revokePlatformAdmin: (input) => revokePlatformAdmin(deps, input),
      requirePlatformAdminAccess: (cookieHeader) => requirePlatformAdminAccess(deps, cookieHeader),
      disconnect: () => client.$disconnect(),
    }
  } catch (error) {
    await client.$disconnect().catch(() => undefined)
    throw error
  }
}
