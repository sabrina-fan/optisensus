import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectAssetStore, type AssetStore } from './asset-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class AssetDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<AssetStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<AssetStore> {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl) {
      accessFail('ASSETS_NOT_CONFIGURED', '素材库未配置数据库连接', 503, 'assets_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectAssetStore(assetsUrl).catch((error: unknown) => {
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
