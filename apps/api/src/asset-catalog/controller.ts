import { AccessDatabaseService } from '../access-database.service.js'
import { Controller, Get, Inject, type OnModuleDestroy, Req, Res } from '@nestjs/common'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { accessFail } from '../access-policy.js'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { IdentityService } from '../identity.service.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { legacyDirectory } from './legacy.js'

@Controller('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog')
export class AssetCatalogController implements OnModuleDestroy {
  private pending?: Promise<ConnectedBusinessClient>
  constructor(
    @Inject(AccessDatabaseService) private readonly openings: AccessDatabaseService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
  ) {}
  private database() {
    const { assetsUrl } = this.identity.accessDatabaseUrls()
    if (!assetsUrl)
      accessFail('ASSETS_NOT_CONFIGURED', '素材库未配置数据库连接', 503, 'assets_not_configured')
    return (this.pending ??= connectGeneratedClient('business', assetsUrl).catch((error: unknown) => {
      delete this.pending
      throw error
    }))
  }
  async onModuleDestroy() {
    await (await this.pending)?.$disconnect()
  }
  @Get(['', ':id'])
  read(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'asset_catalog.read_failed', async () => {
      const actor = await this.access.authorizeScope(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        requestHeader(request, 'cookie'),
        'read_asset_catalog',
      )
      const query = request.query as Record<string, unknown>
      if (
        Object.keys(query).some((k) => k !== 'scope') ||
        (query.scope !== undefined && query.scope !== 'private')
      )
        accessFail('INVALID_CATALOG_QUERY', '请检查素材库筛选条件', 400, 'invalid_catalog_query')
      const db = await this.database()
      const access = await this.openings.store()
      const directory = await db.$transaction((tx) => legacyDirectory(tx, actor.userId, access))
      const id = routeParam(request, 'id')
      if (!id) return { status: 200, body: { status: 'ok', ...directory } }
      const entry = directory.entries.find((item) => item.id === id)
      if (!entry) accessFail('CATALOG_NOT_FOUND', '素材不存在或已移除', 404, 'catalog_not_found')
      return { status: 200, body: { status: 'ok', entry } }
    })
  }
}
