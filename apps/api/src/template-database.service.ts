import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { accessFail } from './access-policy.js'
import { ImportsDatabaseService } from './imports-database.service.js'
import { TemplateError } from './templates/errors.js'
import { IdentityService } from './identity.service.js'
import { connectTemplateStore, type TemplateStore } from './template-store.js'

@Injectable()
export class TemplateDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<TemplateStore> | undefined

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(ImportsDatabaseService) private readonly imports: ImportsDatabaseService,
  ) {}

  async store(): Promise<TemplateStore> {
    const { templatesUrl } = this.identity.accessDatabaseUrls()
    if (!templatesUrl) {
      accessFail('TEMPLATES_NOT_CONFIGURED', '模板服务未配置数据库连接', 503, 'templates_not_configured')
    }
    if (!this.storePromise) {
      this.storePromise = connectTemplateStore(templatesUrl, async (id) => {
        if (id === undefined) return
        const { bundles } = await this.imports.store()
        if (!(await bundles.activeCyStyle(id)))
          throw new TemplateError('TEMPLATE_UNAUTHORIZED', 'bundle source unavailable')
      }).catch((error: unknown) => {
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
