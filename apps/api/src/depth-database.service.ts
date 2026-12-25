import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectDepthStore } from './depth-store.js'
import type { DepthStore } from './depth-store-types.js'

@Injectable()
export class DepthDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<DepthStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<DepthStore> {
    const { canvasUrl } = this.identity.accessDatabaseUrls()
    if (!canvasUrl) {
      accessFail('DEPTH_NOT_CONFIGURED', '云深度服务未配置数据库连接', 503, 'depth_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectDepthStore(canvasUrl).catch((error: unknown) => {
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
