import { drainPortraitRelease } from './generation-portrait-release.ts'
import { prepareTourPortrait, acquirePortraitHold } from './generation-portrait.ts'
import { randomUUID } from 'node:crypto'
import { AccessError } from '../access-policy.ts'
import { submitGenerationWithLookup } from '../model-gateway-generation.ts'
import type { ModelInvocationInput } from '../mp-005-contract.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import { assertSendModel } from './budget-ops-helpers.ts'
import { reserveSegmentBudget } from './budget.ops.ts'
import { releaseBudgetIntent, reviewBudgetIntent } from './budget-receipt.ts'
import { JmError } from './errors.ts'
import type { GenerationSubmitBodyInput } from './generation-policy.ts'
import { applyInvocationResult } from './generation-apply.ts'
import { errorInfo, isUncertainError } from './generation-budget.ts'
import { processRecordBudgetIntent } from './generation-budget-intent.ts'
import { markRecordFailed, markRecordReserved, markRecordUncertain } from './generation-marks.ts'
import { activeVersionFor, buildPlan, generationParameters, segmentPosition } from './generation-plan.ts'
import { budgetCanResume } from './generation-reconcile-context.ts'
import { assertPreparedRemake, assertRemakePreview } from './generation-remake.ts'
import { activeGenerationRecord, appendGenerationRecord } from './generation-types.ts'
import type { JmGenerationMode, JmGenerationRecord, JmGenerationState } from './generation-types.ts'
import { attemptView, generationView, requestDigest, responseFor, stateOf } from './generation-view.ts'
import type { GenerationSubmitResult, JmGenerationAttemptView, JmGenerationView } from './generation-view.ts'
import { checkGenerationReady, mediaReady } from './model.ops.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { JmSegmentVersionRecord } from './segment-types.ts'
import { JM_MODEL_PURPOSE, type JmTaskRecord } from './types.ts'

// 覆盖默认网关提交、超时查单及本地写回。过期后仍须先查原单。
export const SUBMIT_LEASE_MS = 90_000

type PreparedSubmit = Awaited<ReturnType<typeof prepareSubmit>>

type AttemptResponse = { generation: JmGenerationView; attempt: JmGenerationAttemptView }

function findReplay(
  task: JmTaskRecord,
  state: JmGenerationState,
  input: GenerationSubmitBodyInput,
  digest: string,
  mode: JmGenerationMode,
): GenerationSubmitResult | null {
  const existing = state.records.find((record) => record.idempotencyKey === input.idempotencyKey)
  if (!existing) return null
  // Legacy records can only match unsigned requests.
  const legacy =
    digest === requestDigest(task.id, input.segmentIndex, mode, null) &&
    existing.requestDigest === requestDigest(task.id, input.segmentIndex, mode)
  if (existing.requestDigest !== digest && !legacy) {
    throw new JmError('JM_GENERATION_CONFLICT', '同一幂等键不能用于不同的生成请求')
  }
  return { replayed: true, generation: generationView(task, state), attempt: attemptView(existing) }
}

function assertSubmitAllowed(
  task: JmTaskRecord,
  state: JmGenerationState,
  input: GenerationSubmitBodyInput,
): void {
  if (input.expectedVersion !== undefined && task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  if (state.stoppedAt !== null) {
    throw new JmError('JM_GENERATION_STOPPED', '任务已停止，不能继续生成下一段')
  }
  if (activeGenerationRecord(state)) {
    throw new JmError('JM_GENERATION_IN_PROGRESS', '当前有生成任务正在进行，请先查单或停止')
  }
}

function assertSegmentMode(mode: JmGenerationMode, active: JmSegmentVersionRecord | null): void {
  if (mode === 'generate') {
    if (active) throw new JmError('JM_GENERATION_CONFLICT', '该片段已有成片，请使用单段替换')
    return
  }
  if (!active) throw new JmError('JM_GENERATION_CONFLICT', '该片段尚无可替换的成片')
}

async function prepareSubmit(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  mode: JmGenerationMode,
  input: GenerationSubmitBodyInput,
) {
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  const { model } = await checkGenerationReady(deps, context, task, media, input.segmentIndex)
  const readyMedia = mediaReady(task, media)
  const position = segmentPosition(task, input.segmentIndex)
  const segment = task.segments[position]!
  const versions = await deps.store.segmentVersionsForTask(task.id, context.scope)
  const active = activeVersionFor(versions, position)
  assertSegmentMode(mode, active)
  const baseVersionId = mode === 'replace' && active ? active.id : null
  const plan = await buildPlan({
    deps,
    context,
    task,
    segment,
    position,
    segmentIndex: input.segmentIndex,
    versions,
    media: readyMedia,
  })
  return {
    model,
    taskVersion: task.version,
    position,
    baseVersionId,
    plan,
    parameters: generationParameters(task, model, plan),
  }
}

function newAttemptRecord(input: {
  mode: JmGenerationMode
  body: GenerationSubmitBodyInput
  digest: string
  prepared: PreparedSubmit
  origin: NonNullable<JmGenerationRecord['origin']>
  nowIso: string
}): JmGenerationRecord {
  const { mode, body, digest, prepared, origin, nowIso } = input
  const { model, position, baseVersionId, plan, parameters } = prepared
  return {
    attemptId: `jmg_${randomUUID()}`,
    segmentIndex: body.segmentIndex,
    position,
    mode,
    idempotencyKey: body.idempotencyKey,
    requestDigest: digest,
    submitLeaseUntil: Date.parse(nowIso) + SUBMIT_LEASE_MS,
    origin,
    budgetIntent: null,
    reservedAmount: null,
    status: 'submitting',
    baseVersionId,
    profileKey: model.profileKey,
    configVersion: model.configVersion,
    modelId: model.modelId,
    resolution: plan.resolution,
    aspectRatio: plan.aspectRatio,
    durationSec: plan.durationSec,
    prompt: plan.prompt,
    parameters,
    references: plan.references,
    continuity: plan.continuity,
    invocationId: null,
    providerRequestId: null,
    modelIdempotencyKey: `jmid_${randomUUID()}`,
    budgetRequestKey: `jgb_${randomUUID()}`,
    expectedVersion: body.expectedVersion ?? null,
    errorCode: null,
    errorMessage: null,
    stopRequested: false,
    versionId: null,
    versionNumber: null,
    artifact: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
  }
}

async function createAttempt(
  deps: JmOperationDeps,
  context: JmProjectContext,
  args: {
    taskId: string
    mode: JmGenerationMode
    input: GenerationSubmitBodyInput
    digest: string
    prepared: PreparedSubmit
  },
): Promise<
  { kind: 'replayed'; replay: GenerationSubmitResult } | { kind: 'created'; record: JmGenerationRecord }
> {
  const { taskId, mode, input, digest, prepared } = args
  return deps.store.withTaskGenerationLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const state = stateOf(task)
    const raced = findReplay(task, state, input, digest, mode)
    if (raced) return { kind: 'replayed' as const, replay: raced }
    assertSubmitAllowed(task, state, input)
    if (task.version !== prepared.taskVersion) {
      throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
    }
    const now = deps.now()
    const record = newAttemptRecord({
      mode,
      body: input,
      digest,
      prepared,
      origin: {
        ownerNamespace: context.scope.ownerNamespace,
        actorId: context.userId,
        projectId: context.scope.projectId,
      },
      nowIso: now.toISOString(),
    })
    await tx.saveGenerationState(appendGenerationRecord(state, record), now)
    return { kind: 'created' as const, record }
  })
}

async function reserveVerifiedBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
  expectedQuoteSignature?: string,
) {
  const outcome = await reserveSegmentBudget(deps, context, taskId, {
    segmentIndex: record.segmentIndex,
    idempotencyKey: record.budgetRequestKey,
    ...(expectedQuoteSignature ? { expectedQuoteSignature } : {}),
  })
  if (
    expectedQuoteSignature &&
    (outcome.request?.quote_signature !== expectedQuoteSignature || !budgetCanResume(outcome.task, record))
  ) {
    throw new JmError('JM_REMAKE_PREVIEW_STALE', '预留与重做预览不一致，请重新预览')
  }
  if (!outcome.request) throw new JmError('JM_BUDGET_STATE_INVALID', '未取得生成预留')
  return outcome.request.estimated_amount
}

async function reserveAttemptBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
  expectedQuoteSignature?: string,
): Promise<void> {
  try {
    await acquirePortraitHold(deps, context, record, taskId)
    const amount = await reserveVerifiedBudget(deps, context, taskId, record, expectedQuoteSignature)
    await markRecordReserved({ deps, context, taskId, attemptId: record.attemptId, amount })
    const task = await requireTask(deps.store, taskId, context.scope)
    if (!budgetCanResume(task, record)) throw new JmError('JM_BUDGET_STATE_INVALID', '预留与生成记录不一致')
    await assertSendModel(deps, context, task, record)
  } catch (cause) {
    const error =
      expectedQuoteSignature && cause instanceof JmError && cause.code === 'JM_BUDGET_REQUEST_CONFLICT'
        ? new JmError('JM_REMAKE_PREVIEW_STALE', '重做报价已变化，请重新预览')
        : cause
    const info = errorInfo(error)
    const fresh = await deps.store.taskById(taskId, context.scope)
    const request = fresh?.budgetRequests.find((entry) => entry.idempotencyKey === record.budgetRequestKey)
    const budgetIntent =
      request?.status === 'reserved' ? releaseBudgetIntent('released', info.code.slice(0, 256)) : null
    await markRecordFailed({
      deps,
      context,
      taskId,
      attemptId: record.attemptId,
      code: info.code,
      message: info.message,
      budgetIntent,
    })
    if (budgetIntent !== null) {
      await processRecordBudgetIntent({ deps, context, taskId, attemptId: record.attemptId })
    }
    await drainPortraitRelease(deps, context, record)
    throw error
  }
}

export function invocationInputOf(record: JmGenerationRecord): ModelInvocationInput {
  return {
    purpose: JM_MODEL_PURPOSE,
    profileKey: record.profileKey,
    expectedModel: { modelId: record.modelId, configVersion: record.configVersion },
    idempotencyKey: record.modelIdempotencyKey,
    parameters: record.parameters,
    input: {
      generation: {
        kind: 'video',
        references: record.references.map((reference) => ({
          role: reference.role,
          sample: {
            assetVersionId: reference.platformVersionId,
            digest: reference.digest,
            mediaType: reference.mediaType,
          },
        })),
        aspectRatio: record.aspectRatio,
        resolution: record.resolution,
        count: 1,
      },
    },
  }
}

async function handleUncertainInvocation(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
  error: unknown,
): Promise<AttemptResponse> {
  const info = errorInfo(error)
  const budgetIntent = reviewBudgetIntent({
    reason: `uncertain_${info.code}`.slice(0, 256),
  })
  await markRecordUncertain({
    deps,
    context,
    taskId,
    attemptId: record.attemptId,
    code: info.code,
    message: info.message,
    budgetIntent,
  })
  await processRecordBudgetIntent({ deps, context, taskId, attemptId: record.attemptId })
  const response = await responseFor(deps, context, taskId, record.attemptId)
  return { generation: response.generation, attempt: response.attempt }
}

async function handleRejectedInvocation(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
  error: unknown,
): Promise<void> {
  const info = errorInfo(error)
  await markRecordFailed({
    deps,
    context,
    taskId,
    attemptId: record.attemptId,
    code: info.code,
    message: info.message,
    budgetIntent: releaseBudgetIntent('released', info.code.slice(0, 256)),
  })
  await processRecordBudgetIntent({ deps, context, taskId, attemptId: record.attemptId })
  await drainPortraitRelease(deps, context, record)
}

async function runSubmittedInvocation(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
): Promise<AttemptResponse> {
  let invocation: ModelInvocationView
  try {
    const submitted = await submitGenerationWithLookup(
      deps.models,
      callerOf(context),
      invocationInputOf(record),
      deps.traceId,
    )
    invocation = submitted.invocation
  } catch (error) {
    if (error instanceof AccessError && error.code === 'MODEL_CONFIG_CHANGED') {
      const stale = new JmError('JM_MODEL_CONFIG_CHANGED', error.message)
      await handleRejectedInvocation(deps, context, taskId, record, stale)
      throw stale
    }
    if (isUncertainError(error)) {
      return handleUncertainInvocation(deps, context, taskId, record, error)
    }
    await handleRejectedInvocation(deps, context, taskId, record, error)
    throw error
  }
  await applyInvocationResult({
    deps,
    context,
    taskId,
    attemptId: record.attemptId,
    invocation,
  })
  const response = await responseFor(deps, context, taskId, record.attemptId)
  return { generation: response.generation, attempt: response.attempt }
}

export type SubmitGenerationRequest = {
  mode: JmGenerationMode
  input: GenerationSubmitBodyInput
  previewSignature?: string
}

export async function submitGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  request: SubmitGenerationRequest,
): Promise<GenerationSubmitResult> {
  const { mode, input, previewSignature } = request
  const initialTask = await requireTask(deps.store, taskId, context.scope)
  const digest = requestDigest(taskId, input.segmentIndex, mode, previewSignature ?? null)
  const initialState = stateOf(initialTask)
  const replay = findReplay(initialTask, initialState, input, digest, mode)
  if (replay) {
    await drainPortraitRelease(deps, context, replay.attempt)
    return replay
  }
  assertSubmitAllowed(initialTask, initialState, input)
  const preview =
    previewSignature === undefined
      ? null
      : await assertRemakePreview(deps, context, initialTask, input.segmentIndex, previewSignature)
  const prepared = await prepareSubmit(deps, context, initialTask, mode, input)
  if (preview) assertPreparedRemake(preview, prepared)
  await prepareTourPortrait(deps, context, initialTask, prepared.plan.references)
  const created = await createAttempt(deps, context, { taskId, mode, input, digest, prepared })
  if (created.kind === 'replayed') return created.replay
  const record = created.record
  await reserveAttemptBudget(deps, context, taskId, record, preview?.quoteSignature)
  const response = await runSubmittedInvocation(deps, context, taskId, record)
  return { replayed: false, generation: response.generation, attempt: response.attempt }
}
