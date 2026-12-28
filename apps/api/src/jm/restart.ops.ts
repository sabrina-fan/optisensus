import { withBudgetTaskLock } from './budget-settle.ops.js'
import { randomUUID } from 'node:crypto'
import { roundHalfEven, weightedCount } from './balanced-segments.js'
import { JmError } from './errors.js'
import { activeGenerationRecord } from './generation-types.js'
import { requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { JmFinalCompositionRecord } from './composition-types.js'
import { classifyCompositions } from './composition-view.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import { carryPromptOverrides, refreshSegmentPrompts } from './prompt-edits.js'
import { refreshTourRound } from './tour/generation.js'
import { buildRoundSnapshot, roundOutputOf } from './round-snapshot.js'
import type { JmCreateTaskRoundStoreInput, JmRestartTaskUpdate, JmTaskRoundRecord } from './round-types.js'
import type { RestartInput } from './restart-policy.js'
import type { JmSegment, JmTaskMediaRecord, JmTaskRecord, JmTiming } from './types.js'

type Row = Record<string, unknown>

const RESTART_GENERATED_KEYS = [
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
  'prompt',
] as const

type StyleOf = {
  shootingMode: JmTaskRecord['shootingMode']
  wardrobe: string
  scene: string
}

export type RestartOutcome = {
  unchanged: boolean
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  rounds: JmTaskRoundRecord[]
}

function assertNotBusy(task: JmTaskRecord): void {
  const active = task.generationState !== null && activeGenerationRecord(task.generationState) !== null
  const pendingBudget = task.budgetRequests.some(
    (entry) => entry.status === 'reserved' || entry.status === 'review_required',
  )
  if (active || pendingBudget) {
    throw new JmError('JM_TASK_BUSY', '任务正在生成或预算处理中，暂时不能重新制作')
  }
}

function rowOfSegment(segment: JmSegment): { text: string; duration: number } {
  return {
    text: typeof segment.text === 'string' ? segment.text : '',
    duration: typeof segment.duration === 'number' ? segment.duration : 5,
  }
}

function restartRows(task: JmTaskRecord, input: RestartInput) {
  if (input.segments !== undefined) return input.segments
  return task.segments.map(rowOfSegment)
}

function draftSegment(
  base: JmSegment | undefined,
  row: { text: string; duration: number },
  position: number,
): JmSegment {
  const clone = base ? (JSON.parse(JSON.stringify(base)) as Row) : {}
  for (const key of RESTART_GENERATED_KEYS) delete clone[key]
  delete clone.prompt_override
  const changed =
    base === undefined ||
    (typeof base.text === 'string' && base.text !== row.text) ||
    (typeof base.duration === 'number' && base.duration !== row.duration)
  return {
    ...clone,
    index: position + 1,
    text: row.text,
    duration: row.duration,
    speech_rate: roundHalfEven(weightedCount(row.text) / row.duration, 2),
    status: 'draft',
    cost: 0,
    file: null,
    ...(changed ? { manual: true } : {}),
  } as JmSegment
}

function restartSegments(
  task: JmTaskRecord,
  input: RestartInput,
  style: StyleOf,
  script: string,
): JmSegment[] {
  const rows = restartRows(task, input)
  const built = rows.map((row, position) => draftSegment(task.segments[position], row, position))
  const carried = carryPromptOverrides(task.segments, built)
  if (task.kind === 'tour') {
    return refreshTourRound({
      id: task.id,
      roundKey: input.requestKey,
      wardrobe: style.wardrobe,
      tourSettings: task.tourSettings,
      script,
      segments: carried,
    })
  }
  return refreshSegmentPrompts({
    id: task.id,
    roundKey: input.requestKey,
    kind: task.kind,
    script,
    tourSettings: task.tourSettings,
    ...style,
    segments: carried,
  })
}

function restartScript(task: JmTaskRecord, input: RestartInput): string {
  if (input.segments === undefined) return input.script ?? task.script
  const joined = input.segments.map((row) => row.text).join('')
  if (input.script !== undefined && input.script !== joined) {
    throw new JmError(
      'JM_SEGMENTS_INVALID',
      '整篇文案和分段台词同时修改且内容不同，请先将两处文案核对一致；本次未修改任务',
    )
  }
  return input.script ?? joined
}

function restartTiming(segments: readonly JmSegment[], script: string): JmTiming {
  const total = segments.reduce((sum, segment) => sum + Number(segment.duration ?? 0), 0)
  return {
    source: '重新制作',
    total_seconds: total,
    segments: segments.length,
    speech_rate: total > 0 ? roundHalfEven(weightedCount(script) / total, 2) : 0,
  }
}

function restartBudget(task: JmTaskRecord, input: RestartInput) {
  const budget = input.budget ?? task.budget
  if ((input.feeCurrency ?? task.feeCurrency) === 'CNY' && (!Number.isSafeInteger(budget) || budget <= 0))
    throw new JmError('JM_BUDGET_INVALID', '人民币预算必须大于零')
  return { budget, feeCurrency: input.feeCurrency ?? task.feeCurrency ?? null }
}
function restartUpdate(task: JmTaskRecord, input: RestartInput): JmRestartTaskUpdate {
  const style: StyleOf = {
    shootingMode: input.shootingMode ?? task.shootingMode,
    wardrobe: input.wardrobe ?? task.wardrobe,
    scene: input.scene ?? task.scene,
  }
  const script = restartScript(task, input)
  const segments = restartSegments(task, input, style, script)
  const durationSource = input.durationSource ?? task.durationSource
  const expectedSeconds = input.expectedSeconds !== undefined ? input.expectedSeconds : task.expectedSeconds
  const timing = segments.length > 0 ? restartTiming(segments, script) : task.timing
  return {
    name: input.name ?? task.name,
    script,
    scene: style.scene,
    speed: input.speed ?? task.speed,
    ...restartBudget(task, input),
    segments,
    durationSource,
    expectedSeconds,
    timing,
    shootingMode: style.shootingMode,
    wardrobe: style.wardrobe,
    tourSettings: task.tourSettings,
    promptHistory: task.promptHistory,
  }
}

function currentComposition(
  task: JmTaskRecord,
  versions: readonly JmSegmentVersionRecord[],
  compositions: readonly JmFinalCompositionRecord[],
): JmFinalCompositionRecord | null {
  const activeSegments = task.segments.map((_, index) => {
    const active = versions.find((version) => version.segmentIndex === index && version.isActive)
    return {
      index,
      versionId: active?.id ?? null,
      versionNumber: active?.versionNumber ?? null,
    }
  })
  const classification = classifyCompositions(compositions, activeSegments)
  if (classification.currentCompositionId === null) return null
  return compositions.find((entry) => entry.id === classification.currentCompositionId) ?? null
}

function activeVersionList(versions: readonly JmSegmentVersionRecord[]): JmSegmentVersionRecord[] {
  return versions.filter((version) => version.isActive)
}

async function archiveInput(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: RestartInput,
  now: Date,
): Promise<JmCreateTaskRoundStoreInput> {
  const [media, versions, compositions, references] = await Promise.all([
    deps.store.taskMediaFor(task.id, context.scope),
    deps.store.segmentVersionsForTask(task.id, context.scope),
    deps.store.finalCompositionsForTask(task.id, context.scope),
    deps.store.taskReferences(task.id, context.scope),
  ])
  const composition = currentComposition(task, versions, compositions)
  const activeVersions = activeVersionList(versions)
  const activeReferences = references.filter((entry) => entry.status === 'active')
  const snapshot = buildRoundSnapshot({
    task,
    media,
    activeVersions,
    composition,
    references: activeReferences,
    nowIso: now.toISOString(),
  })
  const output = roundOutputOf(composition)
  return {
    id: `jmr_${randomUUID()}`,
    taskId: task.id,
    scope: context.scope,
    roundNumber: task.roundNumber,
    roundKey: task.roundKey,
    name: task.name,
    status: output === null ? 'draft' : 'complete',
    archivedAt: now,
    budget: task.budget,
    feeCurrency: task.feeCurrency ?? null,
    spent: task.spent,
    authorized: task.spent > 0 || task.budgetRequests.length > 0,
    output,
    snapshot,
    requestKey: input.requestKey,
    createdByUserId: context.userId,
    now,
  }
}

function sameRoundsOutcome(
  task: JmTaskRecord,
  media: JmTaskMediaRecord[],
  rounds: JmTaskRoundRecord[],
): RestartOutcome {
  return { unchanged: true, task, media, rounds }
}

export async function restartTaskOp(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: RestartInput,
): Promise<RestartOutcome> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  if (input.id !== null && input.id !== task.id) {
    throw new JmError('INVALID_JM_INPUT', '重新制作任务标识不匹配', 'invalid_jm_input')
  }
  return withBudgetTaskLock(
    deps,
    context,
    taskId,
    async (_tx, latest) => restartLocked(deps, context, latest, input),
    { lockGeneration: true },
  )
}

async function restartLocked(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: RestartInput,
): Promise<RestartOutcome> {
  const existing = await deps.store.roundByRequestKey(task.id, input.requestKey, context.scope)
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  if (existing) {
    const rounds = await deps.store.roundsForTask(task.id, context.scope)
    return sameRoundsOutcome(task, media, rounds)
  }
  if (input.expectedVersion === null) {
    throw new JmError('INVALID_JM_INPUT', '缺少任务版本', 'invalid_jm_input')
  }
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  assertNotBusy(task)
  const now = deps.now()
  const round = await archiveInput(deps, context, task, input, now)
  const update = restartUpdate(task, input)
  const result = await deps.store.restartTask({
    taskId: task.id,
    scope: context.scope,
    requestKey: input.requestKey,
    expectedVersion: input.expectedVersion,
    round,
    update,
    now,
  })
  const latestMedia = await deps.store.taskMediaFor(result.task.id, context.scope)
  return {
    unchanged: result.unchanged,
    task: result.task,
    media: latestMedia,
    rounds: result.rounds,
  }
}
