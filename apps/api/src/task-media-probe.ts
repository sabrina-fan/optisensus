import type { PlatformContext, ReadGrantV3 } from './mp-003-contract.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { PlatformMediaClient } from './mp-003-client.js'
import type { ProbeOutcomeV3 } from './mp-003-client-support.js'
import type { ServiceJwtConfig } from './identity-config.js'
import {
  probeMediaSource,
  probeMediaWithGrant,
  type MediaGrantPurpose,
  type MediaPrimitiveCaller,
  type MediaProbeResult,
} from './media-primitives.js'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'

export type TaskProbeTarget = {
  readonly ownerNamespace: string
  readonly userId: string
  readonly traceId: string
}

export type TaskProbeConfig = {
  readonly clientId: string
  readonly environment?: string | undefined
  readonly tenantId: string
}

export type TaskProbeSourceInput = TaskProbeTarget & {
  readonly assetVersionId: string
  readonly source: ReadGrantV3
}

export type TaskProbeVersionInput = TaskProbeTarget & {
  readonly assetVersionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
  readonly purpose?: MediaGrantPurpose
}

export type TaskContextSource = {
  readonly ownerNamespace: string
  readonly createdByUserId: string
}

export function taskAssetsClient(config: ServiceJwtConfig | undefined): PlatformAssetsClient {
  return new PlatformAssetsClient(resolveApiConfig(process.env).platform, config)
}

export function taskMediaClient(config: ServiceJwtConfig, caller: MediaPrimitiveCaller): PlatformMediaClient {
  const platform = resolveApiConfig(process.env).platform
  const scopes = [...new Set([...config.scope.split(/\s+/u), 'media.execute', 'media.worker'])].filter(
    (scope) => scope.length > 0,
  )
  return new PlatformMediaClient({
    baseUrl: platform.baseUrl,
    timeoutMs: platformRequestTimeoutMs(platform),
    authorization: () =>
      createServiceToken(config, {
        ownerNamespace: caller.ownerNamespace,
        actorId: caller.actorId,
        scope: scopes.join(' '),
      }).token,
  })
}

export function taskContextOf(
  config: TaskProbeConfig,
  task: TaskContextSource,
  traceId: string,
): PlatformContext {
  return taskProbeContext(config, {
    ownerNamespace: task.ownerNamespace,
    userId: task.createdByUserId,
    traceId,
  })
}

export function taskProbeContext(config: TaskProbeConfig, target: TaskProbeTarget): PlatformContext {
  return {
    clientId: config.clientId,
    environment: config.environment ?? '',
    tenantId: config.tenantId,
    namespace: target.ownerNamespace,
    actorId: target.userId,
    traceId: target.traceId,
  }
}

function probeOutcomeOf(result: MediaProbeResult): ProbeOutcomeV3 {
  if (result.kind === 'found') return { kind: 'found', value: result.probe }
  return {
    kind: 'error',
    status: result.status,
    code: result.platformCode ?? result.code,
    retryable: result.retryable,
  }
}

export async function probeTaskSource(input: {
  readonly media: PlatformMediaClient
  readonly caller: MediaPrimitiveCaller
  readonly context: PlatformContext
  readonly assetVersionId: string
  readonly readGrant: ReadGrantV3
}): Promise<ProbeOutcomeV3> {
  const result = await probeMediaWithGrant({
    media: input.media,
    caller: input.caller,
    context: input.context,
    source: {
      assetVersionId: input.assetVersionId,
      ownerNamespace: input.caller.ownerNamespace,
      sha256: input.readGrant.sha256,
      byteSize: input.readGrant.byteSize,
      objectVersion: input.readGrant.objectVersion,
    },
    readGrant: input.readGrant,
    requireEndConfirmed: false,
    requireDisplayGeometryMatch: false,
  })
  return probeOutcomeOf(result)
}

export async function probeTaskVersion(input: {
  readonly platform: PlatformAssetsClient
  readonly media: PlatformMediaClient
  readonly caller: MediaPrimitiveCaller
  readonly context: PlatformContext
  readonly assetVersionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
  readonly purpose?: MediaGrantPurpose
}): Promise<ProbeOutcomeV3> {
  const result = await probeMediaSource({
    platform: input.platform,
    media: input.media,
    caller: input.caller,
    context: input.context,
    source: {
      assetVersionId: input.assetVersionId,
      ownerNamespace: input.caller.ownerNamespace,
      sha256: input.sha256,
      byteSize: input.byteSize,
      objectVersion: input.objectVersion,
    },
    purpose: input.purpose ?? 'transfer',
    requireEndConfirmed: false,
    requireDisplayGeometryMatch: false,
  })
  return probeOutcomeOf(result)
}
