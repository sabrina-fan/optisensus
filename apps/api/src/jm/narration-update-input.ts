import { forPlanning } from './benchmark-duration.js'
import { assertBudgetUnit } from './money.ts'
import { taskBudgetUsed } from './budget-reconcile.ts'
import { checkCreditLimit } from './credit-plan.ts'
import { JmError } from './errors.js'
import { referencesLocked } from './reference-policy.js'
import { JM_LOCKED_MESSAGE } from './segmentation.ops.js'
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
  if (task.kind !== 'narration' && input.promptEdits === undefined) {
    return initialSegments === undefined ? {} : { segments: initialSegments }
  }
  const promptStyle = task.kind === 'narration' ? { ...task, ...style } : style
  const edits = applyPromptEdits(
    { ...promptStyle, segments: initialSegments ?? task.segments },
    input.promptEdits ?? [],
    task.segments,
  )
  const segments = refreshSegmentPrompts({ ...promptStyle, segments: edits.segments })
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

async function wholeTaskTiming({ deps, context, task, input }: UpdateContext) {
  // Legacy whole-task writes can omit all timing fields. Re-plan an existing
  // narration before checking whether its manual prompts still identify the same lines.
  const replan =
    task.kind === 'narration' &&
    task.segments.length > 0 &&
    (input.script !== task.script || input.speed !== task.speed)
  const needsTiming = replan || input.durationSource !== undefined || input.expectedSeconds !== undefined
  return updateTimingFields(
    needsTiming ? await forPlanning(deps, context, task, input) : task,
    replan ? { ...input, durationSource: input.durationSource ?? task.durationSource } : input,
  )
}

export async function updatedTaskInput(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: UpdateTaskInput,
  selection: ResolvedTaskModel,
) {
  // Whole-task saves must also respect legacy submission markers, even
  // before a file or a settled amount exists. Per-segment edits are separate.
  if (
    task.kind === 'narration' &&
    referencesLocked({ segments: task.segments, spent: task.spent, generationState: task.generationState })
  ) {
    throw new JmError('JM_TASK_LOCKED', JM_LOCKED_MESSAGE)
  }
  const base = { deps, context, task, input }
  const budget = updatedBudget(task, input)
  const timing = await wholeTaskTiming(base)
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
    ...budget,
    ...updatedTaskStyle(input),
    ...selection,
    ...tourPatch(tour),
  }
}

function updatedBudget(task: JmTaskRecord, input: UpdateTaskInput) {
  assertBudgetUnit(task, input)
  if ((task.feeCurrency || input.feeCurrency) && input.budget < taskBudgetUsed(task))
    throw new JmError('JM_BUDGET_INVALID', '任务预算不能低于已占用金额')
  checkCreditLimit(task, input.creditBudget)
  return {
    budget: input.budget,
    ...(input.feeCurrency && { feeCurrency: input.feeCurrency }),
    ...(input.creditBudget === undefined ? {} : { creditBudget: input.creditBudget }),
  }
}
