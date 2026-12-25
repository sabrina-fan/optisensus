import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { EditApprovalError } from './edit-approval/errors.js'
import { connectEditApprovalStore, type EditApprovalStore } from './edit-approval-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class EditApprovalDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<EditApprovalStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<EditApprovalStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new EditApprovalError('EDIT_APPROVAL_DATABASE_NOT_CONFIGURED', '截图与样片审批未配置数据库连接。')
    }
    if (!this.storePromise) {
      this.storePromise = connectEditApprovalStore(projectUrl).catch((error: unknown) => {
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
