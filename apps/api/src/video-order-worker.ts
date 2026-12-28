import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { BudgetedCallService } from './budgeted-call.service.js'
import { VideoOrderApi } from './video-order-api.js'
import { errorCode } from './budgeted-call-errors.js'
import { logStructured } from './observability-log.js'

@Injectable()
export class VideoOrderWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  private stopped = false
  constructor(
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
    @Inject(VideoOrderApi) private readonly api: VideoOrderApi,
  ) {}
  onModuleInit() {
    if (process.env.OPTISENSUS_ASSETS_DATABASE_URL && process.env.TC_PLATFORM_BASE_URL) this.schedule()
  }
  private schedule() {
    if (this.stopped) return
    this.timer = setTimeout(() => {
      this.running = this.checkBatch()
        .catch((error: unknown) =>
          logStructured('warn', 'video.check_failed', { errorCode: errorCode(error) }),
        )
        .finally(() => this.schedule())
    }, 30000).unref()
  }
  async onModuleDestroy() {
    this.stopped = true
    clearTimeout(this.timer)
    await this.running
  }
  async checkBatch() {
    const orders = await (await this.budgeted.videoOrders()).due()
    for (const order of orders) {
      if (this.stopped) return
      try {
        await this.api.recheck(order)
      } catch (error) {
        logStructured('warn', 'video.receipt_pending', { taskId: order.taskId, errorCode: errorCode(error) })
      }
    }
  }
}
