import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { SoundError } from './sound/errors.js'
import { connectSoundStore, type SoundStore } from './sound-store.js'

@Injectable()
export class SoundDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<SoundStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<SoundStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new SoundError('SOUND_DATABASE_NOT_CONFIGURED', '动作音效与配乐未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectSoundStore(projectUrl).catch((error: unknown) => {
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
