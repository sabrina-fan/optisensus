import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { timingSafeEqual } from 'node:crypto'
import { createAuthService, type AuthService, type AuthSession, type AuthUser } from '@optisensus/database'
import { IdentityConfigError, resolveIdentityConfig, type IdentityConfig } from './identity-config.js'

type RecordBody = Record<string, unknown>

export type IdentityResult = {
  status: number
  body: unknown
  headers?: Record<string, string | string[]>
}

function cookieResult(setCookie: readonly string[]): {
  headers?: Record<string, string[]>
} {
  return setCookie.length > 0 ? { headers: { 'set-cookie': [...setCookie] } } : {}
}

function recordBody(value: unknown): RecordBody {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as RecordBody) : {}
}

function stringField(body: RecordBody, names: string[]): string {
  for (const name of names) {
    const value = body[name]
    if (typeof value === 'string') return value
  }
  return ''
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function bearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined
  const match = /^Bearer\s+(.+)$/iu.exec(authorization.trim())
  return match?.[1]?.trim()
}

@Injectable()
export class IdentityService implements OnModuleDestroy {
  private readonly env: Readonly<Record<string, string | undefined>> = process.env
  private configCache: IdentityConfig | undefined
  private authPromise: Promise<AuthService> | undefined

  private log(event: string, fields: Readonly<Record<string, unknown>> = {}): void {
    console.log(JSON.stringify({ event, ...fields }))
  }

  private config(): IdentityConfig {
    if (!this.configCache) this.configCache = resolveIdentityConfig(this.env)
    return this.configCache
  }

  private requireAuthConfig(): {
    config: IdentityConfig
    databaseUrl: string
    sessionSecret: string
  } {
    const config = this.config()
    const { databaseUrl, sessionSecret } = config.auth
    if (!databaseUrl || !sessionSecret) {
      throw new IdentityConfigError('AUTH_NOT_CONFIGURED', '认证服务未配置数据库连接或会话密钥', 503)
    }
    return { config, databaseUrl, sessionSecret }
  }

  private async auth(): Promise<{ service: AuthService; config: IdentityConfig }> {
    const { config, databaseUrl, sessionSecret } = this.requireAuthConfig()
    if (!this.authPromise) {
      this.authPromise = createAuthService({
        authUrl: databaseUrl,
        sessionSecret,
        baseURL: config.auth.webBaseUrl,
        trustedOrigins: [config.auth.webBaseUrl],
        cookieSecure: config.auth.cookieSecure,
        sessionTtlSeconds: config.auth.sessionTtlSeconds,
        resetTtlSeconds: config.auth.resetTtlSeconds,
      }).catch((error: unknown) => {
        this.authPromise = undefined
        throw error
      })
    }
    return { service: await this.authPromise, config }
  }

  async createUser(body: unknown, authorization?: string, adminHeader?: string): Promise<IdentityResult> {
    this.requireAdmin(authorization, adminHeader)
    const input = recordBody(body)
    const { service } = await this.auth()
    const name = stringField(input, ['name'])
    const user = await service.createUser({
      email: stringField(input, ['email']),
      ...(name ? { name } : {}),
      password: stringField(input, ['password', 'initialPassword']),
    })
    this.log('identity.user_created', { userId: user.id, outcome: 'created' })
    return { status: 201, body: { user } }
  }

  async signUp(): Promise<IdentityResult> {
    return {
      status: 403,
      body: { code: 'SIGN_UP_DISABLED', message: '公开注册已关闭，请联系管理员分配账号' },
    }
  }

  async signIn(body: unknown): Promise<IdentityResult> {
    const input = recordBody(body)
    const { service } = await this.auth()
    const result = await service.signIn({
      email: stringField(input, ['email']),
      password: stringField(input, ['password']),
    })
    this.log('identity.signed_in', {
      userId: result.user.id,
      mustChangePassword: result.user.mustChangePassword,
      outcome: 'success',
    })
    return {
      status: 200,
      body: { user: result.user, session: result.session },
      ...cookieResult(result.setCookie),
    }
  }

  async getSession(cookieHeader: string | undefined): Promise<IdentityResult> {
    const { service } = await this.auth()
    const result = await service.getSession(cookieHeader)
    return { status: 200, body: result.session, ...cookieResult(result.setCookie) }
  }

  async signOut(cookieHeader: string | undefined): Promise<IdentityResult> {
    const { service } = await this.auth()
    const result = await service.signOut(cookieHeader)
    this.log('identity.signed_out', { outcome: 'success' })
    return { status: 200, body: { success: true }, ...cookieResult(result.setCookie) }
  }

  async changePassword(cookieHeader: string | undefined, body: unknown): Promise<IdentityResult> {
    const { service } = await this.auth()
    const input = recordBody(body)
    const result = await service.changePassword({
      cookieHeader,
      currentPassword: stringField(input, ['currentPassword']),
      newPassword: stringField(input, ['newPassword']),
    })
    this.log('identity.password_changed', { userId: result.user.id, outcome: 'success' })
    return {
      status: 200,
      body: { status: 'password_changed', requireSignIn: true },
      ...cookieResult(result.setCookie),
    }
  }

  async requestPasswordReset(body: unknown): Promise<IdentityResult> {
    const input = recordBody(body)
    const { service } = await this.auth()
    const result = await service.requestPasswordReset(stringField(input, ['email']))
    this.log('identity.password_reset_requested', {
      requestId: result.requestId ?? undefined,
      outcome: result.requestId ? 'created' : 'accepted',
    })
    return { status: 202, body: { status: 'accepted' } }
  }

  async resetPassword(body: unknown): Promise<IdentityResult> {
    const input = recordBody(body)
    const { service } = await this.auth()
    const result = await service.resetPassword({
      token: stringField(input, ['token']),
      newPassword: stringField(input, ['newPassword']),
    })
    this.log('identity.password_reset', { userId: result.userId, outcome: 'success' })
    return { status: 200, body: { status: 'reset', requireSignIn: true } }
  }

  async listResetRequests(authorization?: string, adminHeader?: string): Promise<IdentityResult> {
    this.requireAdmin(authorization, adminHeader)
    const { service } = await this.auth()
    const requests = await service.listPasswordResetRequests()
    this.log('identity.password_reset_listed', { count: requests.length })
    return { status: 200, body: { requests } }
  }

  async reviewReset(
    requestId: string,
    decision: 'approve' | 'reject',
    authorization?: string,
    adminHeader?: string,
  ): Promise<IdentityResult> {
    this.requireAdmin(authorization, adminHeader)
    const { service, config } = await this.auth()
    const result = await service.reviewPasswordReset({
      requestId,
      decision,
      reviewer: 'admin',
    })
    this.log('identity.password_reset_reviewed', {
      requestId: result.request.id,
      status: result.request.status,
      outcome: decision,
    })
    if (decision === 'approve' && result.resetToken) {
      const resetLink = `${config.auth.webBaseUrl}/reset-password?token=${encodeURIComponent(result.resetToken)}`
      return { status: 200, body: { request: result.request, resetLink } }
    }
    return { status: 200, body: { request: result.request } }
  }

  async workbench(cookieHeader: string | undefined): Promise<IdentityResult> {
    const session = await this.requireWorkbenchSession(cookieHeader)
    return {
      status: 200,
      body: {
        status: 'ok',
        user: session.user,
        entry: { id: 'identity-test-entry', protected: true },
      },
    }
  }

  requireAdmin(authorization?: string, adminHeader?: string): void {
    const expected = this.config().auth.adminToken
    if (!expected) {
      throw new IdentityConfigError('ADMIN_NOT_CONFIGURED', '管理员接口未配置凭据', 503)
    }
    const presented = bearerToken(authorization) ?? adminHeader?.trim()
    if (!presented || !safeEqual(presented, expected)) {
      throw new IdentityConfigError('ADMIN_UNAUTHORIZED', '管理员凭据无效', 401)
    }
  }

  async requireWorkbenchSession(
    cookieHeader: string | undefined,
  ): Promise<{ user: AuthUser; session: AuthSession }> {
    const { service } = await this.auth()
    return service.requireWorkbenchAccess(cookieHeader)
  }

  async findUserByEmail(email: string): Promise<AuthUser | null> {
    const { service } = await this.auth()
    return service.findUserByEmail(email)
  }

  async findUsersByIds(ids: readonly string[]): Promise<AuthUser[]> {
    const { service } = await this.auth()
    return service.findUsersByIds(ids)
  }

  accessDatabaseUrls(): {
    identityUrl: string | undefined
    projectUrl: string | undefined
    assetsUrl: string | undefined
    templatesUrl: string | undefined
    canvasUrl: string | undefined
    booksUrl: string | undefined
    importsUrl: string | undefined
    deliveryUrl: string | undefined
    libraryUrl: string | undefined
    galleryUrl: string | undefined
    observabilityUrl: string | undefined
    jmUrl: string | undefined
    workflowsUrl: string | undefined
  } {
    const access = this.config().access
    return {
      identityUrl: access.identityDatabaseUrl,
      projectUrl: access.projectDatabaseUrl,
      assetsUrl: access.assetsDatabaseUrl,
      templatesUrl: access.templatesDatabaseUrl,
      canvasUrl: access.canvasDatabaseUrl,
      booksUrl: access.booksDatabaseUrl,
      importsUrl: access.importsDatabaseUrl,
      deliveryUrl: access.deliveryDatabaseUrl,
      libraryUrl: access.libraryDatabaseUrl,
      galleryUrl: access.galleryDatabaseUrl,
      observabilityUrl: access.observabilityDatabaseUrl,
      jmUrl: access.jmDatabaseUrl,
      workflowsUrl: access.workflowsDatabaseUrl,
    }
  }

  hasAdminCredential(authorization?: string, adminHeader?: string): boolean {
    return (authorization?.trim().length ?? 0) > 0 || (adminHeader?.trim().length ?? 0) > 0
  }

  serviceJwtConfig() {
    return this.config().serviceJwt
  }

  platformAdminJwtConfig() {
    return this.config().platformAdminJwt
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.authPromise
    this.authPromise = undefined
    if (!pending) return
    try {
      const service = await pending
      await service.disconnect()
    } catch {
      // 初始化失败时数据库连接尚未建立。
    }
  }
}
