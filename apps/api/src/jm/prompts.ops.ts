import { JmError } from './errors.ts'
import { JM_MODEL_PURPOSE, type JmShootingMode, type JmTaskMediaRecord, type JmTaskRecord } from './types.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  appendPromptHistory,
  applyPromptEdits,
  buildApiLimitComparison,
  buildPromptSegmentsView,
  refreshSegmentPrompts,
  promptBusy,
  type ApiLimitComparison,
  type ApiLimitModelInput,
  type PromptSegmentView,
} from './prompt-edits.ts'
import { isFrozenSegment } from './tour/segment-model.ts'
import { JM_DEFAULT_WARDROBE } from './prompt-rules.ts'
import { tailFrameView, type JmTailFrameView } from './tail-frame.ts'
import type { SavePromptsBodyInput } from './prompt-policy.ts'
import { updateTaskRecord } from './task.ops.ts'

type PromptHistoryEntryView = Omit<JmTaskRecord['promptHistory'][number], 'actorUserId'>

function promptHistoryView(history: JmTaskRecord['promptHistory']): PromptHistoryEntryView[] {
  return history.map((entry) => ({
    version: entry.version,
    segmentIndex: entry.segmentIndex,
    previousOverride: entry.previousOverride,
    previousPrompt: entry.previousPrompt,
    nextOverride: entry.nextOverride,
    reason: entry.reason,
    at: entry.at,
  }))
}

export type TaskPromptsPayload = {
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  segments: PromptSegmentView[]
  shooting_mode: JmShootingMode
  wardrobe: string
  effective_wardrobe: string
  limits: ApiLimitComparison
  tail_frame: JmTailFrameView
  prompt_history: PromptHistoryEntryView[]
}

async function selectedModelProfile(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<ApiLimitModelInput | undefined> {
  if (task.modelProfileKey === null) return undefined
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_MODEL_PURPOSE },
    deps.traceId,
  )
  const matched = profiles.find((entry) => entry.profileKey === task.modelProfileKey)
  if (!matched) return undefined
  return {
    profileKey: matched.profileKey,
    displayName: matched.displayName,
    configVersion: matched.configVersion,
    parameters: matched.parameters,
  }
}

async function buildPromptsPayload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  media: JmTaskMediaRecord[],
): Promise<TaskPromptsPayload> {
  const model = await selectedModelProfile(deps, context, task)
  return {
    task,
    media,
    segments: buildPromptSegmentsView(task),
    shooting_mode: task.shootingMode,
    wardrobe: task.wardrobe,
    effective_wardrobe: task.wardrobe.trim().length > 0 ? task.wardrobe.trim() : JM_DEFAULT_WARDROBE,
    limits: buildApiLimitComparison(model),
    tail_frame: tailFrameView(task.tailFrameState),
    prompt_history: promptHistoryView(task.promptHistory),
  }
}

export async function readTaskPrompts(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<TaskPromptsPayload> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  return buildPromptsPayload(deps, context, task, media)
}

function promptsForSave(task: JmTaskRecord, segments: JmTaskRecord['segments']) {
  const refreshed = refreshSegmentPrompts({ ...task, segments })
  if (task.kind !== 'narration') return refreshed
  // Submitted text belongs to the recorded take. A new override is for the next take.
  return refreshed.map((segment, i) => {
    const original = task.segments[i]!
    if (isFrozenSegment(original) || promptBusy(task, original, i)) {
      if (original.prompt === undefined) delete segment.prompt
      else segment.prompt = original.prompt
    }
    return segment
  })
}

export async function saveTaskPrompts(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: SavePromptsBodyInput,
): Promise<TaskPromptsPayload> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const nextMode = input.shootingMode ?? task.shootingMode
  const nextWardrobe = input.wardrobe ?? task.wardrobe
  const styleChanged = nextMode !== task.shootingMode || nextWardrobe !== task.wardrobe
  const promptTask = { ...task, shootingMode: nextMode, wardrobe: nextWardrobe }
  const editOutcome = applyPromptEdits(promptTask, input.edits)
  if (!styleChanged && !editOutcome.changed) {
    const media = await deps.store.taskMediaFor(task.id, context.scope)
    return buildPromptsPayload(deps, context, task, media)
  }
  const nextSegments = promptsForSave(promptTask, editOutcome.segments)
  const nextHistory =
    editOutcome.changes.length > 0
      ? appendPromptHistory(task.promptHistory, editOutcome.changes, {
          version: task.version + 1,
          actorUserId: context.userId,
          at: deps.now().toISOString(),
        })
      : task.promptHistory
  const updated = await updateTaskRecord(deps, context, task, {
    expectedVersion: input.expectedVersion,
    name: task.name,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    segments: nextSegments,
    shootingMode: nextMode,
    wardrobe: nextWardrobe,
    promptHistory: nextHistory,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
  })
  return buildPromptsPayload(deps, context, updated.task, updated.media)
}
