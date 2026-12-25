import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { AccessGuard } from '../access-guard.js'
import { ObservabilityRecorder } from '../observability-recorder.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { ScriptVideoError, SCRIPT_VIDEO_FAILURES } from './errors.ts'
import type { ScriptVideoAuditInput, ScriptVideoHttpScope, ScriptVideoRoute } from './http-support.ts'
import type { ScriptVideoStore } from './store.ts'
import { ScriptVideoDatabaseService } from './database.service.ts'

type Authorized = Awaited<ReturnType<WorkbenchAccessService['authorizeProjectScope']>>

function observabilityScope(scope: ScriptVideoHttpScope) {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  return { workspaceId, ownerNamespace, workbench, projectId }
}

function denialContext(scope: ScriptVideoHttpScope, extra: Record<string, unknown> = {}) {
  return {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ...extra,
  }
}

@Injectable()
export class ScriptVideoContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ScriptVideoDatabaseService) private readonly database: ScriptVideoDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private async authorize(route: ScriptVideoRoute, action: string, writable: boolean): Promise<Authorized> {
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
    return this.guard.deny(action, 'script_video_workbench_forbidden', context, {
      code: 'SCRIPT_VIDEO_WORKBENCH_FORBIDDEN',
      status: 403,
      message: '脚本视频仅属于 IC 工作台',
    })
  }

  private scopeOf(approved: Authorized): ScriptVideoHttpScope {
    const { userId, workspaceId, ownerNamespace, project, role, canWrite } = approved
    return { userId, workspaceId, ownerNamespace, projectId: project.id, workbench: 'ic', role, canWrite }
  }

  async run<T extends AccessResult>(
    route: ScriptVideoRoute,
    action: string,
    writable: boolean,
    operation: (scope: ScriptVideoHttpScope) => Promise<T>,
  ): Promise<T> {
    const started = Date.now()
    const scope = this.scopeOf(await this.authorize(route, action, writable))
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof ScriptVideoError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: ScriptVideoHttpScope,
    action: string,
    error: ScriptVideoError,
    started: number,
  ): Promise<never> {
    const failure = SCRIPT_VIDEO_FAILURES[error.code]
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

  async store(): Promise<ScriptVideoStore> {
    return this.database.store()
  }

  async audit(scope: ScriptVideoHttpScope, action: string, input: ScriptVideoAuditInput): Promise<void> {
    this.guard.log('script_video.audit', {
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
