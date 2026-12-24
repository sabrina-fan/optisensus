import { createHash } from 'node:crypto'

export const MP003_CONTRACT = {
  version: '0.2.0',
  sha256: '97467f87eb4a45a77b3598fcf4c6e6db12075eeeddd0bfad318ad244e69e7a0c',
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

export type PlatformContext = {
  readonly clientId: string
  readonly environment: string
  readonly tenantId: string
  readonly namespace: string
  readonly actorId: string
  readonly traceId: string
}

export type MediaTime = {
  readonly pts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}

export type SelectionPolicy =
  | { readonly strategy: 'timestamp'; readonly point: MediaTime }
  | { readonly strategy: 'head' }
  | { readonly strategy: 'tail' }

export type OutputSizing =
  | { readonly mode: 'long-edge'; readonly maxLongEdge: number }
  | { readonly mode: 'box'; readonly maxWidth: number; readonly maxHeight: number }
  | { readonly mode: 'source' }

export type OutputSpec = {
  readonly format: 'jpeg' | 'png'
  readonly sizing: OutputSizing
  readonly quality?: number
}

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

export function nextActionForLookup(outcome: LookupOutcome): LookupAction {
  if (outcome.kind === 'found') return { action: 'adopt', executionId: outcome.execution.executionId }
  if (outcome.kind === 'authoritative-not-accepted') return { action: 'resubmit-original-key' }
  if (outcome.kind === 'not-found') return { action: 'manual-review', reason: 'lookup-404' }
  if (outcome.kind === 'unknown') return { action: 'manual-review', reason: 'timeout-or-unavailable' }
  return { action: 'manual-review', reason: 'invalid-response' }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export {
  validateFrameRequestV1,
  validateFrameRequestV2,
  validateOutputForRequest,
} from './mp-003-validation.ts'

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    )
  }
  return value
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function requestSemanticDigest(request: FrameRequestV2): string {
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
