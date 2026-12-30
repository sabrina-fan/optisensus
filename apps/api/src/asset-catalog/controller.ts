import { PersonalAssetError, PERSONAL_ASSET_FAILURES } from '../personal-assets/errors.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { PlatformAssetsClient } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { entryView, invalid, matches, denied, type CatalogContext } from './policy.js'
import { save, remove } from './private.js'
import { select } from './select.js'
import { AccessDatabaseService } from '../access-database.service.js'
import { Controller, Get, Post, Inject, type OnModuleDestroy, Req, Res } from '@nestjs/common'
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
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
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
        Object.entries(query).some(
          ([k, v]) => !['scope', 'q', 'category'].includes(k) || typeof v !== 'string' || v.length > 200,
        ) ||
        (query.scope !== undefined && query.scope !== 'private')
      )
        accessFail('INVALID_CATALOG_QUERY', '请检查素材库筛选条件', 400, 'invalid_catalog_query')
      const db = await this.database()
      const access = await this.openings.store()
      const directory = await db.$transaction((tx) => legacyDirectory(tx, actor.userId, access))
      const rows = await db.assetCatalogEntry.findMany({
        where: { userId: actor.userId, status: 'active' },
        orderBy: { createdAt: 'desc' },
      })
      const entries = [...rows.map(entryView), ...directory.entries].filter((row) =>
        matches(row, filterValue(query.q), filterValue(query.category)),
      )
      const id = routeParam(request, 'id')
      if (!id) return { status: 200, body: { status: 'ok', ...directory, entries } }
      const entry = entries.find((item) => item.id === id)
      if (!entry) accessFail('CATALOG_NOT_FOUND', '素材不存在或已移除', 404, 'catalog_not_found')
      return { status: 200, body: { status: 'ok', entry } }
    })
  }

  @Post(['entries', ':id/remove', ':id/select'])
  write(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'asset_catalog.write_failed', async () => {
      const workspaceId = routeParam(request, 'workspaceId')
      const workbench = routeParam(request, 'workbench')
      const cookieHeader = requestHeader(request, 'cookie')
      const actor = await this.access.authorizeScope(
        workspaceId,
        workbench,
        cookieHeader,
        'write_asset_catalog',
        true,
      )
      const ctx: CatalogContext = {
        actor,
        db: await this.database(),
        assetStore: await this.assets.store(),
        platform: new PlatformAssetsClient(
          resolveApiConfig(process.env).platform,
          this.identity.serviceJwtConfig(),
        ),
        project: async (projectId) => {
          const target = await this.access.authorizeProjectScope(
            { workspaceId, workbench, cookieHeader, projectId, action: 'use_asset_catalog' },
            true,
          )
          if (target.userId !== actor.userId || target.ownerNamespace !== actor.ownerNamespace) denied()
        },
      }
      const id = routeParam(request, 'id')
      const action = request.routeOptions.url?.split('/').at(-1)
      return dispatch(ctx, id, action, request.body)
    })
  }
}

async function dispatch(ctx: CatalogContext, id: string, action: string | undefined, body: unknown) {
  try {
    if (action === 'entries') return await save(ctx, body)
    if (action === 'remove') return await remove(ctx, id, body)
    if (action === 'select') return await select(ctx, id, body)
    return invalid()
  } catch (error) {
    if (!(error instanceof PersonalAssetError)) throw error
    const failure = PERSONAL_ASSET_FAILURES[error.code]
    return accessFail(error.code, failure.message, failure.status, 'catalog_storage')
  }
}

function filterValue(value: unknown) {
  return typeof value === 'string' ? value : ''
}
