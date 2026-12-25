import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { EditRevisionError } from './edit-revision/errors.js'
import { connectEditRevisionStore, type EditRevisionStore } from './edit-revision-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class EditRevisionDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<EditRevisionStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<EditRevisionStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new EditRevisionError('EDIT_REVISION_DATABASE_NOT_CONFIGURED', '取帧批注与改片未配置数据库连接。')
    }
    if (!this.storePromise) {
      this.storePromise = connectEditRevisionStore(projectUrl).catch((error: unknown) => {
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
