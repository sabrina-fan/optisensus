import type { ModelGatewayApi, PlatformGatewayService } from './platform-gateway.service.js'
import type { DepthScope } from './depth-store-types.js'

export function depthGateway(
  gateway: PlatformGatewayService,
  access: { readonly scope: DepthScope; readonly userId: string },
): ModelGatewayApi {
  return gateway.forModel(access.scope, access.userId)
}
