import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { ManuscriptError } from './manuscript/errors.js'
import { connectManuscriptStore, type ManuscriptStore } from './manuscript-store.js'

@Injectable()
export class ManuscriptDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ManuscriptStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ManuscriptStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new ManuscriptError('MANUSCRIPT_DATABASE_NOT_CONFIGURED', '原稿校对未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectManuscriptStore(projectUrl).catch((error: unknown) => {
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
