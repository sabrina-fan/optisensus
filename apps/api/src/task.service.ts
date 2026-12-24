import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import type { AccessResult } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { applyAuthorizationUpdate } from './task-authorization.js'
import { decideApproval } from './task-approval.js'
import { performCancel } from './task-cancel.js'
import {
  TaskError,
  eventView,
  intentKeyOf,
  parseTaskRequest,
  taskView,
  type TaskView,
} from './task-policy.js'
import { isTerminalTaskStatus, type TaskScope } from './task-records.js'
import { reconcileInternal } from './task-reconcile.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import {
  TASK_FAILURES,
  exactBody,
  failure,
  isRecord,
  requireTask,
  type TaskRuntime,
} from './task-service-shared.js'
import type { TaskStore } from './task-store.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type TaskRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

type TaskContext = {
  readonly scope: TaskScope
  readonly userId: string
  readonly workbench: string
}

function scopeOf(authorized: AuthorizedWorkbenchScope & { projectId: string }): TaskScope {
  return {
    workspaceId: authorized.workspaceId,
    ownerNamespace: authorized.ownerNamespace,
    projectId: authorized.projectId,
    workbench: authorized.workbench,
  }
}

function parseAfter(query: unknown): number {
  const raw = isRecord(query) ? query.after : undefined
  if (raw === undefined) return 0
  if (typeof raw === 'string' && /^\d+$/u.test(raw)) return Number(raw)
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return raw
  failure('INVALID_INPUT')
}

@Injectable()
export class TaskService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async withScope<T extends AccessResult>(
    route: TaskRoute,
    action: string,
    writable: boolean,
    operation: (context: TaskContext, store: TaskStore) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeProject(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
      },
      action,
      writable,
    )
    const context: TaskContext = {
      scope: scopeOf(authorized),
      userId: authorized.userId,
      workbench: authorized.workbench,
    }
    try {
      return await operation(context, await this.database.store())
    } catch (error) {
      if (!(error instanceof TaskError)) throw error
      const mapped = TASK_FAILURES[error.code]
      return this.guard.deny(
        action,
        'task_rule',
        {
          userId: context.userId,
          workspaceId: context.scope.workspaceId,
          workbench: context.scope.workbench,
          projectId: context.scope.projectId,
          code: error.code,
        },
        { code: error.code, status: mapped.status, message: mapped.message },
      )
    }
  }

  private async viewOf(store: TaskStore, scope: TaskScope, taskId: string): Promise<TaskView> {
    const task = await requireTask(store, scope, taskId)
    return taskView(task, await store.listOutbox(task.id))
  }

  private runtimeOf(store: TaskStore, scope: TaskScope): TaskRuntime {
    return { store, scope, gateway: new TaskMediaGateway(this.identity) }
  }

  createTask(route: TaskRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_task', true, async (context, store) => {
      const intentKey = intentKeyOf(body)
      const parsed = parseTaskRequest(body)
      const now = new Date()
      const result = await store.createOrGet({
        taskId: `tsk_${randomUUID()}`,
        scope: context.scope,
        userId: context.userId,
        intentKey,
        request: parsed.request,
        digest: parsed.digest,
        now,
      })
      if (result.kind === 'conflict') failure('INTENT_CONFLICT')
      return {
        status: result.kind === 'created' ? 201 : 200,
        body: {
          status: 'ok',
          replayed: result.kind === 'replayed',
          task: taskView(result.task, await store.listOutbox(result.task.id)),
        },
      }
    })
  }

  listTasks(route: TaskRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_tasks', false, async (context, store) => {
      const tasks = await store.listTasks(context.scope)
      const views: TaskView[] = []
      for (const task of tasks) views.push(taskView(task, await store.listOutbox(task.id)))
      return { status: 200, body: { status: 'ok', tasks: views } }
    })
  }

  getTask(route: TaskRoute, taskId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_task', false, async (context, store) => ({
      status: 200,
      body: { status: 'ok', task: await this.viewOf(store, context.scope, taskId) },
    }))
  }

  listEvents(route: TaskRoute, taskId: string, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_task_events', false, async (context, store) => {
      const after = parseAfter(query)
      const task = await requireTask(store, context.scope, taskId)
      const events = await store.listEvents(context.scope, task.id, after)
      return {
        status: 200,
        body: {
          status: 'ok',
          task: {
            id: task.id,
            status: task.status,
            progress: task.progress,
            terminalAt: task.terminalAt === null ? null : task.terminalAt.toISOString(),
          },
          events: events.map(eventView),
          nextAfter: events.at(-1)?.seq ?? after,
        },
      }
    })
  }

  approveTask(route: TaskRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'approve_task', true, async (context, store) => {
      const parsed = exactBody(body, ['decision'])
      if (parsed.decision !== 'approve' && parsed.decision !== 'reject') failure('INVALID_INPUT')
      const task = await requireTask(store, context.scope, taskId)
      if (task.approvalStatus !== 'pending' || task.status !== 'awaiting_approval') {
        failure('APPROVAL_NOT_PENDING')
      }
      await decideApproval(store, {
        scope: context.scope,
        task,
        decision: parsed.decision,
        userId: context.userId,
        now: new Date(),
      })
      return {
        status: 200,
        body: { status: 'ok', task: await this.viewOf(store, context.scope, task.id) },
      }
    })
  }

  cancelTask(route: TaskRoute, taskId: string): Promise<AccessResult> {
    return this.withScope(route, 'cancel_task', true, async (context, store) => {
      const task = await requireTask(store, context.scope, taskId)
      await performCancel(this.runtimeOf(store, context.scope), task, new Date())
      return {
        status: 200,
        body: { status: 'ok', task: await this.viewOf(store, context.scope, task.id) },
      }
    })
  }

  reconcileTask(route: TaskRoute, taskId: string): Promise<AccessResult> {
    return this.withScope(route, 'reconcile_task', true, async (context, store) => {
      const task = await requireTask(store, context.scope, taskId)
      await reconcileInternal(this.runtimeOf(store, context.scope), task.id)
      return {
        status: 200,
        body: { status: 'ok', task: await this.viewOf(store, context.scope, task.id) },
      }
    })
  }

  updateAuthorization(route: TaskRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_task_authorization', true, async (context, store) => {
      const parsed = exactBody(body, ['authorizationExpiresAt'])
      if (
        typeof parsed.authorizationExpiresAt !== 'string' ||
        Number.isNaN(Date.parse(parsed.authorizationExpiresAt))
      ) {
        failure('INVALID_INPUT')
      }
      const task = await requireTask(store, context.scope, taskId)
      if (isTerminalTaskStatus(task.status)) failure('TASK_ALREADY_TERMINAL')
      const now = new Date()
      const expiresAt = new Date(parsed.authorizationExpiresAt)
      const state = expiresAt.getTime() > now.getTime() ? 'active' : 'expired'
      await applyAuthorizationUpdate(this.runtimeOf(store, context.scope), task, { expiresAt, state }, now)
      return {
        status: 200,
        body: { status: 'ok', task: await this.viewOf(store, context.scope, task.id) },
      }
    })
  }
}
