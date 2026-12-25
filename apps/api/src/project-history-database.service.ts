import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { ProjectHistoryError } from './project-history/errors.js'
import { connectProjectHistoryStore, type ProjectHistoryStore } from './project-history-store.js'

@Injectable()
export class ProjectHistoryDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ProjectHistoryStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ProjectHistoryStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new ProjectHistoryError('HISTORY_DATABASE_NOT_CONFIGURED', '版本历史与回收未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectProjectHistoryStore(projectUrl).catch((error: unknown) => {
        this.storePromise = undefined
        throw error
      })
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
