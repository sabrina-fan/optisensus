import { hasExactKeys, intInRange } from './mp-003-validation-common.ts'
import { validMediaOutputV3 } from './mp-003-output-v3.ts'
import {
  canonicalJson,
  isRecord,
  nonEmpty,
  sha256Hex,
  type PlatformContext,
} from './mp-003-contract-common.ts'

export const MP003_V3_CONTRACT = {
  version: '0.3.0',
  sha256: '63b00cb58051b0380c4f8ec7b8ddc0b1077ded0b954e419507e2657eaf86e6b6',
} as const

export const MP003_V3_SDK_LOCK = {
  name: '@tongchong/platform-media-sdk',
  version: '0.3.0',
} as const

export const MP003_V3_2_CONTRACT = {
  version: '0.3.2',
  sha256: '783f68ebdacea08145d08e18177f8d279d93fdd1c5bf04b3653c325dad9f8f93',
} as const

export const MP003_V3_2_SDK_LOCK = {
  name: MP003_V3_SDK_LOCK.name,
  version: MP003_V3_2_CONTRACT.version,
} as const

type ContractVersionV3 = '0.3.0' | '0.3.1' | typeof MP003_V3_2_CONTRACT.version

export const MP003_V3_PATHS = {
  submit: '/v3/media/jobs',
  lookup: '/v3/executions/lookup',
  probe: '/v3/media/probe',
  execution: (id: string) => `/v3/executions/${encodeURIComponent(id)}`,
  cancel: (id: string) => `/v3/executions/${encodeURIComponent(id)}/cancel`,
  renew: (id: string) => `/v3/executions/${encodeURIComponent(id)}/renew`,
  usage: (usageId: string) => `/v3/usage/${encodeURIComponent(usageId)}`,
} as const

type MediaV3Operation = 'media.audio-extract' | 'media.crop' | 'media.transcode' | 'media.concat'
export type MediaV3ContentType = 'video/mp4' | 'audio/mp4' | 'audio/wav'

export type ReadGrantV3 = {
  readonly role: 'source'
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
}

export type WriteGrantV3 = {
  readonly url: string
  readonly expiresAt: string
  readonly maxBytes: number
  readonly contentType: MediaV3ContentType
}

export type MediaTransferSpecV3 = {
  readonly readGrants: readonly ReadGrantV3[]
  readonly writeGrant: WriteGrantV3
}

type AudioExtractOutputV3 = {
  readonly format: 'm4a' | 'wav'
  readonly sampleRate?: number
  readonly channels?: 1 | 2
  readonly bitrateKbps?: number
}

export type CropRegionV3 = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

type CropOutputV3 = {
  readonly format: 'mp4'
  readonly region: CropRegionV3
}

type TranscodeOutputV3 = {
  readonly format: 'mp4'
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly fit?: 'contain' | 'stretch'
}

export type ConcatOutputV3 =
  | { readonly mode: 'copy'; readonly format: 'mp4' }
  | {
      readonly mode: 'transcode'
      readonly format: 'mp4'
      readonly width: number
      readonly height: number
      readonly fps: number
      readonly fit?: 'contain' | 'stretch'
      readonly crop?: CropRegionV3
    }

type JobRequestBaseV3 = {
  readonly contractVersion: ContractVersionV3
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly transfer: MediaTransferSpecV3
}

export type AudioExtractJobRequestV3 = JobRequestBaseV3 & {
  readonly operation: 'media.audio-extract'
  readonly output: AudioExtractOutputV3
}

export type CropJobRequestV3 = JobRequestBaseV3 & {
  readonly operation: 'media.crop'
  readonly output: CropOutputV3
}

export type TranscodeJobRequestV3 = JobRequestBaseV3 & {
  readonly operation: 'media.transcode'
  readonly output: TranscodeOutputV3
}

export type ConcatJobRequestV3 = JobRequestBaseV3 & {
  readonly operation: 'media.concat'
  readonly output: ConcatOutputV3
}

export type TrimJobRequestV32 = JobRequestBaseV3 & {
  readonly contractVersion: '0.3.2'
  readonly operation: 'media.trim'
  readonly output: { readonly format: 'mp4' | 'wav'; readonly startMs: number; readonly endMs: number }
}

export type JobRequestV3 =
  | AudioExtractJobRequestV3
  | CropJobRequestV3
  | TranscodeJobRequestV3
  | ConcatJobRequestV3

export type LookupRequestV3 = Pick<JobRequestBaseV3, 'context' | 'idempotencyKey'> &
  (
    | { readonly contractVersion: ContractVersionV3; readonly operation: MediaV3Operation }
    | Pick<TrimJobRequestV32, 'contractVersion' | 'operation'>
  )

export type ProbeRequestV3 = {
  readonly contractVersion: ContractVersionV3
  readonly context: PlatformContext
  readonly assetVersionId: string
  readonly source: ReadGrantV3
}

export type ProbeResultV3 = {
  readonly assetVersionId: string
  readonly sourceObjectVersion: string
  readonly width: number
  readonly height: number
  readonly codedWidth: number
  readonly codedHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
  readonly endConfirmed: boolean
  readonly endReason?: string
  readonly hasAudio: boolean
  readonly videoCodec: string
  readonly audioCodec?: string
  readonly formatName: string
}

export type RenewRequestV3 = {
  readonly contractVersion: ContractVersionV3
  readonly context: PlatformContext
  readonly transfer: MediaTransferSpecV3
}

type MediaOutputV3 = {
  readonly byteSize: number
  readonly sha256: string
  readonly contentType: MediaV3ContentType
  readonly objectVersion: string
  readonly sourceObjectVersions: readonly string[]
  readonly format: 'mp4' | 'm4a' | 'wav'
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly width?: number
  readonly height?: number
}

export type ExecutionV3 = {
  readonly executionId: string
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  readonly progress: number
  readonly usageId: string
  readonly assetVersionId: string
  readonly output?: MediaOutputV3
  readonly error?: { readonly code: string; readonly traceId: string; readonly retryable: boolean }
}

export type LookupOutcomeV3 =
  | { readonly kind: 'found'; readonly execution: ExecutionV3 }
  | { readonly kind: 'authoritative-not-accepted'; readonly status: 204; readonly mayAutoResubmit: true }
  | { readonly kind: 'not-found'; readonly status: 404; readonly mayAutoResubmit: false }
  | { readonly kind: 'unknown'; readonly mayAutoResubmit: false }
  | { readonly kind: 'invalid'; readonly mayAutoResubmit: false }

function pickDefined(output: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of keys) {
    if (output[key] !== undefined) result[key] = output[key]
  }
  return result
}

function normalizeV3Transcode(output: Record<string, unknown>, withMode: boolean): unknown {
  const result: Record<string, unknown> = {
    format: output.format,
    width: output.width,
    height: output.height,
    fps: output.fps,
    fit: output.fit ?? 'contain',
  }
  if (withMode) result.mode = 'transcode'
  if (output.crop !== undefined) result.crop = output.crop
  return result
}

function normalizeV3Output(output: unknown): unknown {
  if (!isRecord(output)) return output
  const format = output.format
  if (format === 'm4a' || format === 'wav') {
    return { format, ...pickDefined(output, ['sampleRate', 'channels', 'bitrateKbps']) }
  }
  if (output.region !== undefined) return { format, region: output.region }
  if (output.mode === 'copy') return { mode: 'copy', format }
  if (output.mode === 'transcode') return normalizeV3Transcode(output, true)
  return normalizeV3Transcode(output, false)
}

export function requestSemanticDigestV3(request: JobRequestV3 | TrimJobRequestV32): string {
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
    output: request.operation === 'media.trim' ? request.output : normalizeV3Output(request.output),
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

function validExecutionStatus(value: unknown): boolean {
  return (
    typeof value === 'string' && ['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(value)
  )
}

function validExecutionFields(value: Record<string, unknown>): boolean {
  return (
    nonEmpty(value.executionId) &&
    nonEmpty(value.usageId) &&
    nonEmpty(value.assetVersionId) &&
    validExecutionStatus(value.status) &&
    intInRange(value.progress, 0, 100)
  )
}

function validExecutionProblem(error: unknown): boolean {
  return (
    isRecord(error) &&
    hasExactKeys(error, ['code', 'traceId', 'retryable']) &&
    nonEmpty(error.code) &&
    nonEmpty(error.traceId) &&
    typeof error.retryable === 'boolean'
  )
}

function validExecutionShape(value: Record<string, unknown>): boolean {
  const keys = ['executionId', 'usageId', 'assetVersionId', 'status', 'progress']
  if (value.status === 'succeeded') {
    return (
      value.progress === 100 && hasExactKeys(value, [...keys, 'output']) && validMediaOutputV3(value.output)
    )
  }
  if (value.status === 'failed')
    return hasExactKeys(value, [...keys, 'error']) && validExecutionProblem(value.error)
  return hasExactKeys(value, keys)
}

export function parseExecutionV3(value: unknown): ExecutionV3 | undefined {
  if (!isRecord(value) || !validExecutionFields(value) || !validExecutionShape(value)) return undefined
  return value as unknown as ExecutionV3
}
