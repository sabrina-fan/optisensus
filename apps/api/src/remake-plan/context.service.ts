import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from '../access-guard.js'
import { AccessError, type AccessResult } from '../access-policy.js'
import { ObservabilityRecorder } from '../observability-recorder.js'
import { PopostError, POPOST_FAILURES } from '../popost/errors.ts'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { RemakePlanError, REMAKE_PLAN_FAILURES } from './errors.ts'
import type { RemakePlanHttpScope, RemakeRoute } from './types.ts'

type Authorized = Awaited<ReturnType<WorkbenchAccessService['authorizeProjectScope']>>

@Injectable()
export class RemakePlanContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private scopeOf(approved: Authorized): RemakePlanHttpScope {
    return {
      userId: approved.userId,
      workspaceId: approved.workspaceId,
      ownerNamespace: approved.ownerNamespace,
      projectId: approved.project.id,
      workbench: 'ic',
      role: approved.role,
      canWrite: approved.canWrite,
    }
  }

  private async authorize(
    route: RemakeRoute,
    action: string,
    writable: boolean,
  ): Promise<RemakePlanHttpScope> {
    const approved = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action,
      },
      writable,
    )
    if (approved.workbench !== 'ic') {
      return this.guard.deny(
        action,
        'remake_workbench_forbidden',
        {
          userId: approved.userId,
          workspaceId: approved.workspaceId,
          workbench: approved.workbench,
          projectId: approved.project.id,
        },
        {
          code: 'REMAKE_WORKBENCH_FORBIDDEN',
          status: 403,
          message: '视频复刻仅属于无限画布工作台',
        },
      )
    }
    return this.scopeOf(approved)
  }

  async run<T extends AccessResult>(
    route: RemakeRoute,
    action: string,
    writable: boolean,
    operation: (scope: RemakePlanHttpScope) => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    const scope = await this.authorize(route, action, writable)
    try {
      return await operation(scope)
    } catch (error) {
      if (error instanceof AccessError) throw error
      if (error instanceof PopostError) {
        const failure = POPOST_FAILURES[error.code]
        return this.fail({
          scope,
          action,
          code: error.code,
          status: failure.status,
          message: error.message || failure.message,
          started,
        })
      }
      if (error instanceof RemakePlanError) {
        const failure = REMAKE_PLAN_FAILURES[error.code]
        return this.fail({
          scope,
          action,
          code: error.code,
          status: failure.status,
          message: error.message || failure.message,
          started,
        })
      }
      throw error
    }
  }

  private async fail(input: {
    scope: RemakePlanHttpScope
    action: string
    code: string
    status: number
    message: string
    started: number
  }): Promise<never> {
    const { scope, action, code, status, message, started } = input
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
      errorCode: code,
      durationMs: Date.now() - started,
    })
    return this.guard.deny(
      action,
      code.toLowerCase(),
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        projectId: scope.projectId,
        code,
      },
      { code, status, message },
    )
  }
}
