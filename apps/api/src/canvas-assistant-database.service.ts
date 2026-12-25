import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { connectCanvasAssistantStore, type CanvasAssistantStore } from './canvas-assistant-store/index.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class CanvasAssistantDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<CanvasAssistantStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<CanvasAssistantStore> {
    const { canvasUrl } = this.identity.accessDatabaseUrls()
    if (!canvasUrl) {
      accessFail(
        'CANVAS_ASSISTANT_NOT_CONFIGURED',
        '画布助手未配置数据库连接',
        503,
        'canvas_assistant_not_configured',
      )
    }
    if (!this.storePromise) {
      this.storePromise = connectCanvasAssistantStore(canvasUrl).catch((error: unknown) => {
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
