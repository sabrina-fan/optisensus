import { sha256Hex } from './budget-estimate.js'
import { JmError, type JmErrorCode } from './errors.js'
import { activeVersionFor, segmentPosition, type GenerationPlan } from './generation-plan.js'
import { pushBlocker } from './generation-remake-blockers.js'
import {
  nextVersionNumberOf,
  otherSegmentsOf,
  resolveRemakeComposition,
} from './generation-remake-composition.js'
import { resolveRemakeCost } from './generation-remake-cost.js'
import { resolveRemakeModel } from './generation-remake-model.js'
import { resolveRemakePlan, type RemakePlanResolution } from './generation-remake-plan.js'
import type {
  RemakeBlockerView,
  RemakeCompositionRelationView,
  RemakeCostView,
  RemakeCurrentVersionView,
  RemakeModelView,
  RemakeOtherSegmentView,
  RemakePreviewView,
} from './generation-remake-types.js'
import { activeGenerationRecord } from './generation-types.js'
import type { JmGenerationState } from './generation-types.js'
import { stateOf } from './generation-view.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import type { JmTaskRecord, JmJsonObject } from './types.js'

function currentVersionOf(active: JmSegmentVersionRecord | null): RemakeCurrentVersionView | null {
  if (active === null) return null
  return {
    versionId: active.id,
    versionNumber: active.versionNumber,
    sha256: active.sha256,
    fileName: active.fileName,
    contentType: active.contentType,
    byteSize: active.byteSize,
  }
}

function pushGenerationBlockers(
  blockers: RemakeBlockerView[],
  state: JmGenerationState,
  active: JmSegmentVersionRecord | null,
): void {
  if (state.stoppedAt !== null) {
    pushBlocker(blockers, 'JM_GENERATION_STOPPED', '任务已停止，不能继续重做分段')
  }
  if (activeGenerationRecord(state) !== null) {
    pushBlocker(blockers, 'JM_GENERATION_IN_PROGRESS', '当前有生成任务正在进行，请先查单或停止')
  }
  if (active === null) {
    pushBlocker(blockers, 'JM_GENERATION_CONFLICT', '该片段尚无可替换的成片')
  }
}

type BaseSnapshot = {
  active: JmSegmentVersionRecord | null
  versions: JmSegmentVersionRecord[]
  currentVersion: RemakeCurrentVersionView | null
  nextVersionNumber: number
  otherSegments: RemakeOtherSegmentView[]
}

async function baseSnapshotOf(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  position: number,
): Promise<BaseSnapshot> {
  const versions = await deps.store.segmentVersionsForTask(task.id, context.scope)
  const active = activeVersionFor(versions, position)
  return {
    active,
    versions,
    currentVersion: currentVersionOf(active),
    nextVersionNumber: nextVersionNumberOf(versions, position),
    otherSegments: otherSegmentsOf(task, position, versions),
  }
}

type AssembleInput = {
  task: JmTaskRecord
  segmentIndex: number
  eligible: boolean
  blockers: RemakeBlockerView[]
  currentVersion: RemakeCurrentVersionView | null
  nextVersionNumber: number
  otherSegments: RemakeOtherSegmentView[]
  plan: RemakePlanResolution['plan']
  planDigest: RemakePlanResolution['planDigest']
  quoteSignature: string | null
  model: RemakeModelView | null
  cost: RemakeCostView
  composition: RemakeCompositionRelationView | null
}

function assembleRemakePreview(input: AssembleInput): RemakePreviewView {
  const facts = {
    taskId: input.task.id,
    taskVersion: input.task.version,
    segmentIndex: input.segmentIndex,
    eligible: input.eligible,
    blockers: input.blockers.map((blocker) => blocker.code),
    currentVersion: input.currentVersion,
    nextVersionNumber: input.nextVersionNumber,
    otherSegments: input.otherSegments,
    plan: input.plan,
    planDigest: input.planDigest,
    quoteSignature: input.quoteSignature,
    model: input.model,
    cost: input.cost,
    composition: input.composition,
  }
  return {
    taskId: input.task.id,
    taskVersion: input.task.version,
    segmentIndex: input.segmentIndex,
    eligible: input.eligible,
    blockers: input.blockers,
    currentVersion: input.currentVersion,
    nextVersionNumber: input.nextVersionNumber,
    relation: 'replace_active_keep_history',
    otherSegments: input.otherSegments,
    plan: input.plan,
    model: input.model,
    cost: input.cost,
    composition: input.composition,
    previewSignature: sha256Hex(facts),
  }
}

async function buildRemakePreview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  segmentIndex: number,
) {
  const state = stateOf(task)
  const position = segmentPosition(task, segmentIndex)
  const segment = task.segments[position]!
  const blockers: RemakeBlockerView[] = []
  const base = await baseSnapshotOf(deps, context, task, position)
  pushGenerationBlockers(blockers, state, base.active)
  const selected = await resolveRemakeModel(deps, context, task, blockers)
  const plan = await resolveRemakePlan({
    profile: selected.profile,
    deps,
    context,
    task,
    segment,
    position,
    segmentIndex,
    versions: base.versions,
    blockers,
  })
  const { cost, quoteSignature } = await resolveRemakeCost(deps, context, task, {
    segmentIndex,
    modelId: selected.model?.modelId ?? null,
    blockers,
  })
  const composition = await resolveRemakeComposition({
    deps,
    context,
    task,
    position,
    nextVersionNumber: base.nextVersionNumber,
    versions: base.versions,
  })
  const preview = assembleRemakePreview({
    quoteSignature,
    task,
    segmentIndex,
    eligible: blockers.length === 0,
    blockers,
    currentVersion: base.currentVersion,
    nextVersionNumber: base.nextVersionNumber,
    otherSegments: base.otherSegments,
    plan: plan.plan,
    planDigest: plan.planDigest,
    model: selected.model,
    cost,
    composition,
  })
  return { preview, planDigest: plan.planDigest, quoteSignature }
}

export async function previewRemake(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  segmentIndex: number,
): Promise<{ preview: RemakePreviewView }> {
  const task = await deps.store.taskById(taskId, context.scope)
  if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
  const { preview } = await buildRemakePreview(deps, context, task, segmentIndex)
  return { preview }
}

export async function assertRemakePreview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  segmentIndex: number,
  previewSignature: string,
) {
  const { preview, planDigest, quoteSignature } = await buildRemakePreview(deps, context, task, segmentIndex)
  if (preview.previewSignature !== previewSignature) {
    throw new JmError('JM_REMAKE_PREVIEW_STALE', '分段重做预览已过期，请重新预览后再确认')
  }
  const blocker = preview.blockers[0]
  if (blocker) throw new JmError(blocker.code as JmErrorCode, blocker.message)
  if (!quoteSignature || !planDigest || !preview.model || !preview.currentVersion) {
    throw new JmError('JM_REMAKE_PREVIEW_STALE', '重做预览缺少生成信息，请重新预览')
  }
  return { quoteSignature, planDigest, model: preview.model, baseVersionId: preview.currentVersion.versionId }
}

export function assertPreparedRemake(
  preview: Awaited<ReturnType<typeof assertRemakePreview>>,
  prepared: {
    plan: GenerationPlan
    parameters: JmJsonObject
    model: RemakeModelView
    baseVersionId: string | null
  },
) {
  if (
    preview.baseVersionId !== prepared.baseVersionId ||
    preview.model.profileKey !== prepared.model.profileKey ||
    preview.model.modelId !== prepared.model.modelId ||
    preview.model.configVersion !== prepared.model.configVersion ||
    preview.planDigest !== sha256Hex({ plan: prepared.plan, parameters: prepared.parameters })
  ) {
    throw new JmError('JM_REMAKE_PREVIEW_STALE', '分段重做预览已过期，请重新预览后再确认')
  }
}
