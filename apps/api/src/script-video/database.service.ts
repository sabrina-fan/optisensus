import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from '../identity.service.js'
import { ScriptVideoError } from './errors.ts'
import { connectScriptVideoStore, type ScriptVideoStore } from './store.ts'

@Injectable()
export class ScriptVideoDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ScriptVideoStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ScriptVideoStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new ScriptVideoError('SCRIPT_VIDEO_DATABASE_NOT_CONFIGURED', '脚本视频未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectScriptVideoStore(projectUrl).catch((error: unknown) => {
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
