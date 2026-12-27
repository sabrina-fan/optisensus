import {
  canonicalJson,
  isRecord,
  nonEmpty,
  sha256Hex,
  type MediaTime,
  type OutputSpec,
  type PlatformContext,
  type SelectionPolicy,
} from './mp-003-contract-common.ts'
import {
  requestSemanticDigestV3,
  type TrimJobRequestV32,
  type JobRequestV3,
  type LookupOutcomeV3,
} from './mp-003-contract-v3.ts'
import {
  requestSemanticDigestV31,
  type FrameSampleJobRequestV31,
  type LookupOutcomeV31,
} from './mp-003-contract-v31.ts'

export {
  canonicalJson,
  sha256Hex,
  type MediaTime,
  type OutputSizing,
  type OutputSpec,
  type PlatformContext,
  type SelectionPolicy,
} from './mp-003-contract-common.ts'
export {
  MP003_V3_2_CONTRACT,
  MP003_V3_2_SDK_LOCK,
  MP003_V3_CONTRACT,
  MP003_V3_PATHS,
  MP003_V3_SDK_LOCK,
  parseExecutionV3,
  requestSemanticDigestV3,
  type AudioExtractJobRequestV3,
  type ConcatJobRequestV3,
  type ConcatOutputV3,
  type CropJobRequestV3,
  type CropRegionV3,
  type ExecutionV3,
  type JobRequestV3,
  type LookupOutcomeV3,
  type LookupRequestV3,
  type MediaTransferSpecV3,
  type MediaV3ContentType,
  type ProbeRequestV3,
  type ProbeResultV3,
  type ReadGrantV3,
  type RenewRequestV3,
  type TranscodeJobRequestV3,
  type TrimJobRequestV32,
  type WriteGrantV3,
} from './mp-003-contract-v3.ts'
export {
  MP003_V3_1_CONTRACT,
  MP003_V3_1_PATHS,
  MP003_V3_1_SDK_LOCK,
  requestSemanticDigestV31,
  type ExecutionV31,
  type FrameBundleFrameV31,
  type FrameBundleManifestV31,
  type FrameBundleMediaOutputV31,
  type FrameSampleJobRequestV31,
  type FrameSampleOutputV31,
  type FrameSampleTransferSpecV31,
  type LookupOutcomeV31,
  type LookupRequestV31,
  type ProbeRequestV31,
  type RenewRequestV31,
} from './mp-003-contract-v31.ts'
export { parseExecutionV31, parseFrameBundleManifestV31, parseFrameBundleV31 } from './mp-003-v31-parse.ts'
export {
  validateFrameRequestV1,
  validateFrameRequestV2,
  validateOutputForRequest,
} from './mp-003-validation.ts'
export {
  validateJobRequestV3,
  validateMediaOutputForRequest,
  validateProbeRequestV3,
  validateRenewRequestV3,
} from './mp-003-validation-v3.ts'
export {
  validateFrameSampleJobRequestV31,
  validateFrameSampleProbeRequestV31,
  validateFrameSampleRenewRequestV31,
} from './mp-003-validation-v31.ts'

export const MP003_CONTRACT = {
  version: '0.2.0',
  sha256: '54a40a5cab271e0907b64db56f163aaafdd8aaa84fcad6d63450aaa039bffc7c',
} as const

export const MP003_V1_CONTRACT = {
  version: '0.1.0',
  sha256: '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512',
} as const

export const MP003_SDK_LOCK = {
  name: '@tongchong/platform-media-sdk',
  version: '0.2.0',
} as const

export const MP003_PATHS = {
  submit: '/v2/media/frame-jobs',
  submitV1: '/v1/media/frame-jobs',
  lookup: '/v2/executions/lookup',
  lookupV1: '/v1/executions/lookup',
  probe: '/v2/media/probe',
  execution: (id: string) => `/v2/executions/${encodeURIComponent(id)}`,
  executionV1: (id: string) => `/v1/executions/${encodeURIComponent(id)}`,
  cancel: (id: string) => `/v2/executions/${encodeURIComponent(id)}/cancel`,
  cancelV1: (id: string) => `/v1/executions/${encodeURIComponent(id)}/cancel`,
  renew: (id: string) => `/v2/executions/${encodeURIComponent(id)}/renew`,
  usage: (usageId: string) => `/v2/usage/${encodeURIComponent(usageId)}`,
  events: (id: string, after = 0) => `/v2/executions/${encodeURIComponent(id)}/events?after=${after}`,
} as const

type ReadGrant = {
  readonly role: 'source'
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
}

type WriteGrant = {
  readonly url: string
  readonly expiresAt: string
  readonly maxBytes: number
  readonly contentType: 'image/jpeg' | 'image/png'
}

export type FrameRequestV2 = {
  readonly contractVersion: '0.2.0'
  readonly operation: 'media.frame'
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly transfer: {
    readonly readGrants: readonly [ReadGrant]
    readonly writeGrant: WriteGrant
  }
  readonly selection: SelectionPolicy
  readonly output: OutputSpec
}

export type LookupRequestV2 = {
  readonly contractVersion: '0.2.0'
  readonly operation: 'media.frame'
  readonly context: PlatformContext
  readonly idempotencyKey: string
}

export type ExecutionV2 = {
  readonly executionId: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly progress: number
  readonly usageId: string
  readonly assetVersionId: string
  readonly output?: {
    readonly byteSize: number
    readonly sha256: string
    readonly contentType: string
    readonly actual: MediaTime
    readonly frameInterval?: {
      readonly index: number
      readonly firstPts: number
      readonly endPts: number
    }
    readonly sourceObjectVersion: string
    readonly objectVersion: string
    readonly width: number
    readonly height: number
  }
  readonly error?: { readonly code: string; readonly traceId: string; readonly retryable: boolean }
}

export type PlatformEvent = {
  readonly seq: number
  readonly type: string
  readonly attemptId: string | null
  readonly payload: Record<string, unknown>
  readonly createdAt: string
}

export type LookupOutcome =
  | { readonly kind: 'found'; readonly execution: ExecutionV2 }
  | { readonly kind: 'authoritative-not-accepted'; readonly status: 204; readonly mayAutoResubmit: true }
  | { readonly kind: 'not-found'; readonly status: 404; readonly mayAutoResubmit: false }
  | { readonly kind: 'unknown'; readonly mayAutoResubmit: false }
  | { readonly kind: 'invalid'; readonly mayAutoResubmit: false }

export type LookupAction =
  | { readonly action: 'adopt'; readonly executionId: string }
  | { readonly action: 'resubmit-original-key' }
  | {
      readonly action: 'manual-review'
      readonly reason: 'lookup-404' | 'timeout-or-unavailable' | 'invalid-response'
    }

export function nextActionForLookup(
  outcome: LookupOutcome | LookupOutcomeV3 | LookupOutcomeV31,
): LookupAction {
  if (outcome.kind === 'found') return { action: 'adopt', executionId: outcome.execution.executionId }
  if (outcome.kind === 'authoritative-not-accepted') return { action: 'resubmit-original-key' }
  if (outcome.kind === 'not-found') return { action: 'manual-review', reason: 'lookup-404' }
  if (outcome.kind === 'unknown') return { action: 'manual-review', reason: 'timeout-or-unavailable' }
  return { action: 'manual-review', reason: 'invalid-response' }
}

export function requestSemanticDigest(
  request: FrameRequestV2 | JobRequestV3 | TrimJobRequestV32 | FrameSampleJobRequestV31,
): string {
  if (request.operation === 'media.frame-sample') return requestSemanticDigestV31(request)
  if (request.operation !== 'media.frame') return requestSemanticDigestV3(request)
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
    selection: request.selection,
    output: request.output,
    source: {
      objectVersion: request.transfer.readGrants[0].objectVersion,
      sha256: request.transfer.readGrants[0].sha256,
      byteSize: request.transfer.readGrants[0].byteSize,
    },
    write: {
      contentType: request.transfer.writeGrant.contentType,
      maxBytes: request.transfer.writeGrant.maxBytes,
    },
  }
  return sha256Hex(canonicalJson(semantic))
}

export function parseExecutionV2(value: unknown): ExecutionV2 | undefined {
  if (!isRecord(value)) return undefined
  if (
    !nonEmpty(value.executionId) ||
    !nonEmpty(value.usageId) ||
    !nonEmpty(value.assetVersionId) ||
    typeof value.status !== 'string' ||
    !['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(value.status) ||
    typeof value.progress !== 'number' ||
    !Number.isFinite(value.progress)
  )
    return undefined
  return value as unknown as ExecutionV2
}
