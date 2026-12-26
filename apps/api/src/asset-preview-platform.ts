import { accessFail } from './access-policy.js'
import type { PreviewRecipe } from './asset-preview-recipe.js'
import type { VersionLinkRecord } from './asset-records.js'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'
import { issuePlatformWriteGrant, type PlatformWriteGrant } from './asset-preview-write-platform.js'
import type { MediaCaller, PlatformMediaClient, SubmitOutcome } from './mp-003-client.js'
import {
  MP003_V3_CONTRACT,
  validateMediaOutputForRequest,
  type ExecutionV3,
  type LookupOutcomeV3,
  type PlatformContext,
  type ProbeResultV3,
  type ReadGrantV3,
  type TranscodeJobRequestV3,
} from './mp-003-contract.js'
import type { PreviewGeometry } from './mp-003-preview.js'
import { issueMediaReadGrant, probeMediaWithGrant, type MediaPrimitiveFailure } from './media-primitives.js'

const VIDEO_MP4 = 'video/mp4'

export type PreviewWriteGrant = {
  readonly writeId: string
  readonly url: string
  readonly expiresAt: string
  readonly maxBytes: number
  readonly contentType: typeof VIDEO_MP4
}

export type ProxyOutput = {
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly objectVersion: string
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly width: number
  readonly height: number
}

export type SubmissionOutcome =
  | { readonly kind: 'execution'; readonly executionId: string }
  | { readonly kind: 'ambiguous' }
  | {
      readonly kind: 'rejected'
      readonly status: number
      readonly code: string
      readonly retryable: boolean
      readonly conflict: boolean
    }

export type PollOutcome =
  | { readonly kind: 'terminal'; readonly execution: ExecutionV3 }
  | { readonly kind: 'timeout' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

function mediaErrorFailure(code: string, message: string, status: number, reason: string): never {
  return accessFail(code, message, status, reason)
}

const GRANT_INVALID_CODES: readonly string[] = [
  'MEDIA_GRANT_INVALID',
  'MEDIA_SOURCE_INVALID',
  'MEDIA_CONTEXT_INVALID',
  'MEDIA_OWNERSHIP_MISMATCH',
  'MEDIA_CONTRACT_UNSUPPORTED',
]

function previewGrantFailure(failure: MediaPrimitiveFailure): never {
  if (GRANT_INVALID_CODES.includes(failure.code)) {
    mediaErrorFailure(
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
      502,
      'preview_read_grant_invalid',
    )
  }
  mediaErrorFailure('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'preview_probe_unavailable')
}

function previewProbeFailure(failure: MediaPrimitiveFailure): never {
  if (failure.code === 'MEDIA_GRANT_INVALID' || failure.code === 'MEDIA_SOURCE_INVALID') {
    previewGrantFailure(failure)
  }
  if (failure.code === 'MEDIA_PROBE_REJECTED' || failure.code === 'MEDIA_GRANT_EXPIRED') {
    mediaErrorFailure(
      'PREVIEW_PROBE_FAILED',
      '素材探测失败，无法生成预览代理',
      502,
      failure.platformCode ?? failure.reason,
    )
  }
  if (failure.code === 'MEDIA_PROBE_INVALID' || failure.code === 'MEDIA_PROBE_INDETERMINATE') {
    mediaErrorFailure('PREVIEW_PROBE_INVALID', '素材探测结果无效，无法生成预览代理', 502, failure.reason)
  }
  if (failure.code === 'MEDIA_PROBE_MISMATCH') {
    mediaErrorFailure('PREVIEW_PROBE_INVALID', '素材探测结果无效，无法生成预览代理', 502, 'probe_mismatch')
  }
  mediaErrorFailure('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'preview_probe_unavailable')
}

function sourceOf(caller: PlatformCaller, link: VersionLinkRecord) {
  return {
    assetVersionId: link.platformVersionId,
    ownerNamespace: caller.ownerNamespace,
    sha256: link.sha256,
    byteSize: link.byteSize,
    objectVersion: link.platformVersionId,
  }
}

export async function sourceReadGrant(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  link: VersionLinkRecord,
): Promise<ReadGrantV3> {
  const result = await issueMediaReadGrant({
    platform,
    caller,
    source: sourceOf(caller, link),
    purpose: 'preview',
  })
  if (result.kind === 'error') previewGrantFailure(result)
  return result.readGrant
}

export async function probePreviewSource(
  platform: PlatformAssetsClient,
  media: PlatformMediaClient,
  caller: PlatformCaller,
  link: VersionLinkRecord,
  context: PlatformContext,
): Promise<{
  readonly probe: ProbeResultV3
  readonly readGrant: ReadGrantV3
  readonly geometry: PreviewGeometry
}> {
  const readGrant = await sourceReadGrant(platform, caller, link)
  const result = await probeMediaWithGrant({
    media,
    caller,
    context,
    source: sourceOf(caller, link),
    readGrant,
    requireEndConfirmed: false,
  })
  if (result.kind === 'error') previewProbeFailure(result)
  return { probe: result.probe, readGrant: result.readGrant, geometry: result.geometry }
}

export async function issuePreviewWriteGrant(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  recipe: PreviewRecipe,
): Promise<PreviewWriteGrant> {
  const grant: PlatformWriteGrant = await issuePlatformWriteGrant(platform, caller, {
    contentType: VIDEO_MP4,
    maxBytes: recipe.maxBytes,
    retentionClass: 'temp',
  })
  if (
    grant.method !== 'PUT' ||
    grant.maxBytes !== recipe.maxBytes ||
    normalizedContentType(grant.contentType) !== VIDEO_MP4 ||
    grant.expiresAt.length === 0
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'preview_write_grant_invalid')
  }
  return {
    writeId: grant.writeId,
    url: grant.url,
    expiresAt: grant.expiresAt,
    maxBytes: grant.maxBytes,
    contentType: VIDEO_MP4,
  }
}

export function transcodeRequestFor(input: {
  readonly context: PlatformContext
  readonly link: VersionLinkRecord
  readonly readGrant: ReadGrantV3
  readonly writeGrant: {
    readonly url: string
    readonly expiresAt: string
    readonly maxBytes: number
    readonly contentType: 'video/mp4'
  }
  readonly recipe: PreviewRecipe
  readonly idempotencyKey: string
}): TranscodeJobRequestV3 {
  return {
    contractVersion: MP003_V3_CONTRACT.version,
    context: input.context,
    idempotencyKey: input.idempotencyKey,
    assetVersionId: input.link.platformVersionId,
    transfer: {
      readGrants: [input.readGrant],
      writeGrant: {
        url: input.writeGrant.url,
        expiresAt: input.writeGrant.expiresAt,
        maxBytes: input.writeGrant.maxBytes,
        contentType: VIDEO_MP4,
      },
    },
    operation: 'media.transcode',
    output: {
      format: 'mp4',
      width: input.recipe.width,
      height: input.recipe.height,
      fps: input.recipe.fps,
      fit: 'contain',
    },
  }
}

function submissionOf(outcome: SubmitOutcome): SubmissionOutcome {
  if (outcome.kind === 'accepted') return { kind: 'execution', executionId: outcome.executionId }
  if (outcome.kind === 'conflict') {
    return { kind: 'rejected', status: 409, code: outcome.code, retryable: false, conflict: true }
  }
  if (outcome.kind === 'rate_limited') {
    return { kind: 'rejected', status: 429, code: 'RATE_LIMITED', retryable: true, conflict: false }
  }
  if (outcome.kind === 'rejected') {
    return {
      kind: 'rejected',
      status: outcome.status,
      code: outcome.code,
      retryable: outcome.retryable,
      conflict: false,
    }
  }
  return { kind: 'ambiguous' }
}

function lookupExecutionId(outcome: LookupOutcomeV3): string | undefined {
  return outcome.kind === 'found' ? outcome.execution.executionId : undefined
}

async function lookupOf(
  media: PlatformMediaClient,
  request: TranscodeJobRequestV3,
): Promise<LookupOutcomeV3> {
  return media.lookupJob({
    contractVersion: MP003_V3_CONTRACT.version,
    context: request.context,
    idempotencyKey: request.idempotencyKey,
    operation: request.operation,
  })
}

export async function submitTranscode(
  media: PlatformMediaClient,
  request: TranscodeJobRequestV3,
): Promise<SubmissionOutcome> {
  const first = submissionOf(await media.submitJob(request))
  if (first.kind !== 'ambiguous') return first
  const lookup = await lookupOf(media, request)
  const found = lookupExecutionId(lookup)
  if (found !== undefined) return { kind: 'execution', executionId: found }
  if (lookup.kind !== 'authoritative-not-accepted') return { kind: 'ambiguous' }
  const second = submissionOf(await media.submitJob(request))
  if (second.kind !== 'ambiguous') return second
  const confirmed = lookupExecutionId(await lookupOf(media, request))
  return confirmed === undefined ? { kind: 'ambiguous' } : { kind: 'execution', executionId: confirmed }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function succeededOrTerminal(execution: ExecutionV3): boolean {
  return execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled'
}

export async function pollTranscode(
  media: PlatformMediaClient,
  input: {
    readonly executionId: string
    readonly caller: MediaCaller
    readonly tenantId: string
    readonly waitMs: number
  },
): Promise<PollOutcome> {
  const deadline = Date.now() + input.waitMs
  for (;;) {
    const outcome = await media.getExecutionV3(input.executionId, input.caller, input.tenantId)
    if (outcome.kind === 'found' && succeededOrTerminal(outcome.execution)) {
      return { kind: 'terminal', execution: outcome.execution }
    }
    if (outcome.kind === 'not_found') {
      return { kind: 'error', status: 404, code: 'EXECUTION_NOT_FOUND', retryable: false }
    }
    if (outcome.kind === 'error' && (!outcome.retryable || Date.now() >= deadline)) {
      return { kind: 'error', status: outcome.status, code: outcome.code, retryable: outcome.retryable }
    }
    if (Date.now() >= deadline) return { kind: 'timeout' }
    await delay(25)
  }
}

export function proxyOutputOf(
  execution: ExecutionV3,
  request: TranscodeJobRequestV3,
  recipe: PreviewRecipe,
): ProxyOutput {
  const output = execution.output
  if (output === undefined) {
    mediaErrorFailure('PREVIEW_OUTPUT_INVALID', '代理生成结果不符合要求，请重试', 502, 'output_missing')
  }
  const errors = validateMediaOutputForRequest(output, request)
  const dimensionsOk = output.width === recipe.width && output.height === recipe.height
  if (errors.length > 0 || !dimensionsOk) {
    mediaErrorFailure(
      'PREVIEW_OUTPUT_INVALID',
      '代理生成结果不符合要求，请重试',
      502,
      [...errors, ...(dimensionsOk ? [] : ['dimensions_mismatch'])].join(','),
    )
  }
  return {
    sha256: output.sha256,
    byteSize: output.byteSize,
    contentType: output.contentType,
    objectVersion: output.objectVersion,
    durationPts: output.durationPts,
    timeBaseNumerator: output.timeBaseNumerator,
    timeBaseDenominator: output.timeBaseDenominator,
    width: recipe.width,
    height: recipe.height,
  }
}

export function normalizeProxyContentType(value: string): string {
  return normalizedContentType(value)
}
