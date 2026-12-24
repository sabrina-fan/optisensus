import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { EditorError } from './editor/errors.js'
import { connectEditorStore, type EditorStore } from './editor-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class EditorDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<EditorStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<EditorStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new EditorError('EDITOR_DATABASE_NOT_CONFIGURED', '工程剪辑未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectEditorStore(projectUrl).catch((error: unknown) => {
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
