import { Inject, Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common'
import { AccessError } from '../access-policy.js'
import { HypitRunStore } from '../asset-store-hypit-runs.js'
import { diagnosticOf } from '../hypit/errors.js'
import { executePrivateBuild } from '../hypit/private-build.js'
import { blocked, requireExecution, stale } from './policy.js'
import { HypitPublisher } from './publisher.js'
import { discard, stage } from './receipt.js'
import { HypitSources } from './snapshot.js'
import type { Run } from './types.js'

@Injectable()
export class HypitWorker implements OnModuleInit, OnModuleDestroy {
  private draining: Promise<void> | undefined
  private timer: NodeJS.Timeout | undefined
  private active: { id: string; control: AbortController } | undefined
  private closing = false
  constructor(
    @Inject(HypitRunStore) private readonly store: HypitRunStore,
    @Inject(HypitSources) private readonly sources: HypitSources,
    @Inject(HypitPublisher) private readonly publisher: HypitPublisher,
  ) {}
  onModuleInit() {
    this.wake()
  }
  async onModuleDestroy() {
    this.closing = true
    clearTimeout(this.timer)
    this.active?.control.abort()
    await this.draining
  }
  cancel(id: string) {
    if (this.active?.id === id) this.active.control.abort()
  }
  wake() {
    if (this.closing || this.draining) return
    const code = blocked()
    if (code && code !== 'HYPIT_RUNTIME_UNAVAILABLE') return
    clearTimeout(this.timer)
    this.draining = this.drain()
      .catch(() => {
        // 数据库连接中断时保留持久状态，下一轮根据租约核对。
        console.warn('hypit.worker_unavailable')
      })
      .finally(() => {
        this.draining = undefined
        if (!this.closing) this.timer = setTimeout(() => this.wake(), 15000).unref()
      })
  }
  private async drain() {
    while (!this.closing && !blocked()) {
      const run = await this.store.claim()
      if (!run) return
      if (!run.leaseToken) {
        await discard(run)
        continue
      }
      await this.process(run)
    }
  }
  private async build(run: Run, signal: AbortSignal) {
    await this.sources.authorize(run, true)
    const input = await this.sources.materialize(run, run.snapshot)
    await this.sources.authorize(run, true)
    requireExecution()
    if (!(await this.store.heartbeat(run))) stale()
    const { proof, bytes } = await executePrivateBuild(input, run.snapshot.plan, signal)
    signal.throwIfAborted()
    await stage(run, proof, bytes)
    return this.store.advance(run, 'built', { proof })
  }
  private async execute(initial: Run, signal: AbortSignal) {
    let run = initial
    if (run.state === 'running') run = await this.build(run, signal)
    if (run.state === 'built') run = await this.publisher.upload(run, signal)
    if (run.state !== 'publishing') stale()
    return this.publisher.publish(run, signal)
  }
  private async process(run: Run) {
    const control = new AbortController()
    this.active = { id: run.id, control }
    const timer = setInterval(() => {
      void this.store.heartbeat(run).then(
        (ok) => {
          if (!ok) control.abort()
        },
        () => control.abort(),
      )
    }, 3000).unref()
    try {
      await this.execute(run, control.signal).catch((error) => {
        const code = error instanceof AccessError ? error.code : 'HYPIT_' + diagnosticOf(error).code
        return this.store.stop(run, code)
      })
      await discard(run)
    } finally {
      clearInterval(timer)
      this.active = undefined
    }
  }
}
