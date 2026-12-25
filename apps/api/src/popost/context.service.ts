import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { AccessGuard } from '../access-guard.js'
import { ObservabilityRecorder } from '../observability-recorder.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { PopostDatabaseService } from './database.service.ts'
import { PopostError, POPOST_FAILURES } from './errors.ts'
import type { PopostAuditInput, PopostHttpScope, PopostRoute } from './http-support.ts'
import type { PopostStore } from './store.ts'

type Authorized = Awaited<ReturnType<WorkbenchAccessService['authorizeProjectScope']>>

function observabilityScope(scope: PopostHttpScope) {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  return { workspaceId, ownerNamespace, workbench, projectId }
}

function denialContext(scope: PopostHttpScope, extra: Record<string, unknown> = {}) {
  return {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ...extra,
  }
}

@Injectable()
export class PopostContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(PopostDatabaseService) private readonly database: PopostDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private async authorize(route: PopostRoute, action: string, writable: boolean): Promise<Authorized> {
    const { workspaceId, workbench, projectId, cookieHeader } = route
    const approved = await this.workbench.authorizeProjectScope(
      { workspaceId, workbench, projectId, cookieHeader, action },
      writable,
    )
    if (approved.workbench !== 'ic') this.denyWorkbench(action, approved)
    return approved
  }

  private denyWorkbench(action: string, approved: Authorized): never {
    const context = {
      userId: approved.userId,
      workspaceId: approved.workspaceId,
      workbench: approved.workbench,
      projectId: approved.project.id,
    }
    return this.guard.deny(action, 'popost_workbench_forbidden', context, {
      code: 'POPOST_WORKBENCH_FORBIDDEN',
      status: 403,
      message: '场景创作仅属于 IC 工作台',
    })
  }

  private scopeOf(approved: Authorized): PopostHttpScope {
    const { userId, workspaceId, ownerNamespace, project, role, canWrite } = approved
    return { userId, workspaceId, ownerNamespace, projectId: project.id, workbench: 'ic', role, canWrite }
  }

  async run<T extends AccessResult>(
    route: PopostRoute,
    action: string,
    writable: boolean,
    operation: (scope: PopostHttpScope) => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    const scope = this.scopeOf(await this.authorize(route, action, writable))
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof PopostError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: PopostHttpScope,
    action: string,
    error: PopostError,
    started: number,
  ): Promise<never> {
    const failure = POPOST_FAILURES[error.code]
    await this.observability.record({
      scope: observabilityScope(scope),
      category: 'error',
      action,
      outcome: 'error',
      actorId: scope.userId,
      errorCode: error.code,
      durationMs: Date.now() - started,
    })
    const context = denialContext(scope, { code: error.code })
    return this.guard.deny(action, error.code.toLowerCase(), context, {
      code: error.code,
      status: failure.status,
      message: error.message || failure.message,
    })
  }

  async store(): Promise<PopostStore> {
    return this.database.store()
  }

  async audit(scope: PopostHttpScope, action: string, input: PopostAuditInput): Promise<void> {
    this.guard.log('popost.audit', {
      ...denialContext(scope),
      outcome: 'ok',
      action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      durationMs: input.durationMs,
    })
    const summary =
      input.requestDigest === undefined
        ? { resultSummary: input.resultSummary }
        : { requestDigest: input.requestDigest, resultSummary: input.resultSummary }
    await this.observability.record({
      scope: observabilityScope(scope),
      category: 'audit',
      action,
      outcome: 'ok',
      actorId: scope.userId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      ...summary,
      durationMs: input.durationMs,
    })
  }
}
