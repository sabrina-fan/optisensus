import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common'
import { JmAccess } from './jm-access.js'
import { logStructured } from './observability-log.js'

@Injectable()
export class JmGenerationRecoveryService implements OnApplicationBootstrap {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.access.recoverInFlightGenerations()
    } catch (error) {
      logStructured('warn', 'jm.generation_recovery_scan_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      })
    }
  }
}
