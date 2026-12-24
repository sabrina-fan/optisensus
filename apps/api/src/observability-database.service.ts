import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectObservabilityStore, type ObservabilityStore } from './observability-store.js'

@Injectable()
export class ObservabilityDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ObservabilityStore> | undefined
  private storeUrl: string | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async tryStore(): Promise<ObservabilityStore | null> {
    const { observabilityUrl } = this.identity.accessDatabaseUrls()
    if (!observabilityUrl) return null
    if (this.storePromise === undefined || this.storeUrl !== observabilityUrl) {
      this.storeUrl = observabilityUrl
      this.storePromise = connectObservabilityStore(observabilityUrl).catch((error: unknown) => {
        this.storePromise = undefined
        throw error
      })
    }
    return this.storePromise
  }

  async store(): Promise<ObservabilityStore> {
    const store = await this.tryStore()
    if (!store) {
      accessFail(
        'OBSERVABILITY_NOT_CONFIGURED',
        '可观测性服务未配置数据库连接',
        503,
        'observability_not_configured',
      )
    }
    return store
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.storePromise
    this.storePromise = undefined
    this.storeUrl = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }
}
