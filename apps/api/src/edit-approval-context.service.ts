import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import {
  EDIT_APPROVAL_FAILURES,
  EditApprovalError,
  type EditApprovalErrorCode,
} from './edit-approval/errors.js'
import type { EditApprovalStore } from './edit-approval-store.js'
import type { EditApprovalHttpScope, EditApprovalRoute } from './edit-approval-http-support.js'
import { ObservabilityRecorder } from './observability-recorder.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type EditApprovalAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}

@Injectable()
export class EditApprovalContextService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(EditApprovalDatabaseService) private readonly database: EditApprovalDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private observabilityScope(scope: EditApprovalHttpScope) {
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
        'edit_approval_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
          projectId: authorized.project.id,
        },
        {
          code: 'EDIT_APPROVAL_WORKBENCH_FORBIDDEN',
          message: '截图与样片审批仅属于 CY 工作台',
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
      if (!(error instanceof EditApprovalError)) throw error
      return this.fail(scope, action, error, started)
    }
  }

  active(
    route: EditApprovalRoute,
    editId: string,
    action: string,
    operation: (scope: EditApprovalHttpScope) => Promise<AccessResult>,
  ) {
    return this.run(route, action, true, async (scope) => {
      const store = await this.store()
      return store.activity(editId, () => operation(scope))
    })
  }

  private async fail(
    scope: EditApprovalHttpScope,
    action: string,
    error: EditApprovalError,
    started: number,
  ): Promise<never> {
    const failure = EDIT_APPROVAL_FAILURES[error.code]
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
    errorCode: EditApprovalErrorCode,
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

  async store(): Promise<EditApprovalStore> {
    return this.database.store()
  }

  async audit(scope: EditApprovalHttpScope, action: string, input: EditApprovalAuditInput): Promise<void> {
    this.guard.log('edit_approval.audit', {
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
      scope: this.observabilityScope(scope),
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
