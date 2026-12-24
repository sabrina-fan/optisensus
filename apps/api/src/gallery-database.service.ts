import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectGalleryStore, type GalleryStore } from './gallery-store.js'

@Injectable()
export class GalleryDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<GalleryStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<GalleryStore> {
    const { galleryUrl } = this.identity.accessDatabaseUrls()
    if (!galleryUrl) {
      accessFail('GALLERY_NOT_CONFIGURED', '风格图鉴未配置数据库连接', 503, 'gallery_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectGalleryStore(galleryUrl).catch((error: unknown) => {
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
