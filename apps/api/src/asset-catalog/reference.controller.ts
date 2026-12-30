import { Controller, Get, Inject, Post, Req, Res, type OnModuleDestroy } from '@nestjs/common'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { accessFail } from '../access-policy.js'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { IdentityService } from '../identity.service.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { readReference, saveReference, referenceDetail } from './reference.js'

import { AssetDatabaseService } from '../asset-database.service.js'
import { PlatformGatewayService } from '../platform-gateway.service.js'
import { ReferencePlatformService } from '../reference-platform.service.js'
import { ReferenceError, REFERENCE_FAILURES } from '../reference-proposals/errors.js'
import { analyzeReference } from './reference-analysis.js'

@Controller('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog')
export class CatalogReferenceController implements OnModuleDestroy {
  private client?: Promise<ConnectedBusinessClient>
  constructor(
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(ReferencePlatformService) private readonly platform: ReferencePlatformService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
  ) {}
  private database() {
    const url = this.identity.accessDatabaseUrls().assetsUrl
    if (!url) accessFail('ASSETS_NOT_CONFIGURED', '素材库未配置数据库连接', 503, 'assets_not_configured')
    return (this.client ??= connectGeneratedClient('business', url).catch((error: unknown) => {
      delete this.client
      throw error
    }))
  }
  async onModuleDestroy() {
    await (await this.client)?.$disconnect()
  }
  private authorize(req: FastifyRequest, write: boolean) {
    return this.access.authorizeScope(
      routeParam(req, 'workspaceId'),
      routeParam(req, 'workbench'),
      requestHeader(req, 'cookie'),
      write ? 'write_asset_catalog' : 'read_asset_catalog',
      write,
    )
  }
  @Get(':id/reference')
  read(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'asset_catalog.reference_read_failed', async () => {
      const actor = await this.authorize(req, false)
      const reference = await readReference(await this.database(), actor, routeParam(req, 'id'))
      return { status: 200, body: { status: 'ok', reference } }
    })
  }
  @Post(':id/analysis')
  analyze(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'asset_catalog.reference_analysis_failed', async () => {
      const ctx = {
        access: this.access,
        gateway: this.gateway,
        platform: this.platform,
        workspaceId: routeParam(req, 'workspaceId'),
        workbench: routeParam(req, 'workbench'),
        cookieHeader: requestHeader(req, 'cookie'),
        db: await this.database(),
        assetStore: await this.assets.store(),
      }
      try {
        return await analyzeReference(ctx, routeParam(req, 'id'), req.body)
      } catch (error) {
        if (!(error instanceof ReferenceError)) throw error
        const { message, status } = REFERENCE_FAILURES[error.code]
        return accessFail(error.code, message, status, 'catalog_analysis_media')
      }
    })
  }
  @Post('references')
  create(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'asset_catalog.reference_write_failed', async () => {
      const actor = await this.authorize(req, true)
      const db = await this.database()
      const persist = () => db.$transaction((tx) => saveReference(tx, actor, req.body))
      const row = await persist().catch((error: unknown) => {
        // Concurrent first saves race on the catalog's unique user/request pair.
        if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return persist()
        throw error
      })
      return { status: 201, body: { status: 'ok', reference: referenceDetail(row) } }
    })
  }
}
