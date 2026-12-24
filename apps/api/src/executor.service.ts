import { Inject, Injectable } from '@nestjs/common'
import { AccessGuard } from './access-guard.js'
import { isIdentifier, type AccessResult } from './access-policy.js'
import { ExecutorDatabaseService } from './executor-database.service.js'
import {
  EXECUTOR_FAILURES,
  EXECUTOR_QUEUES,
  ExecutorError,
  parseExecutorJobRequest,
  parseExecutorPools,
  type ExecutorPools,
  type ExecutorQueue,
} from './executor-policy.js'
import type { ExecutorJobRecord, ExecutorScope, ExecutorStore } from './executor-store.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type ExecutorRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

type ExecutorContext = {
  readonly scope: ExecutorScope
  readonly userId: string
}

function jobView(job: ExecutorJobRecord): Record<string, unknown> {
  return {
    id: job.id,
    queue: job.queue,
    heavy: job.heavy,
    status: job.status,
    resources: job.resources,
    reserved: job.reserved,
    queueSeq: job.queueSeq,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt === null ? null : job.startedAt.toISOString(),
    terminalAt: job.terminalAt === null ? null : job.terminalAt.toISOString(),
    errorCode: job.errorCode,
  }
}

function capacityView(limits: ExecutorPools[ExecutorQueue]): Record<string, unknown> {
  return { ...limits }
}

function validJobId(jobId: string): string {
  if (!isIdentifier(jobId)) throw new ExecutorError('EXECUTOR_JOB_NOT_FOUND')
  return jobId
}

@Injectable()
export class ExecutorService {
  private readonly guard = new AccessGuard()
  private readonly pools: ExecutorPools

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(ExecutorDatabaseService) private readonly database: ExecutorDatabaseService,
  ) {
    this.pools = parseExecutorPools(process.env.OPTISENSUS_EXECUTOR_POOLS)
  }

  private async withScope<T extends AccessResult>(
    route: ExecutorRoute,
    action: string,
    writable: boolean,
    operation: (context: ExecutorContext, store: ExecutorStore) => Promise<T>,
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
    const context: ExecutorContext = {
      scope: {
        workspaceId: authorized.workspaceId,
        ownerNamespace: authorized.ownerNamespace,
        projectId: authorized.projectId,
        workbench: authorized.workbench,
      },
      userId: authorized.userId,
    }
    try {
      return await operation(context, await this.database.store())
    } catch (error) {
      if (!(error instanceof ExecutorError)) throw error
      const mapped = EXECUTOR_FAILURES[error.code]
      return this.guard.deny(
        action,
        'executor_rule',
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

  createJob(route: ExecutorRoute, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'create_executor_job', true, async (context, store) => {
      const request = parseExecutorJobRequest(body)
      const job = await store.enqueue({
        scope: context.scope,
        userId: context.userId,
        request,
        pools: this.pools,
        now: new Date(),
      })
      return { status: 201, body: { status: 'ok', job: jobView(job) } }
    })
  }

  listQueues(route: ExecutorRoute): Promise<AccessResult> {
    return this.withScope(route, 'list_executor_queues', false, async (context, store) => {
      const jobs = await store.list(context.scope)
      const queues = EXECUTOR_QUEUES.map((queue) => ({
        queue,
        capacity: capacityView(this.pools[queue]),
        jobs: jobs.filter((job) => job.queue === queue).map(jobView),
      }))
      return { status: 200, body: { status: 'ok', queues } }
    })
  }

  getJob(route: ExecutorRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'get_executor_job', false, async (context, store) => {
      const job = await store.find(context.scope, validJobId(jobId))
      if (job === null) throw new ExecutorError('EXECUTOR_JOB_NOT_FOUND')
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  startJob(route: ExecutorRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'start_executor_job', true, async (context, store) => {
      const job = await store.start({
        scope: context.scope,
        jobId: validJobId(jobId),
        pools: this.pools,
        now: new Date(),
      })
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  completeJob(route: ExecutorRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'complete_executor_job', true, async (context, store) => {
      const job = await store.complete({
        scope: context.scope,
        jobId: validJobId(jobId),
        now: new Date(),
      })
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  cancelJob(route: ExecutorRoute, jobId: string): Promise<AccessResult> {
    return this.withScope(route, 'cancel_executor_job', true, async (context, store) => {
      const job = await store.cancel({
        scope: context.scope,
        jobId: validJobId(jobId),
        now: new Date(),
      })
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }
}
