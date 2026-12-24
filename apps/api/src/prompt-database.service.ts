import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectPromptStore, type PromptStore } from './prompt-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class PromptDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<PromptStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<PromptStore> {
    const { canvasUrl } = this.identity.accessDatabaseUrls()
    if (!canvasUrl) {
      accessFail('PROMPTS_NOT_CONFIGURED', '提示词库未配置数据库连接', 503, 'prompts_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectPromptStore(canvasUrl).catch((error: unknown) => {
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
