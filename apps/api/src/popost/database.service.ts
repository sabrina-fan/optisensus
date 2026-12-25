import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from '../identity.service.js'
import { PopostError } from './errors.ts'
import { connectPopostStore, type PopostStore } from './store.ts'

@Injectable()
export class PopostDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<PopostStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<PopostStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new PopostError('POPOST_DATABASE_NOT_CONFIGURED', '场景创作未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectPopostStore(projectUrl).catch((error: unknown) => {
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
