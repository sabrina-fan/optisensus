import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { AccessDatabaseService } from './access-database.service.js'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectTaskDatabase, type TaskStore } from './task-store.js'

@Injectable()
export class TaskDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<TaskStore> | undefined

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly access: AccessDatabaseService,
  ) {}

  async store(): Promise<TaskStore> {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl) {
      accessFail('TASKS_NOT_CONFIGURED', '任务服务未配置数据库连接', 503, 'tasks_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectTaskDatabase(assetsUrl, () => this.access.store()).catch(
        (error: unknown) => {
          this.storePromise = undefined
          throw error
        },
      )
    }
    return this.storePromise
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.storePromise
    this.storePromise = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }
}
