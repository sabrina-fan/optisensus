import type { AssetDatabaseService } from './asset-database.service.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { WorkbenchAccessService } from './workbench-access.service.js'
import { assistantScopeOf, type AssistantHttpScope, type AssistantRoute } from './canvas-assistant-http.js'
import { assistantFail } from './canvas-assistant/errors.js'
import { referenceHolder } from './personal-assets/common.js'

export function assistantStorage(
  assets: AssetDatabaseService,
  gateway: PlatformGatewayService,
  workbench: WorkbenchAccessService,
  route: AssistantRoute,
  context: AssistantHttpScope,
) {
  const scope = assistantScopeOf(context)
  return async () => ({
    assetStore: await assets.store(),
    referenceHolder,
    platform: gateway.forAssets(),
    caller: { ownerNamespace: scope.ownerNamespace, actorId: scope.userId },
    scope,
    async reauthorize() {
      const { workspaceId, cookieHeader } = route
      const current = await workbench.authorizeScope(
        workspaceId,
        'ic',
        cookieHeader,
        'assistant.change.restore',
        true,
      )
      if (
        !current.canWrite ||
        current.userId !== scope.userId ||
        current.workspaceId !== scope.workspaceId ||
        current.ownerNamespace !== scope.ownerNamespace ||
        current.workbench !== scope.workbench
      ) {
        assistantFail('ASSISTANT_TARGET_FORBIDDEN', '画布写入权限已变化')
      }
    },
  })
}
