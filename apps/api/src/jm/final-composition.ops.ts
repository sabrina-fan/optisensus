import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
import { composeSegmentMedia } from './composition-media.ts'
import type { JmComposeInput, JmFinalReadGrantInput } from './composition-policy.ts'
import type { CompositionView } from './composition-view.ts'
import { JmError } from './errors.ts'
import { publishComposition } from './final-composition-publish.ts'
import { finalCompositionsStateView, type FinalCompositionsState } from './final-composition-state.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { segmentStateForTask } from './segment-views.ts'
import type { JmSegmentVersionRecord } from './segment-types.ts'
import type { JmTaskRecord } from './types.ts'
import type { JmFinalCompositionRecord } from './composition-types.ts'
import { readGrantView, type JmReadGrantView } from './views.ts'

export async function readFinalCompositions(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<FinalCompositionsState> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const [versions, reviews, confirmations, compositions] = await Promise.all([
    deps.store.segmentVersionsForTask(taskId, context.scope),
    deps.store.segmentReviewsForTask(taskId, context.scope),
    deps.store.segmentConfirmationsForTask(taskId, context.scope),
    deps.store.finalCompositionsForTask(taskId, context.scope),
  ])
  return finalCompositionsStateView({ task, versions, reviews, confirmations, compositions })
}

export async function issueFinalCompositionReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  compositionId: string,
  input: JmFinalReadGrantInput,
): Promise<JmReadGrantView> {
  await requireTask(deps.store, taskId, context.scope)
  const compositions = await deps.store.finalCompositionsForTask(taskId, context.scope)
  const composition = compositions.find((entry) => entry.id === compositionId)
  if (!composition) {
    throw new JmError('JM_COMPOSITION_NOT_FOUND', '成片不存在或无权访问')
  }
  const grant = await deps.platform.issueReadGrant(
    callerOf(context),
    composition.platformVersionId,
    input.purpose,
  )
  const valid =
    grant.versionId === composition.platformVersionId &&
    grant.purpose === input.purpose &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    Number.isFinite(Date.parse(grant.expiresAt))
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return readGrantView(grant, input.purpose)
}

function activeVersionsOf(
  task: JmTaskRecord,
  versions: readonly JmSegmentVersionRecord[],
  ready: boolean,
): JmSegmentVersionRecord[] {
  if (task.segments.length === 0) {
    throw new JmError('JM_SEGMENTS_INVALID', '任务还没有可合成的片段')
  }
  const active: JmSegmentVersionRecord[] = []
  for (let index = 0; index < task.segments.length; index += 1) {
    const found = versions.filter((version) => version.segmentIndex === index && version.isActive)
    const version = found[0]
    if (!ready || found.length !== 1 || version === undefined) {
      throw new JmError('JM_SEGMENT_REVIEW_REQUIRED', `第${index + 1}段尚未通过复核，暂不能合成成片`)
    }
    active.push(version)
  }
  return active
}

function nextVersionNumber(compositions: readonly JmFinalCompositionRecord[]): number {
  return compositions.reduce((max, entry) => Math.max(max, entry.versionNumber), 0) + 1
}

export async function composeFinalVideo(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: JmComposeInput,
): Promise<{ composition: CompositionView; state: FinalCompositionsState }> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  if (task.segments.length === 0) {
    throw new JmError('JM_SEGMENTS_INVALID', '任务还没有可合成的片段')
  }
  const [versions, reviews, confirmations, existing] = await Promise.all([
    deps.store.segmentVersionsForTask(taskId, context.scope),
    deps.store.segmentReviewsForTask(taskId, context.scope),
    deps.store.segmentConfirmationsForTask(taskId, context.scope),
    deps.store.finalCompositionsForTask(taskId, context.scope),
  ])
  const segmentState = segmentStateForTask(task, versions, reviews, confirmations)
  if (!segmentState.ready) {
    throw new JmError(
      'JM_SEGMENT_REVIEW_REQUIRED',
      segmentState.blockers.map((blocker) => blocker.message).join('；'),
    )
  }
  const active = activeVersionsOf(task, versions, segmentState.ready)
  const media = await composeSegmentMedia({
    platform: deps.platform,
    caller: callerOf(context),
    versions: active,
  })
  const compositionId = `jmc_${randomUUID()}`
  const versionNumber = nextVersionNumber(existing)
  const record = await publishComposition({
    deps,
    context,
    task,
    expectedVersion: input.expectedVersion,
    compositionId,
    versionNumber,
    media,
    now: deps.now(),
  })
  const compositions = await deps.store.finalCompositionsForTask(taskId, context.scope)
  const state = finalCompositionsStateView({
    task,
    versions,
    reviews,
    confirmations,
    compositions,
  })
  const view = state.compositions.find((entry) => entry.compositionId === record.id)
  if (!view) throw new JmError('JM_STATE_INCONSISTENT', '成片状态异常，请重试')
  return { composition: view, state }
}
