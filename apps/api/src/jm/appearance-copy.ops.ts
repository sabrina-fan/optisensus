import { randomUUID } from 'node:crypto'
import type { PlatformCaller } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import {
  callerOf,
  releaseQuietly,
  requireReferenceTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.js'
import { refreshSegmentPrompts } from './prompt-edits.js'
import type { AppearanceCopyInput } from './reference-input.js'
import type {
  JmCreateAppearanceCopyReferenceSeed,
  JmCreateAppearanceCopyStoreInput,
  JmReferenceView,
  JmTaskReferenceRecord,
} from './reference-types.js'
import { storedReferenceRowOf } from './reference-views.js'
import { jsonObjectOf } from './tour/json.js'
import { normalizeTourSettings } from './tour/settings.js'
import { buildTourRouteSnapshot } from './tour/summary.js'
import type { JmPromptHistoryEntry, JmSegment, JmTaskRecord } from './types.js'

const GENERATED_SEGMENT_KEYS = [
  'file',
  'status',
  'cost',
  'submitted_at',
  'submittedAt',
  'record_key',
  'recordKey',
  'error_code',
  'error_message',
  'errorCode',
  'errorMessage',
  'versions',
  'active_version_id',
  'activeVersionId',
] as const

type CopyHold = { versionId: string; holderId: string }

type AppearanceCopyReferences = {
  sourceRows: Record<string, unknown>[]
  seeds: JmCreateAppearanceCopyReferenceSeed[]
  targetRows: Record<string, unknown>[]
}

type AppearanceCopyTourInput = {
  task: JmTaskRecord
  context: JmProjectContext
  copySegments: JmSegment[]
  newTaskId: string
}

type AppearanceCopyTaskFields = {
  task: JmTaskRecord
  context: JmProjectContext
  request: AppearanceCopyInput
  copySegments: JmSegment[]
  tour: NonNullable<JmCreateAppearanceCopyStoreInput['task']['tour']>
  newTaskId: string
  copiedPromptHistory: Record<string, unknown>[]
  nowDate: Date
}

type AppearanceCopyRecordFields = {
  task: JmTaskRecord
  context: JmProjectContext
  newTaskId: string
  references: AppearanceCopyReferences
  copiedPromptHistory: Record<string, unknown>[]
  changedPositions: ReadonlySet<number>
  nowDate: Date
}

type AppearanceCopyStoreFields = {
  task: JmTaskRecord
  context: JmProjectContext
  request: AppearanceCopyInput
  copySegments: JmSegment[]
  changedPositions: ReadonlySet<number>
  copiedPromptHistory: Record<string, unknown>[]
  references: AppearanceCopyReferences
  newTaskId: string
  nowDate: Date
}

function copyInvalid(message: string): JmError {
  return new JmError('JM_APPEARANCE_COPY_INVALID', message)
}

function cloneSegment(segment: JmSegment): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(segment)) as Record<string, unknown>
  for (const key of GENERATED_SEGMENT_KEYS) delete clone[key]
  return clone
}

function withOutfit(
  segment: Record<string, unknown>,
  outfitMode: string,
  outfitCustom: string,
): Record<string, unknown> {
  const existing =
    typeof segment.tour === 'object' && segment.tour !== null && !Array.isArray(segment.tour)
      ? (segment.tour as Record<string, unknown>)
      : {}
  return {
    ...segment,
    tour: {
      ...existing,
      outfit_mode: outfitMode,
      outfit_custom: outfitMode === 'custom' ? outfitCustom : '',
    },
  }
}

function copiedPromptHistoryOf(history: readonly JmPromptHistoryEntry[]): Record<string, unknown>[] {
  return history.map((entry) => {
    const copy: Record<string, unknown> = { ...entry }
    delete copy.actorUserId
    return copy
  })
}

function assertCopyAllowed(task: JmTaskRecord, input: AppearanceCopyInput): void {
  if (task.kind !== 'tour') {
    throw copyInvalid('仅场景带看任务支持复制换装')
  }
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  for (const outfit of input.segmentOutfits) {
    if (outfit.index < 2 || outfit.index > task.segments.length) {
      throw copyInvalid('换装分段编号无效：仅可从第 2 段起调整服装')
    }
  }
}

function copySegmentsOf(task: JmTaskRecord, input: AppearanceCopyInput): JmSegment[] {
  const outfitByPosition = new Map(input.segmentOutfits.map((outfit) => [outfit.index - 1, outfit]))
  const clonedSegments = task.segments.map((segment, position) => {
    const clone = cloneSegment(segment)
    const outfit = outfitByPosition.get(position)
    return outfit === undefined ? clone : withOutfit(clone, outfit.outfitMode, outfit.outfitCustom)
  })
  return refreshSegmentPrompts({
    shootingMode: task.shootingMode,
    wardrobe: task.wardrobe,
    scene: task.scene,
    segments: clonedSegments as JmSegment[],
  })
}

function copyReferenceSeed(
  task: JmTaskRecord,
  entry: JmTaskReferenceRecord,
  nowIso: string,
): JmCreateAppearanceCopyReferenceSeed {
  const newRefId = `jmr_${randomUUID()}`
  const newHolderId = `jm-ref:${newRefId}:1`
  return {
    id: newRefId,
    role: entry.role,
    revision: 1,
    source: { ...entry.source },
    processed: { ...entry.processed, holderId: newHolderId },
    history: [
      {
        event: 'copied_from',
        revision: 1,
        platformVersionId: entry.processed.platformVersionId,
        at: nowIso,
        sourceTaskId: task.id,
        sourceRevision: entry.revision,
      },
    ],
  }
}

function appearanceCopyReferences(
  task: JmTaskRecord,
  active: readonly JmTaskReferenceRecord[],
  nowIso: string,
): AppearanceCopyReferences {
  const sourceRows = active.map((entry) => storedReferenceRowOf(entry))
  const seeds = active.map((entry) => copyReferenceSeed(task, entry, nowIso))
  const targetRows = seeds.map((seed) =>
    storedReferenceRowOf({
      role: seed.role,
      revision: seed.revision,
      status: 'active',
      source: seed.source,
      processed: seed.processed,
      history: seed.history,
    }),
  )
  return { sourceRows, seeds, targetRows }
}

async function releaseCopyHolds(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  acquired: readonly CopyHold[],
): Promise<void> {
  for (const entry of acquired) {
    await releaseQuietly(deps.platform, caller, entry.versionId, entry.holderId)
  }
}

async function acquireCopyHolds(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  seeds: readonly JmCreateAppearanceCopyReferenceSeed[],
): Promise<CopyHold[]> {
  const acquired: CopyHold[] = []
  try {
    for (const seed of seeds) {
      await deps.platform.acquireHold(caller, seed.processed.platformVersionId, seed.processed.holderId)
      acquired.push({
        versionId: seed.processed.platformVersionId,
        holderId: seed.processed.holderId,
      })
    }
  } catch (error) {
    await releaseCopyHolds(deps, caller, acquired)
    throw error
  }
  return acquired
}

function appearanceCopyTour(
  input: AppearanceCopyTourInput,
): NonNullable<JmCreateAppearanceCopyStoreInput['task']['tour']> {
  const settings = normalizeTourSettings(input.task.tourSettings ?? undefined)
  const snapshot = buildTourRouteSnapshot({
    taskId: input.newTaskId,
    taskVersion: 1,
    routeVersion: 1,
    source: 'initial',
    settings,
    script: input.task.script,
    segments: input.copySegments,
  })
  return {
    routeVersionId: `jmtv_${randomUUID()}`,
    operationId: `jmto_${randomUUID()}`,
    snapshot: jsonObjectOf(snapshot) as unknown as Record<string, unknown>,
    snapshotDigest: snapshot.digest,
    updatedSegments: input.copySegments.map((_, position) => position),
    unchangedSegments: [],
    summary: { source: 'initial', segment_count: input.copySegments.length },
    createdByUserId: input.context.userId,
  }
}

function appearanceCopyTaskInput(input: AppearanceCopyTaskFields): JmCreateAppearanceCopyStoreInput['task'] {
  const { task, context } = input
  return {
    id: input.newTaskId,
    scope: context.scope,
    name: input.request.name ?? `${task.name} · 换装`,
    kind: 'tour',
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    spent: 0,
    segments: input.copySegments,
    durationSource: task.durationSource,
    expectedSeconds: task.expectedSeconds,
    timing: task.timing as unknown as Record<string, unknown> | null,
    paceProfile: task.paceProfile as unknown as Record<string, unknown> | null,
    paceAnalysis: task.paceAnalysis as unknown as Record<string, unknown> | null,
    tourSettings: task.tourSettings as unknown as Record<string, unknown> | null,
    tour: input.tour,
    shootingMode: task.shootingMode,
    wardrobe: task.wardrobe,
    tailFrameState: null,
    promptHistory: input.copiedPromptHistory,
    budgetRequests: [],
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters as unknown as Record<string, unknown>,
    createdByUserId: context.userId,
    now: input.nowDate,
  }
}

function appearanceCopyRecordInput(
  input: AppearanceCopyRecordFields,
): JmCreateAppearanceCopyStoreInput['copy'] {
  const { task, context } = input
  const budget = {
    source_budget: task.budget,
    source_spent: task.spent,
    target_budget: task.budget,
    target_spent: 0,
    relation: 'copied_without_charge' as const,
  }
  const segmentMap = task.segments.map((_, position) => ({
    source_index: position,
    target_index: position,
    outfit_changed: input.changedPositions.has(position),
  }))
  return {
    id: `jmcp_${randomUUID()}`,
    sourceTaskId: task.id,
    targetTaskId: input.newTaskId,
    sourceReferences: input.references.sourceRows as unknown as JmReferenceView[],
    targetReferences: input.references.targetRows as unknown as JmReferenceView[],
    promptHistory: input.copiedPromptHistory,
    budget,
    segmentMap,
    createdByUserId: context.userId,
    now: input.nowDate,
  }
}

function appearanceCopyStoreInput(input: AppearanceCopyStoreFields): JmCreateAppearanceCopyStoreInput {
  const tour = appearanceCopyTour({
    task: input.task,
    context: input.context,
    copySegments: input.copySegments,
    newTaskId: input.newTaskId,
  })
  return {
    task: appearanceCopyTaskInput({
      task: input.task,
      context: input.context,
      request: input.request,
      copySegments: input.copySegments,
      tour,
      newTaskId: input.newTaskId,
      copiedPromptHistory: input.copiedPromptHistory,
      nowDate: input.nowDate,
    }),
    references: input.references.seeds,
    copy: appearanceCopyRecordInput({
      task: input.task,
      context: input.context,
      newTaskId: input.newTaskId,
      references: input.references,
      copiedPromptHistory: input.copiedPromptHistory,
      changedPositions: input.changedPositions,
      nowDate: input.nowDate,
    }),
  }
}

export async function copyAppearance(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: AppearanceCopyInput,
): Promise<JmTaskRecord> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  assertCopyAllowed(task, input)
  const nowDate = deps.now()
  const nowIso = nowDate.toISOString()
  const changedPositions = new Set(input.segmentOutfits.map((outfit) => outfit.index - 1))
  const copySegments = copySegmentsOf(task, input)
  const references = await deps.store.taskReferences(task.id, context.scope)
  const active = references.filter((entry) => entry.status === 'active')
  const copies = appearanceCopyReferences(task, active, nowIso)
  const caller = callerOf(context)
  const acquired = await acquireCopyHolds(deps, caller, copies.seeds)
  const copiedPromptHistory = copiedPromptHistoryOf(task.promptHistory)
  const newTaskId = `jmt_${randomUUID()}`
  const storeInput = appearanceCopyStoreInput({
    task,
    context,
    request: input,
    copySegments,
    changedPositions,
    copiedPromptHistory,
    references: copies,
    newTaskId,
    nowDate,
  })
  let created: Awaited<ReturnType<typeof deps.store.createAppearanceCopy>>
  try {
    created = await deps.store.createAppearanceCopy(storeInput)
  } catch (error) {
    await releaseCopyHolds(deps, caller, acquired)
    throw error
  }
  return created.task
}
