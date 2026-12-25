import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { connectImageWorkflowStore, type ImageWorkflowStore } from './image-workflow-store.js'

@Injectable()
export class ImageWorkflowDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ImageWorkflowStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ImageWorkflowStore> {
    const { workflowsUrl } = this.identity.accessDatabaseUrls()
    if (!workflowsUrl) {
      accessFail(
        'IMAGE_WORKFLOWS_NOT_CONFIGURED',
        '图片工作流服务未配置数据库连接',
        503,
        'image_workflows_not_configured',
      )
    }
    if (!this.storePromise) {
      this.storePromise = connectImageWorkflowStore(workflowsUrl).catch((error: unknown) => {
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
