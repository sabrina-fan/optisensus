import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { logStructured } from './observability-log.js'
import { OutboxWorkerService } from './outbox-worker.service.js'
import { TaskWorkerService } from './task-worker.service.js'
import { WORKER_CONFIG, type WorkerConfig } from './worker-config.js'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref()
  })
}

@Injectable()
export class WorkerRunner implements OnModuleDestroy {
  private stopping = false
  private wake: (() => void) | undefined
  private tickPromise: Promise<void> | undefined
  private loopPromise: Promise<void> | undefined

  constructor(
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(TaskWorkerService) private readonly tasks: TaskWorkerService,
    @Inject(OutboxWorkerService) private readonly outbox: OutboxWorkerService,
  ) {}

  private async runTick(): Promise<void> {
    try {
      await this.tasks.tick(() => this.stopping)
      if (!this.stopping) await this.outbox.tick(() => this.stopping)
    } catch (error) {
      logStructured('warn', 'worker.tick_failed', {
        workerId: this.config.workerId,
        errorName: error instanceof Error ? error.name : 'Unknown',
        reason: error instanceof Error ? error.message.slice(0, 240) : 'unknown',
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
        if (this.wake === finish) this.wake = undefined
        resolve()
      }
      const timer = setTimeout(finish, this.config.pollIntervalMs)
      timer.unref()
      this.wake = finish
    })
  }

  private async loop(): Promise<void> {
    while (!this.stopping) {
      const current = this.runTick()
      this.tickPromise = current
      try {
        await current
      } finally {
        if (this.tickPromise === current) this.tickPromise = undefined
      }
      if (!this.stopping) await this.waitPoll()
    }
  }

  start(): void {
    if (this.loopPromise !== undefined) return
    this.loopPromise = this.loop()
  }

  async stop(graceMs: number): Promise<boolean> {
    this.stopping = true
    this.wake?.()
    const inFlight = this.tickPromise
    if (inFlight === undefined) return true
    const finished = await Promise.race([inFlight.then(() => true), delay(graceMs).then(() => false)])
    return finished
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop(Math.min(this.config.shutdownGraceMs, 1000)).catch(() => false)
  }
}
