import {
  MP003_V3_CONTRACT,
  type PlatformContext,
  type ProbeRequestV3,
  type ProbeResultV3,
  type ReadGrantV3,
} from './mp-003-contract.ts'
import type { ProbeOutcomeV3 } from './mp-003-client.ts'
import type { PreviewGeometry } from './mp-003-preview.ts'

export const MEDIA_PRIMITIVE_CONTRACT_VERSION = MP003_V3_CONTRACT.version
export const MEDIA_PRIMITIVE_SUPPORTED_CONTRACTS = [MEDIA_PRIMITIVE_CONTRACT_VERSION] as const

type MediaPrimitiveOperation =
  | 'media.probe'
  | 'media.frame'
  | 'media.audio-extract'
  | 'media.concat'
  | 'media.crop'
  | 'media.transcode'

export type ReservedMediaPrimitiveOperation = Exclude<MediaPrimitiveOperation, 'media.probe'>

export type MediaPrimitiveCapability = {
  readonly operation: MediaPrimitiveOperation
  readonly migrated: boolean
}

export const MEDIA_PRIMITIVE_CAPABILITIES: readonly MediaPrimitiveCapability[] = [
  { operation: 'media.probe', migrated: true },
  { operation: 'media.frame', migrated: false },
  { operation: 'media.audio-extract', migrated: false },
  { operation: 'media.concat', migrated: false },
  { operation: 'media.crop', migrated: false },
  { operation: 'media.transcode', migrated: false },
]

export type MediaPrimitiveFailureCode =
  | 'MEDIA_CONTRACT_UNSUPPORTED'
  | 'MEDIA_CONTEXT_INVALID'
  | 'MEDIA_OWNERSHIP_MISMATCH'
  | 'MEDIA_SOURCE_INVALID'
  | 'MEDIA_GRANT_INVALID'
  | 'MEDIA_GRANT_EXPIRED'
  | 'MEDIA_GRANT_UNAVAILABLE'
  | 'MEDIA_PROBE_CANCELLED'
  | 'MEDIA_PROBE_TIMEOUT'
  | 'MEDIA_PROBE_UNAVAILABLE'
  | 'MEDIA_PROBE_REJECTED'
  | 'MEDIA_PROBE_INVALID'
  | 'MEDIA_PROBE_INDETERMINATE'
  | 'MEDIA_PROBE_MISMATCH'
  | 'MEDIA_PRIMITIVE_NOT_IMPLEMENTED'

export type MediaPrimitiveFailure = {
  readonly kind: 'error'
  readonly code: MediaPrimitiveFailureCode
  readonly reason: string
  readonly status: number | null
  readonly platformCode: string | null
  readonly retryable: boolean
}

export type MediaPrimitiveFound = {
  readonly kind: 'found'
  readonly probe: ProbeResultV3
  readonly geometry: PreviewGeometry
  readonly readGrant: ReadGrantV3
}

export type MediaProbeResult = MediaPrimitiveFound | MediaPrimitiveFailure

export type MediaGrantResult =
  | { readonly kind: 'ok'; readonly readGrant: ReadGrantV3 }
  | MediaPrimitiveFailure

export type MediaGrantPurpose = 'preview' | 'transfer'

export type MediaPrimitiveCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

export type MediaPrimitiveSource = {
  readonly assetVersionId: string
  readonly ownerNamespace: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion?: string
}

export type MediaNormalizedSource = {
  readonly assetVersionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
}

export type MediaReadGrantRecord = {
  readonly url: string
  readonly method: string
  readonly expiresAt: string
  readonly purpose?: string | undefined
  readonly versionId: string
  readonly grantId?: string | undefined
}

export type MediaReadGrantIssuer = {
  issueReadGrant(
    caller: MediaPrimitiveCaller,
    versionId: string,
    purpose: MediaGrantPurpose,
  ): Promise<MediaReadGrantRecord>
}

export type MediaProbeCallOptions = {
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

type MediaProbeTransport = {
  probeMediaV3(request: ProbeRequestV3, options?: MediaProbeCallOptions): Promise<ProbeOutcomeV3>
}

export type MediaAuditEvent = {
  readonly operation: MediaPrimitiveOperation
  readonly contractVersion: string
  readonly assetVersionId: string | null
  readonly objectVersion: string | null
  readonly namespace: string | null
  readonly actorId: string | null
  readonly traceId: string | null
  readonly purpose: MediaGrantPurpose | null
  readonly outcome: 'found' | 'error'
  readonly code: string | null
  readonly reason: string | null
  readonly status: number | null
  readonly platformCode: string | null
  readonly retryable: boolean
  readonly durationMs: number
}

export type MediaAuditSink = (event: MediaAuditEvent) => void

export type IssueMediaReadGrantInput = {
  readonly platform: MediaReadGrantIssuer
  readonly caller: MediaPrimitiveCaller
  readonly source: MediaPrimitiveSource
  readonly purpose: MediaGrantPurpose
  readonly requireHttpsGrant?: boolean
  readonly now?: () => number
}

export type MediaProbeBaseInput = {
  readonly media: MediaProbeTransport
  readonly caller: MediaPrimitiveCaller
  readonly context: PlatformContext
  readonly source: MediaPrimitiveSource
  readonly contractVersion?: string
  readonly requireHttpsGrant?: boolean
  readonly requireEndConfirmed?: boolean
  readonly requireDisplayGeometryMatch?: boolean
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly now?: () => number
  readonly onAudit?: MediaAuditSink
}

export type ProbeMediaSourceInput = MediaProbeBaseInput & {
  readonly platform: MediaReadGrantIssuer
  readonly purpose: MediaGrantPurpose
}

export type ProbeMediaWithGrantInput = MediaProbeBaseInput & {
  readonly readGrant: ReadGrantV3
}

export type MediaPrimitiveFailureOptions = {
  readonly status?: number | null
  readonly platformCode?: string | null
  readonly retryable?: boolean
}

export function mediaPrimitiveFailure(
  code: MediaPrimitiveFailureCode,
  reason: string,
  options: MediaPrimitiveFailureOptions = {},
): MediaPrimitiveFailure {
  return {
    kind: 'error',
    code,
    reason,
    status: options.status ?? null,
    platformCode: options.platformCode ?? null,
    retryable: options.retryable ?? false,
  }
}

export function reservedMediaPrimitive(
  operation: ReservedMediaPrimitiveOperation,
): MediaPrimitiveFailure & { readonly operation: ReservedMediaPrimitiveOperation } {
  return {
    ...mediaPrimitiveFailure('MEDIA_PRIMITIVE_NOT_IMPLEMENTED', 'primitive_not_migrated'),
    operation,
  }
}
