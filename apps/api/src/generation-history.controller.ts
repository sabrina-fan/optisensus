import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import { AuthError } from '@optisensus/database'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { canManageWorkbench } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { IdentityService } from './identity.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import {
  forbidden,
  readChange,
  readPage,
  readVisibility,
  type HistoryScope,
} from './generation-history-input.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history'
type Operation = 'list' | 'change' | 'visibility'

@Controller()
export class GenerationHistoryController {
  constructor(
    @Inject(WorkbenchAccessService) private readonly access: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
  ) {}

  private async platformManager(cookie: string | undefined, userId: string) {
    const { user } = await this.identity.requireWorkbenchSession(cookie)
    if (user.id !== userId) return forbidden()
    if (user.role !== 'platform_admin') return false
    try {
      const admin = await this.identity.requirePlatformAdminSession(cookie)
      return admin.user.id === userId
    } catch (error) {
      if (error instanceof AuthError && error.code === 'ADMIN_SESSION_EXPIRED') return false
      throw error
    }
  }

  private async authorize(req: FastifyRequest, operation: Operation): Promise<HistoryScope> {
    const cookieHeader = requestHeader(req, 'cookie')
    const route = {
      workspaceId: routeParam(req, 'workspaceId'),
      workbench: 'ic',
      projectId: routeParam(req, 'projectId'),
      cookieHeader,
    }
    const scope = await this.access.authorizeProject(
      route,
      'generation_history_' + operation,
      operation === 'change',
    )
    const canManage =
      scope.canWrite &&
      (canManageWorkbench(scope.role) || (await this.platformManager(cookieHeader, scope.userId)))
    return { ...scope, canManage }
  }

  private run(req: FastifyRequest, reply: FastifyReply, operation: Operation) {
    return executeHttpResult(reply, 'generation_history.failed', async () => {
      const scope = await this.authorize(req, operation)
      const recheck = async () => {
        const now = await this.authorize(req, operation)
        if (
          now.userId !== scope.userId ||
          now.ownerNamespace !== scope.ownerNamespace ||
          now.canManage !== scope.canManage ||
          now.canWrite !== scope.canWrite
        )
          return forbidden()
      }
      const store = (await this.assets.store()).generationHistory
      if (operation === 'change')
        return { status: 200, body: await store.change(scope, readChange(req.body), recheck) }
      const body =
        operation === 'list'
          ? await store.list(scope, readPage(req.query))
          : await store.visibility(scope, readVisibility(req.body))
      await recheck()
      return { status: 200, body }
    })
  }

  @Get(base)
  list(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.run(req, reply, 'list')
  }

  @Post(base)
  change(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.run(req, reply, 'change')
  }

  @Post(base + '/visibility')
  visibility(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.run(req, reply, 'visibility')
  }
}
