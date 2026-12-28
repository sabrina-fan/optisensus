export const PLATFORM_ADMIN_ROLE = 'platform_admin'

export type AuthUser = {
  id: string
  name: string
  email: string
  mustChangePassword: boolean
  role: string
}

export type AuthSession = {
  id: string
  userId: string
  createdAt: string
  expiresAt: string
}

export type AuthSessionResult = {
  user: AuthUser
  session: AuthSession
}

export type PasswordResetStatus = 'pending' | 'approved' | 'rejected' | 'consumed'

export type PasswordResetRequestView = {
  id: string
  userId: string
  email: string
  status: PasswordResetStatus
  expiresAt: string | null
  requestedAt: string
  reviewedAt: string | null
  reviewedBy: string | null
  consumedAt: string | null
}

export type AuthServiceConfig = {
  authUrl: string
  sessionSecret: string
  baseURL: string
  trustedOrigins?: string[]
  cookieSecure?: boolean
  sessionTtlSeconds?: number
  resetTtlSeconds?: number
  adminSessionTtlSeconds?: number
  now?: () => Date
}

export type PlatformAdminGrantResult = {
  previousRole: string
  user: AuthUser
  changed: boolean
}

export type AuthService = {
  createUser(input: { email: string; name?: string; password: string }): Promise<AuthUser>
  findUserByEmail(email: string): Promise<AuthUser | null>
  findUsersByIds(ids: readonly string[]): Promise<AuthUser[]>
  signIn(input: { email: string; password: string }): Promise<
    AuthSessionResult & {
      setCookie: string[]
    }
  >
  getSession(cookieHeader: string | undefined): Promise<{
    session: AuthSessionResult | null
    setCookie: string[]
  }>
  signOut(cookieHeader: string | undefined): Promise<{ setCookie: string[] }>
  changePassword(input: {
    cookieHeader: string | undefined
    currentPassword: string
    newPassword: string
  }): Promise<{ user: AuthUser; setCookie: string[] }>
  requestPasswordReset(email: string): Promise<{ requestId: string | null }>
  listPasswordResetRequests(): Promise<PasswordResetRequestView[]>
  reviewPasswordReset(input: {
    requestId: string
    decision: 'approve' | 'reject'
    reviewer: string
  }): Promise<{ request: PasswordResetRequestView; resetToken?: string }>
  resetPassword(input: { token: string; newPassword: string }): Promise<{ userId: string }>
  requireWorkbenchAccess(cookieHeader: string | undefined): Promise<AuthSessionResult>
  bootstrapPlatformAdmin(input: { email: string; name?: string; password: string }): Promise<AuthUser>
  grantPlatformAdmin(input: { email: string; actorId?: string }): Promise<PlatformAdminGrantResult>
  revokePlatformAdmin(input: { userId: string; actorId?: string }): Promise<PlatformAdminGrantResult>
  requirePlatformAdminAccess(cookieHeader: string | undefined): Promise<AuthSessionResult>
  disconnect(): Promise<void>
}
