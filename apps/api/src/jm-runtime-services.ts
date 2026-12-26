import { Inject, Injectable } from '@nestjs/common'
import { AssetDatabaseService } from './asset-database.service.js'
import type { AssetStore } from './asset-store.js'
import { DeliveryService } from './delivery.service.js'
import type { JmFinalArchiveRequest, JmFinalArchiveResult } from './jm/ops-shared.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { TaskDatabaseService } from './task-database.service.js'
import type { TaskStore } from './task-store.js'

@Injectable()
export class JmRuntimeServices {
  constructor(
    @Inject(TaskDatabaseService) private readonly tasks: TaskDatabaseService,
    @Inject(AssetDatabaseService) private readonly assetDatabase: AssetDatabaseService,
    @Inject(DeliveryService) private readonly delivery: DeliveryService,
    @Inject(PlatformGatewayService) private readonly platform: PlatformGatewayService,
  ) {}

  platformGateway(): PlatformGatewayService {
    return this.platform
  }

  async budget(): Promise<TaskStore> {
    return this.tasks.store()
  }

  async assets(): Promise<AssetStore> {
    return this.assetDatabase.store()
  }

  async archiveFinal(input: JmFinalArchiveRequest): Promise<JmFinalArchiveResult> {
    return this.delivery.archiveFinalVersion(input)
  }
}
