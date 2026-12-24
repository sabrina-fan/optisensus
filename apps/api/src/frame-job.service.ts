import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import type { AccessResult } from './access-policy.js'
import { parseEventCursor } from './event-cursor.js'
import { MAX_FRAME_ATTACHMENTS, frameIntentDigest, parseFrameJobInput } from './frame-job-policy.js'
import { frameJobView, isFrameJobTask, type FrameJobView } from './frame-job-view.js'
import { IdentityService } from './identity.service.js'
import { eventView, TaskError, taskRequestOf } from './task-policy.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import { reconcileInternal } from './task-reconcile.js'
import { TaskDatabaseService } from './task-database.service.js'
import { TaskMediaGateway } from './task-media.gateway.js'
import { TASK_FAILURES, failure, requireTask, type TaskRuntime } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type FrameJobRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

type FrameJobContext = {
  readonly scope: TaskScope
  readonly userId: string
  readonly workbench: string
  readonly projectVersion: number
}

export type FrameJobStreamPlan = {
  readonly store: TaskStore
  readonly runtime: TaskRuntime
  readonly taskId: string
  readonly after: number
}

@Injectable()
export class FrameJobService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async withScope<T>(
    route: FrameJobRoute,
    action: string,
    writable: boolean,
    operation: (context: FrameJobContext, store: TaskStore) => Promise<T>,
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
    const context: FrameJobContext = {
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        projectId: authorized.project.id,
        workbench: authorized.workbench,
      },
      userId: authorized.userId,
      workbench: authorized.workbench,
      projectVersion: authorized.project.version,
    }
    try {
      return await operation(context, await this.database.store())
    } catch (error) {
      if (!(error instanceof TaskError)) throw error
      const mapped = TASK_FAILURES[error.code]
      return this.guard.deny(
        action,
        'frame_job_rule',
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

  private runtimeOf(store: TaskStore, scope: TaskScope): TaskRuntime {
    return { store, scope, gateway: new TaskMediaGateway(this.identity) }
  }

  private async requireFrameJobTask(store: TaskStore, scope: TaskScope, taskId: string): Promise<TaskRecord> {
    const task = await requireTask(store, scope, taskId)
    if (!isFrameJobTask(task)) failure('TASK_NOT_FOUND')
    return task
  }

  private async viewOf(store: TaskStore, scope: TaskScope, taskId: string): Promise<FrameJobView> {
    const task = await this.requireFrameJobTask(store, scope, taskId)
    const [outbox, reservations] = await Promise.all([
      store.listOutbox(task.id),
      store.listReservations(task.id),
    ])
    return frameJobView(task, outbox, reservations)
  }

  private async replayOf(
    store: TaskStore,
    context: FrameJobContext,
    existingId: string,
    intentDigest: string,
  ): Promise<AccessResult> {
    const existing = await store.findTask(context.scope, existingId)
    if (existing === null) failure('TASK_NOT_FOUND')
    if (frameIntentDigest(taskRequestOf(existing.requestJson)) !== intentDigest) {
      failure('INTENT_CONFLICT')
    }
    return {
      status: 200,
      body: {
        status: 'ok',
        replayed: true,
        job: await this.viewOf(store, context.scope, existing.id),
      },
    }
  }

  createFrameJob(route: FrameJobRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_frame_job', true, async (context, store) => {
      const parsed = parseFrameJobInput(body)
      const existingId = await store.findIntent(context.scope, 'media.frame', parsed.intentKey)
      if (existingId !== null) {
        return this.replayOf(store, context, existingId, parsed.intentDigest)
      }
      const revision = parsed.request.frameContext?.projectRevision
      if (revision !== context.projectVersion) failure('PROJECT_REVISION_STALE')
      if (parsed.attachmentsBefore >= MAX_FRAME_ATTACHMENTS) failure('ATTACHMENT_LIMIT_REACHED')
      if (Date.parse(parsed.request.source.authorizationExpiresAt) <= Date.now()) {
        failure('SOURCE_AUTHORIZATION_INVALID')
      }
      const result = await store.createOrGet({
        taskId: `tsk_${randomUUID()}`,
        scope: context.scope,
        userId: context.userId,
        intentKey: parsed.intentKey,
        request: parsed.request,
        digest: parsed.digest,
        now: new Date(),
      })
      if (result.kind === 'conflict') {
        const racedId = await store.findIntent(context.scope, 'media.frame', parsed.intentKey)
        if (racedId === null) failure('INTENT_CONFLICT')
        return this.replayOf(store, context, racedId, parsed.intentDigest)
      }
      return {
        status: result.kind === 'created' ? 201 : 200,
        body: {
          status: 'ok',
          replayed: result.kind === 'replayed',
          job: await this.viewOf(store, context.scope, result.task.id),
        },
      }
    })
  }

  listFrameJobs(route: FrameJobRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_frame_jobs', false, async (context, store) => {
      const tasks = (await store.listTasks(context.scope)).filter(isFrameJobTask)
      const jobs: FrameJobView[] = []
      for (const task of tasks.slice(0, 50)) {
        jobs.push(await this.viewOf(store, context.scope, task.id))
      }
      return { status: 200, body: { status: 'ok', jobs } }
    })
  }

  getFrameJob(route: FrameJobRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_frame_job', false, async (context, store) => ({
      status: 200,
      body: { status: 'ok', job: await this.viewOf(store, context.scope, jobId) },
    }))
  }

  reconcileFrameJob(route: FrameJobRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'reconcile_frame_job', true, async (context, store) => {
      const task = await this.requireFrameJobTask(store, context.scope, jobId)
      await reconcileInternal(this.runtimeOf(store, context.scope), task.id)
      return {
        status: 200,
        body: { status: 'ok', job: await this.viewOf(store, context.scope, task.id) },
      }
    })
  }

  listFrameJobEvents(
    route: FrameJobRoute,
    jobId: string,
    query: unknown,
    lastEventId: string | undefined,
  ): Promise<AccessResult> {
    return this.withScope(route, 'list_frame_job_events', false, async (context, store) => {
      const after = parseEventCursor(query, lastEventId)
      const task = await this.requireFrameJobTask(store, context.scope, jobId)
      const events = await store.listEvents(context.scope, task.id, after)
      return {
        status: 200,
        body: {
          status: 'ok',
          job: {
            jobId: task.id,
            status: task.status,
            progress: task.progress,
            executionId: task.executionId,
            executionStatus: task.executionStatus,
            usageId: task.usageId,
            errorJson: task.errorJson,
            terminalAt: task.terminalAt === null ? null : task.terminalAt.toISOString(),
            updatedAt: task.updatedAt.toISOString(),
          },
          events: events.map(eventView),
          nextAfter: events.at(-1)?.seq ?? after,
        },
      }
    })
  }

  prepareStream(
    route: FrameJobRoute,
    jobId: string,
    query: unknown,
    lastEventId: string | undefined,
  ): Promise<FrameJobStreamPlan> {
    return this.withScope(route, 'stream_frame_job_events', false, async (context, store) => {
      const after = parseEventCursor(query, lastEventId)
      const task = await this.requireFrameJobTask(store, context.scope, jobId)
      return {
        store,
        runtime: this.runtimeOf(store, context.scope),
        taskId: task.id,
        after,
      }
    })
  }
}
