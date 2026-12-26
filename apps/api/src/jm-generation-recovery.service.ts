import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common'
import { JmAccess } from './jm-access.js'
import { logStructured } from './observability-log.js'

@Injectable()
export class JmGenerationRecoveryService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout
  private stopped = false
  private running?: Promise<void>

  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  onApplicationBootstrap(): Promise<void> {
    return this.scheduleScan()
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true
    clearTimeout(this.timer)
    await this.running
  }

  private scheduleScan(): Promise<void> {
    this.running = this.scan().then(() => {
      if (!this.stopped) {
        this.timer = setTimeout(() => void this.scheduleScan(), 10_000).unref()
      }
    })
    return this.running
  }

  private async scan(): Promise<void> {
    try {
      await this.access.recoverInFlightGenerations()
    } catch (error) {
      logStructured('warn', 'jm.generation_recovery_scan_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      })
    }
  }
}
