import { canonicalJson, sha256Hex, type PlatformContext } from './mp-003-contract-common.ts'
import type { ReadGrantV3 } from './mp-003-contract-v3.ts'

export const MP003_V3_1_CONTRACT = {
  version: '0.3.1',
  sha256: '8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9',
} as const

export const MP003_V3_1_SDK_LOCK = {
  name: '@tongchong/platform-media-sdk',
  version: '0.3.1',
} as const

export const MP003_V3_1_PATHS = {
  submit: '/v3/media/jobs',
  lookup: '/v3/executions/lookup',
  probe: '/v3/media/probe',
  execution: (id: string) => `/v3/executions/${encodeURIComponent(id)}`,
  cancel: (id: string) => `/v3/executions/${encodeURIComponent(id)}/cancel`,
  renew: (id: string) => `/v3/executions/${encodeURIComponent(id)}/renew`,
  usage: (usageId: string) => `/v3/usage/${encodeURIComponent(usageId)}`,
} as const

type FrameSampleCutDetectionV31 = {
  readonly rate: number
  readonly size: number
  readonly threshold: number
}

export type FrameSampleOutputV31 = {
  readonly format: 'frame-bundle'
  readonly startMs: number
  readonly endMs: number
  readonly windowMs: number
  readonly minIntervalMs: number
  readonly maxFrames: number
  readonly maxEdge: number
  readonly quality: number
  readonly cutDetection?: FrameSampleCutDetectionV31
}

type FrameSampleReadGrantV31 = ReadGrantV3

type FrameSampleWriteGrantV31 = {
  readonly url: string
  readonly expiresAt: string
  readonly maxBytes: number
  readonly contentType: 'application/octet-stream'
}

export type FrameSampleTransferSpecV31 = {
  readonly readGrants: readonly [FrameSampleReadGrantV31]
  readonly writeGrant: FrameSampleWriteGrantV31
}

export type FrameSampleJobRequestV31 = {
  readonly contractVersion: '0.3.1'
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly transfer: FrameSampleTransferSpecV31
  readonly output: FrameSampleOutputV31
  readonly operation: 'media.frame-sample'
}

export type LookupRequestV31 = {
  readonly contractVersion: '0.3.1'
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly operation: 'media.frame-sample'
}

export type ProbeRequestV31 = {
  readonly contractVersion: '0.3.1'
  readonly context: PlatformContext
  readonly assetVersionId: string
  readonly source: FrameSampleReadGrantV31
}

export type RenewRequestV31 = {
  readonly contractVersion: '0.3.1'
  readonly context: PlatformContext
  readonly transfer: FrameSampleTransferSpecV31
}

export type FrameBundleFrameV31 = {
  readonly frameNumber: number
  readonly timestampMs: number
  readonly pts: number
  readonly offset: number
  readonly length: number
  readonly sha256: string
}

type FrameBundleCutV31 = {
  readonly at: number
  readonly score: number
}

export type FrameBundleManifestV31 = {
  readonly version: 1
  readonly firstPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frames: readonly FrameBundleFrameV31[]
  readonly cuts: readonly FrameBundleCutV31[]
}

export type FrameBundleMediaOutputV31 = {
  readonly byteSize: number
  readonly sha256: string
  readonly contentType: 'application/octet-stream'
  readonly objectVersion: string
  readonly sourceObjectVersions: readonly [string]
  readonly format: 'frame-bundle'
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}

export type ExecutionV31 = {
  readonly executionId: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly progress: number
  readonly usageId: string
  readonly assetVersionId: string
  readonly output?: FrameBundleMediaOutputV31
  readonly error?: { readonly code: string; readonly traceId: string; readonly retryable: boolean }
}

export type LookupOutcomeV31 =
  | { readonly kind: 'found'; readonly execution: ExecutionV31 }
  | { readonly kind: 'authoritative-not-accepted'; readonly status: 204; readonly mayAutoResubmit: true }
  | { readonly kind: 'not-found'; readonly status: 404; readonly mayAutoResubmit: false }
  | { readonly kind: 'unknown'; readonly mayAutoResubmit: false }
  | { readonly kind: 'invalid'; readonly mayAutoResubmit: false }

export type ParsedFrameBundleV31 = {
  readonly manifest: FrameBundleManifestV31
  readonly jpegs: readonly Buffer[]
}

export const FRAME_BUNDLE_MAX_BYTES = 64 * 1024 * 1024

function normalizeFrameSampleOutputV31(output: FrameSampleOutputV31): Record<string, unknown> {
  const normalized: Record<string, unknown> = {
    format: output.format,
    startMs: output.startMs,
    endMs: output.endMs,
    windowMs: output.windowMs,
    minIntervalMs: output.minIntervalMs,
    maxFrames: output.maxFrames,
    maxEdge: output.maxEdge,
    quality: output.quality,
  }
  if (output.cutDetection !== undefined) {
    normalized.cutDetection = {
      rate: output.cutDetection.rate,
      size: output.cutDetection.size,
      threshold: output.cutDetection.threshold,
    }
  }
  return normalized
}

export function requestSemanticDigestV31(request: FrameSampleJobRequestV31): string {
  const semantic = {
    contractVersion: request.contractVersion,
    operation: request.operation,
    assetVersionId: request.assetVersionId,
    context: {
      clientId: request.context.clientId,
      environment: request.context.environment,
      tenantId: request.context.tenantId,
      namespace: request.context.namespace,
      actorId: request.context.actorId,
    },
    output: normalizeFrameSampleOutputV31(request.output),
    sources: request.transfer.readGrants.map((source) => ({
      objectVersion: source.objectVersion,
      sha256: source.sha256,
      byteSize: source.byteSize,
    })),
    write: {
      contentType: request.transfer.writeGrant.contentType,
      maxBytes: request.transfer.writeGrant.maxBytes,
    },
  }
  return sha256Hex(canonicalJson(semantic))
}

export function frameBundleMaxBytes(): number {
  return FRAME_BUNDLE_MAX_BYTES
}
