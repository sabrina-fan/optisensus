import { PlatformGatewayService } from './platform-gateway.service.js'
import { runCanvasOrder } from './canvas-node-run.ts'
import { ModelGatewayService } from './model-gateway.service.js'
import { VideoOrderApi } from './video-order-api.js'
import { SpeechGatewayService } from './speech-gateway.service.js'
import { editNodeMedia, type NodeContext } from './canvas-node-binding.ts'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasError } from './canvas/index.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { type CanvasHttpScope, type CanvasRoute, withCanvasScope } from './canvas-http-scope.js'
import { IdentityService } from './identity.service.js'
import { createPlatformAssets } from './model-gateway-budget.js'

@Injectable()
export class CanvasNodeService {
  private readonly guard = new AccessGuard()
  @Inject(WorkbenchAccessService) private readonly workbench!: WorkbenchAccessService
  @Inject(CanvasDatabaseService) private readonly database!: CanvasDatabaseService
  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  @Inject(IdentityService) private readonly identity!: IdentityService
  private write(route: CanvasRoute, operation: (scope: CanvasHttpScope) => Promise<AccessResult>) {
    return withCanvasScope(
      { guard: this.guard, workbench: this.workbench },
      { route, action: 'edit_canvas_node', writable: true, operation },
    )
  }
  @Inject(PlatformGatewayService) private readonly gateway!: PlatformGatewayService
  @Inject(ModelGatewayService) private readonly models!: ModelGatewayService
  @Inject(VideoOrderApi) private readonly video!: VideoOrderApi
  @Inject(SpeechGatewayService) private readonly speech!: SpeechGatewayService

  async editNodeMedia(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.write(route, async (scope) => {
      const canvas = await editNodeMedia(await this.nodeContext(route, scope, canvasId), body)

      return { status: 200, body: { status: 'ok', canvas } }
    })
  }

  async nodeOrders(route: CanvasRoute, canvasId: string, body: unknown): Promise<AccessResult> {
    return this.write(route, async (scope) => {
      const ctx = await this.nodeContext(route, scope, canvasId)
      const result = await runCanvasOrder(
        ctx,
        { route, gateway: this.gateway, models: this.models, video: this.video, speech: this.speech },
        body,
      )
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  private async nodeContext(
    route: CanvasRoute,
    scope: CanvasHttpScope,
    canvasId: string,
  ): Promise<NodeContext> {
    return {
      scope,
      canvasId,
      store: await this.database.store(),
      assets: await this.assets.store(),
      platform: createPlatformAssets(this.identity),
      check: async (projectId) => {
        const grant = await this.workbench.authorizeProject({ ...route, projectId }, 'edit_canvas_node', true)
        if (
          grant.userId !== scope.userId ||
          grant.ownerNamespace !== scope.ownerNamespace ||
          grant.workspaceId !== scope.workspaceId ||
          grant.workbench !== 'ic' ||
          grant.projectId !== projectId
        )
          throw new CanvasError('CANVAS_WORKBENCH_FORBIDDEN', '画布授权已变化')
      },
    }
  }
}
