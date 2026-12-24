import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectBookStore, type BookStore } from './book-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class BookDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<BookStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<BookStore> {
    const { booksUrl } = this.identity.accessDatabaseUrls()
    if (!booksUrl) {
      accessFail('BOOKS_NOT_CONFIGURED', '图书服务未配置数据库连接', 503, 'books_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectBookStore(booksUrl).catch((error: unknown) => {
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
