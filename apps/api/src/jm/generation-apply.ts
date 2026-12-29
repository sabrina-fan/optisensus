import { queuePortraitRelease, drainPortraitRelease } from './generation-portrait-release.ts'
import { randomUUID } from 'node:crypto'
import {
  artifactFileName,
  parseGenerationOutput,
  type ModelGenerationArtifact,
} from '../mp-005-generation.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import type { JmTaskGenerationTx } from '../jm-store-generation-types.ts'
import { terminalPlatformIntent, reviewBudgetIntent } from './budget-receipt.ts'
import { JmError, JmStoreConflictError } from './errors.ts'
import { processRecordBudgetIntent } from './generation-budget-intent.ts'
import { invocationMatches, samePendingInvocation } from './generation-reconcile-context.ts'
import { nextBoundTailState } from './generation-tail.ts'
import {
  isGenerationActive,
  replaceGenerationRecord,
  type JmBudgetReleaseKind,
  type JmGenerationArtifact,
  type JmGenerationRecord,
  type JmGenerationState,
} from './generation-types.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { taskFirstSegmentHolderId, type JmTaskRecord } from './types.ts'
import { taskSegmentHolderId } from './segment-types.ts'

export type ApplyResult = {
  record: JmGenerationRecord
}

type ApplyContext = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  taskId: string
  record: JmGenerationRecord
  state: JmGenerationState
  tx: JmTaskGenerationTx
  invocation: ModelInvocationView
  base: JmGenerationRecord
  now: Date
  nowIso: string
}

async function saveRecord(ctx: ApplyContext, record: JmGenerationRecord): Promise<ApplyResult> {
  await ctx.tx.saveGenerationState(replaceGenerationRecord(ctx.state, record), ctx.now)
  return { record }
}

function withPlatformIntent(
  ctx: ApplyContext,
  record: JmGenerationRecord,
  releaseKind: JmBudgetReleaseKind,
  reason: string,
): JmGenerationRecord {
  return {
    ...record,
    budgetIntent: terminalPlatformIntent({
      record,
      invocation: ctx.invocation,
      releaseKind,
      reason,
    }),
  }
}

function sourceErrorCode(invocation: ModelInvocationView, fallback: string): string {
  return invocation.error?.code ?? fallback
}

async function applyPending(ctx: ApplyContext, status: 'pending' | 'running'): Promise<ApplyResult> {
  const updated: JmGenerationRecord = {
    ...ctx.base,
    status,
    budgetIntent: null,
    errorCode: ctx.invocation.error?.code === 'JIMENG_NEED_LOGIN' ? 'JIMENG_NEED_LOGIN' : null,
    errorMessage:
      ctx.invocation.error?.code === 'JIMENG_NEED_LOGIN' ? '等待本机重新登录，请仅查询原单' : null,
    completedAt: null,
  }
  return saveRecord(ctx, updated)
}

async function applyFailed(ctx: ApplyContext): Promise<ApplyResult> {
  const code = sourceErrorCode(ctx.invocation, 'JM_GENERATION_FAILED')
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'failed',
    errorCode: code,
    errorMessage: `视频生成失败：${code}`,
    completedAt: ctx.nowIso,
  }
  const updated = withPlatformIntent(ctx, draft, 'released', code)
  return saveRecord(ctx, updated)
}

async function applyCancelled(ctx: ApplyContext): Promise<ApplyResult> {
  const code = sourceErrorCode(ctx.invocation, 'JM_GENERATION_CANCELLED')
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'cancelled',
    errorCode: code,
    errorMessage: '视频生成已取消',
    completedAt: ctx.nowIso,
  }
  const updated = withPlatformIntent(ctx, draft, 'cancelled', code)
  return saveRecord(ctx, updated)
}

function artifactOf(source: ModelGenerationArtifact): JmGenerationArtifact {
  return {
    platformVersionId: source.platformVersionId,
    digest: source.digest,
    mediaType: source.mediaType,
    byteSize: source.byteSize,
    width: source.width,
    height: source.height,
    durationMs: source.durationMs ?? null,
  }
}

async function applyInvalidOutput(ctx: ApplyContext): Promise<ApplyResult> {
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'uncertain',
    errorCode: 'MODEL_INVALID_OUTPUT',
    errorMessage: '供应商响应缺少有效视频产物，已保留预留等待核对',
    completedAt: ctx.nowIso,
  }
  const updated: JmGenerationRecord = {
    ...draft,
    budgetIntent: reviewBudgetIntent({
      reason: 'uncertain_invalid_output',
      providerRequestId: draft.providerRequestId,
      executionId: draft.providerRequestId,
      usageId: ctx.invocation.usageId,
    }),
  }
  return saveRecord(ctx, updated)
}

function parseArtifact(invocation: ModelInvocationView): { artifact: JmGenerationArtifact } | null {
  const output = parseGenerationOutput(invocation.output, { kind: 'video', count: 1 })
  const sourceArtifact = output?.artifacts[0]
  if (!output || !sourceArtifact) return null
  return { artifact: artifactOf(sourceArtifact) }
}

async function applyStoppedSuccess(ctx: ApplyContext, artifact: JmGenerationArtifact): Promise<ApplyResult> {
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'stopped',
    stopRequested: true,
    errorCode: null,
    errorMessage: null,
    artifact,
    completedAt: ctx.nowIso,
  }
  const updated = withPlatformIntent(ctx, draft, 'cancelled', 'stopped')
  return saveRecord(ctx, updated)
}

function tailForActivation(ctx: ApplyContext, artifact: JmGenerationArtifact) {
  const firstSegment =
    ctx.record.position === 0 && (ctx.task.kind === 'narration' || ctx.task.kind === 'tour')
  if (!firstSegment) return null
  return nextBoundTailState(
    ctx.task.tailFrameState,
    {
      platformVersionId: artifact.platformVersionId,
      holderId: taskFirstSegmentHolderId(ctx.task.id),
      fileName: artifactFileName(artifact.platformVersionId, artifact.mediaType),
      contentType: artifact.mediaType,
      byteSize: artifact.byteSize,
      sha256: artifact.digest,
      width: artifact.width,
      height: artifact.height,
      boundAt: ctx.nowIso,
    },
    ctx.nowIso,
  )
}

function activationStateWithVersion(
  generationState: JmGenerationState,
  activating: JmGenerationRecord,
  attemptId: string,
): (versionNumber: number) => JmGenerationState {
  return (versionNumber) => ({
    ...generationState,
    records: generationState.records.map((item) =>
      item.attemptId === attemptId ? { ...activating, versionNumber } : item,
    ),
  })
}

function activationInput(
  ctx: ApplyContext,
  input: {
    versionId: string
    artifact: JmGenerationArtifact
    activating: JmGenerationRecord
    generationState: JmGenerationState
    tail: ReturnType<typeof tailForActivation>
  },
) {
  const { versionId, artifact, activating, generationState, tail } = input
  return {
    attemptId: ctx.record.attemptId,
    taskId: ctx.taskId,
    scope: ctx.context.scope,
    segmentIndex: ctx.record.position,
    prompt: ctx.record.prompt,
    baseVersionId: ctx.record.baseVersionId,
    versionId,
    platformVersionId: artifact.platformVersionId,
    holderId: taskSegmentHolderId(ctx.taskId, ctx.record.position, artifact.platformVersionId),
    sha256: artifact.digest,
    byteSize: artifact.byteSize,
    fileName: artifactFileName(artifact.platformVersionId, artifact.mediaType),
    contentType: artifact.mediaType,
    createdByUserId: ctx.context.userId,
    generationState,
    generationStateForVersion: activationStateWithVersion(generationState, activating, ctx.record.attemptId),
    ...(tail === null ? {} : { tailFrameState: tail.state, releaseOutbox: tail.releases }),
    now: ctx.now,
  }
}

function supersededRecord(activating: JmGenerationRecord): JmGenerationRecord {
  return {
    ...activating,
    status: 'superseded',
    errorCode: 'JM_GENERATION_CONFLICT',
    errorMessage: '片段版本已变化，旧生成结果不能覆盖新版本',
    versionId: null,
    versionNumber: null,
  }
}

async function handleVersionConflict(
  ctx: ApplyContext,
  activating: JmGenerationRecord,
): Promise<ApplyResult> {
  const base = supersededRecord(activating)
  const superseded: JmGenerationRecord = {
    ...base,
    budgetIntent: terminalPlatformIntent({
      record: base,
      invocation: ctx.invocation,
      releaseKind: 'released',
      reason: 'superseded',
    }),
  }
  await ctx.tx.saveGenerationState(replaceGenerationRecord(ctx.state, superseded), ctx.now)
  return { record: superseded }
}

async function applySucceeded(ctx: ApplyContext): Promise<ApplyResult> {
  const parsed = parseArtifact(ctx.invocation)
  if (!parsed) return applyInvalidOutput(ctx)
  const artifact = parsed.artifact
  if (ctx.record.stopRequested || ctx.state.stoppedAt !== null) {
    return applyStoppedSuccess(ctx, artifact)
  }
  const versionId = `jmv_${randomUUID()}`
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'succeeded',
    errorCode: null,
    errorMessage: null,
    artifact,
    versionId,
    versionNumber: 0,
    completedAt: ctx.nowIso,
  }
  const activating = withPlatformIntent(ctx, draft, 'released', 'succeeded')
  const generationState = replaceGenerationRecord(ctx.state, activating)
  const tail = tailForActivation(ctx, artifact)
  try {
    const activated = await ctx.tx.activateGeneratedSegment(
      activationInput(ctx, { versionId, artifact, activating, generationState, tail }),
    )
    let persisted: JmGenerationRecord = {
      ...activating,
      versionNumber: activated.version.versionNumber,
    }
    if (tail !== null) {
      const stored = recordOfAttempt(stateOf(activated.task), ctx.record.attemptId)
      if (stored) persisted = stored
    }
    return { record: persisted }
  } catch (error) {
    if (error instanceof JmStoreConflictError && error.reason === 'generation_version_conflict') {
      return handleVersionConflict(ctx, activating)
    }
    throw error
  }
}

async function applyUnknownResult(ctx: ApplyContext): Promise<ApplyResult> {
  const code = sourceErrorCode(ctx.invocation, 'MODEL_INVOCATION_UNKNOWN')
  const draft: JmGenerationRecord = {
    ...ctx.base,
    status: 'uncertain',
    errorCode: code,
    errorMessage:
      ctx.invocation.provider === 'jimeng'
        ? '即梦结果不明，需人工确认，请勿重提或换模'
        : `供应商结果待核对：${code}`,
    completedAt: ctx.nowIso,
  }
  const updated: JmGenerationRecord = {
    ...draft,
    budgetIntent: reviewBudgetIntent({
      reason: `uncertain_${code}`.slice(0, 256),
      providerRequestId: draft.providerRequestId,
      executionId: draft.providerRequestId,
      usageId: ctx.invocation.usageId,
    }),
  }
  return saveRecord(ctx, updated)
}

async function applyInvocationStatus(ctx: ApplyContext): Promise<ApplyResult> {
  const { record, invocation } = ctx
  if (!invocationMatches(record, invocation)) {
    return saveRecord(ctx, {
      ...record,
      status: 'uncertain',
      updatedAt: ctx.nowIso,
      errorCode: 'MODEL_INVOCATION_MISMATCH',
      errorMessage: '模型调用或供应商单号与原始请求不一致，已保留预留等待核对',
      budgetIntent: reviewBudgetIntent({ reason: 'usage_reference_mismatch' }),
    })
  }
  const status = ctx.invocation.status
  if (status === 'pending' || status === 'running') return applyPending(ctx, status)
  if (status === 'failed') return applyFailed(ctx)
  if (status === 'cancelled') return applyCancelled(ctx)
  if (status === 'succeeded') return applySucceeded(ctx)
  return applyUnknownResult(ctx)
}

function applyBaseRecord(
  record: JmGenerationRecord,
  invocation: ModelInvocationView,
  nowIso: string,
): JmGenerationRecord {
  const invocationId = invocation.invocationId.length > 0 ? invocation.invocationId : record.invocationId
  return {
    ...record,
    invocationId,
    providerRequestId: invocation.providerRequestId ?? record.providerRequestId,
    updatedAt: nowIso,
  }
}

export async function applyInvocationResult(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  attemptId: string
  invocation: ModelInvocationView
}): Promise<ApplyResult> {
  const { deps, context, taskId, attemptId, invocation } = input
  const now = deps.now()
  const nowIso = now.toISOString()
  const applied = await deps.store.withTaskGenerationLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const state = stateOf(task)
    const record = recordOfAttempt(state, attemptId)
    if (!record) throw new JmError('JM_GENERATION_NOT_FOUND', '未找到对应的生成记录')
    if (!isGenerationActive(record.status) || samePendingInvocation(record, invocation)) return { record }
    const result = await applyInvocationStatus({
      deps,
      context,
      task,
      taskId,
      record,
      state,
      tx,
      invocation,
      base: applyBaseRecord(record, invocation, nowIso),
      now,
      nowIso,
    })
    await queuePortraitRelease(tx, result.record, now)
    return result
  })
  if (applied.record.budgetIntent !== null) {
    await processRecordBudgetIntent({ deps, context, taskId, attemptId })
  }
  await drainPortraitRelease(deps, context, applied.record)
  return applied
}
