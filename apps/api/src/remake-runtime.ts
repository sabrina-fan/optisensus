import type { AccessResult } from './access-policy.js'
import { isIdentifier } from './access-policy.js'
import type { AssetContext } from './asset-kernel.js'
import { AssetKernel } from './asset-kernel.js'
import { IdentityService } from './identity.service.js'
import { IdentityConfigError } from './identity-config.js'
import type { ProbeRequestV3, ProbeResultV3 } from './mp-003-contract.js'
import { PlatformMediaClient } from './mp-003-client.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import { validateRemakeProbe } from './remake-domain.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import type { RemakeReferenceRecord, RemakeStore } from './remake-store.js'
import { createServiceToken } from './service-token.js'
import { TaskService, type TaskRoute } from './task.service.js'
import { isRecord, scopeOf, taskSnapshotOf, type TaskSnapshot } from './remake-views.js'

export type RemakeRoute = TaskRoute

type RemakeFailureSpec = {
  readonly code: string
  readonly message: string
  readonly status: number
  readonly reason: string
}

export type RemakeDeps = {
  readonly identity: IdentityService
  readonly database: RemakeDatabaseService
  readonly tasks: TaskService
  readonly kernel: AssetKernel
}

export type RemakeRuntime = RemakeDeps & {
  contextOf(route: RemakeRoute, action: string, writable: boolean): Promise<AssetContext>
  fail(
    action: string,
    context: AssetContext,
    fields: Readonly<Record<string, unknown>>,
    failure: RemakeFailureSpec,
  ): never
  audit(action: string, context: AssetContext, fields: Readonly<Record<string, unknown>>): void
  mediaClient(caller: { ownerNamespace: string; actorId: string }): PlatformMediaClient
  platformContext(context: AssetContext, traceId: string): ProbeRequestV3['context']
  requireReference(
    store: RemakeStore,
    context: AssetContext,
    referenceId: string,
    action: string,
  ): Promise<RemakeReferenceRecord>
  lockedProbe(action: string, context: AssetContext, reference: RemakeReferenceRecord): ProbeResultV3
  taskIdOf(response: AccessResult, action: string, context: AssetContext): string
  taskSnapshot(
    response: AccessResult,
    expectedStatus: number,
    action: string,
    context: AssetContext,
  ): TaskSnapshot
}

async function contextOf(
  deps: RemakeDeps,
  route: RemakeRoute,
  action: string,
  writable: boolean,
): Promise<AssetContext> {
  const context = await deps.kernel.requireProject(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
    },
    action,
  )
  if (context.entitlement.workbench !== 'ic') {
    deps.kernel.guard.deny(
      action,
      'remake_workbench_forbidden',
      deps.kernel.logFields(context, context.project.id),
      {
        code: 'REMAKE_WORKBENCH_FORBIDDEN',
        message: '视频复刻仅属于无限画布工作台',
        status: 403,
      },
    )
  }
  if (writable) deps.kernel.requireWrite(context, action)
  return context
}

function fail(
  deps: RemakeDeps,
  action: string,
  context: AssetContext,
  fields: Readonly<Record<string, unknown>>,
  failure: RemakeFailureSpec,
): never {
  return deps.kernel.guard.deny(
    action,
    failure.reason,
    { ...deps.kernel.logFields(context, context.project.id), ...fields },
    { code: failure.code, message: failure.message, status: failure.status },
  )
}

function audit(
  deps: RemakeDeps,
  action: string,
  context: AssetContext,
  fields: Readonly<Record<string, unknown>>,
): void {
  deps.kernel.guard.log('remake.audit', {
    outcome: 'ok',
    action,
    ...deps.kernel.logFields(context, context.project.id),
    ...fields,
  })
}

function mediaClient(
  deps: RemakeDeps,
  caller: { ownerNamespace: string; actorId: string },
): PlatformMediaClient {
  const config = deps.identity.serviceJwtConfig()
  if (!config) {
    throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
  }
  const platform = resolveApiConfig(process.env).platform
  const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute'])].filter(
    (scope) => scope.length > 0,
  )
  return new PlatformMediaClient({
    baseUrl: platform.baseUrl,
    timeoutMs: platformRequestTimeoutMs(platform),
    authorization: () =>
      createServiceToken(config, {
        ownerNamespace: caller.ownerNamespace,
        actorId: caller.actorId,
        scope: scopes.join(' '),
      }).token,
  })
}

function platformContext(
  deps: RemakeDeps,
  context: AssetContext,
  traceId: string,
): ProbeRequestV3['context'] {
  const config = deps.identity.serviceJwtConfig()
  if (!config) {
    throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
  }
  return {
    clientId: config.clientId,
    environment: config.environment ?? '',
    tenantId: config.tenantId,
    namespace: context.entitlement.ownerNamespace,
    actorId: context.userId,
    traceId,
  }
}

async function requireReference(
  deps: RemakeDeps,
  store: RemakeStore,
  context: AssetContext,
  referenceId: string,
  action: string,
): Promise<RemakeReferenceRecord> {
  const reference = isIdentifier(referenceId)
    ? await store.findReference(scopeOf(context), referenceId)
    : null
  if (!reference) {
    fail(
      deps,
      action,
      context,
      { referenceId },
      {
        code: 'REMAKE_REFERENCE_NOT_FOUND',
        message: '参考片不存在或无权访问',
        status: 404,
        reason: 'reference_not_found',
      },
    )
  }
  return reference
}

function lockedProbe(
  deps: RemakeDeps,
  action: string,
  context: AssetContext,
  reference: RemakeReferenceRecord,
): ProbeResultV3 {
  const checked = validateRemakeProbe(reference.probe, {
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
  })
  if (!checked.ok) {
    fail(
      deps,
      action,
      context,
      { referenceId: reference.id },
      {
        code: checked.code,
        message:
          checked.code === 'REMAKE_SOURCE_INDETERMINATE'
            ? '参考片结束位置未确认，无法锁定显示帧'
            : '参考片探测结果异常，未生成依据',
        status: checked.status,
        reason: checked.reason,
      },
    )
  }
  return checked.probe
}

function taskIdOf(deps: RemakeDeps, response: AccessResult, action: string, context: AssetContext): string {
  const body = response.body
  if (!isRecord(body) || !isRecord(body.task) || typeof body.task.id !== 'string') {
    fail(
      deps,
      action,
      context,
      {},
      {
        code: 'REMAKE_TASK_FAILED',
        message: '取帧任务响应异常',
        status: 502,
        reason: 'task_response_invalid',
      },
    )
  }
  return body.task.id
}

function taskSnapshot(
  deps: RemakeDeps,
  response: AccessResult,
  expectedStatus: number,
  action: string,
  context: AssetContext,
): TaskSnapshot {
  try {
    return taskSnapshotOf(response, expectedStatus)
  } catch {
    fail(
      deps,
      action,
      context,
      {},
      {
        code: 'REMAKE_TASK_FAILED',
        message: '取帧任务响应异常',
        status: 502,
        reason: 'task_response_invalid',
      },
    )
  }
}

export function createRemakeRuntime(deps: RemakeDeps): RemakeRuntime {
  return {
    identity: deps.identity,
    database: deps.database,
    tasks: deps.tasks,
    kernel: deps.kernel,
    contextOf: (route, action, writable) => contextOf(deps, route, action, writable),
    fail: (action, context, fields, failure) => fail(deps, action, context, fields, failure),
    audit: (action, context, fields) => audit(deps, action, context, fields),
    mediaClient: (caller) => mediaClient(deps, caller),
    platformContext: (context, traceId) => platformContext(deps, context, traceId),
    requireReference: (store, context, referenceId, action) =>
      requireReference(deps, store, context, referenceId, action),
    lockedProbe: (action, context, reference) => lockedProbe(deps, action, context, reference),
    taskIdOf: (response, action, context) => taskIdOf(deps, response, action, context),
    taskSnapshot: (response, expectedStatus, action, context) =>
      taskSnapshot(deps, response, expectedStatus, action, context),
  }
}
