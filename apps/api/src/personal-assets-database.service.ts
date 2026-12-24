import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectPersonalAssetStore, type PersonalAssetStore } from './personal-assets/store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class PersonalAssetsDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<PersonalAssetStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<PersonalAssetStore> {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl) {
      accessFail('ASSETS_NOT_CONFIGURED', '素材库未配置数据库连接', 503, 'assets_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectPersonalAssetStore(assetsUrl).catch((error: unknown) => {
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
