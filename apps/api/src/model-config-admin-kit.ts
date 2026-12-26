import { AuthError } from '@optisensus/database'
import { AccessError } from './access-policy.js'
import type { AccessGuard } from './access-guard.js'
import type { IdentityService } from './identity.service.js'
import { ModelConfigClient, type PlatformAdminCaller } from './model-config.client.js'
import {
  buildModelConfigAuditLog,
  denyWorkbenchModelAdmin,
  type ModelConfigAuditDetails,
} from './model-config-audit.js'
import { platformTraceId } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import type { ObservabilityRecorder } from './observability-recorder.js'
import {
  logPlatformAudit,
  platformAuditFailure,
  requestDigestFor,
  type PlatformAuditActor,
} from './platform-audit.js'
import { resolveApiConfig } from './platform-readiness.js'
import type { ModelRoute } from './model-route.js'
import type { WorkbenchAccessService } from './workbench-access.service.js'

export type PlatformAdminAuth = {
  readonly cookieHeader: string | undefined
}

export type AdminActorContext = {
  readonly actorId: string
  readonly workspaceId?: string
  readonly workbench?: string
  readonly ownerNamespace?: string
}

export function resourceTypeOf(action: string): string {
  if (action.startsWith('models.credentials')) return 'model_credential'
  if (action === 'models.profiles.list') return 'model_catalog'
  return 'model_profile'
}

function reasonOfCode(code: string): string {
  if (code === 'SESSION_REQUIRED' || code === 'UNAUTHENTICATED') return 'unauthenticated'
  if (code === 'PLATFORM_ADMIN_FORBIDDEN') return 'platform_admin_required'
  if (code === 'ADMIN_SESSION_EXPIRED') return 'admin_session_expired'
  if (code === 'PASSWORD_CHANGE_REQUIRED') return 'password_change_required'
  return 'admin_auth_failed'
}

function canDelegateToWorkbench(
  error: unknown,
  route: ModelRoute | undefined,
  cookieHeader: string | undefined,
): error is AuthError {
  if (!(error instanceof AuthError)) return false
  if (route === undefined || cookieHeader === undefined) return false
  if (error.code === 'ADMIN_SESSION_EXPIRED') return false
  return error.status >= 400 && error.status < 500
}

export class ModelConfigAdminKit {
  constructor(
    readonly guard: AccessGuard,
    readonly identity: IdentityService,
    readonly workbench: WorkbenchAccessService,
    readonly observability: ObservabilityRecorder,
  ) {}

  client(): ModelConfigClient {
    return new ModelConfigClient(
      resolveApiConfig(process.env).platform,
      this.identity.platformAdminJwtConfig(),
    )
  }

  trace(): string {
    return platformTraceId(currentTraceId())
  }

  callerOf(context: AdminActorContext): PlatformAdminCaller {
    return { actorId: context.actorId }
  }

  private auditAuthFailure(error: unknown, action: string, started: number): never {
    const failure = platformAuditFailure(error)
    const reason = reasonOfCode(failure.code)
    const actor: PlatformAuditActor =
      failure.actorId === undefined
        ? { actorType: 'anonymous' }
        : { actorType: 'session', actorId: failure.actorId }
    const durationMs = Date.now() - started
    this.guard.log('models.audit', {
      outcome: failure.outcome,
      action,
      reason,
      code: failure.code,
      ...(failure.actorId === undefined ? {} : { actorId: failure.actorId }),
      durationMs,
    })
    logPlatformAudit({
      actor,
      action,
      resourceType: 'model_catalog',
      outcome: failure.outcome,
      code: failure.code,
      reason,
      durationMs,
    })
    throw error
  }

  async requirePlatformAdmin(
    auth: PlatformAdminAuth,
    route: ModelRoute | undefined,
    action: string,
  ): Promise<AdminActorContext> {
    const started = Date.now()
    try {
      const session = await this.identity.requirePlatformAdminSession(auth.cookieHeader)
      return { actorId: session.user.id }
    } catch (error) {
      if (canDelegateToWorkbench(error, route, auth.cookieHeader)) {
        const failure = platformAuditFailure(error)
        return denyWorkbenchModelAdmin({
          guard: this.guard,
          workbench: this.workbench,
          observability: this.observability,
          cookieHeader: auth.cookieHeader!,
          route: route!,
          action,
          ...(failure.actorId === undefined ? {} : { actorId: failure.actorId }),
        })
      }
      return this.auditAuthFailure(error, action, started)
    }
  }

  requireInput<T>(value: T | undefined, context: AdminActorContext, action: string, resourceId?: string): T {
    if (value !== undefined) return value
    const actor: PlatformAuditActor = { actorType: 'platform_admin', actorId: context.actorId }
    this.guard.log('models.audit', {
      outcome: 'denied',
      action,
      reason: 'invalid_input',
      code: 'INVALID_INPUT',
      actorId: context.actorId,
      ...(resourceId === undefined ? {} : { resourceId }),
    })
    logPlatformAudit({
      actor,
      action,
      resourceType: resourceTypeOf(action),
      ...(resourceId === undefined ? {} : { resourceId }),
      outcome: 'denied',
      code: 'INVALID_INPUT',
      reason: 'invalid_input',
      durationMs: 0,
    })
    return this.guard.deny(
      action,
      'invalid_input',
      { actorId: context.actorId, ...(resourceId === undefined ? {} : { resourceId }) },
      { code: 'INVALID_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  async mutate<T>(
    context: AdminActorContext,
    action: string,
    resourceId: string | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    try {
      return await operation()
    } catch (error) {
      const failure = platformAuditFailure(error)
      const reason = error instanceof AccessError ? error.reason : failure.code.toLowerCase()
      const durationMs = Date.now() - started
      this.guard.log('models.audit', {
        outcome: failure.outcome,
        action,
        reason,
        code: failure.code,
        actorId: context.actorId,
        ...(resourceId === undefined ? {} : { resourceId }),
        durationMs,
      })
      logPlatformAudit({
        actor: { actorType: 'platform_admin', actorId: context.actorId },
        action,
        resourceType: resourceTypeOf(action),
        ...(resourceId === undefined ? {} : { resourceId }),
        outcome: failure.outcome,
        code: failure.code,
        reason,
        durationMs,
      })
      throw error
    }
  }

  success(
    context: AdminActorContext,
    action: string,
    details: ModelConfigAuditDetails,
    resourceId?: string,
  ): void {
    this.guard.log('models.audit', buildModelConfigAuditLog(context.actorId, action, details))
    const digest = details.digestInput
    logPlatformAudit({
      actor: { actorType: 'platform_admin', actorId: context.actorId },
      action,
      resourceType: resourceTypeOf(action),
      ...(resourceId === undefined ? {} : { resourceId }),
      outcome: 'ok',
      durationMs: details.durationMs,
      ...(digest === undefined ? {} : { requestDigest: requestDigestFor(digest) }),
    })
  }
}
