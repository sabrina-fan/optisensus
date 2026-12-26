import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { logStructured } from './observability-log.js'
import { OutboxWorkerService } from './outbox-worker.service.js'
import { TaskWorkerService } from './task-worker.service.js'
import { WORKER_CONFIG, type WorkerConfig } from './worker-config.js'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

@Injectable()
export class WorkerRunner implements OnModuleDestroy {
  private stopping = false
  private readonly wakes = new Set<() => void>()
  private readonly inFlight = new Set<Promise<void>>()
  private loops: Promise<void>[] = []

  constructor(
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(TaskWorkerService) private readonly tasks: TaskWorkerService,
    @Inject(OutboxWorkerService) private readonly outbox: OutboxWorkerService,
  ) {}

  private async runTick(kind: 'task' | 'outbox'): Promise<void> {
    try {
      if (kind === 'task') await this.tasks.tick(() => this.stopping)
      else await this.outbox.tick(() => this.stopping)
    } catch (error) {
      logStructured('warn', kind === 'task' ? 'worker.task_tick_failed' : 'worker.outbox_tick_failed', {
        workerId: this.config.workerId,
        errorName: error instanceof Error ? error.name : 'Unknown',
      })
    }
  }

  private waitPoll(): Promise<void> {
    return new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.wakes.delete(finish)
        resolve()
      }
      const timer = setTimeout(finish, this.config.pollIntervalMs)
      this.wakes.add(finish)
    })
  }

  private async loop(kind: 'task' | 'outbox'): Promise<void> {
    while (!this.stopping) {
      const current = this.runTick(kind)
      this.inFlight.add(current)
      try {
        await current
      } finally {
        this.inFlight.delete(current)
      }
      if (!this.stopping) await this.waitPoll()
    }
  }

  start(): void {
    if (this.loops.length > 0) return
    this.loops = [this.loop('task'), this.loop('outbox')]
  }

  async stop(graceMs: number): Promise<boolean> {
    this.stopping = true
    for (const wake of this.wakes) wake()
    const pending = [...this.inFlight]
    if (pending.length === 0) return true
    const finished = await Promise.race([
      Promise.all(pending).then(() => true),
      delay(Math.max(0, graceMs)).then(() => false),
    ])
    return finished
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop(Math.min(this.config.shutdownGraceMs, 1000)).catch(() => false)
  }
}
