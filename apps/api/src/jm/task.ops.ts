import { randomBytes, randomUUID } from 'node:crypto'
import { JmError, JmStoreConflictError } from './errors.js'
import type { ReadyLibraryMedia } from './media.ops.js'
import { loadReadyLibraryAssets } from './media.ops.js'
import {
  activeLibrary,
  callerOf,
  releaseQuietly,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.js'
import { drainOutbox } from './outbox.js'
import { evaluateAuthorization } from './policy.js'
import { isTaskLocked } from './segments.js'
import {
  taskMediaHolderId,
  type JmDurationSource,
  type JmJsonObject,
  type JmLibraryRecord,
  type JmPaceAnalysis,
  type JmPaceProfile,
  type JmPromptHistoryEntry,
  type JmPurpose,
  type JmSegment,
  type JmShootingMode,
  type JmTailFrameState,
  type JmTaskMediaRecord,
  type JmTaskRecord,
  type JmTiming,
} from './types.js'
import type { JmTourInitialStateStoreInput, JmTourUpdateStoreInput } from '../jm-store-tour-types.ts'
import { jsonObjectOf } from './tour/json.ts'
import { buildTourRouteSnapshot } from './tour/summary.ts'
import type { TourSettings } from './tour/types.ts'
import { taskSummaryView, type JmTaskSummaryView } from './views.js'

export type AppliedTaskResult = {
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
}

export type DefaultApplyOutcome = AppliedTaskResult & { applied: boolean }

export type CreateTaskOpInput = {
  name: string
  kind: JmPurpose
  script: string
  scene: string
  speed: number
  budget: number
  spent: number
  segments: JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  timing?: JmTiming | null
  paceProfile?: JmPaceProfile | null
  paceAnalysis?: JmPaceAnalysis | null
  tourSettings?: TourSettings | null
  shootingMode?: JmShootingMode
  wardrobe?: string
  tailFrameState?: JmTailFrameState | null
  promptHistory?: JmPromptHistoryEntry[]
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
}

export type UpdateTaskOpInput = {
  expectedVersion: number
  name: string
  script: string
  scene: string
  speed: number
  budget: number
  segments?: JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  timing?: JmTiming | null
  paceProfile?: JmPaceProfile | null
  paceAnalysis?: JmPaceAnalysis | null
  tourSettings?: TourSettings | null
  tour?: JmTourUpdateStoreInput
  shootingMode?: JmShootingMode
  wardrobe?: string
  tailFrameState?: JmTailFrameState | null
  promptHistory?: JmPromptHistoryEntry[]
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
}

type AcquiredHold = { versionId: string; holderId: string }

function tourInitialState(
  input: CreateTaskOpInput,
  taskId: string,
  context: JmProjectContext,
  settings: TourSettings,
): JmTourInitialStateStoreInput | undefined {
  const snapshot = buildTourRouteSnapshot({
    taskId,
    taskVersion: 1,
    routeVersion: 1,
    source: 'initial',
    settings,
    script: input.script,
    segments: input.segments,
  })
  return {
    routeVersionId: `jmtv_${randomUUID()}`,
    operationId: `jmto_${randomUUID()}`,
    snapshot: jsonObjectOf(snapshot),
    snapshotDigest: snapshot.digest,
    updatedSegments: input.segments.map((_, position) => position),
    unchangedSegments: [],
    summary: { source: 'initial', segment_count: input.segments.length },
    createdByUserId: context.userId,
  }
}

function taskTimingDefaults(input: CreateTaskOpInput) {
  return {
    durationSource: input.durationSource ?? 'auto',
    expectedSeconds: input.expectedSeconds ?? null,
    timing: input.timing ?? null,
    paceProfile: input.paceProfile ?? null,
    paceAnalysis: input.paceAnalysis ?? null,
  }
}

function taskStyleDefaults(input: CreateTaskOpInput) {
  return {
    shootingMode: input.shootingMode ?? 'tripod',
    wardrobe: input.wardrobe ?? '',
    tailFrameState: input.tailFrameState ?? null,
    promptHistory: input.promptHistory ?? [],
  }
}

function tourCreateFields(
  input: CreateTaskOpInput,
  taskId: string,
  context: JmProjectContext,
): { tourSettings: TourSettings | null; tour?: JmTourInitialStateStoreInput } {
  if (input.kind !== 'tour') return { tourSettings: null }
  const tourSettings = input.tourSettings ?? null
  const tour = tourSettings ? tourInitialState(input, taskId, context, tourSettings) : undefined
  return { tourSettings, ...(tour === undefined ? {} : { tour }) }
}

export async function createTaskRecord(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: CreateTaskOpInput,
): Promise<JmTaskRecord> {
  const id = `jmt_${randomUUID()}`
  const tourFields = tourCreateFields(input, id, context)
  return deps.store.createTask({
    id,
    scope: context.scope,
    name: input.name,
    kind: input.kind,
    script: input.script,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    spent: input.spent,
    segments: input.segments,
    ...taskTimingDefaults(input),
    ...tourFields,
    ...taskStyleDefaults(input),
    budgetRequests: [],
    modelProfileKey: input.modelProfileKey,
    modelConfigVersion: input.modelConfigVersion,
    modelParameters: input.modelParameters,
    createdByUserId: context.userId,
    now: deps.now(),
  })
}

export async function listTaskSummaries(
  deps: JmOperationDeps,
  context: JmProjectContext,
): Promise<JmTaskSummaryView[]> {
  const tasks = await deps.store.tasksFor(context.scope)
  const media = await deps.store.taskMediaForProject(context.scope)
  const byTask = new Map<string, JmTaskMediaRecord[]>()
  for (const entry of media) {
    const list = byTask.get(entry.taskId)
    if (list) list.push(entry)
    else byTask.set(entry.taskId, [entry])
  }
  return tasks.map((task) => taskSummaryView(task, byTask.get(task.id) ?? []))
}

type TaskUpdateExtras = {
  segments?: JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  timing?: JmTiming | null
  paceProfile?: JmPaceProfile | null
  paceAnalysis?: JmPaceAnalysis | null
  tourSettings?: TourSettings | null
  tour?: JmTourUpdateStoreInput
  shootingMode?: JmShootingMode
  wardrobe?: string
  tailFrameState?: JmTailFrameState | null
  promptHistory?: JmPromptHistoryEntry[]
}

function timingUpdatePatch(input: UpdateTaskOpInput): TaskUpdateExtras {
  return {
    ...(input.segments === undefined ? {} : { segments: input.segments }),
    ...(input.durationSource === undefined ? {} : { durationSource: input.durationSource }),
    ...(input.expectedSeconds === undefined ? {} : { expectedSeconds: input.expectedSeconds }),
    ...(input.timing === undefined ? {} : { timing: input.timing }),
    ...(input.paceProfile === undefined ? {} : { paceProfile: input.paceProfile }),
    ...(input.paceAnalysis === undefined ? {} : { paceAnalysis: input.paceAnalysis }),
  }
}

function promptUpdatePatch(input: UpdateTaskOpInput): TaskUpdateExtras {
  return {
    ...(input.shootingMode === undefined ? {} : { shootingMode: input.shootingMode }),
    ...(input.wardrobe === undefined ? {} : { wardrobe: input.wardrobe }),
    ...(input.tailFrameState === undefined ? {} : { tailFrameState: input.tailFrameState }),
    ...(input.promptHistory === undefined ? {} : { promptHistory: input.promptHistory }),
  }
}

function tourUpdatePatch(input: UpdateTaskOpInput): TaskUpdateExtras {
  return {
    ...(input.tourSettings === undefined ? {} : { tourSettings: input.tourSettings }),
    ...(input.tour === undefined ? {} : { tour: input.tour }),
  }
}

export async function updateTaskRecord(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskOpInput,
): Promise<AppliedTaskResult> {
  const updated = await deps.store.updateTask({
    taskId: task.id,
    expectedVersion: input.expectedVersion,
    scope: context.scope,
    name: input.name,
    script: input.script,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    ...timingUpdatePatch(input),
    ...promptUpdatePatch(input),
    ...tourUpdatePatch(input),
    modelProfileKey: input.modelProfileKey,
    modelConfigVersion: input.modelConfigVersion,
    modelParameters: input.modelParameters,
    now: deps.now(),
  })
  const media = await deps.store.taskMediaFor(updated.id, context.scope)
  return { task: updated, media }
}

export async function readTaskRecord(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<AppliedTaskResult> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  return { task, media }
}

async function releaseAcquired(
  deps: JmOperationDeps,
  context: JmProjectContext,
  acquired: readonly AcquiredHold[],
): Promise<void> {
  for (const hold of [...acquired].reverse()) {
    await releaseQuietly(deps.platform, callerOf(context), hold.versionId, hold.holderId)
  }
}

async function acquireTaskHolds(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  assets: ReadyLibraryMedia,
  existing: readonly JmTaskMediaRecord[],
): Promise<AcquiredHold[]> {
  const acquired: AcquiredHold[] = []
  for (const asset of [assets.person, assets.voice]) {
    const current = existing.find((entry) => entry.role === asset.role)
    if (current && current.platformVersionId === asset.platformVersionId) continue
    const holderId = taskMediaHolderId(taskId, asset.role)
    try {
      await deps.platform.acquireHold(callerOf(context), asset.platformVersionId, holderId)
    } catch (error) {
      await releaseAcquired(deps, context, acquired)
      throw error
    }
    acquired.push({ versionId: asset.platformVersionId, holderId })
  }
  return acquired
}

function applyInputOf(
  context: JmProjectContext,
  task: JmTaskRecord,
  library: JmLibraryRecord,
  assets: ReadyLibraryMedia,
  now: Date,
) {
  return {
    taskId: task.id,
    expectedTaskVersion: task.version,
    libraryId: library.id,
    libraryName: library.name,
    libraryRevision: library.assetRevision,
    materialRevision: randomBytes(8).toString('hex'),
    media: [assets.person, assets.voice].map((asset) => ({
      role: asset.role,
      platformVersionId: asset.platformVersionId,
      fileName: asset.fileName,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      sha256: asset.sha256,
      releaseOutboxId: `obx_${randomUUID()}`,
    })),
    scope: context.scope,
    now,
  }
}

export async function applyLibraryCore(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  library: JmLibraryRecord,
): Promise<AppliedTaskResult> {
  if (isTaskLocked(task)) {
    throw new JmError('JM_TASK_LOCKED', '已有生成结果，请先点击“在当前任务重新制作”，再更换人物')
  }
  const assets = await loadReadyLibraryAssets(deps.store, library.id, context.scope)
  evaluateAuthorization(library, {
    kind: task.kind,
    projectId: context.scope.projectId,
    nowMs: deps.now().getTime(),
  })
  const existing = await deps.store.taskMediaFor(task.id, context.scope)
  const acquired = await acquireTaskHolds(deps, context, task.id, assets, existing)
  let result: AppliedTaskResult
  try {
    result = await deps.store.applyLibraryToTask(applyInputOf(context, task, library, assets, deps.now()))
  } catch (error) {
    await releaseAcquired(deps, context, acquired)
    throw error
  }
  await drainOutbox(deps, context)
  return result
}

async function skippedDefault(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<DefaultApplyOutcome> {
  const latest = await deps.store.taskById(task.id, context.scope)
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  return { task: latest ?? task, media, applied: false }
}

export async function applyDefaultLibrary(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<DefaultApplyOutcome> {
  const settings = await deps.store.settingsFor(context.scope)
  const defaultLibraryId = settings?.defaultLibraryId ?? null
  if (defaultLibraryId === null) return { task, media: [], applied: false }
  try {
    const library = await activeLibrary(deps.store, defaultLibraryId, context.scope)
    const result = await applyLibraryCore(deps, context, task, library)
    return { ...result, applied: true }
  } catch (error) {
    if (!(error instanceof JmError) && !(error instanceof JmStoreConflictError)) throw error
    return skippedDefault(deps, context, task)
  }
}
