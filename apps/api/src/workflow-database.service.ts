import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.ts'
import { IdentityService } from './identity.service.ts'
import { connectWorkflowStore, type WorkflowStore } from './workflow-store.ts'

@Injectable()
export class WorkflowDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<WorkflowStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<WorkflowStore> {
    const { workflowsUrl } = this.identity.accessDatabaseUrls()
    if (!workflowsUrl) {
      accessFail('WORKFLOWS_NOT_CONFIGURED', '工作流服务未配置数据库连接', 503, 'workflows_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectWorkflowStore(workflowsUrl).catch((error: unknown) => {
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
