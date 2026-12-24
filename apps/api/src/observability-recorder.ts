import { Inject, Injectable } from '@nestjs/common'
import { currentTraceId } from './observability-context.js'
import { ObservabilityDatabaseService } from './observability-database.service.js'
import { logStructured } from './observability-log.js'
import type { ObservabilityRecordInput } from './observability-records.js'

@Injectable()
export class ObservabilityRecorder {
  constructor(
    @Inject(ObservabilityDatabaseService) private readonly database: ObservabilityDatabaseService,
  ) {}

  async record(input: ObservabilityRecordInput): Promise<void> {
    const traceId = input.traceId ?? currentTraceId() ?? 'trace-unavailable'
    try {
      const store = await this.database.tryStore()
      if (!store) return
      await store.record({ ...input, traceId })
    } catch (error) {
      logStructured('error', 'observability.record_failed', {
        errorName: error instanceof Error ? error.name : 'Unknown',
      })
    }
  }
}
