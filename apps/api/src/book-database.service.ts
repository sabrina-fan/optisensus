import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectAssetStore, type AssetStore } from './asset-store.js'
import { connectBookStore, type BookStore } from './book-store.js'
import { connectEditorDeliveryStore, type EditorDeliveryStore } from './editor-delivery-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class BookDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<BookStore> | undefined
  private assetPromise: Promise<AssetStore> | undefined
  private deliveryPromise: Promise<EditorDeliveryStore> | undefined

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

  async assetStore(): Promise<AssetStore> {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl) {
      accessFail('BOOKS_NOT_CONFIGURED', '图书服务未配置素材库连接', 503, 'books_not_configured')
    }
    if (!this.assetPromise) {
      this.assetPromise = connectAssetStore(assetsUrl).catch((error: unknown) => {
        this.assetPromise = undefined
        throw error
      })
    }
    return this.assetPromise
  }

  async deliveryStore(): Promise<EditorDeliveryStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      accessFail('BOOKS_NOT_CONFIGURED', '图书服务未配置工程库连接', 503, 'books_not_configured')
    }
    if (!this.deliveryPromise) {
      this.deliveryPromise = connectEditorDeliveryStore(projectUrl).catch((error: unknown) => {
        this.deliveryPromise = undefined
        throw error
      })
    }
    return this.deliveryPromise
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.disposeStore(), this.disposeAsset(), this.disposeDelivery()])
  }

  private async disposeStore(): Promise<void> {
    const pending = this.storePromise
    this.storePromise = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }

  private async disposeAsset(): Promise<void> {
    const pending = this.assetPromise
    this.assetPromise = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }

  private async disposeDelivery(): Promise<void> {
    const pending = this.deliveryPromise
    this.deliveryPromise = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }
}
