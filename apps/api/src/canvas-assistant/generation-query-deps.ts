import type { AssistantRoute } from '../canvas-assistant-http.js'
import type { AssetDatabaseService } from '../asset-database.service.js'
import type { WorkbenchAccessService } from '../workbench-access.service.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { CanvasAssistantDatabaseService } from '../canvas-assistant-database.service.js'
export type QueryAccess = {
  route: AssistantRoute
  assets: AssetDatabaseService
  workbench: WorkbenchAccessService
}

export type QueryDependencies = {
  readonly queryAccess: QueryAccess
  readonly canvasId: string
  readonly gateway: PlatformGatewayService
  readonly assistants: CanvasAssistantDatabaseService
}
