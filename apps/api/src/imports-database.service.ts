import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.ts'
import { connectImportsStore, type ImportsStore } from './imports-store.ts'
import { IdentityService } from './identity.service.ts'

@Injectable()
export class ImportsDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ImportsStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ImportsStore> {
    const { importsUrl } = this.identity.accessDatabaseUrls()
    if (!importsUrl) {
      accessFail('IMPORTS_NOT_CONFIGURED', '历史工程导入未配置数据库连接', 503, 'imports_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectImportsStore(importsUrl).catch((error: unknown) => {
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
