import { AuthError } from '@optisensus/database'
import { AccessError } from './access-policy.js'
import { IdentityConfigError } from './identity-config.js'
import { requestDigestOf } from './observability-digest.js'
import { logStructured } from './observability-log.js'

type PlatformAuditActorType = 'platform_admin' | 'session' | 'bootstrap' | 'anonymous'
type PlatformAuditOutcome = 'ok' | 'denied' | 'error'

export type PlatformAuditActor = {
  readonly actorType: PlatformAuditActorType
  readonly actorId?: string
}

export type PlatformAuditEvent = {
  readonly actor: PlatformAuditActor
  readonly action: string
  readonly resourceType: string
  readonly resourceId?: string
  readonly targetUserId?: string
  readonly outcome: PlatformAuditOutcome
  readonly code?: string
  readonly reason?: string
  readonly durationMs: number
  readonly requestDigest?: string
  readonly changed?: boolean
  readonly count?: number
  readonly status?: string
  readonly previousRole?: string
  readonly role?: string
  readonly workspaceId?: string
  readonly workbench?: string
}

export type PlatformAuditFailure = {
  readonly outcome: 'denied' | 'error'
  readonly code: string
  readonly reason?: string
  readonly actorId?: string
}

export function requestDigestFor(value: unknown): string {
  return requestDigestOf(value)
}

export function platformAuditFailure(error: unknown): PlatformAuditFailure {
  if (error instanceof AuthError) {
    return {
      outcome: 'denied',
      code: error.code,
      ...(error.actorId === undefined ? {} : { actorId: error.actorId }),
    }
  }
  if (error instanceof IdentityConfigError) {
    return { outcome: 'denied', code: error.code }
  }
  if (error instanceof AccessError) {
    return { outcome: 'denied', code: error.code, reason: error.reason }
  }
  return { outcome: 'error', code: 'INTERNAL_ERROR' }
}

const OPTIONAL_AUDIT_KEYS = [
  'resourceId',
  'targetUserId',
  'code',
  'reason',
  'requestDigest',
  'changed',
  'count',
  'status',
  'previousRole',
  'role',
  'workspaceId',
  'workbench',
] as const

function auditFields(input: PlatformAuditEvent): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    actorType: input.actor.actorType,
    action: input.action,
    resourceType: input.resourceType,
    outcome: input.outcome,
    durationMs: input.durationMs,
  }
  if (input.actor.actorId !== undefined) fields.actorId = input.actor.actorId
  for (const key of OPTIONAL_AUDIT_KEYS) {
    const value = input[key]
    if (value !== undefined) fields[key] = value
  }
  return fields
}

export function logPlatformAudit(input: PlatformAuditEvent): void {
  logStructured(input.outcome === 'ok' ? 'info' : 'warn', 'platform.audit', auditFields(input))
}
