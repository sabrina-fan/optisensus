import { timingSafeEqual } from 'node:crypto'
import type { AuthService } from '@optisensus/database'
import { IdentityConfigError, type IdentityConfig } from './identity-config.js'
import {
  logPlatformAudit,
  platformAuditFailure,
  requestDigestFor,
  type PlatformAuditActor,
} from './platform-audit.js'

export type IdentityResult = {
  status: number
  body: unknown
  headers?: Record<string, string | string[]>
}

export type FailureAuditInput = {
  action: string
  resourceType: string
  started: number
  error: unknown
  actor: PlatformAuditActor
  resourceId?: string
  targetUserId?: string
  requestDigest?: string
}

export type PlatformAdminDeps = {
  config(): IdentityConfig
  auth(): Promise<{ service: AuthService; config: IdentityConfig }>
  log(event: string, fields?: Readonly<Record<string, unknown>>): void
}

export const ANONYMOUS_ACTOR: PlatformAuditActor = { actorType: 'anonymous' }
const BOOTSTRAP_ACTOR: PlatformAuditActor = { actorType: 'bootstrap' }

export function auditIdentityAuthFailure(input: FailureAuditInput): void {
  const failure = platformAuditFailure(input.error)
  const actor =
    input.actor.actorId !== undefined
      ? input.actor
      : failure.actorId !== undefined
        ? { actorType: 'session' as const, actorId: failure.actorId }
        : input.actor
  logPlatformAudit({
    actor,
    action: input.action,
    resourceType: input.resourceType,
    ...(input.resourceId === undefined ? {} : { resourceId: input.resourceId }),
    ...(input.targetUserId === undefined ? {} : { targetUserId: input.targetUserId }),
    outcome: failure.outcome,
    code: failure.code,
    ...(failure.reason === undefined ? {} : { reason: failure.reason }),
    ...(input.requestDigest === undefined ? {} : { requestDigest: input.requestDigest }),
    durationMs: Date.now() - input.started,
  })
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

type Fields = Record<string, unknown>

function recordBody(value: unknown): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {}
}

function stringField(body: Fields, names: string[]): string {
  for (const name of names) {
    const value = body[name]
    if (typeof value === 'string') return value
  }
  return ''
}

export async function runBootstrapPlatformAdmin(
  deps: PlatformAdminDeps,
  body: unknown,
  bootstrapHeader: string | undefined,
): Promise<IdentityResult> {
  const action = 'admin.platform_admin.bootstrap'
  const started = Date.now()
  const input = recordBody(body)
  const requestDigest = requestDigestFor({
    email: stringField(input, ['email']),
    name: stringField(input, ['name']),
  })
  try {
    const bootstrap = deps.config().auth.adminBootstrap
    if (!bootstrap.enabled || !bootstrap.token) {
      throw new IdentityConfigError('ADMIN_BOOTSTRAP_DISABLED', '平台管理员初始化未开启', 403)
    }
    const presented = bootstrapHeader?.trim() ?? ''
    if (presented.length === 0 || !safeEqual(presented, bootstrap.token)) {
      throw new IdentityConfigError('ADMIN_BOOTSTRAP_UNAUTHORIZED', '初始化凭据无效', 401)
    }
    const { service } = await deps.auth()
    const name = stringField(input, ['name'])
    const user = await service.bootstrapPlatformAdmin({
      email: stringField(input, ['email']),
      ...(name ? { name } : {}),
      password: stringField(input, ['password', 'initialPassword']),
    })
    logPlatformAudit({
      actor: BOOTSTRAP_ACTOR,
      action,
      resourceType: 'user',
      resourceId: user.id,
      targetUserId: user.id,
      outcome: 'ok',
      role: user.role,
      changed: true,
      requestDigest,
      durationMs: Date.now() - started,
    })
    deps.log('identity.platform_admin_bootstrapped', { userId: user.id, outcome: 'created' })
    return { status: 201, body: { user } }
  } catch (error) {
    auditIdentityAuthFailure({
      action,
      resourceType: 'user',
      started,
      error,
      actor: BOOTSTRAP_ACTOR,
      requestDigest,
    })
    throw error
  }
}

export async function runGrantPlatformAdmin(
  deps: PlatformAdminDeps,
  body: unknown,
  requireAdmin: (cookieHeader: string | undefined) => Promise<{ user: { id: string } }>,
  cookieHeader: string | undefined,
): Promise<IdentityResult> {
  const action = 'admin.platform_admin.grant'
  const started = Date.now()
  let actor: PlatformAuditActor = ANONYMOUS_ACTOR
  const input = recordBody(body)
  const requestDigest = requestDigestFor({ email: stringField(input, ['email']) })
  try {
    const session = await requireAdmin(cookieHeader)
    actor = { actorType: 'platform_admin', actorId: session.user.id }
    const { service } = await deps.auth()
    const result = await service.grantPlatformAdmin({
      actorId: session.user.id,
      email: stringField(input, ['email']),
    })
    logPlatformAudit({
      actor,
      action,
      resourceType: 'user',
      resourceId: result.user.id,
      targetUserId: result.user.id,
      outcome: 'ok',
      previousRole: result.previousRole,
      role: result.user.role,
      changed: result.changed,
      requestDigest,
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { user: result.user, changed: result.changed } }
  } catch (error) {
    auditIdentityAuthFailure({ action, resourceType: 'user', started, error, actor, requestDigest })
    throw error
  }
}

export async function runRevokePlatformAdmin(
  deps: PlatformAdminDeps,
  userId: string,
  requireAdmin: (cookieHeader: string | undefined) => Promise<{ user: { id: string } }>,
  cookieHeader: string | undefined,
): Promise<IdentityResult> {
  const action = 'admin.platform_admin.revoke'
  const started = Date.now()
  let actor: PlatformAuditActor = ANONYMOUS_ACTOR
  try {
    const session = await requireAdmin(cookieHeader)
    actor = { actorType: 'platform_admin', actorId: session.user.id }
    const { service } = await deps.auth()
    const result = await service.revokePlatformAdmin({ userId, actorId: session.user.id })
    logPlatformAudit({
      actor,
      action,
      resourceType: 'user',
      resourceId: result.user.id,
      targetUserId: result.user.id,
      outcome: 'ok',
      previousRole: result.previousRole,
      role: result.user.role,
      changed: result.changed,
      durationMs: Date.now() - started,
    })
    return { status: 200, body: { user: result.user, changed: result.changed } }
  } catch (error) {
    auditIdentityAuthFailure({
      action,
      resourceType: 'user',
      started,
      error,
      actor,
      ...(userId.trim().length > 0 ? { resourceId: userId.trim(), targetUserId: userId.trim() } : {}),
    })
    throw error
  }
}
