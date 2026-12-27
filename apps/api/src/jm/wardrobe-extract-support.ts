import { randomUUID } from 'node:crypto'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { JmError } from './errors.js'
import {
  MP003_CONTRACT,
  validateOutputForRequest,
  type ExecutionV2,
  type FrameRequestV2,
} from '../mp-003-contract.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import { normalizedContentType } from './policy.js'
import {
  segmentDependency,
  WARDROBE_LOW_QUALITY_MESSAGE,
  type CropRegion,
  type WardrobeRegionResult,
} from './reference-policy.js'
import type { GeneratedVersionUpload } from './reference-platform.js'
import type { JmWardrobeExtractionRecord } from './reference-types.js'
import { extractionResponse, firstSegmentWardrobeState } from './reference-views.js'
import { JM_TAIL_FRAME_CONTENT_TYPE } from './tail-frame.js'
import type { JmFirstSegmentSource, JmTaskRecord } from './types.js'

const WARDROBE_POLL_WAIT_MS = 10_000
const WARDROBE_POLL_INTERVAL_MS = 25
export const WARDROBE_FILE_NAME = '首段上衣参考.png'
const LOW_QUALITY_CODE_PATTERN = /LOW_QUALITY|LOW_RES|TOO_SMALL|NO_PERSON|BLUR|UNCLEAR/iu

export type WardrobeRegionOk = Extract<WardrobeRegionResult, { ok: true }> & { sampleMs?: number }

export type WardrobeResultInput = {
  task: JmTaskRecord
  cacheHit: boolean
  extraction: JmWardrobeExtractionRecord | null
  usedIndexes: number[]
  frozenAffectedIndexes: number[]
  staleIndexes: number[]
  unchangedIndexes: number[]
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function pollWardrobeExecution(
  deps: JmOperationDeps,
  context: JmProjectContext,
  executionId: string,
): Promise<ExecutionV2> {
  const caller = {
    ownerNamespace: context.scope.ownerNamespace,
    actorId: context.userId,
    traceId: deps.traceId,
  }
  const deadline = Date.now() + WARDROBE_POLL_WAIT_MS
  for (;;) {
    const outcome = await deps.media.getExecution(executionId, caller, deps.tenantId)
    if (outcome.kind === 'found') {
      const { status } = outcome.execution
      if (status === 'succeeded' || status === 'failed' || status === 'cancelled') return outcome.execution
    } else if (outcome.kind === 'not_found') {
      throw new JmError('JM_WARDROBE_FAILED', '首段上衣提取任务不存在或已过期')
    } else if (!outcome.retryable || Date.now() >= deadline) {
      throw new JmError('JM_WARDROBE_FAILED', `首段上衣提取失败：${outcome.code}`)
    }
    if (Date.now() >= deadline) throw new JmError('JM_WARDROBE_FAILED', '首段上衣提取超时，请稍后重试')
    await delay(WARDROBE_POLL_INTERVAL_MS)
  }
}

export function buildWardrobeRequest(input: {
  sampleMs: number | undefined
  context: ReturnType<JmOperationDeps['mediaContextFor']>
  source: JmFirstSegmentSource
  readGrant: { url: string; expiresAt: string }
  writeGrant: { url: string; expiresAt: string; maxBytes: number; contentType: string }
}): FrameRequestV2 {
  return {
    contractVersion: MP003_CONTRACT.version,
    operation: 'media.frame',
    context: input.context,
    idempotencyKey: `jm-wardrobe-${randomUUID()}`,
    assetVersionId: input.source.platformVersionId,
    transfer: {
      readGrants: [
        {
          role: 'source',
          url: input.readGrant.url,
          expiresAt: input.readGrant.expiresAt,
          sha256: input.source.sha256,
          byteSize: input.source.byteSize,
          objectVersion: input.source.platformVersionId,
        },
      ],
      writeGrant: {
        url: input.writeGrant.url,
        expiresAt: input.writeGrant.expiresAt,
        maxBytes: input.writeGrant.maxBytes,
        contentType: 'image/png',
      },
    },
    selection:
      input.sampleMs === undefined
        ? { strategy: 'head' }
        : {
            strategy: 'timestamp',
            point: { pts: input.sampleMs, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
          },
    output: { format: 'png', sizing: { mode: 'source' } },
  }
}

export function validateExtractionOutput(
  execution: ExecutionV2,
  request: FrameRequestV2,
  source: JmFirstSegmentSource,
): NonNullable<ExecutionV2['output']> {
  if (execution.status !== 'succeeded' || !execution.output) {
    const code = execution.error?.code ?? execution.status
    if (LOW_QUALITY_CODE_PATTERN.test(code)) {
      throw new JmError('JM_WARDROBE_LOW_QUALITY', WARDROBE_LOW_QUALITY_MESSAGE)
    }
    throw new JmError('JM_WARDROBE_FAILED', `首段上衣提取失败：${code}`)
  }
  const output = execution.output
  const errors = validateOutputForRequest(output, request, { width: source.width, height: source.height })
  if (errors.length > 0) {
    throw new JmError('JM_WARDROBE_FAILED', `首段上衣输出校验失败：${errors.join(',')}`)
  }
  if (normalizedContentType(output.contentType) !== JM_TAIL_FRAME_CONTENT_TYPE) {
    throw new JmError('JM_WARDROBE_FAILED', '首段上衣参考必须是 PNG 图片')
  }
  return output
}

export async function cropAndScalePng(
  bytes: Buffer,
  region: CropRegion,
  outputWidth: number,
  outputHeight: number,
): Promise<Buffer> {
  const image = await loadImage(bytes)
  const canvas = createCanvas(outputWidth, outputHeight)
  const context = canvas.getContext('2d')
  context.clearRect(0, 0, outputWidth, outputHeight)
  context.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, outputWidth, outputHeight)
  return canvas.toBuffer('image/png')
}

function recordMatchesScope(
  record: JmWardrobeExtractionRecord,
  context: JmProjectContext,
  source: JmFirstSegmentSource,
): boolean {
  return (
    record.userId === context.userId &&
    record.workspaceId === context.scope.workspaceId &&
    record.ownerNamespace === context.scope.ownerNamespace &&
    record.workbench === context.scope.workbench &&
    record.projectId === context.scope.projectId &&
    record.sourceSha256 === source.sha256
  )
}

function cropRegionMatches(
  record: JmWardrobeExtractionRecord,
  cropVersion: string,
  region: CropRegion,
): boolean {
  return (
    record.cropVersion === cropVersion &&
    record.cropRegion.x === region.x &&
    record.cropRegion.y === region.y &&
    record.cropRegion.width === region.width &&
    record.cropRegion.height === region.height
  )
}

export function cacheRecordUsable(
  record: JmWardrobeExtractionRecord,
  context: JmProjectContext,
  source: JmFirstSegmentSource,
  cropVersion: string,
  region: CropRegion,
): boolean {
  return recordMatchesScope(record, context, source) && cropRegionMatches(record, cropVersion, region)
}

function wardrobeDependencyOutdated(
  old: Record<string, unknown> | null,
  extractionId: string,
  sourceSha256: string,
  platformVersionId: string,
): boolean {
  return (
    old === null ||
    old.extraction_id !== extractionId ||
    old.source_sha256 !== sourceSha256 ||
    old.platform_version_id !== platformVersionId ||
    old.stale === true
  )
}

export function needsWardrobeUpdate(input: {
  currentSegments: readonly Record<string, unknown>[]
  planSegments: readonly Record<string, unknown>[]
  usedIndexes: readonly number[]
  extractionId: string
  sourceSha256: string
  platformVersionId: string
}): boolean {
  return input.usedIndexes.some((index) => {
    const next = segmentDependency(input.planSegments[index] as never, 'first_segment_wardrobe')
    if (next === null) return true
    const old = segmentDependency(input.currentSegments[index] as never, 'first_segment_wardrobe')
    return wardrobeDependencyOutdated(old, input.extractionId, input.sourceSha256, input.platformVersionId)
  })
}

export function staleWardrobeIndexes(
  segments: readonly Record<string, unknown>[],
  usedIndexes: readonly number[],
): number[] {
  return usedIndexes.filter(
    (index) => segmentDependency(segments[index] as never, 'first_segment_wardrobe')?.stale === true,
  )
}

export function buildWardrobeRecord(input: {
  context: JmProjectContext
  taskId: string
  source: JmFirstSegmentSource
  regionResult: WardrobeRegionOk
  region: CropRegion
  cacheKey: string
  cropVersion: string
  extractionId: string
  platformVersionId: string
  holderId: string
  uploaded: GeneratedVersionUpload
  executionId: string
  nowIso: string
}): JmWardrobeExtractionRecord {
  return {
    id: input.extractionId,
    cacheKey: input.cacheKey,
    taskId: input.taskId,
    workspaceId: input.context.scope.workspaceId,
    ownerNamespace: input.context.scope.ownerNamespace,
    workbench: input.context.scope.workbench,
    projectId: input.context.scope.projectId,
    userId: input.context.userId,
    sourceVersionId: input.source.platformVersionId,
    sourceSha256: input.source.sha256,
    cropVersion: input.cropVersion,
    cropRegion: input.region,
    platformVersionId: input.platformVersionId,
    holderId: input.holderId,
    imageSha256: input.uploaded.sha256,
    byteSize: input.uploaded.byteSize,
    width: input.regionResult.outputWidth,
    height: input.regionResult.outputHeight,
    quality: {
      ...(input.regionResult.sampleMs === undefined
        ? {}
        : { sample_ms: input.regionResult.sampleMs, method: 'face-shirt-v1' }),
      frame_width: input.source.width,
      frame_height: input.source.height,
      output_width: input.regionResult.outputWidth,
      output_height: input.regionResult.outputHeight,
      scale: input.regionResult.scale,
    },
    executionId: input.executionId,
    extractedAt: input.nowIso,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  }
}

export async function wardrobeResultOf(
  deps: JmOperationDeps,
  context: JmProjectContext,
  result: WardrobeResultInput,
): Promise<Record<string, unknown>> {
  return {
    task_id: result.task.id,
    task_version: result.task.version,
    cache_hit: result.cacheHit,
    extraction: result.extraction ? extractionResponse(result.extraction) : null,
    first_segment_wardrobe: await firstSegmentWardrobeState(deps.store, result.task, context.scope),
    used_segment_indexes: result.usedIndexes,
    frozen_affected_indexes: result.frozenAffectedIndexes,
    stale_segment_indexes: result.staleIndexes,
    unchanged_segment_indexes: result.unchangedIndexes,
  }
}

export async function latestWardrobeRecordForGrant(
  deps: JmOperationDeps,
  task: JmTaskRecord,
  context: JmProjectContext,
): Promise<JmWardrobeExtractionRecord | null> {
  const source = task.tailFrameState?.source ?? null
  const matched = source
    ? await deps.store.latestWardrobeExtractionForSource(task.id, context.scope, source.sha256)
    : null
  return matched ?? deps.store.latestWardrobeExtraction(task.id, context.scope)
}

export function wardrobeRecordScopeMatches(
  record: JmWardrobeExtractionRecord,
  scope: JmProjectContext['scope'],
): boolean {
  return (
    record.workspaceId === scope.workspaceId &&
    record.ownerNamespace === scope.ownerNamespace &&
    record.projectId === scope.projectId &&
    record.workbench === scope.workbench
  )
}
