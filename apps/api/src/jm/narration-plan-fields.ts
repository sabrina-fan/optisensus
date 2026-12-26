import { JmError } from './errors.ts'
import { resolveTaskModel, type ResolvedTaskModel } from './model.ops.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { carryPromptOverrides, refreshSegmentPrompts } from './prompt-edits.ts'
import { planTaskSegments, prepareExtendedUpdate } from './segmentation.ops.ts'
import type { CreateTaskInput, UpdateTaskInput } from './task-policy.ts'
import type { JmDurationSource, JmTaskRecord, JmTiming } from './types.ts'

export function assertVersion(task: JmTaskRecord, expectedVersion: number): void {
  if (task.version !== expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
}

export function baseUpdateInput(task: JmTaskRecord, expectedVersion: number) {
  return {
    expectedVersion,
    name: task.name,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
  }
}

export async function selectionForUpdate(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskInput,
): Promise<ResolvedTaskModel> {
  const hasKey = input.modelProfileKey !== undefined
  const hasParameters = input.modelParameters !== undefined
  if (!hasKey && !hasParameters) {
    return {
      modelProfileKey: task.modelProfileKey,
      modelConfigVersion: task.modelConfigVersion,
      modelParameters: task.modelParameters,
    }
  }
  const modelProfileKey = hasKey ? (input.modelProfileKey ?? null) : task.modelProfileKey
  const parameters =
    input.modelParameters ?? (hasKey && modelProfileKey !== task.modelProfileKey ? {} : task.modelParameters)
  return resolveTaskModel(deps, context, { modelProfileKey, modelParameters: parameters }, task)
}

export function withRefreshedPrompts(
  task: Pick<JmTaskRecord, 'id' | 'roundKey' | 'shootingMode' | 'wardrobe' | 'scene'>,
  previous: JmTaskRecord['segments'],
  next: JmTaskRecord['segments'],
): JmTaskRecord['segments'] {
  const carried = carryPromptOverrides(previous, next)
  return refreshSegmentPrompts({ ...task, segments: carried })
}

export function createTiming(input: CreateTaskInput): {
  segments: CreateTaskInput['segments']
  timing: JmTiming | null
  durationSource: JmDurationSource
  expectedSeconds: number | null
} {
  const durationSource = input.durationSource ?? 'auto'
  const expectedSeconds = input.expectedSeconds ?? null
  const timingProvided = input.durationSource !== undefined || input.expectedSeconds !== undefined
  if (!timingProvided || input.script.trim().length === 0) {
    return { segments: input.segments, timing: null, durationSource, expectedSeconds }
  }
  const planned = planTaskSegments({
    script: input.script,
    speed: input.speed,
    durationSource,
    expectedSeconds,
    previous: [],
  })
  const style = {
    shootingMode: input.shootingMode ?? 'tripod',
    wardrobe: input.wardrobe ?? '',
    scene: input.scene,
  }
  return {
    // Narration is rendered in createTaskRecord once its actual ID exists.
    segments:
      input.kind === 'narration'
        ? planned.segments
        : refreshSegmentPrompts({ ...style, segments: planned.segments }),
    timing: planned.timing,
    durationSource,
    expectedSeconds,
  }
}

function needsEarlyStyleRefresh(task: JmTaskRecord, input: UpdateTaskInput): boolean {
  // Whole-task narration prompts are rendered after manual edits are validated.
  if (task.kind === 'narration' || task.segments.length === 0) return false
  const modeChanged = input.shootingMode !== undefined && input.shootingMode !== task.shootingMode
  const wardrobeChanged = input.wardrobe !== undefined && input.wardrobe !== task.wardrobe
  return modeChanged || wardrobeChanged || input.scene !== task.scene
}

function hasExtendedFields(input: UpdateTaskInput): boolean {
  return (
    input.durationSource !== undefined || input.expectedSeconds !== undefined || input.segments !== undefined
  )
}

export function updateTimingFields(
  task: JmTaskRecord,
  input: UpdateTaskInput,
): {
  script: string
  segments?: JmTaskRecord['segments']
  durationSource?: JmTaskRecord['durationSource']
  expectedSeconds?: number | null
  timing?: JmTiming | null
} {
  const style = {
    shootingMode: input.shootingMode ?? task.shootingMode,
    wardrobe: input.wardrobe ?? task.wardrobe,
    scene: input.scene,
  }
  if (!hasExtendedFields(input)) {
    if (!needsEarlyStyleRefresh(task, input)) return { script: input.script }
    return {
      script: input.script,
      segments: refreshSegmentPrompts({ ...style, segments: task.segments }),
    }
  }
  const prepared = prepareExtendedUpdate(task, {
    script: input.script,
    speed: input.speed,
    ...(input.durationSource === undefined ? {} : { durationSource: input.durationSource }),
    ...(input.expectedSeconds === undefined ? {} : { expectedSeconds: input.expectedSeconds }),
    ...(input.segments === undefined ? {} : { segments: input.segments }),
  })
  const carried = carryPromptOverrides(task.segments, prepared.segments)
  return {
    script: prepared.script,
    segments: task.kind === 'narration' ? carried : refreshSegmentPrompts({ ...style, segments: carried }),
    durationSource: prepared.durationSource,
    expectedSeconds: prepared.expectedSeconds,
    timing: prepared.timing,
  }
}

export function tourUpdateInput(
  input: UpdateTaskInput,
  timing: ReturnType<typeof updateTimingFields>,
  task: JmTaskRecord,
) {
  return {
    mode: 'update' as const,
    source: 'update_task' as const,
    kind: 'update_task' as const,
    nextScript: timing.script,
    nextSpeed: input.speed,
    proposedSegments: timing.segments ?? task.segments,
    segmentsProvided: timing.segments !== undefined,
    hasTourSettings: input.tourSettingsRaw !== undefined,
    ...(input.tourSettingsRaw === undefined ? {} : { tourSettingsRaw: input.tourSettingsRaw }),
  }
}

export function promptsEnvelopeBody(
  payload: {
    task: JmTaskRecord
    media: unknown
    segments: unknown
    shooting_mode: unknown
    wardrobe: unknown
    effective_wardrobe: unknown
    limits: unknown
    tail_frame: unknown
    prompt_history: unknown
  },
  view: (task: JmTaskRecord, media: never) => unknown,
) {
  return {
    status: 'ok' as const,
    task: view(payload.task, payload.media as never),
    segments: payload.segments,
    shooting_mode: payload.shooting_mode,
    wardrobe: payload.wardrobe,
    effective_wardrobe: payload.effective_wardrobe,
    limits: payload.limits,
    tail_frame: payload.tail_frame,
    prompt_history: payload.prompt_history,
  }
}
