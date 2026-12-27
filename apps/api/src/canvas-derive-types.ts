import type { AssetStore } from './asset-store.js'
import type { CanvasDeriveRequest } from './canvas-http-policy.js'
import type { CanvasStore } from './canvas-store.js'
import type { IdentityService } from './identity.service.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import type { TaskStore } from './task-store.js'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.js'
import type { CanvasProject } from './canvas/index.js'

export type DeriveInput = {
  scope: AuthorizedWorkbenchScope & { workbench: 'ic' }
  canvasId: string
  body: CanvasDeriveRequest
  store: CanvasStore
  assetStore: AssetStore
  identity: IdentityService
  platform: PlatformAssetsClient
  tasks: TaskStore
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
}

export type DeriveResult =
  | { status: 'pending' }
  | { status: 'ok'; canvas: CanvasProject; derived: { nodeId: string; edgeId: string } }
