import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import type { AccessResult } from './access-policy.js'
import type { EditApprovalHttpScope, EditApprovalRoute } from './edit-approval-http-support.js'
import { EditRevisionDatabaseService } from './edit-revision-database.service.js'
import type { EditRevisionStore } from './edit-revision-store.js'
import {
  EDIT_REVISION_FAILURES,
  EditRevisionError,
  type EditRevisionErrorCode,
} from './edit-revision/errors.js'
import { ModelSelectionService } from './model-selection.service.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type RevisionAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class EditRevisionContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(EditRevisionDatabaseService) private readonly database: EditRevisionDatabaseService,
    @Inject(ModelSelectionService) private readonly selections: ModelSelectionService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  patchSelection(scope: EditApprovalHttpScope) {
    return this.selections.selectedFor(scope, 'recipe.patch')
  }

  private obsScope(scope: EditApprovalHttpScope) {
    return {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: scope.projectId,
    }
  }

  async run<T extends AccessResult>(
    route: EditApprovalRoute,
    action: string,
    writable: boolean,
    operation: (scope: EditApprovalHttpScope) => Promise<T>,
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
        'edit_revision_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        {
          code: 'EDIT_REVISION_WORKBENCH_FORBIDDEN',
          message: '取帧批注与改片仅属于 CY 工作台',
          status: 403,
        },
      )
    }
    const scope: EditApprovalHttpScope = {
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
      if (!(error instanceof EditRevisionError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  private async fail(
    scope: EditApprovalHttpScope,
    action: string,
    error: EditRevisionError,
    started: number,
  ): Promise<never> {
    const failure = EDIT_REVISION_FAILURES[error.code]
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
    scope: EditApprovalHttpScope,
    action: string,
    errorCode: EditRevisionErrorCode,
    started: number,
  ): Promise<void> {
    await this.observability.record({
      scope: this.obsScope(scope),
      category: 'error',
      action,
      outcome: 'error',
      actorId: scope.userId,
      errorCode,
      durationMs: Date.now() - started,
    })
  }

  store(): Promise<EditRevisionStore> {
    return this.database.store()
  }

  async audit(scope: EditApprovalHttpScope, action: string, input: RevisionAuditInput): Promise<void> {
    this.guard.log('edit_revision.audit', {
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
      scope: this.obsScope(scope),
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
