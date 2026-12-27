import type { ServiceJwtConfig } from './identity-config.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import { PlatformAssetsClient, type PlatformVersion } from './platform-assets.client.js'
import type { PlatformConfig } from './platform-readiness.js'
import {
  completePlatformWrite,
  issuePlatformWriteGrant,
  type PlatformWriteGrant,
} from './asset-preview-write-platform.js'

export type PlatformAssetsGateway = Pick<
  PlatformAssetsClient,
  'createUpload' | 'completeUpload' | 'issueReadGrant' | 'acquireHold' | 'releaseHold'
> & {
  createWriteGrant(
    caller: ModelGatewayCaller,
    input: { contentType: string; maxBytes: number; retentionClass?: 'temp' | 'original' | 'result' },
  ): Promise<PlatformWriteGrant>
  completeWrite(
    caller: ModelGatewayCaller,
    writeId: string,
    input: { sha256: string; fileName?: string },
  ): Promise<{ version: PlatformVersion; deduplicated: boolean }>
}

export function createPlatformAssetsGateway(
  platform: PlatformConfig,
  jwt: ServiceJwtConfig | undefined,
): PlatformAssetsGateway {
  const client = new PlatformAssetsClient(platform, jwt)
  return {
    createUpload: client.createUpload.bind(client),
    completeUpload: client.completeUpload.bind(client),
    issueReadGrant: client.issueReadGrant.bind(client),
    acquireHold: client.acquireHold.bind(client),
    releaseHold: client.releaseHold.bind(client),
    createWriteGrant: (caller, input) => issuePlatformWriteGrant(client, caller, input),
    completeWrite: (caller, writeId, input) => completePlatformWrite(client, caller, writeId, input),
  }
}
