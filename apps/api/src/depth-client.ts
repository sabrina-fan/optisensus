import type { IdentityService } from './identity.service.js'
import { ModelGatewayClient } from './model-gateway.client.js'
import { resolveApiConfig } from './platform-readiness.js'

export function depthGateway(identity: IdentityService): ModelGatewayClient {
  return new ModelGatewayClient(resolveApiConfig(process.env).platform, identity.serviceJwtConfig())
}
