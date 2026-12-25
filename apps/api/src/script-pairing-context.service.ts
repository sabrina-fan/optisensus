import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetStore } from './asset-store.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { ScriptPairingDatabaseService } from './script-pairing-database.service.js'
import { ScriptPairingPlatformService } from './script-pairing-platform.service.js'
import type { ScriptPairingStore } from './script-pairing-store.js'
import { SCRIPT_PAIRING_FAILURES, ScriptPairingError } from './script-pairing/errors.js'
import type { ScriptPairingHttpScope, ScriptPairingRoute } from './script-pairing-http-support.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type ScriptPairingAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class ScriptPairingContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ScriptPairingDatabaseService) private readonly database: ScriptPairingDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(ScriptPairingPlatformService) private readonly platform: ScriptPairingPlatformService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  async run<T extends AccessResult>(
    route: ScriptPairingRoute,
    action: string,
    writable: boolean,
    operation: (scope: ScriptPairingHttpScope) => Promise<T>,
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
        'script_pairing_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        {
          code: 'SCRIPT_PAIRING_WORKBENCH_FORBIDDEN',
          message: '原片配稿仅属于 CY 工作台',
          status: 403,
        },
      )
    }
    const scope: ScriptPairingHttpScope = {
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
      if (!(error instanceof ScriptPairingError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: ScriptPairingHttpScope,
    action: string,
    error: ScriptPairingError,
    started: number,
  ): Promise<never> {
    const failure = SCRIPT_PAIRING_FAILURES[error.code]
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

  async store(): Promise<ScriptPairingStore> {
    return this.database.store()
  }

  async assetStore(): Promise<AssetStore> {
    return this.assets.store()
  }

  platformService(): ScriptPairingPlatformService {
    return this.platform
  }

  async audit(scope: ScriptPairingHttpScope, action: string, input: ScriptPairingAuditInput): Promise<void> {
    this.guard.log('script_pairing.audit', {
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
    scope: ScriptPairingHttpScope,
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
