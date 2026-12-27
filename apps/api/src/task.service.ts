import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import type { AccessResult } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { parseEventCursor } from './event-cursor.js'
import { currentTraceId } from './observability-context.js'
import { ObservabilityRecorder } from './observability-recorder.js'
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
import { isTerminalTaskStatus, type TaskRecord, type TaskScope } from './task-records.js'
import { reconcileInternal } from './task-reconcile.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import { TASK_FAILURES, exactBody, failure, requireTask, type TaskRuntime } from './task-service-shared.js'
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

@Injectable()
export class TaskService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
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
    const started = Date.now()
    try {
      return await operation(context, await this.database.store())
    } catch (error) {
      if (!(error instanceof TaskError)) throw error
      const mapped = TASK_FAILURES[error.code]
      await this.observability.record({
        scope: {
          workspaceId: context.scope.workspaceId,
          ownerNamespace: context.scope.ownerNamespace,
          workbench: context.scope.workbench,
          projectId: context.scope.projectId,
        },
        category: 'error',
        action,
        outcome: 'error',
        actorId: context.userId,
        errorCode: error.code,
        durationMs: Date.now() - started,
      })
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

  private runtimeOf(
    store: TaskStore,
    scope: TaskScope,
    verifyOutput?: TaskRuntime['verifyOutput'],
  ): TaskRuntime {
    return {
      store,
      scope,
      gateway: new TaskMediaGateway(this.identity, this.observability),
      ...(verifyOutput === undefined ? {} : { verifyOutput }),
    }
  }

  private taskSummary(task: TaskRecord): Record<string, unknown> {
    const summary: Record<string, unknown> = {}
    const put = (key: string, value: unknown): void => {
      if (value !== undefined && value !== null) summary[key] = value
    }
    put('taskKind', task.taskKind)
    put('operation', task.operation)
    put('status', task.status)
    put('approvalStatus', task.approvalStatus)
    put('progress', task.progress)
    put('executionStatus', task.executionStatus)
    put('executionId', task.executionId)
    put('usageId', task.usageId)
    put('cancelRequested', task.cancelRequested)
    put('authorizationState', task.authorizationState)
    const errorCode = (task.errorJson as { code?: unknown } | null)?.code
    if (typeof errorCode === 'string') put('errorCode', errorCode)
    const output = task.outputJson
    if (typeof output === 'object' && output !== null && !Array.isArray(output)) {
      const outputRecord = output as Record<string, unknown>
      for (const key of ['contentType', 'sha256', 'byteSize', 'width', 'height']) {
        put(key, outputRecord[key])
      }
    }
    return summary
  }

  private async recordTaskAudit(
    context: TaskContext,
    action: string,
    task: TaskRecord,
    input: { durationMs: number; requestDigest?: string; resultSummary?: Record<string, unknown> },
  ): Promise<void> {
    await this.observability.record({
      scope: {
        workspaceId: task.workspaceId,
        ownerNamespace: task.ownerNamespace,
        workbench: task.workbench,
        projectId: task.projectId,
      },
      traceId: task.traceId,
      category: 'audit',
      action,
      outcome: 'ok',
      actorId: context.userId,
      resourceType: 'task',
      resourceId: task.id,
      resourceVersion: task.version,
      requestDigest: input.requestDigest ?? task.requestDigest,
      resultSummary: input.resultSummary ?? this.taskSummary(task),
      durationMs: input.durationMs,
    })
  }

  createTask(route: TaskRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_task', true, async (context, store) => {
      const started = Date.now()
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
        traceId: currentTraceId() ?? 'trace-unavailable',
        now,
      })
      if (result.kind === 'conflict') failure('INTENT_CONFLICT')
      const replaySummary = this.taskSummary(result.task)
      replaySummary.replayed = result.kind === 'replayed'
      await this.recordTaskAudit(context, 'create_task', result.task, {
        durationMs: Date.now() - started,
        requestDigest: parsed.digest,
        resultSummary: replaySummary,
      })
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

  listEvents(route: TaskRoute, taskId: string, query: unknown, lastEventId?: string): Promise<AccessResult> {
    return this.withScope(route, 'list_task_events', false, async (context, store) => {
      const after = parseEventCursor(query, lastEventId)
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
      const started = Date.now()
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
      const updated = await requireTask(store, context.scope, task.id)
      await this.recordTaskAudit(context, 'approve_task', updated, {
        durationMs: Date.now() - started,
        resultSummary: { ...this.taskSummary(updated), decision: parsed.decision },
      })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(updated, await store.listOutbox(updated.id)) },
      }
    })
  }

  cancelTask(route: TaskRoute, taskId: string): Promise<AccessResult> {
    return this.withScope(route, 'cancel_task', true, async (context, store) => {
      const started = Date.now()
      const task = await requireTask(store, context.scope, taskId)
      await performCancel(this.runtimeOf(store, context.scope), task, new Date())
      const updated = await requireTask(store, context.scope, task.id)
      await this.recordTaskAudit(context, 'cancel_task', updated, {
        durationMs: Date.now() - started,
      })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(updated, await store.listOutbox(updated.id)) },
      }
    })
  }

  reconcileTask(
    route: TaskRoute,
    taskId: string,
    options: { readonly verifyOutput?: TaskRuntime['verifyOutput'] } = {},
  ): Promise<AccessResult> {
    return this.withScope(route, 'reconcile_task', true, async (context, store) => {
      const started = Date.now()
      const task = await requireTask(store, context.scope, taskId)
      await reconcileInternal(this.runtimeOf(store, context.scope, options.verifyOutput), task.id, {
        forceDeferredLookup: true,
      })
      const updated = await requireTask(store, context.scope, task.id)
      await this.recordTaskAudit(context, 'reconcile_task', updated, {
        durationMs: Date.now() - started,
      })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(updated, await store.listOutbox(updated.id)) },
      }
    })
  }

  updateAuthorization(route: TaskRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'update_task_authorization', true, async (context, store) => {
      const started = Date.now()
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
      const updated = await requireTask(store, context.scope, task.id)
      await this.recordTaskAudit(context, 'update_task_authorization', updated, {
        durationMs: Date.now() - started,
      })
      return {
        status: 200,
        body: { status: 'ok', task: taskView(updated, await store.listOutbox(updated.id)) },
      }
    })
  }
}
