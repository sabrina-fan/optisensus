import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectRemakeStore, type RemakeStore } from './remake-store.js'

@Injectable()
export class RemakeDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<RemakeStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<RemakeStore> {
    const { canvasUrl } = this.identity.accessDatabaseUrls()
    if (!canvasUrl) {
      accessFail('REMAKE_NOT_CONFIGURED', '视频复刻未配置数据库连接', 503, 'remake_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectRemakeStore(canvasUrl).catch((error: unknown) => {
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
