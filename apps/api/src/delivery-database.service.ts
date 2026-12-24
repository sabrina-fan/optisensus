import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectDeliveryStore, type DeliveryStore } from './delivery-store.js'

@Injectable()
export class DeliveryDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<DeliveryStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<DeliveryStore> {
    const { deliveryUrl } = this.identity.accessDatabaseUrls()
    if (!deliveryUrl) {
      accessFail('DELIVERY_NOT_CONFIGURED', '交付服务未配置数据库连接', 503, 'delivery_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectDeliveryStore(deliveryUrl).catch((error: unknown) => {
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
