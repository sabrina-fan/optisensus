import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { ANIMATION_FAILURES, AnimationError } from './animation/errors.js'
import type { AnimationRoute, AnimationHttpScope } from './animation-http-support.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetStore } from './asset-store.js'
import { AnimationDatabaseService } from './animation-database.service.js'
import type { AnimationStore } from './animation-store.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { TemplateDatabaseService } from './template-database.service.js'
import type { TemplateStore } from './template-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type AnimationAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class AnimationContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AnimationDatabaseService) private readonly database: AnimationDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(TemplateDatabaseService) private readonly templates: TemplateDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  async run<T extends AccessResult>(
    route: AnimationRoute,
    action: string,
    writable: boolean,
    operation: (scope: AnimationHttpScope) => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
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
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'animation_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        {
          code: 'ANIMATION_WORKBENCH_FORBIDDEN',
          message: '代码动画仅属于 CY 工作台',
          status: 403,
        },
      )
    }
    const scope: AnimationHttpScope = {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      projectId: authorized.project.id,
      workbench: 'cy',
      role: authorized.role,
      canWrite: authorized.canWrite,
    }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof AnimationError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: AnimationHttpScope,
    action: string,
    error: AnimationError,
    started: number,
  ): Promise<never> {
    const failure = ANIMATION_FAILURES[error.code]
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: scope.projectId,
      },
      category: 'error',
      action,
      outcome: 'error',
      actorId: scope.userId,
      errorCode: error.code,
      durationMs: Date.now() - started,
    })
    return this.guard.deny(
      action,
      error.code.toLowerCase(),
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        projectId: scope.projectId,
        code: error.code,
      },
      { code: error.code, status: failure.status, message: error.message || failure.message },
    )
  }

  async store(): Promise<AnimationStore> {
    return this.database.store()
  }

  async assetStore(): Promise<AssetStore> {
    return this.assets.store()
  }

  async templateStore(): Promise<TemplateStore> {
    return this.templates.store()
  }

  async audit(scope: AnimationHttpScope, action: string, input: AnimationAuditInput): Promise<void> {
    this.guard.log('animation.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      durationMs: input.durationMs,
    })
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: scope.projectId,
      },
      category: 'audit',
      action,
      outcome: 'ok',
      actorId: scope.userId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      ...(input.requestDigest === undefined ? {} : { requestDigest: input.requestDigest }),
      resultSummary: input.resultSummary,
      durationMs: input.durationMs,
    })
  }

  async event(
    scope: AnimationHttpScope,
    action: string,
    resultSummary: Record<string, unknown>,
  ): Promise<void> {
    await this.observability.record({
      scope: {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId: scope.projectId,
      },
      category: 'event',
      action,
      outcome: 'ok',
      actorId: scope.userId,
      resultSummary,
    })
  }
}
