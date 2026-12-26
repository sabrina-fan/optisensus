import { Inject, Injectable } from '@nestjs/common'
import { logStructured } from './observability-log.js'
import { reconcileInternal } from './task-reconcile.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import { TaskDatabaseService } from './task-database.service.js'
import type { TaskStore } from './task-store.js'
import { isTaskActionable } from './task-worker-policy.js'
import { maybeRebindExecution } from './task-worker-rebind.js'
import { WorkerTaskRuntimeFactory } from './task-worker-runtime.js'
import { WORKER_CONFIG, type WorkerConfig } from './worker-config.js'
import { startLeaseHeartbeat } from './worker-lease-heartbeat.js'

function scopeOf(task: TaskRecord): TaskScope {
  return {
    workspaceId: task.workspaceId,
    ownerNamespace: task.ownerNamespace,
    projectId: task.projectId,
    workbench: task.workbench,
  }
}

function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_.-]{1,80}$/u.test(code) ? code : undefined
}

@Injectable()
export class TaskWorkerService {
  constructor(
    @Inject(TaskDatabaseService) private readonly database: TaskDatabaseService,
    @Inject(WorkerTaskRuntimeFactory) private readonly runtimes: WorkerTaskRuntimeFactory,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
  ) {}

  private async processClaimed(store: TaskStore, task: TaskRecord, now: Date): Promise<void> {
    const outbox = await store.listOutbox(task.id)
    if (!isTaskActionable(task, outbox, now)) return
    const scope = scopeOf(task)
    const remake = await this.runtimes.loadRemake(task)
    const runtime = this.runtimes.runtimeOf(store, scope, remake, {
      owner: this.config.workerId,
      token: task.leaseToken,
    })
    await reconcileInternal(runtime, task.id)
    const fresh = await store.findTask(scope, task.id)
    if (fresh === null) return
    await this.runtimes.afterReconcile(runtime, fresh, remake, this.config.workerId)
    await maybeRebindExecution(runtime, fresh.id, {
      intervalMs: this.config.rebindIntervalMs,
      now: new Date(),
    })
  }

  private async processCandidate(store: TaskStore, candidate: TaskRecord): Promise<void> {
    const listedAt = new Date()
    const listedOutbox = await store.listOutbox(candidate.id)
    if (!isTaskActionable(candidate, listedOutbox, listedAt)) return
    const claimed = await store.claimTaskLease(
      candidate.id,
      this.config.workerId,
      listedAt,
      new Date(listedAt.getTime() + this.config.leaseMs),
    )
    if (claimed === null) return
    const stopHeartbeat = startLeaseHeartbeat({
      leaseMs: this.config.leaseMs,
      renew: () =>
        store.renewTaskLease(claimed.id, this.config.workerId, new Date(Date.now() + this.config.leaseMs), {
          token: claimed.leaseToken,
          now: new Date(),
        }),
    })
    try {
      await this.processClaimed(store, claimed, new Date())
    } catch (error) {
      logStructured('warn', 'worker.task_failed', {
        workerId: this.config.workerId,
        taskId: claimed.id,
        errorName: error instanceof Error ? error.name : 'Unknown',
        ...(errorCodeOf(error) === undefined ? {} : { errorCode: errorCodeOf(error) }),
      })
    } finally {
      stopHeartbeat()
      await store
        .releaseTaskLease(claimed.id, this.config.workerId, claimed.leaseToken)
        .catch(() => undefined)
    }
  }

  async tick(shouldStop: () => boolean): Promise<void> {
    const store = await this.database.store()
    const candidates = await store.listWorkerCandidates({
      now: new Date(),
      limit: this.config.taskLimit,
      eligible: isTaskActionable,
    })
    const queue = [...candidates]
    const width = Math.min(this.config.taskConcurrency, Math.max(1, queue.length))
    const run = async (): Promise<void> => {
      while (!shouldStop()) {
        const candidate = queue.shift()
        if (candidate === undefined) return
        await this.processCandidate(store, candidate)
      }
    }
    await Promise.all(Array.from({ length: width }, () => run()))
  }
}
