import type { ResolvedTaskModel } from './model.ops.js'
import { type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { baseUpdateInput, tourUpdateInput, updateTimingFields } from './narration-plan-fields.js'
import { appendPromptHistory, applyPromptEdits, refreshSegmentPrompts } from './prompt-edits.js'
import type { UpdateTaskInput } from './task-policy.js'
import { buildTourTaskUpdate } from './tour-task.ops.js'
import type { JmTaskRecord } from './types.js'

type UpdateStyle = {
  shootingMode: JmTaskRecord['shootingMode']
  wardrobe: string
  scene: string
}

function styleOfUpdate(task: JmTaskRecord, input: UpdateTaskInput): UpdateStyle {
  return {
    shootingMode: input.shootingMode ?? task.shootingMode,
    wardrobe: input.wardrobe ?? task.wardrobe,
    scene: input.scene,
  }
}

function updatedTaskStyle(input: UpdateTaskInput) {
  return {
    ...(input.shootingMode === undefined ? {} : { shootingMode: input.shootingMode }),
    ...(input.wardrobe === undefined ? {} : { wardrobe: input.wardrobe }),
  }
}

function tourPatch(tour: Awaited<ReturnType<typeof buildTourTaskUpdate>> | null) {
  if (tour === null) return {}
  return { tourSettings: tour.tourSettings, ...(tour.tour === undefined ? {} : { tour: tour.tour }) }
}

type UpdateContext = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  input: UpdateTaskInput
}

async function updatedTour(
  base: UpdateContext,
  timing: ReturnType<typeof updateTimingFields>,
  style: UpdateStyle,
) {
  if (base.task.kind !== 'tour') return null
  return buildTourTaskUpdate(
    base.deps,
    base.context,
    { ...base.task, ...style },
    tourUpdateInput(base.input, timing, base.task),
  )
}

function updatedSegments(
  base: UpdateContext,
  style: UpdateStyle & Pick<JmTaskRecord, 'script' | 'kind' | 'tourSettings'>,
  initialSegments: JmTaskRecord['segments'] | undefined,
): { segments?: JmTaskRecord['segments']; promptHistory?: JmTaskRecord['promptHistory'] } {
  const { deps, context, task, input } = base
  if (input.promptEdits === undefined) {
    return initialSegments === undefined ? {} : { segments: initialSegments }
  }
  const edits = applyPromptEdits(
    { ...style, segments: initialSegments ?? task.segments },
    input.promptEdits,
    task.segments,
  )
  const segments = refreshSegmentPrompts({ ...style, segments: edits.segments })
  const promptHistory =
    edits.changes.length > 0
      ? appendPromptHistory(task.promptHistory, edits.changes, {
          version: task.version + 1,
          actorUserId: context.userId,
          at: deps.now().toISOString(),
        })
      : task.promptHistory
  return { segments, promptHistory }
}

export async function updatedTaskInput(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskInput,
  selection: ResolvedTaskModel,
) {
  const base = { deps, context, task, input }
  const timing = updateTimingFields(task, input)
  const style = styleOfUpdate(task, input)
  const tour = await updatedTour(base, timing, style)
  const segments = updatedSegments(
    base,
    {
      ...style,
      kind: task.kind,
      script: timing.script,
      tourSettings: tour?.tourSettings ?? task.tourSettings,
    },
    tour?.segments ?? timing.segments,
  )
  return {
    ...baseUpdateInput(task, input.expectedVersion),
    ...timing,
    ...(segments.segments === undefined ? {} : { segments: segments.segments }),
    ...(segments.promptHistory === undefined ? {} : { promptHistory: segments.promptHistory }),
    name: input.name,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    ...updatedTaskStyle(input),
    ...selection,
    ...tourPatch(tour),
  }
}
