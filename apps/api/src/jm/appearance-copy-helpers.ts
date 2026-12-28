import { money } from './money.ts'
import { randomUUID } from 'node:crypto'
import type { PlatformCaller } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import { releaseQuietly, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { JM_INITIAL_ROUND_KEY } from './prompt-rules.js'
import { refreshSegmentPrompts } from './prompt-edits.js'
import type { AppearanceCopyInput } from './reference-input.js'
import type {
  JmCreateAppearanceCopyMediaSeed,
  JmCreateAppearanceCopyReferenceSeed,
  JmCreateAppearanceCopyStoreInput,
  JmTaskReferenceRecord,
} from './reference-types.js'
import type { JmReferenceRole } from './reference-policy-base.js'
import { storedReferenceRowOf } from './reference-views.js'
import { refreshTourRound } from './tour/generation.js'
import { jsonObjectOf } from './tour/json.js'
import { normalizeTourSettings } from './tour/settings.js'
import { buildTourRouteSnapshot } from './tour/summary.js'
import {
  taskMediaHolderId,
  type JmSegment,
  type JmShootingMode,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './types.js'

type Row = Record<string, unknown>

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
  'speech_check',
  'speechCheck',
  'prompt_override',
  'prompt',
] as const

export type CopyHold = { versionId: string; holderId: string }
type CopyStyle = { shootingMode: JmShootingMode; wardrobe: string; scene: string }

type SelectedReferences = {
  copied: JmTaskReferenceRecord[]
  skipped: Set<JmReferenceRole>
}

export type AppearanceCopyReferences = {
  sourceRows: Row[]
  seeds: JmCreateAppearanceCopyReferenceSeed[]
  targetRows: Row[]
}

function copyInvalid(message: string): JmError {
  return new JmError('JM_APPEARANCE_COPY_INVALID', message)
}

export function styleOf(task: JmTaskRecord, input: AppearanceCopyInput): CopyStyle {
  return {
    shootingMode: input.shootingMode ?? task.shootingMode,
    wardrobe: input.wardrobe ?? task.wardrobe,
    scene: input.scene ?? task.scene,
  }
}

export function assertCopyAllowed(task: JmTaskRecord, input: AppearanceCopyInput): void {
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  if (task.kind === 'narration') {
    if (input.segmentOutfits.length > 0) throw copyInvalid('仅场景带看任务支持分段换装')
    return
  }
  for (const outfit of input.segmentOutfits) {
    if (outfit.index < 2 || outfit.index > task.segments.length) {
      throw copyInvalid('换装分段编号无效：仅可从第 2 段起调整服装')
    }
  }
}

function cleanDependencies(clone: Row, skipped: ReadonlySet<JmReferenceRole>): void {
  const raw = clone.reference_dependencies
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return
  const deps = { ...(raw as Row) }
  for (const role of skipped) delete deps[role]
  if (Object.keys(deps).length === 0) delete clone.reference_dependencies
  else clone.reference_dependencies = deps
}

function cleanSegment(segment: JmSegment, skipped: ReadonlySet<JmReferenceRole>): Row {
  const clone = JSON.parse(JSON.stringify(segment)) as Row
  for (const key of GENERATED_SEGMENT_KEYS) delete clone[key]
  cleanDependencies(clone, skipped)
  return { ...clone, status: 'draft', cost: 0, file: null }
}

function withOutfit(segment: Row, outfitMode: string, outfitCustom: string): Row {
  const existing =
    typeof segment.tour === 'object' && segment.tour !== null && !Array.isArray(segment.tour)
      ? (segment.tour as Row)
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

export function copySegmentsOf(
  task: JmTaskRecord,
  input: AppearanceCopyInput,
  style: CopyStyle,
  skipped: ReadonlySet<JmReferenceRole>,
): JmSegment[] {
  const outfitByPosition = new Map(input.segmentOutfits.map((outfit) => [outfit.index - 1, outfit]))
  const cleaned = task.segments.map((segment, position) => {
    const clone = cleanSegment(segment, skipped)
    const outfit = outfitByPosition.get(position)
    return outfit === undefined ? clone : withOutfit(clone, outfit.outfitMode, outfit.outfitCustom)
  })
  if (task.kind === 'tour') {
    return refreshTourRound({
      id: task.id,
      roundKey: JM_INITIAL_ROUND_KEY,
      wardrobe: style.wardrobe,
      tourSettings: task.tourSettings,
      script: task.script,
      segments: cleaned as JmSegment[],
    })
  }
  return refreshSegmentPrompts({
    id: task.id,
    roundKey: JM_INITIAL_ROUND_KEY,
    kind: task.kind,
    script: task.script,
    tourSettings: task.tourSettings,
    ...style,
    segments: cleaned as JmSegment[],
  })
}

async function canCopyReference(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  entry: JmTaskReferenceRecord,
): Promise<boolean> {
  try {
    const version = await deps.platform.getVersion(caller, entry.processed.platformVersionId)
    const processed = entry.processed
    return (
      version.versionId === processed.platformVersionId &&
      version.status === 'ready' &&
      version.sha256 === processed.sha256 &&
      version.byteSize === processed.byteSize &&
      version.contentType.trim().toLowerCase() === processed.contentType.trim().toLowerCase()
    )
  } catch {
    return false
  }
}

export async function selectCopyReferences(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  active: readonly JmTaskReferenceRecord[],
): Promise<SelectedReferences> {
  const copied: JmTaskReferenceRecord[] = []
  const skipped = new Set<JmReferenceRole>()
  for (const entry of active) {
    if (await canCopyReference(deps, caller, entry)) copied.push(entry)
    else skipped.add(entry.role)
  }
  return { copied, skipped }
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

export function appearanceCopyReferences(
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

export async function releaseHolds(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  acquired: readonly CopyHold[],
): Promise<void> {
  for (const entry of [...acquired].reverse()) {
    await releaseQuietly(deps.platform, caller, entry.versionId, entry.holderId)
  }
}

export async function acquireHolds(
  deps: JmOperationDeps,
  caller: PlatformCaller,
  holds: readonly CopyHold[],
): Promise<CopyHold[]> {
  const acquired: CopyHold[] = []
  try {
    for (const hold of holds) {
      await deps.platform.acquireHold(caller, hold.versionId, hold.holderId)
      acquired.push(hold)
    }
  } catch (error) {
    await releaseHolds(deps, caller, acquired)
    throw error
  }
  return acquired
}

export function mediaSeedsOf(
  media: readonly JmTaskMediaRecord[],
  newTaskId: string,
): JmCreateAppearanceCopyMediaSeed[] {
  return media.map((entry) => ({
    id: `jmtm_${randomUUID()}`,
    role: entry.role,
    platformVersionId: entry.platformVersionId,
    holderId: taskMediaHolderId(newTaskId, entry.role),
    fileName: entry.fileName,
    contentType: entry.contentType,
    byteSize: entry.byteSize,
    sha256: entry.sha256,
    sourceLibraryId: entry.sourceLibraryId,
    sourceLibraryName: entry.sourceLibraryName,
    sourceLibraryRevision: entry.sourceLibraryRevision,
  }))
}

export function tourCopyOf(input: {
  task: JmTaskRecord
  context: JmProjectContext
  copySegments: JmSegment[]
  newTaskId: string
}): NonNullable<JmCreateAppearanceCopyStoreInput['task']['tour']> | null {
  if (input.task.kind !== 'tour') return null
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

export type TaskCopyFields = {
  task: JmTaskRecord
  context: JmProjectContext
  request: AppearanceCopyInput
  style: CopyStyle
  copySegments: JmSegment[]
  tour: NonNullable<JmCreateAppearanceCopyStoreInput['task']['tour']> | null
  newTaskId: string
  nowDate: Date
}

export function appearanceCopyTaskInput(input: TaskCopyFields): JmCreateAppearanceCopyStoreInput['task'] {
  const { task, context, style } = input
  return {
    id: input.newTaskId,
    scope: context.scope,
    name: input.request.name ?? `${task.name} · 换装`,
    kind: task.kind,
    script: task.script,
    scene: style.scene,
    speed: task.speed,
    budget: task.budget,
    feeCurrency: task.feeCurrency ?? null,
    creditBudget: task.creditBudget ?? null,
    spent: 0,
    segments: input.copySegments,
    durationSource: task.durationSource,
    expectedSeconds: task.expectedSeconds,
    timing: task.timing as unknown as Row | null,
    paceProfile: task.paceProfile as unknown as Row | null,
    paceAnalysis: task.paceAnalysis as unknown as Row | null,
    tourSettings: task.tourSettings as unknown as Row | null,
    tour: input.tour,
    shootingMode: style.shootingMode,
    wardrobe: style.wardrobe,
    libraryId: task.libraryId,
    libraryName: task.libraryName,
    materialRevision: task.materialRevision,
    roundNumber: 1,
    roundKey: JM_INITIAL_ROUND_KEY,
    tailFrameState: null,
    promptHistory: [],
    budgetRequests: [],
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters as unknown as Row,
    createdByUserId: context.userId,
    now: input.nowDate,
  }
}

export type RecordCopyFields = {
  task: JmTaskRecord
  context: JmProjectContext
  newTaskId: string
  references: AppearanceCopyReferences
  changedPositions: ReadonlySet<number>
  nowDate: Date
}

export function appearanceCopyRecordInput(input: RecordCopyFields): JmCreateAppearanceCopyStoreInput['copy'] {
  const { task, context } = input
  return {
    id: `jmcp_${randomUUID()}`,
    sourceTaskId: task.id,
    targetTaskId: input.newTaskId,
    sourceReferences: input.references
      .sourceRows as unknown as JmCreateAppearanceCopyStoreInput['copy']['sourceReferences'],
    targetReferences: input.references
      .targetRows as unknown as JmCreateAppearanceCopyStoreInput['copy']['targetReferences'],
    promptHistory: [],
    budget: {
      ...copyMoney(task),
      source_budget: task.budget,
      source_spent: task.spent,
      target_budget: task.budget,
      target_spent: 0,
      relation: 'copied_without_charge',
    },
    segmentMap: task.segments.map((_, position) => ({
      source_index: position,
      target_index: position,
      outfit_changed: input.changedPositions.has(position),
    })),
    createdByUserId: context.userId,
    now: input.nowDate,
  }
}

export function holdsOf(
  references: AppearanceCopyReferences,
  media: readonly JmCreateAppearanceCopyMediaSeed[],
): CopyHold[] {
  return [
    ...references.seeds.map((seed) => ({
      versionId: seed.processed.platformVersionId,
      holderId: seed.processed.holderId,
    })),
    ...media.map((entry) => ({ versionId: entry.platformVersionId, holderId: entry.holderId })),
  ]
}

function copyMoney(task: JmTaskRecord) {
  if (task.feeCurrency !== 'CNY') return {}
  return {
    source_budget_cny: money(task.budget),
    source_spent_cny: money(task.spent),
    target_budget_cny: money(task.budget),
    target_spent_cny: money(0),
  }
}
