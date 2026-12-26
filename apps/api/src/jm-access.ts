import { Inject, Injectable } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { AccessGuard } from './access-guard.js'
import { IdentityConfigError } from './identity-config.js'
import { IdentityService } from './identity.service.js'
import { JmDatabaseService } from './jm-database.service.js'
import { JmRuntimeServices } from './jm-runtime-services.js'
import { JmError, JmStoreConflictError, jmFailureStatus, storeConflictAsJmError } from './jm/errors.js'
import type { JmOperationDeps, JmProjectContext, JmScopeContext } from './jm/ops-shared.js'
import { recoverTaskGenerations } from './jm/generation-reconcile.js'
import { logStructured } from './observability-log.js'
import type { JmAllowedProjects } from './jm/types.js'
import type { JmProjectScope, JmScope } from './jm-store-types.js'
import { PlatformMediaClient } from './mp-003-client.js'
import { platformTraceId } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { createServiceToken } from './service-token.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type JmLibraryRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type JmProjectRoute = JmLibraryRoute & { projectId: string }

@Injectable()
export class JmAccess {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AccessDatabaseService) private readonly access: AccessDatabaseService,
    @Inject(JmDatabaseService) private readonly database: JmDatabaseService,
    @Inject(JmRuntimeServices) private readonly runtime: JmRuntimeServices,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async deps(scopeContext: JmScopeContext): Promise<JmOperationDeps> {
    return this.buildDeps(scopeContext.scope, scopeContext.userId)
  }

  async recoveryDeps(identity: {
    workspaceId: string
    ownerNamespace: string
    workbench: 'jm'
    projectId: string
    actorId: string
  }): Promise<JmOperationDeps> {
    return this.buildDeps(
      {
        workspaceId: identity.workspaceId,
        ownerNamespace: identity.ownerNamespace,
        workbench: identity.workbench,
        projectId: identity.projectId,
      },
      identity.actorId,
    )
  }

  async recoverInFlightGenerations(): Promise<void> {
    const store = await this.database.store()
    const tasks = await store.tasksWithGenerationState()
    for (const task of tasks) {
      try {
        const deps = await this.recoveryDeps({
          workspaceId: task.workspaceId,
          ownerNamespace: task.ownerNamespace,
          workbench: task.workbench,
          projectId: task.projectId,
          actorId: task.createdByUserId,
        })
        await recoverTaskGenerations(deps, task)
      } catch (error) {
        logStructured('warn', 'jm.generation_recovery_failed', {
          taskId: task.id,
          reason: error instanceof Error ? error.message : 'unknown',
        })
      }
    }
  }

  private async buildDeps(scope: JmScope | JmProjectScope, actorId: string): Promise<JmOperationDeps> {
    const ownerNamespace = scope.ownerNamespace
    const platform = resolveApiConfig(process.env).platform
    const tokenConfig = this.identity.serviceJwtConfig()
    const traceId = platformTraceId(currentTraceId())
    const mediaScopes = tokenConfig
      ? [...new Set([...tokenConfig.scope.split(/\s+/u), 'media.execute', 'storage.read', 'storage.write'])]
          .filter((scope) => scope.length > 0)
          .join(' ')
      : ''
    const media = new PlatformMediaClient({
      baseUrl: platform.baseUrl,
      timeoutMs: platformRequestTimeoutMs(platform),
      authorization: () => {
        if (!tokenConfig) {
          throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
        }
        return createServiceToken(tokenConfig, {
          ownerNamespace,
          actorId,
          scope: mediaScopes,
        }).token
      },
    })
    const gateway = this.runtime.platformGateway()
    return {
      store: await this.database.store(),
      platform: new PlatformAssetsClient(platform, tokenConfig),
      media,
      mediaContextFor: (ctx) => ({
        clientId: tokenConfig?.clientId ?? '',
        environment: tokenConfig?.environment ?? '',
        tenantId: tokenConfig?.tenantId ?? '',
        namespace: ctx.scope.ownerNamespace,
        actorId: ctx.userId,
        traceId,
      }),
      tenantId: tokenConfig?.tenantId ?? '',
      models: gateway.externalLedgerModelApi(scope, actorId),
      speech: gateway.forSpeech(scope, actorId),
      assets: () => this.runtime.assets(),
      archiveFinal: (input) => this.runtime.archiveFinal(input),
      budget: () => this.runtime.budget(),
      traceId,
      now: () => new Date(),
    }
  }

  private async runGuarded<T>(
    action: string,
    fields: Record<string, unknown>,
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (error instanceof JmError) return this.denyJm(action, fields, error)
      if (error instanceof JmStoreConflictError) {
        return this.denyJm(action, fields, storeConflictAsJmError(error))
      }
      throw error
    }
  }

  private denyJm(action: string, fields: Record<string, unknown>, error: JmError): never {
    return this.guard.deny(
      action,
      error.reason,
      { ...fields, code: error.code },
      { code: error.code, message: error.message, status: jmFailureStatus(error.code) },
    )
  }

  async withLibraryScope<T>(
    route: JmLibraryRoute,
    action: string,
    writable: boolean,
    operation: (context: JmScopeContext, deps: JmOperationDeps) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    const fields = {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
    }
    if (authorized.workbench !== 'jm') {
      return this.guard.deny(action, 'workbench_forbidden', fields, {
        code: 'JM_WORKBENCH_FORBIDDEN',
        message: '仅即梦工作台支持素材库',
        status: 403,
      })
    }
    const context: JmScopeContext = {
      userId: authorized.userId,
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: 'jm',
      },
    }
    return this.runGuarded(action, fields, async () => operation(context, await this.deps(context)))
  }

  async withProjectScope<T>(
    route: JmProjectRoute,
    action: string,
    writable: boolean,
    operation: (context: JmProjectContext, deps: JmOperationDeps) => Promise<T>,
    options: { readonly managerOnly?: boolean } = {},
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      writable,
    )
    const fields = {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
      projectId: authorized.project.id,
    }
    if (options.managerOnly === true) {
      this.guard.requireManager(
        {
          id: `membership:${authorized.workspaceId}:${authorized.userId}`,
          workspaceId: authorized.workspaceId,
          userId: authorized.userId,
          role: authorized.role,
        },
        action,
        { ...fields, actorUserId: authorized.userId },
      )
    }
    if (authorized.workbench !== 'jm') {
      return this.guard.deny(action, 'workbench_forbidden', fields, {
        code: 'JM_WORKBENCH_FORBIDDEN',
        message: '仅即梦工作台支持素材库',
        status: 403,
      })
    }
    const context: JmProjectContext = {
      userId: authorized.userId,
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: 'jm',
        projectId: authorized.project.id,
      },
    }
    return this.runGuarded(action, fields, async () => operation(context, await this.deps(context)))
  }

  audit(
    action: string,
    context: JmScopeContext | JmProjectContext,
    extra: Record<string, unknown> = {},
  ): void {
    this.guard.log('jm.audit', {
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId: context.scope.workspaceId,
      workbench: context.scope.workbench,
      ...('projectId' in context.scope ? { projectId: context.scope.projectId } : {}),
      ...extra,
    })
  }

  async assertAllowedProjects(context: JmScopeContext, allowed: JmAllowedProjects): Promise<void> {
    if (allowed === 'all') return
    const store = await this.access.store()
    for (const projectId of allowed) {
      const project = await store.projectFor(
        context.scope.workspaceId,
        context.scope.workbench,
        context.scope.ownerNamespace,
        projectId,
      )
      if (!project) {
        throw new JmError('INVALID_JM_INPUT', '授权范围包含不存在或无权访问的项目', 'invalid_jm_input')
      }
    }
  }
}
