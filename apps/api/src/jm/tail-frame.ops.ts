import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
import { readBoundedResponse } from '../platform-upload.ts'
import { completePlatformWrite, issuePlatformWriteGrant } from '../asset-preview-write-platform.ts'
import type { JmTailFrameReleaseItem } from '../jm-store-types.ts'
import { validateOutputForRequest, type ExecutionV2, type FrameRequestV2 } from '../mp-003-contract.ts'
import { JmError } from './errors.ts'
import {
  callerOf,
  releaseQuietly,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.ts'
import { drainOutbox } from './outbox.ts'
import { normalizedContentType } from './policy.ts'
import {
  appendTailFrameEvent,
  assertTailSourceSize,
  buildTailFrameRequestV2,
  isTailCacheValid,
  tailFramePolicyFingerprint,
  JM_TAIL_FRAME_CONTENT_TYPE,
  JM_TAIL_FRAME_MAX_BYTES,
  JM_TAIL_FRAME_POLICY_VERSION,
  tailFrameView,
  validatePngHeader,
  type JmTailFrameView,
} from './tail-frame.ts'
import {
  taskTailFrameHolderId,
  type JmFirstSegmentSource,
  type JmTailFrameCache,
  type JmTailFrameState,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './types.ts'
import { readGrantView, type JmReadGrantView } from './views.ts'

export { completeFirstSegmentUpload, createFirstSegmentUpload } from './tail-frame-upload.ops.ts'

const TAIL_POLL_WAIT_MS = 10_000
const TAIL_POLL_INTERVAL_MS = 25

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function pollTailExecution(
  deps: JmOperationDeps,
  context: JmProjectContext,
  executionId: string,
): Promise<ExecutionV2> {
  const caller = {
    ownerNamespace: context.scope.ownerNamespace,
    actorId: context.userId,
    traceId: deps.traceId,
  }
  const deadline = Date.now() + TAIL_POLL_WAIT_MS
  for (;;) {
    const outcome = await deps.media.getExecution(executionId, caller, deps.tenantId)
    if (outcome.kind === 'found') {
      const { status } = outcome.execution
      if (status === 'succeeded' || status === 'failed' || status === 'cancelled') return outcome.execution
    } else if (outcome.kind === 'not_found') {
      throw new JmError('JM_TAIL_FRAME_FAILED', '尾帧提取任务不存在或已过期')
    } else if (!outcome.retryable || Date.now() >= deadline) {
      throw new JmError('JM_TAIL_FRAME_FAILED', `尾帧提取失败：${outcome.code}`)
    }
    if (Date.now() >= deadline) throw new JmError('JM_TAIL_FRAME_FAILED', '尾帧提取超时，请稍后重试')
    await delay(TAIL_POLL_INTERVAL_MS)
  }
}

function validateExtractedOutput(
  execution: ExecutionV2,
  request: FrameRequestV2,
  source: JmFirstSegmentSource,
): NonNullable<ExecutionV2['output']> {
  if (execution.status !== 'succeeded' || !execution.output) {
    throw new JmError(
      'JM_TAIL_FRAME_FAILED',
      `首段尾帧提取失败：${execution.error?.code ?? execution.status}`,
    )
  }
  const output = execution.output
  const errors = validateOutputForRequest(output, request, { width: source.width, height: source.height })
  if (errors.length > 0) {
    throw new JmError('JM_TAIL_FRAME_FAILED', `尾帧输出校验失败：${errors.join(',')}`)
  }
  if (normalizedContentType(output.contentType) !== JM_TAIL_FRAME_CONTENT_TYPE) {
    throw new JmError('JM_TAIL_FRAME_SIZE_MISMATCH', '尾帧输出必须是 PNG 图片')
  }
  if (output.width !== source.width || output.height !== source.height) {
    throw new JmError(
      'JM_TAIL_FRAME_SIZE_MISMATCH',
      `尾帧尺寸 ${output.width}×${output.height} 与首段 ${source.width}×${source.height} 不一致，已拒绝缓存`,
    )
  }
  return output
}

async function verifyPngHeaderViaGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  versionId: string,
  expectedSize: { width: number; height: number },
): Promise<void> {
  const readGrant = await deps.platform.issueReadGrant(callerOf(context), versionId, 'preview')
  const response = await fetch(readGrant.url, {
    method: 'GET',
    headers: { Range: 'bytes=0-23' },
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new JmError('JM_TAIL_FRAME_FAILED', '无法读取尾帧 PNG 头进行尺寸核验')
  }
  const read = await readBoundedResponse(response, 24)
  if (!read.ok) {
    throw new JmError('JM_TAIL_FRAME_SIZE_MISMATCH', '尾帧图片校验失败，未获得与首段尺寸相同的 PNG 图片')
  }
  if (!validatePngHeader(new Uint8Array(read.bytes), expectedSize)) {
    throw new JmError('JM_TAIL_FRAME_SIZE_MISMATCH', '尾帧图片校验失败，未获得与首段尺寸相同的 PNG 图片')
  }
}

async function executeAndVerifyTailPng(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  source: JmFirstSegmentSource,
  policyFingerprint: string,
): Promise<{ execution: ExecutionV2; output: NonNullable<ExecutionV2['output']>; versionId: string }> {
  const caller = callerOf(context)
  const readGrant = await deps.platform.issueReadGrant(caller, source.platformVersionId, 'transfer')
  const writeGrant = await issuePlatformWriteGrant(deps.platform, caller, {
    contentType: JM_TAIL_FRAME_CONTENT_TYPE,
    maxBytes: JM_TAIL_FRAME_MAX_BYTES,
    retentionClass: 'result',
  })
  const request = buildTailFrameRequestV2({
    taskId,
    context: deps.mediaContextFor(context),
    source,
    readGrantUrl: readGrant.url,
    readGrantExpiresAt: readGrant.expiresAt,
    writeGrantUrl: writeGrant.url,
    writeGrantExpiresAt: writeGrant.expiresAt,
    policyFingerprint,
  })
  const submitted = await deps.media.submit(request)
  if (submitted.kind !== 'accepted') {
    const code = submitted.kind === 'ambiguous' ? submitted.reason : submitted.code
    throw new JmError('JM_TAIL_FRAME_FAILED', `首段尾帧提取提交失败：${code}`)
  }
  const execution = await pollTailExecution(deps, context, submitted.executionId)
  const output = validateExtractedOutput(execution, request, source)
  const completed = await completePlatformWrite(deps.platform, caller, writeGrant.writeId, {
    sha256: output.sha256,
    fileName: '第一段尾帧.png',
  })
  if (completed.version.sha256 !== output.sha256 || completed.version.byteSize !== output.byteSize) {
    throw new JmError('JM_TAIL_FRAME_FAILED', '尾帧写入摘要校验失败')
  }
  await verifyPngHeaderViaGrant(deps, context, completed.version.versionId, {
    width: source.width,
    height: source.height,
  })
  return { execution, output, versionId: completed.version.versionId }
}

function tailPolicyFingerprintOf(context: JmProjectContext, source: JmFirstSegmentSource): string {
  return tailFramePolicyFingerprint({
    scope: {
      ownerNamespace: context.scope.ownerNamespace,
      workspaceId: context.scope.workspaceId,
      workbench: context.scope.workbench,
      projectId: context.scope.projectId,
      userId: context.userId,
    },
    source,
  })
}

function buildNextTailState(
  task: JmTaskRecord,
  source: JmFirstSegmentSource,
  result: { execution: ExecutionV2; output: NonNullable<ExecutionV2['output']>; versionId: string },
  nowIso: string,
  policyFingerprint: string,
): { state: JmTailFrameState; cache: JmTailFrameCache; releases: JmTailFrameReleaseItem[] } {
  const holderId = taskTailFrameHolderId(task.id)
  const oldCache = task.tailFrameState?.cache ?? null
  const releases: JmTailFrameReleaseItem[] =
    oldCache && oldCache.platformVersionId !== result.versionId
      ? [
          {
            id: `obx_${randomUUID()}`,
            platformVersionId: oldCache.platformVersionId,
            holderId: oldCache.holderId,
          },
        ]
      : []
  const cache: JmTailFrameCache = {
    platformVersionId: result.versionId,
    holderId,
    sourceVersionId: source.platformVersionId,
    sourceSha256: source.sha256,
    imageSha256: result.output.sha256,
    byteSize: result.output.byteSize,
    contentType: JM_TAIL_FRAME_CONTENT_TYPE,
    width: result.output.width,
    height: result.output.height,
    extractedAt: nowIso,
    executionId: result.execution.executionId,
    actualPts: result.output.actual.pts,
    actualTimeBaseNumerator: result.output.actual.timeBaseNumerator,
    actualTimeBaseDenominator: result.output.actual.timeBaseDenominator,
    policyVersion: JM_TAIL_FRAME_POLICY_VERSION,
    policyFingerprint,
  }
  return {
    cache,
    releases,
    state: {
      source,
      cache,
      invalidatedAt: null,
      invalidationReason: null,
      history: appendTailFrameEvent(task.tailFrameState?.history ?? [], {
        event: 'extracted',
        sourceSha256: source.sha256,
        imageSha256: cache.imageSha256,
        width: cache.width,
        height: cache.height,
        reason: `已提取同尺寸 PNG 尾帧（PTS ${cache.actualPts}）`,
        at: nowIso,
      }),
    },
  }
}

export async function extractTailFrame(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  expectedVersion: number,
): Promise<{
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  tail_frame: JmTailFrameView
  cacheHit: boolean
}> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (task.version !== expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const source = task.tailFrameState?.source ?? null
  if (!source) throw new JmError('JM_FIRST_SEGMENT_REQUIRED', '请先上传或绑定首段视频')
  const media = await deps.store.taskMediaFor(taskId, context.scope)
  const policyFingerprint = tailPolicyFingerprintOf(context, source)
  if (isTailCacheValid(task.tailFrameState, source, policyFingerprint)) {
    return { task, media, tail_frame: tailFrameView(task.tailFrameState), cacheHit: true }
  }
  assertTailSourceSize({ width: source.width, height: source.height })
  const extracted = await executeAndVerifyTailPng(deps, context, taskId, source, policyFingerprint)
  const now = deps.now()
  const next = buildNextTailState(task, source, extracted, now.toISOString(), policyFingerprint)
  const caller = callerOf(context)
  await deps.platform.acquireHold(caller, next.cache.platformVersionId, next.cache.holderId)
  let updated: JmTaskRecord
  try {
    updated = await deps.store.updateTailFrameState({
      taskId,
      expectedVersion,
      scope: context.scope,
      tailFrameState: next.state,
      releases: next.releases,
      now,
    })
  } catch (error) {
    await releaseQuietly(deps.platform, caller, next.cache.platformVersionId, next.cache.holderId)
    throw error
  }
  await drainOutbox(deps, context)
  return { task: updated, media, tail_frame: tailFrameView(updated.tailFrameState), cacheHit: false }
}

function validTailCacheForRead(task: JmTaskRecord, context: JmProjectContext): boolean {
  const source = task.tailFrameState?.source ?? null
  if (source === null) return false
  const policyFingerprint = tailPolicyFingerprintOf(context, source)
  return isTailCacheValid(task.tailFrameState, source, policyFingerprint)
}

export async function issueTailFrameReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (!validTailCacheForRead(task, context)) {
    throw new JmError('JM_TAIL_FRAME_REQUIRED', '当前尚无有效的第一段 PNG 尾帧缓存')
  }
  const cache = task.tailFrameState!.cache!
  const versionId = cache.platformVersionId
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, purpose)
  const expiresAt = Date.parse(grant.expiresAt)
  if (
    grant.versionId !== versionId ||
    grant.purpose !== purpose ||
    grant.method !== 'GET' ||
    !Number.isFinite(expiresAt)
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'jm_tail_grant_mismatch')
  }
  return readGrantView(grant, purpose)
}
