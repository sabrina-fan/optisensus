import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectAccessStore, type AccessStore } from './access-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class AccessDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<AccessStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<AccessStore> {
    const { identityUrl, projectUrl } = this.identity.accessDatabaseUrls()
    if (!identityUrl || !projectUrl) {
      accessFail('ACCESS_NOT_CONFIGURED', '权限服务未配置数据库连接', 503, 'access_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectAccessStore(identityUrl, projectUrl).catch((error: unknown) => {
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
