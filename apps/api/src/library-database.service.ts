import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectLibraryStore, type LibraryStore } from './library-store.js'

@Injectable()
export class LibraryDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<LibraryStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<LibraryStore> {
    const { libraryUrl } = this.identity.accessDatabaseUrls()
    if (!libraryUrl) {
      accessFail('LIBRARY_NOT_CONFIGURED', '素材库未配置数据库连接', 503, 'library_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectLibraryStore(libraryUrl).catch((error: unknown) => {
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
