import type { WorkbenchAccessService } from './workbench-access.service.js'
import type { AssetDatabaseService } from './asset-database.service.js'
import type { RemakeDatabaseService } from './remake-database.service.js'
import type { DepthDatabaseService } from './depth-database.service.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { DepthScope } from './depth-store-types.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'

export type DepthDeps = {
  readonly workbench: WorkbenchAccessService
  readonly assets: AssetDatabaseService
  readonly remakes: RemakeDatabaseService
  readonly depthDb: DepthDatabaseService
  readonly gateway: PlatformGatewayService
}

export type DepthAccess = {
  readonly scope: DepthScope
  readonly caller: ModelGatewayCaller
  readonly userId: string
  readonly canWrite: boolean
}
