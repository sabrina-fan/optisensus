import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { ScriptPairingError } from './script-pairing/errors.js'
import { connectScriptPairingStore, type ScriptPairingStore } from './script-pairing-store.js'

@Injectable()
export class ScriptPairingDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<ScriptPairingStore> | undefined

  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  async store(): Promise<ScriptPairingStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new ScriptPairingError('SCRIPT_PAIRING_DATABASE_NOT_CONFIGURED', '原片配稿未配置数据库连接')
    }
    if (!this.storePromise) {
      this.storePromise = connectScriptPairingStore(projectUrl).catch((error: unknown) => {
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
