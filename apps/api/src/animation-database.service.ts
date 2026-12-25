import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { AnimationError } from './animation/errors.js'
import { connectAnimationStore, type AnimationStore } from './animation-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class AnimationDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<AnimationStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<AnimationStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new AnimationError('ANIMATION_DATABASE_NOT_CONFIGURED', '代码动画未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectAnimationStore(projectUrl).catch((error: unknown) => {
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
