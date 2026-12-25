import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetStore } from './asset-store.js'
import { EditorDatabaseService } from './editor-database.service.js'
import type { EditorStore } from './editor-store.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { SOUND_FAILURES, SoundError } from './sound/errors.js'
import type { SoundHttpScope, SoundRoute } from './sound-http-support.js'
import { SoundDatabaseService } from './sound-database.service.js'
import type { SoundStore } from './sound-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type SoundAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class SoundContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(SoundDatabaseService) private readonly database: SoundDatabaseService,
    @Inject(EditorDatabaseService) private readonly editorDatabase: EditorDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  async run<T extends AccessResult>(
    route: SoundRoute,
    action: string,
    writable: boolean,
    operation: (scope: SoundHttpScope) => Promise<T>,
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
        'sound_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        { code: 'SOUND_WORKBENCH_FORBIDDEN', message: '动作音效与配乐仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: SoundHttpScope = {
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
      if (!(error instanceof SoundError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: SoundHttpScope,
    action: string,
    error: SoundError,
    started: number,
  ): Promise<never> {
    const failure = SOUND_FAILURES[error.code]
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

  async store(): Promise<SoundStore> {
    return this.database.store()
  }

  async editorStore(): Promise<EditorStore> {
    return this.editorDatabase.store()
  }

  async assetStore(): Promise<AssetStore> {
    return this.assets.store()
  }

  async audit(scope: SoundHttpScope, action: string, input: SoundAuditInput): Promise<void> {
    this.guard.log('sound.audit', {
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

  async event(scope: SoundHttpScope, action: string, resultSummary: Record<string, unknown>): Promise<void> {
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
