import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectJmStore, type JmStore } from './jm-store.js'

@Injectable()
export class JmDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<JmStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<JmStore> {
    const { jmUrl, assetsUrl } = this.identity.accessDatabaseUrls()
    if (!jmUrl) {
      accessFail('JM_NOT_CONFIGURED', '即梦素材库未配置数据库连接', 503, 'jm_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectJmStore(jmUrl, assetsUrl).catch((error: unknown) => {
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
