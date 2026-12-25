import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult, WorkspaceRole } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { ProjectHistoryDatabaseService } from './project-history-database.service.js'
import {
  PROJECT_HISTORY_FAILURES,
  ProjectHistoryError,
  type ProjectHistoryErrorCode,
} from './project-history/errors.js'
import type { ProjectHistoryStore } from './project-history-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type ProjectHistoryRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type ProjectHistoryHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkspaceRole
  canWrite: boolean
}

export type ProjectHistoryAuditInput = {
  action: string
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class ProjectHistoryContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ProjectHistoryDatabaseService) private readonly database: ProjectHistoryDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private observabilityScope(scope: ProjectHistoryHttpScope) {
    return {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: scope.projectId,
    }
  }

  async run<T extends AccessResult>(
    route: ProjectHistoryRoute,
    action: string,
    writable: boolean,
    operation: (scope: ProjectHistoryHttpScope) => Promise<T>,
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
        'history_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        {
          code: 'HISTORY_WORKBENCH_FORBIDDEN',
          message: '版本历史与回收仅属于 CY 工作台',
          status: 403,
        },
      )
    }
    const scope: ProjectHistoryHttpScope = {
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
      if (!(error instanceof ProjectHistoryError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: ProjectHistoryHttpScope,
    action: string,
    error: ProjectHistoryError,
    started: number,
  ): Promise<never> {
    const failure = PROJECT_HISTORY_FAILURES[error.code]
    await this.recordError(scope, action, error.code, started)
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

  private async recordError(
    scope: ProjectHistoryHttpScope,
    action: string,
    errorCode: ProjectHistoryErrorCode,
    started: number,
  ): Promise<void> {
    await this.observability.record({
      scope: this.observabilityScope(scope),
      category: 'error',
      action,
      outcome: 'error',
      actorId: scope.userId,
      errorCode,
      durationMs: Date.now() - started,
    })
  }

  async store(): Promise<ProjectHistoryStore> {
    return this.database.store()
  }

  async audit(scope: ProjectHistoryHttpScope, input: ProjectHistoryAuditInput): Promise<void> {
    this.guard.log('project_history.audit', {
      outcome: 'ok',
      action: input.action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      durationMs: input.durationMs,
    })
    await this.observability.record({
      scope: this.observabilityScope(scope),
      category: 'audit',
      action: input.action,
      outcome: 'ok',
      actorId: scope.userId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      ...(input.requestDigest === undefined ? {} : { requestDigest: input.requestDigest }),
      resultSummary: input.resultSummary,
      durationMs: input.durationMs,
    })
  }
}
