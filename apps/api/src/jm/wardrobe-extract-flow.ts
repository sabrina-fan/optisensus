import { automaticShirt } from './wardrobe-extract-auto.js'
import { completePlatformWrite, issuePlatformWriteGrant } from '../asset-preview-write-platform.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import {
  callerOf,
  releaseQuietly,
  requireReferenceTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.js'
import { drainOutbox } from './outbox.js'
import {
  cropVersionOf,
  planFirstSegmentWardrobe,
  validateWardrobeRegion,
  wardrobeCacheKey,
  wardrobePolicyFingerprint,
  type CropRegion,
  type WardrobePlan,
} from './reference-policy.js'
import type { GeneratedVersionUpload } from './reference-platform.js'
import { uploadGeneratedVersion } from './reference-platform.js'
import type { JmWardrobeExtractionRecord } from './reference-types.js'
import { downloadVersionBytes } from './review-media.js'
import { JM_TAIL_FRAME_CONTENT_TYPE, JM_TAIL_FRAME_MAX_BYTES } from './tail-frame.js'
import type { JmFirstSegmentSource, JmTaskRecord } from './types.js'
import {
  buildWardrobeRecord,
  buildWardrobeRequest,
  cacheRecordUsable,
  cropAndScalePng,
  needsWardrobeUpdate,
  pollWardrobeExecution,
  staleWardrobeIndexes,
  validateExtractionOutput,
  wardrobeResultOf,
  WARDROBE_FILE_NAME,
  type WardrobeRegionOk,
} from './wardrobe-extract-support.js'

export type WardrobeTaskState = {
  task: JmTaskRecord
  source: JmFirstSegmentSource
  regionResult: WardrobeRegionOk
}

export type WardrobeCacheState = {
  region: CropRegion
  cropVersion: string
  cacheKey: string
  cached: JmWardrobeExtractionRecord | null
}

export type WardrobeMediaResult = {
  caller: PlatformCaller
  uploaded: GeneratedVersionUpload
  executionId: string
}

export async function loadWardrobeTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: { expectedVersion: number; crop: CropRegion | null },
): Promise<WardrobeTaskState> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  if (task.kind !== 'tour') {
    throw new JmError('JM_WARDROBE_NOT_ENABLED', '仅场景带看任务支持首段上衣参考提取')
  }
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const source = task.tailFrameState?.source ?? null
  if (!source) throw new JmError('JM_FIRST_SEGMENT_REQUIRED', '请先上传或绑定首段视频')
  const regionResult = validateWardrobeRegion({
    region: input.crop,
    frameWidth: source.width,
    frameHeight: source.height,
  })
  if (!regionResult.ok) {
    throw new JmError('JM_WARDROBE_LOW_QUALITY', regionResult.message)
  }
  const detected = input.crop === null ? await automaticShirt(deps, context, task, source) : null
  return { task, source, regionResult: detected ?? regionResult }
}

export async function resolveWardrobeCache(
  deps: JmOperationDeps,
  context: JmProjectContext,
  source: JmFirstSegmentSource,
  regionResult: WardrobeRegionOk,
): Promise<WardrobeCacheState> {
  const region = regionResult.region
  const cropVersion = cropVersionOf(region)
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: context.scope.ownerNamespace,
    workbench: context.scope.workbench,
    projectId: context.scope.projectId,
  }
  const policyFingerprint = wardrobePolicyFingerprint({
    sampleMs: regionResult.sampleMs,
    userId: context.userId,
    scope,
    source,
    cropVersion,
    outputWidth: regionResult.outputWidth,
    outputHeight: regionResult.outputHeight,
  })
  const cacheKey = wardrobeCacheKey({
    userId: context.userId,
    scope,
    sourceSha256: source.sha256,
    cropVersion,
    policyFingerprint,
  })
  const cachedRaw = await deps.store.wardrobeExtractionByCacheKey(cacheKey)
  const cached =
    cachedRaw !== null && cacheRecordUsable(cachedRaw, context, source, cropVersion, region)
      ? cachedRaw
      : null
  return { region, cropVersion, cacheKey, cached }
}

async function visibleWardrobeExtraction(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  source: JmFirstSegmentSource
  cached: JmWardrobeExtractionRecord | null
}): Promise<JmWardrobeExtractionRecord | null> {
  if (input.cached !== null) return input.cached
  const forSource = await input.deps.store.latestWardrobeExtractionForSource(
    input.task.id,
    input.context.scope,
    input.source.sha256,
  )
  return forSource ?? input.deps.store.latestWardrobeExtraction(input.task.id, input.context.scope)
}

export async function noUsedWardrobeResult(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  source: JmFirstSegmentSource
  cached: JmWardrobeExtractionRecord | null
  plan: WardrobePlan
}): Promise<Record<string, unknown>> {
  const visible = await visibleWardrobeExtraction({
    deps: input.deps,
    context: input.context,
    task: input.task,
    source: input.source,
    cached: input.cached,
  })
  return wardrobeResultOf(input.deps, input.context, {
    task: input.task,
    cacheHit: input.cached !== null,
    extraction: visible,
    usedIndexes: [],
    frozenAffectedIndexes: input.plan.frozenAffectedIndexes,
    staleIndexes: [],
    unchangedIndexes: input.plan.unchangedIndexes,
  })
}

export async function cachedWardrobeResult(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  expectedVersion: number
  plan: WardrobePlan
  source: JmFirstSegmentSource
  cached: JmWardrobeExtractionRecord
  nowDate: Date
}): Promise<Record<string, unknown>> {
  const update = needsWardrobeUpdate({
    currentSegments: input.task.segments,
    planSegments: input.plan.segments,
    usedIndexes: input.plan.usedIndexes,
    extractionId: input.cached.id,
    sourceSha256: input.source.sha256,
    platformVersionId: input.cached.platformVersionId,
  })
  let resultingTask = input.task
  if (update) {
    const updated = await input.deps.store.applyWardrobeExtraction({
      taskId: input.task.id,
      scope: input.context.scope,
      expectedVersion: input.expectedVersion,
      segments: input.plan.segments,
      create: null,
      actorUserId: input.context.userId,
      now: input.nowDate,
    })
    resultingTask = updated.task
    await drainOutbox(input.deps, input.context)
  }
  return wardrobeResultOf(input.deps, input.context, {
    task: resultingTask,
    cacheHit: true,
    extraction: input.cached,
    usedIndexes: input.plan.usedIndexes,
    frozenAffectedIndexes: input.plan.frozenAffectedIndexes,
    staleIndexes: staleWardrobeIndexes(input.plan.segments, input.plan.usedIndexes),
    unchangedIndexes: input.plan.unchangedIndexes,
  })
}

export async function extractWardrobeMedia(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  source: JmFirstSegmentSource
  regionResult: WardrobeRegionOk
}): Promise<WardrobeMediaResult> {
  const { deps, context, source, regionResult } = input
  const caller = callerOf(context)
  const readGrant = await deps.platform.issueReadGrant(caller, source.platformVersionId, 'transfer')
  const writeGrant = await issuePlatformWriteGrant(deps.platform, caller, {
    contentType: JM_TAIL_FRAME_CONTENT_TYPE,
    maxBytes: JM_TAIL_FRAME_MAX_BYTES,
    retentionClass: 'result',
  })
  const request = buildWardrobeRequest({
    sampleMs: regionResult.sampleMs,
    context: deps.mediaContextFor(context),
    source,
    readGrant,
    writeGrant,
  })
  const submitted = await deps.media.submit(request)
  if (submitted.kind !== 'accepted') {
    const code = submitted.kind === 'ambiguous' ? submitted.reason : submitted.code
    throw new JmError('JM_WARDROBE_FAILED', `首段上衣提取提交失败：${code}`)
  }
  const execution = await pollWardrobeExecution(deps, context, submitted.executionId)
  const output = validateExtractionOutput(execution, request, source)
  const completed = await completePlatformWrite(deps.platform, caller, writeGrant.writeId, {
    sha256: output.sha256,
    fileName: WARDROBE_FILE_NAME,
  })
  if (
    completed.version.status !== 'ready' ||
    completed.version.sha256 !== output.sha256 ||
    completed.version.byteSize !== output.byteSize
  ) {
    throw new JmError('JM_WARDROBE_FAILED', '首段上衣写入摘要校验失败')
  }
  const raw = await downloadVersionBytes(deps.platform, caller, completed.version.versionId, {
    sha256: output.sha256,
    byteSize: output.byteSize,
  })
  const cropped = await cropAndScalePng(
    raw,
    regionResult.region,
    regionResult.outputWidth,
    regionResult.outputHeight,
  )
  const uploaded = await uploadGeneratedVersion({
    platform: deps.platform,
    caller,
    contentType: JM_TAIL_FRAME_CONTENT_TYPE,
    fileName: WARDROBE_FILE_NAME,
    bytes: cropped,
    retentionClass: 'result',
  })
  return { caller, uploaded, executionId: execution.executionId }
}

async function cancelWardrobeHold(input: {
  deps: JmOperationDeps
  caller: PlatformCaller
  versionId: string
  holderId: string
}): Promise<void> {
  await releaseQuietly(input.deps.platform, input.caller, input.versionId, input.holderId)
}

function newWardrobeRecord(input: {
  context: JmProjectContext
  taskId: string
  source: JmFirstSegmentSource
  regionResult: WardrobeRegionOk
  cache: WardrobeCacheState
  extractionId: string
  holderId: string
  uploaded: GeneratedVersionUpload
  executionId: string
  nowIso: string
}): JmWardrobeExtractionRecord {
  return buildWardrobeRecord({
    context: input.context,
    taskId: input.taskId,
    source: input.source,
    regionResult: input.regionResult,
    region: input.cache.region,
    cacheKey: input.cache.cacheKey,
    cropVersion: input.cache.cropVersion,
    extractionId: input.extractionId,
    platformVersionId: input.uploaded.versionId,
    holderId: input.holderId,
    uploaded: input.uploaded,
    executionId: input.executionId,
    nowIso: input.nowIso,
  })
}

export async function storeNewWardrobeExtraction(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  expectedVersion: number
  source: JmFirstSegmentSource
  regionResult: WardrobeRegionOk
  cache: WardrobeCacheState
  extractionId: string
  media: WardrobeMediaResult
  nowDate: Date
  nowIso: string
}): Promise<Record<string, unknown>> {
  const { deps, context, task, source, regionResult } = input
  const { caller, uploaded, executionId } = input.media
  const holderId = `jm-wardrobe:${input.extractionId}`
  await deps.platform.acquireHold(caller, uploaded.versionId, holderId)
  const finalPlan = planFirstSegmentWardrobe({
    segments: task.segments,
    extractionId: input.extractionId,
    sourceSha256: source.sha256,
    platformVersionId: uploaded.versionId,
    now: input.nowIso,
  })
  const record = newWardrobeRecord({
    context,
    taskId: task.id,
    source,
    regionResult,
    cache: input.cache,
    extractionId: input.extractionId,
    holderId,
    uploaded,
    executionId,
    nowIso: input.nowIso,
  })
  const applied = await applyWardrobeRecord({
    deps,
    context,
    expectedVersion: input.expectedVersion,
    taskId: task.id,
    finalPlan,
    record,
    caller,
    versionId: uploaded.versionId,
    holderId,
    nowDate: input.nowDate,
  })
  await drainOutbox(deps, context)
  return wardrobeResultOf(deps, context, {
    task: applied.task,
    cacheHit: false,
    extraction: applied.record,
    usedIndexes: finalPlan.usedIndexes,
    frozenAffectedIndexes: finalPlan.frozenAffectedIndexes,
    staleIndexes: staleWardrobeIndexes(finalPlan.segments, finalPlan.usedIndexes),
    unchangedIndexes: finalPlan.unchangedIndexes,
  })
}

async function applyWardrobeRecord(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  expectedVersion: number
  taskId: string
  finalPlan: WardrobePlan
  record: JmWardrobeExtractionRecord
  caller: PlatformCaller
  versionId: string
  holderId: string
  nowDate: Date
}): Promise<{ task: JmTaskRecord; record: JmWardrobeExtractionRecord }> {
  let result: Awaited<ReturnType<typeof input.deps.store.applyWardrobeExtraction>>
  try {
    result = await input.deps.store.applyWardrobeExtraction({
      taskId: input.taskId,
      scope: input.context.scope,
      expectedVersion: input.expectedVersion,
      segments: input.finalPlan.segments,
      create: input.record,
      actorUserId: input.context.userId,
      now: input.nowDate,
    })
  } catch (error) {
    await cancelWardrobeHold({
      deps: input.deps,
      caller: input.caller,
      versionId: input.versionId,
      holderId: input.holderId,
    })
    throw error
  }
  const stored = result.extraction ?? input.record
  if (stored.id !== input.record.id) {
    await cancelWardrobeHold({
      deps: input.deps,
      caller: input.caller,
      versionId: input.versionId,
      holderId: input.holderId,
    })
  }
  return { task: result.task, record: stored }
}
