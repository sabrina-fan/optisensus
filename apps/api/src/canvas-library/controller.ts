import { TaskDatabaseService } from '../task-database.service.js'
import { Controller, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { AccessGuard } from '../access-guard.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { CanvasDatabaseService } from '../canvas-database.service.js'
import { PersonalAssetsDatabaseService } from '../personal-assets-database.service.js'
import { WorkbenchAccessService } from '../workbench-access.service.js'
import { IdentityService } from '../identity.service.js'
import { PlatformAssetsClient } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { withCanvasScope } from '../canvas-http-scope.js'
import { saveNode } from './service.js'

@Controller()
export class CanvasLibraryController {
  @Inject(WorkbenchAccessService) private readonly workbench!: WorkbenchAccessService
  @Inject(CanvasDatabaseService) private readonly database!: CanvasDatabaseService
  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  @Inject(PersonalAssetsDatabaseService) private readonly personal!: PersonalAssetsDatabaseService
  @Inject(TaskDatabaseService) private readonly tasks!: TaskDatabaseService
  @Inject(IdentityService) private readonly identity!: IdentityService

  @Post('v1/workbench/workspaces/:workspaceId/workbenches/ic/canvas-library/:canvasId/nodes/:nodeId')
  save(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    const workspaceId = routeParam(request, 'workspaceId')
    const cookieHeader = requestHeader(request, 'cookie')
    const action = 'save_canvas_node'
    const workbench = this.workbench
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      withCanvasScope(
        { guard: new AccessGuard(), workbench },
        {
          route: { workspaceId, workbench: 'ic', cookieHeader },
          action,
          writable: true,
          operation: async (scope) => {
            const canvasId = routeParam(request, 'canvasId')
            const store = await this.database.store()
            const { ownerNamespace, userId } = scope
            return saveNode(
              {
                canvasId,
                nodeId: routeParam(request, 'nodeId'),
                scope: { workspaceId, ownerNamespace, userId, workbench: 'ic' },
                open: () =>
                  store.open({
                    scope: { workspaceId, ownerNamespace, workbench: 'ic' },
                    projectId: canvasId,
                  }),
                reauthorize: () => workbench.authorizeScope(workspaceId, 'ic', cookieHeader, action, true),
                tasks: () => this.tasks.store(),
                personal: await this.personal.store(),
                assetStore: await this.assets.store(),
                platform: new PlatformAssetsClient(
                  resolveApiConfig(process.env).platform,
                  this.identity.serviceJwtConfig(),
                ),
              },
              request.body,
            )
          },
        },
      ),
    )
  }
}
