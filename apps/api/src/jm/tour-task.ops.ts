import { randomUUID } from 'node:crypto'
import type { JmTourUpdateStoreInput } from '../jm-store-types.ts'
import { JmError } from './errors.ts'
import type { JmOperationDeps } from './ops-shared.ts'
import type { JmProjectContext } from './ops-shared.ts'
import { isTaskLocked } from './segments.ts'
import { refreshTourRound } from './tour/generation.ts'
import { roundStyle } from './tour/round.ts'
import { refineScenes } from './tour/refine.ts'
import { compareSegments } from './tour/optimize.ts'
import { buildTourRouteSnapshot } from './tour/summary.ts'
import { deepClone, jsonObjectOf } from './tour/json.ts'
import { applyTourPlan, decorateTourSegments, isTourTaskLocked } from './tour/plan.ts'
import { mergeTourSettings, normalizeTourSettings } from './tour/settings.ts'
import { readTourData } from './tour/segment-model.ts'
import type { TourPlanRow, TourRouteSource, TourSettings } from './tour/types.ts'
import type { JmSegment, JmTaskRecord } from './types.ts'
import type { JmTourOperationKind, JmTourRouteVersionRecord } from './tour-records.ts'
import { prepareTaskPrompts, type PromptChangeRecord } from './prompt-edits.ts'

export const JM_TOUR_LOCKED_MESSAGE = '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留'

export function taskLocked(task: Pick<JmTaskRecord, 'kind' | 'spent' | 'segments'>): boolean {
  if (task.kind === 'tour') return isTourTaskLocked(task)
  return isTaskLocked(task as { spent: number; segments: JmSegment[] })
}

export async function latestTourRouteVersion(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmTourRouteVersionRecord | null> {
  const versions = await deps.store.tourRouteVersionsFor(taskId, context.scope)
  return versions[0] ?? null
}

export type TourUpdateDescriptorInput = {
  task: JmTaskRecord
  nextSettings: TourSettings
  nextScript: string
  nextSegments: readonly JmSegment[]
  source: TourRouteSource
  kind: JmTourOperationKind
  previous: JmTourRouteVersionRecord | null
  summary?: Record<string, unknown>
  userId: string
}

export function tourUpdateDescriptor(input: TourUpdateDescriptorInput): JmTourUpdateStoreInput {
  const routeVersion = (input.previous?.routeVersion ?? 0) + 1
  const afterTaskVersion = input.task.version + 1
  const snapshot = buildTourRouteSnapshot({
    taskId: input.task.id,
    taskVersion: afterTaskVersion,
    routeVersion,
    source: input.source,
    settings: input.nextSettings,
    script: input.nextScript,
    segments: input.nextSegments,
  })
  const compared = compareSegments(input.task.segments, input.nextSegments)
  const beforeSnapshot = input.previous ? input.previous.snapshot : null
  return {
    routeVersionId: `jmtv_${randomUUID()}`,
    operationId: `jmto_${randomUUID()}`,
    routeVersion,
    source: input.source,
    kind: input.kind,
    beforeTaskVersion: input.task.version,
    beforeRouteVersion: input.previous?.routeVersion ?? null,
    beforeSnapshot,
    afterSnapshot: jsonObjectOf(snapshot),
    snapshotDigest: snapshot.digest,
    updatedSegments: compared.updatedSegments,
    unchangedSegments: compared.unchangedSegments,
    summary: jsonObjectOf({
      source: input.source,
      kind: input.kind,
      segment_count: input.nextSegments.length,
      updated_count: compared.updatedSegments.length,
      unchanged_count: compared.unchangedSegments.length,
      ...input.summary,
    }),
    createdByUserId: input.userId,
  }
}

type TourSettingsChange = 'none' | 'structural' | 'soft'

function settingsChangeOf(previous: TourSettings, next: TourSettings): TourSettingsChange {
  if (
    previous.theme !== next.theme ||
    previous.route !== next.route ||
    previous.outfit_policy !== next.outfit_policy ||
    previous.shot_pacing !== next.shot_pacing
  ) {
    return 'structural'
  }
  if (JSON.stringify(previous) !== JSON.stringify(next)) return 'soft'
  return 'none'
}

function rowsFromSegments(
  segments: readonly JmSegment[],
  cameraOverride?: 'selfie' | 'follow',
): TourPlanRow[] {
  return segments.map((segment) => {
    const data = readTourData(segment)
    if (!data) return {}
    const row: TourPlanRow = {
      theme: data.theme,
      area: data.area,
      notes: data.notes,
      camera: cameraOverride ?? data.camera,
      outfit_mode: data.outfit_mode,
      outfit_custom: data.outfit_custom,
      movement: data.movement,
      end_area: data.end_area,
      cut_policy: data.cut_policy,
      cut_reason: data.cut_reason,
      shot_end_area: data.shot_end_area,
      ending_pose: data.ending_pose,
    }
    return row
  })
}

function missingTour(segments: readonly JmSegment[]): boolean {
  return segments.some((segment) => readTourData(segment) === null)
}

export type PrepareTourSegmentsInput = {
  task: Pick<JmTaskRecord, 'script' | 'speed' | 'segments'> &
    Partial<Pick<JmTaskRecord, 'id' | 'roundKey' | 'wardrobe'>>
  previousSettings: TourSettings
  nextSettings: TourSettings
  nextScript: string
  nextSpeed: number
  segments: readonly JmSegment[]
  segmentsChanged: boolean
  source: TourRouteSource
  plan?: readonly unknown[] | null
}

function decorateFor(input: PrepareTourSegmentsInput, segments: readonly JmSegment[]): JmSegment[] {
  return decorateTourSegments({
    round: roundStyle(input.task),
    script: input.nextScript,
    speed: input.nextSpeed,
    settings: input.nextSettings,
    segments,
  })
}

function applyPlanRows(
  input: PrepareTourSegmentsInput,
  segments: readonly JmSegment[],
  rows: readonly unknown[] | null | undefined,
): JmSegment[] | null {
  if (rows === undefined || rows === null) return null
  return applyTourPlan({
    round: roundStyle(input.task),
    script: input.nextScript,
    settings: input.nextSettings,
    segments,
    rows,
  })
}

function softChange(input: PrepareTourSegmentsInput, change: TourSettingsChange): boolean {
  return change === 'soft' || input.nextScript !== input.task.script || input.nextSpeed !== input.task.speed
}

function segmentTextOf(segment: JmSegment): string {
  return typeof segment.text === 'string' ? segment.text : ''
}

function carryTourPlans(previous: readonly JmSegment[], next: readonly JmSegment[]): JmSegment[] {
  const byText = new Map<string, JmSegment[]>()
  for (const segment of previous) {
    const text = segmentTextOf(segment)
    if (!text) continue
    const prior = byText.get(text)
    if (prior) prior.push(segment)
    else byText.set(text, [segment])
  }
  return next.map((segment) => {
    // Consume occurrence even when this row still has a plan. A repeated line cannot inherit it twice.
    const previousRow = byText.get(segmentTextOf(segment))?.shift()
    if (
      readTourData(segment) ||
      !previousRow ||
      previousRow.tour === undefined ||
      !readTourData(previousRow)
    ) {
      return segment
    }
    return { ...segment, tour: deepClone(previousRow.tour) }
  })
}

function reapplyStoredRows(input: PrepareTourSegmentsInput, segments: readonly JmSegment[]): JmSegment[] {
  const cameraChanged = input.previousSettings.camera !== input.nextSettings.camera
  return applyTourPlan({
    round: roundStyle(input.task),
    script: input.nextScript,
    settings: input.nextSettings,
    segments,
    rows: rowsFromSegments(segments, cameraChanged ? input.nextSettings.camera : undefined),
  })
}

function fillMissingTours(
  input: PrepareTourSegmentsInput,
  segments: readonly JmSegment[],
  carried: readonly JmSegment[],
): JmSegment[] {
  if (carried.every((segment) => readTourData(segment))) return [...carried]
  const decorated = decorateFor(input, segments)
  return carried.map((segment, index) => (readTourData(segment) ? segment : decorated[index]!))
}

function restoreTourPlans(input: PrepareTourSegmentsInput, segments: readonly JmSegment[]): JmSegment[] {
  const carried = carryTourPlans(input.task.segments, segments)
  const base = fillMissingTours(input, segments, carried)
  const planned = applyPlanRows(input, base, input.plan)
  if (planned) return planned
  if (!carried.some((segment) => readTourData(segment))) return base
  // 只有明确重新规划时才允许用默认路线替换不再可用的旧方案。
  try {
    return reapplyStoredRows(input, base)
  } catch (error) {
    if (input.source === 'replan' && error instanceof JmError && error.code === 'JM_TOUR_PLAN_INVALID')
      return decorateFor(input, segments)
    throw error
  }
}

export function prepareTourSegments(input: PrepareTourSegmentsInput): JmSegment[] {
  const segments = input.segments.map((segment) => ({ ...segment }))
  if (segments.length === 0) return segments
  const change = settingsChangeOf(input.previousSettings, input.nextSettings)
  if (change === 'structural') {
    const decorated = decorateFor(input, segments)
    return applyPlanRows(input, decorated, input.plan) ?? decorated
  }
  if (input.segmentsChanged || missingTour(segments)) {
    return restoreTourPlans(input, segments)
  }
  const planned = applyPlanRows(input, segments, input.plan)
  if (planned) return planned
  if (softChange(input, change)) return reapplyStoredRows(input, segments)
  return refreshChangedRound(input, segments)
}
function refreshChangedRound(input: PrepareTourSegmentsInput, segments: JmSegment[]) {
  const { id, roundKey = '', wardrobe = '' } = input.task
  if (id && input.task.wardrobe !== undefined) {
    const round = roundStyle(input.task)
    const stale = segments.some((segment) => {
      const row = readTourData(segment)
      return row?.seed !== round.seed || (row?.wardrobe ?? '') !== wardrobe
    })
    if (stale)
      return refreshTourRound({
        id,
        roundKey,
        wardrobe,
        script: input.nextScript,
        tourSettings: input.nextSettings,
        segments,
      })
  }
  return segments
}

export type PreparedTourCreate = {
  tourSettings: TourSettings | null
  segments: JmSegment[]
}

export function prepareTourCreate(input: {
  kind: JmTaskRecord['kind']
  script: string
  speed: number
  taskId?: string
  roundKey?: string
  wardrobe?: string
  tourSettingsRaw?: unknown
  segments: readonly JmSegment[]
}): PreparedTourCreate {
  if (input.kind !== 'tour') return { tourSettings: null, segments: [...input.segments] }
  const settings = normalizeTourSettings(input.tourSettingsRaw)
  if (input.segments.length === 0) return { tourSettings: settings, segments: [] }
  const segments = decorateTourSegments({
    round: roundStyle({ id: input.taskId, roundKey: input.roundKey, wardrobe: input.wardrobe }),
    script: input.script,
    speed: input.speed,
    settings,
    segments: settings.route === 'auto' ? refineScenes(input.segments, settings.theme) : input.segments,
  })
  return { tourSettings: settings, segments }
}

export type BuiltTourTaskUpdate = {
  changes: PromptChangeRecord[]
  segments: JmSegment[]
  tourSettings: TourSettings
  tour?: JmTourUpdateStoreInput
  routeChanged: boolean
}

function segmentsDiffer(before: readonly JmSegment[], after: readonly JmSegment[]): boolean {
  if (before.length !== after.length) return true
  return compareSegments(before, after).updatedSegments.length > 0
}

export type TourTaskUpdatePlan = {
  promptEdits?: unknown
  mode: 'update' | 'plan' | 'segments'
  source: TourRouteSource
  kind: JmTourOperationKind
  nextScript: string
  nextSpeed: number
  proposedSegments: readonly JmSegment[]
  segmentsProvided: boolean
  hasTourSettings: boolean
  tourSettingsRaw?: unknown
}

function segmentsChangedFor(
  task: JmTaskRecord,
  plan: TourTaskUpdatePlan,
  baseSegments: readonly JmSegment[],
): boolean {
  return plan.mode !== 'update' || (plan.segmentsProvided && segmentsDiffer(task.segments, baseSegments))
}

function updateChanged(
  task: JmTaskRecord,
  plan: TourTaskUpdatePlan,
  settingsChanged: boolean,
  segmentsChanged: boolean,
): boolean {
  return (
    plan.mode !== 'update' ||
    settingsChanged ||
    segmentsChanged ||
    plan.nextScript !== task.script ||
    plan.nextSpeed !== task.speed
  )
}

function unchangedRoute(task: JmTaskRecord, tourSettings: TourSettings, edits: unknown): BuiltTourTaskUpdate {
  const prompts =
    edits === undefined
      ? { segments: task.segments, changes: [] }
      : prepareTaskPrompts(task, task.segments, edits)
  return { ...prompts, tourSettings, routeChanged: false }
}

export async function buildTourTaskUpdate(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  plan: TourTaskUpdatePlan,
): Promise<BuiltTourTaskUpdate> {
  const previousSettings = task.tourSettings ?? normalizeTourSettings(undefined)
  const nextSettings = plan.hasTourSettings
    ? mergeTourSettings(previousSettings, plan.tourSettingsRaw)
    : previousSettings
  const settingsChanged = JSON.stringify(previousSettings) !== JSON.stringify(nextSettings)
  const proposed =
    plan.mode !== 'segments' &&
    plan.segmentsProvided &&
    nextSettings.route === 'auto' &&
    missingTour(plan.proposedSegments)
      ? refineScenes(plan.proposedSegments, nextSettings.theme)
      : plan.proposedSegments
  const baseSegments = plan.mode === 'update' && !plan.segmentsProvided ? task.segments : proposed
  const segmentsChanged = segmentsChangedFor(task, plan, baseSegments)
  if (!updateChanged(task, plan, settingsChanged, segmentsChanged)) {
    return unchangedRoute(task, nextSettings, plan.promptEdits)
  }
  const nextSegments = prepareTourSegments({
    task,
    previousSettings,
    nextSettings,
    nextScript: plan.nextScript,
    nextSpeed: plan.nextSpeed,
    segments: baseSegments,
    segmentsChanged,
    source: plan.source,
  })
  // Snapshot the same validated prompts that the task will persist.
  const promptTask = { ...task, tourSettings: nextSettings, script: plan.nextScript, segments: nextSegments }
  const prompts = prepareTaskPrompts(promptTask, task.segments, plan.promptEdits)
  const previous = await latestTourRouteVersion(deps, context, task.id)
  const tour = tourUpdateDescriptor({
    task,
    nextSettings,
    nextScript: plan.nextScript,
    nextSegments: prompts.segments,
    source: plan.source,
    kind: plan.kind,
    previous,
    userId: context.userId,
  })
  return { ...prompts, tourSettings: nextSettings, tour, routeChanged: true }
}
