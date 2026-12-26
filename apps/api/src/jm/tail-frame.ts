import { createHash } from 'node:crypto'
import { MP003_CONTRACT, type FrameRequestV2, type PlatformContext } from '../mp-003-contract.ts'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { JmError } from './errors.ts'
import type { JmFirstSegmentSource, JmTailFrameEvent, JmTailFrameState } from './types.ts'

const JM_TAIL_FRAME_MIN_WIDTH = 720
const JM_TAIL_FRAME_MIN_HEIGHT = 1280
export const JM_TAIL_FRAME_MAX_BYTES = 32 * 1024 * 1024
export const JM_TAIL_FRAME_CONTENT_TYPE = 'image/png' as const
export const JM_TAIL_FRAME_POLICY_VERSION = 1 as const
const MAX_TAIL_EVENTS = 20
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export function validatePngHeader(
  bytes: Uint8Array,
  expectedSize: { width: number; height: number },
): boolean {
  if (bytes.byteLength < 24) return false
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false
  }
  const isIhdr = bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52
  if (!isIhdr) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16, false)
  const height = view.getUint32(20, false)
  return width === expectedSize.width && height === expectedSize.height
}

export function assertTailSourceSize(size: { width: number; height: number }): void {
  if (size.width < JM_TAIL_FRAME_MIN_WIDTH || size.height < JM_TAIL_FRAME_MIN_HEIGHT) {
    throw new JmError(
      'JM_TAIL_FRAME_SOURCE_TOO_SMALL',
      `第一段实际为${size.width}×${size.height}，达不到720P尾帧要求。请导入720P首段，或点“在当前任务重新制作”从720P首段开始；不会自动重做已付费视频`,
    )
  }
}

function matchesTailSource(
  cache: NonNullable<JmTailFrameState['cache']>,
  source: JmFirstSegmentSource,
): boolean {
  return (
    cache.contentType === JM_TAIL_FRAME_CONTENT_TYPE &&
    cache.sourceVersionId === source.platformVersionId &&
    cache.sourceSha256 === source.sha256
  )
}

function hasValidTailDimensions(
  cache: NonNullable<JmTailFrameState['cache']>,
  source: JmFirstSegmentSource,
): boolean {
  return (
    cache.width === source.width &&
    cache.height === source.height &&
    cache.width >= JM_TAIL_FRAME_MIN_WIDTH &&
    cache.height >= JM_TAIL_FRAME_MIN_HEIGHT
  )
}

export type JmTailPolicyScope = {
  readonly ownerNamespace: string
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly userId: string
}

export function tailFramePolicyFingerprint(input: {
  readonly scope: JmTailPolicyScope
  readonly source: JmFirstSegmentSource
}): string {
  const { source } = input
  return policyFingerprintOf({
    schema: { cache: 'jm-tail-frame-v1', mediaContract: MP003_CONTRACT.version },
    scope: input.scope,
    media: {
      kind: 'frame-source',
      platformVersionId: source.platformVersionId,
      sha256: source.sha256,
      byteSize: source.byteSize,
      width: source.width,
      height: source.height,
      contentType: source.contentType,
    },
    model: {
      operation: 'media.frame',
      contractVersion: MP003_CONTRACT.version,
      selection: { strategy: 'tail' },
      output: { format: 'png', sizing: { mode: 'source' } },
      maxBytes: JM_TAIL_FRAME_MAX_BYTES,
    },
    timeGranularity: {
      unit: 'frame',
      contractVersion: MP003_CONTRACT.version,
      selection: 'tail',
    },
    authorizationBoundary: {
      action: 'jm.tail-frame.extract',
      state: 'active',
      authorized: true,
    },
    recipe: {
      id: 'tail-frame-v1',
      version: JM_TAIL_FRAME_POLICY_VERSION,
      contentType: JM_TAIL_FRAME_CONTENT_TYPE,
    },
  })
}

function hasPolicyFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}

function cachePolicyMatches(
  cache: NonNullable<JmTailFrameState['cache']>,
  policyFingerprint?: string,
): boolean {
  if (cache.policyVersion !== JM_TAIL_FRAME_POLICY_VERSION) return false
  if (!hasPolicyFingerprint(cache.policyFingerprint)) return false
  return policyFingerprint === undefined || cache.policyFingerprint === policyFingerprint
}

export function isTailCacheValid(
  state: JmTailFrameState | null,
  source: JmFirstSegmentSource | null,
  policyFingerprint?: string,
): boolean {
  const cache = state?.cache
  if (!cache || !source) return false
  return (
    matchesTailSource(cache, source) &&
    hasValidTailDimensions(cache, source) &&
    cache.imageSha256.length === 64 &&
    cache.platformVersionId.length > 0 &&
    cachePolicyMatches(cache, policyFingerprint)
  )
}

function tailFrameIdempotencyKey(
  taskId: string,
  source: JmFirstSegmentSource,
  policyFingerprint?: string,
): string {
  const material =
    policyFingerprint === undefined
      ? `${taskId}:${source.platformVersionId}:${source.sha256}`
      : `${taskId}:${source.platformVersionId}:${source.sha256}:${policyFingerprint}`
  const digest = createHash('sha256').update(material).digest('hex').slice(0, 32)
  return `jm-tail-${digest}`
}

export type BuildTailFrameRequestInput = {
  taskId: string
  context: PlatformContext
  source: JmFirstSegmentSource
  readGrantUrl: string
  readGrantExpiresAt: string
  writeGrantUrl: string
  writeGrantExpiresAt: string
  policyFingerprint?: string
}

export function buildTailFrameRequestV2(input: BuildTailFrameRequestInput): FrameRequestV2 {
  return {
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: input.context,
    idempotencyKey: tailFrameIdempotencyKey(input.taskId, input.source, input.policyFingerprint),
    assetVersionId: input.source.platformVersionId,
    transfer: {
      readGrants: [
        {
          role: 'source',
          url: input.readGrantUrl,
          expiresAt: input.readGrantExpiresAt,
          sha256: input.source.sha256,
          byteSize: input.source.byteSize,
          objectVersion: input.source.platformVersionId,
        },
      ],
      writeGrant: {
        url: input.writeGrantUrl,
        expiresAt: input.writeGrantExpiresAt,
        maxBytes: JM_TAIL_FRAME_MAX_BYTES,
        contentType: JM_TAIL_FRAME_CONTENT_TYPE,
      },
    },
    selection: { strategy: 'tail' },
    output: { format: 'png', sizing: { mode: 'source' } },
  }
}

export function appendTailFrameEvent(
  history: readonly JmTailFrameEvent[],
  event: JmTailFrameEvent,
): JmTailFrameEvent[] {
  return [event, ...history].slice(0, MAX_TAIL_EVENTS)
}

export function emptyTailFrameState(): JmTailFrameState {
  return {
    source: null,
    cache: null,
    invalidatedAt: null,
    invalidationReason: null,
    history: [],
  }
}

export type JmTailFrameView = {
  source: {
    file_name: string
    content_type: string
    byte_size: number
    sha256: string
    width: number
    height: number
    bound_at: string
  } | null
  cache: {
    content_type: 'image/png'
    byte_size: number
    image_sha256: string
    source_sha256: string
    width: number
    height: number
    extracted_at: string
    actual_pts: number
    time_base_numerator: number
    time_base_denominator: number
  } | null
  cache_ready: boolean
  invalidated_at: string | null
  invalidation_reason: string | null
  history: JmTailFrameEvent[]
}

function tailSourceView(source: JmFirstSegmentSource | null): JmTailFrameView['source'] {
  if (!source) return null
  return {
    file_name: source.fileName,
    content_type: source.contentType,
    byte_size: source.byteSize,
    sha256: source.sha256,
    width: source.width,
    height: source.height,
    bound_at: source.boundAt,
  }
}

function tailCacheView(cache: JmTailFrameState['cache']): JmTailFrameView['cache'] {
  if (!cache) return null
  return {
    content_type: cache.contentType,
    byte_size: cache.byteSize,
    image_sha256: cache.imageSha256,
    source_sha256: cache.sourceSha256,
    width: cache.width,
    height: cache.height,
    extracted_at: cache.extractedAt,
    actual_pts: cache.actualPts,
    time_base_numerator: cache.actualTimeBaseNumerator,
    time_base_denominator: cache.actualTimeBaseDenominator,
  }
}

export function tailFrameView(state: JmTailFrameState | null): JmTailFrameView {
  if (!state) {
    return {
      source: null,
      cache: null,
      cache_ready: false,
      invalidated_at: null,
      invalidation_reason: null,
      history: [],
    }
  }
  const cacheReady = isTailCacheValid(state, state.source)
  return {
    source: tailSourceView(state.source),
    cache: cacheReady ? tailCacheView(state.cache) : null,
    cache_ready: cacheReady,
    invalidated_at: state.invalidatedAt,
    invalidation_reason: state.invalidationReason,
    history: state.history.map((entry) => ({ ...entry })),
  }
}
