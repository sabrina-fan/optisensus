import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AccessDatabaseService } from './access-database.service.js'
import { IdentityService } from './identity.service.js'
import { JmDatabaseService } from './jm-database.service.js'
import { JmError, JmStoreConflictError, jmFailureStatus, storeConflictAsJmError } from './jm/errors.js'
import {
  activeLibrary,
  requireMediaRole,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
  type JmScopeContext,
} from './jm/ops-shared.js'
import {
  createLibrary as createLibraryOp,
  deleteLibrary as deleteLibraryOp,
  getLibrary as getLibraryOp,
  listActiveLibraries,
  listDeletedLibraries,
  renameLibrary as renameLibraryOp,
  restoreLibrary as restoreLibraryOp,
  setDefaultLibrary as setDefaultLibraryOp,
} from './jm/library.ops.js'
import { issueLibraryReadGrant, issueTaskReadGrant } from './jm/media.ops.js'
import { drainOutbox } from './jm/outbox.js'
import {
  parseApplyLibraryBody,
  parseCreateLibraryBody,
  parseCreateTaskBody,
  parseCreateUploadBody,
  parseDeleteLibraryBody,
  parseEmptyBody,
  parseJm,
  parseReadGrantBody,
  parseRenameLibraryBody,
  parseSetDefaultBody,
  parseUploadCompleteBody,
} from './jm/policy.js'
import { isTaskLocked } from './jm/segments.js'
import { applyDefaultLibrary, applyLibraryCore, createTaskRecord, readTaskRecord } from './jm/task.ops.js'
import type { JmAllowedProjects } from './jm/types.js'
import {
  completeUpload as completeUploadOp,
  createUpload as createUploadOp,
  renewUploadGrant as renewUploadGrantOp,
} from './jm/upload.ops.js'
import { taskView } from './jm/views.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type JmLibraryRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type JmProjectRoute = JmLibraryRoute & { projectId: string }

@Injectable()
export class JmService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(AccessDatabaseService) private readonly access: AccessDatabaseService,
    @Inject(JmDatabaseService) private readonly database: JmDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async deps(): Promise<JmOperationDeps> {
    const platform = resolveApiConfig(process.env).platform
    return {
      store: await this.database.store(),
      platform: new PlatformAssetsClient(platform, this.identity.serviceJwtConfig()),
      now: () => new Date(),
    }
  }

  private async runGuarded<T>(
    action: string,
    fields: Record<string, unknown>,
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (error instanceof JmError) return this.denyJm(action, fields, error)
      if (error instanceof JmStoreConflictError) {
        return this.denyJm(action, fields, storeConflictAsJmError(error))
      }
      throw error
    }
  }

  private denyJm(action: string, fields: Record<string, unknown>, error: JmError): never {
    return this.guard.deny(
      action,
      error.reason,
      { ...fields, code: error.code },
      { code: error.code, message: error.message, status: jmFailureStatus(error.code) },
    )
  }

  private async withLibraryScope<T>(
    route: JmLibraryRoute,
    action: string,
    writable: boolean,
    operation: (context: JmScopeContext, deps: JmOperationDeps) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    const fields = {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
    }
    if (authorized.workbench !== 'jm') {
      return this.guard.deny(action, 'workbench_forbidden', fields, {
        code: 'JM_WORKBENCH_FORBIDDEN',
        message: '仅即梦工作台支持素材库',
        status: 403,
      })
    }
    const context: JmScopeContext = {
      userId: authorized.userId,
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: 'jm',
      },
    }
    return this.runGuarded(action, fields, async () => operation(context, await this.deps()))
  }

  private async withProjectScope<T>(
    route: JmProjectRoute,
    action: string,
    writable: boolean,
    operation: (context: JmProjectContext, deps: JmOperationDeps) => Promise<T>,
  ): Promise<T> {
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
    const fields = {
      userId: authorized.userId,
      workspaceId: authorized.workspaceId,
      workbench: authorized.workbench,
      projectId: authorized.project.id,
    }
    if (authorized.workbench !== 'jm') {
      return this.guard.deny(action, 'workbench_forbidden', fields, {
        code: 'JM_WORKBENCH_FORBIDDEN',
        message: '仅即梦工作台支持素材库',
        status: 403,
      })
    }
    const context: JmProjectContext = {
      userId: authorized.userId,
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        workbench: 'jm',
        projectId: authorized.project.id,
      },
    }
    return this.runGuarded(action, fields, async () => operation(context, await this.deps()))
  }

  private audit(
    action: string,
    context: JmScopeContext | JmProjectContext,
    extra: Record<string, unknown> = {},
  ): void {
    this.guard.log('jm.audit', {
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId: context.scope.workspaceId,
      workbench: context.scope.workbench,
      ...('projectId' in context.scope ? { projectId: context.scope.projectId } : {}),
      ...extra,
    })
  }

  private async assertAllowedProjects(context: JmScopeContext, allowed: JmAllowedProjects): Promise<void> {
    if (allowed === 'all') return
    const store = await this.access.store()
    for (const projectId of allowed) {
      const project = await store.projectFor(
        context.scope.workspaceId,
        context.scope.workbench,
        context.scope.ownerNamespace,
        projectId,
      )
      if (!project) {
        throw new JmError('INVALID_JM_INPUT', '授权范围包含不存在或无权访问的项目', 'invalid_jm_input')
      }
    }
  }

  async listLibraries(route: JmLibraryRoute): Promise<AccessResult> {
    return this.withLibraryScope(route, 'list_jm_libraries', false, async (context, deps) => {
      const result = await listActiveLibraries(deps, context)
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async createLibrary(route: JmLibraryRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_library'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateLibraryBody(body))
      await this.assertAllowedProjects(context, input.authorization.allowedProjects)
      const library = await createLibraryOp(deps, context, input)
      this.audit(action, context, { libraryId: library.id })
      return { status: 201, body: { status: 'ok', library } }
    })
  }

  async listTrash(route: JmLibraryRoute): Promise<AccessResult> {
    return this.withLibraryScope(route, 'list_jm_trash', false, async (context, deps) => {
      const libraries = await listDeletedLibraries(deps, context)
      return { status: 200, body: { status: 'ok', libraries } }
    })
  }

  async getLibrary(route: JmLibraryRoute, libraryId: string): Promise<AccessResult> {
    return this.withLibraryScope(route, 'read_jm_library', false, async (context, deps) => {
      const library = await getLibraryOp(deps, context, libraryId)
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async renameLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'rename_jm_library'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      const name = parseJm(parseRenameLibraryBody(body))
      const library = await renameLibraryOp(deps, context, libraryId, name)
      await drainOutbox(deps, context)
      this.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async deleteLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'delete_jm_library'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseDeleteLibraryBody(body))
      const library = await deleteLibraryOp(deps, context, libraryId)
      await drainOutbox(deps, context)
      this.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async restoreLibrary(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'restore_jm_library'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const library = await restoreLibraryOp(deps, context, libraryId)
      this.audit(action, context, { libraryId: library.id })
      return { status: 200, body: { status: 'ok', library } }
    })
  }

  async setDefaultLibrary(route: JmLibraryRoute, body: unknown): Promise<AccessResult> {
    const action = 'set_default_jm_library'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      const libraryId = parseJm(parseSetDefaultBody(body))
      const defaultLibraryId = await setDefaultLibraryOp(deps, context, libraryId)
      this.audit(action, context, { defaultLibraryId })
      return { status: 200, body: { status: 'ok', defaultLibraryId } }
    })
  }

  async createUpload(route: JmLibraryRoute, libraryId: string, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_library_upload'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateUploadBody(body))
      const upload = await createUploadOp(deps, context, libraryId, input)
      this.audit(action, context, {
        libraryId,
        uploadId: upload.uploadId,
        role: upload.role,
      })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async renewUploadGrant(
    route: JmLibraryRoute,
    libraryId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'renew_jm_library_upload_grant'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const upload = await renewUploadGrantOp(deps, context, libraryId, uploadId)
      this.audit(action, context, { libraryId, uploadId: upload.uploadId })
      return { status: 200, body: { status: 'ok', upload } }
    })
  }

  async completeUpload(
    route: JmLibraryRoute,
    libraryId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_library_upload'
    return this.withLibraryScope(route, action, true, async (context, deps) => {
      const sha256 = parseJm(parseUploadCompleteBody(body))
      const outcome = await completeUploadOp(deps, context, libraryId, uploadId, sha256)
      this.audit(action, context, {
        libraryId,
        uploadId: outcome.upload.uploadId,
        role: outcome.upload.role,
        created: outcome.created,
      })
      return {
        status: outcome.created ? 201 : 200,
        body: { status: 'ok', library: outcome.library, upload: outcome.upload },
      }
    })
  }

  async issueLibraryReadGrant(
    route: JmLibraryRoute,
    libraryId: string,
    role: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_library_read_grant'
    return this.withLibraryScope(route, action, false, async (context, deps) => {
      const mediaRole = requireMediaRole(role)
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueLibraryReadGrant(deps, context, libraryId, mediaRole, purpose)
      this.audit(action, context, { libraryId, role: mediaRole, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }

  async createTask(route: JmProjectRoute, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_task'
    return this.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseCreateTaskBody(body))
      const created = await createTaskRecord(deps, context, input)
      const outcome = await applyDefaultLibrary(deps, context, created)
      this.audit(action, context, {
        taskId: outcome.task.id,
        appliedDefault: outcome.applied,
      })
      return { status: 201, body: { status: 'ok', task: taskView(outcome.task, outcome.media) } }
    })
  }

  async getTask(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.withProjectScope(route, 'read_jm_task', false, async (context, deps) => {
      const result = await readTaskRecord(deps, context, taskId)
      return {
        status: 200,
        body: { status: 'ok', task: taskView(result.task, result.media) },
      }
    })
  }

  async applyLibrary(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'apply_jm_library'
    return this.withProjectScope(route, action, true, async (context, deps) => {
      const libraryId = parseJm(parseApplyLibraryBody(body))
      const task = await requireTask(deps.store, taskId, context.scope)
      if (isTaskLocked(task)) {
        throw new JmError('JM_TASK_LOCKED', '已有生成结果，请先点击“在当前任务重新制作”，再更换人物')
      }
      const library = await activeLibrary(deps.store, libraryId, context.scope)
      const result = await applyLibraryCore(deps, context, task, library)
      this.audit(action, context, { taskId: result.task.id, libraryId: library.id })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(result.task, result.media) },
      }
    })
  }

  async issueTaskReadGrant(
    route: JmProjectRoute,
    taskId: string,
    role: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_task_media_read_grant'
    return this.withProjectScope(route, action, false, async (context, deps) => {
      const mediaRole = requireMediaRole(role)
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueTaskReadGrant(deps, context, taskId, mediaRole, purpose)
      this.audit(action, context, { taskId, role: mediaRole, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
