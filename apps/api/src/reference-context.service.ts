import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetStore } from './asset-store.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { ReferenceDatabaseService } from './reference-database.service.js'
import type { ReferenceHttpScope, ReferenceRoute } from './reference-http-support.js'
import { REFERENCE_FAILURES, ReferenceError } from './reference-proposals/errors.js'
import type { ReferenceAudit } from './reference-proposals/types.js'
import type { ReferenceStore } from './reference-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Injectable()
export class ReferenceContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ReferenceDatabaseService) private readonly database: ReferenceDatabaseService,
    @Inject(EditApprovalDatabaseService) private readonly approvals: EditApprovalDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  async run<T extends AccessResult>(
    route: ReferenceRoute,
    action: string,
    writable: boolean,
    operation: (scope: ReferenceHttpScope) => Promise<T>,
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
        'reference_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        { code: 'CY_REFERENCE_WORKBENCH_FORBIDDEN', message: '参考片研究仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ReferenceHttpScope = {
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
      if (!(error instanceof ReferenceError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: ReferenceHttpScope,
    action: string,
    error: ReferenceError,
    started: number,
  ): Promise<never> {
    const failure = REFERENCE_FAILURES[error.code]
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

  async store(): Promise<ReferenceStore> {
    return this.database.store()
  }

  approvalStore() {
    return this.approvals.store()
  }

  async assetStore(): Promise<AssetStore> {
    return this.assets.store()
  }

  async audit(scope: ReferenceHttpScope, action: string, input: ReferenceAudit): Promise<void> {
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
}
