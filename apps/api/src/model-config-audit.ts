import { accessFail } from './access-policy.js'
import type { AccessGuard } from './access-guard.js'
import type { ModelRoute } from './model-route.js'
import type { ModelCredentialView, ModelProfileAdminView } from './mp-005-admin-views.js'
import { requestDigestOf } from './observability-digest.js'
import type { ObservabilityRecorder } from './observability-recorder.js'
import { logPlatformAudit, platformAuditFailure } from './platform-audit.js'
import type { WorkbenchAccessService } from './workbench-access.service.js'

export type ModelConfigAuditDetails = {
  profileKey?: string
  purpose?: string
  modelId?: string
  version?: number | null
  sourceVersion?: number | null
  changeSummary?: string | null
  digestInput?: unknown
  resultSummary: Record<string, unknown>
  durationMs: number
}

const OPTIONAL_FIELDS = [
  'profileKey',
  'purpose',
  'modelId',
  'version',
  'sourceVersion',
  'changeSummary',
] as const

export function buildModelConfigAuditLog(
  actorId: string,
  action: string,
  details: ModelConfigAuditDetails,
): Record<string, unknown> {
  const log: Record<string, unknown> = {
    outcome: 'ok',
    action,
    actorId,
    durationMs: details.durationMs,
    ...details.resultSummary,
  }
  for (const field of OPTIONAL_FIELDS) {
    const value = details[field]
    if (value !== undefined && value !== null) log[field] = value
  }
  if (details.digestInput !== undefined) log.requestDigest = requestDigestOf(details.digestInput)
  return log
}

export function profileAuditSummary(profile: ModelProfileAdminView): Record<string, unknown> {
  return {
    name: profile.displayName,
    version: profile.publishedVersion,
    authorizationState: profile.authorization.state,
  }
}

export function credentialAuditSummary(credential: ModelCredentialView): Record<string, unknown> {
  return {
    alias: credential.alias,
    provider: credential.provider,
    mode: credential.mode,
    status: credential.status,
    fingerprint: credential.fingerprint,
  }
}

type DenyInput = {
  guard: AccessGuard
  workbench: WorkbenchAccessService
  observability: ObservabilityRecorder
  cookieHeader: string | undefined
  route: ModelRoute | undefined
  action: string
  actorId?: string
}

type Scope = Awaited<ReturnType<WorkbenchAccessService['authorizeScope']>>

function denyUnauthenticated(input: DenyInput): never {
  input.guard.log('models.audit', {
    outcome: 'denied',
    action: input.action,
    reason: 'unauthenticated',
    code: 'UNAUTHENTICATED',
  })
  logPlatformAudit({
    actor: { actorType: 'anonymous' },
    action: input.action,
    resourceType: 'model_catalog',
    outcome: 'denied',
    code: 'UNAUTHENTICATED',
    reason: 'unauthenticated',
    durationMs: 0,
  })
  accessFail('UNAUTHENTICATED', '请使用独立平台管理员身份访问共享模型目录', 401, 'unauthenticated')
}

function auditScopeFailure(input: DenyInput, route: ModelRoute, error: unknown): void {
  const failure = platformAuditFailure(error)
  const actorId = failure.actorId ?? input.actorId
  logPlatformAudit({
    actor: actorId === undefined ? { actorType: 'anonymous' } : { actorType: 'session', actorId },
    action: input.action,
    resourceType: 'model_catalog',
    outcome: failure.outcome,
    code: failure.code,
    ...(failure.reason === undefined ? {} : { reason: failure.reason }),
    workspaceId: route.workspaceId,
    workbench: route.workbench,
    durationMs: 0,
  })
}

async function denyScoped(input: DenyInput, scope: Scope): Promise<never> {
  const fields = {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
  }
  input.guard.log('models.audit', {
    outcome: 'denied',
    action: input.action,
    reason: 'platform_admin_required',
    actorId: scope.userId,
    ...fields,
  })
  input.guard.log('access.decision', {
    outcome: 'denied',
    action: input.action,
    reason: 'platform_admin_required',
    code: 'PLATFORM_ADMIN_FORBIDDEN',
    actorId: scope.userId,
    ...fields,
  })
  logPlatformAudit({
    actor: { actorType: 'session', actorId: scope.userId },
    action: input.action,
    resourceType: 'model_catalog',
    outcome: 'denied',
    code: 'PLATFORM_ADMIN_FORBIDDEN',
    reason: 'platform_admin_required',
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    durationMs: 0,
  })
  await input.observability.record({
    scope: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    },
    category: 'error',
    action: input.action,
    outcome: 'error',
    actorId: scope.userId,
    resourceType: 'model_catalog',
    resourceId: null,
    errorCode: 'PLATFORM_ADMIN_FORBIDDEN',
    durationMs: 0,
  })
  accessFail('PLATFORM_ADMIN_FORBIDDEN', '共享模型目录仅限平台管理员管理', 403, 'platform_admin_required')
}

export async function denyWorkbenchModelAdmin(input: DenyInput): Promise<never> {
  const { route, cookieHeader } = input
  if (route === undefined || !cookieHeader) denyUnauthenticated(input)
  let scope: Scope
  try {
    scope = await input.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      cookieHeader,
      input.action,
    )
  } catch (error) {
    auditScopeFailure(input, route, error)
    throw error
  }
  return denyScoped(input, scope)
}
