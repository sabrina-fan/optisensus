import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from '../identity.service.js'
import { connectRemakePlanStore, type RemakePlanStore } from '../remake-plan-store.ts'
import { RemakePlanError } from './errors.ts'

@Injectable()
export class RemakePlanDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<RemakePlanStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<RemakePlanStore> {
    const { canvasUrl } = this.identity.accessDatabaseUrls()
    if (!canvasUrl) {
      throw new RemakePlanError('REMAKE_NOT_CONFIGURED', '视频复刻未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectRemakePlanStore(canvasUrl).catch((error: unknown) => {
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
